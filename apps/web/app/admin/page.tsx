'use client';

import type { AdminDashboardView } from '@witches/shared-types';
import { useState } from 'react';
import { Notice, PageTitle } from '@/components/ui';
import { fetchAdminDashboard } from '@/services/api';

export default function AdminPage() {
  const [key, setKey] = useState('');
  const [data, setData] = useState<AdminDashboardView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setData(await fetchAdminDashboard(key.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That key was refused.');
    } finally {
      setBusy(false);
    }
  }

  const rows: Array<[string, string | number]> = data
    ? [
        ['Players', data.totalUsers],
        ['Guest sessions', data.guestSessions],
        ['Open rooms', data.activeRooms],
        ['Games running', data.activeGames],
        ['Games finished', data.completedGames],
        ['Player reports', data.reportedPlayersCount],
        ['Server', `${data.serverHealth.status}, up ${Math.round(data.serverHealth.uptimeSec / 60)} min, ${data.serverHealth.memoryMb} MB`],
        ['Database', `${data.databaseHealth.status}, ${data.databaseHealth.latencyMs} ms`],
        ...Object.entries(data.modeUsage).map(([m, n]): [string, number] => [`Games of ${m}`, n]),
      ]
    : [];

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <PageTitle lead="Totals and health only. Roles in running games are never shown here.">Server desk</PageTitle>
      {error && <div className="mb-5"><Notice>{error}</Notice></div>}
      {!data ? (
        <form onSubmit={load} className="max-w-md space-y-4">
          <label className="block">
            <span className="label">Admin key</span>
            <input className="field" type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" required />
          </label>
          <button type="submit" className="btn btn-ember" disabled={busy}>{busy ? 'Checking…' : 'Open'}</button>
        </form>
      ) : (
        <>
          <dl className="divide-y divide-bone/15 border-y border-bone/15 text-lg">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-6 py-2.5"><dt className="text-bone-dim">{k}</dt><dd className="text-right font-bold">{v}</dd></div>
            ))}
          </dl>
          <button type="button" className="btn btn-line mt-5" disabled={busy} onClick={() => void load()}>Refresh</button>
          <h2 className="mt-10 font-display text-2xl">Recent errors</h2>
          {data.recentErrors.length === 0 ? (
            <p className="text-bone-dim">None.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {data.recentErrors.map((e) => <li key={e.id} className="break-words"><span className="text-bone-dim">{new Date(e.timestamp).toLocaleString()}</span> {e.message}</li>)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
