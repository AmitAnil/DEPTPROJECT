// SERVER ONLY: helpers for Admin → "Reconnect Google Drive" (Google's OAuth sign-in flow).
import { randomBytes, timingSafeEqual } from 'node:crypto';

export const DRIVE_STATE_COOKIE = 'deptdocs_drive_oauth_state';
export const DRIVE_CALLBACK_PATH = '/api/drive/callback';

/**
 * Where Google sends the admin back. It must be listed exactly under
 * "Authorized redirect URIs" of the OAuth client in Google Cloud.
 */
export const driveRedirectUri = (requestUrl: string) => new URL(DRIVE_CALLBACK_PATH, new URL(requestUrl).origin).toString();

export const newOAuthState = () => randomBytes(24).toString('hex');

export function sameState(a: string | undefined | null, b: string | undefined | null): boolean {
    if (!a || !b) return false;
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}

/** Admin page address with the outcome, e.g. /admin?drive=connected. */
export function adminResultUrl(requestUrl: string, result: 'connected' | 'error', reason?: string): URL {
    const url = new URL('/admin', new URL(requestUrl).origin);
    url.searchParams.set('drive', result);
    if (reason) url.searchParams.set('reason', reason.slice(0, 200));
    return url;
}
