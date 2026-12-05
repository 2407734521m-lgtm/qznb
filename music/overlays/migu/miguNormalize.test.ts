import { describe, expect, it } from 'vitest';
import type { UnifiedSong } from '@/types';

const providerDataOf = (song: UnifiedSong) => (song.sourceRef.kind === 'online' ? song.sourceRef.providerData : undefined);
import {
    clampMiguTone, miguAlbumsFromViewTree, miguCoverUrl, miguRankCollections, miguSingerIntro,
    miguSongsFromViewTree, miguToneForQuality, miguWindowPage, normalizeMiguCollection, normalizeMiguSong,
} from '@/services/onlineMusic/migu/miguNormalize';

// test/unit/onlineMusic/miguNormalize.test.ts
// Fixtures are trimmed from the spike's upstream captures (/tmp/migu-spike/probes).

const freeSong = {
    contentId: '600913000007163534', songId: '1140505222', copyrightId: '60054704101',
    songName: '晴天 (Live)', singerList: [{ id: '112', name: '周杰伦' }],
    album: '地表最强', albumId: '600906000000389584', duration: 269,
    img1: '/data/oss/resource/00/aa/bb/cover.webp',
    audioFormats: [
        { formatType: 'PQ', showTagsNew: [] },
        { formatType: 'HQ', showTagsNew: ['vip'] },
        { formatType: 'SQ', showTagsNew: ['vip'] },
    ],
    lrcUrl: 'https://d.musicapp.migu.cn/lrc', mrcUrl: 'https://d.musicapp.migu.cn/mrc',
};

const vipSong = {
    ...freeSong,
    contentId: '600908000003562466', copyrightId: '60054704037', songName: '告白气球',
    audioFormats: [
        { formatType: 'PQ', showTagsNew: ['vip'] },
        { formatType: 'HQ', showTagsNew: ['vip'] },
        { formatType: 'ZQ24', showTagsNew: ['tl-vip'] },
    ],
};

describe('Migu song normalization', () => {
    it('maps identity, duration, cover prefix and catalog refs', () => {
        const song = normalizeMiguSong(freeSong);
        expect(song.id).toBe('600913000007163534');
        expect(song.durationMs).toBe(269000);
        expect(song.album.coverUrl).toBe('https://d.musicapp.migu.cn/data/oss/resource/00/aa/bb/cover.webp');
        expect(song.artists[0]).toMatchObject({ id: '112', name: '周杰伦' });
        expect(song.artists[0].catalogRef).toEqual({ providerId: 'migu', kind: 'artist', id: '112' });
        expect(providerDataOf(song)?.copyrightId).toBe('60054704101');
        expect(providerDataOf(song)?.vipOnly).toBeUndefined();
    });

    it('marks a song whose every format is VIP-flagged', () => {
        const song = normalizeMiguSong(vipSong);
        expect(providerDataOf(song)?.vipOnly).toBe(true);
        expect(providerDataOf(song)?.tones).toEqual([
            { tone: 'PQ', vip: true }, { tone: 'HQ', vip: true }, { tone: 'ZQ24', vip: true },
        ]);
    });

    it('is idempotent for cached songs and rejects songs without a contentId', () => {
        const song = normalizeMiguSong(freeSong);
        expect(normalizeMiguSong(song)).toBe(song);
        expect(() => normalizeMiguSong({ songName: 'x' })).toThrow();
    });

    it('prefixes relative covers and upgrades migu http covers', () => {
        expect(miguCoverUrl('/data/oss/a.webp')).toBe('https://d.musicapp.migu.cn/data/oss/a.webp');
        expect(miguCoverUrl('http://d.musicapp.migu.cn/a.webp')).toBe('https://d.musicapp.migu.cn/a.webp');
        expect(miguCoverUrl('')).toBe('');
    });
});

describe('Migu tone clamping', () => {
    const tones = [
        { tone: 'PQ', vip: false }, { tone: 'HQ', vip: true }, { tone: 'SQ', vip: true }, { tone: 'ZQ24', vip: true },
    ];
    it('maps Folia qualities to tones', () => {
        expect(miguToneForQuality('standard')).toBe('PQ');
        expect(miguToneForQuality('high')).toBe('HQ');
        expect(miguToneForQuality('lossless')).toBe('SQ');
        expect(miguToneForQuality('hires')).toBe('ZQ24');
    });
    it('stays on the free tone at or below the request instead of asking for a VIP tone', () => {
        expect(clampMiguTone(tones, 'ZQ24')).toEqual({ tone: 'PQ', quality: 'standard' });
        expect(clampMiguTone(tones, 'HQ')).toEqual({ tone: 'PQ', quality: 'standard' });
    });
    it('asks for the requested VIP tone when the song has no free format', () => {
        const vipTones = [{ tone: 'PQ', vip: true }, { tone: 'HQ', vip: true }, { tone: 'ZQ24', vip: true }];
        expect(clampMiguTone(vipTones, 'HQ')).toEqual({ tone: 'HQ', quality: 'high' });
        expect(clampMiguTone(vipTones, 'ZQ24')).toEqual({ tone: 'ZQ24', quality: 'hires' });
    });
    it('never asks above the requested level when a lower format exists', () => {
        const free = [{ tone: 'PQ', vip: false }, { tone: 'HQ', vip: false }, { tone: 'SQ', vip: false }];
        expect(clampMiguTone(free, 'PQ')).toEqual({ tone: 'PQ', quality: 'standard' });
        expect(clampMiguTone(free, 'SQ')).toEqual({ tone: 'SQ', quality: 'lossless' });
    });
    it('falls back to the lowest present tone when nothing is at or below the request', () => {
        expect(clampMiguTone([{ tone: 'HQ', vip: false }], 'PQ')).toEqual({ tone: 'HQ', quality: 'high' });
        expect(clampMiguTone([], 'SQ')).toEqual({ tone: 'SQ', quality: 'lossless' });
    });
});

describe('Migu view trees', () => {
    const singerSongTree = {
        header: { title: '歌手歌曲Tab', nextPageNo: 1 },
        contents: [
            { view: 'ZJ-Img-Scroll', contents: [{ view: 'ZJ-Img-Item', txt: '广告' }] },
            {
                view: 'ZJ-Singer-Song-Scroll',
                contents: [{
                    view: 'ZJ-Singer-Song-Item', resId: '600929000000096577', txt: '圣诞星', txt2: '周杰伦', txt3: '圣诞星', txt4: '600906000000423829',
                    img: '/data/oss/resource/00/5u/7q/cover',
                    songItem: { contentId: '600929000000096577', songName: '圣诞星', duration: 210, audioFormats: [{ formatType: 'PQ', showTagsNew: ['vip'] }] },
                }],
            },
        ],
    };

    it('reads singer songs from ZJ-Singer-Song-Item songItem objects', () => {
        const songs = miguSongsFromViewTree(singerSongTree);
        expect(songs).toHaveLength(1);
        expect(songs[0]).toMatchObject({ id: '600929000000096577', name: '圣诞星', durationMs: 210000 });
        expect(songs[0].album.name).toBe('圣诞星');
        expect(songs[0].artists[0].name).toBe('周杰伦');
    });

    it('reads rank songs from songData JSON strings', () => {
        const rankTree = {
            view: 'ZJ-Song-Scroll',
            contents: [{
                resType: '2', resId: '600910000008283062', txt: '当你孤单你会想起谁', txt2: '张栋梁', copyrightId: '6005751NC91',
                songData: JSON.stringify({
                    contentId: '600910000008283062', copyrightId: '6005751NC91', songName: '当你孤单你会想起谁',
                    album: '首选', albumId: '1105879353', duration: 255,
                    singerList: [{ id: '999', name: '张栋梁' }],
                    audioFormats: [{ formatType: 'PQ', showTagsNew: [] }, { formatType: 'HQ', showTagsNew: ['vip'] }],
                }),
            }],
        };
        const songs = miguSongsFromViewTree(rankTree);
        expect(songs).toHaveLength(1);
        expect(providerDataOf(songs[0])?.copyrightId).toBe('6005751NC91');
        expect(songs[0].durationMs).toBe(255000);
    });

    it('reads singer albums, intro and rank collections', () => {
        const albumTree = { contents: [{ view: 'ZJ-Album-Item', resId: '600927015009001083', txt: '太阳之子', txt2: '周杰伦', txt3: '2026-03-19', img: 'https://d.musicapp.migu.cn/a' }] };
        const albums = miguAlbumsFromViewTree(albumTree);
        expect(albums[0]).toMatchObject({ id: '600927015009001083', name: '太阳之子', type: 'album' });
        expect(albums[0].publishedAt).toBe(Date.parse('2026-03-19T00:00:00+08:00'));

        const indexTree = { contents: [{ view: 'ZJ-Singer-Intro-Scroll', contents: [{ view: 'ZJ-Singer-Intro-Item', txt: '歌手简介', txt2: '周杰伦（Jay Chou）…' }] }] };
        expect(miguSingerIntro(indexTree)).toContain('Jay Chou');

        const rankIndex = { contents: [{ view: 'ZJ-RANK-SPECIAL', contents: [{ view: 'ZJ-Song-Scroll', rankId: '83048887', rankName: '全网热歌榜', imageUrl: 'https://d.musicapp.migu.cn/r.webp' }] }] };
        const ranks = miguRankCollections(rankIndex);
        expect(ranks[0]).toMatchObject({ id: '83048887', name: '全网热歌榜', type: 'playlist' });
        expect(ranks[0].providerData?.rankId).toBe('83048887');
    });
});

describe('Migu collections and paging', () => {
    it('normalizes playlists and albums from search shapes', () => {
        const playlist = normalizeMiguCollection({
            musicListId: '225291289', title: '周杰伦', imgItem: { img: 'https://d.musicapp.migu.cn/p.webp' },
            ownerId: 'u1', ownerName: '慢慢Unhappy', musicNum: 237, opNumItem: { playNum: 865771 },
        }, 'playlist');
        expect(playlist).toMatchObject({ id: '225291289', name: '周杰伦', trackCount: 237, playCount: 865771 });
        expect(playlist.creator?.nickname).toBe('慢慢Unhappy');

        const album = normalizeMiguCollection({
            contentId: 'a1', title: '叶惠美', singer: '周杰伦', imgItems: [{ img: '/data/oss/x' }], publishDate: '20030731', totalCount: 11,
        }, 'album');
        expect(album.coverUrl).toBe('https://d.musicapp.migu.cn/data/oss/x');
        expect(album.trackCount).toBe(11);
        expect(album.artists?.[0].name).toBe('周杰伦');
    });

    it('windows upstream pages into offset/limit pages', async () => {
        const pages: Record<number, number[]> = { 1: [1, 2, 3], 2: [4, 5, 6], 3: [7] };
        const page = await miguWindowPage(async pageNo => ({
            items: pages[pageNo] ?? [], total: 7, hasNext: pageNo < 3,
        }), 2, 3, 3);
        expect(page.items).toEqual([3, 4, 5]);
        expect(page.nextOffset).toBe(5);
        expect(page.hasMore).toBe(true);
        expect(page.total).toBe(7);
    });
});
