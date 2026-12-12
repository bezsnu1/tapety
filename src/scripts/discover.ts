import { RECENT_KEY, SAVED_KEY, escHtml, readStringList, safeHex, trackHit, type DiscoverDownload, type DiscoverFeedItem } from './shared';
import {
  applyTasteSignal,
  buildFeedOrder,
  createDefaultFilterState,
  createEmptyTasteProfile,
  reRankForYouTail,
  sanitizeTasteProfile,
  TASTE_STORAGE_KEY,
  type DiscoverFilterState,
  type DiscoverMode,
  type DiscoverMood,
  type DiscoverSignal,
  type DiscoverTasteProfile,
} from '../lib/discover-engine';

const shell = document.querySelector<HTMLElement>('[data-feed-shell]');
const feed = shell?.querySelector<HTMLElement>('[data-feed]');

if (shell && feed) {
  const AD_EVERY = Number(shell.getAttribute('data-ad-every')) || 0;
  const adTpl = shell.querySelector<HTMLTemplateElement>('[data-feed-ad]');
  const BATCH = 6;
  const KEEP = 6; // unload decoded images more than KEEP slides away

  const isPhoneViewport = () =>
    window.matchMedia('(max-width: 820px)').matches || window.matchMedia('(max-aspect-ratio: 1/1)').matches;
  const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const parseJsonAttr = (attr: string): Record<string, string> => {
    try {
      const parsed = JSON.parse(shell.getAttribute(attr) || '{}');
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  const collectionTitles = parseJsonAttr('data-collections');
  const colorLabels = parseJsonAttr('data-colors');

  // Persisted lightweight taste profile in localStorage
  const loadTasteProfile = (): DiscoverTasteProfile => {
    try {
      const raw = localStorage.getItem(TASTE_STORAGE_KEY);
      return raw ? sanitizeTasteProfile(JSON.parse(raw)) : createEmptyTasteProfile();
    } catch {
      return createEmptyTasteProfile();
    }
  };
  let tasteProfile: DiscoverTasteProfile = loadTasteProfile();
  const saveTasteProfile = () => {
    try {
      localStorage.setItem(TASTE_STORAGE_KEY, JSON.stringify(tasteProfile));
    } catch {}
  };

  // Best native download for this screen
  const bestDownload = (item: DiscoverFeedItem): DiscoverDownload => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const need = Math.max(window.screen.width, window.screen.height) * dpr;
    const sorted = [...item.downloads].sort((a, b) => Math.max(a.width, a.height) - Math.max(b.width, b.height));
    return sorted.find((d) => Math.max(d.width, d.height) >= need) || sorted[sorted.length - 1];
  };

  const largestDownload = (item: DiscoverFeedItem): DiscoverDownload =>
    [...item.downloads].sort((a, b) => b.width * b.height - a.width * a.height)[0] || item.downloads[0];

  // AVIF support check (1x1 test image)
  let avifOk = false;
  const avifCheck = new Promise<void>((resolve) => {
    const t = new Image();
    t.onload = () => {
      avifOk = t.width > 0;
      resolve();
    };
    t.onerror = () => resolve();
    t.src =
      'data:image/avif;base64,AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAB0AAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgSACAAAAABRpc3BlAAAAAAAAAAEAAAABAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAlbWRhdBIACgc4AAaQENBpMhAZQmMEwAA0AACQQM6Xt10S';
  });

  const displaySrc = (item: DiscoverFeedItem): string => {
    const need = Math.max(window.innerWidth, window.innerHeight) * Math.min(window.devicePixelRatio || 1, 2);
    if (avifOk && item.previewAvif) {
      for (const hw of item.heroes || []) {
        if ((hw * Math.max(item.width, item.height)) / Math.min(item.width, item.height) >= need) {
          return item.previewAvif.replace(/preview\.avif$/, `hero-${hw}.avif`);
        }
      }
      if ((item.previewLong || 0) >= need) return item.previewAvif;
    }
    const sorted = [...item.downloads].sort((a, b) => Math.max(a.width, a.height) - Math.max(b.width, b.height));
    return (sorted.find((d) => Math.max(d.width, d.height) >= need) || sorted[sorted.length - 1]).file;
  };

  let items: DiscoverFeedItem[] = [];
  const itemById = new Map<string, DiscoverFeedItem>();
  let order: DiscoverFeedItem[] = [];
  let rendered = 0;
  let mode: DiscoverMode = 'foryou';
  let filters: DiscoverFilterState = createDefaultFilterState();
  let current = 0;

  const seenSlugs = new Set<string>();
  const dwelledSlugs = new Set<string>();
  const skippedSlugs = new Set<string>();
  const positiveSlugs = new Set<string>();

  // Top UI elements
  const filterBtn = shell.querySelector<HTMLButtonElement>('[data-feed-filter-btn]');
  const filterDot = shell.querySelector<HTMLElement>('[data-feed-filter-dot]');
  const moodStrip = shell.querySelector<HTMLElement>('[data-feed-moods]');
  const colBar = shell.querySelector<HTMLElement>('[data-feed-col]');
  const colNameEl = shell.querySelector<HTMLElement>('[data-feed-col-name]');
  const colClearBtn = shell.querySelector<HTMLButtonElement>('[data-feed-col-clear]');
  const prevBtn = shell.querySelector<HTMLButtonElement>('[data-feed-prev]');
  const nextBtn = shell.querySelector<HTMLButtonElement>('[data-feed-next]');
  const posEl = shell.querySelector<HTMLElement>('[data-feed-pos]');

  const slides = () => Array.from(feed.querySelectorAll<HTMLElement>('.feed-slide'));

  const syncUrlParams = (slug?: string) => {
    try {
      const url = new URL(window.location.href);
      if (slug) url.searchParams.set('w', slug);
      else url.searchParams.delete('w');
      if (filters.collection) url.searchParams.set('collection', filters.collection);
      else url.searchParams.delete('collection');
      if (filters.tag) url.searchParams.set('tag', filters.tag);
      else url.searchParams.delete('tag');
      if (filters.mood !== 'all') url.searchParams.set('mood', filters.mood);
      else url.searchParams.delete('mood');
      history.replaceState(null, '', url);
    } catch {}
  };

  const syncFilterChrome = () => {
    const parts: string[] = [];
    if (filters.collection) {
      parts.push(collectionTitles[filters.collection] || filters.collection.replace(/-/g, ' '));
    }
    if (filters.mood !== 'all') {
      const pill = moodStrip?.querySelector<HTMLElement>(`[data-mood="${filters.mood}"]`);
      parts.push(pill?.textContent?.trim() || filters.mood);
    }
    if (filters.tag) {
      parts.push(`#${filters.tag}`);
    }
    if (filters.color) {
      const label = colorLabels[filters.color] || filters.color;
      parts.push(`Color: ${label}`);
    }

    const hasAnyFilter = parts.length > 0;
    if (filterDot) filterDot.hidden = !hasAnyFilter;
    if (colBar && colNameEl) {
      if (filters.collection || filters.tag || filters.color) {
        colNameEl.textContent = parts.join(' · ');
        colBar.hidden = false;
      } else {
        colBar.hidden = true;
      }
    }
    moodStrip?.querySelectorAll<HTMLButtonElement>('[data-mood]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-mood') === filters.mood));
    });
  };

  const clearAllFilters = () => {
    const hadAny = filters.mood !== 'all' || Boolean(filters.collection || filters.tag || filters.color);
    if (!hadAny) return;
    filters = createDefaultFilterState();
    syncFilterChrome();
    syncUrlParams();
    reset();
    feed.focus({ preventScroll: true });
  };
  colClearBtn?.addEventListener('click', clearAllFilters);

  const toggleMoodStrip = (force?: boolean) => {
    if (!moodStrip || !filterBtn) return;
    const open = force !== undefined ? force : moodStrip.hidden;
    moodStrip.hidden = !open;
    filterBtn.setAttribute('aria-expanded', String(open));
  };
  filterBtn?.addEventListener('click', () => toggleMoodStrip());

  moodStrip?.addEventListener('click', (e) => {
    const btn = (e.target instanceof Element ? e.target : null)?.closest<HTMLButtonElement>('[data-mood]');
    if (!btn) return;
    const nextMood = (btn.getAttribute('data-mood') || 'all') as DiscoverMood;
    if (filters.mood === nextMood) return;
    filters.mood = nextMood;
    syncFilterChrome();
    syncUrlParams();
    reset();
    feed.focus({ preventScroll: true });
  });

  const applyTagFilter = (tag: string) => {
    const clean = tag.trim().toLowerCase();
    if (!clean) return;
    filters.tag = filters.tag === clean ? '' : clean;
    syncFilterChrome();
    syncUrlParams();
    reset();
    feed.focus({ preventScroll: true });
  };

  const applyColorFilter = (colorKey: string) => {
    const clean = colorKey.trim().toLowerCase();
    if (!clean) return;
    filters.color = filters.color === clean ? '' : clean;
    syncFilterChrome();
    syncUrlParams();
    reset();
    feed.focus({ preventScroll: true });
  };

  const computeOrder = (startSlug?: string): DiscoverFeedItem[] =>
    buildFeedOrder({
      items,
      mode,
      filters,
      phoneViewport: isPhoneViewport(),
      profile: tasteProfile,
      savedList: readStringList(SAVED_KEY),
      recentList: readStringList(RECENT_KEY),
      startSlug,
    });

  const visibleSlideTags = (w: DiscoverFeedItem): string[] =>
    (w.tags || []).filter((t) => !['phone', 'desktop', '4k', '2k', 'hd'].includes(t.toLowerCase())).slice(0, 3);

  const actionRailHtml = (w: DiscoverFeedItem, dl: DiscoverDownload): string => {
    const previewOn = shell.classList.contains('is-preview');
    return `<div class="feed-rail">
      <button type="button" class="feed-act" data-quick-save="${escHtml(w.id)}" aria-pressed="false" aria-label="Save ${escHtml(w.title)}">
        <span class="feed-act-circle">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v16l-7-4.5L5 21V5a1 1 0 0 1 1-1z"/></svg>
        </span>
        <span>Save</span>
      </button>
      <a class="feed-act" href="${escHtml(dl.file)}" download data-feed-dl data-dl-variant="${dl.width}x${dl.height}" aria-label="Download ${escHtml(dl.label)} (${dl.width}×${dl.height})">
        <span class="feed-act-circle">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>
        </span>
        <span>Download</span>
      </a>
      <button type="button" class="feed-act" data-feed-info aria-haspopup="dialog" aria-controls="feed-sheet" aria-label="Sizes, palette and info for ${escHtml(w.title)}">
        <span class="feed-act-circle">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 15h18"/><path d="M9 15v5"/></svg>
        </span>
        <span>Sizes</span>
      </button>
      <button type="button" class="feed-act" data-feed-preview aria-pressed="${previewOn}" aria-label="Toggle screen preview">
        <span class="feed-act-circle">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" aria-hidden="true"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M9.5 7.5h5"/><path d="M11 18.5h2"/></svg>
        </span>
        <span>Preview</span>
      </button>
      <button type="button" class="feed-act" data-feed-share aria-label="Share ${escHtml(w.title)}">
        <span class="feed-act-circle">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/></svg>
        </span>
        <span>Share</span>
      </button>
    </div>`;
  };

  const slideMetaHtml = (w: DiscoverFeedItem): string => {
    const tags = visibleSlideTags(w);
    const pal = (w.palette && w.palette.length ? w.palette : [w.color]).slice(0, 4);
    const tagsHtml = tags
      .map((t) => `<button type="button" class="feed-tag-chip" data-feed-tag="${escHtml(t)}">#${escHtml(t)}</button>`)
      .join('');
    const dotsHtml = pal.length
      ? `<button type="button" class="feed-pal-dots" data-feed-info aria-label="Open colour palette and sizes">${pal
          .map((hex) => `<span class="feed-pal-dot" style="background:${safeHex(hex, '#222222')}"></span>`)
          .join('')}</button>`
      : '';
    return `<div class="feed-meta">
      <a class="feed-title" href="${escHtml(w.url)}">${escHtml(w.title)}</a>
      <span class="feed-sub">${escHtml(w.categoryLabel)} · ${w.width}×${w.height}${w.tier ? ` · ${escHtml(w.tier)}` : ''}</span>
      ${tagsHtml || dotsHtml ? `<div class="feed-tags-row">${tagsHtml}${dotsHtml}</div>` : ''}
    </div>`;
  };

  const slideHtml = (w: DiscoverFeedItem): string => {
    const dl = bestDownload(w);
    const orient = w.orientation;
    const isUltra = w.width / Math.max(1, w.height) >= 2.05;
    return `<article class="feed-slide" data-slug="${escHtml(w.id)}" data-orient="${escHtml(orient)}"${isUltra ? ' data-ultrawide="1"' : ''} aria-label="${escHtml(w.title)}" style="--c:${safeHex(w.color, '#0e0e10')}">
      <img class="feed-bg" data-src="${escHtml(w.thumb)}" alt="" aria-hidden="true" />
      <div class="feed-stage">
        <img class="feed-img ${escHtml(orient)}" data-src="${escHtml(displaySrc(w))}" alt="${escHtml(w.title)}" width="${w.width}" height="${w.height}" decoding="async" />
      </div>
      ${slideMetaHtml(w)}
      ${actionRailHtml(w, dl)}
    </article>`;
  };

  const adSlide = (): HTMLElement | null => {
    if (!adTpl) return null;
    const el = document.createElement('article');
    el.className = 'feed-slide feed-ad';
    el.setAttribute('aria-label', 'Advertisement');
    el.appendChild(adTpl.content.cloneNode(true));
    return el;
  };

  // Preloading + img.decode() + smooth fade-in for [current - 1, current + 2]
  const decodeAndReveal = (im: HTMLImageElement) => {
    if (im.classList.contains('is-ready')) return;
    const markReady = () => im.classList.add('is-ready');
    if (im.complete && im.naturalWidth > 0) {
      markReady();
      return;
    }
    if (typeof im.decode === 'function') {
      im.decode()
        .then(markReady)
        .catch(() => {
          if (im.complete && im.naturalWidth > 0) markReady();
          else im.addEventListener('load', markReady, { once: true });
        });
    } else {
      im.addEventListener('load', markReady, { once: true });
    }
  };

  const setImages = () => {
    const list = slides();
    list.forEach((s, i) => {
      const delta = i - current;
      const shouldLoad = delta >= -1 && delta <= 2; // current - 1, current, current + 1, current + 2
      const shouldUnload = Math.abs(delta) > KEEP;

      const bg = s.querySelector<HTMLImageElement>('img.feed-bg');
      if (bg) {
        if (shouldLoad && bg.dataset.src && !bg.getAttribute('src')) {
          bg.setAttribute('src', bg.dataset.src);
          bg.dataset.loaded = '1';
        } else if (shouldUnload && bg.dataset.loaded && bg.dataset.src) {
          bg.removeAttribute('src');
          delete bg.dataset.loaded;
        }
      }

      const mainIm = s.querySelector<HTMLImageElement>('img.feed-img');
      if (mainIm) {
        if (shouldLoad) {
          if (mainIm.dataset.src && !mainIm.getAttribute('src')) {
            mainIm.setAttribute('src', mainIm.dataset.src);
            mainIm.dataset.loaded = '1';
          }
          if (mainIm.getAttribute('src')) decodeAndReveal(mainIm);
        } else if (shouldUnload && mainIm.dataset.loaded && mainIm.dataset.src) {
          mainIm.classList.remove('is-ready');
          mainIm.removeAttribute('src');
          delete mainIm.dataset.loaded;
        }
      }
    });
  };

  const syncDesktopNav = () => {
    const list = slides();
    if (prevBtn) prevBtn.disabled = current <= 0;
    if (nextBtn) nextBtn.disabled = list.length === 0 || (current >= list.length - 1 && rendered >= order.length);
    if (posEl) {
      const activeEl = list[current];
      const slug = activeEl?.getAttribute('data-slug');
      const ordIdx = slug ? order.findIndex((w) => w.id === slug) : -1;
      posEl.textContent = ordIdx >= 0 ? `${ordIdx + 1} / ${order.length}` : `${current + 1}`;
    }
  };

  const pushRecent = (slug: string) => {
    try {
      const list = readStringList(RECENT_KEY).filter((s) => s !== slug);
      list.unshift(slug);
      localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 40)));
    } catch {}
  };

  // Live personalization signals & dynamic unrendered queue tail re-ranking
  let activeSlideSlug = '';
  let activeSlideEnteredAt = 0;
  let dwellTimer = 0;
  let io: IntersectionObserver | null = null;

  const refreshUnviewedTail = (immediateNext = false) => {
    if (mode !== 'foryou' || !order.length) return;
    const list = slides();
    const curSlide = list[current];
    const curSlug = curSlide?.getAttribute('data-slug') || '';
    const curOrderIdx = curSlug ? order.findIndex((w) => w.id === curSlug) : current;
    if (curOrderIdx < 0) return;

    // Keep up to current (for explicit More/Not interested) or current+1 (for passive dwell/save)
    const keepDomSlideIdx = immediateNext ? current : Math.min(list.length - 1, current + 1);
    const keepSlug = list[keepDomSlideIdx]?.getAttribute('data-slug') || curSlug;
    const keepOrderCount = Math.max(curOrderIdx + 1, order.findIndex((w) => w.id === keepSlug) + 1);

    // Prune DOM slides strictly below keepDomSlideIdx so scrollTop of 0..current never shifts
    for (let i = list.length - 1; i > keepDomSlideIdx; i--) {
      io?.unobserve(list[i]);
      list[i].remove();
    }

    rendered = keepOrderCount;
    order = reRankForYouTail(order, keepOrderCount, seenSlugs, {
      profile: tasteProfile,
      savedIds: new Set(readStringList(SAVED_KEY)),
      recentIds: new Set(readStringList(RECENT_KEY)),
    });

    appendBatch();
    setImages();
    syncDesktopNav();
  };

  const recordSignal = (slug: string, signal: DiscoverSignal, immediateNext = false) => {
    const item = itemById.get(slug);
    if (!item) return;
    if (signal === 'save' || signal === 'download' || signal === 'more') {
      positiveSlugs.add(slug);
    }
    tasteProfile = applyTasteSignal(tasteProfile, item, signal);
    saveTasteProfile();
    refreshUnviewedTail(immediateNext);
  };

  const handleSlideTransition = (newSlug: string) => {
    const now = Date.now();
    window.clearTimeout(dwellTimer);

    if (activeSlideSlug && activeSlideSlug !== newSlug && activeSlideEnteredAt > 0) {
      const elapsed = now - activeSlideEnteredAt;
      if (
        elapsed >= 180 &&
        elapsed < 1200 &&
        !positiveSlugs.has(activeSlideSlug) &&
        !skippedSlugs.has(activeSlideSlug)
      ) {
        skippedSlugs.add(activeSlideSlug);
        recordSignal(activeSlideSlug, 'skip', false);
      }
    }

    activeSlideSlug = newSlug;
    activeSlideEnteredAt = now;
    if (!newSlug) return;

    seenSlugs.add(newSlug);
    if (!dwelledSlugs.has(newSlug)) {
      dwellTimer = window.setTimeout(() => {
        if (activeSlideSlug === newSlug && document.visibilityState !== 'hidden' && !dwelledSlugs.has(newSlug)) {
          dwelledSlugs.add(newSlug);
          recordSignal(newSlug, 'dwell', false);
        }
      }, 4000);
    }
  };

  // Screen preview clock & adaptive orientation (Lock Screen vs Desktop OS)
  const previewLayer = shell.querySelector<HTMLElement>('[data-feed-preview-layer]');
  const lockOverlay = shell.querySelector<HTMLElement>('[data-feed-lock]');
  const deskOverlay = shell.querySelector<HTMLElement>('[data-feed-desk-os]');
  const previewExitBtn = shell.querySelector<HTMLButtonElement>('[data-feed-preview-exit]');
  let clockTimer = 0;

  const tickClock = () => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const timeEl = lockOverlay?.querySelector('[data-lock-time]');
    const dateEl = lockOverlay?.querySelector('[data-lock-date]');
    const deskDtEl = deskOverlay?.querySelector('[data-desk-datetime]');
    if (timeEl) timeEl.textContent = `${hh}:${mm}`;
    if (dateEl) dateEl.textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    if (deskDtEl) {
      const shortDate = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      deskDtEl.textContent = `${shortDate}  ${hh}:${mm}`;
    }
  };

  const syncPreviewModeForCurrentSlide = () => {
    if (!shell.classList.contains('is-preview')) return;
    const activeSlide = slides()[current];
    const orient = activeSlide?.getAttribute('data-orient') || (isPhoneViewport() ? 'portrait' : 'landscape');
    const showPhoneLock = orient === 'portrait';
    if (lockOverlay) lockOverlay.hidden = !showPhoneLock;
    if (deskOverlay) deskOverlay.hidden = showPhoneLock;
  };

  const setPreview = (on: boolean) => {
    if (on && sheetOpen) closeSheet(false);
    shell.classList.toggle('is-preview', on);
    if (previewLayer) previewLayer.hidden = !on;
    feed.querySelectorAll('[data-feed-preview]').forEach((b) => b.setAttribute('aria-pressed', String(on)));
    window.clearInterval(clockTimer);
    if (on) {
      tickClock();
      syncPreviewModeForCurrentSlide();
      clockTimer = window.setInterval(tickClock, 15000);
    }
  };
  previewExitBtn?.addEventListener('click', () => setPreview(false));

  const observeAll = () => {
    if (!io) {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((e) => {
            if (!e.isIntersecting || e.intersectionRatio < 0.6) return;
            const target = e.target;
            if (!(target instanceof HTMLElement)) return;
            const list = slides();
            const idx = list.indexOf(target);
            if (idx < 0) return;
            current = idx;
            const slug = target.getAttribute('data-slug') || '';
            if (slug) {
              syncUrlParams(slug);
              pushRecent(slug);
              handleSlideTransition(slug);
            }
            setImages();
            syncPreviewModeForCurrentSlide();
            syncDesktopNav();
            if (current >= list.length - 3) appendBatch();
          });
        },
        { root: feed, threshold: [0.6] },
      );
    }
    const observer = io;
    slides().forEach((s) => {
      if (!s.dataset.obs) {
        s.dataset.obs = '1';
        observer.observe(s);
      }
    });
  };

  const appendBatch = () => {
    if (rendered >= order.length) return;
    const frag = document.createDocumentFragment();
    const tmp = document.createElement('div');
    const end = Math.min(order.length, rendered + BATCH);
    const newAds: HTMLElement[] = [];
    for (let i = rendered; i < end; i++) {
      tmp.innerHTML = slideHtml(order[i]);
      if (tmp.firstElementChild) frag.appendChild(tmp.firstElementChild);
      if (AD_EVERY && (i + 1) % AD_EVERY === 0) {
        const ad = adSlide();
        if (ad) {
          frag.appendChild(ad);
          newAds.push(ad);
        }
      }
    }
    rendered = end;
    feed.appendChild(frag);
    newAds.forEach(() => {
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {}
    });
    window.dispatchEvent(new Event('wh-saved-updated'));
    observeAll();
    syncDesktopNav();
  };

  // Preserve SSR portrait slide on mobile for zero-repaint LCP; on desktop (> 820px) replace cleanly without flash
  let ssr: { slug?: string; orient?: string; im?: HTMLImageElement | null } | null = (() => {
    const el = feed.querySelector<HTMLElement>('[data-ssr]');
    const im = el?.querySelector<HTMLImageElement>('.feed-img');
    return el ? { slug: el.dataset.slug, orient: el.dataset.orient, im } : null;
  })();

  const reset = (startSlug?: string) => {
    window.clearTimeout(dwellTimer);
    activeSlideSlug = '';
    activeSlideEnteredAt = 0;

    const fitsDevice = !ssr?.orient || (ssr.orient === 'portrait') === isPhoneViewport();
    const hasFilter = filters.mood !== 'all' || Boolean(filters.collection || filters.tag || filters.color);
    const keep = ssr && !startSlug && fitsDevice && !hasFilter ? ssr : null;
    ssr = null;

    order = computeOrder(startSlug || keep?.slug);
    rendered = 0;
    current = 0;

    const ssrEl = keep ? feed.querySelector<HTMLElement>('[data-ssr]') : null;
    Array.from(feed.children).forEach((c) => c !== ssrEl && c.remove());
    feed.scrollTop = 0;

    if (!order.length) {
      ssrEl?.remove();
      const empty = document.createElement('div');
      empty.className = 'feed-empty';
      const label = mode === 'portrait' ? 'phone' : mode === 'landscape' ? 'desktop' : 'matching';
      empty.innerHTML = `<p>No ${escHtml(label)} wallpapers match the current filter.</p><div class="feed-empty-actions"><button type="button" class="feed-empty-btn" data-empty-all-modes>All orientations</button><button type="button" class="feed-empty-btn" data-empty-clear>Clear filters</button></div>`;
      empty.querySelector('[data-empty-all-modes]')?.addEventListener('click', () => {
        mode = 'foryou';
        shell.querySelectorAll<HTMLElement>('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x.getAttribute('data-mode') === 'foryou')));
        reset();
      });
      empty.querySelector('[data-empty-clear]')?.addEventListener('click', clearAllFilters);
      feed.appendChild(empty);
      syncDesktopNav();
      return;
    }

    appendBatch();
    const gen = ssrEl ? feed.querySelector<HTMLElement>('.feed-slide:not([data-ssr])') : null;
    if (ssrEl && keep?.im && gen && gen.dataset.slug === keep.slug) {
      keep.im.dataset.src = keep.im.currentSrc || keep.im.getAttribute('src') || '';
      keep.im.dataset.loaded = '1';
      keep.im.classList.add('is-ready');
      const bg = ssrEl.querySelector<HTMLImageElement>('.feed-bg');
      if (bg) {
        bg.dataset.src = bg.currentSrc || bg.getAttribute('src') || '';
        bg.dataset.loaded = '1';
      }
      ssrEl.querySelector('.feed-meta')?.remove();
      gen.querySelectorAll('.feed-meta, .feed-rail').forEach((n) => ssrEl.appendChild(n));
      ssrEl.removeAttribute('data-ssr');
      ssrEl.removeAttribute('data-ssr-hide');
      io?.unobserve(gen);
      gen.remove();
      window.dispatchEvent(new Event('wh-saved-updated'));
    } else {
      ssrEl?.remove();
    }

    if (order[0]) {
      seenSlugs.add(order[0].id);
      handleSlideTransition(order[0].id);
      syncUrlParams(order[0].id);
    }
    setImages();
    syncPreviewModeForCurrentSlide();
    syncDesktopNav();
  };

  // Navigation helper (exact 1-slide step)
  const go = (dir: number) => {
    const list = slides();
    if (!list.length) return;
    const nextIdx = Math.max(0, Math.min(list.length - 1, current + dir));
    if (nextIdx === current) return;
    if (nextIdx >= list.length - 2) appendBatch();
    const target = slides()[nextIdx];
    target?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  };

  prevBtn?.addEventListener('click', () => go(-1));
  nextBtn?.addEventListener('click', () => go(1));

  // Controlled Desktop Mouse Wheel / Trackpad Physics (exact 1-slide step with ~410ms cooldown & inertia guard)
  let wheelAcc = 0;
  let lastWheelTime = 0;
  let lastWheelAbs = 0;
  let wheelLockedUntil = 0;

  feed.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || sheetOpen) return;
      const fineDesktop = window.innerWidth > 820 && window.matchMedia('(pointer: fine)').matches;
      if (!fineDesktop) return;

      e.preventDefault();
      const now = performance.now();
      const dy =
        e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * window.innerHeight : e.deltaY;
      const abs = Math.abs(dy);
      const gap = now - lastWheelTime;

      if (now < wheelLockedUntil) {
        // Allow an explicit fresh flick after a clear pause or sharp acceleration spike, ignore inertial decay
        const freshAfterPause = gap > 180 && abs >= 24;
        const freshSpike = now > wheelLockedUntil - 160 && abs > Math.max(36, lastWheelAbs * 1.85);
        lastWheelTime = now;
        lastWheelAbs = abs;
        if (!freshAfterPause && !freshSpike) return;
      }

      if (gap > 150 || (wheelAcc !== 0 && Math.sign(dy) !== Math.sign(wheelAcc))) {
        wheelAcc = 0;
      }
      wheelAcc += dy;
      lastWheelTime = now;
      lastWheelAbs = abs;

      if (Math.abs(wheelAcc) >= 28) {
        const dir = wheelAcc > 0 ? 1 : -1;
        wheelAcc = 0;
        wheelLockedUntil = now + 410;
        go(dir);
      }
    },
    { passive: false },
  );

  // Mode tabs
  shell.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      const nextMode = (b.getAttribute('data-mode') || 'foryou') as DiscoverMode;
      if (mode === nextMode) {
        feed.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        return;
      }
      mode = nextMode;
      shell.querySelectorAll<HTMLElement>('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      reset();
      feed.focus({ preventScroll: true });
    }),
  );

  // Slide-Up Sizes & Info Bottom Sheet
  const sheet = shell.querySelector<HTMLElement>('[data-feed-sheet]');
  const sheetBackdrop = shell.querySelector<HTMLElement>('[data-sheet-backdrop]');
  const sheetThumb = shell.querySelector<HTMLImageElement>('[data-sheet-thumb]');
  const sheetTitle = shell.querySelector<HTMLElement>('[data-sheet-title]');
  const sheetSub = shell.querySelector<HTMLElement>('[data-sheet-sub]');
  const sheetBody = shell.querySelector<HTMLElement>('[data-sheet-body]');
  const sheetCloseBtn = shell.querySelector<HTMLButtonElement>('[data-sheet-close]');
  const sheetGrab = shell.querySelector<HTMLElement>('[data-sheet-grab]');

  let sheetOpen = false;
  let sheetSlug = '';
  let sheetTriggerEl: HTMLElement | null = null;
  let sheetHideTimer = 0;

  const downloadCroppedSize = async (item: DiscoverFeedItem, targetW: number, targetH: number, btn: HTMLElement) => {
    if (btn.dataset.busy === '1') return;
    btn.dataset.busy = '1';
    const subSpan = btn.querySelector('span');
    const prevText = subSpan?.textContent || '';
    if (subSpan) subSpan.textContent = 'Preparing…';
    try {
      const srcFile = largestDownload(item).file;
      const im = new Image();
      im.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        im.onload = () => resolve();
        im.onerror = () => reject(new Error('Image load failed'));
        im.src = srcFile;
      });
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      const scale = Math.max(targetW / im.naturalWidth, targetH / im.naturalHeight);
      const sw = targetW / scale;
      const sh = targetH / scale;
      const sx = (im.naturalWidth - sw) / 2;
      const sy = (im.naturalHeight - sh) / 2;
      ctx.drawImage(im, sx, sy, sw, sh, 0, 0, targetW, targetH);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.93));
      if (!blob) throw new Error('Encode failed');
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${item.id}-${targetW}x${targetH}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
      recordSignal(item.id, 'download', false);
      trackHit(item.id, 'download', `crop:${targetW}x${targetH}`);
      window.whToast?.(`Downloading ${targetW}×${targetH}`);
    } catch {
      window.whToast?.('Could not crop size; downloading original');
      window.open(largestDownload(item).file, '_blank', 'noopener');
    } finally {
      delete btn.dataset.busy;
      if (subSpan) subSpan.textContent = prevText;
    }
  };

  const renderSheetBody = (w: DiscoverFeedItem) => {
    if (!sheetBody) return;
    const best = bestDownload(w);
    const maxSrc = largestDownload(w);
    const isSoft = (tw: number, th: number) => Math.max(tw / maxSrc.width, th / maxSrc.height) > 1.15;
    const nativeKeys = new Set(w.downloads.map((d) => `${d.width}x${d.height}`));

    const phoneOpts: string[] = [];
    const desktopOpts: string[] = [];
    const ultraOpts: string[] = [];

    for (const d of w.downloads) {
      const card = `<a class="feed-size-opt" href="${escHtml(d.file)}" download data-sheet-native-dl="${escHtml(w.id)}" data-dl-variant="${d.width}x${d.height}"><strong>${escHtml(d.label)}</strong><span>${d.width}×${d.height}</span></a>`;
      if (d.height > d.width) phoneOpts.push(card);
      else if (d.width / d.height >= 2.05) ultraOpts.push(card);
      else desktopOpts.push(card);
    }

    const addCrop = (bucket: string[], label: string, tw: number, th: number) => {
      if (nativeKeys.has(`${tw}x${th}`)) return;
      const softNote = isSoft(tw, th) ? ' · softer' : '';
      bucket.push(
        `<button type="button" class="feed-size-opt" data-sheet-crop="${tw}x${th}"><strong>${escHtml(label)}</strong><span>${tw}×${th}${softNote}</span></button>`,
      );
    };

    addCrop(phoneOpts, 'iPhone Pro Max', 1290, 2796);
    addCrop(phoneOpts, 'Android QHD+', 1440, 3200);
    addCrop(phoneOpts, 'iPad / Tablet', 2048, 2732);

    if (w.orientation !== 'portrait') {
      addCrop(desktopOpts, '4K UHD', 3840, 2160);
      addCrop(desktopOpts, 'MacBook / Laptop', 2880, 1800);
      addCrop(ultraOpts, 'Ultrawide 21:9', 3440, 1440);
      addCrop(ultraOpts, 'Dual Monitor', 3840, 1080);
    }

    const groupBlock = (title: string, list: string[]) =>
      list.length
        ? `<div class="feed-size-group"><span class="feed-size-gname">${escHtml(title)}</span><div class="feed-size-grid">${list.join('')}</div></div>`
        : '';

    const groupsHtml =
      w.orientation === 'portrait'
        ? groupBlock('Phone & Tablet', phoneOpts)
        : `${groupBlock('Desktop & 4K', desktopOpts)}${groupBlock('Ultrawide & Dual', ultraOpts)}${groupBlock('Phone & Tablet crops', phoneOpts)}`;

    const pal = (w.palette && w.palette.length ? w.palette : [w.color]).slice(0, 5);
    const fam = (w.colorFamily || '').toLowerCase();
    const famLabel = fam ? colorLabels[fam] || fam : '';

    const swatchesHtml = pal
      .map((hex) => {
        const clean = safeHex(hex, '#222222');
        return `<button type="button" class="feed-swatch-btn" data-copy-hex="${escHtml(clean)}" aria-label="Copy colour ${escHtml(clean)}"><span class="feed-swatch-chip" style="background:${clean}"></span><span>${escHtml(clean.toUpperCase())}</span></button>`;
      })
      .join('');

    const famFilterBtn = fam
      ? `<button type="button" class="feed-swatch-btn" data-sheet-color="${escHtml(fam)}" aria-label="Filter feed by ${escHtml(famLabel)} colour"><span>Filter: ${escHtml(famLabel)}</span></button>`
      : '';

    const tagsHtml = (w.tags || [])
      .map((t) => `<button type="button" class="feed-sheet-tag" data-sheet-tag="${escHtml(t)}">#${escHtml(t)}</button>`)
      .join('');

    sheetBody.innerHTML = `
      <div class="feed-tune-row">
        <button type="button" class="feed-tune-btn" data-sheet-more="${escHtml(w.id)}">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          <span>More like this</span>
        </button>
        <button type="button" class="feed-tune-btn" data-sheet-less="${escHtml(w.id)}">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="5.7" y1="5.7" x2="18.3" y2="18.3"/></svg>
          <span>Not interested</span>
        </button>
      </div>

      <div>
        <span class="feed-sec-label">Download sizes</span>
        <a class="feed-best-dl" href="${escHtml(best.file)}" download data-sheet-native-dl="${escHtml(w.id)}" data-dl-variant="${best.width}x${best.height}">
          <div>
            <strong>Best for your screen · ${escHtml(best.label)}</strong>
            <span>${best.width}×${best.height} · Instant download</span>
          </div>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>
        </a>
        ${groupsHtml}
      </div>

      <div>
        <span class="feed-sec-label">Colour palette</span>
        <div class="feed-pal-list">${swatchesHtml}${famFilterBtn}</div>
      </div>

      ${tagsHtml ? `<div><span class="feed-sec-label">Tags (tap to filter feed)</span><div class="feed-sheet-tags">${tagsHtml}</div></div>` : ''}

      <div class="feed-sheet-links">
        <a class="feed-sheet-link" href="${escHtml(w.url)}">Full page</a>
        <a class="feed-sheet-link" href="/create/?bg=${encodeURIComponent(w.id)}">Add text in Maker</a>
      </div>
    `;
  };

  const openSheet = (slug: string, trigger?: HTMLElement | null) => {
    const w = itemById.get(slug);
    if (!w || !sheet || !sheetBackdrop) return;
    window.clearTimeout(sheetHideTimer);
    sheetSlug = slug;
    sheetTriggerEl = trigger || (document.activeElement as HTMLElement | null);
    if (sheetThumb) {
      sheetThumb.src = w.thumb;
      sheetThumb.alt = w.title;
    }
    if (sheetTitle) sheetTitle.textContent = w.title;
    if (sheetSub) sheetSub.textContent = `${w.categoryLabel} · ${w.width}×${w.height}${w.tier ? ` · ${w.tier}` : ''}`;
    renderSheetBody(w);

    sheetBackdrop.hidden = false;
    sheet.hidden = false;
    sheet.style.transform = '';
    sheetOpen = true;
    requestAnimationFrame(() => {
      sheetBackdrop.classList.add('is-open');
      sheet.classList.add('is-open');
      sheetCloseBtn?.focus({ preventScroll: true });
    });
  };

  const closeSheet = (restoreFocus = true) => {
    if (!sheetOpen || !sheet || !sheetBackdrop) return;
    sheetOpen = false;
    sheetBackdrop.classList.remove('is-open');
    sheet.classList.remove('is-open');
    sheet.style.transform = '';
    const finish = () => {
      if (sheetOpen) return;
      sheet.hidden = true;
      sheetBackdrop.hidden = true;
    };
    if (prefersReducedMotion()) finish();
    else sheetHideTimer = window.setTimeout(finish, 260);
    if (restoreFocus) {
      if (sheetTriggerEl && document.contains(sheetTriggerEl)) sheetTriggerEl.focus({ preventScroll: true });
      else feed.focus({ preventScroll: true });
    }
    sheetTriggerEl = null;
  };

  sheetCloseBtn?.addEventListener('click', () => closeSheet(true));
  sheetBackdrop?.addEventListener('click', () => closeSheet(true));

  // Swipe-down on sheet grab handle to close
  if (sheetGrab && sheet) {
    let dragStartY = 0;
    let dragging = false;
    sheetGrab.addEventListener('pointerdown', (e) => {
      dragStartY = e.clientY;
      dragging = true;
      sheet.style.transition = 'none';
      sheetGrab.setPointerCapture?.(e.pointerId);
    });
    sheetGrab.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dy = Math.max(0, e.clientY - dragStartY);
      sheet.style.transform = `translate(-50%, ${dy}px)`;
    });
    const endDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      sheet.style.transition = '';
      const dy = e.clientY - dragStartY;
      if (dy > 75) closeSheet(true);
      else sheet.style.transform = '';
    };
    sheetGrab.addEventListener('pointerup', endDrag);
    sheetGrab.addEventListener('pointercancel', endDrag);
  }

  // Sheet body interactions
  sheetBody?.addEventListener('click', async (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    const moreBtn = target.closest<HTMLButtonElement>('[data-sheet-more]');
    if (moreBtn) {
      const slug = moreBtn.getAttribute('data-sheet-more') || sheetSlug;
      moreBtn.classList.add('is-active');
      recordSignal(slug, 'more', true);
      window.whToast?.('Tuned For You: showing more like this');
      return;
    }

    const lessBtn = target.closest<HTMLButtonElement>('[data-sheet-less]');
    if (lessBtn) {
      const slug = lessBtn.getAttribute('data-sheet-less') || sheetSlug;
      closeSheet(false);
      recordSignal(slug, 'less', true);
      window.whToast?.('Hidden: tuning feed');
      setTimeout(() => go(1), 60);
      return;
    }

    const nativeDl = target.closest<HTMLElement>('[data-sheet-native-dl]');
    if (nativeDl) {
      const slug = nativeDl.getAttribute('data-sheet-native-dl') || sheetSlug;
      recordSignal(slug, 'download', false);
      trackHit(slug, 'download', nativeDl.getAttribute('data-dl-variant') || 'original');
      return;
    }

    const cropBtn = target.closest<HTMLButtonElement>('[data-sheet-crop]');
    if (cropBtn) {
      const item = itemById.get(sheetSlug);
      const dims = (cropBtn.getAttribute('data-sheet-crop') || '').split('x').map(Number);
      if (item && dims.length === 2 && dims[0] > 0 && dims[1] > 0) {
        await downloadCroppedSize(item, dims[0], dims[1], cropBtn);
      }
      return;
    }

    const hexBtn = target.closest<HTMLButtonElement>('[data-copy-hex]');
    if (hexBtn) {
      const hex = hexBtn.getAttribute('data-copy-hex') || '';
      try {
        await navigator.clipboard?.writeText(hex.toUpperCase());
        window.whToast?.(`Copied ${hex.toUpperCase()}`);
      } catch {}
      return;
    }

    const colBtn = target.closest<HTMLButtonElement>('[data-sheet-color]');
    if (colBtn) {
      const fam = colBtn.getAttribute('data-sheet-color') || '';
      closeSheet(false);
      applyColorFilter(fam);
      return;
    }

    const tagBtn = target.closest<HTMLButtonElement>('[data-sheet-tag]');
    if (tagBtn) {
      const tag = tagBtn.getAttribute('data-sheet-tag') || '';
      closeSheet(false);
      applyTagFilter(tag);
    }
  });

  // Track Save signal (+4) when bookmark state changes via global [data-quick-save]
  let prevSavedSet = new Set(readStringList(SAVED_KEY));
  window.addEventListener('wh-saved-updated', () => {
    const nextList = readStringList(SAVED_KEY);
    const nextSet = new Set(nextList);
    for (const id of nextList) {
      if (!prevSavedSet.has(id)) {
        recordSignal(id, 'save', false);
        const btn = feed.querySelector<HTMLElement>(`.feed-slide[data-slug="${CSS.escape(id)}"] [data-quick-save]`);
        if (btn) {
          btn.classList.remove('is-pop');
          void btn.offsetWidth;
          btn.classList.add('is-pop');
        }
      }
    }
    prevSavedSet = nextSet;
  });

  // Delegated Feed Clicks: Preview, Info Sheet, Tag Chips, Share & Download
  let hintedDl = false;
  feed.addEventListener('click', async (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    if (target.closest('[data-feed-preview]')) {
      setPreview(!shell.classList.contains('is-preview'));
      return;
    }

    const infoTrigger = target.closest<HTMLElement>('[data-feed-info]');
    if (infoTrigger) {
      const slug = infoTrigger.closest('.feed-slide')?.getAttribute('data-slug') || slides()[current]?.getAttribute('data-slug') || '';
      if (slug) openSheet(slug, infoTrigger);
      return;
    }

    const tagChip = target.closest<HTMLButtonElement>('[data-feed-tag]');
    if (tagChip) {
      const tag = tagChip.getAttribute('data-feed-tag') || '';
      applyTagFilter(tag);
      return;
    }

    const dlBtn = target.closest<HTMLElement>('[data-feed-dl]');
    if (dlBtn) {
      const slug = dlBtn.closest('.feed-slide')?.getAttribute('data-slug') || '';
      if (slug) {
        recordSignal(slug, 'download', false);
        trackHit(slug, 'download', dlBtn.getAttribute('data-dl-variant') || 'original');
      }
      if (!hintedDl) {
        hintedDl = true;
        window.whToast?.('Downloading best fit · Tap Sizes for more resolutions');
      }
      return;
    }

    const shareBtn = target.closest<HTMLElement>('[data-feed-share]');
    if (shareBtn) {
      const slide = shareBtn.closest('.feed-slide');
      const slug = slide?.getAttribute('data-slug') || '';
      const title = slide?.querySelector('.feed-title')?.textContent || 'Wallpaper';
      const url = new URL(`/discover/?w=${encodeURIComponent(slug)}`, window.location.origin).href;
      try {
        if (navigator.share) {
          await navigator.share({ title, url });
          return;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
          window.whToast?.('Link copied');
        }
      } catch {}
    }
  });

  // Double-Tap Heart Burst at (clientX, clientY) + Long-Press (~350ms) Clear Display
  const spawnHeartBurst = (clientX: number, clientY: number) => {
    if (prefersReducedMotion()) return;
    const rect = shell.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'feed-heart-burst';
    const rot = Math.round((Math.random() - 0.5) * 20);
    el.style.left = `${clientX - rect.left}px`;
    el.style.top = `${clientY - rect.top}px`;
    el.style.setProperty('--rot', `${rot}deg`);
    el.innerHTML =
      '<svg viewBox="0 0 24 24" width="84" height="84" fill="currentColor" stroke="#ffffff" stroke-width="1.2" aria-hidden="true"><path d="M12 20.6s-7.5-4.7-9.6-9.2C.8 7.9 2.8 4 6.7 4c2.2 0 3.9 1.2 5.3 3 1.4-1.8 3.1-3 5.3-3 3.9 0 5.9 3.9 4.3 7.4-2.1 4.5-9.6 9.2-9.6 9.2z"/></svg>';
    shell.appendChild(el);
    el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 800);
  };

  let holdTimer = 0;
  let holdStartX = 0;
  let holdStartY = 0;
  let isLongPress = false;
  let pointerMoved = false;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;

  const isInteractiveTarget = (t: Element | null) =>
    Boolean(t?.closest('.feed-rail, .feed-top, .feed-sheet, .feed-desk-nav, a, button'));

  const cancelHold = () => {
    window.clearTimeout(holdTimer);
    if (shell.classList.contains('is-clear-hold')) {
      shell.classList.remove('is-clear-hold');
    }
  };

  feed.addEventListener('pointerdown', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (e.button !== 0 || sheetOpen || isInteractiveTarget(target)) return;
    holdStartX = e.clientX;
    holdStartY = e.clientY;
    isLongPress = false;
    pointerMoved = false;
    window.clearTimeout(holdTimer);
    holdTimer = window.setTimeout(() => {
      isLongPress = true;
      shell.classList.add('is-clear-hold');
    }, 350);
  });

  feed.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - holdStartX, e.clientY - holdStartY) > 12) {
      pointerMoved = true;
      window.clearTimeout(holdTimer);
    }
  });

  feed.addEventListener('pointercancel', cancelHold);
  window.addEventListener('blur', cancelHold);
  feed.addEventListener('contextmenu', (e) => {
    if (isLongPress || shell.classList.contains('is-clear-hold')) e.preventDefault();
  });

  feed.addEventListener('pointerup', (e) => {
    const wasHolding = isLongPress;
    cancelHold();
    isLongPress = false;
    if (wasHolding || pointerMoved || sheetOpen) return;

    const target = e.target instanceof Element ? e.target : null;
    if (isInteractiveTarget(target)) return;

    const now = Date.now();
    if (now - lastTapTime < 300 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 44) {
      const slide = target?.closest<HTMLElement>('.feed-slide') || slides()[current];
      const saveBtn = slide?.querySelector<HTMLButtonElement>('[data-quick-save]');
      spawnHeartBurst(e.clientX, e.clientY);
      if (saveBtn) {
        if (!saveBtn.classList.contains('is-saved')) {
          saveBtn.click();
        } else {
          saveBtn.classList.remove('is-pop');
          void saveBtn.offsetWidth;
          saveBtn.classList.add('is-pop');
        }
      }
      lastTapTime = 0;
      return;
    }
    lastTapTime = now;
    lastTapX = e.clientX;
    lastTapY = e.clientY;
  });

  // Keyboard shortcuts & Sheet Focus Trap
  const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('.shortcuts-backdrop:not([hidden]), dialog[open]')) return;

    if (sheetOpen && sheet) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSheet(true);
        return;
      }
      if (e.key === 'Tab') {
        const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
          (el) => !el.hidden && el.offsetParent !== null,
        );
        if (focusable.length) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          const active = document.activeElement as HTMLElement | null;
          if (!active || !sheet.contains(active)) {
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

    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();

    if (k === 'escape') {
      if (moodStrip && !moodStrip.hidden) {
        toggleMoodStrip(false);
        return;
      }
      if (shell.classList.contains('is-preview')) {
        setPreview(false);
      }
      return;
    }
    if (sheetOpen) return;

    if (k === 'arrowdown' || k === 'j' || k === 'pagedown' || (e.key === ' ' && !e.shiftKey)) {
      if (e.key === ' ' && (tag === 'BUTTON' || tag === 'A')) return;
      e.preventDefault();
      go(1);
    } else if (k === 'arrowup' || k === 'k' || k === 'pageup' || (e.key === ' ' && e.shiftKey)) {
      e.preventDefault();
      go(-1);
    } else if (k === 's') {
      e.preventDefault();
      slides()[current]?.querySelector<HTMLButtonElement>('[data-quick-save]')?.click();
    } else if (k === 'd') {
      e.preventDefault();
      slides()[current]?.querySelector<HTMLAnchorElement>('[data-feed-dl]')?.click();
    } else if (k === 'p') {
      e.preventDefault();
      setPreview(!shell.classList.contains('is-preview'));
    } else if (k === 'i') {
      e.preventDefault();
      const curSlide = slides()[current];
      const slug = curSlide?.getAttribute('data-slug') || '';
      const trigger = curSlide?.querySelector<HTMLElement>('[data-feed-info]');
      if (slug) openSheet(slug, trigger);
    }
  });

  // One-time hint
  const hint = shell.querySelector<HTMLElement>('[data-feed-hint]');
  try {
    if (hint && !localStorage.getItem('wh_feed_hint_v3')) {
      hint.hidden = false;
      setTimeout(() => {
        hint.hidden = true;
      }, 2800);
      localStorage.setItem('wh_feed_hint_v3', '1');
    }
  } catch {}

  Promise.all([fetch('/discover-feed.json').then((r) => (r.ok ? r.json() : [])), avifCheck])
    .then(([data]: [unknown, void]) => {
      items = Array.isArray(data) ? (data as DiscoverFeedItem[]) : [];
      if (!items.length) return;
      itemById.clear();
      for (const w of items) itemById.set(w.id, w);

      const params = new URLSearchParams(window.location.search);
      const colParam = params.get('collection') || '';
      if (colParam && items.some((w) => w.collections?.includes(colParam))) {
        filters.collection = colParam;
      }
      const tagParam = (params.get('tag') || '').toLowerCase().trim();
      if (tagParam && items.some((w) => w.tags?.some((t) => t.toLowerCase() === tagParam))) {
        filters.tag = tagParam;
      }
      const moodParam = (params.get('mood') || '').toLowerCase().trim() as DiscoverMood;
      if (['amoled', 'dark', 'minimal', 'nature', 'space', 'architecture'].includes(moodParam)) {
        filters.mood = moodParam;
        toggleMoodStrip(true);
      }
      syncFilterChrome();

      const start = params.get('w') || undefined;
      reset(start);
      feed.setAttribute('aria-busy', 'false');
    })
    .catch((e) => {
      console.error('Feed failed to start', e);
      feed.setAttribute('aria-busy', 'false');
    });
}
