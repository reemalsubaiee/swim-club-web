import Link from 'next/link';
import { Calendar, CircleAlert, CircleCheck, Clock, LoaderCircle, MapPin, RotateCcw, Users, Waves } from 'lucide-react';
import { group as groupOf, periodOf, season as seasonOf, shift as shiftOf } from '@/lib/data';
import { dateRange, fmt } from '@/lib/booking';
import { bookingStatus } from '@/lib/api';
import { ConfirmationToast } from '@/components/ConfirmationToast';
import { LiveStatus, RetryPayment, StatusPoller } from './client';

export const metadata = { title: 'Your booking · Swim Club' };

/** UPayments sends the parent back here (returnUrl and cancelUrl) with ?result=…&track_id=…
    The query string is IGNORED: pasting ?status=success or ?result=CAPTURED changes nothing.
    The page shows what the database says; only the signed webhook can mark a booking paid.
    <LiveStatus> keeps the page current: a refund (or a late webhook) shows up without reloading. */
export default async function BookingResult({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const r = await bookingStatus(orderId);
  const booking = r.ok ? r.data.booking : null;
  const checkFailed = !r.ok;

  if (!booking) {
    return (
      <main className="app"><div className="screen">
        {!r.ok && r.error !== 'Booking not found.' && <StatusPoller />}
        <div className="done-hero">{!r.ok && r.error !== 'Booking not found.'
          ? <><h2>We couldn&apos;t load your booking</h2><p className="muted">{r.error} This page will try again.</p></>
          : <><h2>Booking not found</h2><p className="muted">Check the link, or start a new booking.</p></>}</div>
      </div><div className="footer"><Link className="btn lg block" href="/">Back to seasons</Link></div></main>
    );
  }

  const live = <LiveStatus bookingId={booking.bookingId} status={booking.paymentStatus} />;
  const season = seasonOf(booking.seasonId), period = periodOf(booking.seasonId, booking.periodId);
  const sh = shiftOf(booking.shiftId), grp = groupOf(booking.groupId);
  const classLine = `${grp.name} · ${season.name} ${season.year}`;
  const ref = orderId.slice(-6).toUpperCase();
  const label = booking.paymentStatus === 'paid' ? 'Paid' : booking.paymentStatus === 'refunded' ? 'Refunded' : 'Total';

  const details = (
    <div className="card">
      <div style={{ fontWeight: 600, fontSize: 17 }}>{classLine}</div>
      <div className="detail"><Calendar size={18} />{period.name} · {dateRange(period.start, period.end)}</div>
      <div className="detail"><Clock size={18} />{sh.dayLabel} · {sh.time}</div>
      <div className="detail"><MapPin size={18} />{grp.pool}</div>
      <div className="detail"><Users size={18} />{booking.names.join(', ')}</div>
      <div className="sep" />
      {booking.discount > 0 && <div className="line discount"><span>Family discount</span><span>−{fmt(booking.discount)}</span></div>}
      <div className="line total"><span>{label}</span><span>{fmt(booking.paymentStatus === 'refunded' ? booking.refundedAmount ?? booking.total : booking.total)}</span></div>
    </div>
  );

  if (booking.paymentStatus === 'refunded') {
    const when = booking.refundedAt ? new Date(booking.refundedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuwait' }) : '';
    return (
      <main className="app">
        {live}
        <ConfirmationToast message="Your booking was refunded" />
        <div className="screen">
          <div className="done-hero">
            <span className="done-icon" style={{ background: 'var(--accent)', color: 'var(--accent-fg)' }}><RotateCcw size={32} aria-hidden /></span>
            <h2>Booking refunded</h2>
            <p className="muted">Booking ref <span className="ref" style={{ color: 'var(--foreground)' }}>{ref}</span>{when && ` · ${when}`}</p>
          </div>
          {details}
          <div className="alert"><RotateCcw size={18} aria-hidden /><div><strong>When the money arrives</strong>KNET refunds usually reach your account within 4 hours; card refunds can take up to 14 days.</div></div>
        </div>
        <div className="footer"><Link className="btn lg block outline" href="/">Book another class</Link></div>
      </main>
    );
  }

  if (booking.paymentStatus === 'paid') {
    return (
      <main className="app">
        {live}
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

  if (booking.paymentStatus === 'expired') {
    return (
      <main className="app">
        <div className="screen">
          <div className="done-hero">
            <span className="done-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><Clock size={34} aria-hidden /></span>
            <h2>This booking has expired</h2>
            <p className="muted">It wasn&apos;t paid in time, so the spots were released. No money was taken.</p>
          </div>
          {details}
        </div>
        <div className="footer"><Link className="btn lg block" href="/">Book again</Link></div>
      </main>
    );
  }

  if (booking.paymentStatus === 'failed') {
    return (
      <main className="app">
        {live}
        <div className="screen">
          <div className="done-hero">
            <span className="done-icon" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}><CircleAlert size={34} aria-hidden /></span>
            <h2>Payment didn&apos;t go through</h2>
            <p className="muted">No money was taken. You can try again with the same details.</p>
          </div>
          {details}
        </div>
        <div className="footer">
          <RetryPayment bookingId={booking.bookingId} total={booking.total} />
          <Link className="btn ghost block" href="/">Start over</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="app">
      {live}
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
