import {DeviceProvider} from '@/components/useIsPhone';
import {isPhoneRequest} from '@/lib/device';

/**
 * Chrome-free frame for the sign-in screens: no sidebar, no top nav.
 * Covers /login, /change-password, /join and the public help pages. The
 * request's phone guess lets the sign-in card paint its phone padding first.
 */
export default async function AuthLayout({children}: {children: React.ReactNode}) {
  return <DeviceProvider isPhone={await isPhoneRequest()}>{children}</DeviceProvider>;
}
