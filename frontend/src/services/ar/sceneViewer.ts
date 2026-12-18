/** Links to the AR page (public/ar.html) and the model files it shows. */
import type { PublishedModel } from '../publishService';
import type { ArPlacement } from '../../types';

/**
 * Where the AR page (public/ar.html) is served over https. Chrome only runs AR
 * inside https pages (WebXR). An https site serves its own copy. On an S3
 * website host (plain http only) it is the same bucket's https address, where
 * the site build already put ar.html; the files bucket's CORS rules must allow
 * that origin. Elsewhere it is the model file's own https address (upload it
 * there with `npm run s3:ar-page`).
 */
const arPageOrigin = (fileUrl: string): string => {
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') return window.location.origin;
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const site = /^([^.]+)\.s3-website[.-]([a-z0-9-]+)\.amazonaws\.com$/i.exec(host);
  return site ? `https://${site[1]}.s3.${site[2]}.amazonaws.com` : new URL(fileUrl).origin;
};

/** One choice in the AR page's variant row. */
export interface ArPageVariant {
  id: string;
  label: string;
  /** https address of this variant's own model file. */
  file: string;
  hex?: string;
  image?: string;
  /** Parts hidden or deleted in the editor; they are still in the file. */
  hidden?: string[];
}

export interface ArPageOptions {
  title?: string;
  /** Where the model goes; the floor when left out. */
  placement?: ArPlacement;
  /** Goes at the top of the wall (an AC). */
  high?: boolean;
  back?: string;
  size?: string;
  orbit?: string;
  variants?: ArPageVariant[];
  activeVariantId?: string;
}

const isHttps = (url?: string): url is string => /^https:\/\//i.test(url || '');

/**
 * The AR page for Android, with the model file and its settings. The variants
 * go after the # so a long list never makes the request address too long.
 */
export const buildArPageUrl = (fileUrl: string, opts: ArPageOptions = {}): string => {
  const page = new URL('/ar.html', arPageOrigin(fileUrl));
  page.searchParams.set('file', fileUrl);
  if (opts.title) page.searchParams.set('t', opts.title.slice(0, 120));
  if (opts.size) page.searchParams.set('d', opts.size);
  if (opts.orbit) page.searchParams.set('o', opts.orbit);
  if (opts.placement && opts.placement !== 'Floor') page.searchParams.set('s', opts.placement.toLowerCase());
  if (opts.high) page.searchParams.set('up', '1');
  if (opts.back) page.searchParams.set('back', opts.back);
  const variants = (opts.variants || []).filter((v) => isHttps(v.file)).slice(0, 30);
  if (variants.length) {
    const list = variants.map((v) => ({
      i: v.id,
      l: v.label.slice(0, 60),
      f: v.file,
      ...(v.hex ? { c: v.hex } : {}),
      ...(isHttps(v.image) ? { p: v.image } : {}),
      ...(v.hidden?.length ? { h: v.hidden } : {}),
    }));
    page.hash = new URLSearchParams({ a: opts.activeVariantId || '', v: JSON.stringify(list) }).toString();
  }
  return page.href;
};

/**
 * The AR-sized file for the selected variant, or null when the normal file
 * already fits Scene Viewer (then the usual launch is fine). A variant with its
 * own file but no AR copy returns null rather than the base copy, so AR never
 * shows the wrong variant.
 */
export const getArLiteUrl = (model: Pick<PublishedModel, 'assets'> | null | undefined, variantId?: string | null): string | null => {
  if (!model) return null;
  const { variants, ar, arVariants } = model.assets;
  if (variantId && variants?.[variantId]) return arVariants?.[variantId]?.url || null;
  return ar?.url || null;
};
