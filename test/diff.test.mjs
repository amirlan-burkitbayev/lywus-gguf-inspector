import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { compareFiles } from '../diff.mjs';
import { fixture, run, entry, word, long, str } from '../synthetic.mjs';

const field = (key, n) => entry(key, 4, word(n));
const array = (type, values) => Buffer.concat([word(type), long(values.length), ...values]);

test('header equality ignores order, offsets, trailing bytes and payload', t => {
  const file = fixture(t);
  const md = [field('a', 1), field('b', 2)];
  const a = file([[1,[2]], [0,[2],32,'y']], 40, md);
  const b = file([[0,[2],0,'y'], [1,[2],64]], 70, md.reverse(), 255);
  const r = run('--diff', '--', a, b);
  assert.equal(r.status, 0);
  assert.equal(r.stderr, '');
  assert.equal(JSON.parse(r.stdout).tensorPayloadCompared, false);
  assert.deepEqual(JSON.parse(r.stdout).changes, []);
});

test('added, removed and modified fields and tensors use stable order and exact shapes', t => {
  const file = fixture(t);
  const a = file([[0,[2,2]], [1,[1],32,'y'], [0,[2],64,'old']], 72,
    [field('z',1),field('a',1),field('x.context_length', 128)]);
  const b = file([[0,[4]], [0,[1],32,'y'], [0,[2],64,'new']], 72,
    [entry('a',5,word(1)), field('b',0), field('x.context_length',256)]);
  const r = run('--diff', a, b);
  assert.equal(r.status, 1);
  assert.equal(r.stderr, '');
  assert.equal(run('--diff', a, b).stdout, r.stdout);
  const { changes, counts, changeCount } = JSON.parse(r.stdout);
  assert.equal(changeCount, 8);
  assert.deepEqual(counts.metadata, { added:1, removed:1, modified:2 });
  assert.deepEqual(counts.tensors, counts.metadata);
  assert.deepEqual(changes.map(c => c.key), ['a','b','x.context_length','z','new','old','x','y']);
  assert.equal(changes[2].after.preview, 256);
  assert.deepEqual(changes[6].before.shape, ['2','2']);
  assert.equal(changes[7].after.typeName, 'F32');
  assert.equal(changes[7].before.typeName, 'F16');
});

test('arrays, nested strings, large values, signed zero and NaN bits retain distinct representations', t => {
  const file = fixture(t);
  const numbers = n => array(4,[word(1),word(n)]);
  const make = n => file([], 0, [
    entry('__proto__',9,numbers(n)),
    entry('nested',9,array(9,[array(8,[str('token' + n)])])),
    entry('general.name',8,str('f'.repeat(70000) + n)),
    entry('zero',6,word(n * 0x80000000)),
    entry('nan',6,word(0x7fc00001 + n)),
    entry('big',10,long((1n << 63n) + BigInt(n))),
  ]);
  const a = make(0), b = make(1);
  assert.equal(compareFiles(a, a).changeCount, 0);
  const result = compareFiles(a, b);
  assert.equal(result.changeCount, 6);
  assert.equal(result.changes[0].after.valueSha256, createHash('sha256').update(numbers(1)).digest('hex'));
  assert.ok(!JSON.stringify(result).includes('f'.repeat(500)));
});

test('templates remain opaque, tensor control characters escaped and no partial errors printed', t => {
  const file = fixture(t), a = file([], 0);
  const b = file([[0,[1],0,'\x1b\u202e']], 4, [entry('tokenizer.chat_template',8,str('{{never_execute}}'))]);
  const result = run('--diff', a, b);
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stdout, /never_execute|[\x1b\u202e]/);
  const bad = run('--diff', b, file([[0,[1]]], 3));
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, '');
  assert.equal(JSON.parse(bad.stderr).code, 'TRUNCATED_TENSOR');
  assert.match(JSON.parse(bad.stderr).error, /Input 2/);
});

test('detail caps preserve full counts and key budget fails closed', t => {
  const file = fixture(t), empty = file([],0);
  const make = (count, width) => file([],0,Array.from({ length: count }, (_,i) => field(String(i).padStart(width,'a'),i)));
  const r = compareFiles(empty, make(103,4));
  assert.equal(r.changes.length, 100);
  assert.equal(r.omittedChanges, 3);
  const wide = compareFiles(empty, make(3,65535));
  assert.equal(wide.changes.length, 1);
  assert.equal(wide.omittedChanges, 2);
  assert.throws(() => compareFiles(empty, make(129,65535)), err => err.cause?.code === 'INSPECTION_LIMIT');
});

test('diff requires exactly two paths and rejects hash and shard combinations', () => {
  for (const args of [[], ['a'], ['a','b','c'], ['--sha256','a','b'], ['--split-set','a','b'],
    ['--expect-sha256','0'.repeat(64),'a','b'], ['--diff','a','b']]) {
    const r = run('--diff', ...args);
    assert.equal(r.status, 2);
    assert.equal(JSON.parse(r.stderr).code, 'INPUT_ERROR');
  }
});
