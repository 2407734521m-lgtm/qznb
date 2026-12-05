import type { OnlineMusicProvider, ProviderCollection, ProviderUser } from '../../../types/onlineMusic';
import { OnlineProviderError } from '../../../types/onlineMusic';
import { createProviderSongMetadata } from '../../../utils/songMetadata';
import { getMiguTransportAvailability, MiguRequestError, requestMigu } from './miguTransport';
import { describeMiguFailure } from './miguFailure';
import {
    clampMiguTone, miguCoverUrl, miguQualityForTone, miguRankCollections, miguRecord, miguSearchItems, miguSongCopyrightId,
    miguSongListPage, miguSongTones, miguText, miguToneForQuality, miguUserPlaylistItems, miguWindowPage,
    normalizeMiguCollection, normalizeMiguSong, normalizeMiguUser,
} from './miguNormalize';
import { parseMiguLyrics } from './miguLyrics';
import { miguCatalog } from './miguCatalog';
import { clearMiguLibraryCache, miguLibrary } from './miguLibrary';
import { miguMutations } from './miguMutations';

// src/services/onlineMusic/migu/miguProvider.ts

const MIGU_PHONE_PATTERN = /^1[3-9]\d{9}$/;
const SEARCH_PAGE_SIZE = 20;

const normalizeSongs = (items: unknown[]) => items.flatMap(entry => {
    try { return [normalizeMiguSong(entry)]; } catch { return []; }
});
const normalizeCollections = (items: unknown[], type: string) => items.flatMap(entry => {
    try { return [normalizeMiguCollection(entry, type)]; } catch { return []; }
});

// Login failures the form words differently: a risk-control / captcha refusal
// gets its own core code so the form can point at SMS login instead.
const translateLoginError = (error: unknown): unknown => {
    if (error instanceof MiguRequestError && /图形|风控|captcha|risk/i.test(error.message)) {
        return new MiguRequestError(error.code, error.message, 'risk-control', error.upstreamCode, error.retryAfterMs);
    }
    return error;
};

export const miguProvider: OnlineMusicProvider = {
    id: 'migu', displayName: '咪咕音乐', shortName: '咪咕', shortNameKey: 'onlineProviderName.migu',
    mark: { letter: '咪', color: '#d9232e' },
    getAvailability: getMiguTransportAvailability,
    describeFailure: describeMiguFailure,
    // Temporary honest downgrade (B2): the stage-2 vendored modules behind
    // playlists/albums/artists/recommendations/userLibrary/likes/mutations
    // are still pending, so those capabilities stay false until vendoring
    // completes. The apply script's capability gate fails the build if any
    // of them is flipped back on early; flip them back together with the
    // vendoring commit. Search, playback, lyrics and auth are fully wired.
    capabilities: {
        search: true, playback: true, lyrics: true, wordByWordLyrics: true, auth: true,
        playlists: false, albums: false, artists: false, recommendations: false,
        userLibrary: false, userAlbums: false, likes: false, mutations: false,
        playlistTrackMutations: false, playlistSubscription: false,
    },
    normalizeSong: normalizeMiguSong, normalizeUser: normalizeMiguUser, normalizeCollection: normalizeMiguCollection,
    songMetadata: { getSongMetadata: createProviderSongMetadata },
    search: {
        async searchSongs(query, limit, offset) {
            if (!query.trim()) return { items: [], total: 0, nextOffset: offset, hasMore: false };
            return miguWindowPage(async page => {
                const data = await requestMigu('search', { text: query, page });
                const result = miguSearchItems(data, 'song');
                return { items: normalizeSongs(result.items), hasNext: result.hasNext };
            }, offset, limit, SEARCH_PAGE_SIZE);
        },
        async searchAlbums(query, limit, offset) {
            if (!query.trim()) return { items: [], total: 0, nextOffset: offset, hasMore: false };
            return miguWindowPage(async page => {
                const data = await requestMigu('search_album', { text: query, page });
                const result = miguSearchItems(data, 'dalbum');
                return { items: normalizeCollections(result.items, 'album'), hasNext: result.hasNext };
            }, offset, limit, SEARCH_PAGE_SIZE);
        },
        async searchPlaylists(query, limit, offset) {
            if (!query.trim()) return { items: [], total: 0, nextOffset: offset, hasMore: false };
            return miguWindowPage(async page => {
                const data = await requestMigu('search_playlist', { text: query, page });
                const result = miguSearchItems(data, 'musicList');
                return { items: normalizeCollections(result.items, 'playlist'), hasNext: result.hasNext };
            }, offset, limit, SEARCH_PAGE_SIZE);
        },
    },
    playback: {
        async getSongDetail(id) {
            const data = await requestMigu('song_info', { contentIds: String(id) });
            const songs = normalizeSongs(Array.isArray(data) ? data : miguUserPlaylistItems(data));
            return songs[0] ?? null;
        },
        async getSongDetails(ids) {
            if (!ids.length) return [];
            const data = await requestMigu('song_info', { contentIds: ids.map(String).join(',') });
            const songs = normalizeSongs(Array.isArray(data) ? data : miguUserPlaylistItems(data));
            const byId = new Map(songs.map(song => [String(song.id), song]));
            return ids.map(id => byId.get(String(id)) ?? null);
        },
        songDetailsPerRequest: 50,
        async getAudioSource(song, quality) {
            const source = song.sourceRef;
            if (source?.kind !== 'online' || source.providerId !== 'migu') {
                throw new OnlineProviderError('unsupported', 'Song does not belong to Migu', 'migu');
            }
            let copyrightId = miguSongCopyrightId(song);
            let tones = miguSongTones(song);
            if (!copyrightId || !tones.length) {
                const detail = await miguProvider.playback!.getSongDetail(source.mediaId).catch(() => null);
                if (detail) {
                    copyrightId = copyrightId || miguSongCopyrightId(detail);
                    tones = tones.length ? tones : miguSongTones(detail);
                }
            }
            if (!copyrightId) throw new OnlineProviderError('invalid-response', 'Migu song has no copyrightId', 'migu');
            const { tone, quality: servedQuality } = clampMiguTone(tones, miguToneForQuality(quality));
            // A region refusal arrives as a region-restricted MiguRequestError
            // carrying upstream's own words; it propagates as-is so the shared
            // failure rules treat it as terminal, not a retryable outage.
            const data = await requestMigu<Record<string, unknown>>('url', {
                contentId: String(source.mediaId), copyrightId, toneFlag: tone,
            });
            const url = miguText(data?.url);
            if (!url) return null;
            const upstream = miguRecord(data?.data);
            const preview = upstream.trial === true || upstream.isTrial === true
                || miguText(upstream.freeListenType) === '1';
            // The served quality follows the tone upstream actually issued
            // (the Worker retries lower rungs on entitlement refusals), not
            // the tone originally asked for.
            const servedTone = miguText(data?.toneFlag).toUpperCase();
            return {
                url,
                fetchedAt: Date.now(),
                quality: servedTone ? miguQualityForTone(servedTone) : servedQuality,
                ...(preview ? { preview: true } : {}),
            };
        },
        audioQualityLevels: ['standard', 'high', 'lossless', 'hires'],
        getAvailability(song) {
            const vipOnly = song.sourceRef?.kind === 'online' ? song.sourceRef.providerData?.vipOnly : undefined;
            if (vipOnly === true) return { state: 'unknown', reason: 'restricted' };
            return { state: 'unknown' };
        },
    },
    lyrics: {
        async getLyrics(song) {
            const source = song.sourceRef;
            if (source?.kind !== 'online' || source.providerId !== 'migu') {
                throw new OnlineProviderError('unsupported', 'Song does not belong to Migu', 'migu');
            }
            const contentId = String(source.mediaId);
            const [mrcResult, lyricResult] = await Promise.allSettled([
                requestMigu<{ mrc?: string }>('mrc', { contentId, type: 'mg' }),
                requestMigu<{ lrc?: string; trc?: string }>('lyric', { contentId, type: 'lrc,trc' }),
            ]);
            const mrc = mrcResult.status === 'fulfilled' ? mrcResult.value?.mrc || '' : '';
            const lrc = lyricResult.status === 'fulfilled' ? lyricResult.value?.lrc || '' : '';
            const trc = lyricResult.status === 'fulfilled' ? lyricResult.value?.trc || '' : '';
            if (!mrc && !lrc) {
                throw lyricResult.status === 'rejected' ? lyricResult.reason
                    : new OnlineProviderError('unavailable', 'Migu lyrics are unavailable', 'migu');
            }
            return parseMiguLyrics({ lrc, trc, mrc });
        },
        prefersOwnWordByWord: true,
    },
    auth: {
        getLoginTexts: () => ({ title: 'home.loginTitleMigu', note: 'home.loginNoteMigu' }),
        async getLoginStatus(): Promise<ProviderUser | null> {
            const data = await requestMigu<Record<string, unknown>>('login_status').catch(() => null);
            if (!data?.loggedIn) return null;
            return {
                id: miguText(data.userId),
                nickname: miguText(data.nickname) || miguText(data.msisdnMasked) || '咪咕用户',
                avatarUrl: miguCoverUrl(data.avatar),
            };
        },
        async logout() {
            clearMiguLibraryCache();
            await requestMigu('logout').catch(() => undefined);
        },
        getLoginForm: () => ({
            fields: [
                { key: 'phone', type: 'text', labelKey: 'migu.phone', placeholderKey: 'migu.phonePlaceholder', required: true, digitsOnly: true, maxLength: 11, action: { id: 'send-code', labelKey: 'migu.sendCode' } },
                { key: 'code', type: 'text', labelKey: 'migu.smsCode', placeholderKey: 'migu.smsCodePlaceholder', required: true, digitsOnly: true, maxLength: 8 },
            ],
            methods: [
                {
                    id: 'sms', labelKey: 'migu.loginBySms', submitLabelKey: 'migu.login',
                    fields: [
                        { key: 'phone', type: 'text', labelKey: 'migu.phone', placeholderKey: 'migu.phonePlaceholder', required: true, digitsOnly: true, maxLength: 11, action: { id: 'send-code', labelKey: 'migu.sendCode' } },
                        { key: 'code', type: 'text', labelKey: 'migu.smsCode', placeholderKey: 'migu.smsCodePlaceholder', required: true, digitsOnly: true, maxLength: 8 },
                    ],
                },
                {
                    id: 'password', labelKey: 'migu.loginByPassword', submitLabelKey: 'migu.login', noteKey: 'migu.passwordNote',
                    fields: [
                        { key: 'username', type: 'text', labelKey: 'migu.username', placeholderKey: 'migu.usernamePlaceholder', required: true },
                        { key: 'password', type: 'password', labelKey: 'migu.password', required: true },
                    ],
                },
            ],
            submitLabelKey: 'migu.login',
            noteKey: 'migu.loginNote',
            errorKeys: {
                'sms:invalid-response': 'migu.errorPhoneOrCode',
                'sms:auth-required': 'migu.errorSmsCode',
                'sms:rate-limited': 'migu.errorSendTooOften',
                'password:auth-required': 'migu.errorBadCredentials',
                'password:invalid-response': 'migu.errorBadCredentials',
                'risk-control': 'migu.errorRiskControl',
                'rate-limited': 'migu.errorSendTooOften',
                network: 'migu.errorNetwork',
                unavailable: 'migu.errorUnavailable',
            },
            async runFieldAction(actionId, values) {
                if (actionId !== 'send-code') throw new OnlineProviderError('unsupported', 'Unknown login action', 'migu');
                const phone = (values.phone || '').trim();
                if (!MIGU_PHONE_PATTERN.test(phone)) {
                    throw new MiguRequestError('invalid-response', '手机号格式不正确', 'invalid-response');
                }
                try {
                    await requestMigu('login_send_code', { phone });
                } catch (error) {
                    throw translateLoginError(error);
                }
                return { messageKey: 'migu.codeSent', cooldownSeconds: 60 };
            },
        }),
        async submitLoginForm(values) {
            try {
                if (values.method === 'password') {
                    const username = (values.username || '').trim();
                    const password = values.password || '';
                    if (!username || !password) throw new MiguRequestError('invalid-response', '缺少账号或密码', 'invalid-response');
                    // The password goes to the adapter over HTTPS for this one
                    // upstream call; it is never stored or echoed back.
                    await requestMigu('login_np', { username, password });
                } else {
                    const phone = (values.phone || '').trim();
                    const code = (values.code || '').trim();
                    if (!MIGU_PHONE_PATTERN.test(phone)) throw new MiguRequestError('invalid-response', '手机号格式不正确', 'invalid-response');
                    if (!/^\d{4,8}$/.test(code)) throw new MiguRequestError('invalid-response', '验证码格式不正确', 'invalid-response');
                    await requestMigu('login_sms', { phone, code });
                }
            } catch (error) {
                throw translateLoginError(error);
            }
            clearMiguLibraryCache();
        },
    },
    catalog: miguCatalog,
    library: miguLibrary,
    mutations: miguMutations,
    recommendations: {
        async getDailySongs() {
            const data = await requestMigu('recommend_song', { scene: 'TODAY_RECOMMEND', size: 20 }).catch(() => null);
            return data ? miguSongListPage(data).items : [];
        },
        async getPersonalFm() {
            const data = await requestMigu('recommend_song', { scene: 'PRIVATE_FM', size: 20 }).catch(() => null);
            return data ? miguSongListPage(data).items : [];
        },
        async getRecommendedCollections(limit) {
            const [recommended, ranks] = await Promise.all([
                requestMigu('recommend_playlist').then(data => normalizeCollections(miguUserPlaylistItems(data), 'playlist')).catch(() => [] as ProviderCollection[]),
                requestMigu('rank_index').then(data => miguRankCollections(data)).catch(() => [] as ProviderCollection[]),
            ]);
            const seen = new Set<string>();
            return [...recommended, ...ranks].filter(collection => {
                const key = `${collection.providerId}:${collection.id}`;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            }).slice(0, limit);
        },
    },
};
