import React from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './Modal';
import { TUTORIALS } from '../onboarding/WelcomeTour';
import { SHORTCUTS } from '../../utils/shortcuts';
import { copyToClipboard } from '../../utils/clipboard';
import { useStore } from '../../state/store';

export type HelpTopic = 'docs' | 'shortcuts' | 'support';

const SUPPORT_EMAIL = 'support@supermajor.io';

const TITLES: Record<HelpTopic, string> = {
  docs: 'Documentation',
  shortcuts: 'Keyboard shortcuts',
  support: 'Contact support',
};

/** The window behind each Help menu entry. */
export const HelpDialog: React.FC<{ topic: HelpTopic | null; onClose: () => void }> = ({ topic, onClose }) => {
  const { showToast } = useStore();
  if (!topic) return null;

  // In the page body, so a header can never clip or offset it.
  return createPortal(
    <Modal isOpen onClose={onClose} maxWidth={topic === 'docs' ? 620 : 440}>
      <div className="mhead">
        <h3 style={{ margin: 0 }}>{TITLES[topic]}</h3>
      </div>

      <div className="mbody help-body">
        {topic === 'docs' &&
          TUTORIALS.map((t) => (
            <section key={t.id} className="help-section">
              <h4>{t.title}</h4>
              <ol>
                {t.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </section>
          ))}

        {topic === 'shortcuts' && (
          <>
            {SHORTCUTS.map(([what, keys]) => (
              <div key={what} className="help-shortcut">
                <span>{what}</span>
                <kbd>{keys}</kbd>
              </div>
            ))}
            <p className="help-note">These work in the 3D editor. Esc closes an open window.</p>
          </>
        )}

        {topic === 'support' && (
          <>
            <p className="help-note">Email us and describe what you were doing when the problem happened.</p>
            <div className="help-shortcut">
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
              <button
                type="button"
                className="btn btn-sec"
                onClick={async () => {
                  const ok = await copyToClipboard(SUPPORT_EMAIL);
                  showToast(ok ? 'Email address copied' : 'Could not copy the address');
                }}
              >
                Copy
              </button>
            </div>
          </>
        )}
      </div>

      <div className="mfoot">
        <button type="button" className="btn btn-sec" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>,
    document.body
  );
};
