import type { IconName } from '@/lib/data';
import { Icon } from './Icon';

export interface ChipOption { id: string; label: string; sub?: string; icon?: IconName }

/** One selectable chip. Use inside <Chips> for a single-choice group. */
export function Chip({ option, selected, onSelect }: { option: ChipOption; selected: boolean; onSelect: (id: string) => void }) {
  return (
    <button type="button" role="radio" aria-checked={selected} className="chip" onClick={() => onSelect(option.id)}>
      <span className="chip-label">{option.icon && <Icon name={option.icon} size={15} />}{option.label}</span>
      {option.sub && <span className="chip-sub">{option.sub}</span>}
    </button>
  );
}

/** A labelled single-choice row of chips (period, shift, payment method). */
export function Chips({ label, options, value, onChange }: { label: string; options: ChipOption[]; value: string | null; onChange: (id: string) => void }) {
  return (
    <div className="section">
      <h3 className="section-head" id={`chips-${label}`}>{label}</h3>
      <div className="chips" role="radiogroup" aria-labelledby={`chips-${label}`}>
        {options.map(o => <Chip key={o.id} option={o} selected={o.id === value} onSelect={onChange} />)}
      </div>
    </div>
  );
}
