// ==UserScript==
// @name         Instagram Gallery View
// @namespace    https://www.noirangel.photo
// @version      0.4.2
// @description  Shows the photos on Instagram profiles and in your feeds uncropped, in a staggered grid with adjustable sizes. Captions show on hover, and clicking a photo opens Instagram's usual popup.
// @author       Noir Angel
// @match        https://www.instagram.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=instagram.com
// @grant        none
// @run-at       document-start
// @updateURL    https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Gallery-View.user.js
// @downloadURL  https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Gallery-View.user.js
// @supportURL   https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/issues
// ==/UserScript==

function main() {
    'use strict';

    const GAP = 6;                            // Space between photos
    // Whether to use the gallery on profiles and in the feeds, and how wide photos should be there, roughly. They always fill the whole row.
    const DEFAULTS = { profile: true, feed: true, size: 320 };
    const MIN_SIZE = 140;
    const MAX_SIZE = 1600;

    const STORAGE_KEY = 'ig-gallery-settings';
    const MARK = 'data-ig-gallery';
    const root = document.documentElement;
    const PROFILE_PATH = /^\/(?!explore|direct|reels|accounts|stories|p\/|reel\/|tv\/)[^/]+\/(?:[a-z_]+\/)?$/; // /username/ and its tabs
    const isFeedPath = () => location.pathname === '/'; // Also Following and Favorites, which only change what's after the ?
    const POST_LINK = 'a[href*="/p/"], a[href*="/reel/"]';

    const loadSettings = () => {
        const result = { ...DEFAULTS };
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
            if (typeof saved.profile === 'boolean') result.profile = saved.profile;
            if (typeof saved.feed === 'boolean') result.feed = saved.feed;
            if (saved.size >= MIN_SIZE && saved.size <= MAX_SIZE) result.size = saved.size;
        } catch (e) { /* Use the defaults */ }
        return result;
    };
    const settings = loadSettings();
    const saveSettings = () => {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (e) { /* Lasts until you leave the page */ }
    };

    const create = (tag, props, ...children) => {
        const el = Object.assign(document.createElement(tag), props);
        el.append(...children);
        return el;
    };

    // ---------------------------------------------------------------------
    // Instagram's own grid
    //   Its thumbnails are cropped, and it only keeps the rows around you on the page. But it has a list of all of the
    //   posts loaded so far, and a function that loads more. This uses those to make another grid in its place. The
    //   original stays on the page, hidden, because its thumbnails are what opens the popups.
    // ---------------------------------------------------------------------
    const getFiber = (el) => el[Object.keys(el).find(key => key.startsWith('__reactFiber$'))] || null;

    // Everything React was given for the elements around this one. There can be an older copy of each, so look at both.
    const findProps = (el, check) => {
        const found = [];
        for (let fiber = getFiber(el); fiber; fiber = fiber.return) {
            for (const copy of [fiber, fiber.alternate]) {
                const props = copy && copy.memoizedProps;
                if (props && typeof props === 'object' && check(props)) found.push(props);
            }
            if (found.length) return found;
        }
        return found;
    };

    const hasStore = (value) => !!value && typeof value === 'object' && !!value.environment && typeof value.environment.getStore === 'function';
    const longest = (copies, key) => copies.reduce((best, props) => (!best || props[key].length > best[key].length ? props : best), null);

    // What Instagram has loaded so far: { ids, hasNext, isLoading, isError, load }
    const getLoaded = (list, isFeed) => {
        // Look from something that was added recently too, since the older ones can have old copies
        const places = Array.from(list.querySelectorAll(isFeed ? 'article' : POST_LINK));
        const from = [places[places.length - 1], places[0], list].filter(Boolean);
        if (!isFeed) {
            const grid = longest(from.flatMap(el => findProps(el, p => Array.isArray(p.media) && typeof p.onLoadNext === 'function' && p.itemsPerRow > 0)), 'media');
            return grid && {
                ids: grid.media.map(media => media.__id), perRow: grid.itemsPerRow,
                hasNext: grid.hasNext, isLoading: grid.isLoadingNext, isError: grid.isLoadingError, load: () => grid.onLoadNext()
            };
        }
        const feed = longest(from.flatMap(el => findProps(el, p => Array.isArray(p.items) && typeof p.onNextPage === 'function')), 'items');
        const page = findProps(from[0], p => typeof p.loadNext === 'function' && 'isLoadingNext' in p);
        return feed && {
            // Each is like { media: { id } }, or something else for suggested posts and ads
            ids: feed.items.map(item => {
                const [type, value] = Object.entries(item || {}).find(([, v]) => v && typeof v === 'object') || [];
                return type && type !== 'ad' && value.id ? value.id : null;
            }),
            perRow: 1, hasNext: feed.hasNextPage, isLoading: page.length > 0 && page.every(p => p.isLoadingNext), isError: false, load: () => feed.onNextPage()
        };
    };

    const getStore = (list) => {
        for (const el of [list, list.querySelector('article')].filter(Boolean)) {
            for (let fiber = getFiber(el); fiber; fiber = fiber.return) {
                const values = fiber.memoizedProps && typeof fiber.memoizedProps === 'object' ? Object.values(fiber.memoizedProps) : [];
                for (let context = fiber.dependencies && fiber.dependencies.firstContext; context; context = context.next) values.push(context.memoizedValue);
                const found = values.find(hasStore);
                if (found) return found.environment.getStore();
            }
        }
        return null;
    };

    const getList = (isFeed) => {
        let el = isFeed ? document.querySelector('main article') : Array.from(document.querySelectorAll(`main ${POST_LINK.split(', ').join(', main ')}`)).find(link =>
            !link.closest(`[${MARK}]`) && !link.closest('article') && link.getBoundingClientRect().width > 0);
        while (el && !((el.style.paddingTop || el.style.paddingBottom) && el.style.flexDirection === 'column')) el = el.parentElement;
        return el || null;
    };

    // Posts in the feed are listed by their own ID, which isn't what they are stored under
    const findKeys = (source, ids) => {
        const missing = new Set(ids.filter(id => id && !source.get(id)));
        const keys = new Map();
        if (missing.size) {
            source.getRecordIDs().forEach(key => {
                const record = source.get(key);
                if (record && record.code && missing.has(record.id) && !keys.has(record.id)) keys.set(record.id, key);
            });
        }
        return (id) => keys.get(id) || id;
    };

    const readPost = (source, id) => {
        const post = source.get(id);
        if (!post || !post.code) return null;
        const follow = (record, key) => (record && record[key] && record[key].__ref ? source.get(record[key].__ref) : null);
        const followAll = (record, key) => (record && record[key] && record[key].__refs ? record[key].__refs.map(ref => ref && source.get(ref)).filter(Boolean) : []);
        const readSlide = (record) => {
            const all = followAll(follow(record, 'image_versions2'), 'candidates').filter(file => file.url && file.width && file.height);
            if (!all.length) return null;
            const largest = all.reduce((a, b) => (b.width > a.width ? b : a));
            const ratio = largest.width / largest.height;
            return {
                ratio,
                files: all.filter(file => Math.abs(file.width / file.height / ratio - 1) < 0.02).sort((a, b) => a.width - b.width), // Not the cropped ones
                alt: record.accessibility_caption || '',
                isVideo: record.media_type === 2
            };
        };
        const carousel = followAll(post, 'carousel_media').map(readSlide);
        const slides = carousel.length && carousel.every(Boolean) ? carousel : [readSlide(post)].filter(Boolean);
        if (!slides.length) return null;
        const caption = follow(post, 'caption');
        const user = follow(post, 'user');
        return {
            username: (user && user.username) || '',
            code: post.code,
            slides,
            slide: 0, // The one being shown
            ratio: slides[0].ratio,
            caption: caption && typeof caption.text === 'string' ? caption.text.trim() : ''
        };
    };

    // ---------------------------------------------------------------------
    // Gallery
    // ---------------------------------------------------------------------
    let gallery = null; // { list, host, wall, store, isFeed, posts, tiles, ... }
    const isOn = () => !!gallery && (gallery.isFeed ? settings.feed : settings.profile);

    const arrange = () => {
        const { wall } = gallery;
        const posts = gallery.posts.filter(post => post.slides); // Not ads, or anything else that isn't a post
        const width = wall.clientWidth;
        if (!width) return;
        const count = Math.max(1, Math.round((width + GAP) / (settings.size + GAP)));
        const size = (width - GAP * (count - 1)) / count;
        const bottoms = Array(count).fill(0);
        posts.forEach(post => {
            // Each one goes in the shortest column, so the newest stay near the top
            const column = bottoms.reduce((best, bottom, i) => (bottom < bottoms[best] - 1 ? i : best), 0);
            Object.assign(post, { x: column * (size + GAP), y: bottoms[column], width: size, height: size / post.ratio });
            bottoms[column] += post.height + GAP;
        });
        gallery.width = width;
        gallery.shortest = Math.min(...bottoms);
        wall.style.height = `${Math.max(0, Math.max(...bottoms) - GAP)}px`;
        gallery.tiles.forEach((tile, i) => place(tile, gallery.posts[i]));
    };

    // Loads the photo being shown, and the ones beside it once you start using the carousel
    const loadSlides = (tile, post, around) => {
        post.slides.forEach((slide, i) => {
            const img = tile.firstElementChild.children[i].firstElementChild;
            if (Math.abs(i - post.slide) > around && !img.src) return;
            // The smallest file that is still sharp
            const needed = Math.min(post.width, post.height * slide.ratio) * (window.devicePixelRatio || 1);
            const { url } = slide.files.find(file => file.width >= needed) || slide.files[slide.files.length - 1];
            if (img.getAttribute('src') !== url) img.src = url;
        });
    };

    const showPosition = (tile, post) => {
        const { slides, slide } = post;
        const badge = tile.querySelector('.badge');
        const text = `${slides[slide].isVideo ? '\u25B6\uFE0E ' : ''}${slides.length > 1 ? `${slide + 1}/${slides.length}` : ''}`.trim();
        if (badge.textContent !== text) badge.textContent = text;
        badge.hidden = !text;
        tile.classList.toggle('first', slide === 0);
        tile.classList.toggle('last', slide === slides.length - 1);
    };

    const place = (tile, post) => {
        const resized = tile.style.width !== `${post.width}px`;
        tile.style.transform = `translate(${post.x}px, ${post.y}px)`;
        tile.style.width = `${post.width}px`;
        tile.style.height = `${post.height}px`;
        loadSlides(tile, post, 0);
        if (resized && tile.isConnected) showSlide(tile, post, post.slide, 'instant');
    };

    const showSlide = (tile, post, i, behavior) => {
        const strip = tile.firstElementChild;
        strip.scrollTo({ left: i * strip.clientWidth, behavior });
    };

    const createTile = (post, i) => {
        // Carousels are a strip that scrolls sideways and stops at each photo. That way the browser takes care of swiping,
        // both with a finger and with two on a trackpad, and swiping up and down still scrolls the page.
        const strip = create('a', { href: `/p/${post.code}/`, draggable: false }, ...post.slides.map(slide =>
            create('div', {}, create('img', { alt: slide.alt, decoding: 'async', draggable: false }))));
        const tile = create('div', { className: 'tile' }, strip);
        const name = gallery.isFeed ? post.username : '';
        if (name || post.caption) {
            tile.append(create('div', { className: 'caption' }, ...(name ? [create('b', {}, name)] : []), ...(post.caption ? [create('span', {}, post.caption)] : [])));
        }
        tile.append(create('div', { className: 'badge' }));
        strip.addEventListener('click', (event) => {
            if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return; // Opens in a new tab or window
            event.preventDefault();
            openPost(i);
        });
        // Not :hover, so that it also works with the tap and hold from the Ghost Click Fix, and doesn't get stuck after tapping
        tile.addEventListener('pointerover', (event) => {
            if (event.pointerType !== 'mouse') return;
            tile.classList.add('hover');
            loadSlides(tile, post, 1);
        });
        tile.addEventListener('pointerout', (event) => {
            if (!(event.relatedTarget instanceof Node && tile.contains(event.relatedTarget))) tile.classList.remove('hover');
        });
        if (post.slides.length > 1) {
            [['previous', 'Previous photo', -1], ['next', 'Next photo', 1]].forEach(([name, label, step]) => {
                const button = create('button', { type: 'button', className: name, tabIndex: -1 });
                button.setAttribute('aria-label', label);
                button.addEventListener('click', () => {
                    const target = Math.min(post.slides.length - 1, Math.max(0, post.slide + step));
                    post.slide = target; // Right away, so quick clicks each count
                    loadSlides(tile, post, 1);
                    showPosition(tile, post);
                    showSlide(tile, post, target, 'smooth');
                    post.moving = Date.now();
                });
                tile.append(button);
            });
            strip.addEventListener('pointerdown', () => loadSlides(tile, post, 1));
            strip.addEventListener('scroll', () => {
                if (!strip.clientWidth || Date.now() - (post.moving || 0) < 600) return;
                const shown = Math.min(post.slides.length - 1, Math.max(0, Math.round(strip.scrollLeft / strip.clientWidth)));
                if (shown === post.slide) return;
                post.slide = shown;
                loadSlides(tile, post, 1);
                showPosition(tile, post);
            }, { passive: true });
        }
        showPosition(tile, post);
        return tile;
    };

    // Only keep the photos around you on the page, so long profiles don't get slow
    const draw = () => {
        const { posts, tiles, wall } = gallery;
        const { top } = wall.getBoundingClientRect();
        const from = -top - window.innerHeight;
        const to = -top + window.innerHeight * 2;
        posts.forEach((post, i) => {
            if (!post.slides) return;
            const show = post.y + post.height > from && post.y < to;
            if (show && !tiles.has(i)) {
                const tile = createTile(post, i);
                place(tile, post);
                tiles.set(i, tile);
                wall.append(tile);
                if (post.slide) showSlide(tile, post, post.slide, 'instant');
            } else if (!show && tiles.has(i)) {
                tiles.get(i).remove();
                tiles.delete(i);
            }
        });
    };

    const wait = (time) => new Promise(resolve => setTimeout(resolve, time));

    // The part of Instagram's code that decides which rows are on the page
    const getRows = (list) => {
        for (let fiber = getFiber(list), i = 0; fiber && i < 14; fiber = fiber.return, i++) {
            const part = fiber.stateNode;
            if (part && typeof part.setState === 'function' && part.state && typeof part.state.renderStart === 'number') return part;
        }
        return null;
    };

    // Has Instagram's own grid put this post on the page, if it isn't already. Returns its thumbnail, or the whole post in the feed.
    const findOriginal = async (i) => {
        const { list, posts, isFeed } = gallery;
        const find = () => {
            const link = Array.from(list.querySelectorAll(POST_LINK)).find(el => el.pathname.split('/').includes(posts[i].code));
            return (link && isFeed ? link.closest('article') : link) || null;
        };
        if (find()) return find();
        const loaded = getLoaded(list, isFeed);
        const rows = getRows(list);
        if (!loaded || !rows) return null;
        const row = Math.floor(i / loaded.perRow);
        for (let tries = 0; tries < 10; tries++) {
            rows.setState({ renderStart: row, renderEnd: row + 1, visibleStart: row, visibleEnd: row + 1 });
            await wait(50);
            if (find()) return find();
        }
        return null;
    };

    // What opens its popup: the thumbnail itself, and the comment button in the feed
    const findOpener = async (i) => {
        const original = await findOriginal(i);
        if (!original || original.tagName !== 'ARTICLE') return original;
        const icon = original.querySelector('svg[aria-label="Comment"]');
        return icon && icon.closest('button, [role="button"]');
    };

    // Moves the popup's carousel to the photo that was showing in the gallery. It's also a strip that scrolls sideways.
    const showInPopup = async ({ code, slide }) => {
        for (let tries = 0, done = 0; tries < 60 && done < 8; tries++) {
            await wait(50);
            if (tries > 10 && !location.pathname.includes(code)) return; // Closed already
            const popup = Array.from(document.querySelectorAll('[role="dialog"]')).pop();
            const photo = popup && popup.querySelector('ul li img, ul li video');
            let strip = photo;
            while (strip && strip !== popup && !(strip.scrollWidth > strip.clientWidth + 20 && /auto|scroll/.test(getComputedStyle(strip).overflowX))) strip = strip.parentElement;
            if (!strip || strip === popup) continue;
            const left = slide * strip.clientWidth;
            if (Math.abs(strip.scrollLeft - left) > 2) strip.scrollTo({ left, behavior: 'instant' });
            done++; // A few times, because the popup can still change size while it's opening
        }
    };

    let opening = false;
    const openPost = async (i) => {
        if (opening) return;
        opening = true;
        const post = gallery.posts[i];
        try {
            const original = await findOpener(i);
            if (!original) { location.assign(`/p/${post.code}/`); return; }
            original.click();
            if (post.slide) showInPopup(post);
        } finally {
            opening = false;
        }
    };

    let lastLoad = 0;
    const loadMore = () => {
        const { list, wall, posts, shortest, isFeed } = gallery;
        const left = wall.getBoundingClientRect().top + shortest - window.innerHeight;
        if (left > window.innerHeight * 1.5) return;
        const loaded = getLoaded(list, isFeed);
        if (!loaded) return;
        if (loaded.ids.length > posts.length) { schedule(); return; }
        if (!loaded.hasNext) return;
        setTimeout(schedule, 50); // See if there is anything new by then
        // Small photos need many batches to fill the window, so get the next one as soon as the last one is there. Further
        // down, where you can't see it yet, there is no hurry. Also wait if nothing came, in case something is wrong.
        const isNew = gallery.loadedFrom !== loaded.ids.length;
        const pause = loaded.isError ? 10000 : isNew && left < window.innerHeight * 0.25 ? 0 : 2000;
        if (loaded.isLoading || Date.now() - lastLoad < pause) return;
        lastLoad = Date.now();
        gallery.loadedFrom = loaded.ids.length;
        loaded.load();
    };

    // The feed is in a narrow column, so let everything around the gallery use all of the space beside the suggestions
    const widen = (on) => {
        document.querySelectorAll(`[${MARK}="wide"], [${MARK}="column"], [${MARK}="row"]`).forEach(el => el.removeAttribute(MARK));
        if (!on || !gallery.isFeed) return;
        const main = gallery.list.closest('main');
        for (let el = gallery.list.parentElement.parentElement; el && el !== main; el = el.parentElement) {
            const { display, flexDirection } = getComputedStyle(el.parentElement);
            const isColumn = el.parentElement !== main && display === 'flex' && flexDirection === 'row';
            el.setAttribute(MARK, isColumn ? 'column' : 'wide');
            if (isColumn) { el.parentElement.setAttribute(MARK, 'row'); return; }
        }
    };

    const close = () => {
        if (!gallery) return;
        const { list, host } = gallery;
        widen(false);
        host.remove();
        list.removeAttribute(MARK);
        if (list.parentElement) list.parentElement.removeAttribute(MARK);
        gallery = null;
    };

    const open = (list, isFeed) => {
        const loaded = getLoaded(list, isFeed);
        const store = loaded && getStore(list);
        if (!store) return;
        const source = store.getSource();
        const getKey = findKeys(source, loaded.ids);
        if (!loaded.ids.some(id => id && readPost(source, getKey(id)))) return;
        const wall = create('div', { className: 'wall' });
        const host = create('div', {}, wall);
        host.setAttribute(MARK, 'host');
        gallery = { list, host, wall, store, isFeed, posts: [], tiles: new Map(), width: 0, shortest: 0 };
        list.parentElement.setAttribute(MARK, 'parent');
        list.parentElement.prepend(host);
        show();
    };

    const show = () => {
        const { list, host, wall, tiles } = gallery;
        host.classList.toggle('off', !isOn());
        widen(isOn());
        if (isOn()) {
            list.setAttribute(MARK, 'list');
            update();
        } else {
            list.removeAttribute(MARK);
            tiles.forEach(tile => tile.remove());
            tiles.clear();
            wall.style.height = '';
            gallery.width = 0; // Arrange everything again when it's turned back on
            window.dispatchEvent(new Event('scroll')); // So Instagram's grid fills in the rows that are in the window now
        }
    };

    // ---------------------------------------------------------------------
    // Keeping your place
    // ---------------------------------------------------------------------
    // The photo in the middle of the window, and which part of it
    const getPlace = () => {
        const { wall, posts, width } = gallery;
        const { top } = wall.getBoundingClientRect();
        const middle = window.innerHeight / 2 - top;
        if (top >= 0 || !width) return null; // At the top of the page, where it should stay
        const distance = (post) => Math.max(post.y - middle, middle - post.y - post.height, 0);
        const post = posts.filter(p => p.slides).reduce((best, p) => (!best || distance(p) < distance(best) ? p : best), null);
        return post && { post, part: Math.min(1, Math.max(0, (middle - post.y) / post.height)) };
    };

    const goTo = ({ post, part }) => {
        const shift = gallery.wall.getBoundingClientRect().top + post.y + part * post.height - window.innerHeight / 2;
        if (Math.abs(shift) >= 1) window.scrollBy(0, shift);
    };

    let sizing = null; // The same photo for as long as you're moving the slider
    const changeSize = (size) => {
        settings.size = size;
        saveSettings();
        if (!isOn()) return;
        const place = (sizing && sizing.place) || getPlace();
        if (sizing) clearTimeout(sizing.timer);
        sizing = { place, timer: setTimeout(() => { sizing = null; }, 800) };
        arrange();
        if (place) goTo(place);
        draw();
        schedule();
    };

    // Scrolls Instagram's own view to this post. Its posts can still change size for a moment, so check for a second.
    const goToOriginal = async (i) => {
        const current = gallery;
        let moved = false;
        const stop = () => { moved = true; };
        const events = ['wheel', 'touchmove', 'pointerdown', 'keydown'];
        events.forEach(type => window.addEventListener(type, stop, { passive: true, capture: true }));
        for (const end = Date.now() + 1000; Date.now() < end && !moved && gallery === current && !isOn();) {
            const el = await findOriginal(i);
            if (!el || moved || isOn()) break;
            const { top, height } = el.getBoundingClientRect();
            const shift = height > window.innerHeight ? top - 60 : top + height / 2 - window.innerHeight / 2;
            if (Math.abs(shift) > 2) window.scrollBy(0, shift);
            await wait(120);
        }
        events.forEach(type => window.removeEventListener(type, stop, { capture: true }));
    };

    // The post in the middle of Instagram's own view
    const getOriginalPlace = () => {
        const { list, isFeed } = gallery;
        const middle = window.innerHeight / 2;
        if (list.getBoundingClientRect().top >= 0) return ''; // At the top of the page, where it should stay
        const distance = (el) => { const { top, bottom } = el.getBoundingClientRect(); return Math.max(top - middle, middle - bottom, 0); };
        const el = Array.from(list.querySelectorAll(isFeed ? 'article' : POST_LINK)).reduce((best, other) => (!best || distance(other) < distance(best) ? other : best), null);
        const link = el && (isFeed ? el.querySelector(POST_LINK) : el);
        return link ? link.pathname : '';
    };

    // Switches between the gallery and Instagram's own view, and stays at the same post
    const changeView = () => {
        const { isFeed, posts } = gallery;
        const place = isOn() ? getPlace() : null;
        const path = isOn() ? '' : getOriginalPlace();
        settings[isFeed ? 'feed' : 'profile'] = !isOn();
        saveSettings();
        show();
        updateMenu();
        if (place) goToOriginal(posts.indexOf(place.post));
        const post = path && posts.find(p => p.slides && path.split('/').includes(p.code));
        if (post) { goTo({ post, part: 0.5 }); draw(); loadMore(); }
    };

    // ---------------------------------------------------------------------
    // Button in the corner, which switches views, and a slider for the size of photos that opens below it
    // ---------------------------------------------------------------------
    const MENU = 'ig-gallery-menu';
    const createIcon = (...rects) => {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        rects.forEach(([x, y, width, height]) => {
            const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            Object.entries({ x, y, width, height, rx: 1.5 }).forEach(([name, value]) => rect.setAttribute(name, value));
            svg.append(rect);
        });
        return svg;
    };

    // Each step of the slider makes photos larger by the same proportion, so that it's as easy to choose small sizes as large ones
    const getMax = () => Math.min(MAX_SIZE, Math.max(600, root.clientWidth));
    const toSize = (value) => Math.round(MIN_SIZE * (getMax() / MIN_SIZE) ** (value / 100));
    const toValue = (size) => Math.round(Math.min(100, 100 * Math.log(size / MIN_SIZE) / Math.log(getMax() / MIN_SIZE)));

    let menu = null;
    const createMenu = () => {
        const staggered = createIcon([3, 3, 8, 11], [3, 16, 8, 5], [13, 3, 8, 5], [13, 10, 8, 11]);
        const even = createIcon([3, 3, 8, 8], [3, 13, 8, 8], [13, 3, 8, 8], [13, 13, 8, 8]);
        staggered.setAttribute('class', 'staggered');
        even.setAttribute('class', 'even');
        const button = create('button', { type: 'button' }, staggered, even);
        const slider = create('input', { type: 'range', min: 0, max: 100, step: 1 });
        slider.setAttribute('aria-label', 'Photo size');
        const small = createIcon(...[3, 10, 17].flatMap(x => [3, 10, 17].map(y => [x, y, 4.5, 4.5])));
        const large = createIcon([3, 3, 18, 18]);
        const box = create('div', { id: MENU }, button, create('div', {}, create('div', {}, small, slider, large)));
        const open = (isOpen) => box.classList.toggle('open', isOpen);

        // Hover with a mouse, or tap and hold on a touch screen, where a tap should only switch views
        let hold = null;
        let held = false;
        box.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') open(true); });
        box.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse' && !event.buttons) open(false); }); // Not while moving the slider
        window.addEventListener('pointerup', (event) => { if (event.pointerType === 'mouse' && !box.contains(event.target)) open(false); });
        document.addEventListener('pointerdown', (event) => { if (!box.contains(event.target)) open(false); });
        button.addEventListener('pointerdown', (event) => {
            held = false;
            if (event.pointerType !== 'mouse') hold = setTimeout(() => { held = true; open(true); }, 400);
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(type => button.addEventListener(type, () => clearTimeout(hold)));
        button.addEventListener('contextmenu', (event) => { if (held || event.pointerType === 'touch') event.preventDefault(); });
        button.addEventListener('click', () => { if (held) held = false; else if (gallery) changeView(); });
        slider.addEventListener('input', () => changeSize(toSize(Number(slider.value))));
        return { box, button, slider };
    };

    const updateMenu = () => {
        // Not shown behind popups, which have their close button in the same corner
        const show = !!gallery && !document.querySelector('[role="dialog"]');
        if (show && !menu) menu = createMenu();
        if (!menu) return;
        const { box, button, slider } = menu;
        if (show && !box.isConnected) document.body.append(box);
        if (box.hidden === show) box.hidden = !show;
        if (!show) return;
        if (Number(slider.value) !== toValue(settings.size)) slider.value = toValue(settings.size);
        if (box.classList.contains('off') === isOn()) box.classList.toggle('off', !isOn());
        const label = isOn() ? 'Switch to Instagram\u2019s view' : 'Switch to the gallery view';
        if (button.title !== label) { button.title = label; button.setAttribute('aria-label', label); }
    };

    // Adds new posts, and keeps what you're looking at in place if the sizes changed
    const update = () => {
        if (!isOn()) return;
        const { list, store, wall, posts, isFeed } = gallery;
        const loaded = getLoaded(list, isFeed);
        if (!loaded) return;
        const resized = Math.abs(wall.clientWidth - gallery.width) >= 1;
        const spot = resized ? getPlace() : null;
        let added = false;
        // It's a different list, such as after deleting a post or refreshing the feed
        if (posts.length > loaded.ids.length || posts.some((post, i) => post.id !== loaded.ids[i])) {
            posts.length = 0;
            gallery.tiles.forEach(tile => tile.remove());
            gallery.tiles.clear();
            added = true;
        }
        if (loaded.ids.length > posts.length) {
            const source = store.getSource();
            const getKey = findKeys(source, loaded.ids.slice(posts.length));
            // Ones that can't be shown keep their place in the list, so that it still matches Instagram's
            loaded.ids.slice(posts.length).forEach(id => posts.push({ ...(id && readPost(source, getKey(id))), id }));
            added = true;
        }
        if (added || resized) arrange();
        if (spot && posts.includes(spot.post)) goTo(spot);
        draw();
        loadMore();
    };

    const check = () => {
        timer = null;
        if (!style.isConnected && document.head) document.head.append(style);
        if (gallery && (!gallery.list.isConnected || !gallery.host.isConnected)) close();
        if (!gallery && (isFeedPath() || PROFILE_PATH.test(location.pathname))) {
            const list = getList(isFeedPath());
            if (list && list.parentElement) open(list, isFeedPath());
        } else {
            update();
        }
        updateMenu();
    };

    let timer = null;
    const schedule = () => { if (!timer) timer = setTimeout(check, 100); };

    const style = document.createElement('style');
    style.textContent = `
        /* Instagram's list keeps its own size, since it measures the posts by it. What's outside of the gallery is cut off, or it could make the page longer. */
        [${MARK}="parent"] { position: relative !important; overflow: clip !important; }
        [${MARK}="list"] {
            position: absolute !important; top: 0 !important; left: 0 !important; width: 100% !important;
            visibility: hidden !important; pointer-events: none !important; z-index: -1 !important;
        }
        [${MARK}="wide"] { width: 100% !important; max-width: none !important; }
        [${MARK}="column"] { flex: 1 1 0 !important; min-width: 0 !important; width: auto !important; max-width: none !important; }
        [${MARK}="row"] { margin-bottom: auto !important; } /* Or Instagram centers it in the window until it's tall enough to fill it */
        @media (min-width: 768px) { [${MARK}="row"] { box-sizing: border-box !important; padding-left: 72px !important; } } /* Instagram's menu */
        [${MARK}="host"] {
            box-sizing: border-box; width: 100%; color: rgb(var(--ig-primary-text, 128, 128, 128)); font-size: 14px; line-height: 18px;
            .wall { position: relative; overflow: hidden; }
            .tile {
                position: absolute; top: 0; left: 0; overflow: hidden; color: #fff;
                background: rgba(128, 128, 128, 0.15); -webkit-touch-callout: none;
            }
            .tile > a {
                display: flex; width: 100%; height: 100%; color: inherit; text-decoration: none; overflow: auto hidden;
                scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior-x: contain; /* Or the browser goes back a page */
            }
            .tile > a::-webkit-scrollbar { display: none; }
            .tile > a > div { flex: none; width: 100%; height: 100%; scroll-snap-align: start; scroll-snap-stop: always; }
            .tile img { display: block; width: 100%; height: 100%; object-fit: contain; }
            button {
                position: absolute; top: 50%; width: 26px; height: 26px; margin: -13px 0 0; padding: 0; border: 0; border-radius: 50%;
                background: rgba(255, 255, 255, 0.7); cursor: pointer; opacity: 0; transition: opacity 0.15s; pointer-events: none;
            }
            button::after {
                content: ""; position: absolute; top: 9px; left: 10px; box-sizing: border-box; width: 8px; height: 8px;
                border: solid #262626; border-width: 2px 0 0 2px; transform: rotate(-45deg);
            }
            button.previous { left: 8px; }
            button.next { right: 8px; }
            button.next::after { left: 8px; transform: rotate(135deg); }
            .tile.hover button { opacity: 1; pointer-events: auto; }
            .tile.hover button:hover { background: #fff; }
            .tile.first button.previous, .tile.last button.next { opacity: 0; pointer-events: none; }
            .caption {
                position: absolute; left: 0; right: 0; bottom: 0; padding: 48px 12px 12px; opacity: 0; transition: opacity 0.15s; pointer-events: none;
                background: linear-gradient(transparent, rgba(0, 0, 0, 0.75));
            }
            .caption b { display: block; font-weight: 600; }
            .caption span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; white-space: pre-line; overflow-wrap: anywhere; }
            .tile.hover .caption, a:focus-visible ~ .caption { opacity: 1; }
            .badge {
                position: absolute; top: 8px; right: 8px; padding: 1px 7px; border-radius: 10px; font-size: 12px;
                background: rgba(0, 0, 0, 0.55); pointer-events: none;
            }
            .badge[hidden] { display: none; }
        }
        [${MARK}="host"].off { display: none; }

        /* Beside the gear of the Layout Fix, if it's there */
        #${MENU} { position: fixed; top: 8px; right: 8px; z-index: 50; color: rgb(var(--ig-primary-text, 128, 128, 128)); -webkit-touch-callout: none; user-select: none; }
        #${MENU}[hidden] { display: none; }
        body:has(> #ig-layout-menu:not([hidden])) #${MENU} { right: 44px; }
        @media (max-width: 767.98px) { /* In the bar at the top */
            #${MENU} { top: 14px; right: 52px; }
            body:has(> #ig-layout-menu:not([hidden])) #${MENU} { right: 88px; }
        }
        #${MENU} > button {
            display: block; width: 32px; height: 32px; margin-left: auto; padding: 7px; border: 0; border-radius: 50%;
            background: none; color: inherit; opacity: 0.35; cursor: pointer; transition: opacity 0.15s; touch-action: manipulation;
        }
        #${MENU}.open > button, #${MENU} > button:focus-visible { opacity: 1; }
        #${MENU} svg { display: block; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; }
        #${MENU}:not(.off) svg.even, #${MENU}.off svg.staggered { display: none; }
        #${MENU} > div { display: none; padding-top: 4px; }
        #${MENU}:not(.off).open > div, #${MENU}:not(.off):has(:focus-visible) > div { display: block; }
        #${MENU} > div > div {
            display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 12px;
            background: rgb(var(--ig-elevated-background, 255, 255, 255)); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
        }
        #${MENU} > div svg { flex: none; width: 16px; height: 16px; fill: currentColor; stroke: none; opacity: 0.65; }
        #${MENU} input {
            appearance: none; -webkit-appearance: none; width: 150px; height: 20px; margin: 0; background: none; color: inherit; cursor: pointer;
        }
        #${MENU} input::-webkit-slider-runnable-track { height: 3px; border-radius: 2px; background: rgba(128, 128, 128, 0.5); }
        #${MENU} input::-moz-range-track { height: 3px; border-radius: 2px; background: rgba(128, 128, 128, 0.5); }
        #${MENU} input::-webkit-slider-thumb {
            -webkit-appearance: none; width: 16px; height: 16px; margin-top: -6.5px; border-radius: 50%; background: currentColor;
        }
        #${MENU} input::-moz-range-thumb { width: 16px; height: 16px; border: 0; border-radius: 50%; background: currentColor; }
        /* Photos can be behind the buttons, so make sure that you can see them */
        @media (min-width: 768px) {
            body:has([${MARK}="list"]) :is(#${MENU}, #ig-layout-menu) > button { background: rgba(0, 0, 0, 0.45); color: #fff; opacity: 0.75; }
            body:has([${MARK}="list"]) :is(#${MENU}, #ig-layout-menu) > button:hover { opacity: 1; }
        }
    `;

    new MutationObserver(schedule).observe(document, { childList: true, subtree: true });
    let frame = null;
    window.addEventListener('scroll', (event) => {
        if (!event.isTrusted || event.target !== document || frame || !isOn()) return;
        frame = requestAnimationFrame(() => { frame = null; if (isOn()) { draw(); loadMore(); } });
    }, { passive: true, capture: true });
    window.addEventListener('resize', schedule);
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
