'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Calendar, Clock, LoaderCircle, MapPin, Sparkles, Users } from 'lucide-react';
import { GROUPS, MAX_KIDS, SEASONS, SHIFTS, group as groupOf, periodOf, season as seasonOf, shift as shiftOf, type PeriodId } from '@/lib/data';
import { dateRange, discountRate, fmt, spotsLeft, totals, unitPrice } from '@/lib/booking';
import { createBooking, initiatePayment, type Booking } from '@/lib/api';
import { ClubMark } from '@/components/ClubMark';
import { SeasonCard } from '@/components/SeasonCard';
import { Chips } from '@/components/Chips';
import { GroupTicket } from '@/components/GroupTicket';
import { ChildStepper } from '@/components/ChildStepper';
import { DiscountBadge } from '@/components/DiscountBadge';
import { PayButton } from '@/components/PayButton';
import { Footer, StepHeader } from '@/components/StepHeader';

type Step = 'seasons' | 'class' | 'children' | 'review' | 'pay';
const FLOW: Step[] = ['class', 'children', 'review', 'pay'];

export default function Home() {
  const [step, setStep] = useState<Step>('seasons');
  const [seasonId, setSeasonId] = useState(SEASONS[0].id);
  const [periodId, setPeriodId] = useState<PeriodId>('p1');
  const [shiftId, setShiftId] = useState(SHIFTS[0].id);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [names, setNames] = useState<string[]>(['']);
  const [booking, setBooking] = useState<Booking | null>(null);   // saved + priced by the server
  const [saving, setSaving] = useState(false);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /* Locks set synchronously on the first tap: a fast double-tap can't send two requests
     (React state updates too late for that). Released only on error or when coming back. */
  const confirmLock = useRef(false);
  const payLock = useRef(false);

  /* ---- navigation: each step is a browser history entry so the phone's back gesture works ---- */
  const stepRef = useRef(step);
  stepRef.current = step;
  const show = (s: Step) => { setStep(s); window.scrollTo(0, 0); };
  const go = (s: Step) => { history.pushState({ step: s }, ''); show(s); };
  const back = () => history.back();
  const reset = useCallback(() => {
    setGroupId(null); setNames(['']); setPeriodId('p1'); setShiftId(SHIFTS[0].id); setBooking(null); setError(null);
  }, []);
  useEffect(() => {
    if (!history.state?.step) history.replaceState({ step: 'seasons' }, '');
    const onPop = (e: PopStateEvent) => show((e.state?.step as Step) ?? 'seasons');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  /* ---- derived ---- */
  const season = seasonOf(seasonId);
  const period = periodOf(seasonId, periodId);
  const sh = shiftOf(shiftId);
  const grp = groupId ? groupOf(groupId) : null;
  const spots = groupId ? spotsLeft(seasonId, periodId, shiftId, groupId) : 0;
  const maxKids = Math.max(1, Math.min(MAX_KIDS, spots));
  const kids = names.length;
  const unit = groupId ? unitPrice(groupId, seasonId, periodId) : 0;
  const t = totals(unit, kids);
  const namesOk = names.every(n => n.trim().length > 0);

  /* keep the selection valid when period/shift changes */
  const pickClass = (p: PeriodId, s: string) => {
    setPeriodId(p); setShiftId(s);
    if (groupId) {
      const left = spotsLeft(seasonId, p, s, groupId);
      if (left === 0) setGroupId(null);
      else if (names.length > left) setNames(names.slice(0, left));
    }
  };
  const setKidCount = (n: number) => setNames(prev => (n > prev.length ? [...prev, ...Array(n - prev.length).fill('')] : prev.slice(0, n)));

  const startSeason = (id: string) => { reset(); setSeasonId(id); go('class'); };
  /* Confirm: the create-booking edge function saves the booking and prices it from the database. */
  const confirmBooking = async () => {
    if (!groupId || confirmLock.current) return;
    confirmLock.current = true; setSaving(true); setError(null);
    const r = await createBooking({ seasonId, periodId, shiftId, groupId, names: names.map(n => n.trim()) });
    setSaving(false); confirmLock.current = false;
    if (!r.ok) { setError(r.error); return; }
    setBooking(r.data.booking);
    go('pay');
  };
  /* Pay Now: sends ONLY the booking ID. initiate-payment looks up the price and returns the UPayments URL. */
  const payNow = async () => {
    if (!booking || payLock.current) return;
    payLock.current = true; setPaying(true); setError(null);   // disabled from the first tap…
    const r = await initiatePayment(booking.bookingId);
    if (!r.ok) { setError(r.error); setPaying(false); payLock.current = false; return; }
    window.location.href = r.data.paymentUrl;                   // …and stays disabled until the redirect
  };
  /* Coming back from the UPayments page with the browser's back button: re-enable Pay. */
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) { payLock.current = false; setPaying(false); } };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const flowIndex = FLOW.indexOf(step);
  const classLine = grp ? `${grp.name} · ${season.name} ${season.year}` : '';

  return (
    <main className="app">
      {/* ---------------- 1. Seasons ---------------- */}
      {step === 'seasons' && (
        <>
          <section className="hero">
            <svg className="hero-waves" width="260" height="140" viewBox="0 0 260 140" aria-hidden>
              {[20, 60, 100].map(y => (
                <path key={y} d={`M0 ${y} q20 -20 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0`} fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
              ))}
            </svg>
            <ClubMark />
            <span className="eyebrow">Booking open for 2027</span>
            <h1>Make a splash this season</h1>
            <p>Small groups and qualified coaches for ages 3 to 17.</p>
          </section>
          <div className="sheet">
            <div className="screen" style={{ paddingTop: 0 }}>
              <div className="section">
                <h2 className="section-head">Swimming seasons</h2>
                <div className="stack">
                  {SEASONS.map(s => <SeasonCard key={s.id} season={s} onSelect={startSeason} />)}
                </div>
              </div>
              <div className="alert" role="note">
                <Sparkles size={18} aria-hidden />
                <div><strong>Family discount</strong>Book 2 children and save 10%. Book 3 or more and save 15%.</div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ---------------- 2. Period, shift, group ---------------- */}
      {step === 'class' && (
        <>
          <StepHeader step={flowIndex} title={`${season.name} ${season.year}`} onBack={back} />
          <div className="screen">
            <Chips label="Period" value={periodId} onChange={id => pickClass(id as PeriodId, shiftId)}
              options={season.periods.map(p => ({ id: p.id, label: p.name, sub: `${p.weeks} weeks` }))} />
            <p className="small muted" style={{ marginTop: -6 }}>{dateRange(period.start, period.end)}</p>
            <Chips label="Time" value={shiftId} onChange={id => pickClass(periodId, id)}
              options={SHIFTS.map(s => ({ id: s.id, label: s.name, sub: `${s.dayLabel}\n${s.time}`, icon: s.icon }))} />
            <div className="section">
              <h3 className="section-head" id="groups-head">Age group</h3>
              <div className="stack" role="radiogroup" aria-labelledby="groups-head">
                {GROUPS.map(g => (
                  <GroupTicket key={g.id} group={g} weeks={period.weeks} price={unitPrice(g.id, seasonId, periodId)}
                    spots={spotsLeft(seasonId, periodId, shiftId, g.id)} selected={g.id === groupId} onSelect={setGroupId} />
                ))}
              </div>
            </div>
          </div>
          <Footer>
            <button type="button" className="btn lg block" disabled={!groupId} onClick={() => go('children')}>
              {groupId ? <>Continue <ArrowRight size={18} aria-hidden /></> : 'Choose an age group'}
            </button>
          </Footer>
        </>
      )}

      {/* ---------------- 3. Children ---------------- */}
      {step === 'children' && grp && (
        <>
          <StepHeader step={flowIndex} title="Who's swimming?" onBack={back} />
          <div className="screen">
            <div className="card">
              <ChildStepper count={kids} max={maxKids} onChange={setKidCount} />
              <DiscountBadge kids={kids} />
            </div>
            <div className="stack">
              {names.map((n, i) => (
                <div className="field" key={i}>
                  <label htmlFor={`kid-${i}`}>Child {i + 1}&apos;s name</label>
                  <input id={`kid-${i}`} value={n} autoComplete="off" autoCapitalize="words" enterKeyHint={i === kids - 1 ? 'done' : 'next'}
                    placeholder={['Layla', 'Omar', 'Sara', 'Yousef', 'Noor', 'Ali'][i]}
                    onChange={e => setNames(names.map((x, j) => (j === i ? e.target.value : x)))} />
                </div>
              ))}
            </div>
            <p className="small muted">{grp.name} is for ages {grp.min}–{grp.max}.</p>
          </div>
          <Footer>
            <div className="summary"><span>{kids} × {fmt(unit)}{t.rate > 0 && ` − ${Math.round(t.rate * 100)}%`}</span><b>{fmt(t.total)}</b></div>
            <button type="button" className="btn lg block" disabled={!namesOk} onClick={() => go('review')}>
              {namesOk ? <>Review booking <ArrowRight size={18} aria-hidden /></> : 'Add each child’s name'}
            </button>
          </Footer>
        </>
      )}

      {/* ---------------- 4. Review + discount ---------------- */}
      {step === 'review' && grp && (
        <>
          <StepHeader step={flowIndex} title="Check and confirm" onBack={back} />
          <div className="screen">
            <div className="card">
              <div style={{ fontWeight: 600, fontSize: 17 }}>{classLine}</div>
              <div className="detail"><Calendar size={18} />{period.name} · {dateRange(period.start, period.end)}</div>
              <div className="detail"><Clock size={18} />{sh.dayLabel} · {sh.time} · {grp.mins} min</div>
              <div className="detail"><MapPin size={18} />{grp.pool}</div>
              <div className="detail"><Users size={18} />{names.map(n => n.trim()).join(', ')}</div>
            </div>
            <div className="card">
              <div className="line"><span className="muted">{kids} {kids === 1 ? 'child' : 'children'} × {fmt(unit)}</span><span>{fmt(t.subtotal)}</span></div>
              {t.rate > 0 && <div className="line discount"><span>Family discount ({Math.round(t.rate * 100)}%)</span><span>−{fmt(t.discount)}</span></div>}
              <div className="sep" />
              <div className="line total"><span>Total</span><span>{fmt(t.total)}</span></div>
              <DiscountBadge kids={kids} />
            </div>
            {discountRate(kids) === 0.1 && kids < maxKids && (
              <div className="alert"><Sparkles size={18} aria-hidden /><div><strong>Save 15% with a third child</strong>Go back one step to add another swimmer.</div></div>
            )}
          </div>
          <Footer>
            {error && <p className="small" role="alert" style={{ color: 'var(--destructive)' }}>{error}</p>}
            <button type="button" className="btn lg block" disabled={saving} onClick={confirmBooking}>
              {saving ? <><LoaderCircle size={18} className="spin" aria-hidden />Saving your booking…</> : <>Confirm booking <ArrowRight size={18} aria-hidden /></>}
            </button>
          </Footer>
        </>
      )}

      {/* ---------------- 5. Booking confirmation + Pay Now ---------------- */}
      {step === 'pay' && grp && booking && (
        <>
          <StepHeader step={flowIndex} title="Booking confirmation" onBack={() => !paying && back()} />
          <div className="screen">
            <div className="alert" role="status">
              <Sparkles size={18} aria-hidden />
              <div><strong>Booking saved · ref {booking.bookingId.slice(-6).toUpperCase()}</strong>Pay within 30 minutes to keep these spots.</div>
            </div>
            <div className="card">
              <div style={{ fontWeight: 600, fontSize: 17 }}>{classLine}</div>
              <div className="detail"><Calendar size={18} />{period.name} · {dateRange(period.start, period.end)}</div>
              <div className="detail"><Clock size={18} />{sh.dayLabel} · {sh.time}</div>
              <div className="detail"><MapPin size={18} />{grp.pool}</div>
              <div className="detail"><Users size={18} />{booking.names.join(', ')}</div>
            </div>
            {/* Amounts below come from the server (create-booking), not from this page. */}
            <div className="card">
              <div className="line"><span className="muted">{booking.names.length} {booking.names.length === 1 ? 'child' : 'children'}</span><span>{fmt(booking.subtotal)}</span></div>
              {booking.discount > 0 && <div className="line discount"><span>Family discount</span><span>−{fmt(booking.discount)}</span></div>}
              <div className="sep" />
              <div className="line total"><span>To pay</span><span>{fmt(booking.total)}</span></div>
            </div>
            <p className="small muted">You&apos;ll pay on the secure UPayments page (KNET or card), then come back here. Test mode: no real money is taken.</p>
            {error && <p className="small" role="alert" style={{ color: 'var(--destructive)' }}>{error}</p>}
          </div>
          <Footer>
            <PayButton amount={booking.total} paying={paying} onPay={payNow} />
          </Footer>
        </>
      )}

    </main>
  );
}
