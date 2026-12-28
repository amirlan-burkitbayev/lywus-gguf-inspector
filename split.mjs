import { inspectFile } from './inspect.mjs';

// Verify the conservative standard split metadata profile, not model identity or payload validity.
export function validateSplitReports(rows) {
  let input = 0;
  const bad = message => { throw Error(input ? 'Input ' + input + ': ' + message : message); };
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 256) bad('Expected 2–256 explicitly supplied shards');
  const ordinalSet = new Set(), names = new Set(), parts = [];
  let total = 0, bytes = 0n, declaredTotal, architecture = null;
  for (const [inputIndex, row] of rows.entries()) {
    input = inputIndex + 1;
    const md = row.metadata, types = row.metadataTypes;
    if (types['split.no'] !== 2 || types['split.count'] !== 2 || types['split.tensors.count'] !== 5) bad('Missing or unsupported split metadata types');
    const ordinal = md['split.no'], count = md['split.count'], declared = md['split.tensors.count'];
    if (!Number.isInteger(ordinal) || ordinal < 0 || ordinal >= rows.length || count !== rows.length) bad(`Split numbering or count mismatch (ordinal ${ordinal}, declared ${count}, supplied ${rows.length})`);
    if (ordinalSet.has(ordinal)) bad('Duplicate shard ordinal');
    ordinalSet.add(ordinal);
    if (!Number.isInteger(declared) || declared <= 0 || declared > 200000) bad('Invalid or unsupported declared tensor total');
    if (declaredTotal !== undefined && declaredTotal !== declared) bad('Inconsistent declared tensor totals');
    declaredTotal = declared;
    if (!Number.isInteger(row.tensorCount) || row.tensorCount < 0 || row.tensorNames.length !== row.tensorCount) bad('Inconsistent tensor directory');
    total += row.tensorCount;
    if (total > 200000) bad('Aggregate tensor limit exceeded');
    for (const name of row.tensorNames) {
      if (names.has(name)) bad('Duplicate tensor name across shards');
      names.add(name);
    }
    const a = md['general.architecture'];
    if (a !== undefined) {
      if (types['general.architecture'] !== 8 || typeof a !== 'string' || !a) bad('Unsupported architecture metadata');
      if (architecture !== null && architecture !== a) bad('Inconsistent architecture metadata');
      architecture = a;
    }
    if (!Number.isSafeInteger(row.fileBytes) || row.fileBytes < 0) bad('Invalid file size');
    bytes += BigInt(row.fileBytes);
    parts.push({ inputIndex, ordinal, tensorCount: row.tensorCount, fileBytes: row.fileBytes,
      ...(row.sha256 !== undefined ? { sha256: row.sha256 } : {}) });
  }
  input = 0;
  if (total !== declaredTotal) bad('Combined tensor count differs from declared total');
  parts.sort((a,b) => a.ordinal-b.ordinal);
  return { assessment: 'SPLIT_METADATA_CONSISTENT', shardCount: rows.length, tensorCount: total, declaredTensorCount: declaredTotal,
    totalFileBytes: bytes.toString(), architecture, parts, tensorPayloadVerified: false, sharedModelIdentityVerified: false };
}

export function inspectSplitSet(paths, { sha256 = false } = {}) {
  if (!Array.isArray(paths) || paths.length < 2 || paths.length > 256) throw Error('Expected 2–256 explicitly supplied shards');
  let total = 0;
  const rows = [];
  for (const [index, path] of paths.entries()) {
    let r;
    try {
      r = inspectFile(path, { sha256, includeTensorNames: true });
    } catch (error) {
      throw Error(`Input ${index + 1}: ${error.message}`, { cause: error });
    }
    total += r.tensorCount;
    if (total > 200000) throw Error(`Input ${index + 1}: Aggregate tensor limit exceeded`);
    const metadata = Object.create(null), metadataTypes = Object.create(null);
    for (const key of ['split.no', 'split.count', 'split.tensors.count', 'general.architecture']) {
      if (Object.hasOwn(r.metadata, key)) { metadata[key] = r.metadata[key]; metadataTypes[key] = r.metadataTypes[key]; }
    }
    rows.push({ metadata, metadataTypes, tensorCount: r.tensorCount, tensorNames: r.tensorNames, fileBytes: r.fileBytes, sha256: r.sha256 });
  }
  return validateSplitReports(rows);
}
