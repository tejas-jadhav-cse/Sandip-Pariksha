import Papa from 'papaparse';

/**
 * The Marathi review round-trip (Phase 2 §G1.6).
 *
 * `pnpm i18n:export` writes every Marathi string beside its English source to
 * `docs/i18n-review.csv`. A native speaker opens it in Excel or Google Sheets,
 * types a better Marathi string into "mr (corrected)" where one is needed,
 * and leaves the rest of the row alone. `pnpm i18n:import` reads it back.
 *
 * The current Marathi is in the file as well as the correction so the import
 * can tell a stale sheet from a fresh one: if `mr.json` changed after the
 * export, the reviewer corrected a string that no longer exists, and the
 * import says so instead of overwriting the newer one.
 *
 * Pure functions only — the scripts in `scripts/i18n-*.ts` do the file I/O.
 */

export type MessageTree = {[key: string]: string | MessageTree};

export const REVIEW_COLUMNS = ['key', 'en', 'mr', 'mr (corrected)', 'note'] as const;

export interface ReviewRow {
  key: string;
  en: string;
  mr: string;
  corrected: string;
  note: string;
}

/** `{common: {signIn: 'x'}}` → `[['common.signIn', 'x']]`, in file order. */
export function flattenMessages(tree: MessageTree, prefix = ''): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]): [string, string][] => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? [[path, value]] : flattenMessages(value, path);
  });
}

/** The ICU argument names a string uses: `{count}`, `{name}`, `{count, plural, …}`. */
export function placeholderNames(value: string): string[] {
  const names = new Set<string>();
  for (const match of value.matchAll(/\{\s*([a-zA-Z0-9_]+)\s*[,}]/g)) {
    if (match[1]) names.add(match[1]);
  }
  return [...names].sort();
}

/** The review sheet as CSV, with a BOM so Excel opens Devanagari correctly. */
export function buildReviewCsv(en: MessageTree, mr: MessageTree): string {
  const mrByKey = new Map(flattenMessages(mr));
  const rows = flattenMessages(en).map(([key, source]) => ({
    key,
    en: source,
    mr: mrByKey.get(key) ?? '',
    'mr (corrected)': '',
    note: '',
  }));
  const csv = Papa.unparse(rows, {columns: [...REVIEW_COLUMNS], newline: '\r\n'});
  return `\uFEFF${csv}\r\n`;
}

export function parseReviewCsv(text: string): {rows: ReviewRow[]; errors: string[]} {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim(),
  });

  const errors = parsed.errors.map((e) => `CSV row ${(e.row ?? 0) + 2}: ${e.message}`);
  const fields = parsed.meta.fields ?? [];
  for (const column of ['key', 'en', 'mr', 'mr (corrected)']) {
    if (!fields.includes(column)) errors.push(`The column "${column}" is missing.`);
  }
  if (errors.length > 0 && fields.length === 0) return {rows: [], errors};

  const rows = parsed.data.map((record) => ({
    key: (record.key ?? '').trim(),
    en: record.en ?? '',
    mr: record.mr ?? '',
    corrected: (record['mr (corrected)'] ?? '').trim(),
    note: record.note ?? '',
  }));
  return {rows, errors};
}

export type ReviewOutcome =
  | {key: string; kind: 'applied'; from: string; to: string}
  | {key: string; kind: 'unchanged'}
  | {key: string; kind: 'skipped'; reason: string};

/**
 * Applies the corrections to a copy of `mr`. Never touches a key it is not
 * sure about: an unknown key, a correction whose `{placeholders}` differ from
 * the English, or a row whose "mr" column no longer matches `mr.json` (unless
 * `force`) is reported and left as it was.
 */
export function applyReview(
  en: MessageTree,
  mr: MessageTree,
  rows: readonly ReviewRow[],
  {force = false}: {force?: boolean} = {},
): {mr: MessageTree; outcomes: ReviewOutcome[]} {
  const enByKey = new Map(flattenMessages(en));
  const next = structuredClone(mr);
  const outcomes: ReviewOutcome[] = [];

  for (const row of rows) {
    if (!row.corrected) continue;
    const source = enByKey.get(row.key);
    if (source === undefined) {
      outcomes.push({key: row.key, kind: 'skipped', reason: 'no such key in en.json'});
      continue;
    }
    const current = readAt(next, row.key);
    if (current === undefined) {
      outcomes.push({key: row.key, kind: 'skipped', reason: 'no such key in mr.json'});
      continue;
    }
    if (row.corrected === current) {
      outcomes.push({key: row.key, kind: 'unchanged'});
      continue;
    }
    if (!force && row.mr !== current) {
      outcomes.push({
        key: row.key,
        kind: 'skipped',
        reason: 'mr.json changed after this sheet was exported (re-export, or use --force)',
      });
      continue;
    }
    const want = placeholderNames(source).join(', ');
    const got = placeholderNames(row.corrected).join(', ');
    if (want !== got) {
      outcomes.push({
        key: row.key,
        kind: 'skipped',
        reason: `placeholders differ: English has {${want}}, the correction has {${got}}`,
      });
      continue;
    }
    writeAt(next, row.key, row.corrected);
    outcomes.push({key: row.key, kind: 'applied', from: current, to: row.corrected});
  }

  return {mr: next, outcomes};
}

function readAt(tree: MessageTree, path: string): string | undefined {
  let node: string | MessageTree | undefined = tree;
  for (const part of path.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

function writeAt(tree: MessageTree, path: string, value: string): void {
  const parts = path.split('.');
  let node = tree;
  for (const part of parts.slice(0, -1)) {
    const child = node[part];
    if (child === undefined || typeof child === 'string') return;
    node = child;
  }
  node[parts[parts.length - 1]!] = value;
}
