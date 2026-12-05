import { OnlineProviderError } from '../../../types/onlineMusic';
import type { OnlineFailureDetail, OnlineFailureOperation } from '../../../types/onlineMusic';
import { MIGU_NEEDS_WEB, MiguRequestError } from './miguTransport';

// src/services/onlineMusic/migu/miguFailure.ts
// What a failed Migu audio/collection request hands to the shared failure
// rules. Region refusals (upstream cannotCode 440001) are terminal for the
// song, not a retryable outage: the case says so, with upstream's own words.

export const describeMiguFailure = (_operation: OnlineFailureOperation, error: unknown): OnlineFailureDetail | null => {
    if (!(error instanceof OnlineProviderError) || error.providerId !== 'migu') return null;
    if (error.message === MIGU_NEEDS_WEB) return { case: 'not-configured' };
    if (error.code === 'region-restricted') {
        return {
            case: 'region-restricted',
            message: error.message,
            ...(error instanceof MiguRequestError && error.upstreamCode ? { upstreamCode: error.upstreamCode } : {}),
        };
    }
    if (error.code === 'auth-required') return { case: 'sign-in-needed' };
    if (error.code === 'unsupported') return { case: 'not-configured' };
    if (error instanceof MiguRequestError && error.upstreamCode) return { upstreamCode: error.upstreamCode };
    return null;
};
