#!/usr/bin/env node
import { compareFiles } from './diff.mjs';
import { inspectFile } from './inspect.mjs';
import { inspectSplitSet } from './split.mjs';

const usage = 'Usage: node cli.mjs [--sha256 | --expect-sha256 HEX] -- FILE.gguf\n       node cli.mjs --split-set [--sha256] -- SHARD.gguf SHARD.gguf [...]\n       node cli.mjs --diff -- BEFORE.gguf AFTER.gguf';
const json = (value, indent) => JSON.stringify(value, null, indent)
  .replace(/[\u0080-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

try {
  const args = process.argv.slice(2);
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) console.log(usage + '\nSupply 2–256 local shards in any order. --sha256 reads each entire file.\nExit codes: 0 inspected or equal in scope, 1 differences, 2 input error, 3 digest mismatch.');
  else {
    const paths = []; let diff = false, splitSet = false, sha256 = false, expectedSha256, positional = false;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (!positional && arg === '--') { positional = true; continue; }
      if (!positional && arg === '--diff') {
        if (diff) throw Error('Duplicate --diff');
        diff = true; continue;
      }
      if (!positional && arg === '--split-set') { splitSet = true; continue; }
      if (!positional && arg === '--sha256') { sha256 = true; continue; }
      if (!positional && arg === '--expect-sha256') {
        if (expectedSha256 !== undefined || !args[i + 1]) throw Error('Missing or duplicate expected hash');
        expectedSha256 = args[++i]; continue;
      }
      if (!positional && arg.startsWith('-')) throw Error(usage);
      paths.push(arg);
    }
    if (sha256 && expectedSha256 !== undefined) throw Error('--sha256 and --expect-sha256 are mutually exclusive');
    if (splitSet && expectedSha256 !== undefined) throw Error('--expect-sha256 requires single-file mode');
    let report;
    if (diff) {
      if (splitSet || sha256 || expectedSha256 !== undefined || paths.length !== 2) throw Error(usage);
      report = compareFiles(...paths);
      if (report.changeCount) process.exitCode = 1;
    } else if (splitSet) {
      report = inspectSplitSet(paths, { sha256 });
    } else {
      if (paths.length !== 1) throw Error(usage);
      report = inspectFile(paths[0], { sha256, expectedSha256 });
    }
    console.log(json(report, 2));
    if (report.hashMatches === false) process.exitCode = 3;
  }
} catch (error) {
  // JSON encoding prevents control characters in filenames from becoming terminal commands.
  console.error(json({ error: String(error.message), code: error.code ?? error.cause?.code ?? 'INPUT_ERROR' }));
  process.exitCode = 2;
}
