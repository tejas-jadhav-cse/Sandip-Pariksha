import PracticePage from '../page';

/**
 * "Mock tests and PYQs" in the sidebar (spec §12.2) is the practice screen
 * opened on its mocks tab. A route of its own rather than a query string, so
 * the sidebar can mark itself current from the path like every other item.
 */

export const dynamic = 'force-dynamic';

export default async function MocksPage() {
  return PracticePage({searchParams: Promise.resolve({tab: 'mocks'})});
}
