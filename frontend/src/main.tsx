import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { StoreProvider } from './state/store';
import { AuthProvider } from './context/AuthContext';
import './styles/global.css';
import { reloadForNewVersion } from './utils/chunkReload';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <StoreProvider>
          <App />
        </StoreProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);

// The 3D viewer element (<model-viewer>) is loaded from Google's CDN. Sign-in
// pages show no 3D, so there it is fetched only once the page has loaded and the
// browser is idle (ready in the cache by the time the user is in the studio);
// every other page gets it straight away.
const MODEL_VIEWER_CDN = 'https://ajax.googleapis.com/ajax/libs/model-viewer/4.0.0/model-viewer.min.js';
const NO_3D_ROUTES = /^\/(login|signup|create-account|forgot-password|reset-password|verify-email|mfa-verify|onboarding)(\/|$)/;
const cdnScript = document.createElement('script');
cdnScript.type = 'module';
cdnScript.src = MODEL_VIEWER_CDN;
// Set further down: starts the fallback timer once the script is on the page.
let onCdnScriptAdded: (() => void) | null = null;
const addCdnScript = () => {
  if (cdnScript.isConnected) return;
  document.head.appendChild(cdnScript);
  onCdnScriptAdded?.();
};
if (NO_3D_ROUTES.test(window.location.pathname)) {
  const whenIdle = () =>
    'requestIdleCallback' in window
      ? (window as any).requestIdleCallback(addCdnScript, { timeout: 2000 })
      : globalThis.setTimeout(addCdnScript, 1);
  if (document.readyState === 'complete') whenIdle();
  else window.addEventListener('load', whenIdle, { once: true });
} else {
  addCdnScript();
}

// If that request fails (offline, blocked network or country, ad blocker), every
// 3D and AR screen would stay empty. Fall back to the copy bundled with the app,
// which is only downloaded in that case.
//
// Two copies must never both register the element (the second define() throws),
// so the fallback runs only when the CDN script reported an error, or when it has
// neither loaded nor failed after a long wait, and it re-checks right before importing.
let modelViewerFallbackStarted = false;
const loadBundledModelViewer = () => {
  if (modelViewerFallbackStarted || customElements.get('model-viewer')) return;
  modelViewerFallbackStarted = true;
  import('@google/model-viewer').catch((err) => {
    // Lost a race with the CDN copy finishing at the same moment: that copy is fine.
    if (!customElements.get('model-viewer')) console.warn('[model-viewer] fallback failed to load:', err);
  });
};
let cdnSettled = false;
cdnScript.addEventListener('load', () => {
  cdnSettled = true;
});
cdnScript.addEventListener('error', () => {
  cdnSettled = true;
  loadBundledModelViewer();
});
const startCdnFallbackTimer = () =>
  window.setTimeout(() => {
    if (!cdnSettled) loadBundledModelViewer();
  }, 20000);
if (cdnScript.isConnected) startCdnFallbackTimer();
else onCdnScriptAdded = startCdnFallbackTimer;

// model-viewer lowers its drawing resolution whenever the graphics card falls
// behind and raises it again when it catches up. With a heavy model the
// resolution keeps jumping between the two, which shows as the 3D view
// flashing/blinking (in the editor, the product page and AR). Keep it at full
// resolution: a steady picture matters more here than the last few frames per
// second. Applies to every viewer, whichever copy (CDN or bundled) registered it.
customElements
  .whenDefined('model-viewer')
  .then(() => {
    const ModelViewer = customElements.get('model-viewer') as any;
    if (ModelViewer && 'minimumRenderScale' in ModelViewer) ModelViewer.minimumRenderScale = 1;
  })
  .catch(() => {});

// model-viewer logs this once for any mesh that is instanced (the same mesh
// data reused by more than one node in the 3D file) — common and valid in glTF,
// e.g. repeated screws, studs or other duplicated parts. model-viewer's own
// per-primitive material API can't address that one duplicate (only the first
// use of the mesh), but the part itself renders completely normally; nothing
// in this app is affected. Logged from inside model-viewer's own library code,
// not something this app's code calls, so it can only be dealt with here.
const originalConsoleError = console.error;
console.error = (...args: any[]) => {
  if (args[0] === 'Mesh is missing primitive index association') return;
  originalConsoleError(...args);
};

// Vite reports a failed load of a page's code or styles here (e.g. an old build
// still open after a redeploy removed its files). Reload to the new version
// instead of leaving a broken screen.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewVersion()) event.preventDefault();
});

// The app-styled dropdown list (global.css) passes its key presses on to the
// page, which a browser's own list never did: Esc would also close the menu or
// dialog behind it, and letters would run editor shortcuts.
if (CSS.supports('selector(select:open)')) {
  window.addEventListener(
    'keydown',
    (event) => {
      if ((event.target as Element | null)?.closest?.('select')?.matches(':open')) event.stopPropagation();
    },
    true
  );
}
