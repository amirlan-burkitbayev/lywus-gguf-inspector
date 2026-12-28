import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const word = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
export const long = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
export const str = s => Buffer.concat([long(Buffer.byteLength(s)), Buffer.from(s)]);
export const entry = (key, type, data) => Buffer.concat([str(key), word(type), data]);
export const run = (...args) => spawnSync(process.execPath,
  [fileURLToPath(new URL('./cli.mjs', import.meta.url)), ...args], { encoding: 'utf8' });

export function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gguf-layout-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let id = 0;
  return (rows, length, fields = [], fill = 0) => {
    const path = join(dir, String(++id) + '.gguf');
    const header = Buffer.concat([Buffer.from('GGUF'), word(3), long(rows.length), long(fields.length), ...fields,
      ...rows.flatMap(([type, shape, offset = 0, name = 'x']) =>
        [str(name), word(shape.length), ...shape.map(long), word(type), long(offset)])]);
    writeFileSync(path, Buffer.concat([header, Buffer.alloc((-header.length) & 31), Buffer.alloc(length, fill)]));
    return path;
  };
}
