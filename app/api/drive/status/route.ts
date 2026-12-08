import { NextResponse } from 'next/server';
import { forbidden, getAuthContext, unauthorized } from '@/lib/auth';
import { createDriveClient, describeDriveError, driveMode, driveOAuthConfigured, driveRefreshToken } from '@/lib/drive';
import { driveRedirectUri } from '@/lib/driveConnect';
import { readSavedDriveToken } from '@/lib/driveToken';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export interface DriveStatus {
    mode: 'account' | 'service' | null;
    /** An admin can (re)connect from the app. */
    canConnect: boolean;
    working: boolean;
    problem?: string;
    account?: string;
    savedAt?: string;
    redirectUri: string;
}

/** Admin page: is Google Drive archiving working, and with which account. */
export async function GET(req: Request) {
    const ctx = await getAuthContext();
    if (!ctx) return unauthorized();
    if (!ctx.isAdmin) return forbidden();

    const mode = driveMode();
    const saved = driveRefreshToken()?.source === 'saved' ? readSavedDriveToken() : null;
    const status: DriveStatus = {
        mode, canConnect: driveOAuthConfigured(), working: false, redirectUri: driveRedirectUri(req.url),
        account: saved?.account, savedAt: saved?.savedAt,
    };
    if (!mode) {
        status.problem = 'Google Drive is not connected yet.';
        return NextResponse.json(status);
    }
    try {
        // A cheap call that fails at once when access has expired.
        const about = await createDriveClient(mode).about.get({ fields: 'user(emailAddress)' });
        status.working = true;
        status.account = about.data.user?.emailAddress ?? status.account;
    } catch (error) {
        status.problem = describeDriveError(error);
    }
    return NextResponse.json(status);
}
