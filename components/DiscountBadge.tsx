import { Sparkles } from 'lucide-react';
import { discountRate } from '@/lib/booking';

/** Family discount pill: "10% family discount" for 2 kids, 15% for 3+.
    With one child it nudges instead: "Add a 2nd child for 10% off". */
export function DiscountBadge({ kids }: { kids: number }) {
  const rate = discountRate(kids);
  if (rate === 0) return <span className="badge outline"><Sparkles size={12} strokeWidth={2.5} aria-hidden />Add a 2nd child for 10% off</span>;
  return <span className="badge accent"><Sparkles size={12} strokeWidth={2.5} aria-hidden />{Math.round(rate * 100)}% family discount</span>;
}
