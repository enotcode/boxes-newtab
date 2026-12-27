'use strict';

// Color id -> [background, text]. The id is also the message key of the color name.
const COLORS = {
  blue: ['#2438c9', '#ffffff'], pink: ['#f7b7cd', '#14172b'],
  yellow: ['#ffc53d', '#14172b'], green: ['#0f5b4b', '#ffffff'],
  orange: ['#f4733d', '#14172b'], sky: ['#8cc9f5', '#14172b'],
  violet: ['#6b3fb8', '#ffffff'], mint: ['#9fdcb8', '#14172b'],
  graphite: ['#3a4058', '#ffffff'],
};
const t = (key, ...args) => chrome.i18n.getMessage(key, args.map(String));
const $ = (id) => document.getElementById(id);
const linkDialog = $('linkDialog'), boxDialog = $('boxDialog');
const linkForm = linkDialog.querySelector('form'), boxForm = boxDialog.querySelector('form');

let boxes = [];
let editing = false, tag = '', drag = null;
let linkCtx = null, boxCtx = null; // id being edited in each dialog, null when adding
let undoState = null, toastTimer = 0;

// ---------- localization ----------
for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
for (const attr of ['placeholder', 'aria-label']) {
  for (const node of document.querySelectorAll(`[data-i18n-${attr}]`)) {
    node.setAttribute(attr, t(node.getAttribute(`data-i18n-${attr}`)));
  }
}
// Keep the regional variant (en-GB), but never mix a fallback translation with another language's dates
const uiLanguage = chrome.i18n.getUILanguage();
const locale = uiLanguage.split('-')[0] === t('locale').split('-')[0] ? uiLanguage : t('locale');
document.documentElement.lang = t('locale');

// ---------- data ----------
function isLocalHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.startsWith('[') && host.endsWith(']')) {
    const address = host.slice(1, -1);
    // URL normalizes mapped IPv4 addresses to two hexadecimal groups.
    const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(address);
    if (mapped) {
      const high = parseInt(mapped[1], 16), low = parseInt(mapped[2], 16);
      return isLocalHost([high >> 8, high & 255, low >> 8, low & 255].join('.'));
    }
    const first = parseInt(address.split(':')[0], 16);
    return address === '::1' || address === '::' ||
      (first >= 0xfc00 && first <= 0xfdff) || (first >= 0xfe80 && first <= 0xfebf);
  }
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every((part) => /^\d+$/.test(part))) return false;
  const [a, b] = parts.map(Number);
  return a === 10 || a === 127 || (a === 0 && parts.every((part) => Number(part) === 0)) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}
function parseUrl(text) {
  const s = String(text ?? '').trim();
  if (!s || /[\x00-\x1f\x7f]/.test(s)) return null;
  try {
    const explicit = /^[a-z][a-z\d+.-]*:\/\//i.test(s);
    // Without ://, a colon may introduce a scheme or a numeric port.
    if (!explicit && /^[a-z][a-z\d+.-]*:/i.test(s)) {
      if (/^(?:mailto|tel|sms|data|javascript|file|blob|ftp|ws|wss):/i.test(s) ||
          !/^[^/?#:@]+:\d+(?:[/?#]|$)/.test(s)) return null;
    }
    const protocol = !explicit && isLocalHost(new URL('http://' + s).hostname) ? 'http://' : 'https://';
    const url = new URL(explicit ? s : protocol + s);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}
const hostName = (url) => new URL(url).hostname.replace(/^www\./, '');
const parseTags = (list) => [...new Set(list.map((t) => String(t).trim().toLowerCase()).filter(Boolean))];

// Normalizes data coming from storage or an imported file
function clean(data) {
  if (!Array.isArray(data)) return [];
  return data.filter((b) => b && typeof b === 'object').map((b) => ({
    id: crypto.randomUUID(),
    ...(typeof b.id === 'string' && { id: b.id }),
    name: String(b.name ?? ''),
    color: Object.hasOwn(COLORS, b.color) ? b.color : 'blue',
    cols: Math.min(8, Math.max(1, Math.round(Number(b.cols)) || 3)),
    links: (Array.isArray(b.links) ? b.links : []).filter((l) => l && parseUrl(l.url)).map((l) => ({
      id: typeof l.id === 'string' ? l.id : crypto.randomUUID(),
      url: parseUrl(l.url),
      name: String(l.name ?? '') || hostName(parseUrl(l.url)),
      tags: parseTags(Array.isArray(l.tags) ? l.tags : []),
      key: /^[A-Z0-9]$/.test(l.key) ? l.key : '',
      big: Boolean(l.big),
    })),
  }));
}
// Shortcuts are handed out in this order.
const KEYS = [...'1234567890QWERTYUIOPASDFGHJKLZXCVBNM'];
// Resolve conflicting claims consistently without writing over concurrent site edits.
function shortcutKeys() {
  const links = boxes.flatMap((b) => b.links).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const used = new Set(links.map((l) => l.key).filter(Boolean));
  const claimed = new Set(), result = new Map(), conflicts = [];
  for (const link of links) {
    if (!link.key) result.set(link.id, '');
    else if (!claimed.has(link.key)) { claimed.add(link.key); result.set(link.id, link.key); }
    else conflicts.push(link);
  }
  for (const link of conflicts) {
    const key = KEYS.find((k) => !used.has(k)) ?? '';
    result.set(link.id, key);
    if (key) used.add(key);
  }
  return result;
}
function nextKey() {
  const used = new Set(shortcutKeys().values());
  return KEYS.find((k) => !used.has(k)) ?? '';
}
// Files saved before automatic shortcuts have no autoKeys mark: give keys to the sites that lack them
function load(data) {
  boxes = clean(data.boxes);
  if (data.autoKeys) return;
  for (const b of boxes) for (const l of b.links) l.key ||= nextKey();
}

// ---------- synced storage ----------
// A site's contents and its box are stored together. Moving it changes one item,
// so concurrent changes to either box cannot duplicate or lose that site.
const BOX = 'group:', SITE = 'site:', FORMAT = 'format';
const pack = () => new Map([
  ['order', JSON.stringify(boxes.map((b) => b.id))],
  ...boxes.map(({ links, ...box }) => [BOX + box.id, JSON.stringify(box)]),
  ...boxes.flatMap((box) => box.links.map((link, position) =>
    [SITE + link.id, JSON.stringify({ boxId: box.id, position, link })])),
]);
const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
let saved = pack(); // what the storage holds, as far as this tab knows
let queue = Promise.resolve(); // reads and writes run one at a time

function save() {
  cancelUndo();
  render();
  queue = queue.then(write).catch(showSaveError);
}
const showSaveError = (error) => toast(t(error?.itemTooLarge ? 'itemTooLarge' : 'saveFailed'));
async function write() {
  const next = pack();
  const changed = [...next].filter(([k, v]) => saved.get(k) !== v);
  const removed = [...saved.keys()].filter((k) => !next.has(k));
  // Chrome counts UTF-8 bytes of both the key and its JSON value per item.
  const encoder = new TextEncoder();
  const valid = changed.filter(([k, v]) => encoder.encode(k).length + encoder.encode(v).length <= 8192);
  if (valid.length) {
    await chrome.storage.sync.set(Object.fromEntries(valid.map(([k, v]) => [k, JSON.parse(v)])));
    for (const [k, v] of valid) saved.set(k, v);
  }
  if (removed.length) {
    await chrome.storage.sync.remove(removed);
    for (const k of removed) saved.delete(k);
  }
  if (valid.length !== changed.length) {
    const error = new Error('Sync item exceeds the per-item limit');
    error.itemTooLarge = true;
    throw error;
  }
}
// Copy the old format before removing it. If the copy fails, the original remains.
async function migrate() {
  const [items, { data }] = await Promise.all([chrome.storage.sync.get(null), chrome.storage.local.get('data')]);
  if (items[FORMAT] === 2) return;
  const oldKeys = Object.keys(items).filter((k) => k.startsWith('box:'));
  if (oldKeys.length || Array.isArray(items.order)) {
    const order = Array.isArray(items.order) ? items.order : [];
    const rank = (b) => (order.includes(b.id) ? order.indexOf(b.id) : order.length);
    boxes = clean(oldKeys.sort().map((k) => items[k])).sort((a, b) => rank(a) - rank(b));
  } else if (data) load(data);
  const next = pack();
  await chrome.storage.sync.set({ ...Object.fromEntries([...next].map(([k, v]) => [k, JSON.parse(v)])), [FORMAT]: 2 });
  saved = next;
  if (oldKeys.length) await chrome.storage.sync.remove(oldKeys);
}
async function refresh() {
  const items = await chrome.storage.sync.get(null);
  // Edits made here are not saved yet: keep them, saving them triggers another refresh
  if (!same(pack(), saved)) return;
  const order = Array.isArray(items.order) ? items.order : [];
  // A box missing from the order was added on another computer at the same time: show it last
  const rank = (b) => (order.includes(b.id) ? order.indexOf(b.id) : order.length);
  const before = boxes;
  const groups = Object.keys(items).filter((k) => k.startsWith(BOX)).sort().map((k) => ({ ...items[k], links: [] }));
  const byId = new Map(groups.map((b) => [b.id, b]));
  const sites = Object.keys(items).filter((k) => k.startsWith(SITE)).sort().map((k) => items[k]);
  sites.sort((a, b) => (Number(a?.position) || 0) - (Number(b?.position) || 0));
  for (const site of sites) if (site?.link && byId.has(site.boxId)) byId.get(site.boxId).links.push(site.link);
  boxes = clean(groups).sort((a, b) => rank(a) - rank(b));
  const next = pack();
  if (same(next, saved)) { boxes = before; return; }
  cancelUndo();
  saved = next;
  render();
}

const findBox = (id) => boxes.find((b) => b.id === id);
function takeLink(id) {
  for (const b of boxes) {
    const i = b.links.findIndex((l) => l.id === id);
    if (i >= 0) return b.links.splice(i, 1)[0];
  }
}
function withUndo(text, change) {
  const before = structuredClone(boxes);
  change();
  save();
  toast(text, before);
}
function toast(text, before = null) {
  undoState = before;
  $('toast').querySelector('span').textContent = text;
  $('toast').querySelector('button').hidden = !before;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { undoState = null; $('toast').hidden = true; }, 7000);
}
function cancelUndo() {
  if (!undoState) return;
  undoState = null;
  clearTimeout(toastTimer);
  $('toast').hidden = true;
}
$('toast').querySelector('button').onclick = () => {
  if (!undoState) return;
  const snapshot = undoState;
  // Process pending writes and check storage before applying a whole-state snapshot.
  queue = queue.then(async () => {
    await refresh();
    if (undoState !== snapshot) return;
    boxes = snapshot;
    cancelUndo();
    render();
    await write();
  }).catch(showSaveError);
};

// ---------- icons ----------
const faviconUrl = (page) => {
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', page);
  u.searchParams.set('size', '64');
  return u.href;
};
const readIcon = async (page) => {
  const bytes = new Uint8Array(await (await fetch(faviconUrl(page))).arrayBuffer());
  return bytes.join();
};
const blankIcon = readIcon('https://no-such-site.invalid/').catch(() => '');
const iconCache = new Map(); // url -> whether Chrome has a real icon for it
function hasIcon(url) {
  if (!iconCache.has(url)) {
    iconCache.set(url, Promise.all([readIcon(url), blankIcon]).then(([a, b]) => a !== b, () => false));
  }
  return iconCache.get(url);
}

// ---------- rendering ----------
function el(name, props = {}, ...children) {
  const node = Object.assign(document.createElement(name), props);
  node.append(...children);
  return node;
}
function matches(link) {
  const q = $('search').value.trim().toLowerCase();
  return (!tag || link.tags.includes(tag)) &&
    (!q || [link.name, link.url, ...link.tags].some((s) => s.toLowerCase().includes(q)));
}
// Boxes fill rows strictly in order. Each one then moves straight up until it meets
// the box above it, but never sideways or into an earlier row.
let layoutFrame = 0;
const layoutObserver = new ResizeObserver(() => scheduleLayout());
function scheduleLayout() {
  if (layoutFrame) return;
  layoutFrame = requestAnimationFrame(() => {
    layoutFrame = 0;
    layoutBoxes();
  });
}
function layoutBoxes() {
  const main = $('boxes');
  if (main.classList.contains('empty-state')) return;
  const width = main.clientWidth, gap = 16;
  const count = Math.max(1, Math.floor((width + gap) / (118 + gap)));
  const track = (width - (count - 1) * gap) / count;
  const columns = String(count);
  if (main.style.getPropertyValue('--grid-columns') !== columns) main.style.setProperty('--grid-columns', columns);
  const rows = [];
  let used = count;
  for (const node of main.children) {
    const isBox = node.classList.contains('box');
    const requested = isBox ? Number(node.style.getPropertyValue('--cols')) : 2;
    // A single column needs room for the card plus the box padding.
    const span = Math.min(count, requested === 1 && count > 1 && track < 136 ? 2 : requested);
    if (used + span > count) { rows.push([]); used = 0; }
    rows.at(-1).push({ node, span, max: isBox ? Math.floor(span * 1.5) : span });
    used += span;
  }
  // Widen boxes to close the space left at the end of every row but the last.
  for (const row of rows.slice(0, -1)) {
    let free = count - row.reduce((sum, item) => sum + item.span, 0);
    while (free > 0) {
      const growable = row.filter((item) => item.span < item.max);
      if (!growable.length) break;
      for (const item of growable.slice(0, free)) { item.span++; free--; }
    }
  }
  const setStyle = (node, name, value) => { if (node.style[name] !== value) node.style[name] = value; };
  for (const row of rows) {
    let col = 0;
    for (const item of row) {
      item.col = col;
      col += item.span;
      setStyle(item.node, 'gridColumnStart', String(item.col + 1));
      setStyle(item.node, 'gridColumnEnd', `span ${item.span}`);
    }
  }
  // Heights depend on the widths above, so measure them only now. Grid rows are 1px.
  for (const row of rows) for (const item of row) item.height = Math.ceil(item.node.getBoundingClientRect().height) + gap;
  const bottoms = Array(count).fill(0);
  let rowTop = 0;
  for (const row of rows) {
    for (const item of row) {
      const top = Math.max(rowTop, ...bottoms.slice(item.col, item.col + item.span));
      item.bottom = top + item.height;
      bottoms.fill(item.bottom, item.col, item.col + item.span);
      setStyle(item.node, 'gridRowStart', String(top + 1));
      setStyle(item.node, 'gridRowEnd', `span ${item.height}`);
    }
    rowTop = Math.min(...row.map((item) => item.bottom));
  }
}
function watchLayout(main) {
  layoutObserver.disconnect();
  layoutObserver.observe(main);
  for (const node of main.children) if (!node.classList.contains('empty')) layoutObserver.observe(node);
  layoutBoxes();
}
function render() {
  document.body.classList.toggle('editing', editing);
  $('edit').textContent = editing ? t('done') : t('customize');
  $('edit').setAttribute('aria-pressed', editing);
  $('tools').hidden = !editing;
  $('search').parentElement.hidden = editing;

  const tags = [...new Set(boxes.flatMap((b) => b.links.flatMap((l) => l.tags)))];
  if (!tags.includes(tag)) tag = '';
  $('tags').replaceChildren(...(tags.length && !editing ? ['', ...tags] : []).map((name) => {
    const b = el('button', { type: 'button', textContent: name || t('all'), onclick: () => { tag = name; render(); } });
    b.setAttribute('aria-pressed', name === tag);
    return b;
  }));

  const main = $('boxes');
  if (!boxes.length && !editing) {
    main.classList.add('empty-state');
    main.replaceChildren(el('div', { className: 'empty' },
      el('h2', { textContent: t('emptyTitle') }),
      el('p', { textContent: t('emptyText') }),
      el('button', { type: 'button', className: 'btn primary', textContent: t('createBox'), onclick: () => openBox() })));
    watchLayout(main);
    return;
  }
  const filtering = !editing && (tag || $('search').value.trim());
  const shortcuts = shortcutKeys();
  const nodes = boxes.filter((b) => !filtering || b.links.some(matches)).map((b) => renderBox(b, filtering, shortcuts));
  if (editing) nodes.push(el('button', { type: 'button', className: 'newbox', textContent: t('newBox'), onclick: () => openBox() }));
  else if (!nodes.length) nodes.push(el('div', { className: 'empty' }, el('h2', { textContent: t('nothingFound') })));
  main.classList.toggle('empty-state', nodes[0]?.classList.contains('empty') ?? false);
  main.replaceChildren(...nodes);
  watchLayout(main);
}
function renderBox(box, filtering, shortcuts) {
  const node = el('section', { className: box.cols === 1 ? 'box single' : 'box' });
  node.style.setProperty('--c', COLORS[box.color][0]);
  node.style.setProperty('--on', COLORS[box.color][1]);
  node.style.setProperty('--cols', box.cols);
  if (box.name || editing) {
    const head = el('div', { className: 'head' }, el('h2', { textContent: box.name }));
    if (editing) head.append(el('button', { type: 'button', textContent: t('editBox'), onclick: () => openBox(box.id) }));
    node.append(head);
  }
  const list = el('div', { className: 'links' });
  list.append(...box.links.filter((l) => !filtering || matches(l)).map((l) => renderLink(l, shortcuts.get(l.id))));
  if (editing) {
    list.append(el('button', { type: 'button', className: 'link add', textContent: t('addSite'), onclick: () => openLink(box.id) }));
    makeDraggable(node, 'box', box.id);
  }
  node.append(list);
  return node;
}
function renderLink(link, shortcut) {
  const node = editing
    ? el('button', { type: 'button', onclick: () => openLink(null, link.id) })
    : el('a', { href: link.url });
  node.className = link.big ? 'link big' : 'link';
  node.title = link.name;
  const letter = el('i', { textContent: [...link.name][0].toUpperCase(), ariaHidden: 'true' });
  node.append(letter, el('span', { textContent: link.name }));
  if (shortcut) node.append(el('kbd', { textContent: shortcut }));
  hasIcon(link.url).then((ok) => {
    if (ok) letter.replaceWith(el('img', { src: faviconUrl(link.url), alt: '', draggable: false }));
  });
  if (editing) makeDraggable(node, 'link', link.id);
  return node;
}

// ---------- drag and drop ----------
function makeDraggable(node, type, id) {
  node.draggable = true;
  node.addEventListener('dragstart', (e) => {
    e.stopPropagation();
    drag = { type, id };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    node.classList.add('dragging');
  });
  node.addEventListener('dragend', () => { drag = null; node.classList.remove('dragging'); });
  // A card can be dropped on a card or a box, a box only on another box
  const accepts = () => drag && drag.id !== id && (drag.type === 'link' || type === 'box');
  node.addEventListener('dragover', (e) => {
    if (drag?.id === id) { e.stopPropagation(); return; }
    if (!accepts()) return;
    e.preventDefault();
    e.stopPropagation();
    document.querySelectorAll('.over').forEach((n) => n !== node && n.classList.remove('over'));
    node.classList.add('over');
  });
  node.addEventListener('dragleave', () => node.classList.remove('over'));
  node.addEventListener('drop', (e) => {
    if (drag?.id === id) { e.stopPropagation(); return; }
    if (!accepts()) return;
    e.preventDefault();
    e.stopPropagation();
    const r = node.getBoundingClientRect();
    move(drag, type, id, e.clientX > r.left + r.width / 2);
    drag = null;
  });
}
function move(from, type, id, after) {
  if (from.type === 'box') {
    const i = boxes.findIndex((b) => b.id === from.id);
    if (i < 0) return;
    const [box] = boxes.splice(i, 1);
    boxes.splice(boxes.findIndex((b) => b.id === id) + (after ? 1 : 0), 0, box);
  } else {
    const link = takeLink(from.id);
    if (!link) return;
    if (type === 'box') findBox(id).links.push(link);
    else {
      const box = boxes.find((b) => b.links.some((l) => l.id === id));
      box.links.splice(box.links.findIndex((l) => l.id === id) + (after ? 1 : 0), 0, link);
    }
  }
  save();
}

// ---------- site dialog ----------
function openLink(boxId, linkId = null) {
  const box = linkId ? boxes.find((b) => b.links.some((l) => l.id === linkId)) : findBox(boxId);
  const link = box.links.find((l) => l.id === linkId);
  const f = linkForm.elements;
  linkCtx = linkId;
  $('linkTitle').textContent = link ? t('editSite') : t('addSite');
  linkForm.querySelector('.error').textContent = '';
  linkForm.querySelector('[data-act=delete]').hidden = !link;
  f.box.replaceChildren(...boxes.map((b, i) => new Option(b.name || t('unlabeledBox', i + 1, t(b.color)), b.id)));
  f.box.value = box.id;
  f.url.value = link?.url ?? '';
  f.name.value = link?.name ?? '';
  f.tags.value = link?.tags.join(', ') ?? '';
  f.key.value = link ? shortcutKeys().get(link.id) : nextKey();
  f.big.checked = link?.big ?? false;
  linkDialog.showModal();
  f.url.focus();
}
// Use the typed Latin letter or digit; for other letters use their physical key.
// Punctuation and named keys must never become shortcuts through their position.
const keyOf = (e) => {
  if (/^[a-z\d]$/i.test(e.key)) return e.key.toUpperCase();
  if (/^\p{L}$/u.test(e.key)) return /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code)?.slice(1).find(Boolean) ?? '';
  return '';
};
linkForm.elements.key.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Backspace' || e.key === 'Delete') e.target.value = '';
  else if (keyOf(e)) e.target.value = keyOf(e);
  else return;
  e.preventDefault();
});
linkForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = linkForm.elements;
  const url = parseUrl(f.url.value);
  if (!url) {
    linkForm.querySelector('.error').textContent = t('badAddress');
    f.url.focus();
    return;
  }
  const target = findBox(f.box.value);
  if (!target) { linkDialog.close(); return; }
  const link = {
    id: linkCtx ?? crypto.randomUUID(), url, name: f.name.value.trim() || hostName(url),
    tags: parseTags(f.tags.value.split(',')), key: f.key.value, big: f.big.checked,
  };
  // A key opens exactly one site: whoever had this key gets another one below
  const shortcuts = shortcutKeys();
  const robbed = link.key && boxes.flatMap((b) => b.links).find((l) => shortcuts.get(l.id) === link.key && l.id !== link.id);
  const at = target.links.findIndex((l) => l.id === link.id);
  if (at >= 0) target.links[at] = link;
  else { takeLink(link.id); target.links.push(link); }
  if (robbed) { robbed.key = ''; robbed.key = nextKey(); }
  linkDialog.close();
  save();
});
linkForm.querySelector('[data-act=delete]').onclick = () => {
  linkDialog.close();
  withUndo(t('siteDeleted'), () => takeLink(linkCtx));
};

// ---------- box dialog ----------
$('colors').append(...Object.entries(COLORS).map(([id, [hex]]) => {
  const title = t(id);
  const input = el('input', { type: 'radio', name: 'color', value: id, title, ariaLabel: title });
  input.style.setProperty('--c', hex);
  return input;
}));
function openBox(id = null) {
  const box = findBox(id);
  const f = boxForm.elements;
  boxCtx = id;
  $('boxTitle').textContent = box ? t('editBox') : t('newBox');
  boxForm.querySelector('[data-act=delete]').hidden = !box;
  f.name.value = box?.name ?? '';
  f.cols.value = box?.cols ?? 3;
  const names = Object.keys(COLORS);
  f.color.value = box?.color ?? names.find((c) => !boxes.some((b) => b.color === c)) ?? names[boxes.length % names.length];
  boxDialog.showModal();
}
boxForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = boxForm.elements;
  const values = { name: f.name.value.trim(), color: f.color.value, cols: Number(f.cols.value) };
  const id = boxCtx;
  boxDialog.close();
  if (id === null) {
    boxes.push({ id: crypto.randomUUID(), ...values, links: [] });
    editing = true; // show where to add sites right away
    save();
    return;
  }
  // A remote deletion may already be in storage but still be waiting for refresh.
  queue = queue.then(async () => {
    const key = BOX + id;
    const wasSaved = saved.has(key);
    const stored = await chrome.storage.sync.get(key);
    await refresh();
    const box = findBox(id);
    if (!box || (wasSaved && !Object.hasOwn(stored, key))) return;
    Object.assign(box, values);
    cancelUndo();
    editing = true;
    render();
    await write();
  }).catch(showSaveError);
});
boxForm.querySelector('[data-act=delete]').onclick = () => {
  boxDialog.close();
  withUndo(t('boxDeleted'), () => { boxes = boxes.filter((b) => b.id !== boxCtx); });
};
document.querySelectorAll('[data-act=cancel]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

// ---------- backup file ----------
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ autoKeys: true, boxes }, null, 2)], { type: 'application/json' }));
  el('a', { href: url, download: 'boxes.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('import').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data?.boxes)) throw new Error('no boxes');
    withUndo(t('boxesLoaded'), () => load(data));
  } catch { toast(t('badFile')); }
};

// ---------- search, shortcuts, startup ----------
$('edit').onclick = () => { editing = !editing; tag = ''; $('search').value = ''; render(); };
$('search').addEventListener('input', render);
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.value.trim()) document.querySelector('a.link')?.click();
  if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); render(); }
});
document.addEventListener('keydown', (e) => {
  if (editing || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (e.target.closest?.('input,select,dialog')) return;
  if (e.key === '/') { e.preventDefault(); $('search').focus(); return; }
  const key = keyOf(e);
  const shortcuts = shortcutKeys();
  const link = key && boxes.flatMap((b) => b.links).find((l) => shortcuts.get(l.id) === key);
  if (link) window.open(link.url, '_blank', 'noopener');
});
// Another tab or another computer changed the boxes
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') queue = queue.then(refresh).catch(console.error);
});
const today = new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
$('date').textContent = today[0].toLocaleUpperCase(locale) + today.slice(1);
queue = queue.then(migrate).catch(() => toast(t('saveFailed'))).then(refresh).catch(console.error).then(render);
