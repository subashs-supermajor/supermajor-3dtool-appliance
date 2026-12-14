import React, { useEffect, useRef, useState } from 'react';

/**
 * The editor's quiet loader (spinner, title, bar, percent) for a card thumbnail.
 * `compact` is the spinner alone, for small row thumbnails.
 */
export const CardLoader: React.FC<{ progress?: number; compact?: boolean; solid?: boolean }> = ({
  progress = 0,
  compact = false,
  solid = false,
}) => (
  <div className={`mvl mvl--card ${compact ? 'mvl--compact' : ''} ${solid ? 'mvl--solid' : ''}`} role="status" aria-label="Loading">
    <span className="mvl__spinner" aria-hidden="true" />
    {!compact && (
      <>
        <p className="mvl__title">Loading…</p>
        <span className="mvl__bar" aria-hidden="true">
          <span style={{ width: `${progress}%`, animation: 'none', left: 0 }} />
        </span>
        <p className="mvl__pct">{progress}%</p>
      </>
    )}
  </div>
);

const INSTANT_CARDS = 3;
const HOLD_MS = 3000;
// Cards already shown since the page was loaded; they don't wait again on the way back to a list.
const shownCards = new Set<string>();

/** The first three cards of a grid show at once; the rest sit behind the loader for 3 seconds. */
export const DelayedThumb: React.FC<{ id: string; index: number; children: React.ReactNode }> = ({ id, index, children }) => {
  const [waiting, setWaiting] = useState(() => index >= INSTANT_CARDS && !shownCards.has(id));

  // The bar counts up evenly over the hold and reaches 100% as the card appears.
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (!waiting) {
      shownCards.add(id);
      return;
    }
    const started = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - started;
      setProgress(Math.min(100, Math.round((elapsed / HOLD_MS) * 100)));
      if (elapsed >= HOLD_MS) setWaiting(false);
    }, 100);
    return () => window.clearInterval(timer);
  }, [waiting, id]);

  return (
    <>
      {children}
      {waiting && <CardLoader solid progress={progress} />}
    </>
  );
};

/** A `<model-viewer>` thumbnail that shows the loader until its model is on screen. */
export const CardModel: React.FC<{ compact?: boolean; viewerProps: Record<string, any> & { src: string } }> = ({
  compact,
  viewerProps,
}) => {
  const ref = useRef<any>(null);
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const viewer = ref.current;
    if (!viewer) return;
    setProgress(0);
    setDone(Boolean(viewer.loaded));
    const onProgress = (e: any) => setProgress(Math.min(100, Math.round((e.detail?.totalProgress || 0) * 100)));
    // A file that fails to load stops the spinner too.
    const onDone = () => setDone(true);
    viewer.addEventListener('progress', onProgress);
    viewer.addEventListener('load', onDone);
    viewer.addEventListener('error', onDone);
    return () => {
      viewer.removeEventListener('progress', onProgress);
      viewer.removeEventListener('load', onDone);
      viewer.removeEventListener('error', onDone);
    };
  }, [viewerProps.src]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <model-viewer ref={ref} {...(viewerProps as any)} />
      {!done && <CardLoader progress={progress} compact={compact} />}
    </div>
  );
};
