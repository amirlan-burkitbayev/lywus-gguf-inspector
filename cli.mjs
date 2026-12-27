#!/usr/bin/env node
import { inspectFile } from './inspect.mjs';
import { inspectSplitSet } from './split.mjs';

const usage = 'Usage: node cli.mjs [--sha256 | --expect-sha256 HEX] -- FILE.gguf\n       node cli.mjs --split-set [--sha256] -- SHARD.gguf SHARD.gguf [...]';
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) console.log(usage);
  else {
    const paths = []; let splitSet = false, sha256 = false, expectedSha256, positional = false;
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (!positional && arg === '--') { positional = true; continue; }
      if (!positional && arg === '--split-set') { splitSet = true; continue; }
      if (!positional && arg === '--sha256') { sha256 = true; continue; }
      if (!positional && arg === '--expect-sha256') {
        if (expectedSha256 !== undefined || !args[i + 1]) throw Error('Missing or duplicate expected hash');
        expectedSha256 = args[++i]; continue;
      }
      if (!positional && arg.startsWith('-')) throw Error(usage);
      paths.push(arg);
    }
    if (!paths.length || (!splitSet && paths.length !== 1) || (splitSet && expectedSha256 !== undefined)) throw Error(usage);
    const report = splitSet ? inspectSplitSet(paths, { sha256 }) : inspectFile(paths[0], { sha256, expectedSha256 });
    console.log(JSON.stringify(report, null, 2));
    if (report.hashMatches === false) process.exitCode = 3;
  }
} catch (error) {
  // JSON encoding prevents control characters in filenames from becoming terminal commands.
  console.error(JSON.stringify({ error: String(error.message) }));
  process.exitCode = 2;
}
