import { useEffect, useState } from 'react';
import { subscribe, dismiss, pause, resume, type ToastMessage } from '../lib/toast';

export function ToastStack() {
  const [messages, setMessages] = useState<ToastMessage[]>([]);

  useEffect(() => subscribe(setMessages), []);

  const renderToast = (msg: ToastMessage) => (
    <div
      key={msg.id}
      className={`toast toast-${msg.level}`}
      data-testid={`toast-${msg.level}`}
      onMouseEnter={() => pause(msg.id)}
      onMouseLeave={e => {
        if (!e.currentTarget.contains(document.activeElement)) resume(msg.id);
      }}
      onFocus={() => pause(msg.id)}
      onBlur={e => {
        if (!e.currentTarget.matches(':hover')) resume(msg.id);
      }}
    >
      <span className="toast-message">{msg.message}</span>
      <button
        className="toast-dismiss"
        onClick={() => dismiss(msg.id)}
        aria-label="Dismiss"
        data-testid="toast-dismiss"
      >
        ×
      </button>
    </div>
  );

  return (
    <div className="toast-stack" data-testid="toast-stack">
      <div role="status" aria-live="polite" aria-atomic="false" aria-relevant="additions">
        {messages.filter(msg => msg.level !== 'error').map(renderToast)}
      </div>
      <div role="alert" aria-atomic="false" aria-relevant="additions">
        {messages.filter(msg => msg.level === 'error').map(renderToast)}
      </div>
    </div>
  );
}
