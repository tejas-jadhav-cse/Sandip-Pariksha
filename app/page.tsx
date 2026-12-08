import {redirect} from 'next/navigation';
import {getCurrentUser} from '@/lib/auth/current-user';
import {homePathFor} from '@/lib/rbac';

/**
 * The root has no content of its own: the session decides where to land
 * (spec §12.1 "Redirect by role").
 */
export default async function RootPage() {
  const user = await getCurrentUser();
  if (!user || user.status === 'BLOCKED') redirect('/login');
  if (user.mustChangePassword) redirect('/change-password');
  redirect(homePathFor(user.role));
}
