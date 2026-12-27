'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('newtab.js', 'utf8');
const code = source.slice(source.indexOf('const keyOf ='), source.indexOf("linkForm.elements.key.addEventListener"));
const keyOf = vm.runInNewContext(code + '\nkeyOf');
const cases = [
  ['a', 'KeyQ', 'A'], ['Z', 'KeyW', 'Z'], ['1', 'Digit1', '1'],
  ['ь', 'KeyM', 'M'], ['Й', 'KeyQ', 'Q'], ['é', 'Digit2', '2'], ['à', 'Digit0', '0'],
  [',', 'KeyM', ''], ['-', 'Slash', ''], ['&', 'Digit1', ''], ['"', 'Digit3', ''],
  [';', 'KeyM', ''], ['Dead', 'KeyA', ''], ['Enter', 'KeyE', ''],
  ['é', 'DigitX', ''], ['ж', 'Comma', ''], ['', 'KeyA', ''],
];
for (const [key, physical, expected] of cases) {
  assert.equal(keyOf({ key, code: physical }), expected, `${key} / ${physical}`);
}
console.log('keyboard layout handling passed:', cases.length, 'cases');
