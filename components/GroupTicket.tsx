import { Check, Lock } from 'lucide-react';
import { CAP, type Group } from '@/lib/data';
import { fmt } from '@/lib/booking';

/** Age-group ticket in the group's own colour: focus, seats left, price stub. Full groups are disabled. */
export function GroupTicket({ group, price, weeks, spots, selected, onSelect }: {
  group: Group; price: number; weeks: number; spots: number; selected: boolean; onSelect: (id: string) => void;
}) {
  const full = spots === 0;
  return (
    <button type="button" role="radio" aria-checked={selected} disabled={full}
      className={`ticket ${group.key}`} onClick={() => onSelect(group.id)}>
      <span className="main">
        <span className="check">
          {full ? <Lock size={14} aria-hidden /> : selected && <Check size={16} strokeWidth={3} color={`var(--group-${group.key})`} aria-hidden />}
        </span>
        <span>
          <span className="name" style={{ display: 'block' }}>{group.name}</span>
          <span className="meta" style={{ display: 'block' }}>Ages {group.min}–{group.max} · {group.mins} min</span>
          <span className="focus" style={{ display: 'block' }}>{group.focus}</span>
          <span className="seats">
            <span aria-hidden>{Array.from({ length: CAP }, (_, i) => <i key={i} className={!full && i < CAP - spots ? 't' : ''} />)}</span>
            {full ? 'Full' : `${spots} ${spots === 1 ? 'spot' : 'spots'} left`}
          </span>
        </span>
      </span>
      <span className="stub">
        <span className="price">{fmt(price).replace(' KD', '')}</span>
        <span className="unit">KD · {weeks} weeks</span>
      </span>
    </button>
  );
}
