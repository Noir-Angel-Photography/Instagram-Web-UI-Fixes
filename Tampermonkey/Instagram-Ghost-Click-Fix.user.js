// ==UserScript==
// @name         Instagram Ghost Click Fix
// @namespace    https://www.noirangel.photo
// @version      2.8.1
// @description  Fixes a bug on Instagram's website with touch screens, where tapping outside of a popup to close it also taps whatever is underneath, and photos and the menu on the left get stuck looking selected.
// @author       Noir Angel
// @match        https://www.instagram.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=instagram.com
// @grant        none
// @run-at       document-start
// @updateURL    https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Ghost-Click-Fix.user.js
// @downloadURL  https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/raw/refs/heads/main/Tampermonkey/Instagram-Ghost-Click-Fix.user.js
// @supportURL   https://github.com/Noir-Angel-Photography/Instagram-Web-UI-Fixes/issues
// ==/UserScript==

(function() {
    'use strict';

    // Instagram closes a popup as soon as you lift your finger from the background around it. Right after
    // that, the browser pretends that a mouse moved there and clicked, for sites that only work with a mouse.
    // By then the popup is gone, so whatever was underneath gets clicked, and looks like a mouse is still over it.
    //
    // So when a tap starts on the background, the browser is told not to do that. Every other tap, including
    // on buttons and everything inside of popups, is left alone.

    const CONTROLS = 'a, button, input, textarea, select, label, [role="button"], [role="menu"], [role="listbox"], [contenteditable]';
    let tap = null; // The current tap, if it started outside of an open popup

    const getPopups = () => Array.from(document.querySelectorAll('[role="dialog"]'));
    const closedPopup = ({ popups }) => popups.some(popup => !popup.isConnected);

    window.addEventListener('pointerdown', (event) => {
        if (!event.isPrimary) { tap = null; return; } // A second finger
        tap = null;
        const el = event.target;
        if (event.pointerType === 'mouse' || !(el instanceof Element)) return; // This only happens with touch
        const popups = getPopups();
        if (!popups.length || el.closest(`[role="dialog"], ${CONTROLS}`)) return;
        const { width, height } = el.getBoundingClientRect();
        tap = {
            el, popups, x: event.clientX, y: event.clientY,
            onBackground: width >= document.documentElement.clientWidth * 0.9 && height >= window.innerHeight * 0.9
        };
        // The background may be removed before the tap ends, and then only the background itself is told about it
        el.addEventListener('touchend', onTouchEnd, { passive: false });
    }, true);

    const onTouchEnd = (event) => {
        if (event.currentTarget instanceof Element) event.currentTarget.removeEventListener('touchend', onTouchEnd);
        const current = tap;
        if (!current || event.defaultPrevented) return;
        const touch = event.changedTouches[0];
        if (!touch || Math.hypot(touch.clientX - current.x, touch.clientY - current.y) > 15) { tap = null; return; } // Not a tap
        if (!event.cancelable || !(current.onBackground || closedPopup(current))) return;
        event.preventDefault(); // No pretend mouse, and no click
        setTimeout(() => {
            if (tap === current) tap = null;
            // In case this popup needed the click to close
            if (!closedPopup(current) && getPopups().length === current.popups.length && current.el.isConnected) current.el.click();
        }, 400);
    };
    window.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });

    // The tap became a scroll or a zoom
    window.addEventListener('pointercancel', () => { tap = null; }, true);

    // A real mouse is being used
    window.addEventListener('pointermove', (event) => { if (event.pointerType === 'mouse') tap = null; }, { capture: true, passive: true });

    // Instagram reacts to a link or button being focused as if you were using a keyboard: photos in a grid turn
    // grey, and the menu on the left opens. Taps focus things too, and closing a popup focuses what you opened it
    // from, so these can get stuck. So with touch, Instagram isn't told when a link or button gets the focus.
    let usingTouch = false;
    window.addEventListener('pointerdown', (event) => { usingTouch = event.pointerType !== 'mouse'; }, true);
    window.addEventListener('keydown', (event) => { if (event.isTrusted && event.key === 'Tab') usingTouch = false; }, true);
    window.addEventListener('focusin', (event) => {
        const el = event.target;
        if (!usingTouch || allowFocus || !(el instanceof Element) || el.closest('[role="dialog"]')) return;
        if (el.matches('a, button, [role="button"], [role="link"]')) event.stopImmediatePropagation();
    }, true);

    // The notifications panel replaces the menu on the left. When the panel closes, the menu comes back opened up,
    // and only closes once the mouse and the keyboard focus have left it, which never happens with touch. So after a
    // tap that closes the panel, act as if both just left the menu. The same goes for popups opened from the menu.
    // Links can have settings from the address of the page added to them, like /?hl=en for the language
    const getHomeLink = () => document.querySelector('a[href="/"]') || document.querySelector('a[href^="/?"]');
    const getMenu = () => {
        for (let el = getHomeLink(); el && el !== document.body; el = el.parentElement) {
            const { left, width, height } = el.getBoundingClientRect();
            if (left <= 1 && height > window.innerHeight * 0.9) return width < document.documentElement.clientWidth / 2 ? el : null;
        }
        return null;
    };
    const MENU_OPEN_WIDTH = 150; // Around 70 when it only shows icons
    let menuCheck = null;
    let allowFocus = false;

    const closeMenu = () => {
        const link = getHomeLink();
        if (document.activeElement && document.activeElement.matches('input, textarea, [contenteditable]')) return; // Typing
        link.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, cancelable: true, composed: true, relatedTarget: document.querySelector('main') }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })); // Focus only counts when using a keyboard
        allowFocus = true;
        link.focus({ preventScroll: true });
        allowFocus = false;
        setTimeout(() => link.blur(), 50);
    };

    // Closes the menu if it's still open, or comes back open, in the next few seconds
    const watchMenu = () => {
        clearInterval(menuCheck);
        let checks = 0;
        let lastWidth = 0;
        let lastTry = -Infinity;
        menuCheck = setInterval(() => {
            const menu = getPopups().length ? null : getMenu();
            const width = menu ? menu.getBoundingClientRect().width : 0;
            // Wait until it has finished moving, and give it time to close before trying again
            if (width > MENU_OPEN_WIDTH && width === lastWidth && checks - lastTry >= 8) {
                lastTry = checks;
                closeMenu();
            }
            lastWidth = width;
            if (++checks >= 30) clearInterval(menuCheck);
        }, 80);
    };

    window.addEventListener('pointerdown', (event) => {
        clearInterval(menuCheck);
        if (event.pointerType !== 'mouse' && event.isPrimary && (!getMenu() || getPopups().length)) watchMenu();
    }, true);

    // Tap and hold acts like hovering with a mouse. On photos it lasts until you touch the screen again, since your
    // finger covers the likes and comments. On everything else it lasts until you lift your finger.
    const HOLD_TIME = 250; // Milliseconds
    let hold = null;
    let onlyHover = false; // Don't count letting go as a tap, or show the browser's own menu

    // Photos in a grid, and the menu on the left. Not other buttons, where a slow tap should still work.
    const isPhoto = (el) => !!el.closest('main a[href*="/p/"], main a[href*="/reel/"]');
    const isInMenu = (el) => {
        const menu = getMenu();
        return !!menu && menu.contains(el);
    };

    const sendHover = ({ el, x, y }, types) => types.forEach(type => {
        const options = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, relatedTarget: /over|out/.test(type) ? document.body : null };
        el.dispatchEvent(type.startsWith('pointer')
            ? new PointerEvent(type, { ...options, pointerType: 'mouse', pointerId: 1, isPrimary: true })
            : new MouseEvent(type, options));
    });

    const endHold = () => {
        if (!hold) return;
        clearTimeout(hold.timer);
        if (hold.hovering) {
            // Instagram may have replaced what you were holding
            if (!hold.el.isConnected) hold.el = document.elementFromPoint(hold.x, hold.y) || document.body;
            sendHover(hold, ['pointerout', 'mouseout']);
            if (hold.inMenu) watchMenu();
        }
        hold = null;
    };

    window.addEventListener('pointerdown', (event) => {
        endHold();
        onlyHover = false;
        if (event.pointerType === 'mouse' || !event.isPrimary || tap || !(event.target instanceof Element)) return;
        const current = { el: event.target, x: event.clientX, y: event.clientY, hovering: false };
        current.timer = setTimeout(() => {
            current.hovering = true;
            current.inMenu = isInMenu(current.el);
            current.stays = !current.inMenu && isPhoto(current.el);
            onlyHover = current.inMenu || current.stays;
            sendHover(current, ['pointerover', 'mouseover', 'mousemove']);
        }, HOLD_TIME);
        hold = current;
    }, true);

    window.addEventListener('pointermove', (event) => {
        if (hold && event.isTrusted && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 10) { endHold(); onlyHover = false; } // Scrolling
    }, { capture: true, passive: true });
    ['pointerup', 'pointercancel', 'touchend', 'touchcancel'].forEach(type => window.addEventListener(type, () => {
        if (hold && !(hold.hovering && hold.stays)) endHold();
    }, { capture: true, passive: true }));

    // When you lift your finger, the browser says that it left the photo, and Instagram hides the likes and comments
    ['pointerout', 'pointercancel'].forEach(type => window.addEventListener(type, (event) => {
        if (hold && hold.hovering && hold.stays && event.pointerType !== 'mouse') event.stopImmediatePropagation();
    }, true));

    // The browser's own menu for links and images, and dragging them, would both cut the hold short
    ['contextmenu', 'dragstart'].forEach(type => window.addEventListener(type, (event) => {
        if (!onlyHover) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true));

    window.addEventListener('touchend', (event) => {
        if (!onlyHover) return;
        if (event.cancelable) event.preventDefault(); // No click
        setTimeout(() => { onlyHover = false; }, 400);
    }, { capture: true, passive: false });
    window.addEventListener('click', (event) => {
        if (!onlyHover) return;
        onlyHover = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);

    // In case the browser does it anyway
    const isStray = (event) => tap && event.target !== tap.el && (tap.onBackground || closedPopup(tap));
    ['mouseover', 'mouseenter', 'mousemove', 'mousedown', 'mouseup', 'click'].forEach(type => {
        window.addEventListener(type, (event) => {
            if (isStray(event)) {
                event.preventDefault();
                event.stopImmediatePropagation();
            }
            if (type === 'click') tap = null;
        }, true);
    });
})();
