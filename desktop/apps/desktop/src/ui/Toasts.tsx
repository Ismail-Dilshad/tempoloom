// Short messages in the corner, as the web editor shows them (toasts): a tick for news, a cross for errors.
// They leave on their own after a few seconds (errors stay longer), or when clicked.
import {useCallback, useState} from 'react';
import {Icon} from '@/ui/Icon';

interface Toast {
  id: number;
  message: string;
  bad: boolean;
}

let next = 0;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts(list => list.filter(t => t.id !== id)), []);
  const notify = useCallback(
    (message: string, bad = false) => {
      const id = ++next;
      setToasts(list => (list.some(t => t.message === message) ? list : [{id, message, bad}, ...list].slice(0, 4)));
      setTimeout(() => dismiss(id), bad ? 9000 : 6000);
    },
    [dismiss],
  );
  return {toasts, notify, dismiss};
}

export function Toasts({toasts, dismiss}: {toasts: Toast[]; dismiss: (id: number) => void}) {
  return (
    <div className="toasts" id="toasts">
      {toasts.map(t => (
        <div key={t.id} className="toast" data-state={t.bad ? 'error' : 'success'} role={t.bad ? 'alert' : 'status'} title={t.message} tabIndex={0} onClick={() => dismiss(t.id)}>
          <span className="toast-badge" aria-hidden="true">
            <Icon name={t.bad ? 'x' : 'check'} />
          </span>
          <p className="toast-message" dir="auto">
            {t.message}
          </p>
        </div>
      ))}
    </div>
  );
}
