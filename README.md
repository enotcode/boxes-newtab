# Boxes

A Chrome new tab page with colorful boxes for the sites you open every day. Not another bookmarks manager, just the short list you actually use.

![Boxes new tab page with colorful boxes of sites](docs/screenshot.png)

## Features

- Any number of boxes, each with its own color, width and an optional label
- Drag and drop for cards and boxes
- Optional tags that filter sites across boxes
- One-key shortcuts that open sites in a new tab, assigned automatically and easy to change
- Search by name, address or tag (press `/`)
- Light and dark themes that follow the system
- Sync between computers through your Google account in Chrome
- Backup to a file and restore from it
- No separate account, no tracking, no dependencies, no build step

## Install

1. Download `boxes-newtab-<version>.zip` from the Releases page and unzip it, or clone this repository.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** in the top right corner.
4. Click **Load unpacked** and select the unzipped folder or the repository folder.
5. Open a new tab. If Chrome asks whether to keep the changed page, confirm it.

Keep the folder in place: Chrome loads the extension directly from it. After changing the code, click the reload icon on the extension's card in `chrome://extensions`.

Requires Chrome 120 or later.

## Usage

Click **Customize** to add boxes and sites, edit them, or drag them around.

Boxes accepts HTTP and HTTPS addresses. When an address has no protocol, it uses HTTP for localhost and local IP addresses, and HTTPS for other hosts. Enter `http://` or `https://` explicitly to choose a protocol yourself.

Every new site gets the next free key: `1`–`9`, `0`, then letters. To change it, edit the site and press another key in the **Key** field, or press Backspace there to remove it.

If sites added on different computers have the same key, Boxes assigns a free key to each conflicting site in a consistent order. A resolved key can change as additional conflicts sync. If all keys are taken, remaining sites have no shortcut.

Chrome puts the cursor in the address bar when a new tab opens, so click the page once before using keyboard shortcuts.
On layouts where digit keys type punctuation without Shift, press Shift to use the digit shortcut. Other letters can use their physical key position; punctuation does not trigger shortcuts.

## Sync between computers

1. Install Boxes on each computer.
2. Sign in to Chrome with the same Google account and turn on sync for extensions.

Boxes then appear on the other computers by themselves, though Chrome may take a while to deliver them. Chrome syncs the boxes but not the extension itself, so install and update it on each computer separately.

Each site is synced separately, including the box it belongs to. If the same site or box is changed on two computers at once, the last change to that item wins. Chrome allows about 100 KB in total, 8 KB per item, and 512 items; each site and box uses one item. Chrome may also temporarily reject very frequent changes.

If a site, box, or the box order exceeds the per-item limit, Boxes saves the other changes and shows a warning. Shorten the affected text or reduce the number of boxes to save the oversized item. The total storage and item-count limits can still prevent saving; keep a file backup if you reach them.

Update Boxes on all computers before editing on them. Older versions use a different storage format and their changes will not be reflected in the new format. Save a JSON backup before updating; if needed, restore it with **Customize** → **Load from a file**.

## Languages

English, French, German, Portuguese (Brazil), Russian and Spanish. The language follows Chrome's own language, with English as the fallback.

To add a translation, copy `_locales/en/messages.json` to `_locales/<locale>/messages.json`, translate the `message` values and set `locale` to the language tag, for example `it`.

## Data and permissions

Boxes are kept in Chrome's synced storage: on your computer and, if sync is on, in your Google account. The extension sends them nowhere else. To keep a copy, use **Customize** → **Save a copy to a file**.

- `storage` keeps your boxes
- `favicon` shows the site icons Chrome already has

## Packaging

Run `./build.sh` to pack the extension into `dist/boxes-newtab-<version>.zip`. The `key` in `manifest.json` keeps the extension ID the same on every computer, which sync relies on, so do not change it.

## License

[MIT](LICENSE)
