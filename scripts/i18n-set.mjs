#!/usr/bin/env node
/**
 * Add or change UI strings in both catalogues at once, so English and Marathi
 * never drift apart (spec §16: 100% of UI strings in en.json and mr.json).
 *
 *   node scripts/i18n-set.mjs common.loadingPage "Loading the page…" "पान उघडत आहे…"
 *   node scripts/i18n-set.mjs --file strings.json
 *
 * The file form takes `{"dotted.key": ["English", "मराठी"], …}`. A dotted key
 * creates the objects it walks through. A key that holds an object is never
 * overwritten by a string. The files are written back with the same 2-space
 * JSON they are kept in, so a diff shows only the strings that changed.
 * Marathi drafted here still goes through the native-speaker review (TODO.md).
 */
import {readFileSync, writeFileSync} from 'node:fs';

const FILES = {en: 'messages/en.json', mr: 'messages/mr.json'};

function parseArgs(argv) {
  if (argv[0] === '--file') {
    const entries = JSON.parse(readFileSync(argv[1], 'utf8'));
    return Object.entries(entries).map(([key, [en, mr]]) => ({key, en, mr}));
  }
  const [key, en, mr] = argv;
  if (!key || en === undefined || mr === undefined) {
    console.error('usage: i18n-set.mjs <dotted.key> <English> <Marathi> | --file <strings.json>');
    process.exit(2);
  }
  return [{key, en, mr}];
}

function set(tree, key, value) {
  const parts = key.split('.');
  let node = tree;
  for (const part of parts.slice(0, -1)) {
    if (node[part] === undefined) node[part] = {};
    if (typeof node[part] !== 'object') throw new Error(`${key}: "${part}" is a string, not a group`);
    node = node[part];
  }
  const last = parts.at(-1);
  if (typeof node[last] === 'object') throw new Error(`${key} is a group of strings`);
  node[last] = value;
}

const entries = parseArgs(process.argv.slice(2));
for (const [lang, file] of Object.entries(FILES)) {
  const tree = JSON.parse(readFileSync(file, 'utf8'));
  for (const entry of entries) set(tree, entry.key, entry[lang]);
  writeFileSync(file, JSON.stringify(tree, null, 2) + '\n');
}
process.stdout.write(`${entries.length} string(s) set in en.json and mr.json\n`);
