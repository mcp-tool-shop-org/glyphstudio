import { useEffect, useState, type ReactNode } from 'react';

/** Mount an empty region before its first message, including in Suspense
 * fallbacks. Later updates change the same node. The visible text is the
 * announcement, so there is no second copy or focus target. */
export function LiveStatus({ as: Tag = 'span', className, children }: {
  as?: 'span' | 'div' | 'p';
  className: string;
  children: ReactNode;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  const message = ready && children;
  return (
    <Tag role="status" aria-atomic="true" className={message ? className : 'sr-only'}>
      {message}
    </Tag>
  );
}
