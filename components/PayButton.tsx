import { LoaderCircle, Lock } from 'lucide-react';
import { fmt } from '@/lib/booking';

/** Full-width "Pay Now" with the server-computed amount; shows a spinner while it gets the payment page.
    The amount is only displayed — it is never sent anywhere. */
export function PayButton({ amount, paying, disabled, onPay }: { amount: number; paying: boolean; disabled?: boolean; onPay: () => void }) {
  return (
    <button type="button" className="btn lg block" disabled={paying || disabled} onClick={onPay} aria-busy={paying}>
      {paying
        ? <><LoaderCircle size={18} className="spin" aria-hidden />Opening secure payment…</>
        : <><Lock size={18} aria-hidden />Pay Now · {fmt(amount)}</>}
    </button>
  );
}
