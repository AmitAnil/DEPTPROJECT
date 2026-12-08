import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSavedDriveToken, saveDriveToken } from '@/lib/driveToken';
import { driveMode, driveRefreshToken } from '@/lib/drive';
import { adminResultUrl, driveRedirectUri, sameState } from '@/lib/driveConnect';

describe('Google Drive key saved from the admin page', () => {
    let dir: string;
    const keep = { ...process.env };
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drive-'));
        process.env.DRIVE_TOKEN_FILE = path.join(dir, 'sub', 'token.json');
        process.env.GOOGLE_OAUTH_CLIENT_ID = 'id';
        process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'secret';
        delete process.env.GOOGLE_OAUTH_REFRESH_TOKEN;
        delete process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
    });
    afterEach(() => {
        process.env = { ...keep };
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('is not connected without any key', () => {
        expect(readSavedDriveToken()).toBeNull();
        expect(driveMode()).toBeNull();
    });

    it('falls back to the .env key', () => {
        process.env.GOOGLE_OAUTH_REFRESH_TOKEN = 'from-env';
        expect(driveRefreshToken()).toEqual({ token: 'from-env', source: 'env' });
        expect(driveMode()).toBe('account');
    });

    it('prefers the key saved from the admin page, and keeps it private', () => {
        process.env.GOOGLE_OAUTH_REFRESH_TOKEN = 'old-expired';
        saveDriveToken('fresh', 'christadse@gmail.com');
        expect(driveRefreshToken()).toEqual({ token: 'fresh', source: 'saved' });
        expect(readSavedDriveToken()).toMatchObject({ refreshToken: 'fresh', account: 'christadse@gmail.com' });
        if (process.platform !== 'win32') expect(fs.statSync(process.env.DRIVE_TOKEN_FILE!).mode & 0o077).toBe(0);
    });

    it('ignores a damaged file', () => {
        fs.mkdirSync(path.dirname(process.env.DRIVE_TOKEN_FILE!), { recursive: true });
        fs.writeFileSync(process.env.DRIVE_TOKEN_FILE!, '{not json');
        expect(readSavedDriveToken()).toBeNull();
    });
});

describe('connect flow helpers', () => {
    it('builds the callback address from the site the admin is on', () => {
        expect(driveRedirectUri('http://localhost:3000/api/drive/connect')).toBe('http://localhost:3000/api/drive/callback');
        expect(driveRedirectUri('https://docs.example.edu/api/drive/connect?x=1')).toBe('https://docs.example.edu/api/drive/callback');
    });
    it('compares the sign-in state safely', () => {
        expect(sameState('abc', 'abc')).toBe(true);
        expect(sameState('abc', 'abd')).toBe(false);
        expect(sameState('abc', undefined)).toBe(false);
        expect(sameState('', '')).toBe(false);
    });
    it('reports the outcome on the admin page', () => {
        expect(adminResultUrl('http://localhost:3000/api/drive/callback?code=1', 'error', 'nope').toString())
            .toBe('http://localhost:3000/admin?drive=error&reason=nope');
    });
});
