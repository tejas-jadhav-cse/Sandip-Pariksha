/**
 * Chrome-free frame for the sign-in screens: no sidebar, no top nav.
 * Covers /login and /change-password.
 */
export default function AuthLayout({children}: {children: React.ReactNode}) {
  return children;
}
