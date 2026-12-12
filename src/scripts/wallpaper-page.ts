import { trackHit } from './shared';

interface WindowWithToast extends Window {
  whToast?: (msg: string) => void;
}

interface SearchIndexItem {
  slug: string;
  title: string;
  category: string;
  width: number;
  height: number;
  thumb: string;
  color: string;
}

const win = window as WindowWithToast;

// Live clock for Desktop & Phone device preview frames
const updateClock = () => {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const dateStr = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  document.querySelectorAll('[data-live-time]').forEach((el) => {
    el.textContent = `${hh}:${mm}`;
  });
  document.querySelectorAll('[data-live-date]').forEach((el) => {
    el.textContent = dateStr;
  });
};
updateClock();

const frame = document.getElementById('wp-preview-frame');
const phoneSubtoggle = document.getElementById('phone-subtoggle');
const phoneViewBtns = document.querySelectorAll<HTMLButtonElement>('[data-phone-view]');
const tabs = document.querySelectorAll<HTMLButtonElement>('.preview-tab');

tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const mode = tab.getAttribute('data-mode') || 'original';
    if (frame) frame.setAttribute('data-mode', mode);
    if (phoneSubtoggle) phoneSubtoggle.hidden = mode !== 'phone';
    tabs.forEach((t) => {
      const active = t === tab;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', String(active));
    });
  });
});

phoneViewBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const view = btn.getAttribute('data-phone-view') || 'lock';
    if (frame) frame.setAttribute('data-phone-view', view);
    phoneViewBtns.forEach((b) => {
      const active = b === btn;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  });
});

const lightbox = document.getElementById('wp-lightbox');
const openBtn = document.getElementById('open-lightbox');
const imgTrigger = document.getElementById('wp-image-trigger');
const closeBtn = document.getElementById('close-lightbox');

let lbLastFocus: HTMLElement | null = null;

const openLightbox = () => {
  if (!lightbox) return;
  lbLastFocus = document.activeElement as HTMLElement | null;
  lightbox.hidden = false;
  document.body.style.overflow = 'hidden';
  closeBtn?.focus();
};

const closeLightbox = (restoreFocus = true) => {
  if (!lightbox || lightbox.hidden) return;
  lightbox.hidden = true;
  document.body.style.overflow = '';
  const target = lbLastFocus && document.contains(lbLastFocus) ? lbLastFocus : openBtn;
  lbLastFocus = null;
  if (restoreFocus && target && typeof target.focus === 'function') target.focus();
};

openBtn?.addEventListener('click', openLightbox);
imgTrigger?.addEventListener('click', openLightbox);
closeBtn?.addEventListener('click', () => closeLightbox(true));
lightbox?.addEventListener('click', (e) => {
  if (e.target === lightbox) closeLightbox(true);
});
lightbox?.querySelector<HTMLAnchorElement>('.lightbox-bar a[download]')?.addEventListener('click', (e) => {
  const link = e.currentTarget as HTMLAnchorElement | null;
  if (currentSlug) trackHit(currentSlug, 'download', link?.getAttribute('data-dl-variant') || 'original');
});
window.addEventListener('wh-close-lightbox', () => closeLightbox(false));

const saveBtn = document.getElementById('save-wallpaper-btn');

// Record in Recently Viewed (private localStorage)
const currentSlug = saveBtn?.getAttribute('data-slug');
if (currentSlug) {
  try {
    const RECENT_KEY = 'wh_recent_wallpapers_v1';
    const prev = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    const list: string[] = Array.isArray(prev) ? prev.filter((s: unknown) => s !== currentSlug) : [];
    list.unshift(currentSlug);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {}
}

const hasOpenModal = () => Boolean(document.querySelector('.shortcuts-backdrop:not([hidden])'));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeLightbox();
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.metaKey || e.ctrlKey || e.altKey || hasOpenModal()) return;
  if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    if (lightbox?.hidden) openLightbox();
    else closeLightbox();
    return;
  }
  if (e.key === 's' || e.key === 'S') {
    e.preventDefault();
    saveBtn?.click();
    return;
  }
  if (lightbox && !lightbox.hidden) return;
  if (e.key === 'ArrowLeft') {
    const prev = document.getElementById('wp-prev-link');
    const href = prev?.getAttribute('href');
    if (href) window.location.href = href;
  } else if (e.key === 'ArrowRight') {
    const next = document.getElementById('wp-next-link');
    const href = next?.getAttribute('href');
    if (href) window.location.href = href;
  }
});

document.querySelectorAll<HTMLButtonElement>('.copy-hex-btn').forEach((btn) => {
  if (btn.id === 'wp-dim-dl-btn') return;
  btn.addEventListener('click', async () => {
    const hex = btn.getAttribute('data-hex');
    if (!hex) return;
    const orig = btn.textContent || 'Copy';
    try {
      await navigator.clipboard.writeText(hex);
      btn.textContent = 'Copied!';
      win.whToast?.(`Copied ${hex.length > 24 ? 'palette' : hex}`);
      setTimeout(() => {
        btn.textContent = orig;
      }, 1600);
    } catch {
      btn.textContent = hex;
    }
  });
});

const shareBtn = document.getElementById('share-wallpaper-btn');
if (shareBtn) {
  const shareLabel = shareBtn.querySelector('.share-btn-label');
  shareBtn.addEventListener('click', async () => {
    const title = shareBtn.getAttribute('data-title') || document.title;
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(url);
      if (shareLabel) shareLabel.textContent = 'Link copied!';
      win.whToast?.('Wallpaper link copied');
      setTimeout(() => {
        if (shareLabel) shareLabel.textContent = 'Share';
      }, 1800);
    } catch {}
  });
}

// Single Download button + size dropdown (original files or client-side crop)
const dpr = Math.min(window.devicePixelRatio || 1, 3);
const screenW = Math.max(320, Math.round(window.screen.width * dpr));
const screenH = Math.max(320, Math.round(window.screen.height * dpr));

const dlContainer = document.getElementById('wp-downloads');
const sizeSelect = document.getElementById('wp-dl-size') as HTMLSelectElement | null;
const dlPrimary = document.getElementById('wp-dl-primary') as HTMLAnchorElement | null;
const stickyDlLink = document.querySelector<HTMLAnchorElement>('#sticky-mobile-dl a');
const dlDim = document.getElementById('wp-dl-dim');
const dlLabel = dlPrimary?.querySelector('.btn-label');
const bestHint = document.getElementById('best-screen-hint');

if (sizeSelect && dlPrimary) {
  const fileOpts = Array.from(sizeSelect.querySelectorAll<HTMLOptionElement>('option[data-href]'));
  // A phone looking at a desktop picture gets an upright crop for its screen, not a sideways file,
  // as long as the largest file is tall enough to stay sharp. The full picture stays under "More sizes".
  const dims = (o: HTMLOptionElement) => [Number(o.dataset.dlWidth || 0), Number(o.dataset.dlHeight || 0)];
  const tallest = Math.max(0, ...fileOpts.map((o) => dims(o)[1]));
  const cropForPhone =
    window.matchMedia('(pointer: coarse)').matches &&
    screenH > screenW * 1.5 &&
    fileOpts.every((o) => dims(o)[0] > dims(o)[1]) &&
    screenH <= tallest * 1.35;

  // A sideways file never "fits": a phone picture seen on a computer (or the reverse) gets the largest file.
  const sideways = fileOpts.every((o) => dims(o)[0] > dims(o)[1] !== screenW > screenH);

  if (cropForPhone) {
    sizeSelect.value = 'crop:auto';
    document.querySelector('[data-dl-value="crop:auto"] strong')?.insertAdjacentHTML('beforeend', ' <em class="dl-best">Best fit</em>');
    if (bestHint) {
      bestHint.textContent = 'Cut upright for your phone. The full wide picture is in More sizes.';
      bestHint.hidden = false;
    }
  } else if (sideways) {
    const area = (o: HTMLOptionElement) => dims(o)[0] * dims(o)[1];
    const largest = [...fileOpts].sort((a, b) => area(b) - area(a))[0];
    if (largest) largest.selected = true;
  } else if (fileOpts.length > 1) {
    let best: HTMLOptionElement | null = null;
    let bestScore = Infinity;
    for (const opt of fileOpts) {
      const w = Number(opt.getAttribute('data-dl-width') || 0);
      const h = Number(opt.getAttribute('data-dl-height') || 0);
      const fits =
        Math.max(w, h) >= Math.max(screenW, screenH) * 0.85 &&
        Math.min(w, h) >= Math.min(screenW, screenH) * 0.85;
      const score = (fits ? 0 : 100000) + Math.abs(w - screenW) + Math.abs(h - screenH);
      if (score < bestScore) {
        bestScore = score;
        best = opt;
      }
    }
    // Tiny or odd screens (smaller than every download) get no "best fit" claim.
    const smallestLong = Math.min(
      ...fileOpts.map((o) => Math.max(Number(o.getAttribute('data-dl-width') || 0), Number(o.getAttribute('data-dl-height') || 0))),
    );
    const screenIsTiny = Math.max(screenW, screenH) < smallestLong;
    if (best && !screenIsTiny) {
      best.selected = true;
      document.querySelector(`[data-dl-value="${best.value}"] strong`)?.insertAdjacentHTML('beforeend', ' <em class="dl-best">Best fit</em>');
      if (bestHint) {
        bestHint.textContent = `Best fit for your ${screenW}×${screenH} screen is preselected.`;
        bestHint.hidden = false;
      }
    }
  }

  const getCropDims = (val: string) => {
    if (val === 'auto') return { w: screenW, h: screenH };
    const [w, h] = val.split('x').map(Number);
    return { w: w || screenW, h: h || screenH };
  };

  const syncPrimary = () => {
    const opt = sizeSelect.selectedOptions[0];
    if (!opt) return;
    if (opt.value.startsWith('crop:')) {
      const { w, h } = getCropDims(opt.value.slice(5));
      dlPrimary.dataset.mode = 'crop';
      if (dlDim) dlDim.textContent = `${(opt.textContent || '').trim()} · ${w}×${h}`;
      if (stickyDlLink) stickyDlLink.dataset.mode = 'crop';
    } else {
      dlPrimary.dataset.mode = 'file';
      const nextHref = opt.getAttribute('data-href') || dlPrimary.getAttribute('href') || '';
      dlPrimary.setAttribute('href', nextHref);
      if (dlDim) dlDim.textContent = opt.getAttribute('data-dim') || '';
      if (stickyDlLink) {
        stickyDlLink.dataset.mode = 'file';
        stickyDlLink.setAttribute('href', nextHref);
      }
    }
  };
  const currentFileVariant = (): string => {
    const opt = sizeSelect.selectedOptions[0];
    const w = opt?.getAttribute('data-dl-width');
    const h = opt?.getAttribute('data-dl-height');
    return w && h ? `${w}x${h}` : 'original';
  };

  sizeSelect.addEventListener('change', syncPrimary);
  syncPrimary();
  stickyDlLink?.addEventListener('click', (e) => {
    if (dlPrimary.dataset.mode !== 'crop') {
      const slug = dlPrimary.getAttribute('data-slug') || currentSlug || '';
      if (slug) trackHit(slug, 'download', currentFileVariant());
      return;
    }
    e.preventDefault();
    dlPrimary.click();
  });

  // Device buttons drive the (hidden) size list.
  const optBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-dl-value]'));
  const syncBtns = () => optBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.dlValue === sizeSelect.value)));
  const autoDims = document.querySelector<HTMLElement>('[data-dl-value="crop:auto"] span');
  if (autoDims) autoDims.textContent = `${screenW}×${screenH}, cut to this device`;
  optBtns.forEach((b) =>
    b.addEventListener('click', () => {
      sizeSelect.value = b.dataset.dlValue || sizeSelect.value;
      syncPrimary();
      syncBtns();
    }),
  );
  syncBtns();

  let cropping = false;
  dlPrimary.addEventListener('click', (e) => {
    if (dlPrimary.dataset.mode !== 'crop') {
      const slug = dlPrimary.getAttribute('data-slug') || currentSlug || '';
      if (slug) trackHit(slug, 'download', currentFileVariant());
      return;
    }
    e.preventDefault();
    if (cropping) return;
    const src = dlPrimary.getAttribute('data-src');
    const slug = dlPrimary.getAttribute('data-slug') || 'wallpaper';
    if (!src) return;
    const { w: targetW, h: targetH } = getCropDims(sizeSelect.value.slice(5));
    cropping = true;
    dlPrimary.setAttribute('aria-busy', 'true');
    if (dlLabel) dlLabel.textContent = 'Preparing crop…';
    const done = () => {
      cropping = false;
      dlPrimary.removeAttribute('aria-busy');
      if (dlLabel) dlLabel.textContent = 'Download';
    };

    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('No 2d context');
        const srcRatio = image.naturalWidth / image.naturalHeight;
        const dstRatio = targetW / targetH;
        let sx = 0;
        let sy = 0;
        let sw = image.naturalWidth;
        let sh = image.naturalHeight;
        if (srcRatio > dstRatio) {
          sw = Math.round(image.naturalHeight * dstRatio);
          sx = Math.round((image.naturalWidth - sw) / 2);
        } else {
          sh = Math.round(image.naturalWidth / dstRatio);
          sy = Math.round((image.naturalHeight - sh) / 2);
        }
        ctx.drawImage(image, sx, sy, sw, sh, 0, 0, targetW, targetH);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `${slug}-${targetW}x${targetH}.jpg`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 4000);
              trackHit(slug, 'download', `crop:${targetW}x${targetH}`);
              win.whToast?.(`Downloaded ${targetW}×${targetH} crop`);
            } else {
              win.whToast?.('Could not prepare crop');
            }
            canvas.width = 0;
            canvas.height = 0;
            done();
          },
          'image/jpeg',
          0.92,
        );
      } catch {
        win.whToast?.('Could not prepare crop');
        done();
      }
    };
    image.onerror = () => {
      win.whToast?.('Could not prepare crop');
      done();
    };
    image.src = src;
  });
}

// Palette action opens the Customize panel
const customize = document.getElementById('wp-customize') as HTMLDetailsElement | null;
document.getElementById('wp-open-palette')?.addEventListener('click', () => {
  if (!customize) return;
  customize.open = true;
  customize.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'center',
  });
});

// Extract 5 harmonious colors from preview image
const mainImg = document.getElementById('wp-main-img') as HTMLImageElement | null;
const paletteEl = document.getElementById('wp-palette');
const paletteSwatches = document.getElementById('wp-palette-swatches');
const paletteHint = document.getElementById('wp-palette-hint');

const bindSwatchClicks = () => {
  paletteSwatches?.querySelectorAll('.palette-chip').forEach((chip) => {
    if (chip.getAttribute('data-bound')) return;
    chip.setAttribute('data-bound', '1');
    chip.addEventListener('click', async () => {
      const hex = chip.getAttribute('data-hex');
      if (!hex) return;
      try {
        await navigator.clipboard.writeText(hex);
        win.whToast?.(`Copied ${hex}`);
        if (paletteHint) {
          paletteHint.textContent = `Copied ${hex}!`;
          setTimeout(() => {
            paletteHint.textContent = 'Click any swatch to copy hex';
          }, 1600);
        }
      } catch {}
    });
  });
};
bindSwatchClicks();

const extractPalette = () => {
  if (!mainImg || !paletteEl || !paletteSwatches || !mainImg.naturalWidth) return;
  try {
    const c = document.createElement('canvas');
    const size = 40;
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(mainImg, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;

    const buckets = new Map<string, number>();
    for (let i = 0; i < data.length; i += 4) {
      const r = Math.round(data[i] / 24) * 24;
      const g = Math.round(data[i + 1] / 24) * 24;
      const b = Math.round(data[i + 2] / 24) * 24;
      const key = `${Math.min(255, r)},${Math.min(255, g)},${Math.min(255, b)}`;
      buckets.set(key, (buckets.get(key) || 0) + 1);
    }

    const sorted = [...buckets.entries()]
      .map(([key, count]) => ({ rgb: key.split(',').map(Number), count }))
      .sort((a, b) => b.count - a.count);

    const picked: number[][] = [];
    for (const entry of sorted) {
      const tooClose = picked.some((p) => {
        const dr = p[0] - entry.rgb[0];
        const dg = p[1] - entry.rgb[1];
        const db = p[2] - entry.rgb[2];
        return Math.sqrt(dr * dr + dg * dg + db * db) < 42;
      });
      if (!tooClose) picked.push(entry.rgb);
      if (picked.length === 5) break;
    }

    if (picked.length < 2) return;
    const toHex = ([r, g, b]: number[]) =>
      '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

    paletteSwatches.innerHTML = picked
      .map((rgb) => {
        const hex = toHex(rgb);
        return `<button type="button" class="palette-chip" data-hex="${hex}" aria-label="Copy color ${hex}" title="Copy ${hex}"><span class="palette-dot" style="background:${hex}"></span><code>${hex}</code></button>`;
      })
      .join('');
    bindSwatchClicks();
    paletteEl.hidden = false;
  } catch {}
};

if (mainImg) {
  if (mainImg.complete) extractPalette();
  else mainImg.addEventListener('load', extractPalette, { once: true });
}

if (saveBtn) {
  const STORAGE_KEY = 'wh_saved_wallpapers_v1';
  const slug = saveBtn.getAttribute('data-slug');
  const labelEl = saveBtn.querySelector('.save-btn-label');

  const readSaved = (): string[] => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const syncSaveUi = () => {
    const isSaved = Boolean(slug && readSaved().includes(slug));
    saveBtn.classList.toggle('is-saved', isSaved);
    saveBtn.setAttribute('aria-pressed', String(isSaved));
    if (labelEl) labelEl.textContent = isSaved ? 'Saved' : 'Save';
  };

  saveBtn.addEventListener('click', () => {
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
    syncSaveUi();
    if (!wasSaved) trackHit(slug, 'save');
    window.dispatchEvent(new Event('wh-saved-updated'));
    win.whToast?.(wasSaved ? 'Removed from saved' : 'Saved to bookmarks');
  });

  syncSaveUi();
  window.addEventListener('wh-saved-updated', syncSaveUi);
  window.addEventListener('storage', syncSaveUi);
}

// After a download: one line on how to set the picture on this device (decided here, nothing is sent).
const setupHint = (): [string, string] | null => {
  const ua = navigator.userAgent;
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ipad || /iPhone|iPod/.test(ua)) {
    return [
      'The file is in Files › Downloads. Open it, tap Share › Save Image, then in Photos tap Share › Use as Wallpaper.',
      ipad ? '/guides/ipad/' : '/guides/iphone/',
    ];
  }
  if (/Android/.test(ua)) return ['Open it in your Gallery or Photos app and choose Set as wallpaper from the menu.', '/guides/android/'];
  if (document.querySelector('.dl-qr')) return ['This one is made for phones: scan the code above to get it on yours.', '/guides/lock-vs-home-screen/'];
  if (/Windows/.test(ua)) return ['In your Downloads folder, right-click the picture and choose Set as desktop background.', '/guides/windows-11/'];
  if (/Macintosh/.test(ua)) return ['In Finder, Control-click the file and choose Set Desktop Picture.', '/guides/macos/'];
  if (/CrOS/.test(ua)) return ['Chromebooks can use any picture from your Downloads folder.', '/guides/chromebook/'];
  return null;
};
const howto = document.getElementById('post-dl-howto');
const hint = howto && setupHint();
if (howto && hint) {
  const link = document.createElement('a');
  link.href = hint[1];
  link.textContent = 'Full steps';
  howto.append(`${hint[0]} `, link);
  howto.hidden = false;
}

// Post-download panel: setup line and "More like this"
const postDlPanel = document.getElementById('post-dl-panel');
const postDlClose = document.getElementById('post-dl-close');
document.querySelectorAll('[data-dl-trigger]').forEach((el) => {
  el.addEventListener('click', () => {
    if (postDlPanel) postDlPanel.hidden = false;
  });
});
postDlClose?.addEventListener('click', () => {
  if (postDlPanel) postDlPanel.hidden = true;
});

// Sticky mobile download bar: only show once the primary download button has scrolled off the top of the viewport
const stickyBar = document.getElementById('sticky-mobile-dl');
const stickyTarget = dlPrimary || dlContainer;
if (stickyBar && stickyTarget && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      const e = entries[0];
      if (!e) return;
      const scrolledPast = !e.isIntersecting && e.boundingClientRect.top < 0;
      stickyBar.hidden = !scrolledPast;
    },
    { threshold: 0 },
  );
  io.observe(stickyTarget);
}

// Dim + Frost Blur sliders & styled JPG export
const dimRange = document.getElementById('wp-dim-range') as HTMLInputElement | null;
const dimOut = document.getElementById('wp-dim-out');
const blurRange = document.getElementById('wp-blur-range') as HTMLInputElement | null;
const blurOut = document.getElementById('wp-blur-out');
const dimVeil = document.getElementById('wp-dim-veil');
const dimDlBtn = document.getElementById('wp-dim-dl-btn') as HTMLButtonElement | null;

const syncStyledUi = () => {
  const pct = Math.max(0, Math.min(50, Number(dimRange?.value) || 0));
  const blurPx = Math.max(0, Math.min(24, Number(blurRange?.value) || 0));
  if (dimVeil) dimVeil.style.opacity = String(pct / 100);
  if (dimOut) dimOut.textContent = `${pct}%`;
  if (mainImg) mainImg.style.filter = blurPx > 0 ? `blur(${blurPx}px)` : '';
  if (blurOut) blurOut.textContent = `${blurPx}px`;
  if (dimDlBtn) dimDlBtn.hidden = pct === 0 && blurPx === 0;
};
dimRange?.addEventListener('input', syncStyledUi);
blurRange?.addEventListener('input', syncStyledUi);
dimDlBtn?.addEventListener('click', async () => {
  const src = dimDlBtn.getAttribute('data-src');
  const slug = dimDlBtn.getAttribute('data-slug') || 'wallpaper';
  const pct = Math.max(0, Math.min(50, Number(dimRange?.value) || 0));
  const blurPx = Math.max(0, Math.min(24, Number(blurRange?.value) || 0));
  if (!src || (pct <= 0 && blurPx <= 0)) return;
  dimDlBtn.disabled = true;
  const canvas = document.createElement('canvas');
  try {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    await new Promise<void>((res, rej) => {
      im.onload = () => res();
      im.onerror = () => rej(new Error('Image load failed'));
      im.src = src;
    });
    canvas.width = im.naturalWidth;
    canvas.height = im.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no ctx');
    if (blurPx > 0) {
      const r = Math.round(blurPx * (canvas.width / 1200));
      const pad = r * 2;
      ctx.filter = `blur(${r}px)`;
      ctx.drawImage(im, -pad, -pad, canvas.width + pad * 2, canvas.height + pad * 2);
      ctx.filter = 'none';
    } else {
      ctx.drawImage(im, 0, 0);
    }
    if (pct > 0) {
      ctx.fillStyle = `rgba(0,0,0,${(pct / 100).toFixed(2)})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
    if (!blob) throw new Error('no blob');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}${pct ? `-dim${pct}` : ''}${blurPx ? `-blur${blurPx}` : ''}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    trackHit(slug, 'download', 'styled');
    win.whToast?.('Downloaded styled wallpaper');
  } catch {
    win.whToast?.('Could not export styled version');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    dimDlBtn.disabled = false;
  }
});

// Zoom 100% toggle
const zoomBtn = document.getElementById('wp-zoom-btn');
const previewFrame = document.getElementById('wp-preview-frame');
zoomBtn?.addEventListener('click', () => {
  const active = previewFrame?.classList.toggle('is-zoomed') || false;
  zoomBtn.classList.toggle('is-saved', active);
  zoomBtn.setAttribute('aria-pressed', String(active));
});

// Pin as site header backdrop
const pinBgBtn = document.getElementById('wp-pin-backdrop');
pinBgBtn?.addEventListener('click', () => {
  const thumb = pinBgBtn.getAttribute('data-thumb');
  const header = document.querySelector<HTMLElement>('.site-header');
  if (!header || !thumb) return;
  const active = pinBgBtn.getAttribute('aria-pressed') !== 'true';
  pinBgBtn.setAttribute('aria-pressed', String(active));
  pinBgBtn.classList.toggle('is-saved', active);
  header.classList.toggle('is-backdrop-pinned', active);
  if (active) header.style.setProperty('--header-backdrop', `url("${thumb}")`);
  else header.style.removeProperty('--header-backdrop');
  win.whToast?.(active ? 'Pinned as header backdrop' : 'Header backdrop cleared');
});

// AMOLED Black % calculation on 32x32 sample canvas
const amoledEl = document.getElementById('wp-amoled-pct');
if (amoledEl && mainImg) {
  const measureBlack = () => {
    try {
      const c = document.createElement('canvas');
      c.width = 32;
      c.height = 32;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(mainImg, 0, 0, 32, 32);
      const data = ctx.getImageData(0, 0, 32, 32).data;
      let darkPx = 0;
      const total = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (luma <= 18) darkPx++;
      }
      const pct = Math.round((darkPx / total) * 100);
      // Only worth a row when the picture has real black areas; "0%" is noise.
      if (pct < 20) return;
      amoledEl.textContent = pct >= 40 ? `${pct}% (OLED friendly)` : `${pct}%`;
      amoledEl.hidden = false;
      if (amoledEl.previousElementSibling) (amoledEl.previousElementSibling as HTMLElement).hidden = false;
    } catch {
      // The row stays hidden if the picture cannot be read.
    }
  };
  if (mainImg.complete && mainImg.naturalWidth) measureBlack();
  else mainImg.addEventListener('load', measureBlack, { once: true });
}

// Keyboard shortcut D = Download recommended size
document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.metaKey || e.ctrlKey || e.altKey || hasOpenModal()) return;
  if (e.key.toLowerCase() === 'd') {
    const primaryDl = document.getElementById('wp-dl-primary') as HTMLAnchorElement | null;
    if (primaryDl) {
      e.preventDefault();
      primaryDl.click();
    }
  }
});

// Recently viewed section (last 4 viewed wallpapers)
const recSec = document.getElementById('wp-recent-section');
const recGrid = document.getElementById('wp-recent-grid');
if (recSec && recGrid) {
  const curSlug = recGrid.getAttribute('data-current-slug') || '';
  try {
    const raw = JSON.parse(localStorage.getItem('wh_recent_wallpapers_v1') || '[]');
    const others: string[] = (Array.isArray(raw) ? raw : []).filter((s: unknown) => typeof s === 'string' && s && s !== curSlug).slice(0, 4);
    if (others.length > 0) {
      fetch('/search-index.json')
        .then((r) => (r.ok ? r.json() : []))
        .then((all: SearchIndexItem[]) => {
          const bySlug = new Map(all.map((w) => [w.slug, w]));
          const items = others.map((s) => bySlug.get(s)).filter((w): w is SearchIndexItem => Boolean(w));
          if (!items.length) return;
          const esc = (s: string) =>
            String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
          recGrid.innerHTML = items
            .map((w) => {
              const th = Math.round((600 * w.height) / w.width);
              return `<article class="card" style="background:${/^#[0-9a-f]{6}$/i.test(w.color) ? w.color : '#181818'}">
                <a class="card-link" href="/wallpaper/${encodeURIComponent(w.slug)}/" aria-label="${esc(w.title)}">
                  <img class="card-img is-loaded" src="${esc(w.thumb)}" alt="${esc(w.title)}" width="600" height="${th}" loading="lazy" decoding="async" />
                  <span class="card-overlay"><span class="card-title">${esc(w.title)}</span><span class="card-sub">${esc(w.category)} · ${w.width}×${w.height}</span></span>
                </a>
              </article>`;
            })
            .join('');
          recSec.hidden = false;
        })
        .catch(() => {});
    }
  } catch {}
}
