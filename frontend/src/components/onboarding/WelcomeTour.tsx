import React, { useEffect, useState } from 'react';
import {
  X,
  ArrowLeft,
  Upload,
  Sun,
  Lightbulb,
  Camera,
  Palette,
  Layers,
  MapPin,
  Play,
  Share2,
  Box,
  Sparkles,
  Globe,
  Plus,
  Eye,
  Download,
} from 'lucide-react';

/* ── First-visit memory ──────────────────────────────────────────
   The welcome shows once per account, the first time it opens the editor. */
const seenKey = (userKey: string) => `sm_welcome_seen_${userKey}`;

export function hasSeenWelcome(userKey: string): boolean {
  try {
    return localStorage.getItem(seenKey(userKey)) === '1';
  } catch {
    return true; // storage blocked: never nag
  }
}

export function markWelcomeSeen(userKey: string): void {
  try {
    localStorage.setItem(seenKey(userKey), '1');
  } catch {
    /* storage blocked */
  }
}

/** Opens the tutorials from anywhere (e.g. the Help menu). */
export const OPEN_TUTORIALS_EVENT = 'sm:open-tutorials';
export const openTutorials = () => window.dispatchEvent(new Event(OPEN_TUTORIALS_EVENT));

/* ── Tutorial content ─────────────────────────────────────────── */
interface Tutorial {
  id: string;
  title: string;
  icon: React.ReactNode;
  /** Small picture of the part of the editor the tutorial is about. */
  mock: React.ReactNode;
  steps: string[];
}

const Bar: React.FC<{ w?: string; accent?: boolean }> = ({ w = '100%', accent }) => (
  <span className={`wt-bar ${accent ? 'accent' : ''}`} style={{ width: w }} />
);

const Swatches: React.FC<{ colors: string[] }> = ({ colors }) => (
  <span className="wt-swatches">
    {colors.map((c) => (
      <span key={c} style={{ background: c }} />
    ))}
  </span>
);

export const TUTORIALS: Tutorial[] = [
  {
    id: 'import',
    title: 'Import a model',
    icon: <Upload size={14} />,
    mock: (
      <div className="wt-mock wt-mock-center">
        <span className="wt-drop">
          <Upload size={18} />
        </span>
        <span className="wt-pill accent">Browse</span>
      </div>
    ),
    steps: [
      'Drag a .glb or .gltf file onto the 3D view, or click Browse 3D File.',
      'To replace it later, open the menu (top left) and choose Import.',
      'The model is saved in your project straight away.',
    ],
  },
  {
    id: 'scene',
    title: 'Scene',
    icon: <Sun size={14} />,
    mock: (
      <div className="wt-mock">
        <div className="wt-row"><span>Environment</span><Bar w="40%" /></div>
        <div className="wt-row"><span>Background</span><Swatches colors={['#fff', '#d9d5cc', '#16150f']} /></div>
        <div className="wt-row"><span>Ground</span><span className="wt-toggle on" /></div>
      </div>
    ),
    steps: [
      'Open Scene Settings in the left bar.',
      'Pick an environment from the library to light and reflect on the model.',
      'Choose a background colour and turn the ground and contact shadow on or off.',
    ],
  },
  {
    id: 'lighting',
    title: 'Lighting',
    icon: <Lightbulb size={14} />,
    mock: (
      <div className="wt-mock">
        <div className="wt-row"><span>Exposure</span><span className="wt-slider"><i style={{ left: '60%' }} /></span></div>
        <div className="wt-row"><span>Shadow</span><span className="wt-slider"><i style={{ left: '35%' }} /></span></div>
        <div className="wt-row"><span>Key light</span><span className="wt-toggle on" /></div>
      </div>
    ),
    steps: [
      'Open Lighting in the left bar.',
      'Use exposure and shadow sliders to make the model brighter or softer.',
      'Add lights under Light types for extra highlights.',
    ],
  },
  {
    id: 'views',
    title: 'Camera views',
    icon: <Camera size={14} />,
    mock: (
      <div className="wt-mock wt-mock-grid">
        {['Front', 'Side', 'Top', 'Detail'].map((n) => (
          <span key={n} className="wt-thumb">{n}</span>
        ))}
      </div>
    ),
    steps: [
      'Turn and zoom the model to the angle you like.',
      'Open Camera Views and click + to save that angle.',
      'Click a saved view to jump back to it.',
    ],
  },
  {
    id: 'variants',
    title: 'Variants',
    icon: <Palette size={14} />,
    mock: (
      <div className="wt-mock">
        <div className="wt-row"><span><span className="wt-dot" style={{ background: '#2C55E8' }} />Blue</span><Box size={12} /></div>
        <div className="wt-row"><span><span className="wt-dot" style={{ background: '#D2622F' }} />Orange</span><Box size={12} /></div>
        <div className="wt-row add"><Plus size={12} /><span>Add variant</span></div>
      </div>
    ),
    steps: [
      'Open Color Variants in the left bar.',
      'Click +. A file picker opens so you can add a 3D model for the new variant.',
      'Each variant keeps its own materials, scene and views.',
    ],
  },
  {
    id: 'materials',
    title: 'Materials',
    icon: <Layers size={14} />,
    mock: (
      <div className="wt-mock wt-mock-balls">
        <span className="wt-ball" style={{ background: 'radial-gradient(circle at 35% 30%, #ffd6a8, #d2622f 60%, #6e2a0d)' }} />
        <span className="wt-ball" style={{ background: 'radial-gradient(circle at 35% 30%, #fff, #b9b5ac 55%, #4a4741)' }} />
        <span className="wt-ball" style={{ background: 'radial-gradient(circle at 35% 30%, #a8c0ff, #2c55e8 60%, #0d1f6e)' }} />
      </div>
    ),
    steps: [
      'Click a part of the model, or pick it in PBR Materials.',
      'Change its colour, roughness, metalness or add a texture.',
      'Hide parts you do not want to show from the parts list.',
    ],
  },
  {
    id: 'hotspots',
    title: 'Hotspots',
    icon: <MapPin size={14} />,
    mock: (
      <div className="wt-mock wt-mock-center">
        <span className="wt-hotspot">1</span>
        <span className="wt-note"><Bar w="70%" /><Bar w="45%" /></span>
      </div>
    ),
    steps: [
      'Open Hotspots & Annotations and click +.',
      'Click on the model where the hotspot should sit.',
      'Give it a title and text; viewers see it when they tap the pin.',
    ],
  },
  {
    id: 'animation',
    title: 'Animation',
    icon: <Play size={14} />,
    mock: (
      <div className="wt-mock">
        <div className="wt-timeline">
          <span className="wt-play"><Play size={10} /></span>
          <span className="wt-track"><i style={{ left: '20%' }} /><i style={{ left: '55%' }} /><i style={{ left: '80%' }} /></span>
        </div>
        <div className="wt-row"><span>Turntable</span><span className="wt-toggle on" /></div>
      </div>
    ),
    steps: [
      'Open Animation to see the timeline under the 3D view.',
      'Add keyframes, or play animations that came with the file.',
      'Record 360° (top right of the view) saves a turntable video.',
    ],
  },
  {
    id: 'share',
    title: 'Share & export',
    icon: <Share2 size={14} />,
    mock: (
      <div className="wt-mock">
        <div className="wt-row"><span><Eye size={11} /> Preview</span><span className="wt-pill">Open</span></div>
        <div className="wt-row"><span><Globe size={11} /> Share link</span><span className="wt-pill accent">Copy</span></div>
        <div className="wt-row"><span><Download size={11} /> Export</span><span className="wt-pill">GLB</span></div>
      </div>
    ),
    steps: [
      'Click Preview to see the model as your viewers will.',
      'Click Share to publish it and copy the link or embed code.',
      'Menu ▸ Export downloads the model as GLB, glTF, USDZ, OBJ or STL.',
      'Menu ▸ Version History lets you go back to an earlier version.',
    ],
  },
];

/* ── Welcome ──────────────────────────────────────────────────── */
export const WelcomeModal: React.FC<{
  firstName?: string;
  onStart: () => void;
  onClose: () => void;
}> = ({ firstName, onStart, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="wt-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wt-welcome" role="dialog" aria-modal="true" aria-labelledby="wt-welcome-title">
        <button type="button" className="wt-x" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </button>
        <h2 id="wt-welcome-title">Welcome to Super Major!</h2>

        <div className="wt-hero">
          <div className="wt-hero-tile t1"><Box size={40} strokeWidth={1.4} /><span>Upload</span></div>
          <div className="wt-hero-tile t2"><Sparkles size={40} strokeWidth={1.4} /><span>Style</span></div>
          <div className="wt-hero-tile t3"><Globe size={40} strokeWidth={1.4} /><span>Share</span></div>
        </div>

        <div className="wt-copy">
          <p>👋 Hey {firstName?.trim() || 'there'},</p>
          <p>We're glad you're here! Thanks for joining us.</p>
          <p>
            Super Major turns your 3D files into product views people can explore. Add materials,
            lighting, environments, variants and hotspots, then share a link, embed it or open it in AR.
            Here are a few short tutorials to get you started.
          </p>
          <p className="wt-sign">
            Have fun!
            <br />
            — Super Major team <span aria-hidden="true">🧡</span>
          </p>
        </div>

        <div className="wt-welcome-foot">
          <button type="button" className="wt-start" onClick={onStart} autoFocus>
            Let's start!
          </button>
        </div>
      </div>
    </div>
  );
};

/* ── Tutorials ────────────────────────────────────────────────── */
export const TutorialsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = TUTORIALS.find((t) => t.id === openId) || null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (openId) setOpenId(null);
      else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openId, onClose]);

  return (
    <div className="wt-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wt-tuts" role="dialog" aria-modal="true" aria-labelledby="wt-tuts-title">
        <div className="wt-tuts-head">
          {open ? (
            <button type="button" className="wt-back" onClick={() => setOpenId(null)}>
              <ArrowLeft size={14} /> All tutorials
            </button>
          ) : (
            <div>
              <h2 id="wt-tuts-title">Tutorials</h2>
              <p>Let's begin with some basics</p>
            </div>
          )}
          <button type="button" className="wt-x static" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {open ? (
          <div className="wt-detail">
            <div className="wt-detail-mock">{open.mock}</div>
            <div className="wt-detail-body">
              <div className="wt-meta">Tutorial · {open.steps.length} steps</div>
              <h3>{open.title}</h3>
              <ol>
                {open.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <button type="button" className="wt-start small" onClick={onClose}>
                Got it
              </button>
            </div>
          </div>
        ) : (
          <div className="wt-grid">
            {TUTORIALS.map((t) => (
              <button key={t.id} type="button" className="wt-card" onClick={() => setOpenId(t.id)}>
                <div className="wt-card-mock">{t.mock}</div>
                <div className="wt-meta">Tutorial · {t.steps.length} steps</div>
                <div className="wt-card-title">
                  {t.icon}
                  <span>{t.title}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
