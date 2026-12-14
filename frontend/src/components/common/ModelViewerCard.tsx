import React, { useRef, useState, useEffect } from 'react';
import { formatModelSize } from '../../utils/formatSize';
import { ModelItem } from '../../types';
import { MoreDotsIcon, EyeIcon, ArchiveIcon, CloseIcon } from '../icons';
import { Menu } from './Menu';
import { CardModel, CardLoader, DelayedThumb } from './CardModel';
import { ConfirmDeleteModal } from '../modals/ConfirmDeleteModal';
import { useStore } from '../../state/store';
import { getOrRestoreLiveBlobUrl, isLiveBlobUrl } from '../../services/db/modelStorage';
import { formatLastWorked } from '../../utils/dateFormat';
import { getDefaultProjectModelSrc } from '../../utils/modelFallback';

interface ModelCardProps {
  model: ModelItem;
  /** Position in the grid; cards after the third wait 3 seconds behind the loader. */
  index?: number;
  isArchived?: boolean;
  selectMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (modelId: string) => void;
  onOpen: (modelId: string) => void;
  onPreview: (modelId: string) => void;
}

export const ModelViewerCard: React.FC<ModelCardProps> = ({
  model,
  index = 0,
  isArchived,
  selectMode = false,
  isSelected = false,
  onToggleSelect,
  onOpen,
  onPreview,
}) => {
  const { duplicateModel, archiveModel, restoreModel, moveModelToBin } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  const hasImportedModel = Boolean(model.src && model.src.trim() !== '');
  const [cardSrc, setCardSrc] = useState<string>(() => {
    if (!hasImportedModel) return '';
    if (model.src && !model.src.startsWith('blob:')) return model.src;
    if (isLiveBlobUrl(model.src)) return model.src;
    return '';
  });

  useEffect(() => {
    let isCancelled = false;
    const resolve = async () => {
      if (!hasImportedModel) {
        if (!isCancelled) setCardSrc('');
        return;
      }
      if (model.src && (!model.src.startsWith('blob:') || isLiveBlobUrl(model.src))) {
        if (!isCancelled) setCardSrc(model.src);
        return;
      }
      if (model.id) {
        const liveUrl = await getOrRestoreLiveBlobUrl(model.id);
        if (liveUrl && !isCancelled) {
          setCardSrc(liveUrl);
          return;
        }
      }
      if (!isCancelled) {
        setCardSrc(getDefaultProjectModelSrc(model.pname, model.name));
      }
    };
    resolve();
    return () => {
      isCancelled = true;
    };
  }, [hasImportedModel, model.src, model.id, model.pname, model.name]);

  const savedImage =
    model.customImage ||
    model.thumbnail ||
    model.cfg?.variants?.[0]?.customImage ||
    model.cfg?.variants?.[0]?.thumbnail ||
    '';

  const getStatusChip = (status: string) => {
    if (isArchived) {
      return (
        <span className="chip" style={{ background: 'rgba(243,156,18,0.12)', color: 'var(--yellow, #d35400)' }}>
          <span className="dot" style={{ background: 'var(--yellow, #d35400)' }} />
          Archived
        </span>
      );
    }

    switch (status) {
      case 'published':
        return (
          <span className="chip live">
            <span className="dot" />
            Published
          </span>
        );
      case 'processing':
        return (
          <span className="chip proc">
            <span className="dot" />
            Processing
          </span>
        );
      default:
        return (
          <span className="chip">
            <span className="dot" />
            Draft
          </span>
        );
    }
  };

  const menuItems = isArchived
    ? [
        {
          text: 'Open in editor',
          run: () => onOpen(model.id),
        },
        {
          text: 'Preview',
          icon: <EyeIcon size={14} />,
          run: () => onPreview(model.id),
        },
        { sep: true },
        {
          text: 'Unarchive',
          icon: <ArchiveIcon size={14} />,
          run: () => restoreModel(model.id),
        },
        {
          text: 'Delete',
          icon: <CloseIcon size={14} />,
          danger: true,
          run: () => setConfirmDeleteOpen(true),
        },
      ]
    : [
        {
          text: 'Open in editor',
          run: () => onOpen(model.id),
        },
        {
          text: 'Preview',
          icon: <EyeIcon size={14} />,
          run: () => onPreview(model.id),
        },
        {
          text: 'Duplicate',
          run: () => duplicateModel(model.id),
        },
        { sep: true },
        {
          text: 'Archive',
          icon: <ArchiveIcon size={14} />,
          run: () => archiveModel(model.id),
        },
        {
          text: 'Delete',
          icon: <CloseIcon size={14} />,
          danger: true,
          run: () => setConfirmDeleteOpen(true),
        },
      ];

  return (
    <div
      className={`card ${selectMode ? 'is-selectable' : ''} ${selectMode && isSelected ? 'is-selected' : ''}`}
      style={{ cursor: 'pointer' }}
      role={selectMode ? 'checkbox' : 'link'}
      aria-checked={selectMode ? isSelected : undefined}
      tabIndex={0}
      aria-label={selectMode ? `Select ${model.name}` : `Open ${model.name} in editor`}
      onClick={() => (selectMode ? onToggleSelect?.(model.id) : onOpen(model.id))}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          if (selectMode) onToggleSelect?.(model.id);
          else onOpen(model.id);
        }
      }}
    >
      <div className="thumb">
        {selectMode && (
          <span className={`folder-check ${isSelected ? 'on' : ''}`} aria-hidden="true">
            {isSelected && (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
        )}
        {/* {!selectMode && <div className="badge">{getStatusChip(model.status)}</div>} */}
        {!selectMode && (
          <button
            ref={moreBtnRef}
            className="more"
            aria-label={`Options for ${model.name}`}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(true);
            }}
          >
            <MoreDotsIcon size={14} />
          </button>
        )}
        <DelayedThumb id={model.id} index={index}>
        {hasImportedModel && savedImage ? (
          // The image saved from the editor (its lighting, colours and materials).
          <img
            src={savedImage}
            alt={model.name}
            draggable={false}
            style={{ width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
          />
        ) : hasImportedModel && cardSrc ? (
          <CardModel
            viewerProps={{
              src: cardSrc,
              'camera-orbit': '28deg 74deg 115%',
              'camera-target': 'auto auto auto',
              'environment-image': 'neutral',
              'shadow-intensity': '0.35',
              'shadow-softness': '0.9',
              exposure: '1',
              'interaction-prompt': 'none',
              loading: 'lazy',
              'disable-zoom': true,
              style: { width: '100%', height: '100%', pointerEvents: 'none' },
              alt: model.name,
            }}
          />
        ) : hasImportedModel ? (
          <CardLoader />
        ) : (
          <span style={{ color: 'var(--ink-3)', fontSize: '11px' }}>Empty</span>
        )}
        </DelayedThumb>
      </div>
      <div className="meta">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
          <div className="nm" title={model.name} style={{ flex: 1 }}>
            {model.name}
          </div>
          {/* {isArchived && (
            <button
              className="btn btn-sec"
              style={{ height: '22px', fontSize: '10px', padding: '0 6px', flexShrink: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                restoreModel(model.id);
              }}
              title="Restore model to active projects"
            >
              Unarchive
            </button>
          )} */}
        </div>
        <div className="sub">
          <span className="mono">{formatModelSize(model.mb)}</span>
          <span>·</span>
          <span title="Last worked date and time">{formatLastWorked(model.updated)}</span>
        </div>
      </div>

      <Menu
        isOpen={menuOpen}
        anchorEl={moreBtnRef.current}
        items={menuItems}
        align="right"
        onClose={() => setMenuOpen(false)}
      />

      <div onClick={(e) => e.stopPropagation()}>
        <ConfirmDeleteModal
          isOpen={confirmDeleteOpen}
          title="Move to Recycle bin"
          itemName={model.name}
          itemType="model"
          confirmLabel="Delete"
          message={
            <>
              <strong style={{ color: 'var(--ink)' }}>"{model.name}"</strong> will be removed from {isArchived ? 'Archived' : 'its project'}.
              {' ' + 'It stays in the Recycle bin for 30 days, and you can restore it from there until then.'}
            </>
          }
          onClose={() => setConfirmDeleteOpen(false)}
          onConfirm={() => moveModelToBin(model.id)}
        />
      </div>
    </div>
  );
};
