// Stage A frontend Rev3.2 — image reliability.
//
// Every DEFAULT picture of the website is now served by the website itself (public/), so a page never depends on a third-party
// image host for its built-in content: the hero posters and the About / gallery defaults are frames of the shop's own hero video,
// the logo fallback is the shop's existing scissors mark (public/favicon.svg), and team / product defaults are clearly generic
// placeholders (no stock photo is presented as an employee or a product).
//
// Pictures the OWNER provided (database rows, uploads) are never rewritten: they are shown as given, and only if one fails to load
// is it replaced - once - by the matching local picture. If that local picture is missing too, nothing more is tried (no loop):
// the element is marked data-image-state="missing" so the failure stays visible to tests and to the browser console.

export const LOCAL_IMAGES = Object.freeze({
  logo: '/favicon.svg',
  heroPosterDesktop: '/images/hero-poster-desktop.jpg',
  heroPosterMobile: '/images/hero-poster-mobile.jpg',
  about: '/images/about-default.jpg',
  gallery: Object.freeze(['/images/gallery-default-1.jpg', '/images/gallery-default-2.jpg', '/images/gallery-default-3.jpg']),
  galleryFallback: '/images/gallery-default-1.jpg',
  teamMember: '/images/placeholders/team-member.svg',
  product: '/images/placeholders/product.svg',
});

/** The owner's logo (unchanged address). Its local fallback is LOCAL_IMAGES.logo. */
export const OWNER_LOGO_URL = 'https://i.ibb.co/dwRQd4t0/logo.jpg';

/** The owner's picture when there is one (a non-empty string), otherwise the local default. An owner address is never changed. */
export const imageOr = (src, fallback) => (typeof src === 'string' && src.trim() !== '' ? src : fallback);

const absolute = (u, base) => { try { return new URL(String(u), base).href; } catch { return String(u); } };

/**
 * onError handler for <img>: replaces a picture that failed to load by `fallback`, at most once per failing address.
 * When the picture that failed IS the fallback (or there is no fallback), it stops and marks the element "missing".
 * Returns what it did: 'fallback' | 'missing' | 'ignored'.
 */
export function handleImageError(event, fallback) {
  const img = event && (event.currentTarget || event.target);
  if (!img || typeof img.setAttribute !== 'function') return 'ignored';
  const base = typeof window !== 'undefined' && window.location ? window.location.href : 'http://localhost/';
  const failed = absolute(img.getAttribute('src') || img.currentSrc || img.src || '', base);
  if (!fallback || failed === absolute(fallback, base)) {
    img.setAttribute('data-image-state', 'missing');
    return 'missing';
  }
  img.setAttribute('data-image-state', 'fallback');
  img.setAttribute('data-image-original', failed);
  img.setAttribute('src', fallback);
  return 'fallback';
}

/** The same for a picture that has no further fallback (e.g. a local poster shown when the hero video cannot play). */
export const markImageMissing = (event) => handleImageError(event, null);
