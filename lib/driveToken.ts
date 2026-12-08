// SERVER ONLY: the Google Drive refresh token saved by Admin → "Reconnect Google Drive".
import fs from 'node:fs';
import path from 'node:path';

export interface SavedDriveToken {
    refreshToken: string;
    /** The Google account that allowed access, when Google told us. */
    account?: string;
    savedAt: string;
}

/**
 * Kept in a private file next to the app (never committed: see .gitignore), so renewing
 * access needs no .env edit or restart. DRIVE_TOKEN_FILE can point elsewhere, e.g. a
 * mounted volume when the app runs in Docker.
 */
export const driveTokenFile = () =>
    process.env.DRIVE_TOKEN_FILE?.trim() || path.join(process.cwd(), '.deptdocs', 'google-drive-token.json');

export function readSavedDriveToken(): SavedDriveToken | null {
    try {
        const parsed = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ driveTokenFile(), 'utf8')) as Partial<SavedDriveToken>;
        if (typeof parsed.refreshToken !== 'string' || !parsed.refreshToken) return null;
        return {
            refreshToken: parsed.refreshToken,
            account: typeof parsed.account === 'string' ? parsed.account : undefined,
            savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
        };
    } catch {
        return null; // no file yet, or unreadable: fall back to GOOGLE_OAUTH_REFRESH_TOKEN
    }
}

export function saveDriveToken(refreshToken: string, account?: string): SavedDriveToken {
    const record: SavedDriveToken = { refreshToken, account, savedAt: new Date().toISOString() };
    const file = driveTokenFile();
    fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
    // Write then rename, so a crash never leaves half a file; readable by this user only.
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(record, null, 2), { mode: 0o600 });
    fs.renameSync(/*turbopackIgnore: true*/ tmp, file);
    return record;
}
