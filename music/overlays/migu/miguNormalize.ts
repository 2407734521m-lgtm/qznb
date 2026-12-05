import type { Artist, SongResult, UnifiedSong } from '../../../types';
import type { AudioQualityPreference, JsonValue, ProviderCollection, ProviderPage, ProviderUser } from '../../../types/onlineMusic';
import { OnlineProviderError } from '../../../types/onlineMusic';

// src/services/onlineMusic/migu/miguNormalize.ts
// Migu shapes (spike probes): clean JSON for search/playlist/album/recommend,
// ZJ-* view trees for singer/rank/radio. Songs carry contentId as the main id
// and copyrightId alongside it (the playback endpoint needs both).

export type MiguRecord = Record<string, any>;
export const miguRecord = (value: unknown): MiguRecord => (
    value && typeof value === 'object' && !Array.isArray(value) ? value : {}
);
export const miguText = (value: unknown): string => value == null ? '' : String(value);
const miguList = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

const MIGU_IMAGE_HOST = 'https://d.musicapp.migu.cn';
export const miguCoverUrl = (value: unknown): string => {
    const url = miguText(value).trim();
    if (!url) return '';
    if (url.startsWith('/')) return `${MIGU_IMAGE_HOST}${url}`;
    return url.replace(/^http:\/\/(?=[\w.-]+\.migu\.cn\/)/, 'https://');
};

const ref = (kind: 'album' | 'artist', id: unknown) => (
    id ? { providerId: 'migu', kind, id: miguText(id) } : undefined
);

// --- Audio quality -----------------------------------------------------------

export const MIGU_TONE_ORDER = ['PQ', 'HQ', 'SQ', 'ZQ24'] as const;
export type MiguTone = typeof MIGU_TONE_ORDER[number];

export interface MiguToneInfo { tone: string; vip: boolean }

export const miguToneInfos = (raw: unknown): MiguToneInfo[] => miguList(raw).flatMap(entry => {
    const format = miguRecord(entry);
    const tone = miguText(format.formatType).toUpperCase();
    if (!tone) return [];
    const tags = [...miguList(format.showTagsNew), ...miguList(format.showTags)].map(tag => miguText(tag).toLowerCase());
    return [{ tone, vip: tags.includes('vip') || tags.includes('tl-vip') }];
});

export const miguToneForQuality = (quality: AudioQualityPreference): MiguTone => {
    switch (quality) {
        case 'high': case 'ultra': return 'HQ';
        case 'lossless': return 'SQ';
        case 'hires': return 'ZQ24';
        default: return 'PQ';
    }
};

export const miguQualityForTone = (tone: string): AudioQualityPreference => {
    switch (tone) {
        case 'HQ': return 'high';
        case 'SQ': return 'lossless';
        case 'ZQ24': case 'ZQ32': return 'hires';
        default: return 'standard';
    }
};

/**
 * Picks the tone to ask upstream for. Entitlement comes from the song's own
 * audioFormats: a VIP-flagged format is only asked for when no free format at
 * or below the requested level exists (a signed-in VIP account then still gets
 * it, and the server has the last word). Never asks above the requested level
 * unless the song has nothing at or below it.
 */
export const clampMiguTone = (tones: MiguToneInfo[], requested: MiguTone): { tone: MiguTone; quality: AudioQualityPreference } => {
    const present = MIGU_TONE_ORDER.filter(tone => tones.some(info => info.tone === tone));
    if (!present.length) return { tone: requested, quality: miguQualityForTone(requested) };
    const requestedIndex = MIGU_TONE_ORDER.indexOf(requested);
    const atOrBelow = present.filter(tone => MIGU_TONE_ORDER.indexOf(tone) <= requestedIndex);
    const pool = atOrBelow.length ? atOrBelow : [present[0]];
    const free = pool.filter(tone => !tones.find(info => info.tone === tone)?.vip);
    const tone = (free.length ? free : pool)[(free.length ? free : pool).length - 1];
    return { tone, quality: miguQualityForTone(tone) };
};

// --- Songs -------------------------------------------------------------------

const artistsOf = (item: MiguRecord): Artist[] => {
    const singers = miguList(item.singerList);
    if (singers.length) {
        return singers.map(singer => {
            const record = miguRecord(singer);
            return { id: miguText(record.id), name: miguText(record.name), catalogRef: ref('artist', record.id) };
        }).filter(artist => artist.name);
    }
    // View-tree fallbacks name singers in one string ("周杰伦|五月天 阿信").
    const names = miguText(item.singer || item.singerName).split('|').map(name => name.trim()).filter(Boolean);
    return names.map(name => ({ id: '', name }));
};

export const normalizeMiguSong = (raw: unknown): UnifiedSong => {
    const item = miguRecord(raw);
    if (item.sourceRef?.kind === 'online' && item.sourceRef.providerId === 'migu') return item as UnifiedSong;
    const contentId = miguText(item.contentId || item.resId || item.id);
    if (!contentId) throw new OnlineProviderError('invalid-response', 'Migu song has no contentId', 'migu');
    const tones = miguToneInfos(item.audioFormats);
    const data: Record<string, JsonValue> = {};
    const copyrightId = miguText(item.copyrightId);
    if (copyrightId) data.copyrightId = copyrightId;
    const songId = miguText(item.songId);
    if (songId) data.songId = songId;
    if (tones.length) data.tones = tones.map(info => ({ tone: info.tone, vip: info.vip }));
    // A song whose lowest format is already VIP-flagged needs a membership for
    // full playback; the runtime still decides (trial clips may exist).
    if (tones.length && tones.every(info => info.vip)) data.vipOnly = true;
    const lrcUrl = miguText(item.lrcUrl);
    if (lrcUrl) data.lrcUrl = lrcUrl;
    const mrcUrl = miguText(item.mrcUrl);
    if (mrcUrl) data.mrcUrl = mrcUrl;
    const chorusStart = Number(item.chorusStartTime);
    if (Number.isFinite(chorusStart) && chorusStart > 0) data.chorusStartMs = chorusStart * 1000;
    const albumId = miguText(item.albumId || item.txt4);
    return {
        id: contentId,
        name: miguText(item.songName || item.name || item.txt),
        artists: artistsOf(item),
        album: {
            id: albumId,
            name: miguText(item.album || item.txt3),
            coverUrl: miguCoverUrl(item.img3 || item.img2 || item.img1 || item.img),
            catalogRef: ref('album', albumId),
        },
        durationMs: Math.max(0, Number(item.duration) || 0) * 1000,
        sourceRef: { kind: 'online', providerId: 'migu', mediaId: contentId, providerData: data },
    };
};

export const miguSongTones = (song: SongResult): MiguToneInfo[] => {
    const tones = song.sourceRef?.kind === 'online' ? song.sourceRef.providerData?.tones : undefined;
    if (!Array.isArray(tones)) return [];
    return tones.flatMap(entry => {
        const record = miguRecord(entry);
        return record.tone ? [{ tone: miguText(record.tone), vip: record.vip === true }] : [];
    });
};

export const miguSongCopyrightId = (song: SongResult): string => (
    song.sourceRef?.kind === 'online' ? miguText(song.sourceRef.providerData?.copyrightId) : ''
);

// --- Collections -------------------------------------------------------------

export const normalizeMiguUser = (raw: unknown): ProviderUser => {
    const item = miguRecord(raw);
    const user = miguRecord(item.userInfoItem || item);
    return {
        id: miguText(user.userId ?? user.id ?? item.userId),
        nickname: miguText(user.nickName || user.nickname),
        avatarUrl: miguCoverUrl(user.bigIcon || user.middleIcon || user.smallIcon || user.avatarUrl),
    };
};

const publishedAtOf = (value: unknown): number | undefined => {
    const text = miguText(value).trim();
    if (!text) return undefined;
    const compact = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?$/.exec(text);
    const parsed = compact
        ? Date.parse(`${compact[1]}-${compact[2]}-${compact[3]}T${compact[4] || '00'}:${compact[5] || '00'}:${compact[6] || '00'}+08:00`)
        : /^\d{4}-\d{2}-\d{2}$/.test(text)
            ? Date.parse(`${text}T00:00:00+08:00`)
            : Date.parse(text);
    return Number.isFinite(parsed) ? parsed : undefined;
};

export const normalizeMiguCollection = (raw: unknown, type = 'playlist'): ProviderCollection => {
    const item = miguRecord(raw);
    if (item.providerId === 'migu') return item as ProviderCollection;
    if (type === 'album') {
        const id = miguText(item.contentId || item.albumId || item.id || item.resId);
        if (!id) throw new OnlineProviderError('invalid-response', 'Migu album has no id', 'migu');
        const imgItems = miguList(item.imgItems);
        const publishedAt = publishedAtOf(item.publishTime || item.publishDate || item.txt3);
        return {
            providerId: 'migu', id, type: 'album',
            name: miguText(item.title || item.albumName || item.txt),
            coverUrl: miguCoverUrl(miguRecord(imgItems[0]).img || item.img || item.coverUrl),
            description: miguText(item.summary || item.description),
            trackCount: Number(item.totalCount ?? item.songNum ?? item.musicNum) || 0,
            artists: artistsOf({ singerList: item.singerList, singer: item.singer || item.txt2 }),
            ...(publishedAt ? { publishedAt } : {}),
            ...(item.isOwned === undefined ? {} : { isOwned: Boolean(item.isOwned) }),
        };
    }
    if (type === 'artist') {
        const id = miguText(item.singerId || item.id || item.resId);
        if (!id) throw new OnlineProviderError('invalid-response', 'Migu artist has no id', 'migu');
        const imgs = miguList(item.imgs);
        return {
            providerId: 'migu', id, type: 'artist',
            name: miguText(item.singer || item.name || item.txt),
            coverUrl: miguCoverUrl(item.img || miguRecord(imgs[0]).img || item.coverUrl),
            description: miguText(item.summary || item.description),
            trackCount: Number(item.songNum) || 0,
            albumCount: Number(item.albumNum) || 0,
        };
    }
    const id = miguText(item.musicListId || item.playlistId || item.id || item.rankId);
    if (!id) throw new OnlineProviderError('invalid-response', 'Migu playlist has no id', 'migu');
    const opNum = miguRecord(item.opNumItem);
    const publishedAt = publishedAtOf(item.publishTime);
    return {
        providerId: 'migu', id, type: 'playlist',
        name: miguText(item.title || item.name || item.rankName),
        coverUrl: miguCoverUrl(miguRecord(item.imgItem).img || item.originalImgUrl || item.imageUrl || item.img),
        description: miguText(item.description || item.summary),
        trackCount: Number(item.musicNum ?? item.songNum ?? item.totalCount) || 0,
        playCount: Number(opNum.playNum) || undefined,
        ...(publishedAt ? { publishedAt } : {}),
        ...(item.ownerId || item.ownerName ? {
            creator: { id: miguText(item.ownerId), nickname: miguText(item.ownerName), avatarUrl: miguCoverUrl(item.ownerIcon) },
        } : {}),
        ...(item.isOwned === undefined ? {} : { isOwned: Boolean(item.isOwned) }),
        ...(item.isLiked === undefined ? {} : { isLiked: Boolean(item.isLiked) }),
        ...(item.rankId ? { providerData: { rankId: miguText(item.rankId) } } : {}),
    };
};

// --- View trees (singer / rank / radio) ---------------------------------------

export const miguViewNodes = (data: unknown): MiguRecord[] => {
    const nodes: MiguRecord[] = [];
    const walk = (value: unknown): void => {
        if (Array.isArray(value)) { value.forEach(walk); return; }
        const record = miguRecord(value);
        if (!Object.keys(record).length) return;
        if (record.view || record.songData || record.songItem) nodes.push(record);
        walk(record.contents);
    };
    walk(miguRecord(data).contents ?? data);
    return nodes;
};

const parseJsonRecord = (value: unknown): MiguRecord => {
    if (value && typeof value === 'object') return miguRecord(value);
    if (typeof value !== 'string' || !value.trim()) return {};
    try { return miguRecord(JSON.parse(value)); } catch { return {}; }
};

export const miguSongsFromViewTree = (data: unknown): UnifiedSong[] => {
    const songs: UnifiedSong[] = [];
    for (const node of miguViewNodes(data)) {
        const embedded = parseJsonRecord(node.songData ?? node.songItem);
        const candidate = Object.keys(embedded).length ? embedded : node;
        const isSongNode = node.view === 'ZJ-Singer-Song-Item' || Boolean(node.songData) || Boolean(node.songItem)
            || (miguText(node.resType) === '2' && Boolean(node.resId));
        if (!isSongNode) continue;
        try {
            songs.push(normalizeMiguSong({
                ...candidate,
                contentId: candidate.contentId || node.resId,
                copyrightId: candidate.copyrightId || node.copyrightId,
                songName: candidate.songName || node.txt,
                singer: candidate.singer || node.txt2,
                album: candidate.album || node.txt3,
                img: candidate.img || node.img,
            }));
        } catch {
            // A view node without a usable song id is decoration, not a song.
        }
    }
    return songs;
};

export const miguAlbumsFromViewTree = (data: unknown): ProviderCollection[] => (
    miguViewNodes(data)
        .filter(node => node.view === 'ZJ-Album-Item')
        .flatMap(node => {
            try { return [normalizeMiguCollection(node, 'album')]; } catch { return []; }
        })
);

export const miguArtistsFromViewTree = (data: unknown): ProviderCollection[] => (
    miguViewNodes(data)
        .filter(node => node.view === 'ZJ-Singer-Item')
        .flatMap(node => {
            try { return [normalizeMiguCollection(node, 'artist')]; } catch { return []; }
        })
);

export const miguSingerIntro = (data: unknown): string => {
    const intro = miguViewNodes(data).find(node => node.view === 'ZJ-Singer-Intro-Item');
    return miguText(intro?.txt2 || intro?.txt).trim();
};

export const miguRankCollections = (data: unknown): ProviderCollection[] => {
    const ranks: ProviderCollection[] = [];
    const walk = (value: unknown): void => {
        if (Array.isArray(value)) { value.forEach(walk); return; }
        if (!value || typeof value !== 'object') return;
        const record = miguRecord(value);
        if (record.rankId && record.rankName) {
            try { ranks.push(normalizeMiguCollection(record, 'playlist')); } catch { /* skip malformed rank */ }
        }
        if (record.contents) walk(record.contents);
    };
    walk(miguRecord(data).contents ?? data);
    return ranks;
};

// --- Paging -------------------------------------------------------------------

export interface MiguUpstreamPage<T> {
    items: T[];
    total?: number;
    hasNext: boolean;
    /** Upstream explicitly said there is no next page (hasNext === false). */
    ended?: boolean;
}

/**
 * Reads upstream pages (1-based, fixed page size) until the requested
 * offset/limit window is covered, then slices it into a ProviderPage.
 */
export async function miguWindowPage<T>(
    fetchPage: (page: number) => Promise<MiguUpstreamPage<T>>,
    offset: number,
    limit: number,
    upstreamPageSize: number,
): Promise<ProviderPage<T>> {
    const pageSize = Math.max(1, upstreamPageSize);
    let page = Math.floor(offset / pageSize) + 1;
    let collected: T[] = [];
    let total: number | undefined;
    let hasNext = true;
    let skipped = offset - (page - 1) * pageSize;
    while (hasNext && collected.length - skipped < limit) {
        const result = await fetchPage(page);
        total = result.total ?? total;
        collected = [...collected, ...result.items];
        hasNext = result.hasNext && result.items.length > 0;
        page += 1;
        if (result.items.length === 0) break;
    }
    const items = collected.slice(skipped, skipped + limit);
    const nextOffset = offset + items.length;
    return {
        items,
        ...(total !== undefined ? { total } : {}),
        nextOffset,
        hasMore: hasNext && (total === undefined || nextOffset < total) && items.length > 0,
    };
}

export const miguSearchItems = (data: unknown, key: 'song' | 'singer' | 'dalbum' | 'musicList'): MiguUpstreamPage<unknown> => {
    const record = miguRecord(data);
    const items = miguList(record.items).map(entry => miguRecord(entry)[key] ?? entry);
    return { items, hasNext: record.hasNext === true };
};

export const miguSongListPage = (data: unknown): MiguUpstreamPage<UnifiedSong> => {
    const record = miguRecord(data);
    const raw = miguList(record.songList ?? record.list ?? record.songItemList);
    const songs = raw.flatMap(entry => {
        try { return [normalizeMiguSong(entry)]; } catch { return []; }
    });
    const total = Number(record.totalCount ?? record.total);
    const hasTotal = Number.isFinite(total) && total >= 0;
    const explicitHasNext = typeof record.hasNext === 'boolean' ? record.hasNext : undefined;
    return {
        items: songs,
        ...(hasTotal ? { total } : {}),
        // Paging continuation is best-effort (a non-empty page may have a
        // successor); `ended` carries only upstream's explicit end signal,
        // which is what completeness claims (liked-song `whole`) rely on.
        hasNext: explicitHasNext ?? (hasTotal ? songs.length > 0 && total > songs.length : songs.length > 0),
        ...(explicitHasNext === false ? { ended: true } : {}),
    };
};

// User playlist lists have no captured success shape yet (login-gated), so the
// list field is read defensively from the candidates upstream uses elsewhere.
export const miguUserPlaylistItems = (data: unknown): unknown[] => {
    if (Array.isArray(data)) return data;
    const record = miguRecord(data);
    for (const field of ['list', 'musicList', 'items', 'myMusicList', 'playLists', 'songList']) {
        if (Array.isArray(record[field])) return record[field] as unknown[];
    }
    return [];
};

export const miguIsLikedPlaylist = (raw: unknown): boolean => {
    const item = miguRecord(raw);
    if (item.isLiked === true || item.likeFlag === true) return true;
    const title = miguText(item.title || item.name);
    return /我喜欢|喜欢的音乐/.test(title);
};
