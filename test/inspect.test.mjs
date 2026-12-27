import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { inspectFile } from '../inspect.mjs';
import { inspectSplitSet } from '../split.mjs';

const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const str = s => { const b = Buffer.from(s); return Buffer.concat([u64(b.length), b]); };
const kv = (key, type, body) => Buffer.concat([str(key), u32(type), body]);
const tensor = (name = 'weight', offset = 0, dims = [2]) => Buffer.concat([str(name), u32(dims.length), ...dims.map(u64), u32(0), u64(offset)]);
function fixture({ metadata = [kv('general.architecture', 8, str('example'))], tensors = [tensor()], alignment = 32, payload = Buffer.alloc(64), version = 3 } = {}) {
  const prefix = Buffer.concat([Buffer.from('GGUF'), u32(version), u64(tensors.length), u64(metadata.length), ...metadata, ...tensors]);
  return Buffer.concat([prefix, Buffer.alloc((alignment - prefix.length % alignment) % alignment), payload]);
}
function file(t, bytes) {
  const dir = mkdtempSync(join(tmpdir(), 'lywus-gguf-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'example.gguf'); writeFileSync(path, bytes); return path;
}
const CLI = fileURLToPath(new URL('../cli.mjs', import.meta.url));

test('reads a synthetic v3 header and reports no payload verification', t => {
  const report = inspectFile(file(t, fixture()));
  assert.equal(report.version, 3); assert.equal(report.metadata['general.architecture'], 'example');
  assert.equal(report.tensorCount, 1); assert.equal(report.tensorTypes['0'], 1);
  assert.equal(report.tensorPayloadVerified, false); assert.equal(report.tensorDataOffset % 32, 0);
});
test('streamed hash matches independently computed bytes', t => {
  const b = fixture(); const hash = createHash('sha256').update(b).digest('hex');
  const report = inspectFile(file(t, b), { expectedSha256: hash.toUpperCase() });
  assert.equal(report.sha256, hash); assert.equal(report.hashMatches, true);
});
test('hash mismatch is a distinct CLI status', t => {
  const result = spawnSync(process.execPath, [CLI, '--expect-sha256', '0'.repeat(64), '--', file(t, fixture())], { encoding: 'utf8' });
  assert.equal(result.status, 3); assert.equal(JSON.parse(result.stdout).hashMatches, false);
});
test('rejects wrong magic and unsupported byte order/version', t => {
  assert.throws(() => inspectFile(file(t, Buffer.alloc(24))), /Not a GGUF/);
  assert.throws(() => inspectFile(file(t, fixture({ version: 2 }))), /Unsupported/);
  const big = fixture(); big.writeUInt32BE(3, 4);
  assert.throws(() => inspectFile(file(t, big)), /Unsupported/);
});
test('truncated header and oversized count fail closed', t => {
  assert.throws(() => inspectFile(file(t, fixture().subarray(0, 12))), /Truncated/);
  const b = fixture(); b.writeBigUInt64LE(2n ** 63n, 8);
  assert.throws(() => inspectFile(file(t, b)), /Tensor count/);
});
test('duplicate and malformed metadata keys rejected', t => {
  const x = kv('general.name', 8, str('x'));
  assert.throws(() => inspectFile(file(t, fixture({ metadata: [x, x] }))), /duplicate metadata/);
  assert.throws(() => inspectFile(file(t, fixture({ metadata: [kv('bad key', 4, u32(1))] }))), /metadata key/);
});
test('arrays are bounded and token content is not returned', t => {
  const md = kv('tokenizer.ggml.tokens', 9, Buffer.concat([u32(8), u64(2), str('hidden1'), str('hidden2')]));
  assert.equal(Object.hasOwn(inspectFile(file(t, fixture({ metadata: [md] }))).metadata, 'tokenizer.ggml.tokens'), false);
  const huge = kv('tokens', 9, Buffer.concat([u32(8), u64(2000001)]));
  assert.throws(() => inspectFile(file(t, fixture({ metadata: [huge] }))), /Array count/);
});
test('unknown types, bad bool and excessive string length rejected', t => {
  for (const [md, re] of [[kv('x', 23, Buffer.alloc(0)), /Unknown metadata/], [kv('x', 7, Buffer.from([2])), /Invalid boolean/], [kv('x', 8, u64(999999999)), /String exceeds/]]) {
    assert.throws(() => inspectFile(file(t, fixture({ metadata: [md] }))), re);
  }
});
test('supports custom alignment and rejects invalid tensor offsets', t => {
  const metadata = [kv('general.alignment', 4, u32(64))];
  const report = inspectFile(file(t, fixture({ metadata, alignment: 64 })));
  assert.equal(report.alignment, 64); assert.equal(report.tensorDataOffset % 64, 0);
  assert.throws(() => inspectFile(file(t, fixture({ tensors: [tensor('x', 1)] }))), /Unaligned/);
  assert.throws(() => inspectFile(file(t, fixture({ tensors: [tensor('x', 64)] }))), /outside file/);
});
test('rejects duplicate names or offsets and unsupported dimensions', t => {
  assert.throws(() => inspectFile(file(t, fixture({ tensors: [tensor(), tensor('weight', 32)] }))), /duplicate tensor name/);
  assert.throws(() => inspectFile(file(t, fixture({ tensors: [tensor(), tensor('other')] }))), /Duplicate tensor offset/);
  assert.throws(() => inspectFile(file(t, fixture({ tensors: [tensor('x', 0, [0])] }))), /Zero tensor/);
});
test('CLI accepts explicit path, reports malformed input without claiming success', t => {
  const valid = spawnSync(process.execPath, [CLI, '--', file(t, fixture())], { encoding: 'utf8' });
  assert.equal(valid.status, 0); assert.equal(JSON.parse(valid.stdout).assessment, 'HEADER_INSPECTED');
  const bad = spawnSync(process.execPath, [CLI, '--', file(t, Buffer.from('bad'))], { encoding: 'utf8' });
  assert.equal(bad.status, 2); assert.ok(JSON.parse(bad.stderr).error);
});
test('zero-tensor metadata-only header is supported', t => {
  const b = fixture({ tensors: [], payload: Buffer.alloc(0) });
  const report = inspectFile(file(t, b)); assert.equal(report.tensorCount, 0); assert.equal(report.tensorDataOffset, null);
});

test('every truncation inside a complete header is rejected', t => {
  const data = fixture();
  const headerEnd = 24 + kv('general.architecture', 8, str('example')).length + tensor().length;
  for (let length = 0; length < headerEnd; length++) {
    assert.throws(() => inspectFile(file(t, data.subarray(0, length))), `accepted incomplete header at ${length}`);
  }
});
test('split-file fields are reported without claiming multi-file validation', t => {
  const report = inspectFile(file(t, fixture({ metadata: [
    kv('split.no', 2, Buffer.from([1,0])), kv('split.count', 2, Buffer.from([3,0])),
    kv('split.tensors.count', 10, u64(123)),
  ] })));
  assert.equal(report.metadata['split.no'], 1);
  assert.equal(report.metadata['split.count'], 3);
  assert.equal(report.metadata['split.tensors.count'], '123');
  assert.equal(report.tensorPayloadVerified, false);
});
test('nested array decoding respects depth limits and rejects malformed children', t => {
  const nested = Buffer.concat([u32(9), u64(1), u32(8), u64(1), str('not returned')]);
  const report = inspectFile(file(t, fixture({ metadata: [kv('other.array', 9, nested)] })));
  assert.equal(Object.hasOwn(report.metadata, 'other.array'), false);
  const deep = Buffer.concat([...Array.from({ length: 14 }, () => Buffer.concat([u32(9), u64(1)])), u32(8), u64(1), str('end')]);
  assert.throws(() => inspectFile(file(t, fixture({ metadata: [kv('other.array', 9, deep)] }))), /nesting/);
  const invalid = Buffer.concat([u32(255), u64(1)]);
  assert.throws(() => inspectFile(file(t, fixture({ metadata: [kv('other.array', 9, invalid)] }))), /Unknown array/);
});
test('hash crosses the internal one-MiB buffer boundary', t => {
  const data = fixture({ payload: Buffer.alloc(1024 * 1024 + 131, 0x81) });
  const expected = createHash('sha256').update(data).digest('hex');
  assert.equal(inspectFile(file(t, data), { sha256: true }).sha256, expected);
});
test('invalid expected digest and directory inputs fail', t => {
  const path = file(t, fixture());
  assert.throws(() => inspectFile(path, { expectedSha256: 'bad' }), /64 hex/);
  assert.throws(() => inspectFile(join(path, '..')));
});

const splitMeta = (ordinal, count = 2, total = 2, arch) => [
  kv('split.no', 2, Buffer.from([ordinal,0])),
  kv('split.count', 2, Buffer.from([count,0])),
  kv('split.tensors.count', 5, u32(total)),
  ...(arch ? [kv('general.architecture',8,str(arch))] : []),
];
const shard = (t, ordinal, name, count = 2, total = 2, arch) =>
  file(t, fixture({ metadata: splitMeta(ordinal,count,total,arch), tensors: name ? [tensor(name)] : [] }));
test('split set accepts unordered, complete metadata-consistent inputs; no model identity claim', t => {
  const a = shard(t,0,'a',2,2,'example'), b = shard(t,1,'b');
  const r = inspectSplitSet([b,a], { sha256: true });
  assert.equal(r.assessment,'SPLIT_METADATA_CONSISTENT');
  assert.deepEqual(r.parts.map(p=>p.inputIndex),[1,0]);
  assert.equal(r.tensorCount,2);
  assert.equal(r.architecture,'example');
  assert.match(r.parts[0].sha256,/^[a-f0-9]{64}$/);
  assert.equal(r.tensorPayloadVerified,false);
  assert.equal(r.sharedModelIdentityVerified,false);
  assert.equal(Object.hasOwn(r.parts[0],'tensorNames'),false);
});
test('split set rejects missing/duplicate ordinals, repeated shards, inconsistent tensor totals', t => {
  const a=shard(t,0,'a'), b=shard(t,1,'b');
  assert.throws(()=>inspectSplitSet([a]),/2–256/);
  assert.throws(()=>inspectSplitSet([a,a]),/Duplicate shard ordinal/);
  assert.throws(()=>inspectSplitSet([a,shard(t,1,'a')]),/Duplicate tensor name/);
  assert.throws(()=>inspectSplitSet([a,shard(t,1,'c',2,3)]),/Inconsistent declared/);
  assert.throws(()=>inspectSplitSet([a,shard(t,1,null)]),/Combined tensor count/);
  assert.throws(()=>inspectSplitSet([a,shard(t,1,'c',3)]),/Split numbering or count/);
  assert.equal(inspectSplitSet([a,b]).tensorCount,2);
});
test('split set permits metadata-only first shard, rejects incompatible architecture and metadata types', t => {
  const a=shard(t,0,null,2,1,'example'), b=shard(t,1,'z',2,1);
  assert.equal(inspectSplitSet([a,b]).tensorCount,1);
  assert.throws(()=>inspectSplitSet([a,shard(t,1,'z',2,1,'other')]),/Inconsistent architecture/);
  const wrong=file(t, fixture({ metadata: [kv('split.no',4,u32(0)),...splitMeta(0,2,1).slice(1)], tensors:[] }));
  assert.throws(()=>inspectSplitSet([wrong,b]),/split metadata types/);
});
test('split-set CLI dispatches and rejects single-file expected hashes in multi-file mode', t => {
  const a=shard(t,0,'a'), b=shard(t,1,'b');
  const ok=spawnSync(process.execPath,[CLI,'--split-set','--',b,a],{encoding:'utf8'});
  assert.equal(ok.status,0); assert.equal(JSON.parse(ok.stdout).shardCount,2);
  const bad=spawnSync(process.execPath,[CLI,'--split-set','--expect-sha256','0'.repeat(64),'--',a,b],{encoding:'utf8'});
  assert.equal(bad.status,2);
});
