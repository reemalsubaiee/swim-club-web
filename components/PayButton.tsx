import { LoaderCircle, Lock } from 'lucide-react';
import { fmt } from '@/lib/booking';

/** Full-width pay action with the amount on it; shows a spinner while paying. */
export function PayButton({ amount, paying, disabled, onPay }: { amount: number; paying: boolean; disabled?: boolean; onPay: () => void }) {
  return (
    <button type="button" className="btn lg block" disabled={paying || disabled} onClick={onPay} aria-busy={paying}>
      {paying
        ? <><LoaderCircle size={18} className="spin" aria-hidden />Processing payment…</>
        : <><Lock size={18} aria-hidden />Pay {fmt(amount)}</>}
    </button>
  );
}
