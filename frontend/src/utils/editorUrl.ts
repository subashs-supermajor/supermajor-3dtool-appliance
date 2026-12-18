/**
 * Readable editor addresses: /projects/editor/<project-name>/<model-name>
 * instead of /projects?mode=editor&projectId=p1797...&modelId=m1797...
 *
 * Names are not unique, so when two projects (or two models of one project)
 * make the same slug, the later one gets -2, -3, … in a fixed order (by id), so
 * the same address always points at the same item. An id in place of a name
 * also works, which keeps old links and bookmarks opening.
 */

interface NamedModel {
  id: string;
  name?: string;
}
interface NamedProject {
  id: string;
  name?: string;
  models?: NamedModel[];
}

/**
 * Letters and digits of any language stay (the browser shows them readably);
 * accents on Latin letters are dropped (café → cafe); everything else becomes a dash.
 */
export const slugify = (text: string | undefined | null): string =>
  (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/\.(glb|gltf)$/i, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** Slug for each item, unique within the list. Items without a usable name use their id. */
function uniqueSlugs(items: { id: string; name?: string }[], fallback: string): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Map<string, number>();
  for (const item of [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const base = slugify(item.name) || slugify(item.id) || fallback;
    const n = (used.get(base) || 0) + 1;
    used.set(base, n);
    result.set(item.id, n === 1 ? base : `${base}-${n}`);
  }
  return result;
}

/** The editor address for a model, or null when the project or model is not in the list. */
export function editorPath(projects: NamedProject[], projectId: string, modelId: string): string | null {
  const project = projects.find((p) => p.id === projectId);
  if (!project) return null;
  const models = project.models || [];
  if (!models.some((m) => m.id === modelId)) return null;
  const projectSlug = uniqueSlugs(projects, 'project').get(projectId);
  const modelSlug = uniqueSlugs(models, 'model').get(modelId);
  if (!projectSlug || !modelSlug) return null;
  return `/projects/editor/${projectSlug}/${modelSlug}`;
}

/** The editor address, or the long id-based one when there is no name to use. */
export function editorUrl(projects: NamedProject[], projectId: string, modelId: string): string {
  return (
    editorPath(projects, projectId, modelId) ||
    `/projects?mode=editor&projectId=${encodeURIComponent(projectId)}&modelId=${encodeURIComponent(modelId)}`
  );
}

/** Splits what follows /projects/ ("editor/<project>/<model>") into its two names. */
export function parseEditorSplat(splat: string | undefined): { projectSlug: string; modelSlug: string } | null {
  if (!splat) return null;
  const parts = splat.split('/').filter(Boolean);
  if (parts.length !== 3 || parts[0] !== 'editor') return null;
  try {
    return { projectSlug: decodeURIComponent(parts[1]), modelSlug: decodeURIComponent(parts[2]) };
  } catch {
    return null;
  }
}

/**
 * Names an item had before, so an address saved before a rename (or before the
 * numbers of same-named items shifted) still opens it.
 */
export interface EditorAliases {
  projects: Record<string, string>; // old project slug → project id
  models: Record<string, Record<string, string>>; // project id → old model slug → model id
}

export const emptyAliases = (): EditorAliases => ({ projects: {}, models: {} });

/** `previous` plus every current name, minus anything whose project or model no longer exists. */
export function buildAliases(projects: NamedProject[], previous: EditorAliases = emptyAliases()): EditorAliases {
  const next = emptyAliases();
  const projectIds = new Set(projects.map((p) => p.id));
  for (const [slug, id] of Object.entries(previous.projects)) if (projectIds.has(id)) next.projects[slug] = id;
  const projectSlugs = uniqueSlugs(projects, 'project');
  for (const p of projects) {
    next.projects[projectSlugs.get(p.id)!] = p.id;
    const models = p.models || [];
    const modelIds = new Set(models.map((m) => m.id));
    const kept: Record<string, string> = {};
    for (const [slug, id] of Object.entries(previous.models[p.id] || {})) if (modelIds.has(id)) kept[slug] = id;
    const modelSlugs = uniqueSlugs(models, 'model');
    for (const m of models) kept[modelSlugs.get(m.id)!] = m.id;
    next.models[p.id] = kept;
  }
  return next;
}

/** The project and model ids an editor address points at, or null when nothing matches. */
export function resolveEditorSlugs(
  projects: NamedProject[],
  projectSlug: string,
  modelSlug: string,
  aliases: EditorAliases = emptyAliases()
): { projectId: string; modelId: string } | null {
  const wantProject = projectSlug.toLowerCase();
  const wantModel = modelSlug.toLowerCase();
  const projectSlugs = uniqueSlugs(projects, 'project');
  const project =
    projects.find((p) => projectSlugs.get(p.id) === wantProject) ||
    projects.find((p) => p.id.toLowerCase() === wantProject) ||
    projects.find((p) => p.id === aliases.projects[wantProject]);
  if (!project) return null;
  const models = project.models || [];
  const modelSlugs = uniqueSlugs(models, 'model');
  const model =
    models.find((m) => modelSlugs.get(m.id) === wantModel) ||
    models.find((m) => m.id.toLowerCase() === wantModel) ||
    models.find((m) => m.id === aliases.models[project.id]?.[wantModel]);
  if (!model) return null;
  return { projectId: project.id, modelId: model.id };
}

const ALIASES_KEY = 'sm_editor_aliases';

export function loadAliases(): EditorAliases {
  try {
    const raw = JSON.parse(localStorage.getItem(ALIASES_KEY) || 'null');
    if (raw && typeof raw === 'object' && raw.projects && raw.models) return raw as EditorAliases;
  } catch {
    /* unreadable: start again */
  }
  return emptyAliases();
}

/** Remembers the current names of every project and model; writes only when something changed. */
export function rememberEditorNames(projects: NamedProject[]): void {
  try {
    const previous = loadAliases();
    const next = buildAliases(projects, previous);
    const json = JSON.stringify(next);
    if (json !== JSON.stringify(previous)) localStorage.setItem(ALIASES_KEY, json);
  } catch {
    /* storage full or blocked: addresses still work by current name */
  }
}
