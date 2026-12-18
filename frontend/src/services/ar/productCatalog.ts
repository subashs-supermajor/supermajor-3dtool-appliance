/**
 * Products for the end-user AR experience (/try/...).
 *
 * Real products come from published Super Major projects (model URL, variants
 * and the bounding-box dimensions the editor stores in `cfg.ar.dims`).
 * The sample catalogue below is only used for the demo routes, and every
 * sample is flagged `isSample` so the UI labels it "Demo".
 */
import type { PublishedProject } from '../publishService';
import { arPlacementOf } from '../../utils/productTypes';
import type { ClearanceSpec, FitProduct } from './fitCheck';
import { ProductDimensionsCm, isValidDimensions, metresToDimensions } from './dimensions';
import type { ProceduralModelKind } from './proceduralModels';

export type ProductKind = 'furniture' | 'appliance';

export interface ProductVariant {
  id: string;
  label: string;
  /** Swatch colour; also applied to the model's tintable material. */
  hex: string;
  /** Separate GLB for this variant, when the variant is a model swap rather than a tint. */
  src?: string;
  /** Material to tint. Omitted = model-viewer's single-material rule in applyVariantColor. */
  materialName?: string;
  /** Lighter copy of `src` for Android's AR viewer, when the full file is too heavy for it. */
  arSrc?: string;
}

export interface ARProduct extends FitProduct {
  id: string;
  kind: ProductKind;
  name: string;
  /** Eyebrow line on the preview, e.g. "Furniture: place in your room". */
  category: string;
  /** Products sharing a family are offered as fit alternatives for each other. */
  family?: string;
  dims: ProductDimensionsCm;
  /** 'spec' = from the product sheet; 'model' = measured from the 3D model's bounds. */
  dimsSource: 'spec' | 'model';
  clearance?: ClearanceSpec;
  variants: ProductVariant[];
  /** `arSrc`: lighter copy of `src` for Android's AR viewer, when the full file is too heavy for it. */
  model: { src?: string; arSrc?: string; procedural?: ProceduralModelKind };
  placement: 'floor' | 'wall';
  isSample: boolean;
}

export const CATEGORY_LABEL: Record<ProductKind, string> = {
  furniture: 'Furniture: place in your room',
  appliance: 'Appliances: check the fit',
};

const fridgeVariants: ProductVariant[] = [
  { id: 'steel', label: 'Steel', hex: '#B9BDC1', materialName: 'Body' },
  { id: 'black', label: 'Black', hex: '#2B2C2E', materialName: 'Body' },
  { id: 'white', label: 'White', hex: '#F3F3F1', materialName: 'Body' },
];

const fridgeClearance: ClearanceSpec = { sideCm: 1, topCm: 2, backCm: 2, doorSwingCm: 64 };

export const SAMPLE_PRODUCTS: ARProduct[] = [
  {
    id: 'arlo-lounge-chair',
    kind: 'furniture',
    name: 'Lounge Chair',
    category: CATEGORY_LABEL.furniture,
    dims: { width: 78, depth: 82, height: 74 },
    dimsSource: 'spec',
    variants: [
      { id: 'chalk', label: 'Chalk', hex: '#E8E3D7', materialName: 'Upholstery' },
      { id: 'sage', label: 'Sage', hex: '#8E9D8F', materialName: 'Upholstery' },
      { id: 'terracotta', label: 'Terracotta', hex: '#C2582B', materialName: 'Upholstery' },
    ],
    model: { procedural: 'lounge-chair' },
    placement: 'floor',
    isSample: true,
  },
  {
    id: 'coldline-two-door-fridge',
    kind: 'appliance',
    family: 'coldline',
    name: 'Coldline Two-Door Fridge',
    category: CATEGORY_LABEL.appliance,
    dims: { width: 60, depth: 66, height: 186 },
    dimsSource: 'spec',
    clearance: fridgeClearance,
    variants: fridgeVariants,
    model: { procedural: 'fridge-two-door' },
    placement: 'floor',
    isSample: true,
  },
  {
    id: 'coldline-compact-fridge',
    kind: 'appliance',
    family: 'coldline',
    name: 'Coldline Compact Fridge',
    category: CATEGORY_LABEL.appliance,
    dims: { width: 60, depth: 66, height: 176 },
    dimsSource: 'spec',
    clearance: fridgeClearance,
    variants: fridgeVariants,
    model: { procedural: 'fridge-two-door' },
    placement: 'floor',
    isSample: true,
  },
];

export const getSampleProduct = (id: string): ARProduct | null =>
  SAMPLE_PRODUCTS.find((p) => p.id === id) || null;

/** Same-family products, for "Show the 176 cm model" suggestions. */
export const getFamilyProducts = (product: ARProduct, catalogue: ARProduct[] = SAMPLE_PRODUCTS): ARProduct[] =>
  product.family ? catalogue.filter((p) => p.family === product.family) : [];

const APPLIANCE_WORDS = /fridge|refrigerat|freezer|oven|dishwasher|washer|washing|dryer|appliance|cooker|range|microwave/i;

export const inferProductKind = (...hints: Array<string | undefined>): ProductKind =>
  hints.some((h) => h && APPLIANCE_WORDS.test(h)) ? 'appliance' : 'furniture';

export interface PublishedProductOverrides {
  kind?: ProductKind | null;
  /** Spec-sheet dimensions, preferred over the model's bounding box. */
  dims?: ProductDimensionsCm | null;
  clearance?: ClearanceSpec;
}

/**
 * Adapt a published project to an AR product. Returns `dims: null` when the
 * project has no stored dimensions and none were supplied — the page then
 * reads them from the loaded model before allowing AR.
 */
export const productFromPublishedProject = (
  pub: PublishedProject,
  overrides: PublishedProductOverrides = {},
): (Omit<ARProduct, 'dims'> & { dims: ProductDimensionsCm | null }) | null => {
  const model = pub.models.find((m) => m.id === pub.defaultModelId) || pub.models.find((m) => m.isDefault) || pub.models[0];
  if (!model?.assets?.base?.url) return null;
  const cfg = model.cfg;
  const kind = overrides.kind || inferProductKind(pub.cat, pub.name, model.name);

  const variants: ProductVariant[] = (cfg?.variants || [])
    .filter((v) => v && v.id)
    .map((v) => ({
      id: v.id,
      label: v.label || 'Variant',
      hex: /^#?[0-9a-f]{6}$/i.test(v.hex || '') ? (v.hex.startsWith('#') ? v.hex : `#${v.hex}`) : '#CCCCCC',
      src: model.assets.variants?.[v.id]?.url || undefined,
      arSrc: model.assets.arVariants?.[v.id]?.url || undefined,
    }));

  const stored = cfg?.ar?.dims;
  const modelDims = stored && stored.x > 0 && stored.y > 0 && stored.z > 0 ? metresToDimensions(stored) : null;
  const specDims = isValidDimensions(overrides.dims) ? overrides.dims : null;

  return {
    id: pub.projectId,
    kind,
    name: pub.name || model.name,
    category: CATEGORY_LABEL[kind],
    dims: specDims || modelDims,
    dimsSource: specDims ? 'spec' : 'model',
    clearance: overrides.clearance,
    variants,
    model: { src: model.assets.base.url, arSrc: model.assets.ar?.url },
    placement: arPlacementOf(cfg, model.name, pub.name) === 'Wall' ? 'wall' : 'floor',
    isSample: false,
  };
};
