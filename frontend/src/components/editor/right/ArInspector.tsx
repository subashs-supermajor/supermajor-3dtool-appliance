import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ArPlacement, SceneConfig, ModelItem, ProjectItem } from '../../../types';
import { BoxIcon } from '../../icons';
import { useStore } from '../../../state/store';
import { getPublicPath } from '../../../utils/slugify';
import { OTHER_TYPE, PRODUCT_TYPES, arPlacementOf, productTypeOf } from '../../../utils/productTypes';

const PLACE: Record<ArPlacement, string> = { Floor: 'On the floor', Table: 'On a table', Wall: 'On the wall', Ceiling: 'On the ceiling' };
const GROUPS = ['Appliances', 'Furniture', 'Lighting'] as const;

interface ArInspectorProps {
  config: SceneConfig;
  onUpdateConfig: (updater: (prev: SceneConfig) => SceneConfig) => void;
  model?: ModelItem;
  project?: ProjectItem | null;
}

export const ArInspector: React.FC<ArInspectorProps> = ({ config, onUpdateConfig, model, project }) => {
  const { showToast, projects } = useStore();

  const projectId = model?.pid || model?.id || project?.id || (projects || [])[0]?.id || 'p1';
  const targetProject = project || (projects || []).find((p) => p.id === projectId);

  const cleanPath = targetProject?.ownerUsername && targetProject?.projectSlug
    ? getPublicPath(targetProject.ownerUsername, targetProject.projectSlug, model?.publicSlug)
    : (targetProject?.publicUrl?.startsWith('/') ? targetProject.publicUrl : `/e/${projectId}`);
  const publicUrl = targetProject?.ownerUsername && targetProject?.projectSlug
    ? `${window.location.origin}${cleanPath}`
    : targetProject?.publicUrl?.startsWith('http')
      ? targetProject.publicUrl
      : `${window.location.origin}${cleanPath}`;

  const arParam = config.activeVariant ? `?variant=${encodeURIComponent(config.activeVariant)}&mode=ar` : '?mode=ar';
  const projectArUrl = `${publicUrl}${arParam}`;

  // The QR code opens the shared page, so it only exists once that page has
  // been created (published and shared) and its AR View is switched on.
  const pageCreated = Boolean(
    targetProject &&
      (targetProject.status === 'published' || targetProject.published === true || targetProject.publishedVersion) &&
      targetProject.shareToWeb !== false
  );
  const arViewOn = targetProject?.viewerModes?.arView !== false;

  // The type fixes where the product goes; only "other" products are placed by hand.
  const type = productTypeOf(config, model?.name, targetProject?.name);
  const isOther = config.ar.productType === OTHER_TYPE;
  const placement = arPlacementOf(config, model?.name, targetProject?.name);

  const handleLaunchAR = () => {
    const mv: any = document.querySelector('model-viewer#mv');
    if (mv?.canActivateAR) {
      mv.activateAR();
    } else {
      showToast('AR requires a supported mobile browser (iOS / Android)');
    }
  };

  return (
    <div>
      <div className="rp-h">
        <div className="ic">
          <BoxIcon size={14} />
        </div>
        <div>
          <h3>AR</h3>
          <div className="t">Delivery</div>
        </div>
      </div>

      <div className="rp-b">
        <div className="grp">
          <div className="row">
            <div>
              <div className="lbl">Product type</div>
              {/* <div className="hint">Decides where it can go in the room</div> */}
            </div>
            <select
              aria-label="Product type"
              style={{ maxWidth: '150px' }}
              value={isOther ? OTHER_TYPE : type?.id || ''}
              onChange={(e) => {
                const productType = e.target.value;
                onUpdateConfig((c) => ({ ...c, ar: { ...c.ar, productType, placement } }));
              }}
            >
              {!type && !isOther && <option value="" disabled>Choose…</option>}
              {GROUPS.map((group) => (
                <optgroup key={group} label={group}>
                  {PRODUCT_TYPES.filter((t, i) => t.group === group && PRODUCT_TYPES.findIndex((x) => x.id === t.id) === i).map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </optgroup>
              ))}
              <option value={OTHER_TYPE}>Other product</option>
            </select>
          </div>
          <div className="row">
            <div className="lbl">Placement</div>
            {isOther ? (
              <select
                aria-label="Placement"
                value={placement}
                onChange={(e) => {
                  const next = e.target.value as ArPlacement;
                  onUpdateConfig((c) => ({ ...c, ar: { ...c.ar, placement: next } }));
                }}
              >
                {(Object.keys(PLACE) as ArPlacement[]).map((p) => <option key={p} value={p}>{PLACE[p]}</option>)}
              </select>
            ) : (
              <span>{type?.high ? 'High on the wall' : PLACE[placement]} only</span>
            )}
          </div>
          {!type && !isOther && (
            <div className="note y">The name doesn't say what this product is. Choose its type, or it goes on the floor.</div>
          )}
          {placement === 'Wall' && <div className="note">The back of the model goes against the wall.</div>}
          {placement === 'Ceiling' && <div className="note">The top of the model goes against the ceiling. iPhones can't show ceiling products in AR.</div>}
        </div>

        <div className="grp">
          <div className="gh">Test on device</div>
          {pageCreated && arViewOn ? (
            <>
              <div className="qr">
                <QRCodeSVG
                  id="ar-inspector-qrcode"
                  value={projectArUrl}
                  size={96}
                  style={{ width: '100%', height: '100%' }}
                  level="M"
                  includeMargin={false}
                />
              </div>
              <div style={{ textAlign: 'center', fontSize: '11px', color: 'var(--ink-3)', marginTop: '7px' }}>
                Scan to open AR view
              </div>
            </>
          ) : (
            <div className="note" style={{ textAlign: 'center' }}>
              {!pageCreated
                ? 'The AR QR code appears once your page is created. Turn on Share to Web in Share.'
                : 'AR View is off for your shared page. Turn it on in Share to get the AR QR code.'}
            </div>
          )}
          <button
            className="btn btn-blue"
            style={{ width: '100%', marginTop: '10px' }}
            onClick={handleLaunchAR}
          >
            Launch AR here
          </button>
          <div className="note y">Desktop preview is not a substitute for testing on a physical device.</div>
        </div>

        <div className="grp">
          <div className="irow">
            <span className="k">USDZ conversion</span>
            <span className="v" style={{ color: 'var(--green)' }}>
              Ready
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
