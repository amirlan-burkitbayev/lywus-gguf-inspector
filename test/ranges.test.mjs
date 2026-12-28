import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectFile } from '../inspect.mjs';
import { fixture, entry, word, run } from '../synthetic.mjs';

// Independent one-block byte expectations. No production table or size helper.
const groups = [
  [1, {0:4, 1:2, 24:1, 25:2, 26:4, 27:8, 28:8, 30:2, 43:1}],
  [32, {2:18, 3:20, 6:22, 7:24, 8:34, 9:36, 20:18, 39:17}],
  [64, {40:36, 42:18}], [128, {41:18, 143:28}],
  [256, {10:84, 11:110, 12:144, 13:176, 14:210, 15:292, 16:66, 17:74,
    18:98, 19:50, 21:110, 22:82, 23:136, 29:56, 34:54, 35:66}],
];
for (const [width, types] of groups) test('exact EOF and short by one, block width ' + width, t => {
  const file = fixture(t);
  for (const [id, bytes] of Object.entries(types)) {
    const rows = [[Number(id), [width * 2, 3, 1, 2]]];
    const r = inspectFile(file(rows, 12 * bytes));
    assert.equal(r.tensorBytesChecked, String(12 * bytes), id);
    assert.equal(r.tensorPayloadVerified, false);
    assert.throws(() => inspectFile(file(rows, 12 * bytes - 1)), { code: 'TRUNCATED_TENSOR' }, id);
    if (width > 1) assert.throws(() => inspectFile(file([[Number(id), [width / 2, 2]]], bytes)),
      { code: 'MALFORMED_GGUF', message: /row width/ });
  }
});

test('sort ranges, accept adjacency and gaps, reject containment and partial overlap', t => {
  const file = fixture(t);
  const tail = [1, [16], 32, 'tail'];
  assert.equal(inspectFile(file([tail, [0, [8]]], 64)).tensorBytesChecked, '64');
  assert.equal(inspectFile(file([tail, [0, [1]]], 64)).tensorBytesChecked, '36');
  for (const n of [9, 17]) assert.throws(() => inspectFile(file([tail, [0, [n]]], 96)), { code: 'OVERLAPPING_TENSORS' });
  assert.throws(() => inspectFile(file([[0,[1]], [0,[1],0,'b']], 32)), { code: 'OVERLAPPING_TENSORS' });
});

test('precision above 2^53, signed element limit and unsigned byte/end limits', t => {
  const file = fixture(t);
  for (const row of [[24,[1n << 63n]], [24,[1n << 32n,1n << 31n]], [28,[1n << 61n]],
    [24,[1], (1n << 64n) - 32n], [24,[1], (1n << 64n) - 64n]]) {
    assert.throws(() => inspectFile(file([row], 1)), { code: 'RANGE_OVERFLOW' });
  }
  assert.throws(() => inspectFile(file([[24,[(1n << 53n) + 1n]]], 1)), /9007199254741057/);
});

test('removed versus unknown codes are distinct from malformed data, including through split CLI', t => {
  const file = fixture(t);
  for (const type of [4,5,31,32,33,36,37,38,44,142,144,0xffffffff]) {
    const code = type < 44 ? 'UNSUPPORTED_LAYOUT' : 'UNKNOWN_TENSOR_TYPE';
    assert.throws(() => inspectFile(file([[type,[1]]], 1)), { code });
  }
  const unknown = file([[999,[1]]], 1);
  for (const args of [[unknown], ['--split-set', unknown, unknown]]) {
    const r = run(...args);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    assert.equal(JSON.parse(r.stderr).code, 'UNKNOWN_TENSOR_TYPE');
  }
});

test('reader profile boundaries and common writer keys', t => {
  const file = fixture(t);
  const name = 'é'.repeat(31);
  const row = [[0,[1],0,name + 'a']];
  const r = inspectFile(file(row, 4, [entry('command-r.context_length',4,word(32)),
    entry('general.base_model.0.name',4,word(1))]));
  assert.equal(r.metadata['command-r.context_length'], 32);
  for (const invalid of [name + 'é', 'a\0b']) {
    assert.throws(() => inspectFile(file([[0,[1],0,invalid]], 4)), { code: 'UNSUPPORTED_LAYOUT' });
  }
  for (const n of [4,24,131072]) assert.throws(() =>
    inspectFile(file(row, 4, [entry('general.alignment',4,word(n))])), { code: 'UNSUPPORTED_LAYOUT' });
  assert.throws(() => inspectFile(file([], 0, [entry('x',99,word(1))])), { code: 'UNKNOWN_METADATA_TYPE' });
});
