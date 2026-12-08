'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle, CloudOff, Loader2, RefreshCw } from 'lucide-react';
import type { DriveStatus } from '@/app/api/drive/status/route';

/** Admin page: Google Drive status and the "Reconnect Google Drive" button. */
export default function DriveConnection() {
    const [status, setStatus] = useState<DriveStatus | null>(null);
    const [loading, setLoading] = useState(true);
    // Outcome of a reconnect, from /admin?drive=connected|error&reason=...
    const [result, setResult] = useState<{ ok: boolean; reason?: string } | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/drive/status', { cache: 'no-store' });
            if (res.ok) setStatus(await res.json());
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const drive = params.get('drive');
        const outcome = drive === 'connected' || drive === 'error' ? { ok: drive === 'connected', reason: params.get('reason') ?? undefined } : null;
        if (outcome) {
            params.delete('drive');
            params.delete('reason');
            const rest = params.toString();
            window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
        }
        void (async () => {
            await load();
            if (outcome) setResult(outcome);
        })();
    }, [load]);

    const reconnect = status?.canConnect && status.mode !== 'service' && (
        <a href="/api/drive/connect"
            className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 whitespace-nowrap ${status.working ? 'bg-gray-100 text-gray-700 hover:bg-gray-200' : 'bg-[#3b5998] text-white hover:bg-[#2d4373]'}`}>
            <RefreshCw size={16} /> Reconnect Google Drive
        </a>
    );

    return (
        <div className="mb-8 space-y-3">
            {result && (
                <div className={`p-4 rounded-2xl border text-sm font-medium ${result.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
                    {result.ok ? 'Google Drive is connected again. Approved reports will be saved to Drive.' : <>Could not connect Google Drive: {result.reason || 'unknown error'}</>}
                </div>
            )}

            <div className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${loading || !status ? 'bg-white border-gray-100' : status.working ? 'bg-white border-gray-100' : 'bg-amber-50 border-amber-200'}`}>
                <div className="flex items-center gap-3 text-sm min-w-0">
                    {loading || !status ? (
                        <><Loader2 size={18} className="animate-spin text-gray-400" /><span className="text-gray-500">Checking Google Drive…</span></>
                    ) : status.working ? (
                        <><CheckCircle size={18} className="text-green-600 shrink-0" />
                            <span className="text-gray-700"><b>Google Drive connected</b>{status.account ? <> as {status.account}</> : null}</span></>
                    ) : (
                        <><CloudOff size={18} className="text-amber-600 shrink-0" />
                            <span className="text-amber-900"><b>Google Drive is not working.</b> {status.problem}</span></>
                    )}
                </div>
                {!loading && reconnect}
            </div>

            {!loading && status && !status.working && status.canConnect && status.mode !== 'service' && (
                <p className="text-xs text-gray-500 px-1">
                    Press Reconnect, choose the Google account that keeps the reports (e.g. christadse@gmail.com) and allow access.
                    If Google shows <i>redirect_uri_mismatch</i>, add <code className="bg-gray-100 px-1 rounded">{status.redirectUri}</code> under
                    Authorized redirect URIs of the OAuth client in Google Cloud.
                </p>
            )}
            {!loading && status && !status.canConnect && status.mode !== 'service' && (
                <p className="text-xs text-gray-500 px-1">To connect Drive from here, set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in .env and restart the app.</p>
            )}
        </div>
    );
}
