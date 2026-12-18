import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { ProjectItem } from '../../types';
import { useStore } from '../../state/store';
import { copyToClipboard as baseCopyToClipboard } from '../../utils/clipboard';

// Clipboard API can be blocked (embedded frames, non-secure pages): fall back
// to a hidden textarea + execCommand so Copy never silently fails.
const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (await baseCopyToClipboard(text)) return true;
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
};

interface SharePopoverProps {
  isOpen: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  project: ProjectItem;
  cleanPublicUrl: string;
  isPublishing: boolean;
  publishBtnState: 'idle' | 'publishing' | 'updating' | 'updated_success';
  onToggleShareToWeb: (enabled: boolean) => void;
  onTogglePrivateRestrict?: (enabled: boolean) => void;
  onUpdateAllChanges: () => void;
  isShareToWeb: boolean;
  isPrivateRestrictOn?: boolean;
  /** Which entries show on the published page; any left out count as on. */
  viewerModes?: { viewer3d?: boolean; arView?: boolean; virtualTryOn?: boolean };
  onToggleViewerMode?: (key: 'viewer3d' | 'arView' | 'virtualTryOn', enabled: boolean) => void;
}

/** Virtual Try On is hidden while another developer builds it. Set to true to show its switch again. */
const SHOW_VIRTUAL_TRY_ON = false;

const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';

/** Opens and closes its content with a sliding, fading height change instead of popping in and out. */
const Collapse: React.FC<{ open: boolean; children: React.ReactNode }> = ({ open, children }) => {
  // Clipped only while moving, so focus rings of what is inside are not cut off when it is open.
  const [clip, setClip] = useState(!open);
  useEffect(() => {
    if (!open) setClip(true);
  }, [open]);
  return (
    <div
      aria-hidden={!open}
      onTransitionEnd={(e) => {
        if (open && e.target === e.currentTarget && e.propertyName === 'grid-template-rows') setClip(false);
      }}
      style={{
        display: 'grid',
        gridTemplateRows: open ? '1fr' : '0fr',
        opacity: open ? 1 : 0,
        visibility: open ? 'visible' : 'hidden',
        transition: `grid-template-rows 0.3s ${EASE}, opacity 0.25s ease, visibility 0s linear ${open ? '0s' : '0.3s'}`,
      }}
    >
      <div style={{ minHeight: 0, overflow: clip ? 'hidden' : 'visible' }}>{children}</div>
    </div>
  );
};

/** A switch whose colour and knob glide between on and off. */
const Switch: React.FC<{
  checked: boolean;
  onClick: () => void;
  label: string;
  width?: number;
  title?: string;
  disabled?: boolean;
  busy?: boolean;
  ariaDisabled?: boolean;
}> = ({ checked, onClick, label, width = 36, title, disabled, busy, ariaDisabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    aria-disabled={ariaDisabled}
    disabled={disabled}
    title={title}
    onClick={onClick}
    style={{
      position: 'relative',
      width: `${width}px`,
      height: '18px',
      borderRadius: '9999px',
      backgroundColor: checked ? '#C05621' : '#d1d5db',
      border: 'none',
      cursor: busy ? 'wait' : 'pointer',
      opacity: busy ? 0.7 : 1,
      padding: 0,
      outline: 'none',
      flexShrink: 0,
      transition: `background-color 0.28s ${EASE}, opacity 0.2s ease`,
    }}
  >
    <span
      style={{
        position: 'absolute',
        top: '2px',
        left: '2px',
        width: '14px',
        height: '14px',
        borderRadius: '50%',
        backgroundColor: '#ffffff',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.25)',
        transform: checked ? `translateX(${width - 18}px)` : 'translateX(0px)',
        transition: `transform 0.28s ${EASE}`,
      }}
    />
  </button>
);

/** The grey buttons of the share panel; turns green when `done`. */
const ActionButton: React.FC<{
  onClick: () => void;
  done?: boolean;
  accent?: boolean;
  disabled?: boolean;
  busy?: boolean;
  children: React.ReactNode;
}> = ({ onClick, done, accent, disabled, busy, children }) => (
  <button
    type="button"
    className="sp-btn"
    data-done={done ? 'true' : undefined}
    data-accent={accent ? 'true' : undefined}
    onClick={onClick}
    disabled={disabled}
    style={busy ? { cursor: 'wait' } : undefined}
  >
    {children}
  </button>
);

const SHARE_POP_CSS = `
.share-pop{animation:sp-in .18s ease-out}
@keyframes sp-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
.share-pop button:focus-visible,.share-pop [role=button]:focus-visible{outline:2px solid #C05621;outline-offset:2px}
.share-pop button:disabled{cursor:not-allowed}
.sp-btn{width:100%;display:flex;align-items:center;justify-content:center;gap:7px;height:34px;padding:0 8px;border:1px solid transparent;border-radius:8px;background:#f3f4f6;color:#111827;font:inherit;font-size:11px;font-weight:500;cursor:pointer;transition:background-color .22s ${EASE},color .22s ${EASE},border-color .22s ${EASE},transform .12s ease}
.sp-btn:hover:not(:disabled):not([data-done]):not([data-accent]){background:#e5e7eb}
.sp-btn:active:not(:disabled){transform:scale(.97)}
.sp-btn:disabled{opacity:.8}
.sp-btn[data-done]{background:#ecfdf5;color:#059669;border-color:#a7f3d0}
.sp-btn[data-accent]{background:#C05621;color:#fff}
.sp-btn svg path{transition:fill .22s ${EASE}}
`;

export const SharePopover: React.FC<SharePopoverProps> = ({
  isOpen,
  anchorEl,
  onClose,
  project,
  cleanPublicUrl,
  isPublishing,
  publishBtnState,
  onToggleShareToWeb,
  onTogglePrivateRestrict,
  onUpdateAllChanges,
  isShareToWeb,
  isPrivateRestrictOn: propIsPrivateRestrictOn,
  viewerModes,
  onToggleViewerMode,
}) => {
  const popoverRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(false);
  const [coords, setCoords] = useState<{ x: number; y: number }>({ x: -9999, y: -9999 });
  const [isMoreOptionsOpen, setIsMoreOptionsOpen] = useState(false);
  // 3D Viewer / AR View / Virtual Try On switches sit in one collapsible list.
  const [isViewerOptionsOpen, setIsViewerOptionsOpen] = useState(false);
  const [isPrivateRestrictOn, setIsPrivateRestrictOn] = useState<boolean>(
    propIsPrivateRestrictOn !== undefined
      ? propIsPrivateRestrictOn
      : Boolean(project.isPrivateRestrictOn)
  );
  const [isCloningOn, setIsCloningOn] = useState(false);
  const [copiedBtn, setCopiedBtn] = useState<'link' | 'embed' | 'iframe' | 'framer' | 'figma' | null>(null);
  const { showToast } = useStore();

  useEffect(() => {
    if (propIsPrivateRestrictOn !== undefined) {
      setIsPrivateRestrictOn(propIsPrivateRestrictOn);
    } else if (project.isPrivateRestrictOn !== undefined) {
      setIsPrivateRestrictOn(Boolean(project.isPrivateRestrictOn));
    }
  }, [propIsPrivateRestrictOn, project.isPrivateRestrictOn]);

  // Position popover below anchorEl aligned to right. Re-run as it grows or
  // shrinks, so it stays put while the sections slide open and shut.
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!isOpen || !anchorEl || !el) return;
    const place = () => {
      const r = anchorEl.getBoundingClientRect();
      const pr = el.getBoundingClientRect();

      let x = r.right - pr.width;
      x = Math.min(Math.max(12, x), window.innerWidth - pr.width - 12);

      let y = r.bottom + 8;
      if (y + pr.height > window.innerHeight - 12) {
        y = r.top - pr.height - 8;
      }
      if (y < 12) y = 12;

      setCoords((c) => (c.x === x && c.y === y ? c : { x, y }));
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen, anchorEl]);

  // Move focus into the popover when it opens and back to the Share button on close.
  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      const t = setTimeout(() => {
        popoverRef.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus({ preventScroll: true });
      }, 0);
      return () => clearTimeout(t);
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      anchorEl?.focus?.();
    }
  }, [isOpen, anchorEl]);

  // Click outside & Escape handling
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        anchorEl &&
        !anchorEl.contains(e.target as Node)
      ) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, anchorEl, onClose]);

  if (!isOpen) return null;

  // Resolve the public URL ensuring it is fully qualified and matches the current hosted origin
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const resolvedPublicUrl = (() => {
    if (cleanPublicUrl && cleanPublicUrl.trim().length > 0) {
      if (cleanPublicUrl.startsWith('http://') || cleanPublicUrl.startsWith('https://')) {
        try {
          const u = new URL(cleanPublicUrl);
          if (origin && u.origin !== origin) {
            return `${origin}${u.pathname}${u.search}`;
          }
          return cleanPublicUrl;
        } catch {
          return cleanPublicUrl;
        }
      }
      return `${origin}${cleanPublicUrl.startsWith('/') ? '' : '/'}${cleanPublicUrl}`;
    }
    if (project.ownerUsername && project.projectSlug) {
      return `${origin}/${project.ownerUsername}/${project.projectSlug}`;
    }
    return `${origin}/e/${project.id}`;
  })();

  const getEmbedUrl = () => {
    const sep = resolvedPublicUrl.includes('?') ? '&' : '?';
    return `${resolvedPublicUrl}${sep}embed=true`;
  };

  const triggerCopyFeedback = (btn: 'link' | 'embed' | 'iframe' | 'framer' | 'figma') => {
    setCopiedBtn(btn);
    setTimeout(() => {
      setCopiedBtn((curr) => (curr === btn ? null : curr));
    }, 2000);
  };

  const handleCopyLink = async () => {
    const success = await copyToClipboard(resolvedPublicUrl);
    if (success) {
      showToast(
        (project as any).publishStatus === 'failed'
          ? 'Link copied, but the last upload failed. Press Update all changes first.'
          : 'Link copied to clipboard'
      );
      triggerCopyFeedback('link');
    } else {
      showToast('Failed to copy link');
    }
  };

  const handleCopyEmbedLink = async () => {
    const embedUrl = getEmbedUrl();
    const success = await copyToClipboard(embedUrl);
    if (success) {
      showToast('Embed link copied to clipboard');
      triggerCopyFeedback('embed');
    } else {
      showToast('Failed to copy embed link');
    }
  };

  const handleCopyIframeCode = async () => {
    const embedUrl = getEmbedUrl();
    const iframeCode = `<iframe src="${embedUrl}" width="100%" height="600" frameborder="0" allow="camera; gyroscope; accelerometer; xr-spatial-tracking; fullscreen" allowfullscreen style="border: none; border-radius: 8px;"></iframe>`;
    const success = await copyToClipboard(iframeCode);
    if (success) {
      showToast('Iframe code copied to clipboard');
      triggerCopyFeedback('iframe');
    } else {
      showToast('Failed to copy iframe code');
    }
  };

  const handleCopyToFramer = async () => {
    const embedUrl = getEmbedUrl();
    const success = await copyToClipboard(embedUrl);
    if (success) {
      showToast('Copied. In Framer, add an Embed component and paste the link.');
      triggerCopyFeedback('framer');
    } else {
      showToast('Failed to copy Framer link');
    }
  };

  const handleCopyToFigma = async () => {
    const embedUrl = getEmbedUrl();
    const success = await copyToClipboard(embedUrl);
    if (success) {
      showToast('Copied. In Figma, paste the link into an embed or a web-embed plugin.');
      triggerCopyFeedback('figma');
    } else {
      showToast('Failed to copy Figma link');
    }
  };

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Share"
      className="share-pop"
      style={{
        position: 'fixed',
        left: `${coords.x}px`,
        top: `${coords.y}px`,
        width: '390px',
        backgroundColor: '#ffffff',
        borderRadius: '12px',
        border: '1px solid #e5e7eb',
        boxShadow: '0 10px 30px -4px rgba(0, 0, 0, 0.12), 0 4px 10px -2px rgba(0, 0, 0, 0.05)',
        padding: '18px 20px',
        zIndex: 9999,
        color: '#111827',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        boxSizing: 'border-box',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <style>{SHARE_POP_CSS}</style>
      {/* Row 1: Share to Web Header & Primary Toggle */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: '11px', fontWeight: 600, color: '#111827', lineHeight: 1.0 }}>
            Share to Web
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
            <span style={{ fontSize: '10px', color: '#6b7280', lineHeight: 1.0 }}>
              {isShareToWeb
                ? isPrivateRestrictOn
                  ? 'Private link - Workspace members with link can access'
                  : 'Public link - Anyone with the link can access'
                : 'Anyone with the link can access this project'}
            </span>
          </div>
        </div>

        {/* Toggle Switch */}
        <Switch
          checked={isShareToWeb}
          label="Share to Web"
          title={isShareToWeb ? 'Turn off public sharing' : 'Turn on public sharing'}
          onClick={() => onToggleShareToWeb(!isShareToWeb)}
        />
      </div>

      {/* When Share to Web is ON -> Display Image 4 Content */}
      <Collapse open={isShareToWeb}>
        <div style={{ paddingTop: '16px' }}>
          {/* What's visible on the published page: each one can be switched on
              or off independently. Whichever are on is what visitors see. */}
          <div style={{ paddingBottom: '14px', marginBottom: '14px', borderBottom: '1px solid #f3f4f6' }}>
            <button
              type="button"
              onClick={() => setIsViewerOptionsOpen((o) => !o)}
              aria-expanded={isViewerOptionsOpen}
              aria-controls="share-viewer-options"
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                background: 'transparent',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: '#111827', lineHeight: 1.2 }}>
                  What visitors can use
                </span>
                <span
                  style={{
                    fontSize: '10px',
                    color: '#6b7280',
                    marginTop: '2px',
                    lineHeight: 1.2,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {[
                    viewerModes?.viewer3d !== false && '3D Viewer',
                    viewerModes?.arView !== false && 'AR View',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#635a4b"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                style={{
                  flexShrink: 0,
                  transform: isViewerOptionsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                  transition: 'transform 0.2s ease',
                }}
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            <Collapse open={isViewerOptionsOpen}>
            <div id="share-viewer-options" style={{ paddingTop: '12px' }}>
            {/* All the switches sit side by side in one row. */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 18px' }}>
            {(
              [
                { key: 'viewer3d' as const, label: '3D Viewer', desc: '' },
                { key: 'arView' as const, label: 'AR View', desc: '' },
                { key: 'virtualTryOn' as const, label: 'Virtual Try On', desc: '"Try it on" camera placement' },
              ].filter((r) => SHOW_VIRTUAL_TRY_ON || r.key !== 'virtualTryOn')
            ).map((row, idx, arr) => {
              const on = viewerModes?.[row.key] !== false;
              return (
                <div
                  key={row.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flex: '1 1 140px',
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, paddingRight: '10px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 500, color: '#111827', lineHeight: 1.2 }}>
                      {row.label}
                    </span>
                    {row.desc && (
                      <span style={{ fontSize: '10px', color: '#6b7280', marginTop: '2px', lineHeight: 1.2 }}>
                        {row.desc}
                      </span>
                    )}
                  </div>
                  <Switch
                    checked={on}
                    width={35}
                    label={row.label}
                    ariaDisabled={on && !arr.some((r) => r.key !== row.key && viewerModes?.[r.key] !== false)}
                    title={
                      on && !arr.some((r) => r.key !== row.key && viewerModes?.[r.key] !== false)
                        ? 'At least one option must stay on'
                        : undefined
                    }
                    onClick={() => {
                      const othersOn = arr.some((r) => r.key !== row.key && (viewerModes?.[r.key] !== false));
                      if (on && !othersOn) {
                        showToast('At least one of 3D Viewer or AR View must stay on.');
                        return;
                      }
                      onToggleViewerMode?.(row.key, !on);
                    }}
                  />
                </div>
              );
            })}
            </div>
            <p style={{ margin: '12px 0 0', fontSize: '10px', color: '#6b7280', lineHeight: 1.4 }}>
              Explore 3D models with AR and virtual try-on.
            </p>
            </div>
            </Collapse>
          </div>

          {/* Row 2: Private link - restrict access */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            {/* <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: '11px', fontWeight: 500, color: '#9ca3af', lineHeight: 1.0 }}>
                Private link - restrict access
              </span>
              <span style={{ fontSize: '10px', color: '#c4c8cf', marginTop: '2px', lineHeight: 1.0 }}>
                Only workspace members can view shared links
              </span>
            </div> */}

            {/* <button
              type="button"
              role="switch"
              aria-checked={isPrivateRestrictOn}
              onClick={() => {
                const nextVal = !isPrivateRestrictOn;
                setIsPrivateRestrictOn(nextVal);
                onTogglePrivateRestrict?.(nextVal);
              }}
              style={{
                position: 'relative',
                width: '35px',
                height: '15px',
                borderRadius: '9999px',
                backgroundColor: isPrivateRestrictOn ? '#C05621' : '#d1d5db',
                border: 'none',
                cursor: 'pointer',
                padding: 0,
                outline: 'none',
                flexShrink: 0,
                transition: 'background-color 0.2s ease',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: '2px',
                  left: '2px',
                  width: '11px',
                  height: '11px',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.25)',
                  transform: isPrivateRestrictOn ? 'translateX(18px)' : 'translateX(0px)',
                  transition: 'transform 0.2s ease',
                }}
              />
            </button> */}
          </div>

          {/* Row 3: Action Buttons (Copy link & Update all changes) */}
          <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
            <div style={{ flex: 1, display: 'flex' }}>
              <ActionButton onClick={handleCopyLink} done={copiedBtn === 'link'}>
                {copiedBtn === 'link' ? 'Copied ✓' : 'Copy link'}
              </ActionButton>
            </div>
            <div style={{ flex: 1, display: 'flex' }}>
              <ActionButton
                onClick={onUpdateAllChanges}
                disabled={isPublishing || publishBtnState === 'updated_success'}
                busy={isPublishing}
                accent={publishBtnState === 'updated_success'}
              >
                {publishBtnState === 'updating' || publishBtnState === 'publishing'
                  ? 'Updating…'
                  : publishBtnState === 'updated_success'
                    ? 'Updated ✓'
                    : 'Update all changes'}
              </ActionButton>
            </div>
          </div>

          {/* Row 4: More sharing options Toggle Header */}
          <div
            role="button"
            tabIndex={0}
            aria-expanded={isMoreOptionsOpen}
            onClick={() => setIsMoreOptionsOpen(!isMoreOptionsOpen)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setIsMoreOptionsOpen((o) => !o);
              }
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: '18px',
              paddingTop: '14px',
              borderTop: '1px solid #f3f4f6',
              cursor: 'pointer',
              userSelect: 'none',
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 600, color: '#111827' }}>
              More sharing options
            </span>
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#635a4b"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{
                flexShrink: 0,
                transform: isMoreOptionsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: `transform 0.3s ${EASE}`,
              }}
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </div>

          {/* Collapsible Content */}
          <Collapse open={isMoreOptionsOpen}>
            <div style={{ paddingTop: '14px' }}>
              {/* Cloning toggle row */}
              {/* <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontSize: '11px', fontWeight: 500, color: '#9ca3af', lineHeight: 1.3 }}>
                    Cloning - allow duplicate as template
                  </span>
                  <span style={{ fontSize: '10px', color: '#c4c8cf', marginTop: '2px', lineHeight: 1.2 }}>
                    Anyone with the link can clone this project
                  </span>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={isCloningOn}
                  onClick={() => setIsCloningOn(!isCloningOn)}
                  style={{
                    position: 'relative',
                    width: '35px',
                    height: '15px',
                    borderRadius: '9999px',
                    backgroundColor: isCloningOn ? '#C05621' : '#d1d5db',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0,
                    outline: 'none',
                    flexShrink: 0,
                    transition: 'background-color 0.2s ease',
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '2px',
                      left: '2px',
                      width: '11px',
                      height: '11px',
                      borderRadius: '50%',
                      backgroundColor: '#ffffff',
                      boxShadow: '0 1px 3px rgba(0, 0, 0, 0.25)',
                      transform: isCloningOn ? 'translateX(18px)' : 'translateX(0px)',
                      transition: 'transform 0.2s ease',
                    }}
                  />
                </button>
              </div> */}

              {/* 2x2 Grid of Sharing & Embed Buttons */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '10px',
                  marginTop: '12px',
                }}
              >
                <ActionButton onClick={handleCopyEmbedLink} done={copiedBtn === 'embed'}>
                  {copiedBtn === 'embed' ? 'Copied ✓' : 'Copy embed link'}
                </ActionButton>

                <ActionButton onClick={handleCopyIframeCode} done={copiedBtn === 'iframe'}>
                  {copiedBtn === 'iframe' ? 'Copied ✓' : 'Copy iframe code'}
                </ActionButton>

                {/* Copy to Framer */}
                <ActionButton onClick={handleCopyToFramer} done={copiedBtn === 'framer'}>
                  <svg width="12" height="15" viewBox="0 0 14 21" fill="none" style={{ flexShrink: 0 }}>
                    <path d="M0 0H14V7H7L0 0Z" style={{ fill: copiedBtn === 'framer' ? '#059669' : '#C05621' }} />
                    <path d="M0 7H7L14 14H0V7Z" style={{ fill: copiedBtn === 'framer' ? '#059669' : '#C05621' }} />
                    <path d="M0 14H7V21L0 14Z" style={{ fill: copiedBtn === 'framer' ? '#059669' : '#C05621' }} />
                  </svg>
                  <span>{copiedBtn === 'framer' ? 'Copied ✓' : 'Copy to Framer'}</span>
                </ActionButton>

                {/* Copy to Figma */}
                <ActionButton onClick={handleCopyToFigma} done={copiedBtn === 'figma'}>
                  <svg width="10" height="15" viewBox="0 0 38 57" fill="none" style={{ flexShrink: 0 }}>
                    <path d="M19 28.5C19 23.2533 23.2533 19 28.5 19C33.7467 19 38 23.2533 38 28.5C38 33.7467 33.7467 38 28.5 38C23.2533 38 19 33.7467 19 28.5Z" fill="#1ABCFE" />
                    <path d="M0 47.5C0 42.2533 4.25329 38 9.5 38H19V47.5C19 52.7467 14.7467 57 9.5 57C4.25329 57 0 52.7467 0 47.5Z" fill="#0ACF83" />
                    <path d="M19 0V19H28.5C33.7467 19 38 14.7467 38 9.5C38 4.25329 33.7467 0 28.5 0H19Z" fill="#FF7262" />
                    <path d="M0 9.5C0 14.7467 4.25329 19 9.5 19H19V0H9.5C4.25329 0 0 4.25329 0 9.5Z" fill="#F24E1E" />
                    <path d="M0 28.5C0 33.7467 4.25329 38 9.5 38H19V19H9.5C4.25329 19 0 23.2533 0 28.5Z" fill="#A259FF" />
                  </svg>
                  <span>{copiedBtn === 'figma' ? 'Copied ✓' : 'Copy to Figma'}</span>
                </ActionButton>
              </div>
            </div>
          </Collapse>
        </div>
      </Collapse>
    </div>
  );
};
