// ==UserScript==
// @name         Instagram Post Page Layout Fix
// @namespace    https://www.noirangel.photo
// @version      1.2
// @description  Makes the photo or video fill the window on Instagram's standalone post pages, instead of a small box with huge margins, and moves "More posts from" below it. Also scales up posts in the main feed and the grid on profiles to fit the window.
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
    const SCALE_FEED = true;                           // Also scale up posts in the main feed
    const FEED_SIDEBAR = 'sticky';                     // Account and suggestions beside the feed: 'sticky' (stays on screen), 'normal' or 'hidden'
    const SCALE_PROFILE = true;                        // Also widen the grid on profiles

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

    // The menu down the left side, which sits on top of the page. It expands while the mouse is over
    // it, so use the narrowest width seen since the window was last resized.
    let menuWidth = null;
    const getMenuWidth = () => {
        let el = document.querySelector('a[href="/"]');
        while (el && el !== document.body) {
            const r = el.getBoundingClientRect();
            if (r.left <= 1 && r.height > window.innerHeight * 0.9) {
                const width = r.width < window.innerWidth / 2 ? r.width : 0;
                if (menuWidth === null || width < menuWidth) {
                    if (el.matches(':hover')) return menuWidth === null ? Math.min(width, 72) : menuWidth;
                    menuWidth = width;
                }
                return menuWidth;
            }
            el = el.parentElement;
        }
        return 0;
    };

    let applied = '';

    const clear = () => {
        document.querySelectorAll(`[${PART}]`).forEach(el => el.removeAttribute(PART));
        applied = '';
    };

    // ---------------------------------------------------------------------
    // Main feed
    //   main > row > (feed column > ... > list > articles) + suggestions
    //   article > ... > (header + media + buttons and caption)
    // ---------------------------------------------------------------------
    const FEED = 'data-ig-feed';
    const measured = new WeakMap(); // article -> its media box and sizes, measured before scaling

    const setAttr = (el, name) => { if (el.getAttribute(FEED) !== name) el.setAttribute(FEED, name); };

    const setVar = (el, name, value) => {
        if (el.style.getPropertyValue(name) === value) return false;
        el.style.setProperty(name, value);
        return true;
    };

    const clearFeed = () => {
        document.querySelectorAll(`[${FEED}]`).forEach(el => el.removeAttribute(FEED));
    };

    // Opening a post's comments changes the address, but the feed is still there behind the popup
    const isFeed = () => location.pathname === '/' || !!document.querySelector(`main article[${FEED}="post"]`);

    const measureArticle = (article) => {
        const known = measured.get(article);
        if (known && known.box.isConnected && article.contains(known.box)) return known;
        setAttr(article, 'measure'); // Back to Instagram's own width while measuring
        const media = Array.from(article.querySelectorAll('img, video')).find(el => el.getBoundingClientRect().width >= 200);
        if (!media) return null;
        let box = media;
        while (box.parentElement !== article && !box.parentElement.querySelector('section')) box = box.parentElement;
        if (box.parentElement === article) return null;
        const size = box.getBoundingClientRect();
        if (size.width < 200 || size.height < 100) return null;
        // Height of everything around the photo. Capped, so a long caption doesn't shrink the photo.
        const extra = Math.min(240, Math.max(120, Math.round(article.getBoundingClientRect().height - size.height)));
        const result = { box, ratio: Math.round(size.width / size.height * 1000) / 1000, extra };
        measured.set(article, result);
        return result;
    };

    const updateFeed = () => {
        const main = SCALE_FEED && isFeed() && window.innerWidth >= 768 ? document.querySelector('main') : null;
        const articles = main ? Array.from(main.querySelectorAll('article')) : [];
        if (!articles.length) { clearFeed(); return; }

        // Let the feed column use all of the space beside the suggestions
        const isRow = (el) => {
            const { display, flexDirection } = getComputedStyle(el);
            return display === 'flex' && flexDirection === 'row';
        };
        let column = articles[0].parentElement;
        while (column.parentElement !== main && !isRow(column.parentElement)) {
            setAttr(column, 'wide');
            column = column.parentElement;
        }
        if (column.parentElement === main) { clearFeed(); return; }
        setAttr(column, 'column');
        setAttr(column.parentElement, 'row');
        Array.from(column.parentElement.children).forEach(el => { if (el !== column) setAttr(el, 'sidebar'); });

        let changed = false;
        articles.forEach(article => {
            const info = measureArticle(article);
            if (!info) return;
            changed = setVar(article, '--ig-ratio', `${info.ratio}`) || changed;
            changed = setVar(article, '--ig-extra', `${info.extra}px`) || changed;
            setAttr(article, 'post');
            setAttr(info.box, 'media');
        });
        changed = setVar(root, '--ig-menu', `${Math.round(getMenuWidth())}px`) || changed;
        if (changed) window.dispatchEvent(new Event('resize')); // Lets carousels measure themselves again
    };

    // ---------------------------------------------------------------------
    // Profiles
    //   main > page > ... > header + tabs + grid
    // ---------------------------------------------------------------------
    const PROFILE = 'data-ig-profile';
    const PROFILE_PATH = /^\/(?!explore|direct|reels|accounts|stories|p\/|reel\/|tv\/)[^/]+\/(?:[a-z_]+\/)?$/; // /username/ and its tabs

    const updateProfile = () => {
        // Clicking a photo changes the address, but the profile is still there behind the popup
        const old = document.querySelector(`[${PROFILE}]`);
        const main = SCALE_PROFILE && window.innerWidth >= 768 && (old || PROFILE_PATH.test(location.pathname)) ? document.querySelector('main') : null;
        const header = main && main.querySelector('header');
        let page = header && !header.closest('article') ? header : null;
        while (page && page.parentElement !== main) page = page.parentElement;
        if (old && old !== page) old.removeAttribute(PROFILE);
        if (!page) return;
        // Keep clear of the menu, unless Instagram has already made room for it
        const left = Math.max(0, Math.round(getMenuWidth() - main.getBoundingClientRect().left));
        setVar(root, '--ig-profile-left', `${left}px`);
        if (!page.hasAttribute(PROFILE)) page.setAttribute(PROFILE, '');
    };

    const update = () => {
        timer = null;
        if (!style.isConnected && document.head) document.head.appendChild(style);
        updateFeed();
        updateProfile();
        // With a profile or the feed still on the page, this is a popup and not a standalone post page
        const isPopup = !!document.querySelector(`[${PROFILE}], main article[${FEED}="post"]`);
        const parts = !isPopup && POST_PATH.test(location.pathname) ? findParts() : null;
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
        /* Profiles */
        [${PROFILE}] {
            box-sizing: border-box !important; max-width: none !important;
            width: calc(100% - var(--ig-profile-left)) !important; margin: 0 0 0 var(--ig-profile-left) !important;
        }
        /* Main feed. When scrolling up, Instagram re-creates the post above, which is too tall until it has been scaled.
           Without overflow-anchor, the browser moves the page down to make up for that, so you can't scroll up. */
        [${FEED}="row"] { box-sizing: border-box !important; padding-left: var(--ig-menu) !important; overflow-anchor: none !important; }
        [${FEED}="column"] { flex: 1 1 0 !important; min-width: 0 !important; width: auto !important; max-width: none !important; }
        [${FEED}="wide"] { width: 100% !important; max-width: none !important; }
        ${{
            sticky: `[${FEED}="sidebar"] {
                position: sticky !important; top: 0 !important; align-self: flex-start !important;
                max-height: 100vh !important; overflow-y: auto !important; scrollbar-width: none !important;
            }`,
            hidden: `[${FEED}="sidebar"] { display: none !important; }`
        }[FEED_SIDEBAR] || ''}
        [${FEED}="post"] {
            box-sizing: border-box !important; max-width: calc(100% - 2 * ${GAP}) !important;
            width: max(320px, (100vh - var(--ig-extra) - ${GAP}) * var(--ig-ratio)) !important;
            margin-left: auto !important; margin-right: auto !important;
        }
        [${FEED}="measure"] { width: 470px !important; margin-left: auto !important; margin-right: auto !important; }
        /* Instagram sets the width with min(470px, 100vw), on an element inside of the media box */
        [${FEED}="media"], [${FEED}="media"] [style*="min(470px"], [${FEED}="media"] :has([style*="min(470px"]) {
            width: 100% !important; max-width: none !important;
        }
        /* Put the thumbnails in one row when there is room, so they don't get huge */
        @media (min-width: 1600px) {
            [${PART}="grid"] { flex-direction: row !important; }
            [${PART}="grid"] > * { flex: 1 1 0 !important; min-width: 0 !important; }
        }
    `;

    // New feed posts are scaled right away, before they are drawn, so the page doesn't jump
    const onMutations = (mutations) => {
        if (SCALE_FEED && isFeed() && mutations.some(m => Array.from(m.addedNodes).some(n =>
            n.nodeType === 1 && (n.tagName === 'ARTICLE' || n.querySelector('article'))))) updateFeed();
        schedule();
    };

    new MutationObserver(onMutations).observe(document, { childList: true, subtree: true });
    let settled = null;
    window.addEventListener('resize', (event) => {
        schedule();
        if (!event.isTrusted) return; // Sent by this script
        clearTimeout(settled);
        settled = setTimeout(() => { menuWidth = null; schedule(); }, 500); // The menu can change size too
    });
    document.addEventListener('loadedmetadata', schedule, true);
    schedule();
})();
