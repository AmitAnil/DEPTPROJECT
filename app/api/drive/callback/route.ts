import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { drive as googleDrive } from '@googleapis/drive';
import { forbidden, getAuthContext, unauthorized } from '@/lib/auth';
import { describeDriveError, driveOAuthClient, resetArchiveFolderCache } from '@/lib/drive';
import { DRIVE_CALLBACK_PATH, DRIVE_STATE_COOKIE, adminResultUrl, driveRedirectUri, sameState } from '@/lib/driveConnect';
import { saveDriveToken } from '@/lib/driveToken';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Google sends the admin back here after "Allow"; saves the new refresh token. */
export async function GET(req: Request) {
    const ctx = await getAuthContext();
    if (!ctx) return unauthorized();
    if (!ctx.isAdmin) return forbidden();

    const params = new URL(req.url).searchParams;
    const jar = await cookies();
    const expected = jar.get(DRIVE_STATE_COOKIE)?.value;
    const done = (result: 'connected' | 'error', reason?: string) => {
        const res = NextResponse.redirect(adminResultUrl(req.url, result, reason));
        res.cookies.set(DRIVE_STATE_COOKIE, '', { path: DRIVE_CALLBACK_PATH, maxAge: 0 });
        return res;
    };

    if (params.get('error')) {
        return done('error', params.get('error') === 'access_denied' ? 'Access was not allowed on the Google screen.' : `Google said: ${params.get('error')}`);
    }
    if (!sameState(params.get('state'), expected)) {
        return done('error', 'The Google sign-in took too long or was started elsewhere. Please press Reconnect again.');
    }
    const code = params.get('code');
    if (!code) return done('error', 'Google did not return a sign-in code.');

    try {
        const client = driveOAuthClient(driveRedirectUri(req.url));
        const { tokens } = await client.getToken(code);
        if (!tokens.refresh_token) return done('error', 'Google did not give a long-term key. Please press Reconnect again.');
        if (tokens.scope && !tokens.scope.includes('drive.file')) {
            return done('error', 'Google Drive access was not ticked on the Google screen. Please press Reconnect and allow it.');
        }

        // Which account was connected (for the admin page); not essential.
        let account: string | undefined;
        try {
            client.setCredentials(tokens);
            const about = await googleDrive({ version: 'v3', auth: client }).about.get({ fields: 'user(emailAddress)' });
            account = about.data.user?.emailAddress ?? undefined;
        } catch { /* ignore */ }

        saveDriveToken(tokens.refresh_token, account);
        resetArchiveFolderCache();
        return done('connected');
    } catch (error) {
        console.error('Google Drive connect failed:', error);
        return done('error', describeDriveError(error));
    }
}
