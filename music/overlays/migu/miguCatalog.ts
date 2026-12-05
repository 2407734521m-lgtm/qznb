import type { MediaId, OnlineCatalogProvider, ProviderCollection, ProviderPage } from '../../../types/onlineMusic';
import { MiguRequestError, requestMigu } from './miguTransport';
import {
    miguAlbumsFromViewTree, miguRecord, miguSingerIntro, miguSongListPage, miguSongsFromViewTree,
    miguText, miguWindowPage, normalizeMiguCollection,
} from './miguNormalize';

// src/services/onlineMusic/migu/miguCatalog.ts
// While the stage-2 catalog modules are pending vendoring, the Worker answers
// these operations with a structured "unsupported"; the catalog surfaces that
// as the not-configured empty state instead of throwing (B2). Any other
// failure still propagates.

const SEARCH_PAGE_SIZE = 20;
const SINGER_PAGE_SIZE = 20;

const isUnsupported = (error: unknown): boolean => (
    error instanceof MiguRequestError && error.coreCode === 'unsupported'
);

const emptyPage = <T>(offset: number): ProviderPage<T> => ({ items: [], nextOffset: offset, hasMore: false });

const emptyCollection = (id: MediaId, type: ProviderCollection['type']): ProviderCollection => ({
    providerId: 'migu', id: String(id), type, name: '', coverUrl: '', description: '', trackCount: 0,
});

export const miguCatalog: OnlineCatalogProvider = {
    canResolveSongCatalogRefs: song => song.sourceRef?.kind === 'online' && song.sourceRef.providerId === 'migu',
    resolveSongCatalogRefs: async song => song,
    async getPlaylistDetail(id, collection) {
        if (collection?.providerData?.rankId) return collection;
        try {
            const data = await requestMigu('playlist_info', { playlistId: String(id) });
            return normalizeMiguCollection(data, 'playlist');
        } catch (error) {
            if (isUnsupported(error)) return collection ?? emptyCollection(id, 'playlist');
            throw error;
        }
    },
    async getPlaylistTracks(id, limit, offset, collection) {
        try {
            const rankId = collection?.providerData?.rankId;
            if (typeof rankId === 'string' && rankId) {
                return await miguWindowPage(async page => {
                    const data = await requestMigu('rank_info', { rankId, page });
                    const items = miguSongsFromViewTree(data);
                    return { items, hasNext: items.length >= SINGER_PAGE_SIZE };
                }, offset, limit, SINGER_PAGE_SIZE);
            }
            const size = Math.min(Math.max(limit, 1), 100);
            return await miguWindowPage(async page => {
                const data = await requestMigu('playlist_song', { playlistId: String(id), page, size });
                return miguSongListPage(data);
            }, offset, limit, size);
        } catch (error) {
            if (isUnsupported(error)) return emptyPage(offset);
            throw error;
        }
    },
    async getAlbumDetail(id) {
        try {
            const data = await requestMigu('album_info', { albumId: String(id) });
            return normalizeMiguCollection(data, 'album');
        } catch (error) {
            if (isUnsupported(error)) return emptyCollection(id, 'album');
            throw error;
        }
    },
    async getAlbumTracks(id, limit = 50, offset = 0) {
        try {
            return await miguWindowPage(async page => {
                const data = await requestMigu('album_song', { albumId: String(id), page });
                return miguSongListPage(data);
            }, offset, limit, 25);
        } catch (error) {
            if (isUnsupported(error)) return emptyPage(offset);
            throw error;
        }
    },
    async getArtistDetail(id) {
        try {
            const data = await requestMigu('singer_index', { singerId: String(id) });
            const intro = miguSingerIntro(data);
            const header = miguRecord(miguRecord(data).header);
            let name = miguText(header.singerName || header.name);
            let coverUrl = '';
            if (!name) {
                // The index view tree carries the intro but not always the singer's
                // own name/avatar; the first song page names its artists.
                const songs = await miguCatalog.getArtistSongs!(id, 1, 0).catch(() => null);
                const artist = songs?.items[0]?.artists.find(entry => entry.id === String(id)) || songs?.items[0]?.artists[0];
                name = artist?.name || '';
                coverUrl = songs?.items[0]?.album.coverUrl || '';
            }
            return {
                providerId: 'migu', id: String(id), type: 'artist',
                name, coverUrl, description: intro,
            } satisfies ProviderCollection;
        } catch (error) {
            if (isUnsupported(error)) return emptyCollection(id, 'artist');
            throw error;
        }
    },
    async getArtistSongs(id, limit, offset) {
        try {
            return await miguWindowPage(async page => {
                const data = await requestMigu('singer_song', { singerId: String(id), page });
                const items = miguSongsFromViewTree(data);
                return { items, hasNext: items.length >= SINGER_PAGE_SIZE };
            }, offset, limit, SINGER_PAGE_SIZE);
        } catch (error) {
            if (isUnsupported(error)) return emptyPage(offset);
            throw error;
        }
    },
    async getArtistAlbums(id, limit, offset) {
        try {
            return await miguWindowPage(async page => {
                const data = await requestMigu('singer_album', { singerId: String(id), page });
                const items = miguAlbumsFromViewTree(data);
                const header = miguRecord(miguRecord(data).header);
                return { items, hasNext: header.hasNext === true || items.length >= SINGER_PAGE_SIZE };
            }, offset, limit, SINGER_PAGE_SIZE);
        } catch (error) {
            if (isUnsupported(error)) return emptyPage(offset);
            throw error;
        }
    },
};

export const miguSearchPageSize = SEARCH_PAGE_SIZE;
export type { MediaId };
