import {redirect} from 'next/navigation';

/** The old "Mock tests and PYQs" item (v2 §3): that is the Tests area now. */
export default function MocksPage() {
  redirect('/s/tests');
}
