'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('newtab.js', 'utf8');
const code = source.slice(source.indexOf('function isLocalHost'), source.indexOf('// ---------- icons ----------'));
const copy = structuredClone;
const link = (id) => ({ id, url: `https://${id}.example/`, name: id, tags: [], key: '', big: false });
const box = (links) => ({ id: 'a', name: 'a', color: 'blue', cols: 3, links });

async function device() {
  const items = {}, button = { hidden: true }, span = {};
  const toast = { hidden: true, querySelector: (selector) => selector === 'button' ? button : span };
  const sync = {
    get: async () => copy(items),
    set: async (values) => Object.assign(items, copy(values)),
    remove: async (keys) => { for (const key of keys) delete items[key]; },
  };
  const context = vm.createContext({
    chrome: { storage: { sync, local: { get: async () => ({}) } } },
    crypto: require('node:crypto').webcrypto, URL, TextEncoder, structuredClone,
    COLORS: { blue: [] }, boxes: [], render() {}, t: (x) => x,
    $: () => toast, setTimeout: () => 1, clearTimeout() {},
  });
  vm.runInContext('let undoState = null, toastTimer = 0;\n' + code + `
    this.api = { migrate, refresh, save, withUndo, load,
      getBoxes: () => boxes, setBoxes: value => { boxes = value; },
      settled: () => queue, undo: () => $('toast').querySelector('button').onclick() };`, context);
  const d = { ...context.api, items, toast, button, span };
  await d.migrate();
  d.setBoxes([box([link('x')])]);
  d.save(); await d.settled();
  return d;
}

(async () => {
  {
    const d = await device();
    d.withUndo('deleted', () => d.getBoxes()[0].links.pop());
    await d.settled();
    assert.equal(d.toast.hidden, false);
    d.undo(); await d.settled();
    assert.equal(d.getBoxes()[0].links[0].id, 'x');
    assert.equal(d.items['site:x'].boxId, 'a');
  }
  {
    const d = await device();
    d.withUndo('deleted', () => d.getBoxes()[0].links.pop());
    d.getBoxes()[0].links.push(link('y'));
    d.save(); await d.settled();
    assert.equal(d.toast.hidden, true);
    d.undo(); await d.settled();
    assert.equal(d.getBoxes()[0].links[0].id, 'y');
    assert.equal(d.items['site:x'], undefined);
  }
  {
    const d = await device();
    d.withUndo('deleted', () => d.getBoxes()[0].links.pop());
    await d.settled();
    // A remote change is present before its onChanged refresh has run.
    d.items['site:y'] = { boxId: 'a', position: 0, link: link('y') };
    d.undo(); await d.settled();
    assert.equal(d.toast.hidden, true);
    assert.equal(d.getBoxes()[0].links[0].id, 'y');
    assert.equal(d.items['site:x'], undefined);
  }
  {
    const d = await device();
    d.withUndo('imported', () => d.load({ autoKeys: true, boxes: [box([link('y')])] }));
    await d.settled();
    d.undo(); await d.settled();
    assert.equal(d.getBoxes()[0].links[0].id, 'x');
    assert.equal(d.items['site:y'], undefined);
  }
  {
    const d = await device();
    d.getBoxes()[0].links[0].name = '🐈'.repeat(3000);
    d.save(); await d.settled();
    assert.equal(d.span.textContent, 'itemTooLarge');
    assert.equal(d.items['site:x'].link.name, 'x');
  }
  console.log('undo, subsequent edits, remote changes and import passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
