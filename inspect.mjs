import { layout } from './layouts.mjs';
import { isUtf8 } from 'node:buffer';
import { openSync, closeSync, readSync, fstatSync, constants } from 'node:fs';
import { createHash } from 'node:crypto';

const LIMIT = Object.freeze({ header: 128 * 1024 * 1024, entries: 100_000,
  tensors: 100_000, arrayItems: 2_000_000, string: 4 * 1024 * 1024, key: 65535 });
const WIDTH = new Map([[0,1],[1,1],[2,2],[3,2],[4,4],[5,4],[6,4],[7,1],[10,8],[11,8],[12,8]]);
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function fail(message, code = 'MALFORMED_GGUF') {
  throw Object.assign(new Error(message), { code });
}
const MAX_ELEMENTS = (1n << 63n) - 1n;
const MAX_BYTES = (1n << 64n) - 1n;

function tensorBytes(type, shape, index) {
  const trait = layout(type);
  if (trait === undefined) fail(`Tensor ${index}: unknown type ${type}`, 'UNKNOWN_TENSOR_TYPE');
  if (!trait) fail(`Tensor ${index}: removed type ${type}`, 'UNSUPPORTED_LAYOUT');
  const block = BigInt(trait.block);
  if (shape[0] % block) fail(`Tensor ${index}: ${trait.name} row width must be divisible by ${block}`);
  let elements = 1n;
  for (const n of shape) {
    elements *= n;
    if (elements > MAX_ELEMENTS) fail(`Tensor ${index}: element count overflow`, 'RANGE_OVERFLOW');
  }
  const bytes = elements / block * BigInt(trait.bytes);
  if (bytes > MAX_BYTES) fail(`Tensor ${index}: byte count overflow`, 'RANGE_OVERFLOW');
  return bytes;
}

function checkRanges(ranges, start, size) {
  ranges.sort((a, b) => a.offset < b.offset ? -1 : a.offset > b.offset ? 1 : 0);
  let previous, total = 0n;
  for (const range of ranges) {
    const { offset, bytes, index } = range;
    const begin = BigInt(start) + offset;
    const end = begin + bytes;
    if (end > MAX_BYTES) fail(`Tensor ${index}: absolute end overflow`, 'RANGE_OVERFLOW');
    if (begin >= BigInt(size)) fail(`Tensor ${index}: Tensor offset outside file`, 'TRUNCATED_TENSOR');
    if (end > BigInt(size)) fail(`Tensor ${index}: truncated, needs end ${end}, file size ${size}`, 'TRUNCATED_TENSOR');
    if (previous && offset < previous.offset + previous.bytes) {
      const kind = offset === previous.offset ? 'Duplicate tensor offset' : 'Overlapping tensor ranges';
      fail(`${kind} at tensors ${previous.index} and ${index}`, 'OVERLAPPING_TENSORS');
    }
    total += bytes;
    previous = range;
  }
  return total.toString();
}
const bounded = (n, limit, what) => {
  if (n > BigInt(limit)) fail(`${what} exceeds inspection limit`, 'INSPECTION_LIMIT');
  return Number(n);
};

class Reader {
  constructor(fd, size) { this.fd = fd; this.size = size; this.pos = 0; this.begin = -1; this.cache = Buffer.alloc(0); this.arrayItems = 0; }
  check(n) {
    if (!Number.isSafeInteger(n) || n < 0 || this.pos + n > this.size) fail('Truncated GGUF');
    if (this.pos + n > LIMIT.header) fail('Header exceeds inspection limit', 'INSPECTION_LIMIT');
  }
  skip(n) {
    if (this.valueHash) this.take(n);
    else { this.check(n); this.pos += n; }
  }
  take(n) {
    this.check(n);
    if (this.begin < 0 || this.pos < this.begin || this.pos + n > this.begin + this.cache.length) {
      this.begin = this.pos;
      const length = Math.min(Math.max(n, 65536), this.size - this.pos, LIMIT.header - this.pos);
      const b = Buffer.allocUnsafe(length);
      let got = 0;
      while (got < length) {
        const k = readSync(this.fd, b, got, length - got, this.pos + got);
        if (!k) fail('File ended while reading');
        got += k;
      }
      this.cache = b;
    }
    const start = this.pos - this.begin; this.pos += n;
    const bytes = this.cache.subarray(start, start + n);
    this.valueHash?.update(bytes);
    return bytes;
  }
  u32() { return this.take(4).readUInt32LE(); }
  u64() { return this.take(8).readBigUInt64LE(); }
  str(limit = LIMIT.string, keep = true) {
    const length = bounded(this.u64(), limit, 'String');
    if (!keep) {
      if (!isUtf8(this.take(length))) fail('Invalid UTF-8 string');
      return undefined;
    }
    const data = this.take(length);
    try { return UTF8.decode(data); } catch { fail('Invalid or truncated UTF-8 string'); }
  }
  value(type, keep = false, depth = 0) {
    if (depth > 12) fail('Array nesting exceeds inspection limit', 'INSPECTION_LIMIT');
    if (type === 8) return this.str(LIMIT.string, keep);
    if (type === 9) {
      const child = this.u32();
      if (!WIDTH.has(child) && child !== 8 && child !== 9) fail('Unknown array element type', 'UNKNOWN_METADATA_TYPE');
      const count = bounded(this.u64(), LIMIT.arrayItems - this.arrayItems, 'Array count');
      this.arrayItems += count;
      if (WIDTH.has(child) && child !== 7) this.skip(count * WIDTH.get(child));
      else for (let i = 0; i < count; i++) this.value(child, false, depth + 1);
      return keep ? { arrayCount: count, elementType: child } : undefined;
    }
    if (!WIDTH.has(type)) fail('Unknown metadata type', 'UNKNOWN_METADATA_TYPE');
    if (!keep && type !== 7) { this.skip(WIDTH.get(type)); return; }
    const b = this.take(WIDTH.get(type));
    if (type === 7) { if (b[0] > 1) fail('Invalid boolean'); return !!b[0]; }
    switch (type) {
      case 0: return b.readUInt8(); case 1: return b.readInt8();
      case 2: return b.readUInt16LE(); case 3: return b.readInt16LE();
      case 4: return b.readUInt32LE(); case 5: return b.readInt32LE();
      case 6: return Number.isFinite(b.readFloatLE()) ? b.readFloatLE() : null;
      case 10: return b.readBigUInt64LE().toString(); case 11: return b.readBigInt64LE().toString();
      case 12: return Number.isFinite(b.readDoubleLE()) ? b.readDoubleLE() : null;
    }
  }
}

const keepKey = key => /^(general\.(architecture|name|file_type|quantization_version|alignment)|split\.(no|count|tensors\.count)|[a-z0-9_-]+\.(context_length|embedding_length|block_count|attention\.head_count|attention\.head_count_kv))$/.test(key);
function header(fd, size, includeTensorNames, comparison) {
  const r = new Reader(fd, size);
  if (!r.take(4).equals(Buffer.from('GGUF'))) fail('Not a GGUF file');
  const version = r.u32();
  if (version !== 3) fail('Unsupported GGUF version or byte order (only little-endian v3)', 'UNSUPPORTED_FORMAT');
  const tensorCount = bounded(r.u64(), LIMIT.tensors, 'Tensor count');
  const metadataCount = bounded(r.u64(), LIMIT.entries, 'Metadata count');
  const metadata = Object.create(null), metadataTypes = Object.create(null), keys = new Set();
  let alignment = 32, selectedBytes = 0, keyBytes = 0;
  for (let i = 0; i < metadataCount; i++) {
    const key = r.str(LIMIT.key);
    if (!/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(key)) fail('Unsupported metadata key', 'UNSUPPORTED_FORMAT');
    if (keys.has(key)) fail('Invalid or duplicate metadata key');
    keys.add(key);
    keyBytes += key.length;
    if (comparison && keyBytes > 8 * 1024 * 1024) fail('Diff key budget exceeded', 'INSPECTION_LIMIT');
    const type = r.u32(); const keep = keepKey(key);
    // Hash exactly the encoded value as consumed, including nested array framing.
    if (comparison) r.valueHash = createHash('sha256');
    const value = r.value(type, keep);
    if (comparison) {
      const field = { type, valueSha256: r.valueHash.digest('hex') };
      r.valueHash = undefined;
      if (keep && value !== null && (typeof value !== 'string' || value.length <= 256)) field.preview = value;
      comparison.metadata.set(key, field);
    }
    if (key === 'general.alignment') {
      if (type !== 4 || !value) fail('Invalid alignment');
      if (value < 8 || value > 65536 || (value & (value - 1))) fail('Unsupported alignment', 'UNSUPPORTED_LAYOUT');
      alignment = value;
    }
    if (keep) {
      const shown = typeof value === 'string' && value.length > 4096
        ? { omitted: 'large string', length: value.length } : value;
      // Count ASCII keys twice (values and types), with an allowance for JSON structure.
      selectedBytes += 2 * key.length + 128 + (typeof shown === 'string' ? Buffer.byteLength(shown) : 0);
      if (selectedBytes > 1024 * 1024) fail('Selected metadata exceeds inspection limit', 'INSPECTION_LIMIT');
      metadataTypes[key] = type;
      metadata[key] = shown;
    }
  }
  const names = new Set(), ranges = [], tensorTypes = Object.create(null);
  for (let i = 0; i < tensorCount; i++) {
    const name = r.str(64);
    if (name.includes('\0') || Buffer.byteLength(name) === 64) fail('Unsupported tensor name', 'UNSUPPORTED_LAYOUT');
    if (!name) fail('Empty tensor name', 'UNSUPPORTED_LAYOUT');
    if (names.has(name)) fail('Found duplicate tensor name');
    names.add(name);
    const dimensions = r.u32();
    if (dimensions < 1 || dimensions > 4) fail('Unsupported tensor dimension count', 'UNSUPPORTED_LAYOUT');
    const shape = Array.from({ length: dimensions }, () => r.u64());
    if (shape.includes(0n)) fail('Zero tensor dimension', 'UNSUPPORTED_LAYOUT');
    const type = r.u32(); const offset = r.u64();
    if (offset % BigInt(alignment) !== 0n) fail('Unaligned tensor offset');
    ranges.push({ offset, bytes: tensorBytes(type, shape, i + 1), index: i + 1 });
    comparison?.tensors.set(name, { type, shape: shape.map(String) });
    tensorTypes[type] = (tensorTypes[type] ?? 0) + 1;
  }
  const dataStart = r.pos + (alignment - r.pos % alignment) % alignment;
  const tensorBytesChecked = checkRanges(ranges, dataStart, size);
  return { format: 'GGUF', version, fileBytes: size, metadataCount, tensorCount, alignment,
    tensorDataOffset: tensorCount ? dataStart : null, metadata, metadataTypes, tensorTypes,
    ...(includeTensorNames ? { tensorNames: [...names] } : {}),
    assessment: 'HEADER_INSPECTED', tensorBytesChecked, tensorPayloadVerified: false };
}

export function comparisonIndex(path) {
  const index = { metadata: new Map(), tensors: new Map() };
  inspect(path, {}, index);
  return index;
}

export function inspectFile(path, options = {}) {
  return inspect(path, options);
}

function inspect(path, { sha256 = false, expectedSha256, includeTensorNames = false }, comparison) {
  if (typeof path !== 'string' || !path || /^[\\/]{2}/.test(path)) fail('Expected a local file path without a UNC or device prefix', 'INPUT_ERROR');
  if (expectedSha256 !== undefined && (typeof expectedSha256 !== 'string' || !/^[a-fA-F0-9]{64}$/.test(expectedSha256))) fail('Expected SHA-256 must be 64 hex digits', 'INPUT_ERROR');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const before = fstatSync(fd, { bigint: true });
    if (!before.isFile() || before.size > BigInt(Number.MAX_SAFE_INTEGER)) fail('Expected a regular file with a safely representable size', 'INPUT_ERROR');
    const size = Number(before.size);
    const report = header(fd, size, includeTensorNames, comparison);
    if (sha256 || expectedSha256 !== undefined) {
      const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024);
      for (let pos = 0; pos < size;) {
        const length = readSync(fd, buffer, 0, Math.min(buffer.length, size - pos), pos);
        if (!length) fail('File ended while hashing');
        hash.update(buffer.subarray(0, length)); pos += length;
      }
      report.sha256 = hash.digest('hex');
      if (expectedSha256 !== undefined) report.hashMatches = report.sha256 === expectedSha256.toLowerCase();
    }
    const after = fstatSync(fd, { bigint: true });
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) fail('File changed during inspection', 'INPUT_CHANGED');
    return report;
  } finally { closeSync(fd); }
}
