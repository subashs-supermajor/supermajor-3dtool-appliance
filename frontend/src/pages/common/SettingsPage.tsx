import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useStore } from '../../state/store';
import { useAuth } from '../../context/AuthContext';
import { workspaceSettingsApi, workspaceIdFor, PLATFORM_SPEC_ID } from '../../services/api/workspaceSettingsApi';
import {
  ShieldIcon,
  BoxIcon,
  SaveIcon,
  SettingsIcon,
  FolderIcon,
  GridIcon,
  AlertTriangleIcon,
  LockIcon,
  UsersIcon,
} from '../../components/icons';

const CATEGORIES = ['Eyewear', 'Watches', 'Jewelry', 'Handbags', 'Footwear', 'Other'];

type SettingsTab = 'general' | 'specs' | 'brand' | 'billing' | 'api' | 'danger';
const TAB_IDS: SettingsTab[] = ['general', 'specs', 'brand', 'billing', 'api', 'danger'];

interface SettingsPageProps {
  /** Rendered inside the Studio shell, which already scrolls and pads its content. */
  embedded?: boolean;
}

type Tone = 'accent' | 'red' | 'green' | 'blue';

/** Card header: a tinted icon, a title and a one-line explanation. */
const CardTitle: React.FC<{ icon: React.ReactNode; tone?: Tone; title: string; description: string }> = ({
  icon,
  tone = 'accent',
  title,
  description,
}) => (
  <div className="settings-card-title">
    <span className={`settings-card-icon ${tone === 'accent' ? '' : tone}`} aria-hidden="true">
      {icon}
    </span>
    <div>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  </div>
);

/** A setting that is planned but not built yet: shown quietly, not usable. */
const ComingSoonCard: React.FC<{ icon: React.ReactNode; tone?: Tone; title: string; description: string }> = ({
  icon,
  tone,
  title,
  description,
}) => (
  <div className="settings-card is-soon" aria-disabled="true">
    <div className="settings-card-header">
      <CardTitle icon={icon} tone={tone} title={title} description={description} />
      <span className="chip" style={{ fontSize: '10px', fontWeight: 600, flexShrink: 0 }}>
        Coming soon
      </span>
    </div>
  </div>
);

/** A used / total figure with a bar that turns amber, then red, as it fills. */
const UsageMeter: React.FC<{ label: string; used: number; total: number }> = ({ label, used, total }) => {
  const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
  const level = pct >= 100 ? 'full' : pct >= 80 ? 'warn' : '';
  return (
    <div className="settings-meter">
      <div className="settings-meter-label">{label}</div>
      <div className="settings-meter-value">
        {used} <small>/ {total}</small>
      </div>
      <div
        className="settings-meter-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={used}
      >
        <div className={`settings-meter-fill ${level}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

export const SettingsPage: React.FC<SettingsPageProps> = ({ embedded = false }) => {
  const [searchParams] = useSearchParams();
  const { org, studioName, setStudioName, budgets, addBudget, maxUploadMb, setMaxUploadMb, teamMembers, getAllModels, showToast } = useStore();
  const { currentUser } = useAuth();
  const workspaceId = workspaceIdFor(currentUser);
  // 3D Spec Rules are one set for everybody; only admins and super admins change them.
  const canEditSpecs = currentUser?.roleType === 'ADMIN' || currentUser?.roleType === 'SUPER_ADMIN';

  const tabParam = searchParams.get('tab') as SettingsTab | null;
  const [activeTab, setActiveTab] = useState<SettingsTab>(tabParam && TAB_IDS.includes(tabParam) ? tabParam : 'general');

  useEffect(() => {
    const t = searchParams.get('tab') as SettingsTab | null;
    if (t && TAB_IDS.includes(t)) setActiveTab(t);
  }, [searchParams]);

  const [workspaceName, setWorkspaceName] = useState(studioName);
  const [editBudgets, setEditBudgets] = useState<Record<string, number>>({ ...budgets });
  const [maxFileSize, setMaxFileSize] = useState<number>(maxUploadMb);
  const [isSaving, setIsSaving] = useState(false);

  // Saved values for this account replace the defaults once they load.
  useEffect(() => {
    let isMounted = true;
    workspaceSettingsApi
      .getSettings(PLATFORM_SPEC_ID)
      .then((s) => {
        if (!isMounted || !s) return;
        if (s.budgets && Object.keys(s.budgets).length > 0) setEditBudgets((prev) => ({ ...prev, ...s.budgets }));
        if (s.maxFileSize > 0) setMaxFileSize(s.maxFileSize);
        if (s.studioName) setWorkspaceName(s.studioName);
      })
      .catch((err) => console.warn('[spec rules load error]', err));
    return () => {
      isMounted = false;
    };
  }, [workspaceId]);

  const handleSaveAll = async () => {
    // The studio name is one for everybody; only admins and super admins change it.
    if (!canEditSpecs) return;
    const name = workspaceName.trim();
    if (!name) {
      showToast('Enter a studio name.');
      setActiveTab('general');
      return;
    }
    setIsSaving(true);
    try {
      setStudioName(name);
      const res = await workspaceSettingsApi.updateSettings({ studioName: name }, PLATFORM_SPEC_ID);
      showToast(
        res.localOnly
          ? 'Studio name saved on this device only — the shared copy couldn’t be reached. It will be sent again automatically.'
          : 'Studio name saved for all accounts'
      );
    } catch (err: any) {
      showToast(`Settings could not be saved: ${err?.message || err}`);
    } finally {
      setIsSaving(false);
    }
  };

  // 3D Spec Rules: each card has its own Save. The values are saved once, under
  // the shared key, and every account (users, admins, super admins) uses them.
  const [savingSpec, setSavingSpec] = useState<'budgets' | 'size' | null>(null);
  const saveSpecRules = async (part: 'budgets' | 'size') => {
    if (!canEditSpecs) return;
    const patch: { budgets?: Record<string, number>; maxFileSize?: number } = {};
    if (part === 'budgets') {
      const cleanBudgets: Record<string, number> = {};
      for (const cat of CATEGORIES) {
        const v = Math.round(Number(editBudgets[cat]));
        if (!(v >= 1000 && v <= 2000000)) {
          showToast(`Enter a triangle budget between 1,000 and 2,000,000 for ${cat}.`);
          return;
        }
        cleanBudgets[cat] = v;
      }
      patch.budgets = cleanBudgets;
    } else {
      const size = Math.round(maxFileSize);
      if (!(size >= 1 && size <= 500)) {
        showToast('Max file size must be between 1 and 500 MB.');
        return;
      }
      patch.maxFileSize = size;
    }

    setSavingSpec(part);
    try {
      const res = await workspaceSettingsApi.updateSettings(patch, PLATFORM_SPEC_ID);
      // This account uses the new values straight away; others pick them up on
      // sign-in or when they return to their tab.
      if (patch.budgets) Object.entries(patch.budgets).forEach(([cat, val]) => addBudget(cat, val));
      if (patch.maxFileSize) setMaxUploadMb(patch.maxFileSize);
      const what = part === 'budgets' ? 'Triangle budgets' : 'Max file size';
      showToast(
        res.localOnly
          ? `${what} saved on this device only — the shared copy couldn't be reached. It will be sent again automatically.`
          : `${what} saved for all accounts`
      );
    } catch (err: any) {
      showToast(`Could not save: ${err?.message || err}`);
    } finally {
      setSavingSpec(null);
    }
  };

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'general', label: 'General', icon: <SettingsIcon size={14} /> },
    { id: 'specs', label: '3D Spec Rules', icon: <BoxIcon size={14} /> },
    { id: 'brand', label: 'Brand & Viewer', icon: <FolderIcon size={14} /> },
    { id: 'billing', label: 'Plan & Usage', icon: <GridIcon size={14} /> },
    { id: 'api', label: 'API Keys', icon: <ShieldIcon size={14} /> },
    { id: 'danger', label: 'Danger Zone', icon: <AlertTriangleIcon size={14} /> },
  ];

  const modelCount = getAllModels().length;
  const seatsUsed = teamMembers.length + 1;
  // The top Save is for the General tab; 3D Spec Rules cards have their own.
  const hasSavableFields = activeTab === 'general' && canEditSpecs;

  return (
    <div className={embedded ? undefined : 'admin-content-scroll'}>
      <div className="settings-page-head">
        <div>
          <h1>Settings</h1>
          <div className="sub">Your studio name, 3D model limits and plan.</div>
        </div>
        {hasSavableFields && (
          <button
            type="button"
            className="btn btn-pri"
            onClick={handleSaveAll}
            disabled={isSaving}
            style={{ opacity: isSaving ? 0.7 : 1, cursor: isSaving ? 'not-allowed' : 'pointer' }}
          >
            <SaveIcon size={14} />
            <span>{isSaving ? 'Saving…' : 'Save changes'}</span>
          </button>
        )}
      </div>

      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`settings-tab-btn ${tab.id === 'danger' ? 'danger' : ''} ${activeTab === tab.id ? 'active' : ''}`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {activeTab === 'general' && (
        <div className="settings-body" key="general">
          <div className="settings-card">
            <div className="settings-card-header">
              <CardTitle
                icon={<SettingsIcon size={16} />}
                title="Studio name"
                description={
                  canEditSpecs
                    ? 'One name for the whole studio. Every account sees it in the sidebar, profile and invitations.'
                    : 'Set by your admin for every account.'
                }
              />
            </div>
            <div className="settings-field">
              <label htmlFor="ws-name">Studio name</label>
              <div className="settings-input-addon">
                <input
                  id="ws-name"
                  type="text"
                  value={workspaceName}
                  maxLength={60}
                  onChange={(e) => setWorkspaceName(e.target.value)}
                  placeholder="Enter studio name"
                  disabled={!canEditSpecs}
                  readOnly={!canEditSpecs}
                />
                {/* <span className="addon-text">{workspaceName.length}/60</span> */}
              </div>
            </div>
          </div>

          <ComingSoonCard
            icon={<ShieldIcon size={16} />}
            tone="blue"
            title="Viewer & publishing permissions"
            description="Turn the Super Major watermark and public share links on or off for the whole workspace."
          />
          <ComingSoonCard
            icon={<LockIcon size={16} />}
            tone="blue"
            title="Embed domain whitelist"
            description="Choose which websites may embed your published 3D viewers."
          />
        </div>
      )}

      {activeTab === 'specs' && (
        <div className="settings-body" key="specs">
          <div className="settings-callout" role="note">
            <ShieldIcon size={16} />
            <span>
              {canEditSpecs
                ? 'These rules apply to every account: users, admins and super admins. Changes take effect for everyone after you save.'
                : 'Set by your administrator. These rules apply to every account and can only be changed by an admin.'}
            </span>
          </div>
          <div className="settings-card">
            <div className="settings-card-header">
              <CardTitle
                icon={<BoxIcon size={16} />}
                title="Triangle budget by category"
                description="The editor warns when a model in that category has more triangles than this."
              />
            </div>

            <div>
              {CATEGORIES.map((cat) => (
                <div key={cat} className="settings-budget-row">
                  <label htmlFor={`budget-${cat}`}>{cat}</label>
                  <div className="settings-input-addon">
                    <input
                      id={`budget-${cat}`}
                      type="number"
                      step={5000}
                      min={1000}
                      max={2000000}
                      value={editBudgets[cat] ?? ''}
                      disabled={!canEditSpecs}
                      onChange={(e) => setEditBudgets({ ...editBudgets, [cat]: Number(e.target.value) })}
                    />
                    {/* <span className="addon-text">triangles</span> */}
                  </div>
                </div>
              ))}
            </div>
            {canEditSpecs && (
              <div className="settings-actions">
                <button
                  type="button"
                  className="btn btn-pri"
                  onClick={() => saveSpecRules('budgets')}
                  disabled={savingSpec !== null}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', opacity: savingSpec === 'budgets' ? 0.7 : 1 }}
                >
                  <SaveIcon size={14} />
                  <span>{savingSpec === 'budgets' ? 'Saving…' : 'Save'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="settings-card">
            <div className="settings-card-header">
              <CardTitle
                icon={<FolderIcon size={16} />}
                tone="blue"
                title="Max 3D file size"
                description="Larger GLB / glTF files are refused when uploading or importing. This applies to every user except admins, who have no size limit."
              />
            </div>
            <div className="settings-field">
              <label htmlFor="max-file-size">Max file size</label>
              <div className="settings-input-addon" style={{ maxWidth: '260px' }}>
                <input
                  id="max-file-size"
                  type="number"
                  min={1}
                  max={500}
                  value={maxFileSize}
                  disabled={!canEditSpecs}
                  onChange={(e) => setMaxFileSize(Number(e.target.value))}
                />
                <span className="addon-text">MB per file</span>
              </div>
              <div className="settings-hint">Allowed range: 1 to 500 MB.</div>
            </div>
            {canEditSpecs && (
              <div className="settings-actions">
                <button
                  type="button"
                  className="btn btn-pri"
                  onClick={() => saveSpecRules('size')}
                  disabled={savingSpec !== null}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', opacity: savingSpec === 'size' ? 0.7 : 1 }}
                >
                  <SaveIcon size={14} />
                  <span>{savingSpec === 'size' ? 'Saving…' : 'Save'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'brand' && (
        <div className="settings-body" key="brand">
          <ComingSoonCard
            icon={<FolderIcon size={16} />}
            title="Workspace logo"
            description="Show your own logo in the published viewer's header and embeds."
          />
          <ComingSoonCard
            icon={<GridIcon size={16} />}
            title="Watermark style"
            description="Choose how the corner badge looks on embedded viewers."
          />
        </div>
      )}

      {activeTab === 'billing' && (
        <div className="settings-body" key="billing">
          <div className="settings-card">
            <div className="settings-card-header">
              <CardTitle
                icon={<GridIcon size={16} />}
                tone="green"
                title={`${org?.plan || 'Studio'} plan`}
                description="What this workspace is using."
              />
              <span className="chip live" style={{ fontSize: '10px', flexShrink: 0 }}>Active</span>
            </div>
            <div className="settings-usage">
              <UsageMeter label="Team seats" used={seatsUsed} total={org?.seats?.t || 10} />
              <UsageMeter label="3D models" used={modelCount} total={org?.models?.t || 50} />
            </div>
          </div>
          <ComingSoonCard
            icon={<UsersIcon size={16} />}
            tone="green"
            title="Upgrade & invoices"
            description="Change your plan and download invoices."
          />
        </div>
      )}

      {activeTab === 'api' && (
        <div className="settings-body" key="api">
          <ComingSoonCard
            icon={<ShieldIcon size={16} />}
            title="API keys"
            description="Create keys that let other tools publish models and fetch 3D file links automatically."
          />
        </div>
      )}

      {activeTab === 'danger' && (
        <div className="settings-body" key="danger">
          <div className="settings-callout red" role="note">
            <AlertTriangleIcon size={16} />
            <span>These actions affect everyone in the workspace. They are not available yet, and will ask you to confirm when they are.</span>
          </div>
          <ComingSoonCard
            icon={<FolderIcon size={16} />}
            title="Export workspace data"
            description="Download all your 3D files, images and settings as one archive."
          />
          <div className="settings-card is-danger is-soon" aria-disabled="true">
            <div className="settings-card-header">
              <CardTitle
                icon={<AlertTriangleIcon size={16} />}
                tone="red"
                title="Delete workspace"
                description="Remove every project, model and member in this workspace. To delete only your own account, use Profile & Security."
              />
              <span className="chip" style={{ fontSize: '10px', fontWeight: 600, flexShrink: 0 }}>
                Coming soon
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
