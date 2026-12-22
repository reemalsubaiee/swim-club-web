import { ChevronRight } from 'lucide-react';
import type { Season } from '@/lib/data';
import { dateRange } from '@/lib/booking';
import { Icon } from './Icon';

/** A tappable season row: tinted season icon, name, dates, status badge. */
export function SeasonCard({ season, onSelect }: { season: Season; onSelect: (id: string) => void }) {
  const full = season.periods.find(p => p.id === 'full')!;
  return (
    <button type="button" className="rowcard" onClick={() => onSelect(season.id)}>
      <span className={`tile ${season.key}`}><Icon name={season.icon} size={22} /></span>
      <span className="body">
        <span className="title">{season.name} {season.year}</span>
        <span className="sub">{dateRange(full.start, full.end)} · {full.weeks} weeks</span>
        <span className={`badge ${season.tagTone}`} style={{ marginTop: 4 }}>{season.tag}</span>
      </span>
      <ChevronRight className="chev" size={18} aria-hidden />
    </button>
  );
}
