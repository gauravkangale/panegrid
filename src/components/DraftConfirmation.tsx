import type { ReactNode } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';

interface DraftConfirmationProps {
  id: string;
  code: string;
  title: string;
  description: string;
  confirmLabel: string;
  icon?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DraftConfirmation({
  id, code, title, description, confirmLabel, icon, onCancel, onConfirm,
}: DraftConfirmationProps) {
  return (
    <div role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      className="pg-confirm-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onCancel}>
      <div className="pg-confirm-sheet animate-pg-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pg-confirm-topline">
          <span>{code}</span><span>PANEGRID / CONFIRM</span>
        </div>
        <div className="pg-confirm-body">
          <div className="pg-confirm-icon" aria-hidden="true">{icon || <AlertTriangle size={21} strokeWidth={1.7} />}</div>
          <div className="min-w-0">
            <h2 id={`${id}-title`}>{title}</h2>
            <p id={`${id}-description`}>{description}</p>
          </div>
        </div>
        <div className="pg-confirm-actions">
          <button type="button" className="pg-confirm-cancel" autoFocus onClick={onCancel}>Cancel</button>
          <button type="button" className="pg-confirm-proceed" onClick={onConfirm}>{confirmLabel}<ArrowRight size={15} aria-hidden="true" /></button>
        </div>
      </div>
    </div>
  );
}
