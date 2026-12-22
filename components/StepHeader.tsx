import { ChevronLeft } from 'lucide-react';

export const STEPS = ['Class', 'Children', 'Review', 'Pay'] as const;

/** Sticky flow header: back button, "Step n of 4", title and a 4-segment progress bar. */
export function StepHeader({ step, title, onBack }: { step: number; title: string; onBack: () => void }) {
  return (
    <header className="stephead">
      <div className="top">
        <button type="button" className="btn ghost icon" aria-label="Go back" onClick={onBack}><ChevronLeft size={20} /></button>
        <div>
          <div className="cap">Step {step + 1} of {STEPS.length} · {STEPS[step]}</div>
          <h1 className="ttl">{title}</h1>
        </div>
      </div>
      <ol className="steps" aria-label="Booking progress">
        {STEPS.map((s, i) => <li key={s} className={`${i <= step ? 'done' : ''} ${i === step ? 'now' : ''}`}>{s}</li>)}
      </ol>
    </header>
  );
}

/** Sticky bottom bar that holds the screen's one primary action. */
export function Footer({ children }: { children: React.ReactNode }) {
  return <div className="footer">{children}</div>;
}
