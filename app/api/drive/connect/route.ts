import { NextResponse } from 'next/server';
import { forbidden, getAuthContext, unauthorized } from '@/lib/auth';
import { DRIVE_SCOPES, driveOAuthClient, driveOAuthConfigured } from '@/lib/drive';
import { DRIVE_CALLBACK_PATH, DRIVE_STATE_COOKIE, adminResultUrl, driveRedirectUri, newOAuthState } from '@/lib/driveConnect';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Admin → "Reconnect Google Drive": sends the admin to Google to allow DeptDocs access. */
export async function GET(req: Request) {
    const ctx = await getAuthContext();
    if (!ctx) return unauthorized();
    if (!ctx.isAdmin) return forbidden();
    if (!driveOAuthConfigured()) {
        return NextResponse.redirect(adminResultUrl(req.url, 'error', 'GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET are not set in .env.'));
    }

    const state = newOAuthState();
    const url = driveOAuthClient(driveRedirectUri(req.url)).generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent', // always return a new refresh token
        scope: DRIVE_SCOPES,
        state,
    });
    const res = NextResponse.redirect(url);
    res.cookies.set(DRIVE_STATE_COOKIE, state, {
        httpOnly: true,
        sameSite: 'lax',
        secure: new URL(req.url).protocol === 'https:',
        path: DRIVE_CALLBACK_PATH,
        maxAge: 600,
    });
    return res;
}
