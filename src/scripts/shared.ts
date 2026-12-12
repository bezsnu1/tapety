declare global {
  interface Window {
    whToast?: (msg: string) => void;
    adsbygoogle?: unknown[];
  }
}

export const SAVED_KEY = 'wh_saved_wallpapers_v1';
export const RECENT_KEY = 'wh_recent_wallpapers_v1';
export const FOLDERS_KEY = 'wh_saved_folders_v1';
export const THEME_KEY = 'wh_theme_v1';

export interface SearchIndexItem {
  slug: string;
  title: string;
  description?: string;
  category: string;
  tags?: string[];
  orientation: 'landscape' | 'portrait' | 'square' | string;
  width: number;
  height: number;
  color: string;
  family?: string;
  thumb: string;
  dl?: string;
  tier?: string;
}

export interface DiscoverDownload {
  label: string;
  width: number;
  height: number;
  file: string;
}

export interface DiscoverFeedItem {
  id: string;
  title: string;
  url: string;
  thumb: string;
  color: string;
  palette?: string[];
  colorFamily?: string;
  preview?: string;
  width: number;
  height: number;
  orientation: 'landscape' | 'portrait' | 'square' | string;
  category: string;
  categoryLabel: string;
  tier: string;
  tags: string[];
  collections?: string[];
  added: string;
  downloads: DiscoverDownload[];
  /** preview.avif URL and its long side in px (used instead of a JPG when sharp enough) */
  previewAvif?: string;
  previewLong?: number;
  /** Flat code art queued for retirement (docs/RETIRE_QUEUE.md): shown after everything else. */
  flat?: boolean;
  code?: boolean;
  /** Months (1–12) in which the picture is in season. */
  months?: number[];
  /** Widths of smaller hero-<w>.avif files next to previewAvif, ascending. */
  heroes?: number[];
}

export function escHtml(s: unknown): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function safeHex(c: unknown, fallback = '#181818'): string {
  const s = String(c || '');
  return /^#[0-9a-f]{6}$/i.test(s) ? s : fallback;
}

export function readStringList(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export type HitEvent = 'download' | 'save';

export function trackHit(slug: string, event: HitEvent, variant = ''): void {
  try {
    if (!slug || !/^[a-z0-9-]{2,120}$/.test(slug)) return;
    const cleanVariant = variant.trim().slice(0, 40);
    const payload = cleanVariant ? JSON.stringify({ slug, event, variant: cleanVariant }) : JSON.stringify({ slug, event });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const ok = navigator.sendBeacon('/api/hit', new Blob([payload], { type: 'application/json' }));
      if (ok) return;
    }
    if (typeof fetch === 'function') {
      void fetch('/api/hit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
        credentials: 'omit',
      }).catch(() => {});
    }
  } catch {}
}
