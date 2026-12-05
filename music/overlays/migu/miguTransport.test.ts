import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OnlineProviderError } from '@/types/onlineMusic';
import { describeMiguFailure } from '@/services/onlineMusic/migu/miguFailure';
import { MiguRequestError, requestMigu } from '@/services/onlineMusic/migu/miguTransport';

// test/unit/onlineMusic/miguTransport.test.ts

const storage = new Map<string, string>();

const jsonResponse = (status: number, payload: unknown): Response => ({
    status,
    json: async () => payload,
} as Response);

beforeEach(() => {
    storage.clear();
    process.env.VITE_MIGU_API_BASE = '/api/migu';
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); },
        removeItem: (key: string) => { storage.delete(key); },
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.VITE_MIGU_API_BASE;
});

const rejectionOf = (promise: Promise<unknown>) => promise.then(
    () => { throw new Error('expected requestMigu to reject'); },
    (caught: unknown) => caught as MiguRequestError,
);

describe('Migu transport', () => {
    it('posts the operation with the stored device token and keeps the rotated one', async () => {
        storage.set('online_provider:migu:webSession', 'token-1');
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, data: { items: [] }, sessionToken: 'token-2' }));
        vi.stubGlobal('fetch', fetchMock);
        await expect(requestMigu('search', { text: '晴天', page: 1 })).resolves.toEqual({ items: [] });
        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
        expect((init.headers as Record<string, string>).authorization).toBe('Bearer token-1');
        expect(JSON.parse(String(init.body))).toEqual({ operation: 'search', params: { text: '晴天', page: 1 } });
        expect(storage.get('online_provider:migu:webSession')).toBe('token-2');
    });

    it('clears a rejected device token and retries once tokenless', async () => {
        storage.set('online_provider:migu:webSession', 'stale');
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(401, { ok: false, error: { code: 'auth-required', message: 'Device session token is invalid' } }))
            .mockResolvedValueOnce(jsonResponse(200, { ok: true, data: { loggedIn: false }, sessionToken: 'fresh' }));
        vi.stubGlobal('fetch', fetchMock);
        await expect(requestMigu('login_status')).resolves.toEqual({ loggedIn: false });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        const [, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
        expect((secondInit.headers as Record<string, string>).authorization).toBeUndefined();
        expect(storage.get('online_provider:migu:webSession')).toBe('fresh');
    });

    it('surfaces a region refusal as a terminal region-restricted failure with upstream words', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, {
            ok: false,
            error: { code: 'region-restricted', message: '抱歉，应版权方要求，该内容暂无法在当前地区提供服务' },
            data: { cannotCode: '440001', freeListenType: '0' },
            sessionToken: 'token-1',
        })));
        const error = await rejectionOf(requestMigu('url', { contentId: '1', copyrightId: '2', toneFlag: 'PQ' }));
        expect(error).toBeInstanceOf(OnlineProviderError);
        expect(error).toMatchObject({ code: 'region-restricted', providerId: 'migu', upstreamCode: '440001' });
        expect(describeMiguFailure('audio', error)).toEqual({
            case: 'region-restricted',
            message: '抱歉，应版权方要求，该内容暂无法在当前地区提供服务',
            upstreamCode: '440001',
        });
    });

    it('keeps the rate-limit core code and cooldown for the login form', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, {
            ok: false,
            error: { code: 'rate-limited', message: '验证码发送太频繁，请稍后再试' },
            data: { retryAfterMs: 42000 },
        })));
        const error = await rejectionOf(requestMigu('login_send_code', { phone: '13800000000' }));
        expect(error).toMatchObject({ code: 'unavailable', coreCode: 'rate-limited', retryAfterMs: 42000 });
    });

    it('reports runtime-unavailable without a web API base', async () => {
        delete process.env.VITE_MIGU_API_BASE;
        const error = await rejectionOf(requestMigu('search', { text: 'x' }));
        expect(error).toMatchObject({ code: 'unavailable', providerId: 'migu' });
        expect(describeMiguFailure('audio', error)).toEqual({ case: 'not-configured' });
    });
});
