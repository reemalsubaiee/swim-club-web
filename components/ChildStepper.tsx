import { Minus, Plus } from 'lucide-react';

/** − count + control for how many children to book. Big 44px targets for thumbs. */
export function ChildStepper({ count, min = 1, max, onChange }: { count: number; min?: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="stepper-row">
      <div>
        <div style={{ fontWeight: 600 }}>Children</div>
        <div className="small muted">{max} {max === 1 ? 'spot' : 'spots'} left in this class</div>
      </div>
      <div className="stepper">
        <button type="button" aria-label="Remove a child" disabled={count <= min} onClick={() => onChange(count - 1)}><Minus size={18} /></button>
        <output aria-live="polite" aria-label={`${count} children`}>{count}</output>
        <button type="button" aria-label="Add a child" disabled={count >= max} onClick={() => onChange(count + 1)}><Plus size={18} /></button>
      </div>
    </div>
  );
}
