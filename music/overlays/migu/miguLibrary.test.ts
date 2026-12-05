import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMiguLibraryCache, miguLibrary } from '@/services/onlineMusic/migu/miguLibrary';
import { miguMutations } from '@/services/onlineMusic/migu/miguMutations';
import { miguCatalog } from '@/services/onlineMusic/migu/miguCatalog';
import { miguProvider } from '@/services/onlineMusic/migu/miguProvider';

// test/unit/onlineMusic/miguLibrary.test.ts
// Liked-list completeness (S5), create-playlist id diffing (S6) and the
// temporary capability downgrade's empty states (B2), driven through the real
// transport with a stubbed fetch.

const storage = new Map<string, string>();

type Handler = (params: Record<string, unknown>) => unknown;
let handlers: Record<string, Handler> = {};

const jsonResponse = (status: number, payload: unknown): Response => ({
    status,
    json: async () => payload,
} as Response);

const song = (id: string) => ({
    contentId: id,
    songName: `歌${id}`,
    copyrightId: `cp-${id}`,
    singerList: [{ id: 's1', name: '歌手' }],
    duration: 200,
});

const likedList = { list: [{ musicListId: 'like-1', title: '我喜欢的音乐' }] };

beforeEach(() => {
    storage.clear();
    handlers = {};
    clearMiguLibraryCache();
    process.env.VITE_MIGU_API_BASE = '/api/migu';
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    });
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { operation: string; params: Record<string, unknown> };
        const handler = handlers[body.operation];
        if (!handler) return jsonResponse(200, { ok: false, error: { code: 'unsupported', message: 'Unsupported operation' } });
        return jsonResponse(200, { ok: true, data: handler(body.params || {}) });
    }));
});

afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.VITE_MIGU_API_BASE;
});

describe('Migu liked-song completeness (S5)', () => {
    it('is whole when the known total is read in full', async () => {
        handlers.user_my_list = () => likedList;
        handlers.user_like_list = () => ({ songList: [song('1'), song('2'), song('3')], totalCount: 3 });
        await expect(miguLibrary.getLikedSongIds!('u1')).resolves.toEqual({ ids: ['1', '2', '3'], whole: true });
    });

    it('is whole when upstream explicitly ends the list', async () => {
        handlers.user_my_list = () => likedList;
        handlers.user_like_list = () => ({ songList: [song('1'), song('2')], hasNext: false });
        await expect(miguLibrary.getLikedSongIds!('u1')).resolves.toEqual({ ids: ['1', '2'], whole: true });
    });

    it('is not whole when neither total nor an end signal exists', async () => {
        handlers.user_my_list = () => likedList;
        handlers.user_like_list = params => (params.page === 1 ? { songList: [song('1'), song('2')] } : { songList: [] });
        const result = await miguLibrary.getLikedSongIds!('u1');
        expect(result.ids).toEqual(['1', '2']);
        expect(result.whole).toBe(false);
    });

    it('is not whole when the read stops short of the known total', async () => {
        handlers.user_my_list = () => likedList;
        handlers.user_like_list = params => (params.page === 1
            ? { songList: [song('1'), song('2')], totalCount: 5 }
            : { songList: [], totalCount: 5 });
        const result = await miguLibrary.getLikedSongIds!('u1');
        expect(result.whole).toBe(false);
    });

    it('reads across pages until the total is covered', async () => {
        handlers.user_my_list = () => likedList;
        handlers.user_like_list = params => (params.page === 1
            ? { songList: [song('1'), song('2')], totalCount: 3, hasNext: true }
            : { songList: [song('3')], totalCount: 3, hasNext: false });
        await expect(miguLibrary.getLikedSongIds!('u1')).resolves.toEqual({ ids: ['1', '2', '3'], whole: true });
    });
});

describe('Migu create-playlist diff (S6)', () => {
    it('identifies the new playlist by id diff, not by title alone', async () => {
        let created = false;
        handlers.user_my_list = () => (created
            ? { list: [{ musicListId: '1', title: '同名' }, { musicListId: '2', title: '同名' }] }
            : { list: [{ musicListId: '1', title: '同名' }] });
        handlers.user_my_list_add = () => { created = true; return {}; };
        const result = await miguMutations.createPlaylist!('同名');
        expect(result.id).toBe('2');
    });

    it('uses a direct id from the create response when present', async () => {
        handlers.user_my_list = () => ({ list: [] });
        handlers.user_my_list_add = () => ({ musicListId: '99' });
        const result = await miguMutations.createPlaylist!('新歌单');
        expect(result.id).toBe('99');
    });

    it('fails after paging confirms no new playlist appeared', async () => {
        handlers.user_my_list = () => ({ list: [{ musicListId: '1', title: '旧' }] });
        handlers.user_my_list_add = () => ({});
        await expect(miguMutations.createPlaylist!('新歌单')).rejects.toThrow();
    });
});

describe('Migu temporary capability downgrade (B2)', () => {
    it('declares pending-module capabilities false while search/playback stay on', () => {
        expect(miguProvider.capabilities).toMatchObject({
            search: true, playback: true, lyrics: true, auth: true,
            playlists: false, albums: false, artists: false, recommendations: false,
            userLibrary: false, likes: false, mutations: false,
            playlistTrackMutations: false, playlistSubscription: false,
        });
    });

    it('catalog and library answer unsupported with empty states, not throws', async () => {
        await expect(miguCatalog.getPlaylistTracks!('p1', 20, 0)).resolves.toEqual({ items: [], nextOffset: 0, hasMore: false });
        await expect(miguCatalog.getAlbumTracks!('a1', 20, 0)).resolves.toEqual({ items: [], nextOffset: 0, hasMore: false });
        const detail = await miguCatalog.getPlaylistDetail!('p1');
        expect(detail!.id).toBe('p1');
        await expect(miguLibrary.getUserPlaylists('u1', 20, 0)).resolves.toEqual({ items: [], nextOffset: 0, hasMore: false });
        await expect(miguLibrary.getLikedSongIds!('u1')).resolves.toEqual({ ids: [], whole: false });
        await expect(miguLibrary.getLikedSongCount!('u1')).resolves.toBeNull();
    });

    it('daily songs degrade to an empty list when unsupported', async () => {
        await expect(miguProvider.recommendations!.getDailySongs!()).resolves.toEqual([]);
    });
});
