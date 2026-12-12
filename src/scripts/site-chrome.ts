import { pickRandomWallpaper, type RandomOrientation } from '../lib/random-wallpaper';
import { trackHit } from './shared';

interface WindowWithChrome extends Window {
  whToast?: (msg: string) => void;
}

interface SearchIndexEntry {
  slug: string;
  title: string;
  category: string;
  tags?: string[];
  orientation: string;
  width: number;
  height: number;
  thumb: string;
}

const win = window as WindowWithChrome;
const STORAGE_KEY = 'wh_saved_wallpapers_v1';
const toastEl = document.getElementById('wh-toast');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const hideToast = () => {
  if (!toastEl) return;
  if (toastTimer) clearTimeout(toastTimer);
  toastEl.classList.remove('is-visible');
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 180);
};

win.whToast = (msg: string) => {
  if (!toastEl || !msg) return;
  toastEl.textContent = msg;
  toastEl.hidden = false;
  toastEl.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 2100);
};

// Swipe-to-dismiss toast
if (toastEl) {
  let tx = 0;
  let ty = 0;
  toastEl.addEventListener('pointerdown', (e) => {
    tx = e.clientX;
    ty = e.clientY;
  });
  toastEl.addEventListener('pointerup', (e) => {
    if (Math.abs(e.clientX - tx) > 35 || e.clientY - ty > 20) hideToast();
  });
}

const readSaved = (): string[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const syncAllSavedUi = () => {
  const list = readSaved();
  const savedSet = new Set(list);
  const count = list.length;
  document.querySelectorAll<HTMLElement>('[data-saved-badge]').forEach((badge) => {
    badge.textContent = String(count);
    badge.hidden = count === 0;
  });
  document.querySelectorAll<HTMLElement>('[data-quick-save]').forEach((btn) => {
    const slug = btn.getAttribute('data-quick-save');
    const active = Boolean(slug && savedSet.has(slug));
    btn.classList.toggle('is-saved', active);
    btn.setAttribute('aria-pressed', String(active));
    if (btn.id === 'wh-qp-save') {
      const qpTitleText = qpTitle?.textContent?.trim();
      btn.textContent = active ? 'Saved ✓' : 'Save';
      btn.setAttribute(
        'aria-label',
        qpTitleText
          ? active
            ? `Remove ${qpTitleText} from saved`
            : `Save ${qpTitleText}`
          : active
            ? 'Remove from saved'
            : 'Save wallpaper',
      );
      return;
    }
    if (!btn.dataset.saveTitle) {
      const orig = btn.getAttribute('aria-label') || '';
      const stripped = orig.replace(/^(Save|Remove)\s+/i, '').replace(/\s+from saved$/i, '').trim();
      if (stripped && !/^wallpaper$/i.test(stripped)) btn.dataset.saveTitle = stripped;
    }
    const labelName = btn.dataset.saveTitle;
    btn.setAttribute(
      'aria-label',
      labelName ? (active ? `Remove ${labelName} from saved` : `Save ${labelName}`) : active ? 'Remove from saved' : 'Save wallpaper',
    );
  });
};

document.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-quick-save]');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  const slug = btn.getAttribute('data-quick-save');
  if (!slug) return;
  const list = readSaved();
  const wasSaved = list.includes(slug);
  const next = wasSaved ? list.filter((s) => s !== slug) : [slug, ...list];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    win.whToast?.('Could not update saved wallpapers');
    return;
  }
  syncAllSavedUi();
  if (!wasSaved) trackHit(slug, 'save');
  window.dispatchEvent(new Event('wh-saved-updated'));
  win.whToast?.(wasSaved ? 'Removed from saved' : 'Saved to bookmarks');
});

// Quick Preview Modal
const qpModal = document.getElementById('wh-qp-modal');
const qpImg = document.getElementById('wh-qp-img');
const qpTitle = document.getElementById('wh-qp-title');
const qpDim = document.getElementById('wh-qp-dim');
const qpOpen = document.getElementById('wh-qp-open');
const qpDl = document.getElementById('wh-qp-dl');
const qpSave = document.getElementById('wh-qp-save');
const qpRemix = document.getElementById('wh-qp-remix');

const qpClose = document.getElementById('wh-qp-close');
let qpLastFocused: HTMLElement | null = null;

const closeQp = (restoreFocus = true) => {
  if (!qpModal || qpModal.hidden) return;
  qpModal.hidden = true;
  document.body.style.overflow = '';
  if (restoreFocus && qpLastFocused && typeof qpLastFocused.focus === 'function') qpLastFocused.focus();
  qpLastFocused = null;
};
qpClose?.addEventListener('click', () => closeQp(true));
qpDl?.addEventListener('click', () => {
  const slug = qpDl.dataset.slug || '';
  if (slug) trackHit(slug, 'download', qpDl.dataset.variant || 'original');
});
qpModal?.addEventListener('click', (e) => {
  if (e.target === qpModal) closeQp(true);
});
document.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-quick-preview]');
  if (!btn || !qpModal) return;
  e.preventDefault();
  e.stopPropagation();
  const wasHidden = qpModal.hidden;
  if (wasHidden) {
    closeShortcuts(false);
    closeCmd(false);
    window.dispatchEvent(new CustomEvent('wh-close-lightbox'));
    qpLastFocused = (document.activeElement as HTMLElement | null) || btn;
  }
  const slug = btn.getAttribute('data-qp-slug') || '';
  const col = btn.getAttribute('data-qp-color') || '';
  if (qpImg) {
    qpImg.setAttribute('src', btn.getAttribute('data-qp-src') || '');
    qpImg.setAttribute('alt', btn.getAttribute('data-qp-title') || '');
  }
  if (qpTitle) qpTitle.textContent = btn.getAttribute('data-qp-title') || 'Preview';
  if (qpDim) qpDim.textContent = btn.getAttribute('data-qp-dim') || '';
  if (qpOpen) qpOpen.setAttribute('href', btn.getAttribute('data-qp-url') || '/');
  if (qpDl) {
    qpDl.setAttribute('href', btn.getAttribute('data-qp-dl') || '/');
    qpDl.dataset.slug = slug;
    qpDl.dataset.variant = (btn.getAttribute('data-qp-dim') || '').replace(/×/g, 'x');
  }
  if (qpSave) {
    qpSave.setAttribute('data-quick-save', slug);
    qpSave.hidden = !slug;
  }
  if (qpRemix) {
    qpRemix.setAttribute('href', col ? `/create/?remix=${encodeURIComponent(col)}` : '/create/');
  }
  syncAllSavedUi();
  qpModal.hidden = false;
  document.body.style.overflow = 'hidden';
  if (wasHidden) qpClose?.focus();
});

// Theme toggle
const applyTheme = (next: 'light' | 'dark') => {
  const commit = () => {
    document.documentElement.setAttribute('data-theme', next);
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', next === 'light' ? '#f6f5f0' : '#0b0b0c');
    try {
      localStorage.setItem('wh_theme_v1', next);
    } catch {}
  };
  const docWithVT = document as Document & { startViewTransition?: (cb: () => void) => void };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (docWithVT.startViewTransition && !reduceMotion) {
    try {
      docWithVT.startViewTransition(commit);
      return;
    } catch {}
  }
  commit();
};

const toggleTheme = () => {
  const current = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  applyTheme(current === 'light' ? 'dark' : 'light');
};
document.getElementById('theme-toggle')?.addEventListener('click', toggleTheme);
document.getElementById('footer-theme-toggle')?.addEventListener('click', toggleTheme);

// Instant Command Palette (Ctrl+K / /)
const cmdModal = document.getElementById('wh-cmd-modal');
const cmdInput = document.getElementById('wh-cmd-input') as HTMLInputElement | null;
const cmdResults = document.getElementById('wh-cmd-results');
let cmdIndex: SearchIndexEntry[] | null = null;
const quickRoutes = [
  { title: 'Random Wallpaper', sub: 'Jump to a surprise pick for your screen (R)', href: '#random-wallpaper' },
  { title: 'Feed', sub: 'Full-screen vertical wallpaper feed', href: '/discover/' },
  { title: 'Wallpaper Maker', sub: 'Add your own words to a wallpaper', href: '/create/' },
  { title: 'True 4K Wallpapers', sub: 'Native 3840×2160 UHD backgrounds', href: '/4k/' },
  { title: 'AMOLED & OLED Dark', sub: 'Pure #000000 battery-friendly picks', href: '/amoled/' },
  { title: 'Browse by Color', sub: 'Black, Blue, Purple, Red, Pink, Warm & Gold, Green, White', href: '/color/' },
  { title: 'Saved Wallpapers', sub: 'Your bookmarks & custom folders', href: '/saved/' },
];
const escHtml = (s: string) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const renderCmd = (q = '') => {
  if (!cmdResults) return;
  const clean = q.trim().toLowerCase();
  if (!clean) {
    cmdResults.innerHTML =
      '<div class="wh-cmd-sec">Quick jump</div>' +
      quickRoutes
        .map((r) => `<a class="wh-cmd-item" href="${r.href}"><span><strong>${r.title}</strong><small>${r.sub}</small></span><span>→</span></a>`)
        .join('');
    return;
  }
  const matchedRoutes = quickRoutes.filter((r) => `${r.title} ${r.sub}`.toLowerCase().includes(clean));
  const matchedWps = (cmdIndex || [])
    .filter((w) => `${w.title} ${w.category} ${(w.tags || []).join(' ')} ${w.orientation}`.toLowerCase().includes(clean))
    .slice(0, 8);
  let html = '';
  if (matchedWps.length) {
    html +=
      '<div class="wh-cmd-sec">Wallpapers</div>' +
      matchedWps
        .map(
          (w) =>
            `<a class="wh-cmd-item" href="/wallpaper/${encodeURIComponent(w.slug)}/"><span style="display:flex;align-items:center;gap:0.65rem;"><img src="${escHtml(w.thumb)}" alt="" width="48" height="32" style="width:48px;height:32px;object-fit:cover;border-radius:6px;flex-shrink:0;" /><span><strong>${escHtml(w.title)}</strong><small>${escHtml(w.category)} · ${w.width}×${w.height}</small></span></span><span>→</span></a>`,
        )
        .join('');
  }
  if (matchedRoutes.length) {
    html +=
      '<div class="wh-cmd-sec">Pages</div>' +
      matchedRoutes
        .map((r) => `<a class="wh-cmd-item" href="${r.href}"><span><strong>${r.title}</strong><small>${r.sub}</small></span><span>→</span></a>`)
        .join('');
  }
  if (!html) {
    html = `<a class="wh-cmd-item" href="/search/?q=${encodeURIComponent(q.trim())}"><span><strong>Search "${escHtml(q.trim())}"</strong><small>Open full search page</small></span><span>→</span></a>`;
  }
  cmdResults.innerHTML = html;
};

let cmdLastFocused: HTMLElement | null = null;

let cmdIndexPromise: Promise<SearchIndexEntry[] | null> | null = null;
const loadSearchIndex = async (): Promise<SearchIndexEntry[] | null> => {
  if (cmdIndex) return cmdIndex;
  if (!cmdIndexPromise) {
    cmdIndexPromise = fetch('/search-index.json')
      .then((r) => (r.ok ? (r.json() as Promise<SearchIndexEntry[]>) : null))
      .then((data) => {
        if (Array.isArray(data)) cmdIndex = data;
        return cmdIndex;
      })
      .catch(() => null)
      .finally(() => {
        cmdIndexPromise = null;
      });
  }
  return cmdIndexPromise;
};

const RANDOM_SEEN_KEY = 'wh_random_seen_v1';
let randomBusy = false;

const resolveRandomOrientation = (triggerEl?: HTMLElement | null): RandomOrientation => {
  const homePressed = document.querySelector<HTMLElement>('#home-device-bar [data-orient][aria-pressed="true"]');
  const homeOrient = homePressed?.getAttribute('data-orient');
  if (homeOrient === 'portrait' || homeOrient === 'landscape') return homeOrient;

  const gridWrap = triggerEl?.closest<HTMLElement>('[data-grid-wrapper]');
  const gridOrient = gridWrap
    ?.querySelector<HTMLElement>('[data-filter-orientation][aria-pressed="true"]')
    ?.getAttribute('data-filter-orientation');
  if (gridOrient === 'portrait' || gridOrient === 'landscape') return gridOrient;

  const p = window.location.pathname;
  if (/^\/(phone|iphone|android)\b/.test(p)) return 'portrait';
  if (/^\/(desktop|4k|ultrawide|mac)\b/.test(p)) return 'landscape';
  return window.matchMedia('(max-aspect-ratio: 1/1)').matches ? 'portrait' : 'landscape';
};

const openRandomWallpaper = async (triggerEl?: HTMLElement | null) => {
  if (randomBusy) return;
  randomBusy = true;
  triggerEl?.classList.add('is-loading');
  try {
    const index = await loadSearchIndex();
    if (!index || !index.length) {
      win.whToast?.('Could not load wallpapers right now');
      return;
    }
    let seenSlugs: string[] = [];
    try {
      const parsed = JSON.parse(sessionStorage.getItem(RANDOM_SEEN_KEY) || '[]');
      if (Array.isArray(parsed)) seenSlugs = parsed.filter((s): s is string => typeof s === 'string');
    } catch {}
    const currentMatch = window.location.pathname.match(/^\/wallpaper\/([^/]+)\/?$/);
    const currentSlug = currentMatch ? decodeURIComponent(currentMatch[1]) : '';
    const orientation = resolveRandomOrientation(triggerEl);
    const { pick, nextSeen } = pickRandomWallpaper(index, { orientation, seenSlugs, currentSlug });
    if (!pick) {
      win.whToast?.('No matching wallpapers found');
      return;
    }
    try {
      sessionStorage.setItem(RANDOM_SEEN_KEY, JSON.stringify(nextSeen));
    } catch {}
    window.location.href = `/wallpaper/${encodeURIComponent(pick.slug)}/`;
  } finally {
    randomBusy = false;
    triggerEl?.classList.remove('is-loading');
  }
};

document.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-random-wallpaper]');
  if (!btn) return;
  e.preventDefault();
  void openRandomWallpaper(btn);
});

const openCmd = async () => {
  if (!cmdModal || !cmdInput) return;
  closeShortcuts(false);
  closeQp(false);
  window.dispatchEvent(new CustomEvent('wh-close-lightbox'));
  cmdLastFocused = document.activeElement as HTMLElement | null;
  cmdModal.hidden = false;
  document.body.style.overflow = 'hidden';
  cmdInput.value = '';
  renderCmd('');
  cmdInput.focus();
  if (!cmdIndex) {
    const loaded = await loadSearchIndex();
    if (loaded) renderCmd(cmdInput.value);
  }
};

const closeCmd = (restoreFocus = true) => {
  if (!cmdModal || cmdModal.hidden) return;
  cmdModal.hidden = true;
  document.body.style.overflow = '';
  if (restoreFocus && cmdLastFocused && typeof cmdLastFocused.focus === 'function') cmdLastFocused.focus();
  cmdLastFocused = null;
};

cmdModal?.addEventListener('click', (e) => {
  if (e.target === cmdModal) {
    closeCmd(true);
    return;
  }
  const link = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a.wh-cmd-item');
  if (link?.getAttribute('href') === '#random-wallpaper') {
    e.preventDefault();
    closeCmd(false);
    void openRandomWallpaper();
  }
});

let cmdSelIdx = -1;
const syncCmdSel = () => {
  const items = Array.from(cmdResults?.querySelectorAll<HTMLAnchorElement>('a.wh-cmd-item') || []);
  items.forEach((el, i) => el.classList.toggle('is-selected', i === cmdSelIdx));
  if (cmdSelIdx >= 0 && items[cmdSelIdx]) items[cmdSelIdx].scrollIntoView({ block: 'nearest' });
};

let cmdDebounce: ReturnType<typeof setTimeout> | undefined;
cmdInput?.addEventListener('input', () => {
  cmdSelIdx = -1;
  if (cmdDebounce) clearTimeout(cmdDebounce);
  cmdDebounce = setTimeout(() => renderCmd(cmdInput.value), 80);
});

cmdInput?.addEventListener('keydown', (e) => {
  const items = Array.from(cmdResults?.querySelectorAll<HTMLAnchorElement>('a.wh-cmd-item') || []);
  if (e.key === 'ArrowDown' && items.length) {
    e.preventDefault();
    cmdSelIdx = (cmdSelIdx + 1) % items.length;
    syncCmdSel();
    return;
  }
  if (e.key === 'ArrowUp' && items.length) {
    e.preventDefault();
    cmdSelIdx = (cmdSelIdx - 1 + items.length) % items.length;
    syncCmdSel();
    return;
  }
  if (e.key === 'Enter') {
    const rawVal = (cmdInput.value || '').trim().toLowerCase();
    if (rawVal.startsWith('>')) {
      e.preventDefault();
      const cmd = rawVal.slice(1).trim();
      closeCmd();
      if (cmd === 'dark' || cmd === 'light') {
        applyTheme(cmd);
        return;
      }
      if (cmd === 'create') {
        window.location.href = '/create/';
        return;
      }
      if (cmd === 'saved') {
        window.location.href = '/saved/';
        return;
      }
      if (cmd === 'random') {
        void openRandomWallpaper();
        return;
      }
    }
    const target = cmdSelIdx >= 0 ? items[cmdSelIdx] : items[0];
    if (target) {
      e.preventDefault();
      const href = target.getAttribute('href') || '/search/';
      if (href === '#random-wallpaper') {
        closeCmd(false);
        void openRandomWallpaper();
        return;
      }
      window.location.href = href;
    }
  }
});

// Quick Preview Prev / Next across visible cards
const stepQp = (dir: number) => {
  const btns = Array.from(document.querySelectorAll<HTMLElement>('[data-quick-preview]')).filter(
    (b) => !b.closest<HTMLElement>('.card')?.hidden,
  );
  if (!btns.length || !qpSave) return;
  const curSlug = qpSave.getAttribute('data-quick-save') || '';
  const idx = btns.findIndex((b) => b.getAttribute('data-qp-slug') === curSlug);
  const nextBtn = btns[(idx + dir + btns.length) % btns.length];
  nextBtn?.click();
};
document.getElementById('wh-qp-prev')?.addEventListener('click', () => stepQp(-1));
document.getElementById('wh-qp-next')?.addEventListener('click', () => stepQp(1));

syncAllSavedUi();
window.addEventListener('wh-saved-updated', syncAllSavedUi);
window.addEventListener('storage', syncAllSavedUi);

// Keyboard shortcuts help dialog (?) + / and Ctrl+K command palette
const shortcutsDialog = document.getElementById('shortcuts-dialog');
const openShortcutsBtn = document.getElementById('open-shortcuts-btn');
const closeShortcutsBtn = document.getElementById('close-shortcuts-btn');
let lastFocused: HTMLElement | null = null;

const openShortcuts = () => {
  if (!shortcutsDialog) return;
  closeQp(false);
  closeCmd(false);
  window.dispatchEvent(new CustomEvent('wh-close-lightbox'));
  lastFocused = document.activeElement as HTMLElement | null;
  shortcutsDialog.hidden = false;
  document.body.style.overflow = 'hidden';
  closeShortcutsBtn?.focus();
};

const closeShortcuts = (restoreFocus = true) => {
  if (!shortcutsDialog || shortcutsDialog.hidden) return;
  shortcutsDialog.hidden = true;
  document.body.style.overflow = '';
  if (restoreFocus && lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  lastFocused = null;
};

openShortcutsBtn?.addEventListener('click', openShortcuts);
closeShortcutsBtn?.addEventListener('click', () => closeShortcuts(true));
shortcutsDialog?.addEventListener('click', (e) => {
  if (e.target === shortcutsDialog) closeShortcuts(true);
});

const openQuickSearch = () => {
  const searchInput = document.getElementById('search-page-input');
  if (searchInput) searchInput.focus();
  else void openCmd();
};

const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const getActiveModal = (): HTMLElement | null => {
  const candidates = [shortcutsDialog, qpModal, cmdModal, document.getElementById('wp-lightbox')];
  return candidates.find((el): el is HTMLElement => Boolean(el && !el.hidden)) ?? null;
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    const modal = getActiveModal();
    if (modal) {
      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE_SEL)).filter(
        (el) => !el.hidden && el.offsetParent !== null,
      );
      if (focusable.length) {
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !modal.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }
  }
  if (e.key === 'Escape') {
    closeShortcuts();
    closeQp();
    closeCmd();
    document.body.style.overflow = '';
    return;
  }
  if (qpModal && !qpModal.hidden) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepQp(-1);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepQp(1);
      return;
    }
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openQuickSearch();
    return;
  }
  const activeEl = document.activeElement as HTMLElement | null;
  const tag = activeEl?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl?.isContentEditable) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '?') {
    e.preventDefault();
    if (shortcutsDialog?.hidden) openShortcuts();
    else closeShortcuts();
    return;
  }
  if ((e.key === 'r' || e.key === 'R') && !getActiveModal()) {
    e.preventDefault();
    void openRandomWallpaper();
    return;
  }
  if (e.key !== '/') return;
  e.preventDefault();
  openQuickSearch();
});

const backToTop = document.getElementById('back-to-top');
if (backToTop) {
  let scrollTick = false;
  const syncScrollUi = () => {
    scrollTick = false;
    backToTop.hidden = window.scrollY < Math.max(480, window.innerHeight * 1.5);
  };
  const onScroll = () => {
    if (!scrollTick) {
      scrollTick = true;
      requestAnimationFrame(syncScrollUi);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  backToTop.addEventListener('click', () => {
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  });
  syncScrollUi();
}

// Smooth card thumbnail fade-in
document.querySelectorAll<HTMLImageElement>('img.card-img').forEach((im) => {
  if (im.complete) im.classList.add('is-loaded');
  else im.addEventListener('load', () => im.classList.add('is-loaded'), { once: true });
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
