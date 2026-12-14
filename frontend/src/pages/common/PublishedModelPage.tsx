import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { useStore, ENVS, getDefaultSceneConfig, RECOMMENDED_SCENE_LOOK } from '../../state/store';
import { isOldDefaultLook, STUDIO_BACKDROP, DEFAULT_EXPOSURE } from '../../utils/sceneDefaults';
import {
  fetchRemotePublishedProject, fetchRemotePublishedProjectDetailed, getOfflinePublishedProject,
  resolveLocalOrSeedPublishedProject, PublishedProject, PublishedModel, getPublishedModelSlugs,
} from '../../services/publishService';
import { ModelItem, ProjectItem, SceneConfig, ReviewComment, } from '../../types';
import {
  BoxIcon, CloseIcon,CopyIcon,
  MessageSquareIcon, ChevronLeftIcon, LockIcon,
} from '../../components/icons';
import { applyModelExplode } from '../../utils/explodeModel';
import { getScopedHotspots, getHotspotRenderPosition, parseCoordString } from '../../utils/hotspotScope';
import { hotspotLabel } from '../../utils/hotspotLabel';
import { getPublicProjectUrl, getPublicPath } from '../../utils/slugify';
import { useAuth } from '../../context/AuthContext';
import { publishedUrlVisitsApi } from '../../services/api/publishedUrlVisitsApi';
import { applyPbrMaterialsToViewer, applyVariantColor, normalizeModelMaterials, resetModelMaterialsToInitial, initialMaterialKey } from '../../utils/materialApply';
import { ensureVariantSettings, getEffectiveVariantSettings } from '../../utils/variantIsolation';
import { applyPartVisibility, applyShadowColor, partsNotShown } from '../../utils/sceneDisplay';
import { applyCustomLightsToScene } from '../../utils/customLights';
import { resolveAnimTargetObject } from '../../utils/animationEngine';
import { SHARED_ORBIT_CONFIG, applySharedOrbitControls, beginSmoothGlide, shortestOrbit } from '../../constants/orbitConfig';
import { ModelViewerLoader, ModelLoadingStage } from '../../components/common/ModelViewerLoader';
import { FloatingVariantBar } from '../../components/common/FloatingVariantBar';
import { getARCapability, getARCapabilitySync } from '../../services/ar/arCapability';
import { getArBrowserHelp, getOpenInChromeUrl } from '../../services/ar/browserSupport';
import { getArLiteUrl, openSceneViewer } from '../../services/ar/sceneViewer';
import { getDomainAuthorizationStatus, normalizeDomain } from '../../utils/domainSecurity';
import { copyToClipboard } from '../../utils/clipboard';
import { ArrowLeft, Box, X } from 'lucide-react';
import { formatDimensions, metresToDimensions } from '../../services/ar/dimensions';
import '../../styles/published-product.css';


/** Virtual Try On UI is switched off while it is being built. */
const SHOW_VIRTUAL_TRY_ON = false;

/** The model a /{username}/{projectSlug}/{modelSlug} link names, if it is in this project. */
const findModelBySlug = (data: PublishedProject | null, slug?: string): PublishedModel | null => {
  if (!data || !slug) return null;
  const slugs = getPublishedModelSlugs(data.models || []);
  return (data.models || []).find((m) => slugs[m.id] === slug) || null;
};

/** The selector entry that shows a model: its active variant when it has several, else the model. */
const entryForModel = (m: PublishedModel): string => {
  const vs = m.cfg?.variants || [];
  return vs.length > 1 ? m.cfg?.activeVariant || vs[0]?.id || m.id : m.id;
};

export const PublishedModelPage: React.FC = () => {
  const { modelId, username, projectSlug, modelSlug } = useParams<{
    modelId?: string;
    username?: string;
    projectSlug?: string;
    modelSlug?: string;
  }>();
  // Read at call time by data refreshes, so switching models later isn't undone.
  const modelSlugRef = useRef(modelSlug);
  modelSlugRef.current = modelSlug;
  // route param — may be a composite `${username}/${projectSlug}`, a projectId, or a legacy modelId
  const pubId = (username && projectSlug) ? `${username}/${projectSlug}` : (modelId || '');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const routerLocation = useLocation();
  // Whether the visitor arrived requesting AR directly (e.g. scanned mobile QR code ?mode=ar)
  // Old QR codes carry mode=ar; it is ignored so the visitor lands on the 3D viewer, with no popup.
  const isArRequestedInitially = false;
  const isEmbedMode = searchParams.get('embed') === 'true';
  const isHideAr = searchParams.get('hideAr') === 'true' || searchParams.get('hidear') === 'true';
  const isHorizontalOnly = searchParams.get('horizontal') === 'true' || isHideAr || searchParams.get('mode') === '360';
  const [arAutoLaunchPending, setArAutoLaunchPending] = useState<boolean>(isArRequestedInitially);
  const arHistoryPrimedRef = useRef<boolean>(false);
  const [isArViewMode, setIsArViewMode] = useState<boolean>(isArRequestedInitially);

  // AR platform/capability — starts with a synchronous best-guess, refined once
  // the async WebXR probe resolves. Drives the fallback strategy and the toggle.
  const [arCap, setArCap] = useState(() => getARCapabilitySync());
  // Which browser this is and whether it can ever start AR (iPhone Chrome / in-app browsers can't).
  const browserHelp = useMemo(() => getArBrowserHelp(), []);
  useEffect(() => {
    let cancelled = false;
    getARCapability().then((c) => {
      if (!cancelled) setArCap(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Prime browser history stack when arriving via ?mode=ar:
  // 1. Replace the current history entry with the clean 3D Viewer URL (Entry 0).
  // 2. Push an AR mode entry (Entry 1).
  // When the user presses the phone's back button or uses edge swipe, the browser
  // pops back to Entry 0 (3D Viewer) instead of closing the tab or exiting the site.
  useEffect(() => {
    if (isArRequestedInitially && !arHistoryPrimedRef.current) {
      arHistoryPrimedRef.current = true;
      try {
        const baseParams = new URLSearchParams(window.location.search);
        baseParams.delete('mode');
        const baseQuery = baseParams.toString() ? `?${baseParams.toString()}` : '';
        const basePath = window.location.pathname + baseQuery;

        // Entry 0: 3D Viewer base
        window.history.replaceState({ isBase3DViewer: true }, '', basePath);

        // Entry 1: AR View guard
        const arParams = new URLSearchParams(window.location.search);
        arParams.set('mode', 'ar');
        const arPath = window.location.pathname + `?${arParams.toString()}`;
        const key = Date.now();
        arGuardKeyRef.current = key;
        arGuardActiveRef.current = true;
        window.history.pushState({ isArGuard: true, arGuardKey: key }, '', arPath);
      } catch (err) {
        console.warn('[PublishedModelPage] Failed to prime AR history:', err);
      }
    }
  }, [isArRequestedInitially]);

  const { showToast, projects: storeProjects } = useStore();
  const { currentUser } = useAuth();
  // Guards against duplicate visit records from React StrictMode's double
  // effect invoke, polling re-renders, and re-renders in general — only reset
  // when the visitor actually navigates to a different published project.
  const trackedVisitPubIdRef = useRef<string | null>(null);

  // Set by EditorHeader when it opens this tab immediately on Publish/Update,
  // before the upload has actually finished — signals "keep polling S3 instead
  // of showing a hard 404" and (via expectVersion) "don't settle for a stale
  // already-published version while a newer one is still on its way."
  const isPublishingHandoff = searchParams.get('publishing') === '1';
  const expectVersion = searchParams.get('expectVersion');
  const publishPollStartRef = useRef<number | null>(null);
  const hasRedirectedToCanonicalRef = useRef(false);
  const POLL_INTERVAL_MS = 2500;
  const POLL_TIMEOUT_MS = 90_000;

  // Helper to load cached project from storage (guarantees instant display on refresh with zero errors)
  const getCachedProject = (id: string): PublishedProject | null => {
    if (!id || typeof window === 'undefined') return null;
    try {
      const stored = sessionStorage.getItem(`sm_published_cache_${id}`) ||
                     localStorage.getItem(`sm_published_cache_${id}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.models && parsed.models.length > 0) {
          return parsed;
        }
      }
    } catch {}
    return null;
  };

  const initialCached = getCachedProject(pubId);

  // S3 (via the publish backend) is the primary remote source of truth,
  // backed by resilient local storage cache to guarantee 100% reliability on reload.
  const [publishedProject, setPublishedProject] = useState<PublishedProject | null>(initialCached);
  const [resolveStatus, setResolveStatus] = useState<'loading' | 'ready' | 'error'>(initialCached ? 'ready' : 'loading');
  const [fetchErr, setFetchErr] = useState<{ code: string; message: string } | null>(null);
  // The project hasn't arrived yet because the connection is slow or dropped
  // (not because it doesn't exist): the loading screen says so and keeps waiting.
  const [slowNetwork, setSlowNetwork] = useState(false);
  const [offlineProject, setOfflineProject] = useState<PublishedProject | null>(null);
  const [resolveAttempt, setResolveAttempt] = useState(0);

  const saveToPublishedCache = (data: PublishedProject) => {
    if (!pubId || !data) return;
    try {
      sessionStorage.setItem(`sm_published_cache_${pubId}`, JSON.stringify(data));
      localStorage.setItem(`sm_published_cache_${pubId}`, JSON.stringify(data));
    } catch {}
  };

  const goBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/projects');
  };

  // Selected entry — a published model id, or a cfg-variant id inside a model.
  const [activeVariant, setActiveVariant] = useState<string>(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const urlVariant = urlParams.get('variant');
    if (urlVariant) return urlVariant;
    const linked = findModelBySlug(initialCached, modelSlug);
    if (linked) return entryForModel(linked);
    if (initialCached) {
      const def = initialCached.models?.find((m) => m.id === initialCached.defaultModelId) || initialCached.models?.[0];
      if (def) {
        const vs = def.cfg?.variants || [];
        return vs.length > 1 ? def.cfg?.activeVariant || vs[0]?.id || def.id : def.id;
      }
    }
    return '';
  });
  const [isArActive, setIsArActive] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [showArModal, setShowArModal] = useState<boolean>(false);
  const [copiedArLink, setCopiedArLink] = useState<boolean>(false);
  const [isReviewMode, setIsReviewMode] = useState<boolean>(false);
  const [isReviewDrawerOpen, setIsReviewDrawerOpen] = useState<boolean>(false);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [activeCommentModal, setActiveCommentModal] = useState<{
    isOpen: boolean;
    position: string;
    normal: string;
  }>({ isOpen: false, position: '', normal: '' });
  const [newCommentAuthor, setNewCommentAuthor] = useState('Client Reviewer');
  const [newCommentText, setNewCommentText] = useState('');
  const [newCommentStatus, setNewCommentStatus] = useState<'comment' | 'approved' | 'changes_requested'>('comment');
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(null);
  const [activeHotspotId, setActiveHotspotId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  const pmvRef = useRef<any>(null);
  // The ground oval under the model. It is drawn behind the 3D view and placed
  // at the model's real floor point (found through an invisible hotspot at the
  // bottom-centre of the model), so the model stands on it at every angle and
  // zoom instead of floating above a fixed shape.
  const groundRef = useRef<HTMLDivElement>(null);
  const groundAnchorRef = useRef<HTMLDivElement>(null);
  const groundFootprintRef = useRef<number>(0);
  const [groundAnchorPos, setGroundAnchorPos] = useState<string | null>(null);
  const initialMaterialsRef = useRef<Map<string, any>>(new Map());
  const hasInitializedCameraRef = useRef<boolean>(false);
  const arAutoScaleRef = useRef<string>('1 1 1');
  const [modelLoadingStage, setModelLoadingStage] = useState<ModelLoadingStage>('loading_model');
  const [downloadProgress, setDownloadProgress] = useState<number>(0);
  const [modelErrorMessage, setModelErrorMessage] = useState<string | null>(null);
  const [isVariantSwitching, setIsVariantSwitching] = useState<boolean>(false);
  const loadRequestIdRef = useRef<number>(0);
  const currentLoadedSrcRef = useRef<string>('');

  const isModelLoaded = modelLoadingStage === 'ready';
  const isVariantLoading = isVariantSwitching && modelLoadingStage !== 'ready';
  const modelLoadError = modelLoadingStage === 'error';

  // Keep the ground oval under the model's floor point: on load, on every
  // camera move (drag, zoom, auto-rotate) and on window resize. Its width
  // follows the model's footprint at the current zoom, and it flattens as the
  // camera looks more from the side, like a real circle on the floor would.
  useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv || !groundAnchorPos || !isModelLoaded) return;
    let raf = 0;
    // The marker is positioned by model-viewer a frame or more after it is
    // added; until then keep retrying (about 3 s), since a still camera sends
    // no further move events to try again on.
    let retriesLeft = 180;
    const retry = () => {
      if (retriesLeft-- > 0 && !raf) raf = requestAnimationFrame(place);
    };
    const place = () => {
      raf = 0;
      const ring = groundRef.current;
      const anchor = groundAnchorRef.current;
      const parent = ring?.offsetParent as HTMLElement | null;
      if (!ring || !anchor || !parent) return retry();
      const a = anchor.getBoundingClientRect();
      const p = parent.getBoundingClientRect();
      const orbit = pmv.getCameraOrbit?.();
      const fovDeg = pmv.getFieldOfView?.();
      const viewH = pmv.clientHeight;
      if (!orbit || !fovDeg || !viewH || !orbit.radius || (a.left === 0 && a.top === 0)) return retry();
      const pxPerMetre = viewH / (2 * orbit.radius * Math.tan(((fovDeg * Math.PI) / 180) / 2));
      const width = groundFootprintRef.current * 1.15 * pxPerMetre;
      if (!Number.isFinite(width) || width <= 0) return retry();
      const tilt = Math.max(Math.abs(Math.cos(orbit.phi)), 0.12);
      const s = ring.style;
      s.left = `${a.left + a.width / 2 - p.left}px`;
      s.top = `${a.top + a.height / 2 - p.top}px`;
      s.right = 'auto';
      s.bottom = 'auto';
      s.width = `${width}px`;
      s.height = `${width * tilt}px`;
      s.transform = 'translate(-50%, -50%)';
      s.visibility = 'visible';
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(place);
    };
    schedule();
    pmv.addEventListener('camera-change', schedule);
    window.addEventListener('resize', schedule);
    return () => {
      retriesLeft = 0;
      if (raf) cancelAnimationFrame(raf);
      pmv.removeEventListener('camera-change', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [groundAnchorPos, isModelLoaded]);

  // Load comments scoped per model & variant
  useEffect(() => {
    if (!modelId) return;
    try {
      const scopeKey = `published_reviews_${modelId}_${activeVariant || 'default'}`;
      const stored = localStorage.getItem(scopeKey);
      if (stored) {
        setComments(JSON.parse(stored));
      } else {
        setComments([]);
      }
    } catch {
      setComments([]);
    }
  }, [modelId, activeVariant]);

  // Persist comments scoped per model & variant
  const saveComments = (newComments: ReviewComment[]) => {
    setComments(newComments);
    if (modelId) {
      try {
        const scopeKey = `published_reviews_${modelId}_${activeVariant || 'default'}`;
        localStorage.setItem(scopeKey, JSON.stringify(newComments));
      } catch {}
    }
  };

  // ---- Resolve published project: Local IndexedDB first (instant), then background S3 check -----
  useEffect(() => {
    if (!pubId) return;
    let cancelled = false;

    const initVariantForData = (data: PublishedProject) => {
      saveToPublishedCache(data);
      const urlParams = new URLSearchParams(window.location.search);
      const urlVariant = urlParams.get('variant');
      const linked = findModelBySlug(data, modelSlugRef.current);
      setActiveVariant((prev) => {
        if (urlVariant) return urlVariant;
        if (linked) {
          const prevInLinked = prev === linked.id || (linked.cfg?.variants || []).some((v) => v.id === prev);
          return prevInLinked ? prev : entryForModel(linked);
        }
        if (prev) return prev;
        const def = data.models.find((m) => m.id === data.defaultModelId) || data.models[0];
        if (!def) return '';
        const vs = def.cfg?.variants || [];
        return vs.length > 1
          ? def.cfg.activeVariant || vs[0]?.id || def.id
          : def.id;
      });
    };

    (async () => {
      console.groupCollapsed(
        `%c[PublishedModelPage] 🔍 Resolving published project "${pubId}"…`,
        'color: #3b82f6; font-weight: bold;'
      );

      // Phase 1: Immediate local IndexedDB & local workspace / seed project lookup (instant)
      let local: PublishedProject | null = null;
      try {
        local = await getOfflinePublishedProject(pubId);
        if (!local) {
          local = await resolveLocalOrSeedPublishedProject(pubId);
        }
        if (local && !cancelled) {
          saveToPublishedCache(local);
          setPublishedProject(local);
          setResolveStatus('ready');
          setFetchErr(null);
          initVariantForData(local);
        }
      } catch (err) {
        console.warn('[PublishedModelPage] local lookup skipped:', err);
      }

      // If local was already resolved and displayed, we don't need to block or wait on network retries
      if (local) {
        // Run remote check non-blocking in background to update revisions if available
        fetchRemotePublishedProject(pubId).then((remote) => {
          if (remote && !cancelled) {
            const remoteRev = remote.revision ?? (parseInt(remote.version || '0', 10) || 0);
            const localRev = local ? (local.revision ?? (parseInt(local.version || '0', 10) || 0)) : -1;
            if (remoteRev > localRev) {
              saveToPublishedCache(remote);
              setPublishedProject(remote);
              initVariantForData(remote);
            }
          }
        }).catch(() => {});
        console.groupEnd();
        return;
      }

      // If no local publication was found and no cached project is ready, display loading state
      if (!local && !cancelled && !initialCached) {
        setResolveStatus('loading');
        setFetchErr(null);
      }

      // Phase 2: Remote S3 & Workspace Fallback with robust retry polling.
      // "Not published" is only shown once the server has clearly answered that
      // the project isn't there, several times over at least 20 s (a project
      // that was just published may take a moment to appear). While requests
      // fail because of the connection (slow mobile data, offline, dropped),
      // this keeps waiting and retrying for as long as it takes, and tries
      // again the moment the device is back online.
      const startTime = Date.now();
      const MIN_WAIT_BEFORE_NOT_FOUND = 20_000;
      const DEFINITE_MISSES_NEEDED = 3;
      let definiteMisses = 0;
      let gaveUpOnConnection = false;
      let pollInterval = 1500;
      let wakeUp: (() => void) | null = null;
      const onOnline = () => wakeUp?.();
      window.addEventListener('online', onOnline);
      const finish = () => {
        window.removeEventListener('online', onOnline);
        console.groupEnd();
      };

      while (!cancelled) {
        // 2a. Try Remote S3 fetch
        try {
          const { project: remote, networkTrouble } = await fetchRemotePublishedProjectDetailed(pubId);
          if (!remote) {
            if (networkTrouble) {
              definiteMisses = 0;
              if (!cancelled) setSlowNetwork(true);
            } else {
              definiteMisses += 1;
            }
          }
          if (remote && !cancelled) {
            setSlowNetwork(false);
            const remoteRev = remote.revision ?? (parseInt(remote.version || '0', 10) || 0);
            const localRev = local ? (local.revision ?? (parseInt(local.version || '0', 10) || 0)) : -1;

            if (!local || remoteRev >= localRev) {
              saveToPublishedCache(remote);
              setPublishedProject(remote);
              setResolveStatus('ready');
              setFetchErr(null);
              initVariantForData(remote);
            }
            finish();
            return;
          }
        } catch (err) {
          console.warn('[PublishedModelPage] remote check notice:', err);
        }

        // 2b. If local was already resolved and displayed, keep displaying local
        if (local) {
          finish();
          return;
        }

        // 2c. Fallback: Check local workspace / seed projects (for dev & newly published environments)
        try {
          const fallback = await resolveLocalOrSeedPublishedProject(pubId);
          if (fallback && !cancelled) {
            saveToPublishedCache(fallback);
            setPublishedProject(fallback);
            setResolveStatus('ready');
            setFetchErr(null);
            initVariantForData(fallback);
            setSlowNetwork(false);
            finish();
            return;
          }
        } catch {
          /* continue retry loop */
        }

        // The server has said "not there" enough times, for long enough: stop.
        if (definiteMisses >= DEFINITE_MISSES_NEEDED && Date.now() - startTime >= MIN_WAIT_BEFORE_NOT_FOUND) break;
        // The device says it is online but the server has been unreachable for
        // 2 minutes: show a connection problem (with Retry), never "not published".
        // While the device is offline it simply keeps waiting.
        const deviceOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
        if (definiteMisses === 0 && deviceOnline && Date.now() - startTime >= 120_000) {
          gaveUpOnConnection = true;
          break;
        }

        // Wait before the next try. On a bad connection the wait grows (up to
        // 6 s) so a weak signal isn't flooded with requests; coming back online
        // retries straight away.
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, pollInterval);
          wakeUp = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wakeUp = null;
        pollInterval = definiteMisses > 0 ? 1500 : Math.min(pollInterval * 1.5, 6000);
      }
      window.removeEventListener('online', onOnline);

      // Phase 3: the server clearly answered "not there" repeatedly, and no project is cached/displayed
      if (!cancelled) {
        setSlowNetwork(false);
        setPublishedProject((curr) => {
          if (curr) {
            setResolveStatus('ready');
            return curr;
          }
          const cached = getCachedProject(pubId);
          if (cached) {
            setResolveStatus('ready');
            return cached;
          }
          setFetchErr(
            gaveUpOnConnection
              ? {
                  code: 'NETWORK',
                  message: "We couldn't reach the server to load this 3D experience. Check your internet connection and tap Retry Loading.",
                }
              : {
                  code: 'NOT_FOUND',
                  message: `No published project found for "${pubId}". Please verify the link or check if publishing has finished.`,
                }
          );
          setResolveStatus('error');
          return null;
        });
      }
      console.groupEnd();
    })();

    const handleStorageSync = (e: StorageEvent) => {
      if (
        e.key &&
        (e.key === 'published_project_last_updated' ||
          e.key.includes(pubId) ||
          e.key.includes('published_project'))
      ) {
        getOfflinePublishedProject(pubId).then((updated) => {
          if (updated && !cancelled) {
            saveToPublishedCache(updated);
            setPublishedProject(updated);
            initVariantForData(updated);
          }
        });
      }
    };
    window.addEventListener('storage', handleStorageSync);

    return () => {
      cancelled = true;
      window.removeEventListener('storage', handleStorageSync);
    };
  }, [pubId, resolveAttempt]);

  // Once published project is ready, cleanly normalize URL bar if opened via legacy /e/ path
  useEffect(() => {
    if (resolveStatus !== 'ready' || !publishedProject) return;
    if (hasRedirectedToCanonicalRef.current) return;

    // /{username}/{projectSlug} and /{username}/{projectSlug}/{modelSlug} are both
    // canonical; legacy paths and unknown model names go to the project link.
    const linkedModelSlug = findModelBySlug(publishedProject, modelSlugRef.current) ? modelSlugRef.current : undefined;
    const canonicalPath = publishedProject.ownerUsername && publishedProject.projectSlug
      ? getPublicPath(publishedProject.ownerUsername, publishedProject.projectSlug, linkedModelSlug)
      : window.location.pathname;

    const currentParams = new URLSearchParams(window.location.search);
    currentParams.delete('publishing');
    currentParams.delete('expectVersion');
    const searchString = currentParams.toString() ? `?${currentParams.toString()}` : '';

    if (
      (window.location.pathname !== canonicalPath || window.location.search.includes('publishing')) &&
      publishedProject.ownerUsername &&
      publishedProject.projectSlug
    ) {
      hasRedirectedToCanonicalRef.current = true;
      navigate(`${canonicalPath}${searchString}`, { replace: true });
    }
  }, [resolveStatus, publishedProject, navigate]);

  // ---- Track this page-load as a Published URL visit (logged-in users only) ----
  // ---- Derive the active model / config / asset from the published data --
  const pubModels: PublishedModel[] = publishedProject?.models || [];

  const activePubModel: PublishedModel | null =
    pubModels.find((m) => m.id === activeVariant) ||
    pubModels.find((m) => (m.cfg.variants || []).some((v) => v.id === activeVariant)) ||
    pubModels.find((m) => m.id === publishedProject?.defaultModelId) ||
    pubModels[0] ||
    null;

  const rawActiveConfig: SceneConfig = activePubModel?.cfg || getDefaultSceneConfig();
  const activeConfig: SceneConfig = useMemo(() => ensureVariantSettings(rawActiveConfig), [rawActiveConfig]);

  // Derive allowed domains from active model cfg or any model in publishedProject
  const allowedDomains: string[] = useMemo(() => {
    let list: string[] = [];
    const fromModel = activePubModel?.cfg?.embed?.domains;
    if (Array.isArray(fromModel) && fromModel.length > 0) {
      list = fromModel;
    } else {
      const fromActive = activeConfig.embed?.domains;
      if (Array.isArray(fromActive) && fromActive.length > 0) {
        list = fromActive;
      } else if (publishedProject?.models) {
        for (const m of publishedProject.models) {
          const d = m.cfg?.embed?.domains;
          if (Array.isArray(d) && d.length > 0) {
            list = d;
            break;
          }
        }
      }
    }

    // Filter out already present mock domains
    const cleaned = list.filter((d) => d !== 'aerobar.com' && d !== 'shop.aerobar.com');

    // Environment detection
    const currentHost = typeof window !== 'undefined' ? (window.location.hostname || 'localhost') : 'localhost';
    const isLocal = currentHost === 'localhost' || currentHost === '127.0.0.1' || currentHost.startsWith('192.168.') || currentHost.endsWith('.local');

    // If in local, automatically include the local domain of this project
    if (isLocal) {
      const normLocal = normalizeDomain(currentHost);
      if (!cleaned.some((d) => normalizeDomain(d) === normLocal)) {
        return [normLocal, ...cleaned];
      }
    }

    // If in live, return the added domain(s)
    return cleaned;
  }, [activePubModel, activeConfig, publishedProject]);

  const authStatus = useMemo(
    () => getDomainAuthorizationStatus(allowedDomains),
    [allowedDomains]
  );

  // Check if project has private link restriction enabled (Workspace members only)
  const isPrivateRestricted = useMemo(() => {
    if (publishedProject?.isPrivateRestrictOn) return true;
    // Cross-check local storage for instant sync across tabs or local workspace projects
    if (typeof window !== 'undefined' && window.localStorage && publishedProject?.projectId) {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('supermajor_') && k.endsWith('_projects')) {
            const list = JSON.parse(localStorage.getItem(k) || '[]');
            if (Array.isArray(list)) {
              const m = list.find((p: any) => p.id === publishedProject.projectId || p.id === pubId);
              if (m && m.isPrivateRestrictOn !== undefined) {
                return Boolean(m.isPrivateRestrictOn);
              }
            }
          }
        }
      } catch {}
    }
    return Boolean(publishedProject?.isPrivateRestrictOn);
  }, [publishedProject, pubId]);

  // Whether the signed-in visitor can edit this project (it's theirs, or it's in
  // their project list): only they get the "back to editor" arrow.
  const canEditProject = useMemo(() => {
    if (!currentUser || !publishedProject) return false;
    const userEmail = (currentUser.email || '').toLowerCase().trim();
    const userUsername = (currentUser.username || '').toLowerCase().trim();
    const ownerEmail = (publishedProject.publishedBy?.email || '').toLowerCase().trim();
    const ownerUsername = (publishedProject.ownerUsername || '').toLowerCase().trim();
    const ownerId = publishedProject.publishedBy?.id;
    if (
      (ownerEmail && ownerEmail === userEmail) ||
      (ownerUsername && ownerUsername === userUsername) ||
      (ownerId && ownerId === currentUser.id)
    ) {
      return true;
    }
    return storeProjects.some((p) => p.id === publishedProject.projectId);
  }, [currentUser, publishedProject, storeProjects]);

  // Check if current user is an authorized workspace member
  const isWorkspaceMember = useMemo(() => {
    if (!isPrivateRestricted) return true;
    if (!currentUser) return false;
    if (currentUser.roleType === 'SUPER_ADMIN') return true;

    const userEmail = (currentUser.email || '').toLowerCase().trim();
    const userUsername = (currentUser.username || '').toLowerCase().trim();
    const userId = currentUser.id;

    // 1. Is currentUser the owner/creator of this project/workspace?
    const ownerEmail = (publishedProject?.publishedBy?.email || '').toLowerCase().trim();
    const ownerUsername = (publishedProject?.ownerUsername || '').toLowerCase().trim();
    const ownerId = publishedProject?.publishedBy?.id;
    const workspaceOwnerKey = publishedProject?.workspaceOwnerKey || '';

    if (
      (ownerEmail && ownerEmail === userEmail) ||
      (ownerUsername && ownerUsername === userUsername) ||
      (ownerId && ownerId === userId) ||
      (workspaceOwnerKey && (workspaceOwnerKey === userId || workspaceOwnerKey.toLowerCase() === userEmail))
    ) {
      return true;
    }

    // 2. Check if current user has this project in their own workspace projects list
    try {
      const userKey = currentUser.id || currentUser.email || 'guest_user';
      const myProjectsRaw = localStorage.getItem(`supermajor_${userKey}_projects`);
      if (myProjectsRaw) {
        const myProjects = JSON.parse(myProjectsRaw);
        if (
          Array.isArray(myProjects) &&
          myProjects.some((p: any) => p.id === publishedProject?.projectId || p.id === pubId)
        ) {
          return true;
        }
      }
    } catch {}

    // 3. Check workspace team members across candidate owner keys
    const candidateOwnerKeys = [
      workspaceOwnerKey,
      ownerUsername,
      ownerId,
      ownerEmail ? ownerEmail.split('@')[0] : '',
      ownerEmail,
    ].filter(Boolean) as string[];

    for (const ok of candidateOwnerKeys) {
      try {
        const raw = localStorage.getItem(`supermajor_${ok}_team_members`);
        if (raw) {
          const members = JSON.parse(raw);
          if (Array.isArray(members)) {
            const found = members.some(
              (m: any) =>
                (m.email && m.email.toLowerCase().trim() === userEmail) ||
                (m.id && m.id === userId)
            );
            if (found) return true;
          }
        }
      } catch {}
    }

    // 4. Check active accepted workspace invitations
    try {
      const rawInvs = localStorage.getItem('sm_db_workspace_invitations');
      if (rawInvs) {
        const invs = JSON.parse(rawInvs);
        if (Array.isArray(invs)) {
          const found = invs.some((inv: any) => {
            if (inv.status !== 'ACCEPTED') return false;
            const invitee = (inv.inviteeEmail || '').toLowerCase().trim();
            if (invitee !== userEmail) return false;
            const invOwner = inv.workspaceOwnerKey;
            const inviterEmail = (inv.inviterEmail || '').toLowerCase().trim();
            return (
              candidateOwnerKeys.includes(invOwner) ||
              (inviterEmail && inviterEmail === ownerEmail)
            );
          });
          if (found) return true;
        }
      }
    } catch {}

    // 5. Check organization matching
    if (currentUser.organizationId) {
      try {
        const rawUsers = localStorage.getItem('sm_db_users');
        if (rawUsers) {
          const users = JSON.parse(rawUsers);
          if (Array.isArray(users)) {
            const ownerUser = users.find(
              (u: any) =>
                (ownerId && u.id === ownerId) ||
                (ownerEmail && u.email?.toLowerCase().trim() === ownerEmail) ||
                (ownerUsername && u.username?.toLowerCase().trim() === ownerUsername)
            );
            if (ownerUser?.organizationId && ownerUser.organizationId === currentUser.organizationId) {
              return true;
            }
          }
        }
      } catch {}
    }

    return false;
  }, [isPrivateRestricted, currentUser, publishedProject, pubId]);

  // ---- Track this page-load as a Published URL visit (logged-in users only) ----
  // Fires once per genuine page load of a given project: guarded by a ref so
  // StrictMode's double-invoke and any later re-render/poll never create a
  // second record, but a real refresh (fresh mount, fresh ref) or navigating
  // to a different project (pubId changes) each create their own new record.
  // Publishing a project does NOT create a visit — only actually opening this
  // page, once real published content has loaded, does.
  useEffect(() => {
    if (resolveStatus !== 'ready' || !publishedProject || !currentUser) return;
    if (authStatus.isRestricted && !authStatus.isAuthorized) return;
    if (isPrivateRestricted && !isWorkspaceMember) return;
    if (trackedVisitPubIdRef.current === pubId) return;
    trackedVisitPubIdRef.current = pubId;

    const publishedUrl = publishedProject.ownerUsername && publishedProject.projectSlug
      ? getPublicProjectUrl(publishedProject.ownerUsername, publishedProject.projectSlug)
      : `${window.location.origin}${window.location.pathname}`;

    try {
      publishedUrlVisitsApi.recordVisit(currentUser, {
        projectId: publishedProject.projectId,
        projectName: publishedProject.name,
        publishedUrl,
      });
    } catch (err) {
      console.warn('[PublishedModelPage] visit tracking failed:', err);
    }
  }, [resolveStatus, publishedProject, currentUser, pubId, authStatus]);

  // Re-fetch latest published S3 data when returning to this tab, BUT only
  // when we are actively waiting for a publish handoff to complete OR when the
  // data has never successfully loaded yet.  Once the model is displayed
  // (resolveStatus === 'ready') switching tabs and coming back must NOT
  // trigger another fetch / loading-spinner cycle.
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      // Already loaded and not in a publishing-handoff — do nothing.
      if (resolveStatus === 'ready' && !isPublishingHandoff) return;
      setResolveAttempt((n) => n + 1);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleVisibilityChange);
    };
  }, [resolveStatus, isPublishingHandoff]);

  // The cfg-variant selected inside the active model (falls back to that model's
  // own default). Drives which hotspots show + which variant asset loads.
  const activeVariantId: string =
    activePubModel && (activePubModel.cfg.variants || []).some((v) => v.id === activeVariant)
      ? activeVariant
      : activeConfig.activeVariant || activeConfig.variants?.[0]?.id || '';

  // A scene still on the previous untouched default shows the current default
  // look, as in the editor; anything the user chose is shown as chosen.
  const effectiveSettings = useMemo(() => {
    const e = getEffectiveVariantSettings(activeConfig, activeVariantId);
    return isOldDefaultLook(e.scene) ? { ...e, scene: { ...e.scene, ...RECOMMENDED_SCENE_LOOK } } : e;
  }, [activeConfig, activeVariantId]);

  const hasLoadedPivotRef = useRef<boolean>(false);
  // Fixed pivot point (bounding box center) of the currently loaded 3D model
  const modelPivotRef = useRef<{ x: number; y: number; z: number }>({
    x: activeConfig.ar?.dims?.centerX ?? 0,
    y: activeConfig.ar?.dims?.centerY ?? 0,
    z: activeConfig.ar?.dims?.centerZ ?? 0,
  });

  if (activeConfig.ar?.dims?.centerX !== undefined) {
    modelPivotRef.current = {
      x: activeConfig.ar.dims.centerX,
      y: activeConfig.ar.dims.centerY ?? modelPivotRef.current.y,
      z: activeConfig.ar.dims.centerZ ?? modelPivotRef.current.z,
    };
  }

  // The model always turns around its own centre (the middle of its bounding
  // box), on desktop and phones alike. An orbit target saved by the editor is
  // not used: it moves whenever the model is panned there.
  const getPivotTargetStr = useCallback((): string => {
    const p = modelPivotRef.current;
    if (hasLoadedPivotRef.current || activeConfig.ar?.dims?.centerX !== undefined) {
      return `${p.x}m ${p.y}m ${p.z}m`;
    }
    if (p && (p.x !== 0 || p.y !== 0 || p.z !== 0)) {
      return `${p.x}m ${p.y}m ${p.z}m`;
    }
    return 'auto auto auto';
  }, [activeConfig.ar?.dims]);

  const resolvedSrc: string = activePubModel
    ? activePubModel.assets.variants?.[activeVariantId]?.url || activePubModel.assets.base.url
    : '';

  // Shims so the downstream settings effects / JSX keep working unchanged.
  const activeModel: ModelItem = activePubModel
    ? {
        id: activePubModel.id,
        name: activePubModel.name,
        src: resolvedSrc,
        status: 'published',
        mb: activePubModel.mb || 2.7,
        updated: '',
        cfg: activeConfig,
        thumbnail: activePubModel.thumbnail,
        customImage: activePubModel.customImage,
        pid: publishedProject?.projectId,
        pname: publishedProject?.name,
      }
    : { id: pubId || 'm1', name: 'Model', src: '', status: 'published', mb: 2.7, updated: '' };
  const model = activeModel;
  const visibleHotspots = useMemo(() => {
    return getScopedHotspots(activeConfig, activeModel.id, { includeHidden: false, activeVariantId });
  }, [activeConfig, activeModel.id, activeVariantId]);
  const project: ProjectItem | null = publishedProject
    ? {
        id: publishedProject.projectId,
        name: publishedProject.name,
        desc: publishedProject.desc || '',
        cat: publishedProject.cat || '',
        created: '',
        tint: 'blue',
        models: [],
      }
    : null;

  const envPreset = ENVS.find((e) => e.id === effectiveSettings.scene.envId) || ENVS[0];
  const ibl = effectiveSettings.lights.find((l) => l.type === 'ibl');
  const sh = effectiveSettings.lights.find((l) => l.type === 'shadow');

  const targetProjectId = publishedProject?.projectId || pubId || 'p1';
  const targetProjectName = publishedProject?.name || 'Project Experience';
  const publicUrl = publishedProject?.ownerUsername && publishedProject?.projectSlug
    ? `${window.location.origin}${getPublicPath(
        publishedProject.ownerUsername,
        publishedProject.projectSlug,
        activePubModel ? getPublishedModelSlugs(pubModels)[activePubModel.id] : undefined
      )}`
    : `${window.location.origin}/e/${targetProjectId}`;
  const embedCode = `<iframe src="${publicUrl}" width="100%" height="600" frameborder="0" allow="camera; gyroscope; accelerometer; xr-spatial-tracking; fullscreen" allowfullscreen style="border: none; border-radius: 8px;"></iframe>`;
  // The QR / share link includes mode=ar so mobile devices know to launch AR directly
  const arParam = activeVariant ? `?variant=${encodeURIComponent(activeVariant)}&mode=ar` : '?mode=ar';
  // The AR page (public/ar.html) shows the name, size and starting view as this page does.
  const arPageTitle = (publishedProject?.name || activePubModel?.name || '').slice(0, 40);
  const arPageSize = (() => {
    const d = activeConfig.ar?.dims;
    return d && d.x > 0 && d.y > 0 && d.z > 0 ? formatDimensions(metresToDimensions(d)) : '';
  })();
  const arPageOrbit = (effectiveSettings.camera?.orbit || '28deg 74deg auto').trim().slice(0, 40);
  // The QR opens only the product's 3D viewer; AR starts from "View in your room".
  const projectArUrl = activeVariant ? `${publicUrl}?variant=${encodeURIComponent(activeVariant)}` : publicUrl;

  const getMinOrbit = (limits?: string) => {
    if (isHorizontalOnly) {
      const raw = effectiveSettings.camera?.orbit || '28deg 74deg auto';
      const parts = raw.trim().split(/\s+/);
      const lockedPhi = parts[1] || '74deg';
      return `auto ${lockedPhi} auto`;
    }
    if (limits === 'front') return '-45deg 45deg 5%';
    return 'auto auto 5%';
  };

  const getMaxOrbit = (limits?: string) => {
    if (isHorizontalOnly) {
      const raw = effectiveSettings.camera?.orbit || '28deg 74deg auto';
      const parts = raw.trim().split(/\s+/);
      const lockedPhi = parts[1] || '74deg';
      return `auto ${lockedPhi} auto`;
    }
    if (limits === 'horizon') return 'auto 90deg Infinity';
    if (limits === 'front') return '45deg 135deg Infinity';
    return 'auto auto Infinity';
  };

  // Show the QR / desktop fallback and make sure we're not stuck in AR view.
  const showArFallback = () => {
    setIsArViewMode(false);
    setShowArModal(true);
    setCopiedArLink(false);
  };

  // Native AR apps (Scene Viewer, Quick Look) open over the browser, which hides
  // this page. If the app doesn't open within a generous wait (the Google app
  // can take a while to start), say so instead of leaving the visitor waiting.
  // Should the app open after all, the notice goes.
  const arLeftPageRef = useRef(false);
  const arLaunchTimerRef = useRef<number | null>(null);
  const [arLaunchFailed, setArLaunchFailed] = useState(false);
  const arFailShownRef = useRef(false);
  // Google's AR viewer can open and quit again at once (a problem in the Google
  // app or Google Play Services for AR on that phone). Coming back that quickly
  // offers the other route into AR instead of silently showing the page again.
  const [arQuickClosed, setArQuickClosed] = useState(false);
  const arWatchingRef = useRef(false);
  const arHiddenAtRef = useRef(0);
  const failNativeArLaunch = () => {
    if (arLaunchTimerRef.current) window.clearTimeout(arLaunchTimerRef.current);
    arLaunchTimerRef.current = null;
    arFailShownRef.current = true;
    setArLaunchFailed(true);
    showArFallback();
  };
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'visible') {
        if (arWatchingRef.current && arHiddenAtRef.current) {
          const away = Date.now() - arHiddenAtRef.current;
          arWatchingRef.current = false;
          arHiddenAtRef.current = 0;
          // After the page's own return-from-AR handling has run.
          if (away < 4000) window.setTimeout(() => {
            setArQuickClosed(true);
            showArFallback();
          }, 0);
        }
        return;
      }
      if (document.visibilityState !== 'hidden') return;
      if (arWatchingRef.current && !arHiddenAtRef.current) arHiddenAtRef.current = Date.now();
      arLeftPageRef.current = true;
      if (arLaunchTimerRef.current) window.clearTimeout(arLaunchTimerRef.current);
      arLaunchTimerRef.current = null;
      if (arFailShownRef.current) {
        arFailShownRef.current = false;
        setArLaunchFailed(false);
        setShowArModal(false);
      }
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
      if (arLaunchTimerRef.current) window.clearTimeout(arLaunchTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const watchNativeArLaunch = () => {
    arLeftPageRef.current = false;
    arWatchingRef.current = true;
    arHiddenAtRef.current = 0;
    if (arLaunchTimerRef.current) window.clearTimeout(arLaunchTimerRef.current);
    arLaunchTimerRef.current = window.setTimeout(() => {
      arLaunchTimerRef.current = null;
      if (!arLeftPageRef.current && document.visibilityState === 'visible') failNativeArLaunch();
    }, 9000);
  };

  // The file Google Scene Viewer should open, when this is an Android phone
  // without in-page AR (always the case on an http:// address); otherwise null.
  const getSceneViewerFile = (): string | null => {
    if (arCap.platform !== 'android' || arCap.webxrArSupported === true || browserHelp.needsDifferentBrowser) return null;
    const fileUrl = getArLiteUrl(activePubModel, activeVariantId) || resolvedSrc;
    return /^https:\/\//i.test(fileUrl) ? fileUrl : null;
  };
  const sceneViewerFile = getSceneViewerFile();
  const handleLaunchAR = () => {
    const pmv = pmvRef.current;
    setArLaunchFailed(false);
    setArQuickClosed(false);
    // model-viewer resolves `canActivateAR` from the ar-modes cascade
    // (webxr → scene-viewer → quick-look). `arCap.canUseNativeAR` is our own
    // platform/capability read. Try native AR if EITHER says it's possible —
    // only go straight to the QR modal when neither does.
    const nativePossible = Boolean(pmv?.canActivateAR) || (arCap.canUseNativeAR && !browserHelp.needsDifferentBrowser);
    if (!nativePossible) {
      showArFallback();
      return;
    }
    if (!pmv) {
      showArFallback();
      return;
    }

    // Android without in-page AR (always the case on an http:// address) hands
    // off to Google Scene Viewer. It is opened here, inside the tap, rather than
    // through model-viewer, so it gets the lighter AR copy when there is one (the
    // full file can crash the Google app: "Google keeps stopping") and the page
    // stays as it is underneath.
    const usesInPageAr = arCap.webxrArSupported === true;
    if (sceneViewerFile) {
      // Straight into AR from this tap; Back from AR returns to this 3D viewer.
      setArAutoLaunchPending(false);
      setShowArModal(false);
      watchNativeArLaunch();
      openSceneViewer(sceneViewerFile);
      return;
    }

    if (resolvedSrc && pmv.src !== resolvedSrc) {
      pmv.src = resolvedSrc;
    }
    applyPbrMaterialsToViewer(pmv, effectiveSettings.materials);
    if (activeVariantObj?.isColorSwatch && activeVariantObj?.hex) {
      applyVariantColor(pmv, activeVariantObj.hex);
    }
    normalizeModelMaterials(pmv, { ...activeConfig, scene: effectiveSettings.scene, materials: effectiveSettings.materials });
    // Only in-page AR (WebXR) draws inside this page. Quick Look / Scene Viewer
    // open their own screen, so the product page stays as it is behind them.
    // (Quick Look opens over Safari without hiding the page, so it can't be watched.)
    arLeftPageRef.current = false;
    if (usesInPageAr) setIsArViewMode(true);
    else if (arCap.platform === 'android') watchNativeArLaunch();

    // activateAR() rejects if the session can't start (permission denied,
    // WebXR/Scene Viewer/Quick Look all unavailable, user cancels the prompt).
    // model-viewer also emits ar-status "failed" for the same cases — both are
    // handled so the user never sits on an endless loader.
    try {
      const p: unknown = pmv.activateAR();
      if (p && typeof (p as Promise<void>).catch === 'function') {
        (p as Promise<void>).catch((err: any) => {
          if (
            err?.name === 'NotAllowedError' ||
            err?.message?.includes('activation') ||
            err?.message?.includes('gesture')
          ) {
            setArAutoLaunchPending(true);
            return;
          }
          if (!pmv.canActivateAR) showArFallback();
        });
      }
    } catch (err: any) {
      if (
        err?.name === 'NotAllowedError' ||
        err?.message?.includes('activation') ||
        err?.message?.includes('gesture')
      ) {
        setArAutoLaunchPending(true);
        return;
      }
      showArFallback();
    }
  };

  // Stop any active WebXR / native AR session. Safe to call when nothing is presenting.
  const stopArSession = useCallback(async () => {
    try {
      const pmv = pmvRef.current;
      if (pmv) {
        const syms = Object.getOwnPropertySymbols(pmv);
        for (const sym of syms) {
          const val = (pmv as any)[sym];
          if (val?.arRenderer?.stopPresenting) {
            await val.arRenderer.stopPresenting();
            break;
          }
        }
      }
      if ((navigator as any).xr?.activeSession) {
        await (navigator as any).xr.activeSession.end();
      }
    } catch (err) {
      console.warn('AR exit error:', err);
    }
  }, []);

  // Leave AR and show the ordinary 3D viewer, stripping ?mode=ar off the URL so
  // a refresh won't bounce straight back into AR.
  const exitArToViewer = useCallback(() => {
    void stopArSession();
    setIsArActive(false);
    setIsArViewMode(false);
    setArAutoLaunchPending(false);
    arGuardActiveRef.current = false;
    const p = new URLSearchParams(window.location.search);
    if (p.get('mode') === 'ar') {
      p.delete('mode');
      navigate(
        {
          pathname: window.location.pathname,
          search: p.toString() ? `?${p.toString()}` : '',
        },
        { replace: true }
      );
    }
  }, [navigate, stopArSession]);

  // --- Back-button / edge-swipe handling for AR ---
  // When AR view is active, pushing one guard entry allows Android back gesture
  // and browser back button to smoothly return to the 3D viewer.
  const arGuardActiveRef = useRef(false);
  const arGuardKeyRef = useRef(0);

  useEffect(() => {
    if (isArViewMode && !arGuardActiveRef.current) {
      const st: any = window.history.state;
      const existingKey = st?.usr?.arGuardKey ?? st?.arGuardKey;
      if (existingKey != null) {
        arGuardActiveRef.current = true;
        arGuardKeyRef.current = existingKey;
      } else {
        const key = Date.now();
        arGuardKeyRef.current = key;
        arGuardActiveRef.current = true;
        navigate(
          { pathname: window.location.pathname, search: window.location.search },
          { replace: false, state: { arGuardKey: key } }
        );
      }
    } else if (!isArViewMode) {
      arGuardActiveRef.current = false;
    }
  }, [isArViewMode, navigate]);

  useEffect(() => {
    const onPopState = () => {
      // Whenever popstate fires while in AR mode or waiting for AR, always return to the 3D viewer
      if (isArViewMode || isArActive || arGuardActiveRef.current || arAutoLaunchPending) {
        arGuardActiveRef.current = false;
        exitArToViewer();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isArViewMode, isArActive, arAutoLaunchPending, exitArToViewer]);

  // When returning to the browser window from an external native AR session (Scene Viewer / Quick Look):
  // Ensure the page restores the 3D viewer instead of sitting in an intermediate screen.
  useEffect(() => {
    const handleWindowReturn = () => {
      // Only after the page was really left: a window "focus" also fires when
      // Chrome's camera/AR permission prompt closes, before WebXR has started.
      if (document.visibilityState === 'visible' && arLeftPageRef.current && (isArViewMode || isArActive || arAutoLaunchPending)) {
        // If not actively presenting in a live in-browser WebXR session, native AR has finished
        if (!pmvRef.current || !isArActive) {
          exitArToViewer();
        }
      }
    };
    document.addEventListener('visibilitychange', handleWindowReturn);
    window.addEventListener('focus', handleWindowReturn);
    return () => {
      document.removeEventListener('visibilitychange', handleWindowReturn);
      window.removeEventListener('focus', handleWindowReturn);
    };
  }, [isArViewMode, isArActive, exitArToViewer]);

  // On-screen "Back to 3D" / "3D" buttons: directly and smoothly exits AR to the 3D viewer
  const handleBackTo3DViewer = useCallback(async () => {
    exitArToViewer();
  }, [exitArToViewer]);

  const handleDownloadQr = () => {
    const svg = document.getElementById('project-ar-qrcode') as unknown as SVGElement | null;
    if (!svg) return;
    try {
      const svgData = new XMLSerializer().serializeToString(svg);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const img = new Image();
      const scale = 3;
      canvas.width = 240 * scale;
      canvas.height = 240 * scale;
      img.onload = () => {
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const pngFile = canvas.toDataURL('image/png');
          const downloadLink = document.createElement('a');
          const safeName = (targetProjectName || 'project').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
          downloadLink.download = `${safeName}-ar-qr.png`;
          downloadLink.href = pngFile;
          downloadLink.click();
          showToast('Project AR QR code downloaded');
        }
      };
      img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
    } catch (err) {
      console.warn('QR download error:', err);
      showToast('Downloaded QR code');
    }
  };

  // Selectable entries for the swatch bar: every published model × its
  // cfg.variants, flattened. `id` is a model id (single-variant model) or a
  // cfg-variant id (multi-variant model).
  const availableOptions = React.useMemo(() => {
    const palette = ['#1c1b18', '#d2622f', '#3e8b45', '#c99a18', '#7a4dd6', '#2c55e8'];
    const opts: Array<{
      id: string;
      label: string;
      hex?: string;
      customImage?: string;
      thumbnail?: string;
      image?: string;
      src?: string;
      isColorSwatch?: boolean;
    }> = [];
    pubModels.forEach((m, mi) => {
      const vs = m.cfg.variants || [];
      if (vs.length <= 1) {
        opts.push({
          id: m.id,
          label: m.name,
          hex: vs[0]?.hex || palette[mi % palette.length],
          customImage: m.customImage || vs[0]?.customImage,
          thumbnail: m.thumbnail || vs[0]?.thumbnail,
          src: m.assets.base.url,
        });
      } else {
        vs.forEach((v) => {
          opts.push({
            id: v.id,
            label: pubModels.length > 1 ? `${m.name} · ${v.label}` : v.label,
            hex: v.hex,
            customImage: v.customImage,
            thumbnail: v.thumbnail,
            image: v.image,
            src: m.assets.variants?.[v.id]?.url || v.src || m.assets.base.url,
            // A hex-only swatch (no distinct 3D file) tints the current model if no baked GLB is ready
            isColorSwatch: !m.assets.variants?.[v.id]?.url && !v.src,
          });
        });
      }
    });
    return opts;
  }, [publishedProject]);

  const activeVariantObj = availableOptions.find((v) => v.id === activeVariant) || availableOptions[0];

  // Variant change handler that provides smooth transition without white flash or modal jumps
  const handleSelectVariant = (variantId: string) => {
    if (variantId === activeVariant) return;
    setActiveHotspotId(null);
    focusedHotspotIdRef.current = null;
    loadRequestIdRef.current += 1;
    setModelErrorMessage(null);

    // Check if target variant shares the exact same 3D asset file (e.g. swatch tint or internal GLTF variant)
    const targetOpt = availableOptions.find((v) => v.id === variantId);
    const targetSrc =
      targetOpt?.src ||
      (activePubModel ? activePubModel.assets.variants?.[variantId]?.url || activePubModel.assets.base.url : '');

    if (targetSrc && currentLoadedSrcRef.current === targetSrc && pmvRef.current?.model?.materials?.length > 0) {
      // Same underlying 3D file: instant, seamless update with zero flicker
      setIsVariantSwitching(false);
      setActiveVariant(variantId);
      const pmv = pmvRef.current;
      if (pmv) {
        if (targetOpt?.isColorSwatch && targetOpt?.hex) {
          applyVariantColor(pmv, targetOpt.hex);
        }
        applyPbrMaterialsToViewer(pmv, effectiveSettings.materials);
        normalizeModelMaterials(pmv, { ...activeConfig, scene: effectiveSettings.scene, materials: effectiveSettings.materials });
      }
    } else {
      // Distinct 3D asset: enter smooth crossfade transition without disrupting view with full-screen modal
      setIsVariantSwitching(true);
      setDownloadProgress(0);
      setActiveVariant(variantId);
    }

    // Update URL query param smoothly without full page reload. Moving to another
    // model also moves the link to /{username}/{projectSlug}/{modelSlug}.
    const newParams = new URLSearchParams(window.location.search);
    newParams.set('variant', variantId);
    const targetModel = pubModels.find(
      (m) => m.id === variantId || (m.cfg.variants || []).some((v) => v.id === variantId)
    );
    const projectBase =
      publishedProject?.ownerUsername && publishedProject?.projectSlug
        ? getPublicPath(publishedProject.ownerUsername, publishedProject.projectSlug)
        : null;
    if (targetModel && projectBase && activePubModel && targetModel.id !== activePubModel.id && window.location.pathname.startsWith(projectBase)) {
      const targetSlug = getPublishedModelSlugs(pubModels)[targetModel.id];
      navigate({ pathname: `${projectBase}/${targetSlug}`, search: `?${newParams.toString()}` }, { replace: true });
    } else {
      navigate({ search: `?${newParams.toString()}` }, { replace: true });
    }
  };

  // A model download that fails on a weak connection is retried by itself
  // (growing waits, and straight away when the device comes back online)
  // before any error is shown; the counter resets on a good load or a new file.
  const MODEL_AUTO_RETRIES = 6;
  const modelRetryCountRef = useRef(0);
  const modelRetryTimerRef = useRef<number | null>(null);
  const [modelRetryNote, setModelRetryNote] = useState<string | null>(null);
  useEffect(() => {
    modelRetryCountRef.current = 0;
    setModelRetryNote(null);
    return () => {
      if (modelRetryTimerRef.current) window.clearTimeout(modelRetryTimerRef.current);
      modelRetryTimerRef.current = null;
    };
  }, [resolvedSrc]);

  const handleRetryModelLoad = () => {
    if (modelRetryTimerRef.current) window.clearTimeout(modelRetryTimerRef.current);
    modelRetryTimerRef.current = null;
    setModelErrorMessage(null);
    setModelLoadingStage('loading_model');
    setDownloadProgress(0);
    loadRequestIdRef.current += 1;
    const pmv = pmvRef.current;
    if (pmv && resolvedSrc) {
      const src = resolvedSrc;
      pmv.src = '';
      requestAnimationFrame(() => {
        pmv.src = src;
      });
    }
  };

  // Sync variant changes (GLTF internal variant or color swatch tinting)
  useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;

    // 1. Try GLTF internal variant name if available in the 3D model
    if (activeVariantObj?.label && pmv.availableVariants && pmv.availableVariants.length > 0) {
      const match = pmv.availableVariants.find((av: string) =>
        av.toLowerCase() === activeVariantObj.label.toLowerCase() ||
        av.toLowerCase().includes(activeVariantObj.label.toLowerCase()) ||
        activeVariantObj.label.toLowerCase().includes(av.toLowerCase())
      );
      if (match) {
        try {
          pmv.variantName = match;
          // console.log(`%c[PublishedModelPage] 🎨 Applied GLTF internal variant '${match}'`, 'color: #3b82f6;');
          return;
        } catch {}
      }
    }

    // 2. Swatch tinting across model-viewer materials for color-only variants
    if (activeVariantObj?.isColorSwatch && activeVariantObj?.hex) {
      applyVariantColor(pmv, activeVariantObj.hex);
    }

    // 3. Ensure custom PBR materials are preserved across variant changes
    if (initialMaterialsRef.current.size === 0 && pmv.model?.materials) {
      pmv.model.materials.forEach((mat: any, idx: number) => {
        if (!mat || mat.isLoaded === false) return;
        try {
          // Keyed by position: several materials in one file can share a name.
          if (mat.pbrMetallicRoughness) {
            initialMaterialsRef.current.set(initialMaterialKey(idx), {
              baseColorFactor: mat.pbrMetallicRoughness.baseColorFactor ? [...mat.pbrMetallicRoughness.baseColorFactor] : null,
              metallicFactor: mat.pbrMetallicRoughness.metallicFactor ?? 0,
              roughnessFactor: mat.pbrMetallicRoughness.roughnessFactor ?? 0.5,
              alphaMode: mat.getAlphaMode?.() || mat.alphaMode || 'OPAQUE',
              texture: mat.pbrMetallicRoughness.baseColorTexture?.texture || null,
            });
          }
        } catch {}
      });
    }
    applySharedOrbitControls(pmv);
    applyPbrMaterialsToViewer(pmv, effectiveSettings.materials || [], initialMaterialsRef.current);
    normalizeModelMaterials(pmv, { ...activeConfig, scene: effectiveSettings.scene, materials: effectiveSettings.materials });

    // Restore variant-specific camera if defined
    if (effectiveSettings.camera) {
      if (effectiveSettings.camera.orbit) pmv.cameraOrbit = effectiveSettings.camera.orbit;
      if (hasLoadedPivotRef.current) pmv.cameraTarget = getPivotTargetStr();
      if (effectiveSettings.camera.fov) pmv.fieldOfView = `${effectiveSettings.camera.fov}deg`;
    } else {
      const targetStr = getPivotTargetStr();
      if (targetStr && targetStr !== 'auto auto auto') {
        pmv.cameraTarget = targetStr;
      }
    }

    // 4. If this variant shares the already-loaded GLB asset, complete transition once rendered
    if (isVariantSwitching && currentLoadedSrcRef.current === resolvedSrc && pmv.model?.materials?.length > 0) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setModelLoadingStage('ready');
          setIsVariantSwitching(false);
        });
      });
    }
  }, [activeVariant, activeVariantObj, resolvedSrc, effectiveSettings.materials, effectiveSettings.scene, effectiveSettings.camera, isVariantSwitching]);

  // Apply explode parts displacement & center pivot
  useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;

    const handleLoad = () => {
      const thisReqId = loadRequestIdRef.current;
      currentLoadedSrcRef.current = resolvedSrc;
      if (!isVariantSwitching) {
        setModelLoadingStage('preparing_scene');
      }
      setDownloadProgress(100);

      console.group(
        `%c[PublishedModelPage] 🎯 3D Model Successfully LOADED & DISPLAYING in viewer!`,
        'color: #10b981; font-weight: bold; font-size: 12px;'
      );
      // console.log('%c[PublishedModelPage] Model Name:', 'color: #3b82f6; font-weight: bold;', activeVariantObj?.label || activeModel.name);
      // console.log('%c[PublishedModelPage] Active Source URL:', 'color: #10b981;', resolvedSrc);
      // console.log(
      //   '%c[PublishedModelPage] Storage Source:',
      //   'color: #8b5cf6; font-weight: bold;',
      //   resolvedSrc.includes('.amazonaws.com')
      //     ? 'AWS S3 Bucket (Direct)'
      //     : resolvedSrc.includes('cloudfront.net')
      //     ? 'AWS CloudFront CDN'
      //     : resolvedSrc.startsWith('blob:')
      //     ? 'IndexedDB Live Blob Cache'
      //     : 'Local / CDN Asset'
      // );
      // console.log('%c[PublishedModelPage] Materials Count:', pmv.model?.materials?.length || 0);
      // console.log('%c[PublishedModelPage] Available Variants:', pmv.availableVariants || []);
      console.groupEnd();

      applyModelExplode(pmv, effectiveSettings.scene.explode ?? 0);
      applySharedOrbitControls(pmv);
      applyPbrMaterialsToViewer(pmv, effectiveSettings.materials || [], initialMaterialsRef.current);
      if (activeVariantObj?.isColorSwatch && activeVariantObj?.hex) {
        applyVariantColor(pmv, activeVariantObj.hex);
      }
      normalizeModelMaterials(pmv, { ...activeConfig, scene: effectiveSettings.scene, materials: effectiveSettings.materials });

      // Compute (but do NOT apply) an AR-only unit-correction scale from THIS
      // model's own bounding box, so a badly-exported asset (e.g. centimeters
      // misread as meters) doesn't appear absurdly huge/tiny once placed in a
      // real-world AR session. This must stay scoped to AR: it is applied in
      // `handleArStatus` only while an AR session is actually presenting, and
      // reverted the moment it ends, so the ordinary 3D viewer always shows
      // the model at its real, unmodified scale — every variant is then made
      // to look visually consistent purely through camera framing (below),
      // never by resizing the geometry.
      try {
        const d = pmv.getDimensions?.();
        if (d && d.x && d.y && d.z) {
          const maxDim = Math.max(d.x, d.y, d.z);
          // Standard mobile screen AR viewing limit: model should fit within ~0.65m (65cm)
          if (maxDim > 0.75) {
            const s = (0.65 / maxDim).toFixed(4);
            arAutoScaleRef.current = `${s} ${s} ${s}`;
          } else if (maxDim < 0.05 && maxDim > 0) {
            const s = (0.45 / maxDim).toFixed(4);
            arAutoScaleRef.current = `${s} ${s} ${s}`;
          } else {
            arAutoScaleRef.current = '1 1 1';
          }
        } else {
          arAutoScaleRef.current = '1 1 1';
        }
      } catch (err) {
        console.warn('AR model scale calculation:', err);
        arAutoScaleRef.current = '1 1 1';
      }
      // Guard against a lingering AR-time scale from a previous session/variant —
      // the normal 3D viewer must always render the model at its real scale.
      // (`handleArStatus` re-applies the AR-only correction the moment an AR
      // session actually starts presenting, so this is safe even if a reload
      // races with AR activation.)
      pmv.setAttribute('scale', '1 1 1');

      // Auto center camera target on fixed pivot point of the imported model/variant
      const c = pmv.getBoundingBoxCenter?.();
      const bounds = pmv.model?.bounds;
      const pX = c?.x ?? bounds?.centerX ?? activeConfig.ar?.dims?.centerX ?? modelPivotRef.current.x ?? 0;
      const pY = c?.y ?? bounds?.centerY ?? activeConfig.ar?.dims?.centerY ?? modelPivotRef.current.y ?? 0;
      const pZ = c?.z ?? bounds?.centerZ ?? activeConfig.ar?.dims?.centerZ ?? modelPivotRef.current.z ?? 0;
      modelPivotRef.current = { x: pX, y: pY, z: pZ };
      hasLoadedPivotRef.current = true;

      // Floor point of this model: bottom-centre of its bounding box.
      try {
        const dims = pmv.getDimensions?.();
        if (c && dims && Number.isFinite(c.y) && dims.y > 0) {
          groundFootprintRef.current = Math.max(dims.x || 0, dims.z || 0);
          setGroundAnchorPos(`${c.x}m ${c.y - dims.y / 2}m ${c.z}m`);
        }
      } catch {
        /* the oval keeps its default place */
      }

      const targetStr =
        c && Number.isFinite(c.x)
          ? `${c.x}m ${c.y}m ${c.z}m`
          : `${pX}m ${pY}m ${pZ}m`;

      pmv.setAttribute('camera-target', targetStr);
      pmv.cameraTarget = targetStr;

      // Camera handling: snap immediately on initial mount, but for variant changes,
      // preserve user orbit and let model-viewer smoothly interpolate to the new pivot target
      if (!hasInitializedCameraRef.current) {
        hasInitializedCameraRef.current = true;
        const initialOrbit = effectiveSettings.camera?.orbit || '28deg 74deg auto';
        pmv.setAttribute('camera-orbit', initialOrbit);
        pmv.cameraOrbit = initialOrbit;
        if (isHorizontalOnly) {
          const orbitParts = initialOrbit.trim().split(/\s+/);
          const lockedPhi = orbitParts[1] || '74deg';
          const lockedOrbitStr = `auto ${lockedPhi} auto`;
          pmv.setAttribute('min-camera-orbit', lockedOrbitStr);
          pmv.minCameraOrbit = lockedOrbitStr;
          pmv.setAttribute('max-camera-orbit', lockedOrbitStr);
          pmv.maxCameraOrbit = lockedOrbitStr;
        }
        if (typeof pmv.jumpCameraToGoal === 'function') {
          pmv.jumpCameraToGoal();
        }
      }

      modelRetryCountRef.current = 0;
      setModelRetryNote(null);
      // Double requestAnimationFrame ensures WebGL render tick has completed before revealing model.
      // On the first load the bar is left at 100% for a moment so it visibly
      // finishes before the model appears (variant switches reveal at once).
      const firstReveal = !isVariantSwitching;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const reveal = () => {
            if (loadRequestIdRef.current === thisReqId) {
              setModelLoadingStage('ready');
              setIsVariantSwitching(false);
              setModelErrorMessage(null);
            }
          };
          if (firstReveal) window.setTimeout(reveal, 350);
          else reveal();
        });
      });
    };

    const handleProgress = (e: any) => {
      const progress = Math.round((e.detail?.totalProgress ?? 0) * 100);
      setDownloadProgress(Math.min(99, Math.max(0, progress)));
      if (progress >= 100 && !isVariantSwitching) {
        setModelLoadingStage('preparing_scene');
      }
    };

    const handleError = (e: any) => {
      console.warn(
        `%c[PublishedModelPage] ⚠️ Notice loading 3D asset from ${resolvedSrc}`,
        'color: #f59e0b;',
        e
      );
      // Usually a dropped or very slow connection: keep the loading screen and
      // try again, rather than showing an error straight away.
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (offline || modelRetryCountRef.current < MODEL_AUTO_RETRIES) {
        if (!offline) modelRetryCountRef.current += 1;
        setModelLoadingStage('loading_model');
        setModelErrorMessage(null);
        setModelRetryNote(
          offline
            ? 'Waiting for your internet connection…'
            : 'Slow connection — still downloading the 3D model…'
        );
        if (modelRetryTimerRef.current) window.clearTimeout(modelRetryTimerRef.current);
        const retryNow = () => {
          window.removeEventListener('online', retryNow);
          if (modelRetryTimerRef.current) window.clearTimeout(modelRetryTimerRef.current);
          modelRetryTimerRef.current = null;
          handleRetryModelLoad();
        };
        window.addEventListener('online', retryNow, { once: true });
        if (!offline) {
          const wait = Math.min(1500 * 2 ** (modelRetryCountRef.current - 1), 12000);
          modelRetryTimerRef.current = window.setTimeout(retryNow, wait);
        }
        return;
      }
      setModelRetryNote(null);
      setModelLoadingStage('error');
      setModelErrorMessage('Unable to load this 3D model variant. Please check your network connection or try reloading.');
      setIsVariantSwitching(false);
    };

    const handleArStatus = (e: any) => {
      const status = e.detail?.status;
      const active = status === 'session-started' || status === 'object-placed';
      setIsArActive(active);
      if (status === 'failed') {
        // model-viewer couldn't start any AR mode — don't leave the user on the
        // AR launch screen; offer the QR / web fallback instead.
        showArFallback();
      } else if (status === 'not-presenting') {
        // AR session ended (e.g. user pressed Back button in Scene Viewer / Quick Look / WebXR).
        // Return immediately to the ordinary 3D viewer (Image 2).
        exitArToViewer();
      }
      if (active && pmvRef.current) {
        // Apply the AR-only unit-correction scale now that a real-world AR
        // session is actually presenting. This never touches the normal 3D
        // viewer, which always renders the model at its real, unscaled size.
        pmvRef.current.setAttribute('scale', arAutoScaleRef.current);
        // Re-apply materials and variant color to the WebXR presentation scene
        applyPbrMaterialsToViewer(pmvRef.current, effectiveSettings.materials);
        if (activeVariantObj?.isColorSwatch && activeVariantObj?.hex) {
          applyVariantColor(pmvRef.current, activeVariantObj.hex);
        }
      } else if (pmvRef.current) {
        // AR session ended or failed to start — restore the model's real
        // scale for the ordinary 3D viewer.
        pmvRef.current.setAttribute('scale', '1 1 1');
      }
    };

    pmv.addEventListener('load', handleLoad);
    pmv.addEventListener('progress', handleProgress);
    pmv.addEventListener('error', handleError);
    pmv.addEventListener('ar-status', handleArStatus);
    applyModelExplode(pmv, effectiveSettings.scene.explode ?? 0);

    return () => {
      pmv.removeEventListener('load', handleLoad);
      pmv.removeEventListener('progress', handleProgress);
      pmv.removeEventListener('error', handleError);
      pmv.removeEventListener('ar-status', handleArStatus);
    };
  }, [effectiveSettings.scene.explode, resolvedSrc, isArViewMode]);

  useEffect(() => {
    if (resolvedSrc && resolvedSrc !== currentLoadedSrcRef.current) {
      // Only set loading_model if we aren't already rendering a model (i.e. first page load)
      // For variant transitions, isVariantSwitching handles the smooth cross-dissolve
      if (!currentLoadedSrcRef.current) {
        setModelLoadingStage('loading_model');
      }
      setDownloadProgress(0);
      setModelErrorMessage(null);
    }
  }, [resolvedSrc]);

  // Idle background preloading for other variant GLB assets
  useEffect(() => {
    if (modelLoadingStage !== 'ready') return;
    const preloadOtherVariants = () => {
      const urlsToPreload = availableOptions
        .map((opt) => opt.src)
        .filter((url): url is string => Boolean(url && url !== resolvedSrc && !url.startsWith('blob:')));
      const uniqueUrls = Array.from(new Set(urlsToPreload));
      uniqueUrls.forEach((url) => {
        try {
          fetch(url, { cache: 'force-cache', mode: 'cors' }).catch(() => {});
        } catch {}
      });
    };

    if ('requestIdleCallback' in window) {
      const handle = (window as any).requestIdleCallback(preloadOtherVariants, { timeout: 3000 });
      return () => (window as any).cancelIdleCallback(handle);
    } else {
      const timer = setTimeout(preloadOtherVariants, 1500);
      return () => clearTimeout(timer);
    }
  }, [modelLoadingStage, availableOptions, resolvedSrc]);

  // Smoothly glide the camera to face the selected hotspot, and ease back to the
  // default framing when it is deselected. model-viewer interpolates the pose on
  // its own, so we intentionally never call jumpCameraToGoal() here.
  const focusedHotspotIdRef = useRef<string | null>(null);
  useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;

    if (activeHotspotId) {
      if (focusedHotspotIdRef.current === activeHotspotId) return;
      const targetHotspot = getScopedHotspots(activeConfig, activeModel.id, { includeHidden: false, activeVariantId })
        .find((h) => h.id === activeHotspotId);
      if (!targetHotspot || !targetHotspot.position) return;

      focusedHotspotIdRef.current = activeHotspotId;
      beginSmoothGlide(pmv);
      if (targetHotspot.cameraOrbit) {
        pmv.cameraTarget = targetHotspot.cameraTarget || getPivotTargetStr();
        pmv.cameraOrbit = shortestOrbit(pmv, targetHotspot.cameraOrbit);
        return;
      }
      // Keep the pivot on the model centre so selecting a hotspot only rotates
      // the model to bring that hotspot into view.
      pmv.cameraTarget = getPivotTargetStr();

      const [hx, hy, hz] = parseCoordString(targetHotspot.position);
      const [nx, ny, nz] = parseCoordString(targetHotspot.normal);
      const hasNormal = nx !== 0 || ny !== 0 || nz !== 0;
      const dx = hasNormal ? nx : hx;
      const dy = hasNormal ? ny : hy;
      const dz = hasNormal ? nz : hz;

      if (dx === 0 && dy === 0 && dz === 0) {
        pmv.cameraOrbit = shortestOrbit(pmv, '28deg 74deg 115%');
      } else {
        const theta = Math.atan2(dx, dz) * (180 / Math.PI);
        const horiz = Math.hypot(dx, dz) || 1e-6;
        let phi = 90 - Math.atan2(dy, horiz) * (180 / Math.PI);
        phi = Math.min(Math.max(phi, 15), 90);
        pmv.cameraOrbit = shortestOrbit(pmv, `${theta.toFixed(1)}deg ${phi.toFixed(1)}deg 115%`);
      }
    } else if (focusedHotspotIdRef.current) {
      focusedHotspotIdRef.current = null;
      beginSmoothGlide(pmv);
      pmv.cameraTarget = getPivotTargetStr();
      pmv.cameraOrbit = shortestOrbit(pmv, effectiveSettings.camera?.orbit || '28deg 74deg auto');
    }
  }, [activeHotspotId, resolvedSrc]);

  // Apply custom PBR material overrides strictly for the ACTIVE model
  useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;
    applyPbrMaterialsToViewer(pmv, effectiveSettings.materials);
    if (activeVariantObj?.isColorSwatch && activeVariantObj?.hex) {
      applyVariantColor(pmv, activeVariantObj.hex);
    }
  }, [effectiveSettings.materials, resolvedSrc, activeVariant, activeVariantObj]);

  // Hidden parts and shadow colour, as set in the editor. Re-applied on load
  // because model-viewer rebuilds its scene (and shadow floor) for each file.
  // Materials deleted in the editor stay out of the published model too.
  const notShownParts = partsNotShown({
    hiddenParts: effectiveSettings.hiddenParts,
    deletedMaterials: activeConfig?.deletedMaterials,
  });
  const hiddenPartsKey = notShownParts.join('\u0000');
  const shadowColorHex = sh?.color || effectiveSettings.scene.shadowColor || '#000000';
  useEffect(() => {
    const pmv = pmvRef.current;
    if (!pmv) return;
    const apply = () => {
      applyPartVisibility(pmv, notShownParts, effectiveSettings.scene.visible === false);
      applyShadowColor(pmv, shadowColorHex);
    };
    apply();
    const t = setTimeout(apply, 150);
    pmv.addEventListener('load', apply);
    return () => {
      clearTimeout(t);
      pmv.removeEventListener('load', apply);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenPartsKey, effectiveSettings.scene.visible, shadowColorHex, resolvedSrc, modelLoadingStage]);

  // Extra lights (point, spot, directional, rectangle) and the model position, as set in the editor.
  const lightsKey = JSON.stringify(effectiveSettings.lights || []);
  const modelPos = effectiveSettings.scene.modelPosition;
  const modelPosKey = modelPos ? `${modelPos.x},${modelPos.y},${modelPos.z}` : '';
  useEffect(() => {
    const pmv = pmvRef.current as any;
    if (!pmv) return;
    const apply = () => {
      try {
        applyCustomLightsToScene(pmv, effectiveSettings.lights || []);
        if (modelPos) {
          const root = resolveAnimTargetObject(pmv, 'root');
          if (root) {
            root.position.set(modelPos.x || 0, modelPos.y || 0, modelPos.z || 0);
            root.updateMatrixWorld?.(true);
          }
        }
      } catch (err) {
        console.warn('[PublishedModelPage] Could not apply lights / model position:', err);
      }
    };
    if (pmv.loaded || pmv.modelIsVisible) apply();
    pmv.addEventListener('load', apply);
    return () => pmv.removeEventListener('load', apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lightsKey, modelPosKey, resolvedSrc, modelLoadingStage]);

  // The model's own (imported) animation, playing if it was left playing in the editor.
  useEffect(() => {
    const pmv = pmvRef.current as any;
    const anim = effectiveSettings.animation;
    if (!pmv || modelLoadingStage !== 'ready') return;
    if (anim?.activeClipType !== 'created' && anim?.clip && pmv.availableAnimations?.includes(anim.clip)) {
      pmv.animationName = anim.clip;
      if (anim.playing) pmv.play?.({ repetitions: Infinity });
      else pmv.pause?.();
    }
  }, [effectiveSettings.animation, modelLoadingStage, resolvedSrc]);

  // Handle surface click for placing review comments
  const handleModelViewerClick = (e: React.MouseEvent) => {
    if (!isReviewMode) return;
    const pmv = pmvRef.current;
    if (!pmv) return;

    const rect = pmv.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = pmv.positionAndNormalFromPoint(x, y);

    if (!hit) {
      showToast('Click directly on the 3D model surface to leave a comment');
      return;
    }

    setActiveCommentModal({
      isOpen: true,
      position: hit.position.toString(),
      normal: hit.normal.toString(),
    });
  };

  const handleAddComment = () => {
    if (!newCommentText.trim()) {
      showToast('Please type your comment');
      return;
    }

    const newComment: ReviewComment = {
      id: 'c_' + Date.now(),
      modelId: model.id,
      variantId: activeVariant || 'default',
      position: activeCommentModal.position,
      normal: activeCommentModal.normal,
      author: newCommentAuthor.trim() || 'Reviewer',
      text: newCommentText.trim(),
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }),
      resolved: false,
      status: newCommentStatus,
      replies: [],
    };

    saveComments([...comments, newComment]);
    setActiveCommentModal({ isOpen: false, position: '', normal: '' });
    setNewCommentText('');
    setIsReviewDrawerOpen(true);
    showToast('Feedback comment added');
  };

  const handleToggleResolveComment = (commentId: string) => {
    const updated = comments.map((c) =>
      c.id === commentId ? { ...c, resolved: !c.resolved } : c
    );
    saveComments(updated);
    showToast('Review status updated');
  };

  const handleAddReply = (commentId: string) => {
    if (!replyText.trim()) return;
    const updated = comments.map((c) => {
      if (c.id === commentId) {
        return {
          ...c,
          replies: [
            ...(c.replies || []),
            {
              id: 'r_' + Date.now(),
              author: 'Author / Designer',
              text: replyText.trim(),
              createdAt: 'Just now',
            },
          ],
        };
      }
      return c;
    });
    saveComments(updated);
    setReplyText('');
    showToast('Reply posted');
  };

  const handleFocusComment = (c: ReviewComment) => {
    setSelectedCommentId(c.id);
    if (pmvRef.current && c.position) {
      pmvRef.current.cameraTarget = c.position;
      pmvRef.current.cameraOrbit = '28deg 74deg 75%';
      if (typeof pmvRef.current.jumpCameraToGoal === 'function') {
        pmvRef.current.jumpCameraToGoal();
      }
    }
  };

  if (resolveStatus === 'loading' || (!publishedProject && resolveStatus !== 'error')) {
    return (
      <div id="published-loading-container" className="pubp-loading" role="status" aria-live="polite">
        <span className="pubp-loading__spinner" aria-hidden="true" />
        <p className="pubp-loading__title">
          {isArViewMode
            ? 'Opening AR Experience'
            : isPublishingHandoff
            ? 'Publishing Project…'
            : 'Loading 3D Experience'}
        </p>
        <p className="pubp-loading__text">
          {slowNetwork
            ? typeof navigator !== 'undefined' && navigator.onLine === false
              ? 'Waiting for your internet connection… It will load as soon as you are back online.'
              : 'Slow connection — still loading. Please keep this page open.'
            : isArViewMode
            ? 'Preparing high-resolution 3D asset for augmented reality…'
            : isPublishingHandoff
            ? 'Synchronizing published assets. This can take a moment.'
            : 'Configuring 3D scene and environment presets…'}
        </p>
        <span className="pubp-loading__bar" aria-hidden="true"><span /></span>
      </div>
    );
  }

  if (resolveStatus === 'error' && !publishedProject) {
    const notFound = fetchErr?.code === 'NOT_FOUND';
    const timedOutWhilePublishing = isPublishingHandoff && notFound;
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f8f7f5',
          fontFamily: "'Inter', sans-serif",
        }}
      >
        <div
          style={{
            maxWidth: '460px',
            textAlign: 'center',
            background: '#ffffff',
            borderRadius: '16px',
            padding: '36px',
            border: '1px solid var(--line, rgba(0,0,0,0.08))',
            boxShadow: '0 12px 36px rgba(0,0,0,0.06)',
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #e55b2a 0%, #c0392b 100%)',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 16px auto',
              fontWeight: 700,
              fontSize: '18px',
            }}
          >
            SM
          </div>
          <h2 style={{ fontSize: '20px', fontWeight: 600, marginBottom: '8px' }}>
            {timedOutWhilePublishing
              ? 'Still publishing…'
              : notFound
              ? 'Not published yet'
              : fetchErr?.code === 'NETWORK'
              ? 'Connection problem'
              : 'Published experience unavailable'}
          </h2>
          <p
            style={{
              color: 'var(--ink-2, #6b6860)',
              fontSize: '13px',
              lineHeight: 1.5,
              marginBottom: '24px',
            }}
          >
            {timedOutWhilePublishing
              ? "This is taking longer than expected. It may still be uploading — check the editor tab, or retry in a moment."
              : fetchErr?.message ||
                'This project has not been published to S3, or S3 is unreachable.'}
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => {
                publishPollStartRef.current = null;
                setResolveAttempt((n) => n + 1);
              }}
              className="btn btn-pri"
              style={{
                cursor: 'pointer',
                padding: '8px 18px',
                borderRadius: '8px',
                background: '#e55b2a',
                color: '#fff',
                border: 'none',
                fontWeight: 500,
                fontSize: '13px',
              }}
            >
              Retry Loading
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Domain whitelist enforcement: if allowed domains are configured, block rendering on unauthorized domains
  if (authStatus.isRestricted && !authStatus.isAuthorized) {
    return (
      <div
        id="domain-restricted-container"
        style={{
          minHeight: '100vh',
          height: '100%',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f8f7f5',
          fontFamily: "'Inter', sans-serif",
          padding: '24px',
          boxSizing: 'border-box',
          color: '#1c1b18',
        }}
      >
        <div
          style={{
            maxWidth: '440px',
            width: '100%',
            textAlign: 'center',
            background: '#ffffff',
            borderRadius: '16px',
            padding: '36px 28px',
            border: '1px solid rgba(0, 0, 0, 0.08)',
            boxShadow: '0 12px 36px rgba(0, 0, 0, 0.06)',
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #fee2e2 0%, #fecaca 100%)',
              color: '#dc2626',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 16px auto',
              fontSize: '22px',
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
            </svg>
          </div>

          <h2 style={{ fontSize: '19px', fontWeight: 600, margin: '0 0 8px 0', color: '#111827' }}>
            Domain Not Authorized
          </h2>
          <p style={{ color: '#6b7280', fontSize: '13px', lineHeight: 1.5, margin: '0 0 16px 0' }}>
            {authStatus.isEmbedded
              ? `This 3D model embed cannot be displayed on "${authStatus.currentHost}". It is restricted to authorized domains.`
              : `This 3D project cannot be displayed on "${authStatus.currentHost}". It is restricted to authorized domains.`}
          </p>

          <div
            style={{
              background: '#f9fafb',
              border: '1px solid #e5e7eb',
              borderRadius: '8px',
              padding: '12px',
              fontSize: '12px',
              textAlign: 'left',
              marginBottom: '18px',
            }}
          >
            <div style={{ color: '#9ca3af', fontWeight: 600, textTransform: 'uppercase', fontSize: '10px', letterSpacing: '0.05em', marginBottom: '6px' }}>
              Authorized Domains
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {authStatus.allowedDomains.map((d, i) => (
                <div key={i} style={{ color: '#374151', fontFamily: 'monospace', fontSize: '12px' }}>
                  ✓ {d}
                </div>
              ))}
            </div>
          </div>

          <div style={{ fontSize: '11.5px', color: '#9ca3af', lineHeight: 1.4 }}>
            To display this model on this domain, add <span style={{ fontFamily: 'monospace', color: '#4b5563' }}>{authStatus.currentHost}</span> to the <strong>Allowed domains</strong> list in the project editor.
          </div>
        </div>
      </div>
    );
  }

  // Workspace member access enforcement: if private link restriction is ON,
  // only authenticated members of the project's workspace can open the page and display the model.
  if (publishedProject && isPrivateRestricted && !isWorkspaceMember) {
    return (
      <div
        id="workspace-restricted-container"
        style={{
          minHeight: '100vh',
          height: '100%',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f8f7f5',
          fontFamily: "'Inter', sans-serif",
          padding: '24px',
          boxSizing: 'border-box',
          color: '#1c1b18',
        }}
      >
        <div
          style={{
            maxWidth: '440px',
            width: '100%',
            textAlign: 'center',
            background: '#ffffff',
            borderRadius: '16px',
            padding: '36px 28px',
            border: '1px solid rgba(0, 0, 0, 0.08)',
            boxShadow: '0 12px 36px rgba(0, 0, 0, 0.06)',
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '12px',
              background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
              color: '#d97706',
              display: 'grid',
              placeItems: 'center',
              margin: '0 auto 16px auto',
              fontSize: '22px',
            }}
          >
            <LockIcon size={24} />
          </div>

          <h2 style={{ fontSize: '19px', fontWeight: 600, margin: '0 0 8px 0', color: '#111827' }}>
            Private Link — Workspace Members Only
          </h2>
          <p style={{ color: '#6b7280', fontSize: '13px', lineHeight: 1.5, margin: '0 0 20px 0' }}>
            {!currentUser
              ? 'This 3D project is private and restricted to workspace members. Please sign in to an authorized workspace account to access this model.'
              : `This 3D project is restricted to workspace members. Your signed-in account (${currentUser.email}) is not a member of this workspace.`}
          </p>

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            {!currentUser ? (
              <a
                href={`/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`}
                className="btn btn-pri"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '9px 20px',
                  borderRadius: '8px',
                  background: '#C05621',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 600,
                  fontSize: '13px',
                  textDecoration: 'none',
                  cursor: 'pointer',
                }}
              >
                Sign In to View
              </a>
            ) : (
              <button
                type="button"
                onClick={() => {
                  window.location.assign('/login');
                }}
                className="btn btn-sec"
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  background: '#f3f4f6',
                  color: '#111827',
                  border: '1px solid #e5e7eb',
                  fontWeight: 500,
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                Switch Account
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Product page layout (matches the end-user design: details, model, finishes,
  // "View in your room"). Embeds and in-page (WebXR) AR keep the full-bleed viewer;
  // a visit from the AR QR code, and the return from Google's/Apple's AR apps,
  // stay on the product page.
  const isInPageArLaunch = isArViewMode && !arAutoLaunchPending && arCap.webxrArSupported === true;
  const productLayout = !isEmbedMode && !isInPageArLaunch && !isArActive;
  const productDims = activeConfig.ar?.dims;
  const productMeta =
    productDims && productDims.x > 0 && productDims.y > 0 && productDims.z > 0
      ? formatDimensions(metresToDimensions(productDims))
      : null;
  // Only offer "close" when there is somewhere in this app to return to (or a host
  // page to tell). Someone who opened the link from a QR code, chat or another
  // site has nothing here to go back to.
  const cameFromThisApp = (() => {
    try {
      return !!document.referrer && new URL(document.referrer).origin === window.location.origin && window.history.length > 1;
    } catch {
      return false;
    }
  })();
  // routerLocation.key is 'default' only on the first page of this tab's in-app history.
  const canGoBack = typeof window !== 'undefined' && (routerLocation.key !== 'default' || cameFromThisApp || window.parent !== window);
  const coarsePointer = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
  // (#f4f3ef / #EDEDED is the untouched default, so the page keeps its own paper colour;
  // a colour picked in the editor's Background panel has bgType 'solid' and is always used).
  const productBg = (() => {
    const { bg, mode, bgType } = effectiveSettings.scene;
    if (bg === 'environment') return envPreset.b || null;
    if (bg && bgType === 'solid' && bg.startsWith('#')) return bg;
    if (bg && bg !== 'transparent' && bg !== '#EDEDED' && bg !== '#f4f3ef' && bg !== '#f0ede6' && bg !== '#FFFFFF') return bg;
    // Untouched default: the editor's white studio backdrop.
    return mode === 'dark' ? '#1A1A1A' : STUDIO_BACKDROP;
  })();
  const productBgDark = (() => {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(productBg || '') ? productBg!.slice(1) : null;
    if (!hex) return effectiveSettings.scene.mode === 'dark';
    const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
  })();
  const productStyle = productBg
    ? ({
        background: productBg,
        ...(productBgDark
          ? { '--pubp-ink': '#f5f3ee', '--pubp-ink-2': 'rgba(245, 243, 238, 0.72)', '--pubp-line': 'rgba(255, 255, 255, 0.18)', '--pubp-surface': 'rgba(255, 255, 255, 0.12)', '--pubp-on-ink': '#16150f', '--pubp-ground-ring': 'rgba(255, 255, 255, 0.85)' }
          : {}),
      } as React.CSSProperties)
    : undefined;
  const handleProductClose = () => {
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'supermajor:viewer-close' }, '*');
      return;
    }
    navigate(-1);
  };

  // Which entries the creator left switched on for this page (Share panel →
  // "What visitors can use"). Anything never set there counts as on, so a
  // project published before this existed looks exactly as it always has.
  const viewerModes = {
    viewer3d: publishedProject?.viewerModes?.viewer3d !== false,
    arView: publishedProject?.viewerModes?.arView !== false,
    // Virtual Try On is hidden for now (another developer is working on it).
    // Set SHOW_VIRTUAL_TRY_ON to true to bring the button back.
    virtualTryOn: SHOW_VIRTUAL_TRY_ON && publishedProject?.viewerModes?.virtualTryOn !== false,
  };
  // Each switch has its own button: "View in your room" shows only when AR View
  // is on, "Try it on" only when Virtual Try On is on. Both open camera AR.
  const showArEntry = !isHideAr && (viewerModes.arView || viewerModes.virtualTryOn);
  const arEntryLabel = viewerModes.arView ? 'View in your room' : 'Try it on';

  return (
    <div
      id="published-stage"
      className={productLayout ? 'pubp' : undefined}
      style={productLayout ? productStyle : {
        minHeight: '100vh',
        height: '100vh',
        width: '100vw',
        position: 'relative',
        background: (effectiveSettings.scene.bg && (effectiveSettings.scene.bgType === 'solid' || !['#FFFFFF', '#EDEDED', '#F4F3EF', '#F0EDE6'].includes(effectiveSettings.scene.bg.toUpperCase())))
          ? effectiveSettings.scene.bg
          : (effectiveSettings.scene.mode === 'dark' ? '#1A1A1A' : STUDIO_BACKDROP),
        color: effectiveSettings.scene.mode === 'dark' ? '#FFFFFF' : 'var(--ink, #1c1b18)',
        fontFamily: "'Inter', sans-serif",
        overflow: 'hidden',
      }}
    >
      {/* Top Floating Publish Status Banner */}
      {/* {(publishedProject?.publishStatus === 'uploading' || publishedProject?.publishStatus === 'local') && (
        <div
          style={{
            position: 'absolute',
            top: '18px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 30,
            background: 'rgba(20, 21, 24, 0.88)',
            backdropFilter: 'blur(12px)',
            color: '#fff',
            padding: '7px 16px',
            borderRadius: '999px',
            fontSize: '12px',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.2), 0 0 0 1px rgba(255,255,255,0.12)',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              background: '#3b82f6',
              boxShadow: '0 0 6px #3b82f6',
            }}
          />
          <span>Preview ready — Uploading for sharing…</span>
        </div>
      )} */}

      {productLayout && canEditProject && publishedProject && (
        // Desktop only (published-product.css): back to this project in the editor.
        <button
          type="button"
          className="pubp-close pubp-edit"
          onClick={() =>
            navigate(
              `/projects?mode=editor&projectId=${encodeURIComponent(publishedProject.projectId)}&modelId=${encodeURIComponent(activeModel.id)}`
            )
          }
          aria-label="Edit this project"
          title="Edit this project"
        >
          <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
      {productLayout && (
        <header className="pubp-head">
          <h1 className="pubp-title">{publishedProject?.name || activeModel.name}</h1>
          {productMeta && <p className="pubp-meta">{productMeta}</p>}
        </header>
      )}

      {/* Main 3D Canvas (full-bleed in embeds / AR; the product stage otherwise) */}
      <main
        className={productLayout ? 'pubp-stage' : undefined}
        style={{
          width: productLayout ? undefined : '100%',
          height: productLayout ? undefined : '100%',
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: isReviewMode ? 'crosshair' : 'default',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
        onClick={handleModelViewerClick}
      >
        {!isVariantSwitching && (() => {
          const loader = (
            <ModelViewerLoader
              loadingStage={modelLoadingStage}
              progress={downloadProgress}
              modelName={activeVariantObj?.label || activeModel.name}
              isVariant={false}
              isArMode={isArViewMode}
              error={modelErrorMessage}
              onRetry={() => {
                modelRetryCountRef.current = 0;
                handleRetryModelLoad();
              }}
              onBackTo3D={handleBackTo3DViewer}
              appearance="product"
              note={modelRetryNote}
            />
          );
          // On phones the whole page stays blurred behind it until the model is shown.
          return browserHelp.isMobile && modelLoadingStage !== 'ready'
            ? createPortal(<div className="pubp-loading-cover">{loader}</div>, document.body)
            : loader;
        })()}

        {/* Floating subtle badge during variant transitions so the canvas never turns white */}
        {/* {isVariantSwitching && (
          <div
            id="variant-transition-indicator"
            style={{
              position: 'absolute',
              bottom: isArActive
                ? 'max(90px, calc(env(safe-area-inset-bottom, 0px) + 76px))'
                : 'max(180px, calc(env(safe-area-inset-bottom, 0px) + 160px))',
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              background: 'rgba(28, 27, 24, 0.88)',
              color: '#ffffff',
              padding: '8px 16px',
              borderRadius: '9999px',
              fontSize: '13px',
              fontWeight: 500,
              letterSpacing: '-0.01em',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.2), 0 2px 6px rgba(0, 0, 0, 0.1)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              zIndex: 35,
              pointerEvents: 'none',
              animation: 'fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <span
              style={{
                width: '12px',
                height: '12px',
                border: '2px solid rgba(255, 255, 255, 0.25)',
                borderTopColor: 'var(--orange, #e55b2a)',
                borderRadius: '50%',
                display: 'inline-block',
                animation: 'spin 0.75s linear infinite',
              }}
            />
            <span>Switching to {activeVariantObj?.label || 'Variant'}…</span>
          </div>
        )} */}

        {/* ar-modes cascade (model-viewer picks the first the device supports):
              Android  → webxr (in-page, our 3D/AR overlay toggle renders here)
                       → scene-viewer (native Google AR app)
              iOS/iPad → quick-look (native Apple AR; USDZ auto-generated at runtime)
              none     → handleLaunchAR falls back to the QR modal.
            The custom overlay toggle only applies to the webxr path — Scene Viewer
            and Quick Look are separate OS surfaces where the landing-screen toggle
            covers before/after. */}
        {productLayout && effectiveSettings.scene.ground !== false && (
          // Hidden until placed under the model (see the ground effect above).
          <div ref={groundRef} className="pubp-ground" aria-hidden="true" style={{ visibility: 'hidden' }} />
        )}
        <model-viewer
          ref={pmvRef}
          src={resolvedSrc || undefined}
          variant-name={(activeConfig.variants || []).find((v) => v.id === activeVariantId)?.fileVariant || undefined}
          loading="eager"
          reveal="auto"
          {...(viewerModes.viewer3d ? { 'camera-controls': true } : {})}
          touch-action={isHorizontalOnly ? 'pan-y' : SHARED_ORBIT_CONFIG.touchAction}
          orbit-sensitivity={SHARED_ORBIT_CONFIG.orbitSensitivity.toString()}
          interpolation-decay={SHARED_ORBIT_CONFIG.interpolationDecay.toString()}
          zoom-sensitivity={SHARED_ORBIT_CONFIG.zoomSensitivity.toString()}
          pan-sensitivity={isHorizontalOnly ? '0' : SHARED_ORBIT_CONFIG.panSensitivity.toString()}
          interaction-prompt="none"
          power-preference="high-performance"
          {...(showArEntry ? { ar: true } : {})}
          ar-modes="webxr scene-viewer quick-look"
          ar-scale="auto"
          bounds="tight"
          scale="1 1 1"
          ar-placement={activeConfig.ar?.placement?.toLowerCase() === 'wall' ? 'wall' : 'floor'}
          tone-mapping="neutral"
          environment-image={ibl?.on !== false && envPreset.img ? envPreset.img : 'neutral'}
          shadow-intensity={
            effectiveSettings.scene.shadow && sh?.on !== false
              ? Math.min(Math.max((envPreset.sh ? envPreset.sh * 0.72 : 0.72) * (effectiveSettings.scene.shadowIntensity ?? 1.0), 0), 2.0).toFixed(2)
              : '0'
          }
          shadow-softness={effectiveSettings.scene.softness ?? 0.9}
          exposure={ibl?.on === false ? 0.04 : (effectiveSettings.scene.exposure || DEFAULT_EXPOSURE) * (envPreset.ev || 1)}
          auto-rotate={effectiveSettings.scene.autoRotate ? '' : undefined}
          auto-rotate-delay="3000"
          rotation-per-second="24deg"
          camera-target={getPivotTargetStr()}
          // Keep the pivot on the model: no panning, and no tap-to-recentre
          // (a tap would move the turning point to wherever was touched).
          disable-pan
          disable-tap
          camera-orbit={effectiveSettings.camera?.orbit || "28deg 74deg auto"}
          field-of-view={`${effectiveSettings.scene.fov || 29}deg`}
          min-field-of-view="10deg"
          max-field-of-view="90deg"
          orientation={`0deg 0deg ${effectiveSettings.scene.turntable || 0}deg`}
          min-camera-orbit={getMinOrbit(effectiveSettings.scene.limits)}
          max-camera-orbit={getMaxOrbit(effectiveSettings.scene.limits)}
          style={{
            width: '100%',
            height: '100%',
            outline: 'none',
            position: 'relative',
            touchAction: 'none',
            willChange: 'opacity, filter, transform',
            transform: 'translateZ(0)',
            opacity: modelLoadingStage !== 'ready' ? 0 : isVariantSwitching ? 0.38 : 1,
            filter: isVariantSwitching ? 'blur(3px)' : 'none',
            transition: 'opacity 0.32s cubic-bezier(0.4, 0, 0.2, 1), filter 0.32s cubic-bezier(0.4, 0, 0.2, 1)',
            pointerEvents: modelLoadingStage === 'ready' && !isVariantSwitching ? 'auto' : 'none',
          }}
          alt={activeModel.name}
        >
          {/* Hidden custom AR slot to suppress default AR icon button */}
          <button slot="ar-button" style={{ display: 'none !important', opacity: 0, pointerEvents: 'none' }} aria-hidden="true" tabIndex={-1} />
          {/* Invisible marker at the model's floor point; the ground oval follows it. */}
          {productLayout && effectiveSettings.scene.ground !== false && groundAnchorPos && (
            <div
              ref={groundAnchorRef}
              slot="hotspot-pubp-ground-anchor"
              data-position={groundAnchorPos}
              data-normal="0m 1m 0m"
              aria-hidden="true"
              style={{ width: '2px', height: '2px', opacity: 0, pointerEvents: 'none', border: 0, padding: 0, margin: 0 }}
            />
          )}
          {/* The page has its own loader; hide model-viewer's grey progress bar
              (shown while the environment lighting downloads). */}
          <div slot="progress-bar" aria-hidden="true" />
          {/* Feature Hotspots strictly for the active model/variant */}
          {visibleHotspots.map((h, i) => {
            const isSelected = activeHotspotId === h.id;
            return (
              <div
                key={h.id}
                slot={`hotspot-${h.id}`}
                data-position={getHotspotRenderPosition(h, activeConfig.ar?.dims)}
                data-normal={h.normal || '0m 1m 0m'}
                style={{
                  transform: 'translate(-50%, -50%)',
                  zIndex: isSelected ? 1000 : 20,
                }}
              >
                <button
                  type="button"
                  className={`hs ${isSelected ? 'sel' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveHotspotId(isSelected ? null : h.id);
                  }}
                  title={isSelected ? 'Click to close info' : hotspotLabel(h.label, i)}
                >
                  {i + 1}
                  {!isSelected && (
                    <span className="hs-preview-pill">
                      {hotspotLabel(h.label, i)}
                    </span>
                  )}
                </button>

                {/* Hotspot Onclick Feature Info Card */}
                {isSelected && (
                  <div
                    className="hs-card"
                    style={{
                      width: h.cardWidth ? `${h.cardWidth}px` : '230px',
                      fontFamily: "'Inter', sans-serif",
                    }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Optional Hotspot Image */}
                    {h.imageUrl && (
                      <div
                        style={{
                          width: '100%',
                          height: h.imageSize === 'sm' ? '75px' : h.imageSize === 'lg' ? '140px' : '100px',
                          borderRadius: '6px',
                          overflow: 'hidden',
                          marginBottom: '8px',
                          background: '#f0f0f0',
                        }}
                      >
                        <img
                          src={h.imageUrl}
                          alt={h.label || 'Hotspot'}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      </div>
                    )}

                    <div className="hs-card-head">
                      <span
                        className="hs-card-title"
                        style={{
                          fontSize: h.titleFontSize ? `${h.titleFontSize}px` : '12px',
                          fontFamily: "'Inter', sans-serif",
                        }}
                      >
                        {h.label || `Feature #${i + 1}`}
                      </span>
                    </div>

                    {h.description ? (
                      <div
                        className="hs-card-desc"
                        style={{
                          fontSize: h.fontSize ? `${h.fontSize}px` : '11px',
                          fontFamily: "'Inter', sans-serif",
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {h.description}
                      </div>
                    ) : null}

                    {/* Optional Interactive CTA Button */}
                    {h.buttonText && (
                      <a
                        href={h.buttonUrl || '#'}
                        target={h.buttonUrl && h.buttonUrl.startsWith('http') ? '_blank' : '_self'}
                        rel="noreferrer"
                        className="hs-card-btn"
                        style={{
                          display: 'block',
                          textAlign: 'center',
                          marginTop: '8px',
                          padding: h.buttonSize === 'sm' ? '4px 8px' : h.buttonSize === 'lg' ? '8px 14px' : '6px 10px',
                          fontSize: h.buttonSize === 'sm' ? '10.5px' : h.buttonSize === 'lg' ? '12.5px' : '11.5px',
                          background: 'var(--orange, #e55b2a)',
                          color: '#ffffff',
                          borderRadius: '6px',
                          fontWeight: 600,
                          textDecoration: 'none',
                          boxShadow: '0 2px 6px rgba(229, 91, 42, 0.3)',
                          transition: 'opacity 0.15s ease',
                        }}
                        onClick={(e) => {
                          if (!h.buttonUrl || h.buttonUrl === '#') {
                            e.preventDefault();
                            showToast(`Feature: ${h.buttonText}`);
                          }
                        }}
                      >
                        {h.buttonText}
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* WebXR DOM Overlay: 3D / AR mode toggle.
              Placed in model-viewer's own `exit-webxr-ar-button` slot rather than a
              free-floating absolutely-positioned child, because model-viewer only
              guarantees content in its managed slots is composited into the WebXR
              DOM overlay (and shows/hides it with the session automatically). It
              replaces model-viewer's default "×" exit button — the "3D" segment IS
              the exit. Clicks are stopPropagation'd inside ARModeToggle so a tap on
              the pill doesn't also fire model-viewer's own exit handler. */}
          <div
            slot="exit-webxr-ar-button"
            style={{
              display: 'flex',
              justifyContent: 'flex-start',
              alignItems: 'flex-start',
              paddingTop: 'max(16px, env(safe-area-inset-top, 16px))',
              paddingLeft: '16px',
              pointerEvents: 'none',
            }}
          >
            <button
              type="button"
              onClick={handleBackTo3DViewer}
              style={{
                pointerEvents: 'auto',
                background: 'rgba(28, 27, 24, 0.88)',
                color: '#ffffff',
                border: '1px solid rgba(255, 255, 255, 0.18)',
                borderRadius: '24px',
                padding: '8px 16px',
                fontSize: '13px',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.3)',
              }}
            >
              <ChevronLeftIcon size={14} />
              <span>Back to 3D</span>
            </button>
          </div>

          {/* AR Active: Variant Switcher + Return-to-3D Pill Bar (WebXR DOM Overlay).
              Same compact pill as the 3D-viewer variant bar, but shown WHILE an AR session
              is presenting: there is no "View in AR" button here (we are already in AR) —
              it is replaced with a "3D" button that ends the AR session and returns to the
              PublishedModelPage 3D viewer via handleBackTo3DViewer. */}
          {/* {isArActive && (
            <FloatingVariantBar
              id="ar-active-variant-bar"
              variants={availableOptions}
              activeVariantId={activeVariant}
              onSelectVariant={handleSelectVariant}
              onColorSwatchSelect={(v) => {
                if (pmvRef.current) applyVariantColor(pmvRef.current, v.hex || '');
              }}
              minVariantsToShowSwatches={2}
              zIndex={1000}
              action={{
                label: '3D',
                icon: <ChevronLeftIcon size={14} />,
                onClick: handleBackTo3DViewer,
                ariaLabel: 'Switch to 3D viewer',
                background: '#1c1b18',
                boxShadow: '0 4px 14px rgba(0,0,0,0.28)',
              }}
            />
          )} */}

          {/* Floating Variant Swatches & View in AR Bar (Image 2):
              Shown in 3D viewer whenever AR is not presenting.
              Renders variant swatches on left, divider, and 'View in AR' action button on right. */}
          {!productLayout && !isArActive && !isArViewMode && (showArEntry || availableOptions.length > 1) && (
            <FloatingVariantBar
              id="published-variant-bar"
              className="floating-variant-bar"
              variants={availableOptions}
              activeVariantId={activeVariant}
              onSelectVariant={handleSelectVariant}
              onColorSwatchSelect={(v) => {
                if (pmvRef.current) applyVariantColor(pmvRef.current, v.hex || '');
              }}
              minVariantsToShowSwatches={availableOptions.length > 1 ? 1 : 2}
              action={!showArEntry ? undefined : {
                label: arEntryLabel === 'Try it on' ? 'Try it on' : 'View in AR',
                icon: <BoxIcon size={14} />,
                onClick: handleLaunchAR,
                ariaLabel: arEntryLabel === 'Try it on' ? 'Try this model on' : 'View model in Augmented Reality',
                background: 'var(--orange, #e55b2a)',
                boxShadow: '0 4px 14px rgba(229, 91, 42, 0.35)',
              }}
              bottom="max(128px, calc(env(safe-area-inset-bottom, 0px) + 108px))"
              zIndex={25}
            />
          )}
        </model-viewer>
      </main>

      {productLayout && (
        <>
          {/* {viewerModes.viewer3d && (
            <p className="pubp-hint">
              {isHorizontalOnly ? 'Drag to turn.' : coarsePointer ? 'Drag to turn. Pinch to zoom.' : '. Scroll to zoom.'}
            </p>
          )} */}
          {availableOptions.length > 1 && (
            <div className="pubp-variants">
              <span className="pubp-variants__label" id="pubp-variant-label">
                {activeVariantObj?.label}
              </span>
              <div className="pubp-variants__row" role="radiogroup" aria-labelledby="pubp-variant-label">
                {availableOptions.map((v) => {
                  const checked = (activeVariantObj?.id || availableOptions[0]?.id) === v.id;
                  const img = v.customImage || v.thumbnail || v.image;
                  // Colour finishes show their colour; separate models show their picture.
                  const fill = !img || v.isColorSwatch ? { background: v.hex || '#1c1b18' } : { backgroundImage: `url("${img}")` };
                  return (
                    <button
                      key={v.id}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      aria-label={v.label}
                      title={v.label}
                      className="pubp-swatch"
                      onClick={() => {
                        handleSelectVariant(v.id);
                        if (v.isColorSwatch && pmvRef.current) applyVariantColor(pmvRef.current, v.hex || '');
                      }}
                    >
                      <span className="pubp-swatch__fill" style={fill} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {showArEntry && (
            <div className="pubp-ctas">
              {viewerModes.arView && (
                <button type="button" className="pubp-cta" onClick={handleLaunchAR} disabled={modelLoadingStage !== 'ready'}>
                  <Box size={22} strokeWidth={1.75} aria-hidden="true" />
                  View in your room
                </button>
              )}
              {viewerModes.virtualTryOn && (
                <button
                  type="button"
                  className={`pubp-cta${viewerModes.arView ? ' pubp-cta--secondary' : ''}`}
                  onClick={handleLaunchAR}
                  disabled={modelLoadingStage !== 'ready'}
                >
                  <Box size={22} strokeWidth={1.75} aria-hidden="true" />
                  Try it on
                </button>
              )}
            </div>
          )}
          <p className="pubp-footer">Powered by Super Major</p>
        </>
      )}

      {/* Review Drawer (Right Side) */}
      {isReviewDrawerOpen && (
        <aside
          style={{
            position: 'absolute',
            top: 'max(64px, env(safe-area-inset-top, 64px))',
            right: '16px',
            width: 'min(340px, calc(100vw - 32px))',
            maxHeight: 'calc(100vh - 90px)',
            background: 'rgba(255, 255, 255, 0.96)',
            backdropFilter: 'blur(16px)',
            borderRadius: '16px',
            boxShadow: '0 16px 48px rgba(0, 0, 0, 0.18)',
            border: '1px solid var(--line, rgba(0,0,0,0.08))',
            display: 'flex',
            flexDirection: 'column',
            zIndex: 30,
            overflow: 'hidden',
          }}
        >
          {/* Drawer Header */}
          <div
            style={{
              padding: '14px 16px',
              borderBottom: '1px solid var(--line, rgba(0,0,0,0.08))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <MessageSquareIcon size={16} />
              <span style={{ fontWeight: 600, fontSize: '13px', color: '#1c1b18' }}>
                Review Comments ({comments.length})
              </span>
            </div>
            <button
              style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--ink-3, #999)' }}
              onClick={() => setIsReviewDrawerOpen(false)}
            >
              <CloseIcon size={15} />
            </button>
          </div>

          {/* Comments List */}
          <div style={{ padding: '12px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {comments.length === 0 ? (
              <div style={{ padding: '24px 12px', textAlign: 'center', color: '#888', fontSize: '12px', lineHeight: '1.4' }}>
                No feedback pins yet. Click directly on the 3D model surface to drop an annotation!
              </div>
            ) : (
              comments.map((c, idx) => {
                const isSelected = selectedCommentId === c.id;
                const statusColor = c.status === 'approved' ? '#3E8B45' : c.status === 'changes_requested' ? '#C33C2C' : '#2C55E8';
                return (
                  <div
                    key={c.id}
                    style={{
                      padding: '10px',
                      borderRadius: '10px',
                      border: isSelected ? '1.5px solid #2C55E8' : '1px solid rgba(0,0,0,0.08)',
                      background: c.resolved ? 'rgba(0,0,0,0.02)' : '#fff',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      cursor: 'pointer',
                    }}
                    onClick={() => handleFocusComment(c)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span
                          style={{
                            width: '18px',
                            height: '18px',
                            borderRadius: '50%',
                            background: statusColor,
                            color: '#fff',
                            fontSize: '9px',
                            fontWeight: 700,
                            display: 'grid',
                            placeItems: 'center',
                          }}
                        >
                          {idx + 1}
                        </span>
                        <span style={{ fontSize: '12px', fontWeight: 600, color: '#1c1b18' }}>{c.author}</span>
                      </div>
                      <span style={{ fontSize: '10px', color: '#888' }}>{c.createdAt}</span>
                    </div>

                    <div style={{ fontSize: '12px', color: c.resolved ? '#888' : '#333', lineHeight: '1.35' }}>
                      {c.text}
                    </div>

                    {/* Replies */}
                    {c.replies && c.replies.length > 0 && (
                      <div style={{ paddingLeft: '8px', borderLeft: '2px solid #e0e0e0', marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {c.replies.map((r) => (
                          <div key={r.id} style={{ fontSize: '11px', color: '#555' }}>
                            <strong>{r.author}:</strong> {r.text}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Footer: Resolve checkbox & Reply input */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '4px', paddingTop: '4px', borderTop: '1px solid rgba(0,0,0,0.05)' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', cursor: 'pointer', color: '#666' }}>
                        <input
                          type="checkbox"
                          checked={c.resolved}
                          onChange={() => handleToggleResolveComment(c.id)}
                        />
                        Resolved
                      </label>

                      {isSelected && (
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <input
                            type="text"
                            placeholder="Reply..."
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleAddReply(c.id);
                            }}
                            style={{
                              fontSize: '11px',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              border: '1px solid #ccc',
                              width: '110px',
                            }}
                          />
                          <button
                            className="btn btn-sec"
                            style={{ height: '20px', fontSize: '10px', padding: '0 6px' }}
                            onClick={() => handleAddReply(c.id)}
                          >
                            Post
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* New Comment Pin Popover Modal */}
      {activeCommentModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.4)',
            backdropFilter: 'blur(4px)',
            zIndex: 9999,
            display: 'grid',
            placeItems: 'center',
          }}
          onClick={() => setActiveCommentModal({ isOpen: false, position: '', normal: '' })}
        >
          <div
            style={{
              width: '90%',
              maxWidth: '380px',
              background: '#ffffff',
              borderRadius: '14px',
              padding: '18px',
              boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
              border: '1px solid var(--line, rgba(0,0,0,0.1))',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <MessageSquareIcon size={16} />
                <span style={{ fontWeight: 600, fontSize: '14px', color: '#1c1b18' }}>Add Comment</span>
              </div>
              <button
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#888' }}
                onClick={() => setActiveCommentModal({ isOpen: false, position: '', normal: '' })}
              >
                <CloseIcon size={15} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#555', marginBottom: '4px' }}>
                  Your Name / Role:
                </label>
                <input
                  type="text"
                  value={newCommentAuthor}
                  onChange={(e) => setNewCommentAuthor(e.target.value)}
                  placeholder="e.g. Lead Designer or Client"
                  style={{
                    width: '100%',
                    padding: '6px 10px',
                    borderRadius: '6px',
                    border: '1px solid #ccc',
                    fontSize: '12px',
                    outline: 'none',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#555', marginBottom: '4px' }}>
                  Status:
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    style={{
                      flex: 1,
                      padding: '6px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 600,
                      border: newCommentStatus === 'comment' ? '2px solid #2C55E8' : '1px solid #ddd',
                      background: newCommentStatus === 'comment' ? 'rgba(44,85,232,0.1)' : '#fff',
                      color: newCommentStatus === 'comment' ? '#2C55E8' : '#666',
                      cursor: 'pointer',
                    }}
                    onClick={() => setNewCommentStatus('comment')}
                  >
                    Note / Question
                  </button>
                  <button
                    type="button"
                    style={{
                      flex: 1,
                      padding: '6px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 600,
                      border: newCommentStatus === 'approved' ? '2px solid #3E8B45' : '1px solid #ddd',
                      background: newCommentStatus === 'approved' ? 'rgba(62,139,69,0.1)' : '#fff',
                      color: newCommentStatus === 'approved' ? '#3E8B45' : '#666',
                      cursor: 'pointer',
                    }}
                    onClick={() => setNewCommentStatus('approved')}
                  >
                    Approved
                  </button>
                  <button
                    type="button"
                    style={{
                      flex: 1,
                      padding: '6px',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontWeight: 600,
                      border: newCommentStatus === 'changes_requested' ? '2px solid #C33C2C' : '1px solid #ddd',
                      background: newCommentStatus === 'changes_requested' ? 'rgba(195,60,44,0.1)' : '#fff',
                      color: newCommentStatus === 'changes_requested' ? '#C33C2C' : '#666',
                      cursor: 'pointer',
                    }}
                    onClick={() => setNewCommentStatus('changes_requested')}
                  >
                    Change Needed
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: '#555', marginBottom: '4px' }}>
                  Comments &amp; Annotation:
                </label>
                <textarea
                  rows={3}
                  value={newCommentText}
                  onChange={(e) => setNewCommentText(e.target.value)}
                  placeholder="Give your Feedback..."
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: '6px',
                    border: '1px solid #ccc',
                    fontSize: '12px',
                    outline: 'none',
                    resize: 'none',
                    fontFamily: 'inherit',
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                <button
                  className="btn btn-pri"
                  style={{ flex: 1, height: '32px', fontSize: '12px' }}
                  onClick={handleAddComment}
                >
                  Comment
                </button>
                <button
                  className="btn btn-sec"
                  style={{ height: '32px', fontSize: '12px' }}
                  onClick={() => setActiveCommentModal({ isOpen: false, position: '', normal: '' })}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Share Modal */}
      {showShareModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.45)',
            backdropFilter: 'blur(6px)',
            zIndex: 9999,
            display: 'grid',
            placeItems: 'center',
          }}
          onClick={() => setShowShareModal(false)}
        >
          <div
            style={{
              width: '90%',
              maxWidth: '460px',
              maxHeight: 'min(640px, calc(100vh - 32px))',
              overflowY: 'auto',
              background: '#ffffff',
              borderRadius: '16px',
              padding: '22px 18px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.2)',
              border: '1px solid var(--line, rgba(0,0,0,0.08))',
              boxSizing: 'border-box',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#1c1b18' }}>Share 3D Model</h3>
              <button
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--ink-3, #999)' }}
                onClick={() => setShowShareModal(false)}
              >
                <CloseIcon size={16} />
              </button>
            </div>

            {/* Publication Status Note */}
            {/* {publishedProject?.publishStatus === 'uploading' || publishedProject?.publishStatus === 'local' ? (
              <div
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1d4ed8',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  marginBottom: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>⏳ Uploading for sharing… Public users will have access as soon as cloud upload completes.</span>
              </div>
            ) : publishedProject?.publishStatus === 'failed' ? (
              <div
                style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  marginBottom: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>⚠ Cloud sharing upload failed. Currently viewable only on this device. Retry in editor.</span>
              </div>
            ) : (
              <div
                style={{
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  color: '#15803d',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  fontSize: '12px',
                  marginBottom: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>✓ Live</span>
              </div>
            )} */}

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--ink-2, #6b6860)', marginBottom: '6px' }}>
                Link:
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  readOnly
                  value={publicUrl}
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--line, rgba(0,0,0,0.12))',
                    fontSize: '12px',
                    background: '#f8f7f5',
                  }}
                />
                <button
                  className="btn btn-sec"
                  onClick={async () => {
                    await copyToClipboard(publicUrl);
                    showToast('Link copied to clipboard');
                  }}
                >
                  <CopyIcon size={14} />
                  Copy
                </button>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 600, color: 'var(--ink-2, #6b6860)', marginBottom: '6px' }}>
                Embed Code:
              </label>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  readOnly
                  value={embedCode}
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--line, rgba(0,0,0,0.12))',
                    fontSize: '12px',
                    fontFamily: 'Space Mono, monospace',
                    background: '#f8f7f5',
                  }}
                />
                <button
                  className="btn btn-sec"
                  onClick={async () => {
                    await copyToClipboard(embedCode);
                    showToast('Embed snippet copied');
                  }}
                >
                  <CopyIcon size={14} />
                  Copy
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* View in AR Project QR Modal */}
      {showArModal && !isArViewMode && (
        <div className="pubp-sheet-backdrop" onClick={() => setShowArModal(false)}>
          <div
            className="pubp-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pubp-sheet-title"
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="pubp-sheet__close" onClick={() => setShowArModal(false)} aria-label="Close" title="Close">
              <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>

            <h2 id="pubp-sheet-title" className="pubp-sheet__title">
              {arQuickClosed ? 'AR closed straight away' : arLaunchFailed ? "AR didn't open" : 'View in AR'}
            </h2>
            <p className="pubp-sheet__text">
              {arQuickClosed
                ? 'The AR viewer closed before showing the model. Update Google Play Services for AR and try again.'
                : arLaunchFailed
                ? "The AR viewer didn't open. Install or update Google Play Services for AR and try again."
                : browserHelp.isMobile
                ? browserHelp.message
                : 'To View in AR, Use Mobile to Scan QR code'}
            </p>
            {browserHelp.isMobile && (
              <div className="pubp-sheet__actions">
                {arLaunchFailed && !arQuickClosed && !sceneViewerFile && (
                  <button
                    type="button"
                    className="pubp-sheet__btn pubp-sheet__btn--primary"
                    onClick={() => {
                      setShowArModal(false);
                      handleLaunchAR();
                    }}
                  >
                    Try again
                  </button>
                )}
                <button
                  type="button"
                  className={`pubp-sheet__btn ${arLaunchFailed || arQuickClosed ? 'pubp-sheet__btn--secondary' : 'pubp-sheet__btn--primary'}`}
                  onClick={async () => {
                    await copyToClipboard(projectArUrl);
                    setCopiedArLink(true);
                    showToast(browserHelp.recommended ? `Link copied. Paste it in ${browserHelp.recommended}.` : 'Link copied');
                    setTimeout(() => setCopiedArLink(false), 2500);
                  }}
                >
                  {copiedArLink ? 'Copied ✓' : 'Copy link'}
                </button>
                {browserHelp.platform === 'android' && browserHelp.needsDifferentBrowser && getOpenInChromeUrl(projectArUrl) && (
                  <a className="pubp-sheet__btn pubp-sheet__btn--secondary" href={getOpenInChromeUrl(projectArUrl) as string}>
                    Open in Chrome
                  </a>
                )}
              </div>
            )}

            {publishedProject?.publishStatus === 'uploading' && (
              <div className="pubp-sheet__note">
                Uploading to cloud storage… AR will become viewable on other mobile devices once upload finishes.
              </div>
            )}
            {publishedProject?.publishStatus === 'failed' && (
              <div className="pubp-sheet__note pubp-sheet__note--warn">
                ⚠ Sharing upload failed. Only accessible locally on this device until retried.
              </div>
            )}

            {/* Centered QR Box: pointless on a phone, which can't scan its own screen */}
            {!browserHelp.isMobile && (
              <div className="pubp-sheet__qr">
                <QRCodeSVG
                  id="project-ar-qrcode"
                  value={projectArUrl}
                  size={Math.min(220, typeof window !== 'undefined' ? window.innerWidth - 80 : 220)}
                  style={{ width: '100%', maxWidth: '220px', height: 'auto', maxHeight: '35vh' }}
                  level="M"
                  includeMargin={false}
                />
              </div>
            )}

            {/* Project Label & Scope */}
            <div className="pubp-sheet__project">
              <div className="pubp-sheet__label">Project</div>
              <div className="pubp-sheet__name">{targetProjectName}</div>
            </div>

            {/* Project AR URL preview */}
            {/* <div
              style={{
                width: '100%',
                padding: '8px 12px',
                background: '#f5f4f0',
                borderRadius: '8px',
                fontSize: '11.5px',
                fontFamily: 'Space Mono, monospace',
                color: '#555',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                marginBottom: '18px',
                border: '1px solid rgba(0,0,0,0.06)',
              }}
              title={projectArUrl}
            >
              {projectArUrl}
            </div> */}

            {/* Action Buttons Row: Copy Link & Download QR */}
            {/* <div style={{ width: '100%', display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <button
                className="btn btn-sec"
                style={{
                  flex: 1,
                  height: '38px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  borderRadius: '10px',
                }}
                onClick={async () => {
                  await copyToClipboard(projectArUrl);
                  setCopiedArLink(true);
                  showToast('Project AR link copied to clipboard');
                  setTimeout(() => setCopiedArLink(false), 2500);
                }}
              >
                <CopyIcon size={14} />
                <span>{copiedArLink ? 'Copied ✓' : 'Copy Link'}</span>
              </button>

              <button
                className="btn btn-sec"
                style={{
                  flex: 1,
                  height: '38px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  borderRadius: '10px',
                }}
                onClick={handleDownloadQr}
              >
                <span>Download QR</span>
              </button>
            </div> */}

          </div>
        </div>
      )}
    </div>
  );
};
