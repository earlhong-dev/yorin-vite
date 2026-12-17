// Displays uploaded invitation files: images at their natural aspect ratio, PDFs page by page
// (rendered with pdf.js so it works on phones too, where inline PDF embeds don't). The original
// bytes are shown untouched — no recompression, no cropping.

import { h, icon } from './dom.js';

const PDFJS_VERSION = '4.4.168';
const PDFJS_BASE = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/`;
const MAX_PDF_PAGES = 40;

let pdfLibPromise = null;
function loadPdfJs() {
  if (!pdfLibPromise) {
    pdfLibPromise = import(/* webpackIgnore: true */ `${PDFJS_BASE}pdf.min.mjs`)
      .then((lib) => {
        // A same-origin blob wrapper lets the cross-origin CDN worker load as a module worker.
        const wrapper = new Blob([`import "${PDFJS_BASE}pdf.worker.min.mjs";`], { type: 'text/javascript' });
        lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(wrapper);
        return lib;
      })
      .catch((error) => {
        pdfLibPromise = null;
        throw error;
      });
  }
  return pdfLibPromise;
}

async function openPdf(blob) {
  const lib = await loadPdfJs();
  const data = new Uint8Array(await blob.arrayBuffer());
  return lib.getDocument({ data }).promise;
}

/** First page of a PDF as a small JPEG data URL for card thumbnails (null if it can't be rendered). */
export async function pdfThumbnail(blob, width = 420) {
  try {
    const pdf = await openPdf(blob);
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const url = canvas.toDataURL('image/jpeg', 0.78);
    pdf.destroy();
    return url;
  } catch (error) {
    console.warn('PDF thumbnail unavailable', error);
    return null;
  }
}

/** Downscaled JPEG data URL of an image blob for card thumbnails; also reports natural size. */
export async function imageThumbnail(blob, maxSide = 480) {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = { dataUrl: canvas.toDataURL('image/jpeg', 0.8), width: bitmap.width, height: bitmap.height };
    bitmap.close?.();
    return result;
  } catch (error) {
    console.warn('Image thumbnail unavailable', error);
    return { dataUrl: null, width: 0, height: 0 };
  }
}

/**
 * Observes a sentinel element inside a vertical scroll flow and invokes `onReachEnd`
 * once the user has scrolled down to it (or it enters the viewport after scrolling).
 * Returns a cleanup function.
 */
function watchVerticalEnd(sentinel, readyPromise, onReachEnd) {
  if (!onReachEnd || !sentinel) return () => {};
  let disposed = false;
  let triggered = false;
  let observer = null;
  let rafId = 0;

  const check = () => {
    if (disposed || triggered || !sentinel.isConnected) return;
    const rect = sentinel.getBoundingClientRect();
    const inView = rect.top <= window.innerHeight + 24;
    const scrollable = document.documentElement.scrollHeight > window.innerHeight + 40;
    if (inView && (!scrollable || window.scrollY > 20)) {
      triggered = true;
      cleanup();
      onReachEnd();
    }
  };

  const cleanup = () => {
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    document.removeEventListener('scroll', check, true);
    window.removeEventListener('resize', check);
    observer?.disconnect();
    observer = null;
  };

  const attach = () => {
    if (disposed) return;
    if (!sentinel.isConnected) {
      rafId = requestAnimationFrame(attach);
      return;
    }
    rafId = 0;
    document.addEventListener('scroll', check, { passive: true, capture: true });
    window.addEventListener('resize', check, { passive: true });
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) check();
        },
        { threshold: 0 },
      );
      observer.observe(sentinel);
    }
  };

  Promise.resolve(readyPromise).then(attach);

  return cleanup;
}

/**
 * Builds a viewer element for a file blob. Returns { el, ready, destroy }.
 *   kind: 'image' | 'pdf'
 */
export function createFileViewer(blob, { kind, name = 'Invitation', width = 0, height = 0, onReachEnd } = {}) {
  const urls = [];
  let destroyed = false;
  let pdfDoc = null;
  let cleanupEnd = null;
  const objectUrl = () => {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    return url;
  };

  if (kind !== 'pdf') {
    const img = h('img', { class: 'file-image', alt: name, decoding: 'async' });
    if (width > 0 && height > 0) {
      img.style.aspectRatio = `${width} / ${height}`;
      img.dataset.orient = width > height ? 'landscape' : 'portrait';
    }
    const ready = new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (img.naturalWidth && img.naturalHeight) {
          img.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
          img.dataset.orient = img.naturalWidth > img.naturalHeight ? 'landscape' : 'portrait';
        }
        resolve();
      };
      const onLoad = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(finish, finish);
        } else {
          finish();
        }
      };
      img.addEventListener('load', onLoad, { once: true });
      img.addEventListener('error', finish, { once: true });
      img.src = objectUrl();
      if (img.complete) onLoad();
    });
    return {
      el: h('div', { class: 'file-viewer file-viewer-image' }, img),
      ready,
      destroy: () => {
        destroyed = true;
        urls.forEach(URL.revokeObjectURL);
      },
    };
  }

  const pages = h('div', { class: 'pdf-pages' });
  const status = h('div', { class: 'pdf-status muted' }, 'Loading PDF…');
  const el = h('div', { class: 'file-viewer file-viewer-pdf' }, status, pages);

  const ready = (async () => {
    try {
      pdfDoc = await openPdf(blob);
      const count = Math.min(pdfDoc.numPages, MAX_PDF_PAGES);
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      for (let n = 1; n <= count; n += 1) {
        if (destroyed) return;
        const page = await pdfDoc.getPage(n);
        const base = page.getViewport({ scale: 1 });
        // Render at a crisp width regardless of screen size; CSS scales it down to fit.
        const targetWidth = Math.max(900, Math.min(1600, (el.clientWidth || 600) * dpr));
        const viewport = page.getViewport({ scale: targetWidth / base.width });
        const canvas = h('canvas', { class: 'pdf-page', 'aria-label': `Page ${n} of ${pdfDoc.numPages}` });
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        pages.append(canvas);
        await page.render({ canvasContext: ctx, viewport }).promise;
        if (n === 1) status.remove();
      }
      status.remove();
      if (pdfDoc.numPages > MAX_PDF_PAGES) pages.append(h('p', { class: 'muted center' }, `Showing the first ${MAX_PDF_PAGES} pages.`));
      if (onReachEnd && count > 1 && !destroyed) {
        const sentinel = h('div', { class: 'viewer-end-sentinel', 'aria-hidden': 'true' });
        pages.append(sentinel);
        cleanupEnd = watchVerticalEnd(sentinel, Promise.resolve(), onReachEnd);
      }
    } catch (error) {
      if (destroyed) return;
      console.warn('PDF preview failed', error);
      status.className = 'pdf-status pdf-fallback';
      status.replaceChildren(
        h('p', {}, 'We couldn’t display this PDF here.'),
        h('a', { class: 'btn btn-secondary', href: objectUrl(), target: '_blank', rel: 'noopener noreferrer' }, 'Open PDF in a new tab'),
      );
    }
  })();

  return {
    el,
    ready,
    destroy: () => {
      destroyed = true;
      cleanupEnd?.();
      pdfDoc?.destroy?.();
      urls.forEach(URL.revokeObjectURL);
    },
  };
}

/**
 * Displays 1 or more uploaded files in the configured layout ('vertical' | 'horizontal' | 'flip').
 * `items` = [{ blob, kind, name, width?, height? }]
 */
export function createMultiFileViewer(items, { defaultLayout = 'vertical', onReachEnd } = {}) {
  if (items.length === 1) {
    const single = items[0];
    return createFileViewer(single.blob, {
      kind: single.kind,
      name: single.name,
      width: single.width,
      height: single.height,
      onReachEnd,
    });
  }

  const viewers = items.map((item) =>
    createFileViewer(item.blob, {
      kind: item.kind,
      name: item.name,
      width: item.width,
      height: item.height,
    }),
  );
  const allReady = Promise.all(viewers.map((v) => v.ready));
  const layout = ['vertical', 'horizontal', 'flip'].includes(defaultLayout) ? defaultLayout : 'vertical';
  let index = 0;

  function buildPagination(isVertical, onSelect) {
    const prevBtn = h(
      'button',
      {
        type: 'button',
        class: 'slide-nav-btn',
        'aria-label': 'Previous page',
      },
      icon('chevronLeft', 15),
    );
    const nextBtn = h(
      'button',
      {
        type: 'button',
        class: 'slide-nav-btn',
        'aria-label': 'Next page',
      },
      icon('chevronRight', 15),
    );
    if (isVertical) {
      prevBtn.classList.add('is-vertical');
      nextBtn.classList.add('is-vertical');
    }
    const dotBtns = items.map((_, i) =>
      h('button', {
        type: 'button',
        class: `slide-dot${i === 0 ? ' active' : ''}`,
        role: 'tab',
        'aria-label': `Page ${i + 1} of ${items.length}`,
        'aria-selected': String(i === 0),
      }),
    );
    const dotsWrap = h('div', { class: 'slide-dots', role: 'tablist', 'aria-label': 'Pages' }, ...dotBtns);
    const el = h(
      'div',
      { class: `slide-pagination${isVertical ? ' is-vertical' : ''}` },
      prevBtn,
      dotsWrap,
      nextBtn,
    );

    prevBtn.addEventListener('click', () => onSelect(index - 1));
    nextBtn.addEventListener('click', () => onSelect(index + 1));
    dotBtns.forEach((dot, i) => dot.addEventListener('click', () => onSelect(i)));

    const sync = (activeIndex) => {
      prevBtn.disabled = activeIndex === 0;
      nextBtn.disabled = activeIndex === items.length - 1;
      dotBtns.forEach((dot, i) => {
        const active = i === activeIndex;
        dot.classList.toggle('active', active);
        dot.setAttribute('aria-selected', String(active));
      });
    };
    sync(0);
    return { el, sync };
  }

  if (layout === 'flip') {
    let animating = false;
    const pageEls = viewers.map((v) =>
      h('div', { class: 'flip-page' }, h('div', { class: 'flip-sheet' }, v.el, h('div', { class: 'flip-sheen', 'aria-hidden': 'true' }))),
    );
    const stage = h('div', { class: 'flip-stage', tabindex: '0', 'aria-label': '3D flipbook viewer. Click left or right, swipe, or use arrow keys to turn pages.' }, pageEls[0]);
    const pag = buildPagination(false, (target) => go(target));

    function go(nextIndex) {
      if (animating || nextIndex < 0 || nextIndex >= items.length || nextIndex === index) return;
      const dir = nextIndex > index ? 'next' : 'prev';
      const outgoing = pageEls[index];
      const incoming = pageEls[nextIndex];
      index = nextIndex;
      pag.sync(index);

      animating = true;
      outgoing.classList.add(dir === 'next' ? 'flip-out-next' : 'flip-out-prev');
      incoming.classList.add(dir === 'next' ? 'flip-in-next' : 'flip-in-prev');
      if (dir === 'next') stage.prepend(incoming);
      else stage.append(incoming);

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        outgoing.classList.remove('flip-out-next', 'flip-out-prev');
        incoming.classList.remove('flip-in-next', 'flip-in-prev');
        if (outgoing.parentNode === stage) outgoing.remove();
        animating = false;
        if (index === items.length - 1) onReachEnd?.();
      };
      const lead = dir === 'next' ? outgoing : incoming;
      lead.addEventListener('animationend', finish, { once: true });
      setTimeout(finish, 360);
    }

    stage.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;
      const rect = stage.getBoundingClientRect();
      if (e.clientX - rect.left < rect.width / 2) go(index - 1);
      else go(index + 1);
    });
    stage.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
    });

    let touchStartX = null;
    stage.addEventListener('touchstart', (e) => { touchStartX = e.touches[0]?.clientX ?? null; }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (touchStartX === null) return;
      const dx = (e.changedTouches[0]?.clientX ?? touchStartX) - touchStartX;
      touchStartX = null;
      if (Math.abs(dx) > 40) go(dx < 0 ? index + 1 : index - 1);
    }, { passive: true });

    return {
      el: h('div', { class: 'multi-viewer multi-viewer-flip' }, stage, pag.el),
      ready: allReady,
      destroy: () => viewers.forEach((v) => v?.destroy?.()),
    };
  }

  let destroyed = false;

  const frameEls = viewers.map((v) => h('div', { class: 'multi-viewer-frame' }, v.el));

  if (layout === 'vertical') {
    const itemEls = frameEls.map((frame) => h('div', { class: 'multi-viewer-item' }, frame));
    const track = h('div', { class: 'multi-viewer-track multi-viewer-vertical' }, ...itemEls);

    const pag = buildPagination(true, (target) => {
      const clamped = Math.max(0, Math.min(items.length - 1, target));
      index = clamped;
      pag.sync(index);
      itemEls[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    const wrap = h(
      'div',
      { class: 'multi-viewer-vertical-wrap' },
      h('div', { class: 'multi-viewer-vertical-spacer', 'aria-hidden': 'true' }),
      track,
      h('div', { class: 'multi-viewer-vertical-rail' }, pag.el),
    );
    const rootEl = h('div', { class: 'multi-viewer multi-viewer-vertical-host' }, wrap);

    let scrollTarget = null;
    let rafId = 0;
    let mountRafId = 0;

    const findScrollParent = (node) => {
      let cur = node.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const style = getComputedStyle(cur);
        if (/(auto|scroll)/.test(style.overflowY)) return cur;
        cur = cur.parentElement;
      }
      return window;
    };

    const updateActiveFromScroll = () => {
      rafId = 0;
      if (destroyed || !track.isConnected) return;
      if (!scrollTarget) scrollTarget = findScrollParent(track);

      let best = index;
      const isWin = !scrollTarget || scrollTarget === window;
      const scrollTop = isWin ? window.scrollY : scrollTarget.scrollTop;
      const clientH = isWin ? window.innerHeight : scrollTarget.clientHeight;
      const scrollH = isWin ? document.documentElement.scrollHeight : scrollTarget.scrollHeight;

      if (scrollTop <= 8) {
        best = 0;
      } else if (scrollTop + clientH >= scrollH - 8) {
        best = itemEls.length - 1;
      } else {
        const mid = isWin
          ? window.innerHeight / 2
          : scrollTarget.getBoundingClientRect().top + clientH / 2;
        let bestDist = Infinity;
        itemEls.forEach((item, i) => {
          const r = item.getBoundingClientRect();
          const dist = Math.abs(r.top + r.height / 2 - mid);
          if (dist < bestDist) {
            bestDist = dist;
            best = i;
          }
        });
      }

      if (best !== index) {
        index = best;
        pag.sync(index);
      }
    };
    const onScroll = () => {
      if (!rafId) rafId = requestAnimationFrame(updateActiveFromScroll);
    };

    const attachScroll = () => {
      if (destroyed) return;
      if (!track.isConnected) {
        mountRafId = requestAnimationFrame(attachScroll);
        return;
      }
      mountRafId = 0;
      scrollTarget = findScrollParent(track);
      document.addEventListener('scroll', onScroll, { passive: true, capture: true });
      window.addEventListener('resize', onScroll, { passive: true });
      updateActiveFromScroll();
    };

    allReady.then(attachScroll);

    let cleanupEnd = null;
    if (onReachEnd) {
      const sentinel = h('div', { class: 'viewer-end-sentinel', 'aria-hidden': 'true' });
      itemEls[itemEls.length - 1].append(sentinel);
      cleanupEnd = watchVerticalEnd(sentinel, allReady, onReachEnd);
    }

    return {
      el: rootEl,
      ready: allReady,
      destroy: () => {
        destroyed = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (mountRafId) cancelAnimationFrame(mountRafId);
        document.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', onScroll);
        cleanupEnd?.();
        viewers.forEach((v) => v?.destroy?.());
      },
    };
  }

  let sliding = false;
  let reachedEnd = false;
  let wheelTimer = null;
  let slideTimer = null;

  const pageEls = frameEls.map((frame) => h('div', { class: 'slide-page' }, frame));
  const track = h('div', { class: 'slide-track' }, ...pageEls);
  const viewport = h(
    'div',
    {
      class: 'slide-viewport',
      tabindex: '0',
      'aria-roledescription': 'carousel',
      'aria-label': `Invitation pages, ${items.length} total. Scroll, swipe, or use pagination below.`,
    },
    track,
  );

  const pag = buildPagination(false, (target) => go(target));
  const pagination = pag.el;

  function applyTransform(dragPx = 0, animate = true) {
    track.style.transition = animate ? '' : 'none';
    track.style.transform = dragPx
      ? `translate3d(calc(${-index * 100}% + ${dragPx}px), 0, 0)`
      : `translate3d(${-index * 100}%, 0, 0)`;
  }

  function notifyEndIfNeeded() {
    if (!destroyed && !reachedEnd && index === items.length - 1) {
      reachedEnd = true;
      onReachEnd?.();
    }
  }

  function go(nextIndex, { immediate = false } = {}) {
    const clamped = Math.max(0, Math.min(items.length - 1, nextIndex));
    if (clamped === index) {
      applyTransform(0, true);
      return;
    }
    index = clamped;
    pag.sync(index);
    sliding = true;
    applyTransform(0, !immediate);

    clearTimeout(slideTimer);
    if (immediate) {
      sliding = false;
      notifyEndIfNeeded();
      return;
    }
    const finish = () => {
      if (destroyed) return;
      sliding = false;
      notifyEndIfNeeded();
    };
    const onEnd = (e) => {
      if (e.target !== track || e.propertyName !== 'transform') return;
      track.removeEventListener('transitionend', onEnd);
      clearTimeout(slideTimer);
      finish();
    };
    track.addEventListener('transitionend', onEnd);
    slideTimer = setTimeout(() => {
      track.removeEventListener('transitionend', onEnd);
      finish();
    }, 420);
  }

  viewport.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      go(index - 1);
    }
  });

  viewport.addEventListener(
    'wheel',
    (e) => {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 8) return;
      const dir = delta > 0 ? 1 : -1;
      const next = index + dir;
      if (next < 0 || next >= items.length) return;
      e.preventDefault();
      if (wheelTimer || sliding) return;
      wheelTimer = setTimeout(() => {
        wheelTimer = null;
      }, 420);
      go(next);
    },
    { passive: false },
  );

  let touchStart = null;
  let touchAxisLock = null;
  let lastDrag = 0;

  viewport.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      touchAxisLock = null;
      lastDrag = 0;
    },
    { passive: true },
  );

  viewport.addEventListener(
    'touchmove',
    (e) => {
      if (!touchStart || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - touchStart.x;
      const dy = e.touches[0].clientY - touchStart.y;
      if (!touchAxisLock && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        touchAxisLock = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      }
      if (touchAxisLock !== 'x') return;
      e.preventDefault();
      const atEdge = (index === 0 && dx > 0) || (index === items.length - 1 && dx < 0);
      lastDrag = atEdge ? dx * 0.25 : dx;
      applyTransform(lastDrag, false);
    },
    { passive: false },
  );

  const endTouch = () => {
    if (!touchStart) return;
    const matched = touchAxisLock === 'x';
    const drag = lastDrag;
    touchStart = null;
    touchAxisLock = null;
    lastDrag = 0;
    if (!matched) return;
    if (Math.abs(drag) > 36) go(drag < 0 ? index + 1 : index - 1);
    else applyTransform(0, true);
  };
  viewport.addEventListener('touchend', endTouch, { passive: true });
  viewport.addEventListener('touchcancel', endTouch, { passive: true });

  applyTransform(0, false);

  let mountRafId = 0;
  const syncViewportWidth = () => {
    if (destroyed) return;
    if (!viewport.isConnected) {
      mountRafId = requestAnimationFrame(syncViewportWidth);
      return;
    }
    mountRafId = 0;
    viewport.style.maxWidth = '';
    const maxW = Math.max(0, ...frameEls.map((f) => f.getBoundingClientRect().width));
    if (maxW > 0) {
      viewport.style.maxWidth = `min(100%, ${Math.ceil(maxW) + 24}px)`;
    }
  };
  allReady.then(syncViewportWidth);
  window.addEventListener('resize', syncViewportWidth, { passive: true });

  return {
    el: h('div', { class: 'multi-viewer multi-viewer-slide multi-viewer-slide-horizontal' }, viewport, pagination),
    ready: allReady,
    destroy: () => {
      destroyed = true;
      if (mountRafId) cancelAnimationFrame(mountRafId);
      window.removeEventListener('resize', syncViewportWidth);
      clearTimeout(wheelTimer);
      clearTimeout(slideTimer);
      viewers.forEach((v) => v?.destroy?.());
    },
  };
}
