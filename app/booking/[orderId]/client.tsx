'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PayButton } from '@/components/PayButton';
import { initiatePayment } from '@/lib/api';
import { supabaseBrowser } from '@/lib/supabaseBrowser';

/** While a payment is pending, re-check every 3 s (the webhook may land any moment). */
export function StatusPoller({ every = 3000, max = 20 }: { every?: number; max?: number }) {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => { if (++n > max) clearInterval(id); else router.refresh(); }, every);
    return () => clearInterval(id);
  }, [router, every, max]);
  return null;
}

/** Real-time updates: listens on the Supabase Realtime channel "booking:<id>". The server
    broadcasts there whenever payment_status changes (webhook, refund, expiry), and the page
    re-renders with the new status — no reload. */
export function LiveStatus({ bookingId, status }: { bookingId: string; status: string }) {
  const router = useRouter();
  useEffect(() => {
    const sb = supabaseBrowser();
    const channel = sb.channel(`booking:${bookingId}`)
      .on('broadcast', { event: 'status' }, ({ payload }) => {
        if (payload?.paymentStatus && payload.paymentStatus !== status) router.refresh();
      })
      .subscribe();
    return () => { sb.removeChannel(channel); };
  }, [bookingId, status, router]);
  return null;
}

/** "Try again" after a failed payment: same booking, only its ID is sent.
    Locked on the first tap (a ref, so even a double-tap within one frame can't send twice). */
export function RetryPayment({ bookingId, total }: { bookingId: string; total: number }) {
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) { lock.current = false; setPaying(false); } };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);
  return (
    <>
      {error && <p className="small" role="alert" style={{ color: 'var(--destructive)' }}>{error}</p>}
      <PayButton amount={total} paying={paying} onPay={async () => {
        if (lock.current) return;
        lock.current = true; setPaying(true); setError(null);
        const r = await initiatePayment(bookingId);
        if (!r.ok) { setError(r.error); setPaying(false); lock.current = false; return; }
        window.location.href = r.data.paymentUrl;   // stays locked until the browser leaves
      }} />
    </>
  );
}
