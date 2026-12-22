'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PayButton } from '@/components/PayButton';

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

/** Shared by the booking flow and the "try again" screen: create a charge, then go to UPayments. */
export async function startPayment(booking: object): Promise<string | null> {
  const res = await fetch('/api/pay', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(booking) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.link) return json.error ?? 'Something went wrong. Please try again.';
  window.location.href = json.link;
  return null;
}

export function RetryPayment({ booking, total }: { booking: object; total: number }) {
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <p className="small" role="alert" style={{ color: 'var(--destructive)' }}>{error}</p>}
      <PayButton amount={total} paying={paying} onPay={async () => {
        setPaying(true); setError(null);
        const err = await startPayment(booking);
        if (err) { setError(err); setPaying(false); }
      }} />
    </>
  );
}
