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
- Backup to a file and restore from it
- No accounts, no tracking, no dependencies, no build step

## Install

1. Download or clone this repository.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** in the top right corner.
4. Click **Load unpacked** and select the repository folder.
5. Open a new tab. If Chrome asks whether to keep the changed page, confirm it.

Keep the folder in place: Chrome loads the extension directly from it. After changing the code, click the reload icon on the extension's card in `chrome://extensions`.

Requires Chrome 120 or later.

## Usage

Click **Customize** to add boxes and sites, edit them, or drag them around.

Every new site gets the next free key: `1`–`9`, `0`, then letters. To change it, edit the site and press another key in the **Key** field, or press Backspace there to remove it.

Chrome puts the cursor in the address bar when a new tab opens, so click the page once before using keyboard shortcuts.

## Languages

English, French, German, Portuguese (Brazil), Russian and Spanish. The language follows Chrome's own language, with English as the fallback.

To add a translation, copy `_locales/en/messages.json` to `_locales/<locale>/messages.json`, translate the `message` values and set `locale` to the language tag, for example `it`.

## Data and permissions

Boxes are stored locally in Chrome and are removed together with the extension. To keep a copy, use **Customize** → **Save a copy to a file**.

- `storage` keeps your boxes
- `favicon` shows the site icons Chrome already has

## License

[MIT](LICENSE)
