// ==UserScript==
// @name         Instagram Post Page Layout Fix
// @namespace    https://www.noirangel.photo
// @version      1.0
// @description  Makes the photo or video fill the window on Instagram's standalone post pages, instead of a small box with huge margins, and moves "More posts from" below it.
// @author       Noir Angel
// @match        https://www.instagram.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=instagram.com
// @grant        none
// @run-at       document-start
// @updateURL    https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Post-Page-Layout-Fix.user.js
// @downloadURL  https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Post-Page-Layout-Fix.user.js
// @supportURL   https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/issues
// ==/UserScript==

(function() {
    'use strict';

    // ---------------------------------------------------------------------
    // Settings
    // ---------------------------------------------------------------------
    const GAP = '24px';                                // Space around the post
    const SIDEBAR_WIDTH = 'clamp(335px, 24vw, 500px)'; // Comments column

    const POST_PATH = /^\/(?:[^/]+\/)?(?:p|reel|tv)\/[^/]+/; // /p/ID/ and /username/p/ID/
    const PART = 'data-ig-layout';
    const root = document.documentElement;

    // Instagram's generated class names change often, so the parts of the page are found
    // by how they are nested, then labelled with an attribute for the styles to use:
    //   main > page > post > ... > row > (media + sidebar)
    //   main > page > more > ... > grid > rows of thumbnails
    const findParts = () => {
        const main = document.querySelector('main');
        if (!main) return null;
        const media = Array.from(main.querySelectorAll('img, video')).find(el =>
            !el.closest('a') && el.getBoundingClientRect().width >= 150);
        if (!media) return null;

        // The buttons and the comment box are in <section>s, all of them in the sidebar
        let mediaColumn = media;
        while (mediaColumn.parentElement !== main && !mediaColumn.parentElement.querySelector('section')) mediaColumn = mediaColumn.parentElement;
        const row = mediaColumn.parentElement;
        if (row === main) return null;
        const sidebar = Array.from(row.children).find(el => el !== mediaColumn && el.querySelector('section'));
        if (!sidebar) return null;

        let page = row, post = row;
        while (page.parentElement !== main) { post = page; page = page.parentElement; }
        if (page === row) return null;
        const more = Array.from(page.children).filter(el => el !== post && el.querySelector('a img')).pop();

        const thumbnails = more ? Array.from(more.querySelectorAll('a img')) : [];
        let grid = thumbnails[0] || null;
        while (grid && !thumbnails.every(el => grid.contains(el))) grid = grid.parentElement;
        if (thumbnails.length < 2 || grid === more) grid = null;
        return { page, post, row, media: mediaColumn, sidebar, more, grid };
    };

    // Width divided by height. This stays the same however large the photo, video or carousel is shown.
    const getRatio = (mediaColumn) => {
        const box = mediaColumn.firstElementChild.getBoundingClientRect();
        return box.height > 0 ? Math.round(box.width / box.height * 100) / 100 : 0;
    };

    // The menu down the left side, which sits on top of the page
    const getMenuWidth = () => {
        let el = document.querySelector('a[href="/"]');
        while (el && el !== document.body) {
            const r = el.getBoundingClientRect();
            if (r.left <= 1 && r.height > window.innerHeight * 0.9) return r.width < window.innerWidth / 2 ? r.width : 0;
            el = el.parentElement;
        }
        return 0;
    };

    let applied = '';

    const clear = () => {
        document.querySelectorAll(`[${PART}]`).forEach(el => el.removeAttribute(PART));
        applied = '';
    };

    const update = () => {
        timer = null;
        if (!style.isConnected && document.head) document.head.appendChild(style);
        const parts = POST_PATH.test(location.pathname) ? findParts() : null;
        const ratio = parts ? getRatio(parts.media) : 0;
        // On narrow windows Instagram stacks the comments under the photo. Leave that alone.
        const sideBySide = parts && getComputedStyle(parts.row).flexDirection === 'row' && window.innerWidth >= 768;
        if (!ratio || !sideBySide) { if (applied) clear(); return; }

        Object.entries(parts).forEach(([name, el]) => {
            if (el && el.getAttribute(PART) !== name) el.setAttribute(PART, name);
        });
        const menu = Math.round(getMenuWidth());
        const state = `${ratio} ${menu}`;
        if (state === applied) return;
        applied = state;
        root.style.setProperty('--ig-ratio', ratio);
        root.style.setProperty('--ig-menu', `${menu}px`);
        window.dispatchEvent(new Event('resize')); // Lets carousels measure themselves again
    };

    let timer = null;
    const schedule = () => { if (!timer) timer = setTimeout(update, 50); };

    const style = document.createElement('style');
    style.textContent = `
        [${PART}="page"] {
            --ig-sidebar: ${SIDEBAR_WIDTH};
            /* As wide as fits beside the comments, unless that makes it taller than the window */
            --ig-media: min(100vw - var(--ig-menu) - 3 * ${GAP} - var(--ig-sidebar), (100vh - 2 * ${GAP}) * var(--ig-ratio));
            --ig-width: calc(var(--ig-media) + var(--ig-sidebar));
            /* Centered in the window, but never under the menu */
            --ig-left: max(var(--ig-menu) + ${GAP}, (100vw - var(--ig-width)) / 2);
            box-sizing: border-box !important; width: 100% !important; max-width: none !important;
            margin: 0 !important; padding: ${GAP} 0 !important;
        }
        [${PART}="post"] {
            width: var(--ig-width) !important; max-width: none !important; margin: 0 0 ${GAP} var(--ig-left) !important;
        }
        [${PART}="row"] { width: 100% !important; max-width: none !important; }
        [${PART}="media"] {
            flex: none !important; box-sizing: border-box !important;
            width: var(--ig-media) !important; max-width: none !important; align-items: center !important;
        }
        [${PART}="sidebar"] { flex: none !important; width: var(--ig-sidebar) !important; max-width: none !important; }
        [${PART}="more"] {
            box-sizing: border-box !important; max-width: none !important; padding-top: 0 !important;
            width: var(--ig-width) !important; margin: 0 0 0 var(--ig-left) !important;
        }
        /* Put the thumbnails in one row when there is room, so they don't get huge */
        @media (min-width: 1600px) {
            [${PART}="grid"] { flex-direction: row !important; }
            [${PART}="grid"] > * { flex: 1 1 0 !important; min-width: 0 !important; }
        }
    `;

    new MutationObserver(schedule).observe(document, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    document.addEventListener('loadedmetadata', schedule, true);
    schedule();
})();
