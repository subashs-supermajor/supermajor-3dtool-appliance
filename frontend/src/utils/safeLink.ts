// Links people type into a project (hotspot buttons) are opened by shoppers, so
// only kinds that can't run code are allowed. Mirrored in backend/publishRules.js.
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const BARE_DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#]|$)/i;

/** The address to open, or undefined when the link is empty or not allowed. */
export function safeLink(link?: string | null): string | undefined {
  const text = (link || '').trim();
  if (!text || text === '#') return undefined;
  // "shop.com/chair" means the website, not a page of this one.
  if (BARE_DOMAIN.test(text)) return `https://${text}`;
  try {
    return LINK_PROTOCOLS.has(new URL(text, 'https://relative.invalid').protocol) ? text : undefined;
  } catch {
    return undefined;
  }
}

/** Props for a hotspot button's <a>. */
export const hotspotLinkProps = (link?: string | null): { href: string; target: string; rel: string } => {
  const href = safeLink(link);
  return { href: href || '#', target: href && /^(https?:)?\/\//i.test(href) ? '_blank' : '_self', rel: 'noopener noreferrer' };
};
