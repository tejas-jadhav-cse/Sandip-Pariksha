import {redirect} from 'next/navigation';

/**
 * The root has no content of its own. From M2 the session decides where a
 * signed-in user lands (/s, /f or /sa); until then everyone starts at /login.
 */
export default function RootPage() {
  redirect('/login');
}
