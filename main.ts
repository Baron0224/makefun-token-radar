// Token Radar — entry point. Node 22, standard library only, no network.
//
// Reads the frozen snapshot, builds the radar-3 board, and writes the
// entry's outputs:
//
//   <output>/board.json     the ranked board ({ rows: [...] })
//   <output>/data.js        the dashboard's data, as window.RADAR
//   <output>/dashboard/     a copy of this repo's dashboard/
//   <output>/screenshots/   a copy of this repo's screenshots/
//   <output>/dossier.json   buildDossier's dossier of dashboard + shots
//
// Defaults are the competition's paths: the snapshot at
// /input/snapshot.json and the output at /output. For a local run, pass
// --input <snapshot file or its directory> and set MAKEFUN_OUTPUT_DIR
// (or --output <dir>). Every output file ends 0644 and every output
// directory 0755, and a second run over the same inputs writes the same
// bytes: no timestamps, no randomness, no network anywhere in the run.

import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard, renderDataScript } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const REPO_ROOT = dirname(fileURLToPath(import.meta.url));
const DEFAULT_INPUT = '/input/snapshot.json';
const DEFAULT_OUTPUT = '/output';

interface RunOptions {
  input: string;
  output: string;
}

function parseArgs(argv: string[]): RunOptions {
  const options: RunOptions = {
    input: DEFAULT_INPUT,
    output: process.env.MAKEFUN_OUTPUT_DIR ?? DEFAULT_OUTPUT,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input' && i + 1 < argv.length) {
      options.input = argv[i + 1];
      i += 1;
    } else if (arg === '--output' && i + 1 < argv.length) {
      options.output = argv[i + 1];
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log('usage: node main.ts [--input <snapshot.json or dir>] [--output <dir>]');
      console.log('  defaults: --input /input/snapshot.json, output $MAKEFUN_OUTPUT_DIR or /output');
      process.exit(0);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return options;
}

// --input takes either the snapshot file itself or the directory holding it.
function resolveInput(path: string): string {
  const found = statSync(path);
  return found.isDirectory() ? join(path, 'snapshot.json') : path;
}

function copyFresh(source: string, target: string): void {
  if (existsSync(target)) rmSync(target, { recursive: true, force: true });
  cpSync(source, target, { recursive: true });
}

// Every file 0644, every directory 0755, from the leaves up.
// Grader rule: the output root itself must never be chmodded (the grader
// owns /output); only entries inside it get their modes set.
function chmodTree(dir: string, chmodSelf = true): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      chmodTree(path);
      chmodSync(path, 0o755);
    } else if (entry.isFile()) {
      chmodSync(path, 0o644);
    }
  }
  if (chmodSelf) chmodSync(dir, 0o755);
}

function main(): void {
  const { input, output } = parseArgs(process.argv.slice(2));
  const snapshot = JSON.parse(readFileSync(resolveInput(input), 'utf8'));
  const built = buildBoard(snapshot);

  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'board.json'), JSON.stringify({ rows: built.rows }, null, 2) + '\n', 'utf8');
  writeFileSync(join(output, 'data.js'), renderDataScript(built), 'utf8');
  copyFresh(join(REPO_ROOT, 'dashboard'), join(output, 'dashboard'));

  const shots = join(REPO_ROOT, 'screenshots');
  const shotNames = existsSync(shots)
    ? readdirSync(shots).filter((name) => !name.startsWith('.'))
    : [];
  if (shotNames.length > 0) {
    copyFresh(shots, join(output, 'screenshots'));
    writeFileSync(join(output, 'dossier.json'), buildDossier(output, { text_max_bytes: 65536 }));
  } else {
    console.error('warning: screenshots/ holds no images, so dossier.json was skipped');
  }

  // Never chmod the output root itself: the grader owns it and forbids
  // chmod on it; everything inside still gets 0644 files / 0755 dirs.
  chmodTree(output, false);
  const top = built.rows[0];
  console.log(
    `token-radar: ${built.rows.length} rows ` +
      `(${built.watchlist_size} watchlist, ${built.early_size} below the floor), ` +
      `${built.live.length} launched peers; ` +
      `#1 ${top.slug} at $${top.implied_value_usd.toLocaleString('en-US')} -> ${output}`,
  );
}

main();
