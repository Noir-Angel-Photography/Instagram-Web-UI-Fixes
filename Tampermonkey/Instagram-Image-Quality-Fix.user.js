// ==UserScript==
// @name         Instagram Image Quality Fix + Extras
// @namespace    https://www.noirangel.photo
// @version      2.2
// @description  Prevents Instagram from using srcset attributes anywhere on the site to load downscaled, lower-quality images. Also adds an status icon, an informational overlay, and a lightbox view for viewing photos in a larger view.
// @author       Noir Angel
// @match        https://www.instagram.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=instagram.com
// @grant        none
// @run-at       document-start
// @updateURL    https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Image-Quality-Fix.user.js
// @downloadURL  https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Image-Quality-Fix.user.js
// @supportURL   https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/issues
// ==/UserScript==

function main() {
    'use strict';

    // ---------------------------------------------------------------------
    // Settings. If Instagram changes something, look here first.
    // ---------------------------------------------------------------------
    const ZOOM_SPEED = 0.005;
    const MIN_SCALE = 0.02;
    const MAX_SCALE = 25;
    const REPORTED_WINDOW = '10000x10000'; // Window size to report to Instagram, larger than any photo it serves. See section 0
    const MIN_PHOTO_WIDTH = 150; // Anything narrower is an avatar or icon, not a post photo

    // Labels Instagram puts on its icons (English UI)
    const labelSelector = (...labels) => labels.map(l => `svg[aria-label="${l}"]`).join(',');
    const LIKE = labelSelector('Like', 'Unlike');
    const OTHER_ACTIONS = labelSelector('Comment', 'Repost', 'Share', 'Share Post', 'Direct');
    const SAVE = labelSelector('Save', 'Remove');

    // ---------------------------------------------------------------------
    // 0. Ask for full size photos
    //
    // Instagram saves the size of the browser window in a cookie called "wd", and
    // its server uses that to decide which copies of a photo to offer. In a small
    // window even src is a reduced copy, and the page never learns the address of
    // the full one. So always report a large window, whatever Instagram writes.
    // ---------------------------------------------------------------------
    const cookieProperty = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
    Object.defineProperty(document, 'cookie', {
        configurable: true,
        get() { return cookieProperty.get.call(document); },
        set(value) {
            cookieProperty.set.call(document, String(value).replace(/^(\s*wd=)\d+x\d+/, `$1${REPORTED_WINDOW}`));
        }
    });
    document.cookie = `wd=${REPORTED_WINDOW}; path=/; domain=.instagram.com; secure; max-age=604800`;

    // Reduced copies have their size in the address, such as "p720x720" or "s1080x1080"
    const isReducedCopy = (url) => /[?&]stp=[^&]*_[ps]\d+x\d+/.test(url);

    // ---------------------------------------------------------------------
    // 1. Block srcset
    //
    // Instagram's code adds srcset by calling setAttribute(). Intercepting that
    // call means the browser never sees the scaled copies, so it cannot start
    // downloading one. The observer further down catches images that arrive
    // already written into the page's HTML.
    // ---------------------------------------------------------------------
    const blockedSrcset = new WeakMap(); // img -> the srcset text that was blocked
    const nativeSetAttribute = Element.prototype.setAttribute;

    const largestCandidate = (srcset) => {
        let best = '', bestSize = -1;
        // Instagram separates entries with a bare comma, so go by the size that ends each one
        for (const [, url, size] of srcset.matchAll(/(\S+)\s+([\d.]+[wx])\s*(?:,|$)/g)) {
            const value = parseFloat(size) || 0;
            if (url && value > bestSize) { best = url; bestSize = value; }
        }
        return best;
    };

    const blockSrcset = (img, srcset) => {
        if (!srcset) return;
        blockedSrcset.set(img, srcset);
        // Safety net: never leave an image blank if it only had a srcset
        setTimeout(() => {
            if (!img.getAttribute('src')) nativeSetAttribute.call(img, 'src', largestCandidate(srcset));
        }, 0);
        scheduleScan();
    };

    Element.prototype.setAttribute = function(name, value) {
        if (this instanceof HTMLImageElement && String(name).toLowerCase() === 'srcset') {
            blockSrcset(this, String(value));
            return;
        }
        return nativeSetAttribute.apply(this, arguments);
    };

    const srcsetProperty = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'srcset');
    if (srcsetProperty && srcsetProperty.set) {
        Object.defineProperty(HTMLImageElement.prototype, 'srcset', {
            ...srcsetProperty,
            set(value) { blockSrcset(this, String(value)); }
        });
    }

    const stripSrcset = (img) => {
        if (!img.hasAttribute('srcset')) return;
        const srcset = img.getAttribute('srcset');
        img.removeAttribute('srcset');
        blockSrcset(img, srcset);
    };

    // Instagram reuses <img> elements, so only count the block if it was for the photo shown now.
    // Every size of a photo shares one file name.
    const wasIntervened = (img) => {
        const srcset = blockedSrcset.get(img);
        if (!srcset) return false;
        const fileName = img.src.split('?')[0].split('/').pop();
        return srcset.includes(fileName);
    };

    // ---------------------------------------------------------------------
    // 2. Find posts
    //
    // Nothing here uses Instagram's generated class names, which change often.
    // It starts from the Like icon and works outwards.
    // ---------------------------------------------------------------------

    // The element whose children are the Like / Comment / Repost / Share buttons
    const findActionRow = (likeIcon) => {
        let el = likeIcon.parentElement;
        while (el && el !== document.body) {
            if (el.querySelectorAll(LIKE).length > 1) return null; // A comment's heart, not the post's
            if (el.querySelector(OTHER_ACTIONS) || el.querySelector(SAVE)) return el;
            el = el.parentElement;
        }
        return null;
    };

    // GIFs in comments also count as large images. Their nearest Like icon is the
    // comment's own heart, while a post photo's nearest one is in the action row.
    const isInComment = (el, row) => {
        let p = el.parentElement;
        while (p && !p.querySelector(LIKE)) p = p.parentElement;
        return !!p && !p.contains(row);
    };

    const getMedia = (root, row) => Array.from(root.querySelectorAll('img, video')).filter(el =>
        el.getBoundingClientRect().width >= MIN_PHOTO_WIDTH &&
        !el.closest('a') && // Links to other posts
        el.alt !== 'GIF' &&
        !isInComment(el, row)
    );

    // The smallest element holding both the action row and the post's photo
    const findPost = (row) => {
        let el = row.parentElement;
        while (el && el !== document.body) {
            if (getMedia(el, row).length) return el;
            if (el.matches('article, main, [role="dialog"]')) return null;
            el = el.parentElement;
        }
        return null;
    };

    // How much of an element shows after its containers crop it. Carousel slides
    // that are off to the side come out as 0.
    const visibleArea = (el, root) => {
        const r = el.getBoundingClientRect();
        let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
        for (let p = el.parentElement; p && p !== root.parentElement; p = p.parentElement) {
            if (getComputedStyle(p).overflowX === 'visible') continue;
            const c = p.getBoundingClientRect();
            left = Math.max(left, c.left); right = Math.min(right, c.right);
            top = Math.max(top, c.top); bottom = Math.min(bottom, c.bottom);
        }
        return Math.max(0, right - left) * Math.max(0, bottom - top);
    };

    // The photo currently on show, or null if it is a video
    const getVisiblePhoto = (row) => {
        const post = findPost(row);
        if (!post) return null;
        let best = null, bestArea = 0;
        getMedia(post, row).forEach(el => {
            const area = visibleArea(el, post);
            if (area > bestArea || (area === bestArea && area > 0 && el.tagName === 'VIDEO')) { best = el; bestArea = area; }
        });
        return best && best.tagName === 'IMG' ? best : null;
    };

    // ---------------------------------------------------------------------
    // 3. Badge
    // ---------------------------------------------------------------------
    const TOOLTIPS = {
        loading: 'Forcing full resolution...',
        forced: 'Full resolution image loaded',
        native: 'Native quality: No intervention required',
        reduced: 'Reduced copy: Instagram did not offer a larger one. Try refreshing'
    };

    const createElement = (tag, className, text) => {
        const el = document.createElement(tag);
        if (className) el.className = className;
        if (text) el.textContent = text;
        return el;
    };

    let hoveredBadge = null;

    const createBadge = () => {
        const badge = createElement('div', 'ig-hd-badge');
        badge.setAttribute('role', 'button');
        badge.append(createElement('span', 'ig-hd-badge-text', 'HD'), createElement('div', 'ig-hd-tooltip'));
        badge.addEventListener('mouseenter', () => { hoveredBadge = badge; updateOverlay(); });
        badge.addEventListener('mouseleave', hideOverlay);
        badge.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const photo = badge.parentElement && getVisiblePhoto(badge.parentElement);
            if (photo) openLightbox(photo.src);
        });
        return badge;
    };

    const updateBadge = (badge, photo) => {
        const display = photo ? '' : 'none';
        if (badge.style.display !== display) badge.style.display = display;
        if (!photo) return;
        const loaded = photo.complete && photo.naturalWidth > 0;
        const state = isReducedCopy(photo.src) ? 'reduced' : !wasIntervened(photo) ? 'native' : loaded ? 'forced' : 'loading';
        if (badge.dataset.state === state) return;
        badge.dataset.state = state;
        badge.querySelector('.ig-hd-tooltip').textContent = TOOLTIPS[state];
    };

    const placeBadge = (row) => {
        const badges = Array.from(row.children).filter(c => c.classList.contains('ig-hd-badge'));
        const photo = getVisiblePhoto(row);
        if (!badges.length && !photo) return;
        const badge = badges.shift() || createBadge();
        badges.forEach(extra => extra.remove());

        // Goes after the last action button, and so after its counter too
        const buttons = Array.from(row.children).filter(c => c !== badge && (c.querySelector(LIKE) || c.querySelector(OTHER_ACTIONS)));
        const last = buttons[buttons.length - 1];
        if (last && badge.previousElementSibling !== last) last.after(badge);
        updateBadge(badge, photo);
    };

    // ---------------------------------------------------------------------
    // 4. Resolution overlay
    // ---------------------------------------------------------------------
    let overlay = null;

    const hideOverlay = () => {
        hoveredBadge = null;
        if (overlay) overlay.classList.remove('is-visible');
    };

    const updateOverlay = () => {
        if (!hoveredBadge) return;
        const photo = hoveredBadge.isConnected ? getVisiblePhoto(hoveredBadge.parentElement) : null;
        if (!photo) { hideOverlay(); return; }
        if (!overlay) {
            overlay = createElement('div', 'ig-hd-overlay');
            document.body.appendChild(overlay);
        }
        // Line up with the visible frame, even if the slide is still moving
        const rect = photo.getBoundingClientRect();
        overlay.style.top = `${Math.max(rect.top, 0) + 15}px`;
        overlay.style.left = `${rect.left + 15}px`;
        overlay.classList.add('is-visible');

        // With srcset gone, this is the true size of the file. It is 0 until the photo starts to arrive.
        const { naturalWidth: width, naturalHeight: height } = photo;
        const size = `${width}x${height} ${isReducedCopy(photo.src)}`;
        if (overlay.dataset.size === size) return; // Already showing this
        overlay.dataset.size = size;
        if (!width) { overlay.replaceChildren(createElement('span', '', 'Checking...')); return; }
        const gcd = (a, b) => b ? gcd(b, a % b) : a;
        const divisor = gcd(width, height);
        overlay.replaceChildren(
            createElement('span', '', isReducedCopy(photo.src) ? 'Reduced Copy' : 'Full Resolution'), `${width} x ${height}`,
            createElement('span', '', 'Aspect Ratio'), `${width / divisor}:${height / divisor}`
        );
    };

    // ---------------------------------------------------------------------
    // 5. Lightbox
    // ---------------------------------------------------------------------
    const view = { scale: 1, x: 0, y: 0, dragging: false, startX: 0, startY: 0, pinch: 0 };
    let lightbox = null;
    let lightboxImg = null;

    const isLightboxOpen = () => !!lightbox && lightbox.classList.contains('is-open');
    const applyView = () => { lightboxImg.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`; };

    const centerImage = (scale) => {
        const { naturalWidth: w, naturalHeight: h } = lightboxImg;
        if (!w) return;
        view.scale = scale || Math.min((document.documentElement.clientWidth - 60) / w, (window.innerHeight - 60) / h);
        view.x = (document.documentElement.clientWidth - w * view.scale) / 2;
        view.y = (window.innerHeight - h * view.scale) / 2;
        applyView();
    };

    const zoomAt = (x, y, factor) => {
        const previous = view.scale;
        view.scale = Math.min(Math.max(MIN_SCALE, previous * factor), MAX_SCALE);
        const actual = view.scale / previous;
        view.x = x - (x - view.x) * actual;
        view.y = y - (y - view.y) * actual;
        applyView();
    };

    const closeLightbox = () => {
        lightbox.classList.remove('is-open');
        view.dragging = false;
        document.body.style.overflow = '';
    };

    const createLightbox = () => {
        lightbox = createElement('div', 'ig-hd-lightbox');
        lightboxImg = createElement('img', 'ig-hd-lb-img');
        const controls = createElement('div', 'ig-hd-lb-ui');
        const addButton = (text, onClick, className = '') => {
            const button = createElement('button', `ig-hd-lb-btn ${className}`, text);
            button.addEventListener('click', onClick);
            controls.appendChild(button);
        };
        addButton('Fit Screen', () => centerImage());
        addButton('1:1 Pixels', () => centerImage(1 / (window.devicePixelRatio || 1)));
        addButton('Close (Esc)', closeLightbox, 'ig-hd-lb-close');
        lightbox.append(controls, lightboxImg);
        document.body.appendChild(lightbox);
        lightboxImg.addEventListener('load', () => { centerImage(); lightboxImg.style.visibility = ''; });

        const startDrag = (point) => {
            view.dragging = true;
            view.startX = point.clientX - view.x;
            view.startY = point.clientY - view.y;
        };
        const drag = (point) => {
            if (!view.dragging) return;
            view.x = point.clientX - view.startX;
            view.y = point.clientY - view.startY;
            applyView();
        };
        const touchDistance = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

        lightbox.addEventListener('mousedown', (e) => { if (!controls.contains(e.target)) startDrag(e); });
        window.addEventListener('mousemove', drag);
        window.addEventListener('mouseup', () => { view.dragging = false; });

        lightbox.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1) startDrag(e.touches[0]);
            else if (e.touches.length === 2) { view.dragging = false; view.pinch = touchDistance(e.touches); }
        }, { passive: true });
        lightbox.addEventListener('touchmove', (e) => {
            e.preventDefault();
            if (e.touches.length === 1) drag(e.touches[0]);
            else if (e.touches.length === 2 && view.pinch) {
                const distance = touchDistance(e.touches);
                zoomAt((e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2, distance / view.pinch);
                view.pinch = distance;
            }
        }, { passive: false });
        lightbox.addEventListener('touchend', (e) => {
            view.pinch = 0;
            if (e.touches.length === 1) startDrag(e.touches[0]); else view.dragging = false;
        });

        lightbox.addEventListener('wheel', (e) => {
            e.preventDefault();
            zoomAt(e.clientX, e.clientY, Math.max(0.1, 1 - e.deltaY * ZOOM_SPEED));
        }, { passive: false });
    };

    const openLightbox = (url) => {
        if (!lightbox) createLightbox();
        hideOverlay();
        lightbox.classList.add('is-open');
        document.body.style.overflow = 'hidden';
        lightboxImg.style.visibility = 'hidden'; // Until it is loaded and centered
        lightboxImg.src = url;
    };

    // While the lightbox is open, keep Esc and the arrow keys from reaching the post behind it
    window.addEventListener('keydown', (e) => {
        if (!isLightboxOpen() || !['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        if (e.key === 'Escape') closeLightbox();
    }, true);

    // ---------------------------------------------------------------------
    // 6. Keep everything up to date
    // ---------------------------------------------------------------------
    let scanTimer = null;

    const scan = () => {
        scanTimer = null;
        // Added here because the page can still be completely empty when the script starts
        if (!style.isConnected && document.head) document.head.appendChild(style);
        document.querySelectorAll(LIKE).forEach(icon => {
            const row = findActionRow(icon);
            if (row) placeBadge(row);
        });
        updateOverlay();
    };

    // Function declaration on purpose: section 1 can call it before this line has run
    function scheduleScan() {
        if (!scanTimer) scanTimer = setTimeout(scan, 100);
    }

    new MutationObserver((mutations) => {
        mutations.forEach(m => {
            if (m.type === 'attributes') { if (m.target.tagName === 'IMG') stripSrcset(m.target); return; }
            m.addedNodes.forEach(node => {
                if (node.nodeType !== Node.ELEMENT_NODE) return;
                if (node.tagName === 'IMG') stripSrcset(node);
                else node.querySelectorAll('img[srcset]').forEach(stripSrcset);
            });
        });
        scheduleScan();
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['srcset', 'src'] });

    // Images finishing loading, and carousels moving to another slide
    ['load', 'transitionend'].forEach(type => document.addEventListener(type, scheduleScan, true));
    setInterval(() => { if (!document.hidden) scheduleScan(); }, 1000);
    window.addEventListener('scroll', hideOverlay, { passive: true });
    window.addEventListener('resize', hideOverlay, { passive: true });

    // ---------------------------------------------------------------------
    // 7. Styles
    // ---------------------------------------------------------------------
    const style = document.createElement('style');
    style.textContent = `
        .ig-hd-badge {
            position: relative; display: inline-flex; align-items: center; justify-content: center;
            align-self: center; flex: none; width: 40px; height: 40px; cursor: pointer; transition: transform 0.1s ease-out;
        }
        .ig-hd-badge:hover { transform: scale(1.05); }
        .ig-hd-badge-text {
            font-size: 10px; font-weight: 800; line-height: 1; padding: 2px 3px;
            border: 1.5px solid currentColor; border-radius: 4px; transition: color 0.1s ease;
        }
        .ig-hd-badge[data-state="loading"] .ig-hd-badge-text { color: #0095f6; }
        .ig-hd-badge[data-state="forced"] .ig-hd-badge-text { color: #00c853; }
        .ig-hd-badge[data-state="reduced"] .ig-hd-badge-text { color: #ff9500; }
        .ig-hd-badge[data-state="native"] .ig-hd-badge-text { color: #8e8e8e; opacity: 0.6; border-style: dotted; }
        .ig-hd-tooltip {
            position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%) translateY(-8px);
            background: #121212; color: #fff; border: 1px solid #333; padding: 5px 10px; border-radius: 6px;
            font-size: 11px; font-weight: 600; white-space: nowrap; pointer-events: none;
            opacity: 0; transition: opacity 0.15s ease, transform 0.15s ease; z-index: 10000;
        }
        .ig-hd-badge:hover .ig-hd-tooltip { opacity: 1; transform: translateX(-50%) translateY(-2px); }
        .ig-hd-overlay {
            position: fixed; display: none; background: rgba(18, 18, 18, 0.95); color: #fff; padding: 10px 14px;
            border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.2); backdrop-filter: blur(8px);
            font: 700 12px/1.4 sans-serif; pointer-events: none; z-index: 2147483646;
        }
        .ig-hd-overlay.is-visible { display: block; }
        .ig-hd-overlay span { display: block; color: #00c853; font-size: 10px; text-transform: uppercase; margin-bottom: 2px; }
        .ig-hd-lightbox {
            position: fixed; inset: 0; display: none; overflow: hidden; background: rgba(0, 0, 0, 0.98);
            z-index: 2147483647; user-select: none; touch-action: none; cursor: grab;
        }
        .ig-hd-lightbox.is-open { display: block; }
        .ig-hd-lightbox:active { cursor: grabbing; }
        .ig-hd-lb-img { position: absolute; top: 0; left: 0; max-width: none; max-height: none; transform-origin: 0 0; will-change: transform; pointer-events: none; }
        .ig-hd-lb-ui { position: absolute; top: 20px; right: 20px; display: flex; gap: 10px; z-index: 1; }
        .ig-hd-lb-btn {
            background: rgba(30, 30, 30, 0.95); color: #fff; border: 1px solid rgba(255, 255, 255, 0.2);
            padding: 10px 18px; border-radius: 8px; cursor: pointer; font: 700 12px sans-serif; transition: background 0.2s;
        }
        .ig-hd-lb-btn:hover { background: #0095f6; }
        .ig-hd-lb-btn.ig-hd-lb-close { background: #cc3333; }
    `;
    scheduleScan();
}

// TamperMonkey can't run scripts inside of the page in Safari, because of Instagram's security policy. It runs them
// beside it instead, where they can't change how Instagram works. Loading the script from a blob is allowed.
(function() {
    const besidePage = (typeof GM_info === 'object' && GM_info && GM_info.sandboxMode && GM_info.sandboxMode !== 'raw')
        || /^Apple/.test(navigator.vendor);
    if (!besidePage) { main(); return; }
    const url = URL.createObjectURL(new Blob([`(${main})();`], { type: 'text/javascript' }));
    const script = document.createElement('script');
    const clean = () => { script.remove(); URL.revokeObjectURL(url); };
    script.onload = clean;
    script.onerror = () => { clean(); main(); }; // Better than nothing
    script.async = false;
    script.src = url;
    const add = () => {
        const parent = document.head || document.documentElement;
        if (parent) parent.appendChild(script);
        return !!parent;
    };
    // Safari can start scripts before there is anything on the page to add to
    if (!add()) new MutationObserver((_, observer) => { if (add()) observer.disconnect(); }).observe(document, { childList: true });
})();
