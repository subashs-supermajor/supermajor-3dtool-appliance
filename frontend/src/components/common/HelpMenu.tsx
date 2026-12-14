import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircleIcon } from '../icons';
import { Menu } from './Menu';
import { HelpDialog, HelpTopic } from './HelpDialog';
import { TutorialsModal } from '../onboarding/WelcomeTour';

/** Help and resources: documentation, tutorials, shortcuts and support. */
export const HelpMenu: React.FC<{ buttonClassName?: string }> = ({ buttonClassName = 'ib' }) => {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState<HelpTopic | null>(null);
  const [tutorialsOpen, setTutorialsOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  // "?" opens the shortcut list (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== '?' || e.ctrlKey || e.metaKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      setTopic('shortcuts');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const items = [
    { text: 'Documentation', run: () => setTopic('docs') },
    { text: 'Tutorials', run: () => setTutorialsOpen(true) },
    { text: 'Keyboard shortcuts', key: '?', run: () => setTopic('shortcuts') },
    { text: 'Contact support', run: () => setTopic('support') },
  ];

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={buttonClassName}
        aria-label="Help and resources"
        aria-expanded={open}
        title="Help and resources"
        onClick={() => setOpen((prev) => !prev)}
      >
        <HelpCircleIcon size={15} />
      </button>
      {/* In the page body, so the editor's 3D view can't cover it. */}
      {createPortal(
        <Menu isOpen={open} anchorEl={btnRef.current} items={items} align="right" onClose={() => setOpen(false)} />,
        document.body
      )}
      <HelpDialog topic={topic} onClose={() => setTopic(null)} />
      {tutorialsOpen && createPortal(<TutorialsModal onClose={() => setTutorialsOpen(false)} />, document.body)}
    </>
  );
};
