import type { OnlineMutationProvider, MediaId, ProviderCollection } from '../../../types/onlineMusic';
import type { SongResult } from '../../../types';
import { OnlineProviderError } from '../../../types/onlineMusic';
import { getPlaybackSourceRef } from '../../../utils/appPlaybackGuards';
import { requestMigu } from './miguTransport';
import { miguRecord, miguText, miguUserPlaylistItems, normalizeMiguCollection } from './miguNormalize';
import { clearMiguLibraryCache } from './miguLibrary';

// src/services/onlineMusic/migu/miguMutations.ts

function songId(song: MediaId | SongResult): string {
    if (typeof song !== 'object') return String(song);
    const source = getPlaybackSourceRef(song);
    if (source?.kind !== 'online' || source.providerId !== 'migu') {
        throw new OnlineProviderError('unsupported', 'Song does not belong to Migu', 'migu');
    }
    return String(source.mediaId);
}

function ownedPlaylistId(playlist: MediaId | ProviderCollection): string {
    if (typeof playlist !== 'object') return String(playlist);
    if (playlist.providerId !== 'migu' || playlist.type !== 'playlist' || !playlist.isOwned) {
        throw new OnlineProviderError('unsupported', 'Playlist is not an owned Migu playlist', 'migu');
    }
    return String(playlist.id);
}

const likeSong = async (song: MediaId | SongResult, liked: boolean): Promise<void> => {
    try {
        if (liked) await requestMigu('user_like_add', { contentIds: songId(song) });
        else await requestMigu('user_like_remove', { contentId: songId(song) });
    } finally {
        clearMiguLibraryCache();
    }
};

const MAX_LIST_PAGES = 20;

// Reads the account's owned playlists in full (paged), for the create diff.
const ownedPlaylists = async (): Promise<ProviderCollection[]> => {
    const items: ProviderCollection[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
        const data = await requestMigu('user_my_list', { page, size: 100 });
        const rawItems = miguUserPlaylistItems(data);
        if (!rawItems.length) break;
        for (const raw of rawItems) {
            try {
                const collection = normalizeMiguCollection({ ...miguRecord(raw), isOwned: true }, 'playlist');
                const key = String(collection.id);
                if (seen.has(key)) continue;
                seen.add(key);
                items.push(collection);
            } catch { /* skip malformed entries */ }
        }
        if (rawItems.length < 100) break;
    }
    return items;
};

export const miguMutations: OnlineMutationProvider = {
    canAddToPlaylist: playlist => playlist.providerId === 'migu' && playlist.type === 'playlist' && playlist.isOwned === true && !playlist.isLiked,
    canEditPlaylistTracks: playlist => playlist.providerId === 'migu' && playlist.type === 'playlist' && playlist.isOwned === true && !playlist.isLiked,
    likeSong,
    async updatePlaylistTracks(operation, playlist, tracks) {
        if (!tracks.length) return;
        if (tracks.length > 100) throw new OnlineProviderError('unsupported', 'Select at most 100 tracks per operation', 'migu');
        const playlistId = ownedPlaylistId(playlist);
        try {
            if (operation === 'add') {
                await requestMigu('user_my_list_song_add', { playlistId, contentIds: tracks.map(songId).join(',') });
            } else {
                // Upstream removes one song per call.
                for (const track of tracks) {
                    await requestMigu('user_my_list_song_remove', { playlistId, contentId: songId(track) });
                }
            }
        } finally {
            clearMiguLibraryCache();
        }
    },
    async createPlaylist(name) {
        const title = name.trim();
        if (!title) throw new OnlineProviderError('invalid-response', 'Playlist name is empty', 'migu');
        try {
            // Snapshot the owned ids first: the create response's shape is not
            // captured yet, and a title search alone can match a pre-existing
            // playlist. The new playlist is the id that appears after (S6).
            const before = await ownedPlaylists().catch(() => null);
            const data = await requestMigu('user_my_list_add', { title });
            const record = miguRecord(data);
            const directId = miguText(record.musicListId || record.playlistId || record.id);
            if (directId) {
                return { providerId: 'migu', id: directId, type: 'playlist', name: title, trackCount: 0, isOwned: true };
            }
            if (before) {
                const beforeIds = new Set(before.map(collection => String(collection.id)));
                // Two full passes: the second absorbs upstream list lag
                // before the create is reported as failed.
                for (let pass = 0; pass < 2; pass += 1) {
                    const after = await ownedPlaylists();
                    const created = after.filter(collection => !beforeIds.has(String(collection.id)));
                    if (created.length) {
                        return created.find(collection => collection.name === title) ?? created[0];
                    }
                }
                throw new OnlineProviderError('invalid-response', 'Created Migu playlist was not found', 'migu');
            }
            // No snapshot (the pre-read failed): fall back to the title match.
            const lists = await requestMigu('user_my_list', { page: 1, size: 100 });
            const created = miguUserPlaylistItems(lists)
                .map(raw => { try { return normalizeMiguCollection({ ...miguRecord(raw), isOwned: true }, 'playlist'); } catch { return null; } })
                .find(collection => collection?.name === title);
            if (!created) throw new OnlineProviderError('invalid-response', 'Created Migu playlist was not found', 'migu');
            return created;
        } finally {
            clearMiguLibraryCache();
        }
    },
    canSubscribe: collection => collection.providerId === 'migu' && !collection.isOwned
        && (collection.type === 'playlist' || collection.type === 'album'),
    async subscribePlaylist(playlist, subscribed) {
        const id = typeof playlist === 'object' ? String(playlist.id) : String(playlist);
        const title = typeof playlist === 'object' ? playlist.name : '';
        try {
            if (subscribed) await requestMigu('user_collect_add', { type: 'playlist', contentId: id, title: title || id });
            else await requestMigu('user_collect_remove', { type: 'playlist', contentId: id });
        } finally {
            clearMiguLibraryCache();
        }
    },
    async subscribeAlbum(id, subscribed) {
        try {
            if (!subscribed) {
                await requestMigu('user_collect_remove', { type: 'album', contentId: String(id) });
                return;
            }
            // Upstream wants the album's title with the collect; read it first.
            const detail = await requestMigu('album_info', { albumId: String(id) });
            const title = miguText(miguRecord(detail).title) || String(id);
            await requestMigu('user_collect_add', { type: 'album', contentId: String(id), title });
        } finally {
            clearMiguLibraryCache();
        }
    },
};
