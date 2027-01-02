// ==UserScript==
// @name         Instagram Post Page Layout Fix
// @namespace    https://www.noirangel.photo
// @version      1.6.13
// @description  Makes the photo or video fill the window on Instagram's standalone post pages, instead of a small box with huge margins, and moves "More posts from" below it. Also scales up posts in the main feed and the grid on profiles to fit the window, and posts opened in a popup.
// @author       Noir Angel
// @match        https://www.instagram.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=instagram.com
// @grant        none
// @run-at       document-start
// @updateURL    https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Post-Page-Layout-Fix.user.js
// @downloadURL  https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Post-Page-Layout-Fix.user.js
// @supportURL   https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/issues
// ==/UserScript==

function main() {
    'use strict';

    // ---------------------------------------------------------------------
    // Settings
    // ---------------------------------------------------------------------
    const GAP = '24px';                                // Space around the post
    const SIDEBAR_WIDTH = 'clamp(335px, 24vw, 500px)'; // Comments column

    // These can be changed on the page, in the menu at the top right of the feed and of profiles.
    // What you choose there is saved in your browser, and used instead of these.
    const DEFAULTS = {
        feed: true,        // Scale up posts in the main feed
        sidebar: 'sticky', // Account and suggestions beside the feed: 'sticky' (stays on screen), 'normal' or 'hidden'
        profile: true      // Widen the grid on profiles
    };

    const POST_PATH = /^\/(?:[^/]+\/)?(?:p|reel|tv)\/[^/]+/; // /p/ID/ and /username/p/ID/
    const PART = 'data-ig-layout';
    const STACKED = 'data-ig-stacked'; // On the page, when the comments are below the photo
    const root = document.documentElement;
    const MIN_COMMENTS = 'min(485px, 45vh)'; // Least height for the comments. About 285px of it is the buttons and everything else around them.
    const getMinComments = () => Math.min(485, window.innerHeight * 0.45);
    const getSidebarWidth = () => Math.min(500, Math.max(335, getWidth() * 0.24)); // The same as SIDEBAR_WIDTH

    // ---------------------------------------------------------------------
    // Comments on narrow windows and phones
    //   On windows less than 768px wide, Instagram shows posts without their comments, and a link to them which only
    //   leads back to the post. It picks that version by the width of the window, so while a post is open, tell it
    //   that the window is wider. Everything else on the page is sized by the browser, and isn't affected.
    // ---------------------------------------------------------------------
    const WIDE = 1000;
    const widthProperty = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const getWidth = () => (widthProperty && widthProperty.get ? widthProperty.get.call(window) : root.clientWidth);

    // Whether to put the comments below the photo instead of beside it. Takes the space there is for both of them
    // in each case. Comments are easier to read beside the photo, where they get its full height, so they only go
    // below it when that makes the photo at least 20% wider.
    let stacked = false;
    const isStacked = (ratio, spaceBeside, spaceBelow) => {
        const active = document.activeElement;
        // Typing a comment opens the keyboard, which can make the window much shorter. Don't switch then.
        if (active && active.matches('textarea, input, [contenteditable="true"]')) return stacked;
        const height = window.innerHeight - 48;
        const beside = Math.min(spaceBeside - getSidebarWidth(), height * ratio);
        const below = Math.min(spaceBelow, (height - getMinComments()) * ratio);
        stacked = below > beside * 1.2;
        return stacked;
    };

    const isWidened = () => getWidth() < 768 && POST_PATH.test(location.pathname);
    if (widthProperty && widthProperty.configurable && widthProperty.get) {
        Object.defineProperty(window, 'innerWidth', { ...widthProperty, get: () => (isWidened() ? WIDE : getWidth()) });
    }

    // Instagram only looks at the width again when the window is resized
    let widened = false;
    let widenedPath = null;
    const updateWidth = () => {
        const changed = widened !== isWidened();
        if (changed) widened = !widened;
        if (!widened) widenedPath = null;
        if (widened && widenedPath !== location.pathname) {
            widenedPath = location.pathname;
            // Posts can miss it while they are still loading, and would stay without comments. Tell those again.
            [300, 1000, 2500].forEach(time => setTimeout(() => {
                if (isWidened() && !document.querySelector(`[${POPUP}="sidebar"], [${PART}="sidebar"]`)) window.dispatchEvent(new Event('resize'));
            }, time));
        }
        if (changed) window.dispatchEvent(new Event('resize'));
    };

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
        if (getWidth() < 768) return 0; // It's along the bottom instead
        // Links can have settings from the address of the page added to them, like /?hl=en for the language
        let el = document.querySelector('a[href="/"]') || document.querySelector('a[href^="/?"]');
        while (el && el !== document.body) {
            const r = el.getBoundingClientRect();
            if (r.left <= 1 && r.height > window.innerHeight * 0.9) {
                // This is the whole page, so there is no menu, or it hasn't finished loading. Don't remember that.
                if (r.width >= getWidth() / 2) return menuWidth || 0;
                const { width } = r;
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
        document.querySelectorAll(`[${PART}]`).forEach(el => { el.removeAttribute(PART); el.removeAttribute(STACKED); });
        applied = '';
    };

    // If the layout stops this script from recognizing the page, it would be undone and applied again
    // in an endless loop. When that happens, leave the page alone until you go to another one.
    let undone = [];
    let skipped = null;
    const undo = () => {
        clear();
        const now = Date.now();
        undone = undone.filter(time => now - time < 2000).concat(now);
        if (undone.length >= 4) skipped = location.pathname;
    };

    // ---------------------------------------------------------------------
    // Keeping your place when sizes change
    //   Instagram only keeps the posts (or rows of thumbnails) around you on the page. It remembers the
    //   heights of the others, and uses them to work out where you are. When sizes change, it has to be
    //   given the new heights, or it jumps to a different part of the page.
    // ---------------------------------------------------------------------
    const shapes = new WeakMap(); // Instagram's store of heights -> shapes of the posts seen so far
    let view = null;              // What you're looking at, and where it is in the window

    // Instagram's list, from any element inside of it. Returns null if Instagram changes how it works.
    const findList = (el) => {
        while (el && !(el.style.paddingTop && el.style.paddingBottom && el.style.flexDirection === 'column')) el = el.parentElement;
        const key = el && Object.keys(el).find(k => k.startsWith('__reactFiber$'));
        let fiber = key ? el[key] : null;
        for (let i = 0; fiber && i < 12; i++, fiber = fiber.return) {
            const list = fiber.stateNode;
            if (!list || typeof list.forceUpdate !== 'function' || !list.state || typeof list.state.renderStart !== 'number') continue;
            const heights = [list.props.sizeCache, ...Object.values(list)].find(v => v && typeof v.setSize === 'function' && typeof v.getSize === 'function');
            const start = list.state.renderStart;
            const count = list.props.itemCount;
            if (!heights || Math.min(list.state.renderEnd, count) - start !== el.children.length) return null;
            return { el, list, heights, start, count };
        }
        return null;
    };

    const getHeight = (el) => el.getBoundingClientRect().height;

    // Called with the posts on the page, so their heights are known after they are unloaded
    const saveShapes = (articles) => {
        const found = findList(articles[0]);
        if (!found) return;
        if (!shapes.has(found.heights)) shapes.set(found.heights, new Map());
        Array.from(found.el.children).forEach((el, i) => {
            const info = measured.get(el);
            if (info && info.box.isConnected && getHeight(info.box) > 100) {
                shapes.get(found.heights).set(found.start + i, { ...info, rest: getHeight(el) - getHeight(info.box) });
            } else if (getHeight(el) < 1) {
                shapes.get(found.heights).delete(found.start + i); // Instagram leaves some empty, even after they had something in them
            }
        });
    };

    // How wide a post in the feed is, by the same rules as in the styles
    const getPostWidth = (space, { ratio, extra }) => {
        if (!settings.feed || getWidth() <= FEED_MIN) return Math.min(470, getWidth());
        const narrow = getWidth() < 768;
        const gap = parseInt(GAP);
        const fits = (window.innerHeight - extra - gap - (narrow ? BARS : 0)) * ratio;
        return Math.min(space - (narrow ? 0 : 2 * gap), Math.max(narrow ? 470 : 320, fits));
    };

    const updateHeights = ({ el, heights, start, count }) => {
        const items = Array.from(el.children);
        const known = shapes.get(heights);
        const rowHeight = known ? 0 : Math.max(0, ...items.map(getHeight)); // Rows of thumbnails are all the same height
        for (let i = 0; i < count; i++) {
            const item = items[i - start];
            const shape = known && known.get(i);
            if (item) {
                heights.setSize(i, getHeight(item));
            } else if (shape && heights.getSize(i) > 0) {
                heights.setSize(i, getPostWidth(el.clientWidth, shape) / shape.ratio + shape.rest);
            } else if (rowHeight) {
                heights.setSize(i, rowHeight);
            }
        }
        // The space that stands in for the posts above. Instagram sets this too, but only after the page has been drawn once.
        let above = 0;
        for (let i = 0; i < start; i++) above += heights.getSize(i);
        el.style.paddingTop = `${above}px`;
    };

    // Remembers which post or thumbnail is at the center of the window, and which part of it
    const saveView = () => {
        view = null;
        if (window.scrollY <= 0) return;
        const center = window.innerHeight / 2;
        document.querySelectorAll(`main article[${FEED}="post"], [${PROFILE}] a`).forEach(el => {
            if (el.closest('[data-ig-gallery]')) return; // The Gallery View script does this by itself
            const { top, bottom, height } = el.getBoundingClientRect();
            if (height < 100) return;
            const distance = Math.max(0, top - center, center - bottom);
            if (!view || distance < view.distance) {
                view = {
                    el, distance, below: top > center,
                    part: Math.min(1, Math.max(0, (center - top) / height)),
                    position: top + window.scrollY
                };
            }
        });
    };

    // When Instagram loads or unloads posts above, their real heights can differ a little from the ones it
    // remembered. Move the page by the same amount, so what you're looking at doesn't shift.
    const holdView = () => {
        if (!settings.feed || !view || !view.el.isConnected || window.scrollY <= 0 || isGallery()) return;
        const shift = view.el.getBoundingClientRect().top + window.scrollY - view.position;
        if (Math.abs(shift) < 1) return;
        view.position += shift;
        window.scrollBy(0, shift);
    };

    const restoreView = () => {
        if (!view || !view.el.isConnected) return;
        const { el, distance, below, part } = view;
        const move = () => {
            if (!el.isConnected) return;
            const { top, height } = el.getBoundingClientRect();
            const change = top + part * height - window.innerHeight / 2 - (below ? distance : -distance);
            if (Math.abs(change) >= 1) window.scrollBy(0, change);
            if (view) view.position = view.el.getBoundingClientRect().top + window.scrollY;
        };
        const found = findList(el);
        if (!found) { move(); return; }
        updateHeights(found);
        move();
        found.list.forceUpdate(move);
        requestAnimationFrame(move); // In case the browser moved the page as well
    };

    // ---------------------------------------------------------------------
    // Settings menu
    // ---------------------------------------------------------------------
    const STORAGE_KEY = 'ig-layout-settings';
    const SETTINGS = 'data-ig-settings'; // Lists what is turned on, for the styles to use
    const MENU = 'ig-layout-menu';

    const loadSettings = () => {
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) { /* Use the defaults */ }
        const result = { ...DEFAULTS };
        if (saved && typeof saved.feed === 'boolean') result.feed = saved.feed;
        if (saved && typeof saved.profile === 'boolean') result.profile = saved.profile;
        if (saved && ['sticky', 'normal', 'hidden'].includes(saved.sidebar)) result.sidebar = saved.sidebar;
        return result;
    };
    let settings = loadSettings();

    const showSettings = () => {
        const value = `${settings.feed ? 'feed ' : ''}${settings.profile ? 'profile ' : ''}sidebar-${settings.sidebar}`;
        if (root.getAttribute(SETTINGS) !== value) root.setAttribute(SETTINGS, value);
    };

    const changeSettings = (changes) => {
        saveView();
        settings = { ...settings, ...changes };
        showSettings();
        restoreView();
        window.dispatchEvent(new Event('resize')); // Lets carousels measure themselves again
    };

    const create = (tag, props, ...children) => {
        const el = Object.assign(document.createElement(tag), props);
        el.append(...children);
        return el;
    };

    const syncs = [];
    const createOption = (type, text, isOn, getChanges) => {
        const input = create('input', { type, name: type === 'radio' ? MENU : '' });
        syncs.push(() => { input.checked = isOn(); });
        input.addEventListener('change', () => {
            changeSettings(getChanges(input.checked));
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (e) { /* Lasts until you leave the page */ }
        });
        return create('label', {}, input, text);
    };

    let menu = null;
    const createMenu = () => {
        const button = create('button', { type: 'button', textContent: '\u2699\uFE0E' });
        button.setAttribute('aria-label', 'Layout settings');
        const sidebarOption = (text, value) => createOption('radio', text, () => settings.sidebar === value, () => ({ sidebar: value }));
        menu = create('div', { id: MENU }, button, create('div', {}, create('div', {},
            create('b', {}, 'Scale to window'),
            createOption('checkbox', 'Feed posts', () => settings.feed, feed => ({ feed })),
            create('div', { className: 'wide-only' }, // These do nothing on narrow windows
                createOption('checkbox', 'Profile grid', () => settings.profile, profile => ({ profile })),
                create('b', {}, 'Suggestions beside the feed'),
                sidebarOption('Stay on screen', 'sticky'),
                sidebarOption('Scroll away', 'normal'),
                sidebarOption('Hidden', 'hidden')))));
        // For touch screens, which can't hover
        button.addEventListener('click', () => menu.classList.toggle('open'));
        document.addEventListener('pointerdown', (event) => { if (!menu.contains(event.target)) menu.classList.remove('open'); });
        syncs.forEach(sync => sync());
    };

    const updateMenu = () => {
        showSettings();
        // Not shown behind popups, which have their close button in the same corner
        const width = getWidth();
        const show = ((width > FEED_MIN && location.pathname === '/') || (width >= 768 && PROFILE_PATH.test(location.pathname)))
            && !document.querySelector('[role="dialog"]'); // Some don't change the address, such as when creating a post
        if (show && !menu) createMenu();
        if (show && !menu.isConnected && document.body) document.body.appendChild(menu);
        if (menu && menu.hidden === show) menu.hidden = !show;
    };

    // Changed in another tab
    window.addEventListener('storage', (event) => {
        if (event.key !== STORAGE_KEY && event.key !== null) return;
        changeSettings(loadSettings());
        syncs.forEach(sync => sync());
    });

    // ---------------------------------------------------------------------
    // Feed menu
    //   On windows less than 768px wide, clicking Instagram's logo opens a menu with the Following and Favorites
    //   feeds. On wider ones there is no way to get to them, and the logo does the same as the Home button below it.
    // ---------------------------------------------------------------------
    const FEEDS_MENU = 'ig-feeds-menu';
    const FEEDS = [
        ['Following', '/?variant=following', 'M9 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 20.5c0-3.3 3-5.5 7-5.5s7 2.2 7 5.5M15.5 4a4 4 0 0 1 0 7M18 15.3c2.4.8 4 2.7 4 5.2'],
        ['Favorites', '/?variant=favorites', 'm12 3 2.7 5.9 6.3.8-4.6 4.4 1.2 6.4-5.6-3.1-5.6 3.1 1.2-6.4L3 9.7l6.3-.8Z']
    ];

    // Instagram's own way of changing pages, which doesn't reload everything. Returns null if that changes.
    const findRouter = (el) => {
        const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
        for (let fiber = key ? el[key] : null; fiber; fiber = fiber.return) {
            const value = fiber.memoizedProps && fiber.memoizedProps.value;
            if (value && typeof value === 'object' && typeof value.getCometRouterDispatcher === 'function') return value.getCometRouterDispatcher();
        }
        return null;
    };

    let feedsMenu = null;
    const closeFeeds = () => { if (feedsMenu) feedsMenu.remove(); feedsMenu = null; };

    const openFeeds = (logo) => {
        const icon = (d) => {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            svg.setAttribute('viewBox', '0 0 24 24');
            path.setAttribute('d', d);
            svg.append(path);
            return svg;
        };
        feedsMenu = create('div', { id: FEEDS_MENU }, ...FEEDS.map(([name, href, d]) => {
            const link = create('a', { href }, name, icon(d));
            link.setAttribute('role', 'menuitem');
            if (location.pathname + location.search === href) link.setAttribute('aria-current', 'page');
            link.addEventListener('click', (event) => {
                if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return; // Opens in a new tab or window
                closeFeeds();
                try {
                    const router = findRouter(logo);
                    if (!router) return; // The link still works, but reloads the page
                    router.go(href, {});
                    event.preventDefault();
                } catch (e) { /* The same */ }
            });
            return link;
        }));
        feedsMenu.setAttribute('role', 'menu');
        // Placed by the icon, since the link itself changes size when the menu on the left opens up
        const { left, bottom } = logo.querySelector('svg[aria-label="Instagram"]').getBoundingClientRect();
        feedsMenu.style.left = `${Math.round(left - 8)}px`;
        feedsMenu.style.top = `${Math.round(bottom + 20)}px`;
        document.body.appendChild(feedsMenu);
    };

    const findLogo = (el) => {
        const link = el instanceof Element && getWidth() >= 768 ? el.closest('a[href="/"], a[href^="/?"]') : null;
        return link && link.querySelector('svg[aria-label="Instagram"]') ? link : null;
    };

    document.addEventListener('click', (event) => {
        const logo = findLogo(event.target);
        if (!logo || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (feedsMenu) closeFeeds(); else openFeeds(logo);
    }, true);
    document.addEventListener('pointerdown', (event) => {
        if (feedsMenu && !feedsMenu.contains(event.target) && !findLogo(event.target)) closeFeeds();
    }, true);
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeFeeds(); }, true);
    window.addEventListener('resize', (event) => { if (event.isTrusted) closeFeeds(); });

    // ---------------------------------------------------------------------
    // Main feed
    //   main > row > (feed column > ... > list > articles) + suggestions
    //   article > ... > (header + media + buttons and caption)
    // ---------------------------------------------------------------------
    const FEED = 'data-ig-feed';
    const FEED_MIN = 470; // Posts already fill windows up to this width
    const BARS = 110;     // Height of the bars at the top and bottom on windows less than 768px wide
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
    const isFeed = () => location.pathname === '/' || !!document.querySelector(`main article[${FEED}="post"]`) || isGallery();

    // The Gallery View script hides the posts and shows its own grid instead, which doesn't need any of the scaling
    const isGallery = () => !!document.querySelector('main [data-ig-gallery="list"] article');

    const measureArticle = (article) => {
        const known = measured.get(article);
        if (known && known.box.isConnected && article.contains(known.box)) return known;
        setAttr(article, 'measure'); // Back to Instagram's own width while measuring
        // Videos have an empty box of the right shape until they load
        const isLarge = (el) => el.getBoundingClientRect().width >= 200;
        const media = Array.from(article.querySelectorAll('img, video')).find(isLarge)
            || Array.from(article.querySelectorAll('[style*="min(470px"]')).find(isLarge);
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
        const main = isFeed() && getWidth() > FEED_MIN ? document.querySelector('main') : null;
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

        if (isGallery()) {
            articles.forEach(article => article.removeAttribute(FEED));
            setVar(root, '--ig-menu', `${Math.round(getMenuWidth())}px`);
            return;
        }

        let changed = false;
        articles.forEach(article => {
            const info = measureArticle(article);
            if (!info) return;
            changed = setVar(article, '--ig-ratio', `${info.ratio}`) || changed;
            changed = setVar(article, '--ig-extra', `${info.extra}px`) || changed;
            setAttr(article, 'post');
            setAttr(info.box, 'media');
        });
        saveShapes(articles);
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
        const main = getWidth() >= 768 && (old || PROFILE_PATH.test(location.pathname)) ? document.querySelector('main') : null;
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

    // ---------------------------------------------------------------------
    // Popups
    //   With comments:     dialog > ... > frame > ... > row > (media + sidebar)
    //                      (in an older version, from the Following and Favorites feeds, the row is inside of an article)
    //   Without comments:  dialog > ... > frame > ... > box > article > (header + photo + buttons and caption)
    //                      (on narrow windows, if Instagram changes how it picks between them)
    // ---------------------------------------------------------------------
    const POPUP = 'data-ig-popup';
    const POPUP_MARGIN = 104; // Left and right together, for the arrows

    const getShape = (el) => {
        const { width, height } = el ? el.getBoundingClientRect() : { width: 0, height: 0 };
        return height > 0 ? width / height : 0;
    };

    // Instagram always puts the comments beside the photo here, which leaves it very little room on portrait
    // displays. It also uses a square space for landscape photos, which leaves empty bars however wide the window is,
    // and for carousels with slides of different shapes, which cuts off the top and bottom of the portrait ones.
    const findWidePopup = (width, height) => {
        // Instagram sets the shape of that space on the element around the photo or video. The Following and Favorites
        // feeds use an older version of the popup, which sets it in a different way.
        const getSidebar = (el) => Array.from(el.parentElement.children).find(other => other !== el && other.querySelector('section'));
        const media = document.querySelector('[role="dialog"] [style*="--x-aspectRatio"]')
            || Array.from(document.querySelectorAll('[role="dialog"] article [style*="aspect-ratio"][style*="flex-basis"]')).find(getSidebar);
        const sidebar = media && getSidebar(media);
        if (!sidebar) return null;
        const shape = media.style.getPropertyValue('--x-aspectRatio') || media.style.aspectRatio;
        setVar(media, '--ig-popup-shape', shape); // Instagram's own isn't passed on to the elements inside
        const [x, y = 1] = shape.split('/').map(Number);
        const space = x / y;
        const own = getShape(media.firstElementChild); // For carousels, as tall as the tallest slide
        const ratio = Math.abs(own / space - 1) > 0.02 && own > 0.5 && own < 2 ? own : space;
        const below = isStacked(ratio, width - POPUP_MARGIN, width - POPUP_MARGIN);
        // Leave it alone if the photo is already as large as it can be, and not cut off
        const current = Math.min(width - 128 - 405, (height - 48) * space);
        const beside = Math.min(width - POPUP_MARGIN - getSidebarWidth(), (height - 48) * ratio);
        if (!below && ratio >= space && beside <= current * 1.02) return null;
        return { sized: media.parentElement, ratio, below, extra: getMinComments(), parts: { row: media.parentElement, media, sidebar } };
    };

    // Instagram doesn't set a width here, so the popup is only as wide as the text under the photo
    const findNarrowPopup = (height) => {
        const article = document.querySelector('[role="dialog"] article');
        if (!article || !article.querySelector('section')) return null;
        if (article.querySelector('[style*="aspect-ratio"][style*="flex-basis"]')) return null; // Has its comments beside the photo
        let media = Array.from(article.querySelectorAll('img, video')).find(el => el.offsetWidth >= 150);
        while (media && media !== article && !media.parentElement.querySelector('section')) media = media.parentElement;
        const ratio = media && media !== article ? getShape(media) : 0;
        if (!ratio) return null;
        // Height of everything around the photo. Capped, so a long caption doesn't shrink the photo.
        const extra = Math.min(Math.round(height * 0.4), article.offsetHeight - media.offsetHeight);
        return { sized: article.parentElement, ratio, extra, parts: { box: article.parentElement } };
    };

    const updatePopup = () => {
        const width = getWidth();
        const height = window.innerHeight;
        const found = findWidePopup(width, height) || (width < 768 && height > width ? findNarrowPopup(height) : null);
        const parts = found ? found.parts : {};
        if (found) {
            setVar(found.sized, '--ig-popup-ratio', `${Math.round(found.ratio * 1000) / 1000}`);
            setVar(found.sized, '--ig-popup-extra', `${found.extra}px`);
            // What keeps the popup 64px away from both sides
            let frame = found.sized.parentElement;
            while (frame && frame.getAttribute(POPUP) !== 'frame' && !getComputedStyle(frame).maxWidth.includes('128px')) {
                frame = frame.getAttribute('role') === 'dialog' ? null : frame.parentElement;
            }
            if (frame) parts.frame = frame;
        }
        let changed = false;
        document.querySelectorAll(`[${POPUP}]`).forEach(el => {
            if (parts[el.getAttribute(POPUP)] !== el) { el.removeAttribute(POPUP); el.removeAttribute(STACKED); changed = true; }
        });
        if (parts.row && parts.row.hasAttribute(STACKED) !== found.below) { parts.row.toggleAttribute(STACKED, found.below); changed = true; }
        Object.entries(parts).forEach(([name, el]) => {
            if (el.getAttribute(POPUP) !== name) { el.setAttribute(POPUP, name); changed = true; }
        });
        if (changed) window.dispatchEvent(new Event('resize')); // Lets carousels measure themselves again
    };

    // ---------------------------------------------------------------------
    // Popup for creating a post
    //   popup > (header + row > (photo + panel with filters, or the caption))
    //   Instagram gives the photo its size when each step opens, and doesn't change it when the window changes size. It also
    //   always makes room for a square. This scales the photo instead, by its own shape.
    // ---------------------------------------------------------------------
    const CREATE = '[role="dialog"] [style*="min-width"][style*="min-height"][style*="max-height"]';
    // Instagram leaves an empty one behind after going back to the step without settings
    const CREATE_PANEL = 'div:nth-child(2) :is(button, input, label, [contenteditable], [role="button"])';
    const CREATE_SETTINGS = `div:nth-child(2) > ${CREATE_PANEL}`;
    const CREATE_ROW = `${CREATE} > div > div:nth-child(2)`;
    const CREATE_PHOTO = 'data-ig-create-photo';

    const updateCreate = () => {
        const popup = getWidth() < 768 ? document.querySelector(CREATE) : null;
        const row = popup && document.querySelector(CREATE_ROW);
        const space = row && row.firstElementChild;
        const isSize = (value) => /^[\d.]+px$/.test(value) && parseFloat(value) > 50;
        const photo = space && Array.from(space.querySelectorAll('div')).find(el => isSize(el.style.width) && isSize(el.style.height));
        document.querySelectorAll(`[${CREATE_PHOTO}]`).forEach(el => { if (el !== photo) el.removeAttribute(CREATE_PHOTO); });
        if (!photo) return;
        const width = parseFloat(photo.style.width);
        const height = parseFloat(photo.style.height);
        let scale;
        if (row.matches(`:has(> ${CREATE_PANEL})`)) {
            scale = Math.min(row.clientWidth / width, parseFloat(getComputedStyle(space).maxHeight) / height);
            if (!(scale > 0)) return;
            setVar(popup, '--ig-photo', `${Math.round(height * scale)}px`);
        } else {
            scale = Math.min(row.clientWidth, row.clientHeight) / Math.max(width, height);
            if (!(scale > 0) || Math.abs(scale - 1) < 0.005) { photo.removeAttribute(CREATE_PHOTO); return; } // Still the right size
        }
        setVar(photo, '--ig-scale', scale.toFixed(4));
        if (!photo.hasAttribute(CREATE_PHOTO)) photo.setAttribute(CREATE_PHOTO, '');
    };

    const update = () => {
        timer = null;
        updateWidth();
        if (!style.isConnected && document.head) document.head.appendChild(style);
        updateMenu();
        updateFeed();
        updateProfile();
        updatePopup();
        updateCreate();
        // With a profile or the feed still on the page, this is a popup and not a standalone post page
        const isPopup = !!document.querySelector(`[${PROFILE}], [${POPUP}], main article[${FEED}="post"], [role="dialog"] article, [role="dialog"] [style*="--x-aspectRatio"]`);
        if (skipped !== location.pathname) skipped = null;
        const parts = !isPopup && !skipped && POST_PATH.test(location.pathname) ? findParts() : null;
        const ratio = parts ? getRatio(parts.media) : 0;
        // On narrow windows Instagram can stack the comments under the photo by itself. Leave that alone.
        const sideBySide = parts && getComputedStyle(parts.row).flexDirection === 'row' && (getWidth() >= 768 || isWidened());
        if (!ratio || !sideBySide) { if (applied) undo(); return; }

        Object.entries(parts).forEach(([name, el]) => {
            if (el && el.getAttribute(PART) !== name) el.setAttribute(PART, name);
        });
        const menu = Math.round(getMenuWidth());
        const space = getWidth() - menu;
        const below = isStacked(ratio, space - 72, getWidth() < 768 ? space : space - 48);
        parts.page.toggleAttribute(STACKED, below);
        const state = `${ratio} ${menu} ${below}`;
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
        /* Comments below the photo. Wraps instead of changing the direction, which is used to recognize the page. */
        [${PART}="page"][${STACKED}] {
            --ig-side: ${GAP};
            --ig-media: min(100vw - var(--ig-menu) - 2 * var(--ig-side), (100vh - 2 * ${GAP} - ${MIN_COMMENTS}) * var(--ig-ratio));
            --ig-width: var(--ig-media);
            --ig-left: max(var(--ig-menu) + var(--ig-side), (100vw - var(--ig-width)) / 2);
            [${PART}="row"] { flex-wrap: wrap !important; height: auto !important; max-height: none !important; }
            [${PART}="sidebar"] {
                box-sizing: border-box !important; width: 100% !important;
                height: max(${MIN_COMMENTS}, min(100vh - 2 * ${GAP} - var(--ig-media) / var(--ig-ratio), 50vh)) !important;
            }
        }
        @media (max-width: 767px) { [${PART}="page"][${STACKED}] { --ig-side: 0px; padding-top: 0 !important; overflow-x: clip !important; } }
        /* Opened from a comment notification, the page is built like the popups. The photo has no size of its own there. */
        article [${PART}="media"] > :first-child, article [${PART}="sidebar"] > :only-child { width: 100% !important; max-width: none !important; }
        [${PART}="more"] {
            box-sizing: border-box !important; max-width: none !important; padding-top: 0 !important;
            width: var(--ig-width) !important; margin: 0 0 0 var(--ig-left) !important;
        }
        /* Profiles */
        [${SETTINGS}~="profile"] [${PROFILE}] {
            box-sizing: border-box !important; max-width: none !important;
            width: calc(100% - var(--ig-profile-left)) !important; margin: 0 0 0 var(--ig-profile-left) !important;
        }
        /* Popups opened from the feed. Instagram keeps the photo at the size it has in the feed, however large the popup is,
           and keeps tall videos in the shorter space they have there. */
        [role="dialog"] [style*="--x-aspectRatio"] [style*="min(470px"], [role="dialog"] [style*="--x-aspectRatio"] :has([style*="min(470px"]) {
            width: 100% !important; max-width: none !important;
        }
        [role="dialog"] [style*="--ig-popup-shape"][style*=" / "]:not(:has(li)):has([style*="min(470px"]) [style*="padding-bottom"]:has(video) {
            height: auto !important; padding-bottom: 0 !important; aspect-ratio: var(--ig-popup-shape) !important;
        }
        /* Popups */
        [${POPUP}="frame"] { width: fit-content !important; max-width: none !important; margin-left: auto !important; margin-right: auto !important; }
        [${POPUP}="row"], [${POPUP}="box"] {
            --ig-popup-width: min(100vw - ${POPUP_MARGIN}px, (100vh - 48px - var(--ig-popup-extra)) * var(--ig-popup-ratio));
            --ig-popup-height: calc(var(--ig-popup-width) / var(--ig-popup-ratio));
            flex: none !important; width: var(--ig-popup-width) !important; max-width: none !important;
        }
        [${POPUP}="media"], [${POPUP}="sidebar"] {
            flex: none !important; box-sizing: border-box !important;
            min-width: 0 !important; max-width: none !important; min-height: 0 !important; max-height: none !important;
        }
        /* Comments beside the photo */
        [${POPUP}="row"]:not([${STACKED}]) {
            --ig-popup-side: ${SIDEBAR_WIDTH};
            --ig-popup-width: min(100vw - ${POPUP_MARGIN}px - var(--ig-popup-side), (100vh - 48px) * var(--ig-popup-ratio));
            width: calc(var(--ig-popup-width) + var(--ig-popup-side)) !important;
            /* As tall as the photo, unless that leaves too little room for the comments */
            height: max(var(--ig-popup-height), min(100vh - 48px, 485px)) !important;
            > [${POPUP}="media"] { width: var(--ig-popup-width) !important; height: 100% !important; }
            > [${POPUP}="sidebar"] { width: var(--ig-popup-side) !important; height: 100% !important; }
        }
        /* Comments below the photo */
        [${POPUP}="row"][${STACKED}] {
            flex-direction: column !important; height: auto !important;
            > [${POPUP}="media"] { width: 100% !important; height: var(--ig-popup-height) !important; border-radius: 16px 16px 0 0 !important; }
            > [${POPUP}="sidebar"] {
                /* The rest of the window, but not so tall that it's mostly empty under wide photos */
                width: 100% !important; height: min(100vh - 48px - var(--ig-popup-height), 50vh) !important; border-radius: 0 0 16px 16px !important;
            }
            > [${POPUP}="media"] > *, > [${POPUP}="media"] > * > *, > [${POPUP}="sidebar"] > * { border-radius: 0 !important; }
        }
        /* Main feed. When scrolling up, Instagram re-creates the post above, which is too tall until it has been scaled.
           Without overflow-anchor, the browser moves the page down to make up for that, so you can't scroll up. */
        [${SETTINGS}~="feed"] {
            [${FEED}="row"] { box-sizing: border-box !important; padding-left: var(--ig-menu) !important; overflow-anchor: none !important; }
            [${FEED}="column"] { flex: 1 1 0 !important; min-width: 0 !important; width: auto !important; max-width: none !important; }
            [${FEED}="wide"] { width: 100% !important; max-width: none !important; }
            [${FEED}="post"] {
                box-sizing: border-box !important; max-width: calc(100% - 2 * ${GAP}) !important;
                width: max(320px, (100vh - var(--ig-extra) - ${GAP}) * var(--ig-ratio)) !important;
                margin-left: auto !important; margin-right: auto !important;
            }
            /* No space at the sides on narrow windows, and never smaller than Instagram's own size */
            @media (max-width: 767.98px) {
                [${FEED}="post"] {
                    max-width: 100% !important;
                    width: max(470px, (100vh - var(--ig-extra) - ${GAP} - ${BARS}px) * var(--ig-ratio)) !important;
                }
            }
            [${FEED}="measure"] { width: 470px !important; margin-left: auto !important; margin-right: auto !important; }
            /* Instagram sets the width with min(470px, 100vw), on an element inside of the media box */
            [${FEED}="media"], [${FEED}="media"] [style*="min(470px"], [${FEED}="media"] :has([style*="min(470px"]) {
                box-sizing: border-box !important; width: 100% !important; max-width: none !important;
            }
        }
        [${SETTINGS}~="sidebar-sticky"] [${FEED}="sidebar"] {
            position: sticky !important; top: 0 !important; align-self: flex-start !important;
            max-height: 100vh !important; overflow-y: auto !important; scrollbar-width: none !important;
        }
        [${SETTINGS}~="sidebar-hidden"] [${FEED}="sidebar"] { display: none !important; }
        /* The popup for creating a post. Instagram never makes it narrower than 348px, plus 340px for the settings beside the photo,
           so on narrow windows, it's small at first, and then too wide to reach the Next button. This fits it to the window instead,
           with the settings below the photo. The photo measures its space when each step opens, so that has to be right from the start. */
        @media (max-width: 767.98px) {
            ${CREATE} {
                --ig-w: calc(100vw - 40px); --ig-h: calc(100vh - 83px); --ig-h: calc(100dvh - 83px); --ig-size: min(var(--ig-w), var(--ig-h));
                width: var(--ig-size) !important; min-width: 0 !important; max-width: none !important; min-height: 0 !important; max-height: none !important;
            }
            ${CREATE} > div > div:first-child > div > div > div > div:nth-child(3) { translate: -28px 0; } /* Keeps Next away from the close button */
            ${CREATE_ROW} {
                width: 100% !important; height: var(--ig-size) !important;
                min-width: 0 !important; max-width: none !important; min-height: 0 !important; max-height: none !important;
            }
            ${CREATE_ROW}:not(:has(> ${CREATE_PANEL})) > div:first-child { position: relative !important; }
            ${CREATE_ROW}:not(:has(> ${CREATE_PANEL})) > div:nth-child(2) { flex: none !important; width: 0 !important; overflow: hidden !important; }

            /* With settings. The photo gets what's left after a good part of those, and at least half. */
            ${CREATE}:has(> div > ${CREATE_SETTINGS}) {
                --ig-filters: 390px; --ig-settings: var(--ig-filters);
                --ig-photo-max: max(var(--ig-h) * 0.5, var(--ig-h) - var(--ig-filters)); --ig-size: max(var(--ig-w), var(--ig-photo-max));
                width: var(--ig-w) !important;
            }
            ${CREATE}:has(> div > div:nth-child(2) > div:nth-child(2) :is([contenteditable], textarea)) { --ig-settings: 600px; }
            ${CREATE_ROW}:has(> ${CREATE_PANEL}) {
                flex-direction: column !important; overflow: hidden !important;
                height: min(var(--ig-h), var(--ig-photo, var(--ig-photo-max)) + var(--ig-settings)) !important;
            }
            ${CREATE_ROW}:has(> ${CREATE_PANEL}) > div:first-child {
                flex: none !important; align-self: center !important; position: relative !important; overflow: hidden !important;
                width: var(--ig-size) !important; height: var(--ig-photo, var(--ig-photo-max)) !important; max-height: var(--ig-photo-max) !important;
            }
            ${CREATE_ROW}:has(> ${CREATE_PANEL}) > div:nth-child(2) { flex: 1 1 0 !important; width: 100% !important; min-height: 0 !important; }

            /* The photo, scaled by updateCreate(). The space around it only has to be larger than the popup while it's being measured. */
            ${CREATE_ROW}:has(> ${CREATE_PANEL}) > div:first-child:has([${CREATE_PHOTO}]) { width: 100% !important; }
            ${CREATE_ROW} > div:first-child div:has([${CREATE_PHOTO}]) { position: static !important; }
            [${CREATE_PHOTO}] { position: absolute !important; left: 50% !important; top: 50% !important; margin: 0 !important; translate: -50% -50%; scale: var(--ig-scale); }

            /* Filters. Instagram makes three columns for a narrow panel, with the pictures at the left of each. */
            ${CREATE_ROW} > div:nth-child(2) div:has(> div > button > div > img) {
                display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px 4px;
            }
            ${CREATE_ROW} > div:nth-child(2) div:has(> button > div > img) { width: auto !important; max-width: none !important; margin: 0 !important; padding: 0 !important; }
            ${CREATE_ROW} > div:nth-child(2) button > div:has(> img) { width: fit-content !important; max-width: 100% !important; margin-left: auto !important; margin-right: auto !important; }
            ${CREATE_ROW} > div:nth-child(2) button > div > img { width: 100% !important; max-width: 88px !important; height: auto !important; }
        }
        @media (min-width: 520px) and (max-width: 767.98px) {
            ${CREATE}:has(> div > ${CREATE_SETTINGS}) { --ig-filters: 296px; }
            ${CREATE_ROW} > div:nth-child(2) div:has(> div > button > div > img) { grid-template-columns: repeat(6, minmax(0, 1fr)); }
        }
        /* Instagram shows the arrows and dots twice, on the space around the photo and on the photo itself. Keep the first ones, which don't get scaled. */
        ${CREATE_ROW}:has(> ${CREATE_PANEL}) > div:first-child span:has(button) + div span:has(button) { display: none !important; }
        /* Feed menu, made to look like Instagram's */
        #${FEEDS_MENU} {
            position: fixed; z-index: 100; min-width: 142px; overflow: hidden; border-radius: 6px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
            background: rgb(var(--ig-elevated-background, 255, 255, 255)); color: rgb(var(--ig-primary-text, 128, 128, 128)); font-size: 14px; line-height: 18px;
        }
        /* A small arrow beside the logo, like the one Instagram has on narrow windows */
        @media (min-width: 768px) {
            /* On the box around the icon, since the link itself changes size when the menu opens up */
            :is(a[href="/"], a[href^="/?"]) :has(> svg[aria-label="Instagram"]) { position: relative !important; }
            :is(a[href="/"], a[href^="/?"]) :has(> svg[aria-label="Instagram"])::after {
                content: ""; position: absolute; left: calc(100% + 4px); top: 50%; width: 5px; height: 5px; margin-top: -4px; box-sizing: border-box;
                border: solid rgb(var(--ig-primary-text, 128, 128, 128)); border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); pointer-events: none;
            }
        }
        #${FEEDS_MENU} a { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 16px; color: inherit; text-decoration: none; }
        #${FEEDS_MENU} a:hover, #${FEEDS_MENU} a:focus-visible { background: rgba(128, 128, 128, 0.2); }
        #${FEEDS_MENU} a[aria-current] { font-weight: 700; }
        #${FEEDS_MENU} svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
        /* Settings menu */
        #${MENU} { position: fixed; top: 8px; right: 8px; z-index: 50; font-size: 14px; line-height: 18px; color: rgb(var(--ig-primary-text, 128, 128, 128)); }
        #${MENU}[hidden] { display: none; }
        #${MENU} > button {
            display: block; width: 32px; height: 32px; margin-left: auto; padding: 0; border: 0; border-radius: 50%;
            background: none; color: inherit; font-size: 20px; line-height: 32px; cursor: pointer; opacity: 0.35; transition: opacity 0.15s;
        }
        #${MENU}:hover > button, #${MENU}.open > button, #${MENU} > button:focus-visible { opacity: 1; }
        #${MENU} > div { display: none; padding-top: 4px; }
        #${MENU}:hover > div, #${MENU}.open > div, #${MENU}:has(:focus-visible) > div { display: block; }
        #${MENU} > div > div {
            padding: 8px 16px 12px; border-radius: 12px; box-shadow: 0 4px 24px rgba(0, 0, 0, 0.35);
            background: rgb(var(--ig-elevated-background, 255, 255, 255)); border: 1px solid rgb(var(--ig-elevated-separator, 128, 128, 128));
        }
        @media (max-width: 767.98px) {
            #${MENU} { top: 14px; right: 52px; } /* In the bar at the top, beside the notifications button */
            #${MENU} .wide-only { display: none; }
        }
        #${MENU} b { display: block; margin: 8px 0 4px; font-size: 12px; font-weight: 600; opacity: 0.65; }
        #${MENU} label { display: flex; align-items: center; gap: 10px; padding: 6px 0; cursor: pointer; }
        #${MENU} input { width: 16px; height: 16px; margin: 0; accent-color: rgb(var(--ig-primary-button, 74, 93, 249)); cursor: pointer; }
        /* Put the thumbnails in one row when there is room, so they don't get huge */
        @media (min-width: 1600px) {
            [${PART}="grid"] { flex-direction: row !important; }
            [${PART}="grid"] > * { flex: 1 1 0 !important; min-width: 0 !important; }
        }
    `;

    // New feed posts are scaled right away, before they are drawn, so the page doesn't jump
    const isPost = (node) => node.nodeType === 1 && (node.tagName === 'ARTICLE' || !!node.querySelector('article'));
    const onMutations = (mutations) => {
        if (isFeed() && mutations.some(m => Array.from(m.addedNodes).some(isPost) || Array.from(m.removedNodes).some(isPost))) {
            updateFeed();
            holdView();
        }
        updateWidth();
        if (POST_PATH.test(location.pathname)) updatePopup(); // Right away, so popups don't change size after opening
        updateCreate();
        schedule();
    };

    new MutationObserver(onMutations).observe(document, { childList: true, subtree: true });
    let settled = null;
    window.addEventListener('resize', (event) => {
        schedule();
        if (!event.isTrusted) return; // Sent by this script
        restoreView();
        clearTimeout(settled);
        settled = setTimeout(() => { menuWidth = null; update(); restoreView(); }, 500); // The menu can change size too
    });
    window.addEventListener('scroll', saveView, { passive: true, capture: true }); // Before Instagram loads or unloads posts
    document.addEventListener('loadedmetadata', schedule, true);
    window.addEventListener('load', schedule); // The menu can get its size after everything is on the page
    schedule();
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
