import { Waves } from 'lucide-react';

/** The club lockup: Waves icon on a white tile beside "Swim Club". */
export function ClubMark() {
  return (
    <span className="mark">
      <span className="mark-tile"><Waves size={20} aria-hidden /></span>
      <span className="mark-name">Swim Club</span>
    </span>
  );
}
