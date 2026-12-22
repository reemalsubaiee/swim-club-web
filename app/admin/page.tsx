'use client';
/* Admin: sign in (Supabase Auth), see the latest bookings in every state, refund a paid one.
   - Live: listens on the PRIVATE Realtime topic "admin:bookings" (only web_admins may join).
     The database broadcasts there on every payment_status change, so a badge flips to
     "Paid" the moment the webhook lands — no refresh.
   - Every action goes through an edge function that checks the user is in web_admins;
     the browser itself can't change payment_status (RLS + a trigger block it). */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { LoaderCircle, LogOut, Radio, RotateCcw } from 'lucide-react';
import { supabaseBrowser } from '@/lib/supabaseBrowser';
import { FUNCTIONS_URL, type Booking } from '@/lib/api';
import { group as groupOf, season as seasonOf } from '@/lib/data';
import { fmt } from '@/lib/booking';

type Row = Booking & { createdAt: string; failureReason: string | null };

const LABEL: Record<Booking['paymentStatus'], string> = {
  pending: 'Pending', awaiting_payment: 'Awaiting payment', paid: 'Paid',
  failed: 'Failed', expired: 'Expired', refunded: 'Refunded',
};

function StatusBadge({ status }: { status: Booking['paymentStatus'] }) {
  return <span className={`badge status-${status}`}>{LABEL[status] ?? status}</span>;
}

export default function AdminPage() {
  const sb = supabaseBrowser();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const lock = useRef(false);

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, [sb]);

  const call = useCallback(async (path: string, init?: RequestInit) => {
    const res = await fetch(`${FUNCTIONS_URL}/${path}`, {
      ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Something went wrong.');
    return json;
  }, [session]);

  const load = useCallback(async () => {
    setError(null);
    try { setRows((await call('admin-bookings')).bookings); } catch (e) { setError((e as Error).message); setRows([]); }
  }, [call]);
  useEffect(() => { if (session) load(); else setRows(null); }, [session, load]);

  // Live updates on the private admin topic.
  useEffect(() => {
    if (!session) return;
    sb.realtime.setAuth(session.access_token);
    const channel = sb.channel('admin:bookings', { config: { private: true } })
      .on('broadcast', { event: 'status' }, async ({ payload }) => {
        const id = payload?.bookingId as string | undefined;
        if (!id) return;
        try {
          const [fresh] = (await call(`admin-bookings?bookingId=${encodeURIComponent(id)}`)).bookings as Row[];
          if (!fresh) return;
          setRows(r => {
            const list = r ?? [];
            return list.some(x => x.bookingId === id) ? list.map(x => (x.bookingId === id ? fresh : x)) : [fresh, ...list];
          });
          setFlash(id); setTimeout(() => setFlash(f => (f === id ? null : f)), 1700);
        } catch { /* next event or reload will catch up */ }
      })
      .subscribe((status) => setLive(status === 'SUBSCRIBED'));
    return () => { sb.removeChannel(channel); setLive(false); };
  }, [sb, session, call]);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) setError(error.message);
    setPassword('');
  };

  const refund = async (b: Row) => {
    if (lock.current) return;
    if (!window.confirm(`Refund ${fmt(b.total)} for ${b.names.join(', ')} (ref ${b.bookingId.slice(-6).toUpperCase()})? This can't be undone once processed.`)) return;
    lock.current = true; setBusy(b.bookingId); setError(null);
    try {
      const { booking } = await call('refund-payment', { method: 'POST', body: JSON.stringify({ bookingId: b.bookingId }) });
      setRows(r => r?.map(x => (x.bookingId === b.bookingId ? { ...x, ...booking } : x)) ?? null);
    } catch (e) { setError((e as Error).message); }
    lock.current = false; setBusy(null);
  };

  if (!ready) return <main className="app"><div className="screen"><p className="muted">Loading…</p></div></main>;

  if (!session) {
    return (
      <main className="app">
        <div className="screen">
          <h1 className="section-head" style={{ fontSize: 20 }}>Swim Club admin</h1>
          <form className="stack" onSubmit={signIn}>
            <div className="field"><label htmlFor="em">Email</label><input id="em" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} required /></div>
            <div className="field"><label htmlFor="pw">Password</label><input id="pw" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required /></div>
            {error && <p className="small" role="alert" style={{ color: 'var(--destructive)' }}>{error}</p>}
            <button className="btn lg block" type="submit">Sign in</button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="app">
      <div className="screen">
        <div className="line"><h1 className="section-head" style={{ fontSize: 20 }}>Bookings</h1>
          <button className="btn ghost" onClick={() => sb.auth.signOut()}><LogOut size={16} aria-hidden />Sign out</button></div>
        <p className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Radio size={14} aria-hidden style={{ color: live ? 'var(--success)' : 'var(--muted-fg)' }} />
          {live ? 'Live — statuses update by themselves' : 'Connecting to live updates…'} · {session.user.email}
        </p>
        <div className="row" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(Object.keys(LABEL) as Booking['paymentStatus'][]).map(s => <StatusBadge key={s} status={s} />)}
        </div>
        {error && <p className="small" role="alert" style={{ color: 'var(--destructive)' }}>{error}</p>}
        {rows === null && <p className="muted">Loading…</p>}
        {rows?.length === 0 && !error && <p className="muted">No bookings yet.</p>}
        <div className="stack">
          {rows?.map(b => (
            <div className={`card${flash === b.bookingId ? ' flash' : ''}`} key={b.bookingId} style={{ gap: 8 }}>
              <div className="line"><strong>{groupOf(b.groupId).name} · {seasonOf(b.seasonId).name} {seasonOf(b.seasonId).year}</strong>
                <StatusBadge status={b.paymentStatus} /></div>
              <div className="small muted">Ref {b.bookingId.slice(-6).toUpperCase()} · {b.names.join(', ')} · {new Date(b.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuwait' })}</div>
              {b.paymentStatus === 'failed' && b.failureReason && <div className="small" style={{ color: 'var(--destructive)' }}>{b.failureReason}</div>}
              <div className="line"><span>{fmt(b.total)}</span>
                {b.paymentStatus === 'paid'
                  ? <button className="btn outline" disabled={busy !== null} onClick={() => refund(b)}>
                      {busy === b.bookingId ? <><LoaderCircle size={16} className="spin" aria-hidden />Refunding…</> : <><RotateCcw size={16} aria-hidden />Refund</>}
                    </button>
                  : b.paymentStatus === 'refunded'
                    ? <span className="small muted">Refunded {b.refundedAt ? new Date(b.refundedAt).toLocaleDateString('en-GB') : ''}</span>
                    : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
