import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../services/db/database';
import { INITIAL_SETTINGS } from '../../services/db/initialData';
import { settingsApi } from '../../services/api/settingsApi';
import { SystemSettings } from '../../types/auth';
import { useStore } from '../../state/store';
import { getAwsConfig, getIamPolicyJson } from '../../services/aws/awsConfig';
import { listAllCachedAssets, listAllCachedExperiences } from '../../services/aws/localRecords';
import { testAwsConnections } from '../../services/aws/diagnostics';
import {
  SaveIcon,
  ShieldIcon,
  LockIcon,
  BoxIcon,
  SettingsIcon,
  CheckCircleIcon,
  AlertTriangleIcon,
  ChartIcon,
  CopyIcon,
} from '../../components/icons';

export const SuperAdminSettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const { showToast } = useStore();

  const [settings, setSettings] = useState<SystemSettings>(() => db.getSettings());
  const [activeTab, setActiveTab] = useState<'auth' | 'general' | 'security' | 'storage' | 'email' | 'integrations'>('auth');
  const [isSaving, setIsSaving] = useState(false);

  // Where files are stored. Shown only: these are set up with the deployment.
  const {
    s3Bucket,
    region: s3Region,
    cloudFrontDomain: cdnDomain,
    maxUploadSizeMb: maxModelMb,
    dynamoExperiencesTable,
    dynamoAssetsTable,
  } = getAwsConfig();

  // AWS Testing & Status
  const [isTestingAws, setIsTestingAws] = useState(false);
  const [s3TestStatus, setS3TestStatus] = useState<{ success: boolean; message: string; latency?: number } | null>(null);
  const [dynamoTestStatus, setDynamoTestStatus] = useState<{ success: boolean; message: string; latency?: number } | null>(null);
  const [showIamPolicy, setShowIamPolicy] = useState(false);
  const [showRecordsExplorer, setShowRecordsExplorer] = useState(false);
  const [cachedExperiences, setCachedExperiences] = useState(() => listAllCachedExperiences());
  const [cachedAssets, setCachedAssets] = useState(() => listAllCachedAssets());

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setIsSaving(true);
    try {
      await settingsApi.updateSettings(currentUser, settings);
      showToast('System settings saved');
    } catch (err: any) {
      showToast(err.message || 'Failed to save settings');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestAws = async () => {
    setIsTestingAws(true);
    setS3TestStatus(null);
    setDynamoTestStatus(null);
    showToast('Testing AWS S3 Bucket & DynamoDB connections...');
    try {
      const { s3: s3Res, dynamo: dynamoRes } = await testAwsConnections();

      setS3TestStatus(s3Res);
      setDynamoTestStatus(dynamoRes);

      if (s3Res.success && dynamoRes.success) {
        showToast('✅ AWS S3 & DynamoDB connections verified!');
      } else if (s3Res.success || dynamoRes.success) {
        showToast('⚠️ Partial AWS connection success. Review details.');
      } else {
        showToast('❌ AWS connection check failed. Check credentials/tables.');
      }
    } catch (err: any) {
      showToast(`AWS test error: ${err.message || err}`);
    } finally {
      setIsTestingAws(false);
      setCachedExperiences(listAllCachedExperiences());
      setCachedAssets(listAllCachedAssets());
    }
  };

  const handleReset = () => {
    setSettings(JSON.parse(JSON.stringify(INITIAL_SETTINGS)));
    showToast('Defaults restored. Click Save to apply them.');
  };

  return (
    <div className="admin-content-scroll">
      <form onSubmit={handleSave}>
        {/* Page Header */}
        <div className="phead" style={{ marginBottom: '22px' }}>
          <div>
            <h1 style={{ fontSize: '24px', fontWeight: 600 }}>System Settings &amp; Security Governance</h1>
            <div className="sub">Configure platform-wide authentication policies, cloud storage limits, and enterprise integrations</div>
          </div>
          <div className="sp" />
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-sec"
              onClick={() => navigate('/settings')}
              title="Configure workspace branding, 3D specs, domains, and API keys (DynamoDB backed)"
            >
              <SettingsIcon size={14} />
              <span>Workspace Settings</span>
            </button>
            <button type="button" className="btn btn-sec" onClick={handleReset}>
              <span>Reset</span>
            </button>
            <button type="submit" className="btn btn-pri" disabled={isSaving}>
              <SaveIcon size={14} />
              <span>{isSaving ? 'Saving…' : 'Save'}</span>
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="settings-tabs">
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'auth' ? 'active' : ''}`}
            onClick={() => setActiveTab('auth')}
          >
            <LockIcon size={14} />
            <span>Authentication &amp; Password</span>
          </button>
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'general' ? 'active' : ''}`}
            onClick={() => setActiveTab('general')}
          >
            <SettingsIcon size={14} />
            <span>Platform Identity</span>
          </button>
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'security' ? 'active' : ''}`}
            onClick={() => setActiveTab('security')}
          >
            <ShieldIcon size={14} />
            <span>Security &amp; Network</span>
          </button>
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'storage' ? 'active' : ''}`}
            onClick={() => setActiveTab('storage')}
          >
            <BoxIcon size={14} />
            <span>Cloud Storage</span>
          </button>
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'email' ? 'active' : ''}`}
            onClick={() => setActiveTab('email')}
          >
            <CheckCircleIcon size={14} />
            <span>Email Delivery (SMTP)</span>
          </button>
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'integrations' ? 'active' : ''}`}
            onClick={() => setActiveTab('integrations')}
          >
            <ChartIcon size={14} />
            <span>Enterprise SSO &amp; Webhooks</span>
          </button>
        </div>

        {/* ── TAB 1: AUTHENTICATION & PASSWORD POLICIES ── */}
        {activeTab === 'auth' && (
          <div className="grid g2" style={{ gap: '20px' }}>
            {/* Password Complexity Card */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3>Password Complexity Rules</h3>
                  <p>Enforce strict enterprise password criteria across all users and administrators</p>
                </div>
              </div>

              <div className="settings-field">
                <label>Minimum Password Length</label>
                <div className="settings-input-addon">
                  <input
                    type="number"
                    min={8}
                    max={32}
                    value={settings.authentication.passwordMinLength}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        authentication: {
                          ...settings.authentication,
                          passwordMinLength: parseInt(e.target.value) || 8,
                        },
                      })
                    }
                  />
                  <span className="addon-text">characters</span>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Uppercase Letter</div>
                  <div className="settings-row-desc">Require at least one uppercase letter (A-Z)</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.authentication.requireUppercase}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        authentication: {
                          ...settings.authentication,
                          requireUppercase: e.target.checked,
                        },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Lowercase Letter</div>
                  <div className="settings-row-desc">Require at least one lowercase letter (a-z)</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.authentication.requireLowercase}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        authentication: {
                          ...settings.authentication,
                          requireLowercase: e.target.checked,
                        },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Numerical Digit</div>
                  <div className="settings-row-desc">Require at least one numerical digit (0-9)</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.authentication.requireNumbers}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        authentication: {
                          ...settings.authentication,
                          requireNumbers: e.target.checked,
                        },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Special Characters</div>
                  <div className="settings-row-desc">Require at least one symbol (!@#$%^&amp;*)</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.authentication.requireSpecialChars}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        authentication: {
                          ...settings.authentication,
                          requireSpecialChars: e.target.checked,
                        },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>
            </div>

            {/* Lockout & Session Lifecycle Card */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3>Account Lockout &amp; Session Lifecycle</h3>
                  <p>Prevent brute-force attempts and control session token validity</p>
                </div>
              </div>

              <div className="settings-field">
                <label>Session Timeout / Expiration</label>
                <div className="settings-input-addon">
                  <input
                    type="number"
                    min={15}
                    max={10080}
                    value={settings.authentication.sessionTimeoutMinutes}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        authentication: {
                          ...settings.authentication,
                          sessionTimeoutMinutes: parseInt(e.target.value) || 1440,
                        },
                      })
                    }
                  />
                  <span className="addon-text">minutes</span>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* ── TAB 2: PLATFORM IDENTITY & GENERAL ── */}
        {activeTab === 'general' && (
          <div style={{ maxWidth: '640px' }}>
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3>Platform Identity &amp; Localization</h3>
                  <p>Global branding, support channels, and regional settings</p>
                </div>
              </div>

              <fieldset disabled className="settings-coming-soon">
                <legend>Coming soon</legend>
              <div className="settings-field">
                <label>Application Platform Name</label>
                <div className="settings-input-addon">
                  <input
                    type="text"
                    value={settings.general.appName}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        general: { ...settings.general, appName: e.target.value },
                      })
                    }
                  />
                </div>
              </div>

              <div className="settings-field">
                <label>Primary Support Email</label>
                <div className="settings-input-addon">
                  <input
                    type="email"
                    value={settings.general.supportEmail}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        general: { ...settings.general, supportEmail: e.target.value },
                      })
                    }
                  />
                </div>
              </div>

              <div className="settings-field">
                <label>Default System Timezone</label>
                <div className="settings-input-addon">
                  <select
                    value={settings.general.timezone}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        general: { ...settings.general, timezone: e.target.value },
                      })
                    }
                  >
                    <option value="UTC (GMT+00:00)">UTC (GMT+00:00)</option>
                    <option value="America/New_York (EST)">America/New_York (EST)</option>
                    <option value="America/Los_Angeles (PST)">America/Los_Angeles (PST)</option>
                    <option value="Europe/London (GMT)">Europe/London (GMT)</option>
                    <option value="Asia/Kolkata (IST)">Asia/Kolkata (IST)</option>
                  </select>
                </div>
              </div>

              </fieldset>
              <div className="settings-row" style={{ marginTop: '16px' }}>
                <div className="settings-row-info">
                  <div className="settings-row-title" style={{ color: settings.general.maintenanceMode ? 'var(--red)' : 'var(--ink)' }}>
                    Platform Maintenance Mode
                  </div>
                  <div className="settings-row-desc">Only Super Admins can sign in while this is on</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.general.maintenanceMode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        general: { ...settings.general, maintenanceMode: e.target.checked },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>
            </div>
          </div>
        )}

        {/* ── TAB 3: SECURITY & NETWORK ── */}
        {activeTab === 'security' && (
          <div style={{ maxWidth: '680px' }}>
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3>Network Security &amp; Access Controls</h3>
                  <p>Configure IP restrictions, registration policies, and audit retention</p>
                </div>
              </div>

              <fieldset disabled className="settings-coming-soon">
                <legend>Coming soon</legend>
              <div className="settings-field">
                <label>Whitelisted IP CIDR Ranges (One per line)</label>
                <div className="settings-input-addon">
                  <textarea
                    rows={4}
                    style={{ fontFamily: 'Space Mono, monospace', fontSize: '12px' }}
                    value={settings.security.ipAllowlist.join('\n')}
                    placeholder="192.168.1.0/24&#10;10.0.0.0/16"
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        security: {
                          ...settings.security,
                          ipAllowlist: e.target.value.split('\n').filter(Boolean),
                        },
                      })
                    }
                  />
                </div>
              </div>

              </fieldset>

              <fieldset disabled className="settings-coming-soon">
                <legend>Coming soon</legend>
              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Immutable Security Audit Logs</div>
                  <div className="settings-row-desc">Record all authentication and permissions changes to permanent log</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.security.enableAuditLogging}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        security: { ...settings.security, enableAuditLogging: e.target.checked },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Strict HTTPS &amp; Secure Cookies</div>
                  <div className="settings-row-desc">Enforce HSTS and SameSite=Strict cookies for all sessions</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.security.enforceHttps}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        security: { ...settings.security, enforceHttps: e.target.checked },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>
              </fieldset>
            </div>
          </div>
        )}

        {/* ── TAB 4: CLOUD S3, DYNAMODB & IAM GOVERNANCE ── */}
        {activeTab === 'storage' && (
          <div style={{ maxWidth: '780px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Primary AWS Infrastructure Card */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3>Amazon S3 &amp; DynamoDB Cloud Infrastructure</h3>
                  <p>Configure direct S3 bucket storage, DynamoDB experience metadata tables, and CDN distribution</p>
                </div>
                <button
                  type="button"
                  className="btn btn-pri"
                  style={{ height: '32px', fontSize: '12px' }}
                  disabled={isTestingAws}
                  onClick={handleTestAws}
                >
                  <CheckCircleIcon size={14} />
                  <span>{isTestingAws ? 'Testing AWS…' : 'Test S3 & DynamoDB'}</span>
                </button>
              </div>

              {/* Status Diagnostic Badges */}
              {(s3TestStatus || dynamoTestStatus) && (
                <div style={{ marginBottom: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {s3TestStatus && (
                    <div
                      style={{
                        padding: '10px 14px',
                        borderRadius: '8px',
                        fontSize: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        background: s3TestStatus.success ? 'var(--green-bg, rgba(46, 204, 113, 0.12))' : 'var(--red-bg, rgba(231, 76, 60, 0.12))',
                        color: s3TestStatus.success ? 'var(--green, #27ae60)' : 'var(--red, #c0392b)',
                        border: `1px solid ${s3TestStatus.success ? 'rgba(46, 204, 113, 0.25)' : 'rgba(231, 76, 60, 0.25)'}`,
                      }}
                    >
                      {s3TestStatus.success ? <CheckCircleIcon size={15} /> : <AlertTriangleIcon size={15} />}
                      <span style={{ fontWeight: 600 }}>S3 Bucket:</span>
                      <span>{s3TestStatus.message}</span>
                    </div>
                  )}
                  {dynamoTestStatus && (
                    <div
                      style={{
                        padding: '10px 14px',
                        borderRadius: '8px',
                        fontSize: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        background: dynamoTestStatus.success ? 'var(--green-bg, rgba(46, 204, 113, 0.12))' : 'var(--red-bg, rgba(231, 76, 60, 0.12))',
                        color: dynamoTestStatus.success ? 'var(--green, #27ae60)' : 'var(--red, #c0392b)',
                        border: `1px solid ${dynamoTestStatus.success ? 'rgba(46, 204, 113, 0.25)' : 'rgba(231, 76, 60, 0.25)'}`,
                      }}
                    >
                      {dynamoTestStatus.success ? <CheckCircleIcon size={15} /> : <AlertTriangleIcon size={15} />}
                      <span style={{ fontWeight: 600 }}>DynamoDB:</span>
                      <span>{dynamoTestStatus.message}</span>
                    </div>
                  )}
                </div>
              )}

              {/* AWS S3 Bucket Settings */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div className="settings-field">
                  <label>Production S3 Bucket Name</label>
                  <div className="settings-input-addon">
                    <input
                      type="text"
                      value={s3Bucket}
                      placeholder="supermajor-3d"
                      readOnly
                    />
                    <span className="addon-text">s3://</span>
                  </div>
                </div>

                <div className="settings-field">
                  <label>AWS Region</label>
                  <div className="settings-input-addon">
                    <select aria-label="AWS Region" value={s3Region} disabled>
                      <option value="eu-north-1">Europe (Stockholm) - eu-north-1</option>
                      <option value="us-east-1">US East (N. Virginia) - us-east-1</option>
                      <option value="us-east-2">US East (Ohio) - us-east-2</option>
                      <option value="us-west-2">US West (Oregon) - us-west-2</option>
                      <option value="eu-west-1">EU (Ireland) - eu-west-1</option>
                      <option value="eu-central-1">EU (Frankfurt) - eu-central-1</option>
                      <option value="ap-southeast-1">Asia Pacific (Singapore) - ap-southeast-1</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* DynamoDB Tables */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginTop: '12px' }}>
                <div className="settings-field">
                  <label>DynamoDB Experiences Table</label>
                  <div className="settings-input-addon">
                    <input
                      type="text"
                      value={dynamoExperiencesTable}
                      placeholder="experiences"
                      readOnly
                    />
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--ink-2)', marginTop: '4px' }}>Primary Key: <code>experienceId (S)</code></div>
                </div>

                <div className="settings-field">
                  <label>DynamoDB Assets Table</label>
                  <div className="settings-input-addon">
                    <input
                      type="text"
                      value={dynamoAssetsTable}
                      placeholder="experience-assets"
                      readOnly
                    />
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--ink-2)', marginTop: '4px' }}>Primary Key: <code>assetId (S)</code></div>
                </div>
              </div>

              {/* CDN & Upload Limits */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginTop: '12px' }}>
                <div className="settings-field">
                  <label>CloudFront CDN Asset Domain (Optional)</label>
                  <div className="settings-input-addon">
                    <input
                      type="text"
                      value={cdnDomain}
                      placeholder="d123456abcdef8.cloudfront.net"
                      readOnly
                    />
                    <span className="addon-text">HTTPS</span>
                  </div>
                </div>

                <div className="settings-field">
                  <label>Max Single Model Upload Size</label>
                  <div className="settings-input-addon">
                    <input
                      type="number"
                      value={maxModelMb}
                      readOnly
                    />
                    <span className="addon-text">MB</span>
                  </div>
                </div>
              </div>

              <div style={{ fontSize: '11px', color: 'var(--ink-2)', marginTop: '14px' }}>
                These values can't be edited here. The bucket, table and AWS keys used for publishing are set on the server
                (<code>backend/.env</code>); the test above checks those.
              </div>
            </div>

            {/* IAM Least-Privilege Policy Box */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <ShieldIcon size={16} />
                    <span>Recommended IAM Least-Privilege Policy</span>
                  </h3>
                  <p>Attach this policy to your AWS IAM User / Execution Role to grant exact S3 and DynamoDB permissions</p>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn btn-sec"
                    style={{ height: '28px', fontSize: '11px' }}
                    onClick={() => {
                      const json = getIamPolicyJson({
                        s3Bucket,
                        region: s3Region,
                        dynamoExperiencesTable,
                        dynamoAssetsTable,
                      });
                      navigator.clipboard.writeText(json);
                      showToast('IAM Policy JSON copied to clipboard');
                    }}
                  >
                    <CopyIcon size={12} />
                    <span>Copy IAM Policy</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sec"
                    style={{ height: '28px', fontSize: '11px' }}
                    onClick={() => setShowIamPolicy(!showIamPolicy)}
                  >
                    <span>{showIamPolicy ? 'Hide' : 'View Policy'}</span>
                  </button>
                </div>
              </div>

              {showIamPolicy && (
                <div style={{ marginTop: '12px' }}>
                  <pre
                    style={{
                      background: 'var(--bg-canvas, #1a1a1a)',
                      color: '#00ffaa',
                      padding: '14px',
                      borderRadius: '8px',
                      fontSize: '11px',
                      fontFamily: "'Space Mono', monospace",
                      overflowX: 'auto',
                      maxHeight: '260px',
                    }}
                  >
                    {getIamPolicyJson({
                      s3Bucket,
                      region: s3Region,
                      dynamoExperiencesTable,
                      dynamoAssetsTable,
                    })}
                  </pre>
                </div>
              )}
            </div>

            {/* DynamoDB & S3 Cloud Records Explorer */}
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <BoxIcon size={16} />
                    <span>Cloud Synced DynamoDB &amp; S3 Records</span>
                  </h3>
                  <p>View live persisted experiences ({cachedExperiences.length}) and asset records ({cachedAssets.length})</p>
                </div>
                <button
                  type="button"
                  className="btn btn-sec"
                  style={{ height: '28px', fontSize: '11px' }}
                  onClick={() => {
                    setCachedExperiences(listAllCachedExperiences());
                    setCachedAssets(listAllCachedAssets());
                    setShowRecordsExplorer(!showRecordsExplorer);
                  }}
                >
                  <span>{showRecordsExplorer ? 'Collapse' : 'Inspect Records'}</span>
                </button>
              </div>

              {showRecordsExplorer && (
                <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <h5 style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: 600, color: 'var(--ink-2)' }}>
                      DynamoDB Table: <code>{dynamoExperiencesTable}</code>
                    </h5>
                    {cachedExperiences.length === 0 ? (
                      <div style={{ fontSize: '12px', color: 'var(--ink-2)', fontStyle: 'italic', padding: '8px 0' }}>
                        No published experience records found in cache yet. Publish a 3D model in Studio to see records here.
                      </div>
                    ) : (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', fontSize: '11px', borderCollapse: 'collapse', textAlign: 'left' }}>
                          <thead>
                            <tr style={{ borderBottom: '1px solid var(--line)', color: 'var(--ink-2)' }}>
                              <th style={{ padding: '6px 8px' }}>Experience ID</th>
                              <th style={{ padding: '6px 8px' }}>Name</th>
                              <th style={{ padding: '6px 8px' }}>Status</th>
                              <th style={{ padding: '6px 8px' }}>Asset ID</th>
                              <th style={{ padding: '6px 8px' }}>Features</th>
                              <th style={{ padding: '6px 8px' }}>Created</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cachedExperiences.slice(0, 5).map((exp) => (
                              <tr key={exp.experienceId} style={{ borderBottom: '1px solid var(--line, #eee)' }}>
                                <td style={{ padding: '6px 8px', fontFamily: 'monospace' }}>{exp.experienceId}</td>
                                <td style={{ padding: '6px 8px', fontWeight: 600 }}>{exp.name}</td>
                                <td style={{ padding: '6px 8px' }}>
                                  <span style={{ padding: '2px 6px', borderRadius: '4px', background: 'var(--green-bg, #e8f8f0)', color: 'var(--green, #27ae60)', fontWeight: 600 }}>
                                    {exp.status}
                                  </span>
                                </td>
                                <td style={{ padding: '6px 8px', fontFamily: 'monospace' }}>{exp.modelAssetId || '-'}</td>
                                <td style={{ padding: '6px 8px' }}>3D · AR · VR</td>
                                <td style={{ padding: '6px 8px', color: 'var(--ink-2)' }}>{new Date(exp.createdAt).toLocaleDateString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div style={{ marginTop: '8px' }}>
                    <h5 style={{ margin: '0 0 6px 0', fontSize: '12px', fontWeight: 600, color: 'var(--ink-2)' }}>
                      DynamoDB Table: <code>{dynamoAssetsTable}</code>
                    </h5>
                    {cachedAssets.length === 0 ? (
                      <div style={{ fontSize: '12px', color: 'var(--ink-2)', fontStyle: 'italic', padding: '8px 0' }}>
                        No asset records stored in cache yet. Upload a 3D model to see tracked assets.
                      </div>
                    ) : (
                      <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', fontSize: '11px', borderCollapse: 'collapse', textAlign: 'left' }}>
                          <thead>
                            <tr style={{ borderBottom: '1px solid var(--line)', color: 'var(--ink-2)' }}>
                              <th style={{ padding: '6px 8px' }}>Asset ID</th>
                              <th style={{ padding: '6px 8px' }}>File Name</th>
                              <th style={{ padding: '6px 8px' }}>Size</th>
                              <th style={{ padding: '6px 8px' }}>S3 Key</th>
                              <th style={{ padding: '6px 8px' }}>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cachedAssets.slice(0, 5).map((ast) => (
                              <tr key={ast.assetId} style={{ borderBottom: '1px solid var(--line, #eee)' }}>
                                <td style={{ padding: '6px 8px', fontFamily: 'monospace' }}>{ast.assetId}</td>
                                <td style={{ padding: '6px 8px', fontWeight: 600 }}>{ast.fileName}</td>
                                <td style={{ padding: '6px 8px' }}>{((ast.fileSizeBytes || 0) / (1024 * 1024)).toFixed(1)} MB</td>
                                <td style={{ padding: '6px 8px', fontFamily: 'monospace', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {ast.s3Key}
                                </td>
                                <td style={{ padding: '6px 8px' }}>
                                  <span style={{ padding: '2px 6px', borderRadius: '4px', background: 'var(--green-bg, #e8f8f0)', color: 'var(--green, #27ae60)', fontWeight: 600 }}>
                                    {ast.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── TAB 5: EMAIL SMTP DELIVERY ── */}
        {activeTab === 'email' && (
          <div style={{ maxWidth: '640px' }}>
            <fieldset disabled className="settings-coming-soon">
                <legend>Coming soon</legend>
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3>SMTP Transactional Mailer</h3>
                  <p>Configure mail delivery server for verification codes and security notices</p>
                </div>
                <button
                  type="button"
                  className="btn btn-sec"
                  style={{ height: '28px', fontSize: '11px' }}
                  onClick={() => showToast(`Test email queued to ${settings.email.senderEmail}`)}
                >
                  <span>Send Test Email</span>
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '14px' }}>
                <div className="settings-field">
                  <label>SMTP Host</label>
                  <div className="settings-input-addon">
                    <input
                      type="text"
                      value={settings.email.smtpHost}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          email: { ...settings.email, smtpHost: e.target.value },
                        })
                      }
                    />
                  </div>
                </div>

                <div className="settings-field">
                  <label>SMTP Port</label>
                  <div className="settings-input-addon">
                    <input
                      type="number"
                      value={settings.email.smtpPort}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          email: { ...settings.email, smtpPort: parseInt(e.target.value) || 587 },
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="settings-field">
                <label>Sender Display Name</label>
                <div className="settings-input-addon">
                  <input
                    type="text"
                    value={settings.email.senderName}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        email: { ...settings.email, senderName: e.target.value },
                      })
                    }
                  />
                </div>
              </div>

              <div className="settings-field">
                <label>Sender Email Address</label>
                <div className="settings-input-addon">
                  <input
                    type="email"
                    value={settings.email.senderEmail}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        email: { ...settings.email, senderEmail: e.target.value },
                      })
                    }
                  />
                </div>
              </div>
            </div>
            </fieldset>
          </div>
        )}

        {/* ── TAB 6: ENTERPRISE SSO & WEBHOOKS ── */}
        {activeTab === 'integrations' && (
          <div style={{ maxWidth: '680px' }}>
            <fieldset disabled className="settings-coming-soon">
                <legend>Coming soon</legend>
            <div className="settings-card">
              <div className="settings-card-header">
                <div>
                  <h3>Enterprise Single Sign-On &amp; Webhooks</h3>
                  <p>Federated identity protocols and live SIEM audit event webhooks</p>
                </div>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Google Workspace OAuth 2.0</div>
                  <div className="settings-row-desc">Allow Google SSO authentication for corporate domain users</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.integrations.googleSsoEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        integrations: { ...settings.integrations, googleSsoEnabled: e.target.checked },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Microsoft Entra ID / 365</div>
                  <div className="settings-row-desc">Authenticate via Microsoft enterprise Azure Active Directory</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.integrations.microsoftSsoEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        integrations: { ...settings.integrations, microsoftSsoEnabled: e.target.checked },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>

              <div className="settings-row">
                <div className="settings-row-info">
                  <div className="settings-row-title">Okta &amp; SAML 2.0 Identity Provider</div>
                  <div className="settings-row-desc">Custom SAML metadata exchange and role assertion mapping</div>
                </div>
                <label className="settings-switch">
                  <input
                    type="checkbox"
                    checked={settings.integrations.samlSsoEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        integrations: { ...settings.integrations, samlSsoEnabled: e.target.checked },
                      })
                    }
                  />
                  <span className="settings-switch-slider" />
                </label>
              </div>

              <div className="settings-field" style={{ marginTop: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <label style={{ margin: 0 }}>Security Audit Webhook Endpoint URL</label>
                  <button
                    type="button"
                    className="btn btn-sec"
                    style={{ height: '24px', fontSize: '11px', padding: '0 8px' }}
                    onClick={() => showToast('Test security webhook event dispatched (200 OK)')}
                  >
                    Test Webhook
                  </button>
                </div>
                <div className="settings-input-addon">
                  <input
                    type="url"
                    placeholder="https://your-security-siem.com/webhooks/supermajor"
                    value={settings.integrations.webhookUrl || ''}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        integrations: { ...settings.integrations, webhookUrl: e.target.value },
                      })
                    }
                  />
                </div>
              </div>
            </div>
            </fieldset>
          </div>
        )}
      </form>
    </div>
  );
};
