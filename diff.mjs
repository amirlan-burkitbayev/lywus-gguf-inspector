import { comparisonIndex } from './inspect.mjs';
import { layout } from './layouts.mjs';

function read(path, position) {
  try { return comparisonIndex(path); }
  catch (error) {
    throw Error(`Input ${position}: ${error.message}`, { cause: error });
  }
}

function same(a, b) {
  if (!a || !b || a.type !== b.type) return false;
  if (a.shape) return a.shape.length === b.shape.length && a.shape.every((n, i) => n === b.shape[i]);
  return a.valueSha256 === b.valueSha256;
}

function describe(item) {
  if (!item) return null;
  return item.shape ? { ...item, typeName: layout(item.type).name } : item;
}

export function compareFiles(before, after) {
  const left = read(before, 1), right = read(after, 2);
  const changes = [], counts = {};
  let changeCount = 0, detailBytes = 0;
  for (const section of ['metadata', 'tensors']) {
    const a = left[section], b = right[section];
    const totals = counts[section] = { added: 0, removed: 0, modified: 0 };
    const keys = new Set(a.keys());
    for (const key of b.keys()) keys.add(key);
    // Default UTF-16 order is independent of the host locale and input order.
    for (const key of [...keys].sort()) {
      const oldItem = a.get(key), newItem = b.get(key);
      if (same(oldItem, newItem)) continue;
      const kind = !oldItem ? 'added' : !newItem ? 'removed' : 'modified';
      totals[kind]++;
      changeCount++;
      if (changes.length >= 100 || detailBytes >= 128 * 1024) continue;
      const change = { section, key, kind, before: describe(oldItem), after: describe(newItem) };
      detailBytes += Buffer.byteLength(JSON.stringify(change));
      if (detailBytes <= 128 * 1024) changes.push(change);
    }
  }
  return { assessment: 'HEADER_COMPARED', tensorPayloadCompared: false,
    changeCount, counts, omittedChanges: changeCount - changes.length, changes };
}
