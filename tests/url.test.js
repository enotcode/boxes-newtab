'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('newtab.js', 'utf8');
const code = source.slice(source.indexOf('function isLocalHost'), source.indexOf('const hostName'));
const parseUrl = vm.runInNewContext(code + '\nparseUrl', { URL });

const cases = [
  ['localhost:3000/path?q=1', 'http://localhost:3000/path?q=1'],
  ['LOCALHOST.:443', 'http://localhost.:443/'],
  ['app.localhost:8080', 'http://app.localhost:8080/'],
  ['127.0.0.1:8080', 'http://127.0.0.1:8080/'],
  ['0.0.0.0:3000', 'http://0.0.0.0:3000/'],
  ['10.23.0.1', 'http://10.23.0.1/'],
  ['172.16.0.1', 'http://172.16.0.1/'],
  ['172.31.255.255', 'http://172.31.255.255/'],
  ['172.32.0.1', 'https://172.32.0.1/'],
  ['192.168.1.1', 'http://192.168.1.1/'],
  ['169.254.2.3', 'http://169.254.2.3/'],
  ['[::1]:3000', 'http://[::1]:3000/'],
  ['[::]:3000', 'http://[::]:3000/'],
  ['[fd12::1]', 'http://[fd12::1]/'],
  ['[fe80::1]', 'http://[fe80::1]/'],
  ['[::ffff:192.168.1.1]', 'http://[::ffff:c0a8:101]/'],
  ['[::ffff:8.8.8.8]', 'https://[::ffff:808:808]/'],
  ['[2001:4860:4860::8888]', 'https://[2001:4860:4860::8888]/'],
  ['example.com:80', 'https://example.com:80/'],
  ['localhost.example.com', 'https://localhost.example.com/'],
  ['192.168.1.1.example.com', 'https://192.168.1.1.example.com/'],
  ['https://localhost:3000', 'https://localhost:3000/'],
  ['http://example.com', 'http://example.com/'],
  ['http://user:pass@example.com:8080/path', 'http://user:pass@example.com:8080/path'],
  ['router:8080/path?q=1', 'https://router:8080/path?q=1'],
  ['localhost:3000#top', 'http://localhost:3000/#top'],
  ['mailto:me@site.com', null],
  ['MAILTO:me@site.com?subject=hello', null],
  ['mail\tto:me@site.com', null],
  ['mailto:123', null],
  ['tel:123', null],
  ['sms:123', null],
  ['javascript:alert(1)', null],
  ['data:text/plain,hello', null],
  ['custom:me@site.com', null],
  ['ftp:21', null],
  ['ws://example.com', null],
  ['ftp://localhost', null],
  ['', null],
  ['localhost:invalid', null],
];
for (const [input, expected] of cases) assert.equal(parseUrl(input), expected, input);
console.log('local and public URL parsing passed:', cases.length, 'cases');
