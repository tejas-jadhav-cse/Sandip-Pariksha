import {describe, expect, it} from 'vitest';
import type {OutlineItem} from '../../lib/roadmaps/outline';
import {
  type ExistingTopic,
  diffSyllabus,
  syllabusFromOutline,
} from '../../lib/roadmaps/seed-syllabus';

/**
 * Reading a syllabus out of a roadmap (M10A §7A).
 *
 * The diff is the part that matters. A chapter carries a question bank and a
 * year of student answers, so what a re-upload would change is worked out and
 * shown before anything is written — and nothing is ever deleted.
 */

let next = 0;
const node = (label: string, children: OutlineItem[] = []): OutlineItem => ({
  id: `n${next++}`,
  label,
  level: 0,
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  children,
});

describe('syllabusFromOutline', () => {
  it('makes a topic of each branch and a concept of each child', () => {
    const outline = [
      node('1.1 Web designing', [node('HTML5'), node('Browsers')]),
      node('Forms in HTML5', [node('Form')]),
    ];

    expect(syllabusFromOutline(outline, 1)).toEqual([
      {
        number: '1.1',
        name: 'Web designing',
        concepts: [
          {number: '1.1.1', name: 'HTML5'},
          {number: '1.1.2', name: 'Browsers'},
        ],
      },
      // No number on the poster, so it is counted: this is the second branch.
      {number: '1.2', name: 'Forms in HTML5', concepts: [{number: '1.2.1', name: 'Form'}]},
    ]);
  });

  it('takes the first part of a range, because a topic has one number', () => {
    const outline = [node('5.6–5.7 Arrays and functions', [node('array()')])];
    expect(syllabusFromOutline(outline, 5)[0]!.number).toBe('5.6');
  });

  it('leaves out the argument under "Advantages"', () => {
    const outline = [
      node('4.1 IoT', [node('Sensors')]),
      node('Advantages', [node('Saves time'), node('Better data')]),
    ];

    const topics = syllabusFromOutline(outline, 4);
    expect(topics.map((topic) => topic.name)).toEqual(['IoT', 'Advantages']);
    expect(topics[1]!.concepts).toEqual([]);
  });

  it('leaves out a sentence pretending to be a branch', () => {
    const outline = [
      node('Read from top to bottom. Each step on the spine is a section of the book in order'),
      node('1.1 Web designing', [node('HTML5')]),
    ];
    expect(syllabusFromOutline(outline, 1).map((topic) => topic.name)).toEqual(['Web designing']);
  });
});

describe('diffSyllabus', () => {
  const existing: ExistingTopic[] = [
    {
      number: '2.1',
      name: 'Introduction',
      concepts: [
        {number: '2.1.1', name: 'Crawling and indexing'},
        {number: '2.1.2', name: 'Keywords'},
      ],
    },
  ];

  it('reports what is new without touching what is there', () => {
    const diff = diffSyllabus(existing, [
      {
        number: '2.1',
        name: 'Introduction',
        concepts: [
          {number: '2.1.1', name: 'Crawling and indexing'},
          {number: '2.1.2', name: 'SEO'},
        ],
      },
      {number: '2.2', name: 'Types of SEO', concepts: [{number: '2.2.1', name: 'On-page'}]},
    ]);

    expect(diff.topicsAdded.map((topic) => topic.number)).toEqual(['2.2']);
    expect(diff.conceptsAdded).toEqual([
      {topicNumber: '2.1', concepts: [{number: '2.1.2', name: 'SEO'}]},
    ]);
  });

  it('reports a rename rather than making one silently', () => {
    const diff = diffSyllabus(existing, [
      {number: '2.1', name: 'Introduction to SEO', concepts: []},
    ]);
    expect(diff.topicsRenamed).toEqual([
      {number: '2.1', from: 'Introduction', to: 'Introduction to SEO'},
    ]);
  });

  it('calls what the roadmap no longer mentions orphaned, not deleted', () => {
    // These may carry questions and a year of answers. A drawing does not get
    // to remove them; a teacher decides.
    const diff = diffSyllabus(existing, [{number: '2.1', name: 'Introduction', concepts: []}]);

    expect(diff.conceptsOrphaned.map((concept) => concept.name)).toEqual([
      'Crawling and indexing',
      'Keywords',
    ]);
    expect(diff.topicsOrphaned).toEqual([]);
  });

  it('matches concepts by name, so renumbering does not duplicate them', () => {
    const diff = diffSyllabus(existing, [
      {
        number: '2.1',
        name: 'Introduction',
        // Same two concepts, numbered differently by a redrawn poster.
        concepts: [
          {number: '2.1.7', name: 'Keywords'},
          {number: '2.1.8', name: 'Crawling and indexing'},
        ],
      },
    ]);

    expect(diff.conceptsAdded).toEqual([]);
    expect(diff.conceptsOrphaned).toEqual([]);
  });
});
