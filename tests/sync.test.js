'use strict';

// Exercise the real storage code with two independent, offline Chrome replicas.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('newtab.js', 'utf8');
const data = source.slice(source.indexOf('function isLocalHost'), source.indexOf('// ---------- icons ----------'));
const storage = data.slice(0, data.indexOf('function withUndo'));
const copy = (value) => structuredClone(value);
function device(initial = {}) {
  const items = copy(initial), changes = [];
  const sync = {
    get: async () => copy(items),
    set: async (entries) => {
      for (const [key, value] of Object.entries(entries)) {
        if (Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(value)) > 8192) throw new Error('QUOTA_BYTES_PER_ITEM');
      }
      for (const [key, value] of Object.entries(entries)) { items[key] = copy(value); changes.push([key, copy(value)]); }
    },
    remove: async (keys) => { for (const key of keys) { delete items[key]; changes.push([key]); } },
  };
  const context = vm.createContext({
    chrome: { storage: { sync, local: { get: async () => ({}) } } },
    crypto: require('node:crypto').webcrypto, URL, TextEncoder, structuredClone,
    COLORS: { blue: [] }, boxes: [], render() {}, toast() {}, cancelUndo() {}, t: (x) => x,
  });
  vm.runInContext(storage + '\nthis.api = { migrate, refresh, write, load, shortcutKeys, nextKey, getBoxes: () => boxes, setBoxes: value => { boxes = value; } };', context);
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

  // Two offline devices independently use the same key in different boxes.
  const first = device(seed.items), second = device(seed.items);
  await first.migrate(); await first.refresh(); await second.migrate(); await second.refresh();
  first.getBoxes()[0].links.push({ ...link('aa'), key: '1' }, { ...link('zz'), key: '2' });
  second.getBoxes()[1].links.push({ ...link('bb'), key: '1' });
  await first.write(); await second.write();
  deliver(first, second); deliver(second, first);
  await first.refresh(); await second.refresh();
  for (const d of [first, second]) {
    const keys = d.shortcutKeys();
    assert.equal(keys.get('aa'), '1');
    assert.equal(keys.get('bb'), '3'); // '2' remains with its original owner
    assert.equal(keys.get('zz'), '2');
    assert.equal(d.nextKey(), '4');
    assert.equal(d.changes.length, 0); // resolving a conflict does not rewrite site data
  }
  second.getBoxes().reverse();
  assert.equal(JSON.stringify([...first.shortcutKeys()]), JSON.stringify([...second.shortcutKeys()]));

  const crowded = device();
  crowded.setBoxes([box('a', [
    ...Array.from({ length: 40 }, (_, i) => ({ ...link(String(i).padStart(2, '0')), key: '1' })),
    link('no-key'),
  ])]);
  const assigned = [...crowded.shortcutKeys().values()];
  assert.equal(assigned.filter(Boolean).length, 36);
  assert.equal(new Set(assigned.filter(Boolean)).size, 36);
  assert.equal(crowded.shortcutKeys().get('no-key'), '');
  assert.equal(crowded.nextKey(), '');

  const large = device();
  await large.migrate();
  const many = Array.from({ length: 110 }, (_, i) => link('site' + i));
  assert.ok(Buffer.byteLength(JSON.stringify(box('a', many))) > 8192);
  large.setBoxes([box('a', many), box('b')]);
  await large.write();
  assert.equal(Object.keys(large.items).filter((key) => key.startsWith('site:')).length, 110);
  large.getBoxes()[0].links[0].name = '🐈'.repeat(3000);
  large.getBoxes()[1].name = 'saved despite oversized site';
  large.getBoxes()[0].links.pop();
  await assert.rejects(large.write(), (error) => error.itemTooLarge === true);
  assert.equal(large.items['group:b'].name, 'saved despite oversized site');
  assert.equal(large.items['site:site0'].link.name, 'site0');
  assert.equal(large.items['site:site109'], undefined);
  large.getBoxes()[1].name = 'saved on a later edit';
  await assert.rejects(large.write(), (error) => error.itemTooLarge === true);
  assert.equal(large.items['group:b'].name, 'saved on a later edit');
  large.getBoxes()[0].links[0].name = 'shortened';
  await large.write();
  assert.equal(large.items['site:site0'].link.name, 'shortened');
  console.log('sync migration, concurrent moves, JSON restore and size limits passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
