/**
 * `pnpm blueprints:check` — M1's Definition of Done.
 *
 * Reads every blueprint stored in the database and prints its section
 * arithmetic, so the "total 80" claim is checked against what was actually
 * seeded rather than against the source file. Exits non-zero on any failure,
 * which is what makes it usable in CI.
 */
import {PrismaClient} from '@prisma/client';
import {loadDotEnv} from '../lib/load-dotenv';
import {
  type Blueprint,
  SECTION_CODES,
  questionsForCell,
  validateBlueprint,
} from '../lib/engine/blueprint';

loadDotEnv();

const prisma = new PrismaClient();

function write(line = ''): void {
  process.stdout.write(`${line}\n`);
}

function pad(value: string | number, width: number): string {
  return String(value).padStart(width);
}

async function reportStream(streamCode: string, streamName: string, blueprint: Blueprint) {
  const report = validateBlueprint(blueprint);

  write(`${streamName} (${streamCode}) — ${blueprint.durationMin} min`);
  write(
    `  ${'chapter'.padEnd(10)}${SECTION_CODES.map((c) => pad(c, 5)).join('')}${pad('total', 7)}`,
  );

  for (const [code, row] of Object.entries(blueprint.matrix)) {
    const cells = SECTION_CODES.map((section) => pad(row[section] ?? 0, 5)).join('');
    const total = SECTION_CODES.reduce((sum, section) => sum + (row[section] ?? 0), 0);
    write(`  ${code.padEnd(10)}${cells}${pad(total, 7)}`);
  }

  const totals = SECTION_CODES.map((c) => pad(report.sectionTotals[c], 5)).join('');
  const targets = SECTION_CODES.map((c) => pad(report.sectionTargets[c], 5)).join('');
  const optional = SECTION_CODES.map((c) => pad(report.optionalTotals[c], 5)).join('');
  write(`  ${'supplied'.padEnd(10)}${totals}${pad(report.grandTotal, 7)}`);
  write(`  ${'required'.padEnd(10)}${targets}${pad(blueprint.totalMarks, 7)}`);
  write(`  ${'OR extra'.padEnd(10)}${optional}`);

  // How many questions each section needs from the bank, and how many
  // PUBLISHED ones exist — the number M6's generator will live or die by.
  const needs = new Map<string, number>();
  for (const section of blueprint.sections) {
    let needed = 0;
    for (const code of Object.keys(blueprint.matrix)) {
      const marks =
        (blueprint.matrix[code]?.[section.code] ?? 0) +
        (blueprint.optionalMatrix[code]?.[section.code] ?? 0);
      needed += questionsForCell(section, marks);
    }
    needs.set(section.code, needed);
  }
  write(`  questions needed per paper: ${[...needs].map(([k, v]) => `${k} ${v}`).join(' · ')}`);

  if (report.ok) {
    write(`  RESULT: valid — ${report.grandTotal} marks\n`);
  } else {
    write('  RESULT: INVALID');
    for (const issue of report.issues) write(`    - ${issue.message}`);
    write('');
  }

  return report.ok;
}

async function main() {
  const blueprints = await prisma.blueprint.findMany({
    include: {subject: {include: {course: true}}, version: true},
    orderBy: {subject: {course: {code: 'asc'}}},
  });

  if (blueprints.length === 0) {
    write('No blueprints in the database. Run `pnpm db:seed` first.');
    process.exitCode = 1;
    return;
  }

  write(`Blueprint check — ${blueprints.length} stored\n`);

  let allOk = true;
  for (const row of blueprints) {
    const ok = await reportStream(
      row.subject.course.code,
      `${row.subject.course.name} · ${row.subject.name} · syllabus ${row.version.label}`,
      row.data as unknown as Blueprint,
    );
    allOk &&= ok;
  }

  if (!allOk) {
    write('At least one blueprint does not add up.');
    process.exitCode = 1;
    return;
  }
  write('All blueprints valid.');
}

main()
  .catch((error: unknown) => {
    process.exitCode = 1;
    console.error(error instanceof Error ? error.message : error);
  })
  .finally(() => prisma.$disconnect());
