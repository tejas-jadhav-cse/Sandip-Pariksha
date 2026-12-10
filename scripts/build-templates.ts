import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {QUESTION_TEMPLATE_FILENAME, buildQuestionTemplate} from '../lib/templates/questions';
import {STUDENT_TEMPLATE_FILENAME, buildStudentImportTemplate} from '../lib/templates/students';
import {SYLLABUS_TEMPLATE_FILENAME, buildSyllabusTemplate} from '../lib/templates/syllabus';

/**
 * Writes the downloadable Excel templates into /templates (spec §13).
 *
 * The app serves them from the same builders at runtime, so this script exists
 * for the templates a teacher wants to look at without signing in, and so a
 * change to a heading shows up as a changed file in review.
 */
async function main(): Promise<void> {
  const directory = join(process.cwd(), 'templates');
  await mkdir(directory, {recursive: true});

  const written: string[] = [];

  await writeFile(join(directory, STUDENT_TEMPLATE_FILENAME), await buildStudentImportTemplate());
  written.push(STUDENT_TEMPLATE_FILENAME);

  await writeFile(join(directory, SYLLABUS_TEMPLATE_FILENAME), await buildSyllabusTemplate());
  written.push(SYLLABUS_TEMPLATE_FILENAME);

  await writeFile(join(directory, QUESTION_TEMPLATE_FILENAME), await buildQuestionTemplate());
  written.push(QUESTION_TEMPLATE_FILENAME);

  console.log(`templates/ ← ${written.join(', ')}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
