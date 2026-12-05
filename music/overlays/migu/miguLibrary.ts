import type { MediaId, OnlineLibraryProvider, ProviderCollection } from '../../../types/onlineMusic';
import { MiguRequestError, requestMigu } from './miguTransport';
import {
    miguIsLikedPlaylist, miguRecord, miguSongListPage, miguText, miguUserPlaylistItems,
    miguWindowPage, normalizeMiguCollection,
} from './miguNormalize';

// src/services/onlineMusic/migu/miguLibrary.ts
// The account's own playlists come from user_my_list; collected playlists from
// user_collect_list (upstream fixes that list to playlist collects). The liked
// list is a special owned playlist whose id user_like_list pages through.
// While stage-2 modules are pending vendoring, unsupported answers surface as
// the not-configured empty state instead of throwing (B2).

const playlistCache = new Map<string, { at: number; items: ProviderCollection[]; likedPlaylistId: string }>();
export const clearMiguLibraryCache = (): void => { playlistCache.clear(); };

const MAX_LIST_PAGES = 20;

const isUnsupported = (error: unknown): boolean => (
    error instanceof MiguRequestError && error.coreCode === 'unsupported'
);

async function allUserPlaylists(userId: MediaId): Promise<{ items: ProviderCollection[]; likedPlaylistId: string }> {
    const items: ProviderCollection[] = [];
    const seen = new Set<string>();
    let likedPlaylistId = '';
    for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
        const data = await requestMigu('user_my_list', { page, size: 100 });
        const rawItems = miguUserPlaylistItems(data);
        if (!rawItems.length) break;
        for (const raw of rawItems) {
            const liked = miguIsLikedPlaylist(raw);
            let collection: ProviderCollection;
            try {
                collection = normalizeMiguCollection({ ...miguRecord(raw), isOwned: true, ...(liked ? { isLiked: true } : {}) }, 'playlist');
            } catch { continue; }
            if (liked && !likedPlaylistId) likedPlaylistId = String(collection.id);
            const key = String(collection.id);
            if (seen.has(key)) continue;
            seen.add(key);
            items.push(collection);
        }
        if (rawItems.length < 100) break;
    }
    for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
        const data = await requestMigu('user_collect_list', { page, size: 100 }).catch(() => null);
        const rawItems = miguUserPlaylistItems(data);
        if (!rawItems.length) break;
        for (const raw of rawItems) {
            let collection: ProviderCollection;
            try {
                collection = normalizeMiguCollection({ ...miguRecord(raw), isOwned: false }, 'playlist');
            } catch { continue; }
            const key = String(collection.id);
            if (seen.has(key)) continue;
            seen.add(key);
            items.push(collection);
        }
        if (rawItems.length < 100) break;
    }
    playlistCache.set(String(userId), { at: Date.now(), items, likedPlaylistId });
    return { items, likedPlaylistId };
}

async function likedPlaylistIdOf(userId: MediaId): Promise<string> {
    const cached = playlistCache.get(String(userId));
    if (cached && Date.now() - cached.at < 60_000 && cached.likedPlaylistId) return cached.likedPlaylistId;
    const { likedPlaylistId } = await allUserPlaylists(userId);
    if (likedPlaylistId) return likedPlaylistId;
    // user_home_page carries the liked-list entry; read its id defensively.
    const home = await requestMigu('user_home_page').catch(() => null);
    const record = miguRecord(home);
    return miguText(record.likePlaylistId || record.likedPlaylistId || miguRecord(record.likeList).musicListId || miguRecord(record.likeList).id);
}

export const miguLibrary: OnlineLibraryProvider = {
    async getUserPlaylists(userId, limit, offset) {
        try {
            const cached = playlistCache.get(String(userId));
            const items = cached && Date.now() - cached.at < 60_000 ? cached.items : (await allUserPlaylists(userId)).items;
            return await miguWindowPage(async () => ({ items, total: items.length, hasNext: false }), offset, limit, Math.max(items.length, 1));
        } catch (error) {
            if (isUnsupported(error)) return { items: [], nextOffset: offset, hasMore: false };
            throw error;
        }
    },
    async getLikedSongIds(userId) {
        let playlistId: string;
        try {
            playlistId = await likedPlaylistIdOf(userId);
        } catch (error) {
            if (isUnsupported(error)) return { ids: [], whole: false };
            throw error;
        }
        // Without the liked playlist's id the list cannot be read whole; say so
        // instead of claiming the account likes nothing.
        if (!playlistId) return { ids: [], whole: false };
        const ids = new Set<MediaId>();
        let rawCount = 0;
        let totalKnown: number | undefined;
        let whole = false;
        try {
            for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
                const data = await requestMigu('user_like_list', { playlistId, page, size: 100 });
                const result = miguSongListPage(data);
                rawCount += result.items.length;
                for (const song of result.items) ids.add(song.id);
                if (result.total !== undefined) totalKnown = result.total;
                // Completeness needs proof (S5): the known total was read in
                // full, or upstream explicitly ended the list. A page that
                // merely runs dry proves nothing when neither signal exists.
                if (totalKnown !== undefined && rawCount >= totalKnown) { whole = true; break; }
                if (result.ended) { whole = true; break; }
                if (!result.hasNext || result.items.length === 0) break;
            }
        } catch (error) {
            if (isUnsupported(error)) return { ids: [], whole: false };
            throw error;
        }
        return { ids: [...ids], whole };
    },
    async getLikedSongCount(userId) {
        try {
            const playlistId = await likedPlaylistIdOf(userId);
            if (!playlistId) return null;
            const data = await requestMigu('user_like_list', { playlistId, page: 1, size: 1 });
            return miguSongListPage(data).total ?? null;
        } catch (error) {
            if (isUnsupported(error)) return null;
            throw error;
        }
    },
};
