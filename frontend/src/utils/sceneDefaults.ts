/**
 * Recognising scene settings the user never changed, so the editor and the
 * published page can show the current default look for them instead.
 */
import type { SceneSettings } from '../types';

/**
 * Backgrounds never changed from the project default (#f4f3ef, or the older
 * #EDEDED). A colour picked in the Background panel is saved with
 * bgType 'solid' and is never the default, even when it is one of those
 * colours (#EDEDED is also one of the panel's swatches).
 */
export const isDefaultSceneBg = (bg?: string, bgType?: string) =>
  bgType !== 'solid' && (!bg || ['#F4F3EF', '#EDEDED'].includes(bg.toUpperCase()));

/** The previous default environment ("Studio soft") with its standard exposure and shadow. */
export const isOldDefaultLook = (sc?: Partial<SceneSettings>) =>
  !!sc &&
  sc.envId === 'studio-soft' &&
  (sc.exposure ?? 1) === 1 &&
  (sc.shadowIntensity ?? 1) === 1 &&
  (sc.softness ?? 0.9) === 0.9 &&
  sc.shadow !== false;

/** White studio backdrop: white, falling off softly toward the edges. */
export const STUDIO_BACKDROP = 'radial-gradient(130% 100% at 50% 38%, #ffffff 0%, #ffffff 52%, #f3f3f3 82%, #ebebeb 100%)';

/**
 * Exposure. The model renders at DEFAULT_EXPOSURE (2.00), but the panels show
 * exposure divided by EXPOSURE_DISPLAY_SCALE, so the default reads as 1.00.
 * Saved projects and published pages keep the real value.
 */
export const DEFAULT_EXPOSURE = 2;
export const EXPOSURE_DISPLAY_SCALE = 2;
/** Real exposure -> the number shown in the panels. */
export const toDisplayExposure = (exposure?: number) =>
  (typeof exposure === 'number' && !Number.isNaN(exposure) ? exposure : DEFAULT_EXPOSURE) / EXPOSURE_DISPLAY_SCALE;
/** Number chosen in the panels -> real exposure. */
export const fromDisplayExposure = (shown: number) => shown * EXPOSURE_DISPLAY_SCALE;

const CATEGORY_KEYWORDS: Array<{ category: string; pattern: RegExp }> = [
  { category: 'Eyewear', pattern: /\b(eyewear|glasses|sunglass\w*|goggle\w*|spectacle\w*|visor|frame)\b/i },
  { category: 'Watches', pattern: /\b(watch\w*|clock|timepiece|chronograph|smartwatch)\b/i },
  { category: 'Jewelry', pattern: /\b(ring|necklace|bracelet|earring\w*|pendant|jewel\w*|diamond|bangle|brooch)\b/i },
  { category: 'Handbags', pattern: /\b(bag|handbag\w*|tote|purse|backpack|clutch|luggage|wallet|satchel|pouch)\b/i },
  { category: 'Footwear', pattern: /\b(shoe\w*|sneaker\w*|boot\w*|heel\w*|sandal\w*|footwear|loafer\w*|slipper\w*|trainer\w*|nike)\b/i },
];

/** Infers a project category from an imported 3D model's name. */
export const inferCategoryFromModelName = (modelName: string, availableCategories: string[] = []): string => {
  const normalized = (modelName || '').replace(/[_-]+/g, ' ').trim();
  const lower = normalized.toLowerCase();

  for (const cat of availableCategories) {
    if (cat && cat !== 'Other' && lower.includes(cat.toLowerCase())) {
      return cat;
    }
  }

  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.pattern.test(normalized)) {
      if (availableCategories.length === 0 || availableCategories.includes(rule.category)) {
        return rule.category;
      }
    }
  }

  return availableCategories.includes('Other') || availableCategories.length === 0
    ? 'Other'
    : availableCategories[0];
};
