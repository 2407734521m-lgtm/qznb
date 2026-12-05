import { OnlineProviderError } from '../../../types/onlineMusic';
import type { ProviderErrorCode } from '../../../types/onlineMusic';
import { readProviderSessionValue, removeProviderSessionValue, writeProviderSessionValue } from '../providerStorage';

// src/services/onlineMusic/migu/miguTransport.ts
// Migu runs only through the Folia Worker web channel (/api/migu): there is no
// desktop bridge for it, so Electron without a web API base reports
// runtime-unavailable instead of pretending to work. The browser holds only
// the HMAC device token; the Migu session itself stays server-side in the
// Durable Object login channel.

export type MiguOperation =
    | 'search' | 'search_singer' | 'search_album' | 'search_playlist' | 'song_info'
    | 'lyric' | 'mrc' | 'url' | 'can_listen'
    | 'login_send_code' | 'login_sms' | 'login_np' | 'login_status' | 'logout'
    | 'user_header' | 'user_my_list'
    | 'playlist_info' | 'playlist_song' | 'album_info' | 'album_song'
    | 'singer_index' | 'singer_song' | 'singer_album' | 'singer_similar'
    | 'recommend_song' | 'recommend_playlist' | 'rank_index' | 'rank_info' | 'radio_song'
    | 'user_my_list_add' | 'user_my_list_edit' | 'user_my_list_remove'
    | 'user_my_list_song_add' | 'user_my_list_song_remove'
    | 'user_like_list' | 'user_like_add' | 'user_like_remove'
    | 'user_collect_list' | 'user_collect_add' | 'user_collect_remove' | 'user_home_page';

export type MiguParams = Record<string, unknown>;

export const MIGU_NEEDS_WEB = 'Migu requires the web build';
export const MIGU_REQUEST_FAILED = 'Migu web request failed';

// The Worker's error code, kept alongside the shared ProviderErrorCode so the
// login form can tell a rate-limited send from a generic outage, and the
// failure describer can quote the upstream business code.
export class MiguRequestError extends OnlineProviderError {
    constructor(
        code: ProviderErrorCode,
        message: string,
        public readonly coreCode: string,
        public readonly upstreamCode?: string,
        retryAfterMs?: number,
    ) {
        super(code, message, 'migu', undefined, undefined, retryAfterMs);
    }
}

const getMiguWebApiBase = (): string => {
    const viteValue = typeof import.meta !== 'undefined' && import.meta.env?.MODE !== 'test'
        ? String((import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_MIGU_API_BASE || '')
        : '';
    const processValue = typeof process !== 'undefined'
        ? String(process.env?.VITE_MIGU_API_BASE || '')
        : '';
    const value = viteValue || processValue;
    return value.trim().replace(/\/$/, '');
};

const readMiguWebSessionToken = (): string => readProviderSessionValue('migu', 'webSession') || '';
const rememberMiguWebSessionToken = (token: string): void => writeProviderSessionValue('migu', 'webSession', token);
const forgetMiguWebSessionToken = (): void => removeProviderSessionValue('migu', 'webSession');

type MiguWebPayload = {
    ok?: unknown;
    sessionToken?: unknown;
    data?: unknown;
    error?: { code?: unknown; message?: unknown };
};

// Worker codes that have no shared ProviderErrorCode of their own.
const mapCoreCode = (coreCode: string): ProviderErrorCode => {
    switch (coreCode) {
        case 'auth-required': return 'auth-required';
        case 'unsupported': return 'unsupported';
        case 'region-restricted': return 'region-restricted';
        case 'invalid-response': return 'invalid-response';
        case 'network': return 'network';
        case 'rate-limited': return 'unavailable';
        default: return 'unavailable';
    }
};

const payloadError = (payload: MiguWebPayload | null, status: number): MiguRequestError => {
    const coreCode = typeof payload?.error?.code === 'string' ? payload.error.code : '';
    const message = typeof payload?.error?.message === 'string' && payload.error.message
        ? payload.error.message
        : `Migu web request failed: ${status}`;
    const data = payload?.data && typeof payload.data === 'object' ? payload.data as Record<string, unknown> : {};
    const upstreamCode = typeof data.code === 'string' ? data.code
        : typeof data.cannotCode === 'string' ? data.cannotCode : undefined;
    const retryAfterMs = typeof data.retryAfterMs === 'number' ? data.retryAfterMs : undefined;
    return new MiguRequestError(mapCoreCode(coreCode), message, coreCode || 'unavailable', upstreamCode, retryAfterMs);
};

async function postMigu(operation: MiguOperation, params: MiguParams, token: string): Promise<{ status: number; payload: MiguWebPayload | null }> {
    let response: Response;
    try {
        response = await fetch(`${getMiguWebApiBase()}/request`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'content-type': 'application/json',
                ...(token ? { authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ operation, params }),
        });
    } catch (error) {
        throw new OnlineProviderError('network', MIGU_REQUEST_FAILED, 'migu', error);
    }
    const payload = await response.json().catch(() => null) as MiguWebPayload | null;
    if (typeof payload?.sessionToken === 'string' && payload.sessionToken) {
        rememberMiguWebSessionToken(payload.sessionToken);
    }
    return { status: response.status, payload };
}

export const getMiguTransportAvailability = () => (
    getMiguWebApiBase()
        ? { configured: true } as const
        : { configured: false, reason: 'runtime-unavailable' } as const
);

export async function requestMigu<T = unknown>(operation: MiguOperation, params: MiguParams = {}): Promise<T> {
    if (!getMiguTransportAvailability().configured) {
        throw new OnlineProviderError('unavailable', MIGU_NEEDS_WEB, 'migu');
    }
    let { status, payload } = await postMigu(operation, params, readMiguWebSessionToken());
    if (status === 401) {
        // The device token was rejected (rotated secret, stale channel): drop
        // it and retry once tokenless, which signs a fresh channel.
        forgetMiguWebSessionToken();
        ({ status, payload } = await postMigu(operation, params, ''));
    }
    if (!payload || typeof payload.ok !== 'boolean') {
        throw payloadError(payload, status);
    }
    if (!payload.ok) throw payloadError(payload, status);
    return payload.data as T;
}
