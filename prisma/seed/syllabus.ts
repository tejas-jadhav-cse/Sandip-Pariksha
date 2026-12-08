/**
 * Seed syllabus tree for the 2026-27 version.
 *
 * The CHAPTERS are real: they are the board's own chapter list, and the
 * blueprint in `blueprints.ts` assigns marks to exactly these codes.
 *
 * The TOPICS and CONCEPTS under them are SAMPLE scaffolding, so that every
 * screen, the question bank and the paper engine have something to hang off
 * before the department's real syllabus file arrives (TODO.md). Each sample
 * concept's summary says so, and the whole tree is replaced wholesale by the
 * super admin's syllabus import in M4 — nothing references these by id.
 */

export const SAMPLE_SUMMARY_PREFIX = '[Sample]';

export interface SeedConcept {
  /** "3.2.1" */
  number: string;
  name: string;
  summary: string;
}

export interface SeedTopic {
  /** "3.2" */
  number: string;
  name: string;
  concepts: SeedConcept[];
}

export interface SeedChapter {
  number: number;
  /** Without the stream prefix: the code becomes `${streamCode}-${number}`. */
  name: string;
  topics: SeedTopic[];
}

export interface SeedStreamSyllabus {
  streamCode: string;
  chapters: SeedChapter[];
}

function concept(number: string, name: string, summary: string): SeedConcept {
  return {number, name, summary: `${SAMPLE_SUMMARY_PREFIX} ${summary}`};
}

const SCIENCE_CHAPTERS: SeedChapter[] = [
  {
    number: 1,
    name: 'Advanced Web Designing',
    topics: [
      {
        number: '1.1',
        name: 'Audio and video on a web page',
        concepts: [
          concept(
            '1.1.1',
            'The audio element',
            'Embeds sound in a page. Its controls, autoplay and loop attributes decide what the visitor sees and hears.',
          ),
          concept(
            '1.1.2',
            'The video element',
            'Plays video without a plug-in. Width, height, poster and controls are the attributes the board asks about.',
          ),
        ],
      },
      {
        number: '1.2',
        name: 'Tables and forms',
        concepts: [
          concept(
            '1.2.1',
            'Form controls',
            'Text boxes, radio buttons, check boxes and the submit button, and the attributes that name and group them.',
          ),
        ],
      },
    ],
  },
  {
    number: 2,
    name: 'Introduction to SEO (Search Engine Optimization)',
    topics: [
      {
        number: '2.1',
        name: 'How search engines work',
        concepts: [
          concept(
            '2.1.1',
            'Crawling and indexing',
            'A crawler follows links, an indexer stores what it found, and the ranking algorithm decides the order of results.',
          ),
          concept(
            '2.1.2',
            'Keywords',
            'Words a visitor is likely to type. Keyword research shapes titles, headings and page copy.',
          ),
        ],
      },
      {
        number: '2.2',
        name: 'On-page optimisation',
        concepts: [
          concept(
            '2.2.1',
            'Meta tags',
            'Title, description and keywords tags describe a page to search engines rather than to the visitor.',
          ),
        ],
      },
    ],
  },
  {
    number: 3,
    name: 'Advanced JavaScript',
    topics: [
      {
        number: '3.1',
        name: 'Arrays and objects',
        concepts: [
          concept(
            '3.1.1',
            'Array methods',
            'push, pop, shift, unshift, sort and join — what each one changes and what it returns.',
          ),
          concept(
            '3.1.2',
            'Date object',
            'Reads and formats the system date and time with getDate, getMonth, getFullYear and friends.',
          ),
        ],
      },
      {
        number: '3.2',
        name: 'Events',
        concepts: [
          concept(
            '3.2.1',
            'onclick event',
            'Runs a function when the visitor clicks an element. The most-asked event handler in the paper.',
          ),
        ],
      },
    ],
  },
  {
    number: 4,
    name: 'Emerging Technologies (IoT, Cloud, AI, 5G)',
    topics: [
      {
        number: '4.1',
        name: 'Internet of Things',
        concepts: [
          concept(
            '4.1.1',
            'IoT architecture',
            'Sensors, connectivity, data processing and the user interface — the four layers of an IoT system.',
          ),
          concept(
            '4.1.2',
            'IoT applications',
            'Smart homes, smart cities, wearables and agriculture, with one concrete example each.',
          ),
        ],
      },
      {
        number: '4.2',
        name: 'Cloud computing and AI',
        concepts: [
          concept(
            '4.2.1',
            'Cloud service models',
            'IaaS, PaaS and SaaS: who manages what, and a familiar example of each.',
          ),
        ],
      },
    ],
  },
  {
    number: 5,
    name: 'Server-Side Scripting (PHP)',
    topics: [
      {
        number: '5.1',
        name: 'PHP basics',
        concepts: [
          concept(
            '5.1.1',
            'Variables and data types',
            'A PHP variable starts with $, needs no declared type, and holds strings, numbers, booleans or arrays.',
          ),
          concept(
            '5.1.2',
            'Control structures',
            'if, if-else, switch, while, do-while and for, and when each one reads best.',
          ),
        ],
      },
      {
        number: '5.2',
        name: 'Forms and databases',
        concepts: [
          concept(
            '5.2.1',
            'Handling form data',
            'A PHP script reads submitted fields from $_GET or $_POST depending on the form method.',
          ),
        ],
      },
    ],
  },
  {
    number: 6,
    name: 'E-Commerce and E-Governance',
    topics: [
      {
        number: '6.1',
        name: 'E-Commerce',
        concepts: [
          concept(
            '6.1.1',
            'E-Commerce models',
            'B2B, B2C, C2C and C2B, told apart by who sells and who buys.',
          ),
          concept(
            '6.1.2',
            'Payment gateways',
            'The service that carries a card or UPI payment from the shop to the bank and back.',
          ),
        ],
      },
      {
        number: '6.2',
        name: 'E-Governance',
        concepts: [
          concept(
            '6.2.1',
            'E-Governance models',
            'G2C, G2B, G2G and G2E, and an Indian service that illustrates each.',
          ),
        ],
      },
    ],
  },
];

const COMMERCE_CHAPTERS: SeedChapter[] = [
  {
    number: 1,
    name: 'Advanced Web Designing',
    topics: [
      {
        number: '1.1',
        name: 'Audio and video on a web page',
        concepts: [
          concept(
            '1.1.1',
            'The audio element',
            'Embeds sound in a page. Its controls, autoplay and loop attributes decide what the visitor sees and hears.',
          ),
          concept(
            '1.1.2',
            'The video element',
            'Plays video without a plug-in. Width, height, poster and controls are the attributes the board asks about.',
          ),
        ],
      },
      {
        number: '1.2',
        name: 'Tables and forms',
        concepts: [
          concept(
            '1.2.1',
            'Form controls',
            'Text boxes, radio buttons, check boxes and the submit button, and the attributes that name and group them.',
          ),
        ],
      },
    ],
  },
  {
    number: 2,
    name: 'Digital Marketing',
    topics: [
      {
        number: '2.1',
        name: 'Digital marketing channels',
        concepts: [
          concept(
            '2.1.1',
            'Search engine marketing',
            'Paid placement beside search results, charged per click, as against unpaid SEO.',
          ),
          concept(
            '2.1.2',
            'Social media marketing',
            'Reaching customers through social platforms, and the reach, engagement and conversion it is judged by.',
          ),
        ],
      },
      {
        number: '2.2',
        name: 'Measuring a campaign',
        concepts: [
          concept(
            '2.2.1',
            'Web analytics',
            'Visits, bounce rate and conversion rate: what each number says about a page.',
          ),
        ],
      },
    ],
  },
  {
    number: 3,
    name: 'Computerised Accounting with GST',
    topics: [
      {
        number: '3.1',
        name: 'GST basics',
        concepts: [
          concept(
            '3.1.1',
            'CGST, SGST and IGST',
            'Which tax applies within a state and which applies between states, and who collects it.',
          ),
          concept(
            '3.1.2',
            'GST returns',
            'The periodic statement of sales, purchases and tax paid that a registered dealer files.',
          ),
        ],
      },
      {
        number: '3.2',
        name: 'Accounting software',
        concepts: [
          concept(
            '3.2.1',
            'Vouchers and ledgers',
            'A voucher records one transaction; a ledger collects every voucher for one account.',
          ),
        ],
      },
    ],
  },
  {
    number: 4,
    name: 'E-Commerce and E-Governance',
    topics: [
      {
        number: '4.1',
        name: 'E-Commerce',
        concepts: [
          concept(
            '4.1.1',
            'E-Commerce models',
            'B2B, B2C, C2C and C2B, told apart by who sells and who buys.',
          ),
          concept(
            '4.1.2',
            'Payment gateways',
            'The service that carries a card or UPI payment from the shop to the bank and back.',
          ),
        ],
      },
      {
        number: '4.2',
        name: 'E-Governance',
        concepts: [
          concept(
            '4.2.1',
            'E-Governance models',
            'G2C, G2B, G2G and G2E, and an Indian service that illustrates each.',
          ),
        ],
      },
    ],
  },
  {
    number: 5,
    name: 'Database Concepts using LibreOffice Base',
    topics: [
      {
        number: '5.1',
        name: 'Tables and relationships',
        concepts: [
          concept(
            '5.1.1',
            'Primary and foreign keys',
            'A primary key identifies one row; a foreign key points at the primary key of another table.',
          ),
          concept(
            '5.1.2',
            'Field data types',
            'Text, number, date and yes/no, and why the right type keeps bad data out.',
          ),
        ],
      },
      {
        number: '5.2',
        name: 'Queries and reports',
        concepts: [
          concept(
            '5.2.1',
            'Query design',
            'Picking fields, setting criteria and sorting to answer one question about the data.',
          ),
        ],
      },
    ],
  },
  {
    number: 6,
    name: 'Enterprise Resource Planning (ERP)',
    topics: [
      {
        number: '6.1',
        name: 'ERP fundamentals',
        concepts: [
          concept(
            '6.1.1',
            'ERP modules',
            'Finance, human resources, manufacturing, sales and inventory sharing one database.',
          ),
          concept(
            '6.1.2',
            'Benefits of ERP',
            'One version of the data, less duplicate entry, and faster reporting across departments.',
          ),
        ],
      },
      {
        number: '6.2',
        name: 'ERP implementation',
        concepts: [
          concept(
            '6.2.1',
            'Implementation life cycle',
            'Pre-evaluation, package selection, gap analysis, configuration, testing and go-live.',
          ),
        ],
      },
    ],
  },
];

/**
 * Std 11 is built but not launched (spec §1): the chapters exist so the tree
 * can render "Coming soon", and there are no topics, concepts or blueprint
 * until the NEP syllabus is loaded as a new version (spec §2.5).
 */
const ELEVENTH_CHAPTERS: SeedChapter[] = [
  {number: 1, name: 'Basics of Information Technology', topics: []},
  {number: 2, name: 'Introduction to DBMS', topics: []},
  {number: 3, name: 'Impressive Web Designing', topics: []},
  {number: 4, name: 'Cyber Law', topics: []},
];

export const TWELFTH_SYLLABUS: SeedStreamSyllabus[] = [
  {streamCode: 'SCI', chapters: SCIENCE_CHAPTERS},
  {streamCode: 'COM', chapters: COMMERCE_CHAPTERS},
];

export const ELEVENTH_SYLLABUS: SeedStreamSyllabus = {
  streamCode: 'XI_COMMON',
  chapters: ELEVENTH_CHAPTERS,
};

export function chapterCode(streamCode: string, chapterNumber: number): string {
  return `${streamCode}-${chapterNumber}`;
}

export function conceptCode(streamCode: string, conceptNumber: string): string {
  return `${streamCode}-${conceptNumber}`;
}
