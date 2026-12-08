/**
 * Demo accounts for development (spec §18, repeated in README).
 *
 * The three accounts the spec names keep its exact passwords so the README
 * table stays true; the rest follow the same shape. These are seeded only
 * when `SEED_SAMPLE=true`, which production never sets.
 */

export interface DemoStudent {
  prn: string;
  fullName: string;
  streamCode: string;
  division: string;
  rollNo: string;
  password: string;
  gender?: string;
  mobile?: string;
  parentName?: string;
  parentMobile?: string;
}

export const DEMO_FACULTY = {
  facultyId: 'FAC-IT-007',
  name: 'Prof. Meera Deshmukh',
  email: 'meera.deshmukh@sandipuniversity.edu.in',
  password: 'Faculty@123',
};

export const DEMO_STUDENTS: DemoStudent[] = [
  // XII Science — division A
  {
    prn: '2026SUJC01234',
    fullName: 'Aarav Patil',
    streamCode: 'SCI',
    division: 'A',
    rollNo: '01',
    password: 'Kx7mP2qa',
    gender: 'M',
    mobile: '9876500011',
    parentName: 'Sunil Patil',
    parentMobile: '9876500012',
  },
  {
    prn: '2026SUJC01235',
    fullName: 'Sanika Jadhav',
    streamCode: 'SCI',
    division: 'A',
    rollNo: '02',
    password: 'Kx7mP2qd',
    gender: 'F',
    mobile: '9876500013',
  },
  {
    prn: '2026SUJC01236',
    fullName: 'Rohan Shinde',
    streamCode: 'SCI',
    division: 'A',
    rollNo: '03',
    password: 'Kx7mP2qe',
    gender: 'M',
  },
  {
    prn: '2026SUJC01237',
    fullName: 'Neha Bhosale',
    streamCode: 'SCI',
    division: 'B',
    rollNo: '04',
    password: 'Kx7mP2qf',
    gender: 'F',
  },
  {
    prn: '2026SUJC01238',
    fullName: 'Yash Pawar',
    streamCode: 'SCI',
    division: 'B',
    rollNo: '05',
    password: 'Kx7mP2qg',
    gender: 'M',
  },

  // XII Commerce — division A
  {
    prn: '2026SUJC02234',
    fullName: 'Isha Kulkarni',
    streamCode: 'COM',
    division: 'A',
    rollNo: '01',
    password: 'Kx7mP2qb',
    gender: 'F',
    mobile: '9876500021',
    parentName: 'Anil Kulkarni',
    parentMobile: '9876500022',
  },
  {
    prn: '2026SUJC02235',
    fullName: 'Omkar Deshpande',
    streamCode: 'COM',
    division: 'A',
    rollNo: '02',
    password: 'Kx7mP2qh',
    gender: 'M',
  },
  {
    prn: '2026SUJC02236',
    fullName: 'Tanvi Jain',
    streamCode: 'COM',
    division: 'A',
    rollNo: '03',
    password: 'Kx7mP2qj',
    gender: 'F',
  },
  {
    prn: '2026SUJC02237',
    fullName: 'Aditya More',
    streamCode: 'COM',
    division: 'B',
    rollNo: '04',
    password: 'Kx7mP2qk',
    gender: 'M',
  },
  {
    prn: '2026SUJC02238',
    fullName: 'Shruti Wagh',
    streamCode: 'COM',
    division: 'B',
    rollNo: '05',
    password: 'Kx7mP2qm',
    gender: 'F',
  },

  // Std 11 — everything content-facing shows "Coming soon" for this one.
  {
    prn: '2026SUJC03234',
    fullName: 'Kabir Salunkhe',
    streamCode: 'XI_COMMON',
    division: 'A',
    rollNo: '01',
    password: 'Kx7mP2qc',
    gender: 'M',
  },
];

export const DEMO_BATCHES = [
  {name: 'XII Science A — 2026-27', streamCode: 'SCI', divisions: ['A']},
  {name: 'XII Science B — 2026-27', streamCode: 'SCI', divisions: ['B']},
  {name: 'XII Commerce A — 2026-27', streamCode: 'COM', divisions: ['A']},
  {name: 'XII Commerce B — 2026-27', streamCode: 'COM', divisions: ['B']},
  {name: 'XI Common A — 2026-27', streamCode: 'XI_COMMON', divisions: ['A']},
];
