'use client';
import { useEffect, useState } from 'react';
import { CircleCheck } from 'lucide-react';

/** Springs in from the top, fades out after `duration` ms, then calls onClose. */
export function ConfirmationToast({ message, onClose, duration = 3500 }: { message: string; onClose?: () => void; duration?: number }) {
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const a = setTimeout(() => setLeaving(true), duration);
    const b = setTimeout(() => { setGone(true); onClose?.(); }, duration + 200);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [duration, onClose]);
  if (gone) return null;
  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      <div className={`toast${leaving ? ' out' : ''}`}><CircleCheck size={18} aria-hidden />{message}</div>
    </div>
  );
}
