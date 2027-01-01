import { ARENA_ORDER, getArenaCard } from './arenaCatalog';

const MENU_BG_URL = '/menu-background.webp';

// Keep decoded Image references alive so the browser keeps bitmaps warm in memory
const cachedImages = new Map<string, HTMLImageElement>();
let preloadPromise: Promise<void> | null = null;

function loadAndDecode(url: string): Promise<void> {
  if (cachedImages.has(url)) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    cachedImages.set(url, img);

    const done = () => resolve();
    if (typeof img.decode === 'function') {
      img.decode().then(done, () => {
        if (img.complete) done();
        else {
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        }
      });
    } else if (img.complete) {
      done();
    } else {
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    }
  });
}

export function getUiAssetUrls(): string[] {
  return [MENU_BG_URL, ...ARENA_ORDER.map((id) => getArenaCard(id).imageUrl)];
}

/**
 * Preloads and decodes the menu hero background and all arena preview images
 * in parallel during the initial loading screen, capped with a short timeout so
 * a slow connection never blocks entering the app.
 */
export function preloadUiAssets(timeoutMs = 3000): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (preloadPromise) return preloadPromise;

  const allLoaded = Promise.allSettled(getUiAssetUrls().map(loadAndDecode)).then(() => undefined);
  const cap = new Promise<void>((resolve) => {
    window.setTimeout(resolve, timeoutMs);
  });

  preloadPromise = Promise.race([allLoaded, cap]);
  return preloadPromise;
}
