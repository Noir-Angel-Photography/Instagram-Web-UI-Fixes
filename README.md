# Instagram-Web-UI-Fixes

This is a small collection of various fixes and improvements to Instagram's web UI. Check out my [Definitive(ish) Guide to How Instagram Handles Images](https://www.reddit.com/user/NoirAngelPhotography/comments/1j4hugh/a_definitiveish_guide_to_how_instagram_handles/) for more information about how Instagram works behind the scenes.

#### Disclaimer:
Please note that while I am a technically literate person, I am not a coder or software developer. I was only able to develop these tools with AI assistance (Gemini & Claude), albeit with substantial direction and input from me. If anyone with more programming knowledge than I would like to help out, I'd greatly welcome more human input.

## Included tools

### Instagram Image Quality Fix + Extras

This script makes Instagram load the *primary* image (see my guide linked above for an explanation of this terminology) instead of a scaled down copy. Instagram has two ways of serving smaller copies, and the script handles both:

- **Window size:** Instagram saves the size of your browser window in a cookie called `wd`, and its server uses that to decide which copies of a photo to offer. In a small window, even the image's `src` can be a scaled down copy, and the primary image isn't offered at all. The script always reports a very large window (10000x10000), so the primary is offered no matter how big your window really is. Your page layout isn't affected.
- **srcset:** In some parts of the UI, such as the Explore page and the popup you get when clicking a photo in a grid, Instagram uses srcset attributes, which let the browser pick a smaller copy. Sometimes the primary image isn't even one of the choices. Where this happens varies by account: the same post can use srcset in the popup on one account and not on another. The script blocks srcset site-wide.

A small "HD" badge is added after the Like/Comment/Share buttons. Its color tells you about the photo you're currently looking at, including in carousels:

| Badge | Meaning |
|---|---|
| Grey | The primary image was already being shown, with no srcset to remove. |
| Blue | A srcset attribute was removed, and the primary image is still loading. |
| Green | A srcset attribute was removed, and the primary image has loaded. |
| Orange | Instagram sent a scaled down copy anyway. Try refreshing the page. |

If you see that the color of badges has changed in a certain part of the UI, this is an indication that Instagram has changed how it loads images there.

You can also check an image yourself by looking at the `stp` part of its address. A scaled down copy has a size in it, such as `stp=dst-jpg_e35_s480x480_tt6`, while the primary image doesn't, such as `stp=dst-jpg_e35_tt6`.

Hovering on the badge displays a tooltip which explains what it means. It also shows a small overlay over the image displaying its resolution and aspect ratio. Finally, clicking on the badge opens the image in a lightbox view. There are buttons that allow you to quickly fit the image to your browser window or scale it 1:1 with your display's pixels. This view supports standard zoom gestures and is also touch-compatible for those using the site on mobile, or the PWA.

A few things to know:

- After installing or updating, refresh Instagram twice. The first load may still use your real window size.
- If you use a small window, expect more data usage, since you'll be loading larger images.
- The badge relies on Instagram's button labels, so it currently only works with Instagram set to English.

### Instagram Ghost Click Fix

This is the first of hopefully many quality-of-life fixes for anyone following my advice to use the Instagram PWA rather than the app. The web UI has a bug when using touch to navigate. If you open a post from someone's profile grid and tap outside of the post to return to the grid, tapping anywhere that shows the profile grid underneath can open another post, or send you back to the Instagram homepage. This is quite annoying for navigating the site.

It happens because Instagram closes the post as soon as you lift your finger, but right after that, the browser acts as if a mouse moved there and clicked. By then the post is gone, so the grid gets the click, and whatever you tapped looks like a mouse is still hovering over it. This script stops that for taps on the background. Buttons and everything inside of popups, such as when creating a post, still work normally.

It also fixes two things that get stuck when using touch: photos in a grid staying greyed out after you open and close them, and the menu on the left staying open after you close notifications or a popup you opened from it. Both happen because Instagram expects a mouse or keyboard to move away afterwards, which never happens with touch.

Finally, tapping and holding acts like hovering with a mouse. Holding a photo in a grid shows its likes and comments until you touch the screen again, without opening the photo or your browser's own menu for links.

### Instagram Post Page Layout Fix

When you open a post in its own page (by refreshing a post, following a link, or tapping a notification), Instagram limits it to a small box no more than 815 pixels wide, however large your screen is, with "More posts from" pushed up underneath it. This script makes the photo or video as large as your window allows, moves "More posts from" below it, and shows those thumbnails in a single row if your window is wide enough.

It also scales up posts in the main feed, which Instagram limits to 470 pixels wide. Each photo, video or carousel is made as large as it can be while the whole post still fits in your window, so you can see it without scrolling. The column with your account and suggestions stays on screen as you scroll.

On profiles, the grid is widened to fill the window. Instagram still decides how many columns to show based on your window size, so only the size of the thumbnails changes.

Everything adjusts as you resize the window.

On wider windows, clicking Instagram's logo at the top of the menu on the left opens the same kind of menu as it does on phones and narrow windows, where you can switch to your Following and Favorites feeds. Instagram doesn't have a way to get to those on wider windows. The Home button still takes you back to your usual feed.

To change any of this, hover over the small gear at the top right of the feed or a profile (or tap it on a touch screen). On narrow windows, it's in the bar above the feed, beside the notifications button, and only has the setting for the feed. You can turn scaling off for the feed or for profiles, and choose whether the column beside the feed stays on screen, scrolls away, or is hidden, which leaves more room for wide photos. Your choices are saved in your browser, so they survive updates to the script, but clearing Instagram's site data resets them.

It also resizes the popup you get when clicking a photo in a profile grid. Instagram puts landscape photos in a square space there, however wide your window is, cuts off the top and bottom of portrait photos in carousels that mix different shapes, and makes popups tiny on portrait screens and phones. This script works out how large the photo would be with the comments beside it and below it, based on both the shape of your window and the shape of the photo. The comments stay beside the photo, unless moving them below it makes the photo at least 20% wider. Either way, there is always room left to read them.

On phones and other narrow windows, Instagram also leaves the comments out of posts entirely, and "View all comments" only leads back to the same post, so there is no way to read them. This script brings them back, below the photo, both in popups and when a post is opened in its own page.

The popup for creating a post doesn't fit on those screens either: it starts out small, and then gets too wide to reach the Next button. This script keeps it inside of your window, with the filters and caption below the photo.

### Instagram Gallery View

This script replaces the grid on profiles, and the Home, Following and Favorites feeds, with a staggered grid that shows every photo in its own shape, without cropping it. Only the photos are shown. Clicking one opens Instagram's usual popup, with the likes, comments and everything else.

- **Captions:** hover over a photo to see its caption. In the feeds, this also shows who posted it.
- **Carousels:** swipe sideways to go through the photos without opening the post, with two fingers on a trackpad or one on a touch screen. With a mouse, use the arrows that show up when you hover. Clicking opens the popup on the photo you were looking at.
- **Videos** show as a still image with a play symbol, and play in the popup.

The small button at the top right switches between the gallery and Instagram's own view, and keeps you at the same post. Hover over it for a slider that changes how large the photos are (on a touch screen, tap and hold it). Profiles and feeds each remember which view you chose.

A few things to know:

- Ads aren't shown in the gallery, but suggested posts are.
- Each photo uses the smallest copy that is still sharp at the size it's shown, so that long grids stay quick. The popup isn't affected.
- Instagram might not count posts you've only seen in the gallery as seen, so some could come up again.
- In the feeds, opening the popup relies on Instagram's button labels. If Instagram isn't set to English, clicking a photo opens the post in its own page instead.
- It doesn't need any of the other scripts, but it works well with them. If you also use the Post Page Layout Fix, you need version 1.6.11 or newer. On touch screens, the Ghost Click Fix lets you tap and hold a photo to see its caption.

This one relies on how Instagram works behind the scenes more than the others do, so it's the most likely to break when Instagram changes something.

---
Everything below this point is still under construction.

## Tested browsers

These scripts have been tested with TamperMonkey in Microsoft Edge and Safari 27 on a Mac, and with AdGuard on an Android phone, which can also run userscripts. The Ghost Click Fix is for touch screens, and was tested on the phone. The Gallery View is new, and hasn't been tested in Safari yet.

Chrome and other browsers based on Chromium should work the same way as Edge. Other browsers, including Safari on iPhone and iPad, haven't been tested.

## Recommended usage
