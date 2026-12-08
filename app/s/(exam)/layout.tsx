/**
 * Chrome-free frame for the board-style exam screen (spec §10): no sidebar,
 * no language switch, nothing that can navigate a student out of a paper.
 * The full screen, its timer and the integrity layer are built in M7.
 */
export default function ExamLayout({children}: {children: React.ReactNode}) {
  return children;
}
