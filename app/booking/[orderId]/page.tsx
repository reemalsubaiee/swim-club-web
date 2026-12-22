import Link from 'next/link';
import { Calendar, CircleAlert, CircleCheck, Clock, LoaderCircle, MapPin, Users, Waves } from 'lucide-react';
import { group as groupOf, periodOf, season as seasonOf, shift as shiftOf } from '@/lib/data';
import { dateRange, fmt } from '@/lib/booking';
import { applyPaymentResult, getBooking } from '@/lib/store';
import { getPaymentStatus } from '@/lib/upayments';
import { ConfirmationToast } from '@/components/ConfirmationToast';
import { RetryPayment, StatusPoller } from './client';

export const metadata = { title: 'Your booking · Swim Club' };

const FAILED = ['NOT CAPTURED', 'CANCELED', 'FAILED', 'ERROR'];

/** UPayments sends the parent back here (returnUrl and cancelUrl) with ?track_id=…
    The query string is NOT trusted: we ask UPayments for the real status on the server. */
export default async function BookingResult({ params, searchParams }: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orderId } = await params;
  const q = await searchParams;
  let booking = await getBooking(orderId);

  if (!booking) {
    return (
      <main className="app"><div className="screen">
        <div className="done-hero"><h2>Booking not found</h2><p className="muted">Check the link, or start a new booking.</p></div>
      </div><div className="footer"><Link className="btn lg block" href="/">Back to seasons</Link></div></main>
    );
  }

  const trackId = (typeof q.track_id === 'string' && q.track_id) || booking.trackId;
  let checkFailed = false;
  if (booking.status === 'pending' && trackId) {
    try {
      const s = await getPaymentStatus(trackId);
      const terminal = s.result === 'CAPTURED' || (FAILED.includes(s.result) && s.status !== 'PENDING');
      booking = (await applyPaymentResult(orderId, { source: 'status-check', result: s.result, terminal, trackId, paymentId: s.payment_id ?? undefined })) ?? booking;
    } catch (err) {
      console.error('[booking] status check failed', err);
      checkFailed = true;
    }
  }

  const season = seasonOf(booking.seasonId), period = periodOf(booking.seasonId, booking.periodId);
  const sh = shiftOf(booking.shiftId), grp = groupOf(booking.groupId);
  const classLine = `${grp.name} · ${season.name} ${season.year}`;
  const ref = orderId.slice(-6).toUpperCase();

  const details = (
    <div className="card">
      <div style={{ fontWeight: 600, fontSize: 17 }}>{classLine}</div>
      <div className="detail"><Calendar size={18} />{period.name} · {dateRange(period.start, period.end)}</div>
      <div className="detail"><Clock size={18} />{sh.dayLabel} · {sh.time}</div>
      <div className="detail"><MapPin size={18} />{grp.pool}</div>
      <div className="detail"><Users size={18} />{booking.names.join(', ')}</div>
      <div className="sep" />
      {booking.discount > 0 && <div className="line discount"><span>Family discount</span><span>−{fmt(booking.discount)}</span></div>}
      <div className="line total"><span>{booking.status === 'paid' ? 'Paid' : 'Total'}</span><span>{fmt(booking.total)}</span></div>
    </div>
  );

  if (booking.status === 'paid') {
    return (
      <main className="app">
        <ConfirmationToast message="Payment received · Booking confirmed" />
        <div className="screen">
          <div className="done-hero">
            <span className="done-icon"><CircleCheck size={34} aria-hidden /></span>
            <h2>You&apos;re booked</h2>
            <p className="muted">Booking ref <span className="ref" style={{ color: 'var(--foreground)' }}>{ref}</span></p>
          </div>
          {details}
          <div className="alert"><Waves size={18} aria-hidden /><div><strong>What to bring</strong>Swimsuit, swim cap, goggles, towel and a water bottle.</div></div>
        </div>
        <div className="footer"><Link className="btn lg block outline" href="/">Book another class</Link></div>
      </main>
    );
  }

  if (booking.status === 'failed') {
    return (
      <main className="app">
        <div className="screen">
          <div className="done-hero">
            <span className="done-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><CircleAlert size={34} aria-hidden /></span>
            <h2>Payment didn&apos;t go through</h2>
            <p className="muted">No money was taken. You can try again with the same details.</p>
          </div>
          {details}
        </div>
        <div className="footer">
          <RetryPayment booking={{ seasonId: booking.seasonId, periodId: booking.periodId, shiftId: booking.shiftId, groupId: booking.groupId, names: booking.names, method: booking.method }} total={booking.total} />
          <Link className="btn ghost block" href="/">Start over</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="app">
      <StatusPoller />
      <div className="screen">
        <div className="done-hero">
          <span className="done-icon" style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}><LoaderCircle size={34} className="spin" aria-hidden /></span>
          <h2>Checking your payment…</h2>
          <p className="muted">{checkFailed ? 'We couldn’t reach the payment service yet. This page will keep checking.' : 'This usually takes a few seconds. Please don’t pay again.'}</p>
        </div>
        {details}
      </div>
    </main>
  );
}
