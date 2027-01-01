import { useLayoutEffect, useRef } from 'react';

interface ShortcutHelpOverlayProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUT_SECTIONS: Array<{ heading: string; rows: Array<[string, string]> }> = [
  {
    heading: 'Tools',
    rows: [
      ['B', 'Pencil'],
      ['E', 'Eraser'],
      ['F', 'Fill bucket'],
      ['I', 'Eyedropper'],
      ['R', 'Rectangle'],
      ['L', 'Line'],
      ['M', 'Move'],
      ['V', 'Select'],
      ['[', 'Decrease brush size'],
      [']', 'Increase brush size'],
    ],
  },
  {
    heading: 'History',
    rows: [
      ['Ctrl+Z', 'Undo'],
      ['Ctrl+Y / Ctrl+Shift+Z', 'Redo'],
    ],
  },
  {
    heading: 'File',
    rows: [
      ['Ctrl+S', 'Save'],
      ['Ctrl+Shift+S', 'Save As'],
    ],
  },
  {
    heading: 'Canvas',
    rows: [
      ['Scroll', 'Zoom in / out'],
      ['Space + drag', 'Pan'],
      ['Ctrl+0', 'Fit to window'],
    ],
  },
  {
    heading: 'UI',
    rows: [
      ['?', 'Show this help'],
      ['Escape', 'Close overlay / cancel'],
    ],
  },
];

export function ShortcutHelpOverlay({ isOpen, onClose }: ShortcutHelpOverlayProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!isOpen) return;
    const surface = dialog.current!;
    const opener = document.activeElement;
    surface.showModal();
    close.current?.focus();
    return () => {
      surface.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape' || (event.key === '?' && !event.ctrlKey && !event.metaKey)) {
          event.preventDefault();
          onClose();
        } else if (event.key === 'Tab') {
          const controls = event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled],[type="hidden"]), a[href], select:not([disabled]), textarea:not([disabled])',
          );
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.target === (event.shiftKey ? first : last) || event.target === event.currentTarget) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
          }
        }
      }}
      className="shortcut-overlay-backdrop"
      onMouseDown={event => {
        // Keep the active control focused until dismissal restores the opener.
        if (event.target === event.currentTarget) event.preventDefault();
      }}
      onClick={onClose}
      data-testid="shortcut-overlay-backdrop"
    >
      <div
        className="shortcut-overlay"
        onClick={(e) => e.stopPropagation()}
        data-testid="shortcut-overlay"
      >
        <div className="shortcut-overlay-header">
          <h2>Keyboard Shortcuts</h2>
          <button
            ref={close}
            className="shortcut-overlay-close"
            onClick={onClose}
            data-testid="shortcut-overlay-close"
            aria-label="Close shortcuts"
          >
            ✕
          </button>
        </div>
        <div className="shortcut-overlay-body">
          {SHORTCUT_SECTIONS.map((section) => (
            <section key={section.heading} className="shortcut-section">
              <h3 className="shortcut-section-heading">{section.heading}</h3>
              <table className="shortcut-table">
                <tbody>
                  {section.rows.map(([key, desc]) => (
                    <tr key={key}>
                      <td className="shortcut-key"><kbd>{key}</kbd></td>
                      <td className="shortcut-desc">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
