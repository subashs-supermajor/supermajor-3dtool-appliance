import type { ArPlacement, SceneConfig } from '../types';

/**
 * What a model is (a fridge, an AC, a sofa...) and the one place it can go in
 * AR. The type is worked out from the model's name; the AR panel can correct it.
 */
export interface ProductType {
  id: string;
  label: string;
  group: 'Appliances' | 'Furniture' | 'Lighting';
  placement: ArPlacement;
  /** Goes at the top of the wall, above head height. */
  high?: boolean;
  names: RegExp;
}

const FURNITURE_WORDS =
  'sofa|sofas|couch|loveseat|settee|recliner|chaise|divan|futon|chair|chairs|armchair|stool|stools|barstool|bench|ottoman|pouf|table|tables|desk|bed|beds|bunk|mattress|cot|crib|wardrobe|almirah|cupboard|closet|cabinet|dresser|drawer|drawers|sideboard|credenza|buffet|bookcase|bookshelf|shelf|shelves|shelving|rack|nightstand|console|vanity|trolley|stand|furniture|tv unit';

/** First match wins, so the more exact names come before the general ones. */
export const PRODUCT_TYPES: ProductType[] = [
  // "TV stand", "Microwave rack": the furniture, not what goes on it.
  { id: 'furniture', label: 'Furniture', group: 'Furniture', placement: 'Floor', names: /^(?!.*\b(with|wall|floor|free) )(?!.*\b(fan|lamp)\b).* (stand|trolley|rack|cabinet|table|desk|shelf)$/ },

  { id: 'exhaust-fan', label: 'Exhaust fan', group: 'Appliances', placement: 'Wall', high: true, names: /\b(exhaust|ventilation|extractor) fan\b/ },
  { id: 'floor-fan', label: 'Pedestal / tower fan', group: 'Appliances', placement: 'Floor', names: /\b(pedestal|tower|stand|standing|floor) fan\b|\bfan with stand\b/ },
  { id: 'table-fan', label: 'Table fan', group: 'Appliances', placement: 'Table', names: /\b(table|desk|desktop) fan\b/ },
  { id: 'wall-fan', label: 'Wall fan', group: 'Appliances', placement: 'Wall', high: true, names: /\bwall (mounted |mount )?fan\b/ },

  { id: 'ceiling-light', label: 'Ceiling light / chandelier', group: 'Lighting', placement: 'Ceiling', names: /\b(chandelier|pendant|downlights?|(ceiling|hanging) (light|lamp))\b/ },
  { id: 'wall-light', label: 'Wall light', group: 'Lighting', placement: 'Wall', names: /\b(sconce|wall (light|lamp))\b/ },
  { id: 'floor-lamp', label: 'Floor lamp', group: 'Lighting', placement: 'Floor', names: /\b(floor|standing) lamp\b/ },
  { id: 'table-lamp', label: 'Table lamp', group: 'Lighting', placement: 'Table', names: /\blamp\b/ },

  { id: 'ceiling-ac', label: 'Ceiling AC (cassette)', group: 'Appliances', placement: 'Ceiling', names: /\bcassette\b|\bceiling (ac|air ?con(ditioner)?)\b/ },
  { id: 'floor-ac', label: 'Portable / tower AC', group: 'Appliances', placement: 'Floor', names: /\b(portable|tower|floor standing) (ac|air ?con(ditioner)?)\b/ },
  { id: 'window-ac', label: 'Window AC', group: 'Appliances', placement: 'Wall', names: /\bwindow (ac|air ?con(ditioner)?)\b/ },
  { id: 'ac', label: 'AC (split)', group: 'Appliances', placement: 'Wall', high: true, names: /\b(ac|a c|air ?con|air ?conditioner|air ?conditioning)\b/ },
  { id: 'air-cooler', label: 'Air cooler', group: 'Appliances', placement: 'Floor', names: /\b(air|desert|room) ?cooler\b/ },
  { id: 'air-purifier', label: 'Air purifier', group: 'Appliances', placement: 'Floor', names: /\bair ?purifier\b/ },
  { id: 'room-heater', label: 'Room heater', group: 'Appliances', placement: 'Floor', names: /\b(room|space|oil|fan) heater\b/ },

  { id: 'fridge', label: 'Fridge / freezer', group: 'Appliances', placement: 'Floor', names: /\b(fridge|refrigerator|freezer|(wine|beverage|bottle) cooler)\b/ },
  { id: 'dishwasher', label: 'Dishwasher', group: 'Appliances', placement: 'Floor', names: /\bdish ?washer\b/ },
  { id: 'washing-machine', label: 'Washing machine / dryer', group: 'Appliances', placement: 'Floor', names: /\b(washing ?machine|washer|(tumble|clothes|laundry|washer) dryer|front load(er)?|top load(er)?)\b/ },
  { id: 'chimney', label: 'Kitchen chimney / hood', group: 'Appliances', placement: 'Wall', names: /\b(chimney|(cooker|range|kitchen|extractor) hood)\b/ },
  { id: 'water-heater', label: 'Water heater / geyser', group: 'Appliances', placement: 'Wall', names: /\b(geyser|water ?heater|boiler)\b/ },
  { id: 'water-purifier', label: 'Water purifier', group: 'Appliances', placement: 'Wall', names: /\b(water ?(purifier|filter)|ro purifier)\b/ },
  {
    id: 'small-appliance', label: 'Small appliance (microwave, mixer, kettle…)', group: 'Appliances', placement: 'Table',
    names: /\b(microwave|toaster|kettle|mixer|blender|juicer|grinder|food processor|(coffee|espresso) (maker|machine)|air ?fryer|otg|(rice|pressure|slow) cooker|induction|hob|cooktop|gas stove|(steam|clothes|dry|electric) iron|iron box|table ?top|counter ?top)\b/,
  },
  { id: 'cooker', label: 'Cooker / oven', group: 'Appliances', placement: 'Floor', names: /\b(oven|cooking range|gas range|cooker|stove)\b/ },

  { id: 'furniture', label: 'Furniture', group: 'Furniture', placement: 'Floor', names: new RegExp(`\\b(${FURNITURE_WORDS})\\b`) },
  { id: 'tv', label: 'TV', group: 'Appliances', placement: 'Wall', names: /\b(tv|television)\b/ },
  { id: 'ceiling-fan', label: 'Ceiling fan', group: 'Appliances', placement: 'Ceiling', names: /\bfan\b/ },
];

/** "Any other product": the place is chosen by hand. */
export const OTHER_TYPE = 'other';

const readable = (name?: string) =>
  (name || '')
    .replace(/\.(glb|gltf)$/i, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/( (v?\d+|final|new|copy))+$/, '')
    .trim();

/** The type a name stands for ("Split_AC_1.5T" is an AC), or null. */
export const detectProductType = (name?: string): ProductType | null => {
  const words = readable(name);
  if (!words) return null;
  // A ceiling fan is a fan whatever else the name says.
  if (/\bceiling fan\b/.test(words)) return PRODUCT_TYPES.find((t) => t.id === 'ceiling-fan')!;
  return PRODUCT_TYPES.find((t) => t.names.test(words)) || null;
};

// Names a part only has when the whole model is that product. A fridge has
// shelves, drawers and a fan of its own, so those say nothing.
const WHOLE_PRODUCT =
  /\b(fridge|refrigerator|freezer|washing ?machine|dish ?washer|air ?conditioner|split ac|ceiling fan|chandelier|chimney|geyser|water ?heater|television|microwave|air ?(cooler|purifier|fryer)|sofa|couch|armchair|chair|wardrobe|mattress)\b/;

/** The type named by the parts inside the 3D file, when they all agree. */
export const detectProductTypeFromParts = (parts: string[]): ProductType | null => {
  const found = new Set(parts.filter((p) => WHOLE_PRODUCT.test(readable(p))).map((p) => detectProductType(p)));
  return found.size === 1 ? [...found][0] : null;
};

type ArConfig = Partial<Pick<SceneConfig, 'ar' | 'variants'>> | null | undefined;

/**
 * The model's type: the one chosen in the AR panel, else from its name, its
 * file's name, the names of its parts, then the project's name. Null when
 * none of them says what it is.
 */
export const productTypeOf = (cfg: ArConfig, modelName?: string, projectName?: string): ProductType | null => {
  const byId = (id?: string) => PRODUCT_TYPES.find((t) => t.id === id) || null;
  if (cfg?.ar?.productType === OTHER_TYPE) return null;
  return (
    byId(cfg?.ar?.productType) ||
    detectProductType(modelName) ||
    detectProductType(cfg?.variants?.[0]?.fileName) ||
    byId(cfg?.ar?.partsType) ||
    // The weakest sign: it never overrules a place somebody chose.
    ((cfg?.ar?.placement || 'Floor') === 'Floor' ? detectProductType(projectName) : null)
  );
};

/** The only surface the model may be placed on in AR. */
export const arPlacementOf = (cfg: ArConfig, modelName?: string, projectName?: string): ArPlacement =>
  productTypeOf(cfg, modelName, projectName)?.placement || cfg?.ar?.placement || 'Floor';
