'use strict';

// Exercise the real storage code with two independent, offline Chrome replicas.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('newtab.js', 'utf8');
const data = source.slice(source.indexOf('function parseUrl'), source.indexOf('// ---------- icons ----------'));
const storage = data.slice(0, data.indexOf('function withUndo'));
const copy = (value) => structuredClone(value);
function device(initial = {}) {
  const items = copy(initial), changes = [];
  const sync = {
    get: async () => copy(items),
    set: async (entries) => { for (const [key, value] of Object.entries(entries)) { items[key] = copy(value); changes.push([key, copy(value)]); } },
    remove: async (keys) => { for (const key of keys) { delete items[key]; changes.push([key]); } },
  };
  const context = vm.createContext({
    chrome: { storage: { sync, local: { get: async () => ({}) } } },
    crypto: require('node:crypto').webcrypto, URL, structuredClone,
    COLORS: { blue: [] }, boxes: [], render() {}, toast() {}, cancelUndo() {}, t: (x) => x,
  });
  vm.runInContext(storage + '\nthis.api = { migrate, refresh, write, load, getBoxes: () => boxes, setBoxes: value => { boxes = value; } };', context);
  return { ...context.api, items, changes };
}
const link = (id) => ({ id, url: `https://${id}.example/`, name: id, tags: [], key: '', big: false });
const box = (id, links = []) => ({ id, name: id, color: 'blue', cols: 3, links });
function deliver(from, to) {
  for (const [key, value] of from.changes.splice(0)) {
    if (value === undefined) delete to.items[key]; else to.items[key] = copy(value);
  }
}
(async () => {
  const legacy = { order: ['a', 'b'], 'box:a': box('a', [link('x')]), 'box:b': box('b') };
  const seed = device(legacy);
  await seed.migrate();
  assert.equal(seed.items.format, 2);
  assert.equal(seed.items['box:a'], undefined);
  assert.equal(seed.items['site:x'].boxId, 'a');
  seed.changes.length = 0;

  for (const editedBox of ['a', 'b']) {
    const a = device(seed.items), b = device(seed.items);
    await a.migrate(); await a.refresh(); await b.migrate(); await b.refresh();
    const moved = a.getBoxes()[0].links.pop();
    a.getBoxes()[1].links.push(moved);
    await a.write();
    assert.deepEqual(a.changes.map(([key]) => key), ['site:x']);
    b.getBoxes().find((group) => group.id === editedBox).name = 'changed';
    b.getBoxes().find((group) => group.id === editedBox).links.push(link('y'));
    await b.write();
    deliver(a, b); deliver(b, a);
    await a.refresh(); await b.refresh();
    for (const d of [a, b]) {
      const all = d.getBoxes().flatMap((group) => group.links.map((site) => [group.id, site.id]));
      assert.equal(all.filter(([, id]) => id === 'x').length, 1);
      assert.equal(all.find(([, id]) => id === 'x')[0], 'b');
      assert.equal(all.find(([, id]) => id === 'y')[0], editedBox);
      assert.equal(d.getBoxes().find((group) => group.id === editedBox).name, 'changed');
    }
  }
  const restored = device();
  await restored.migrate();
  restored.load({ autoKeys: true, boxes: [box('a', [link('x')])] });
  await restored.write();
  const reopened = device(restored.items);
  await reopened.migrate(); await reopened.refresh();
  assert.equal(reopened.getBoxes()[0].links[0].id, 'x');
  console.log('sync migration, concurrent moves and JSON restore passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
