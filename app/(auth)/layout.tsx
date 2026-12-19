import {ViewAsBanner} from '@/components/shell/ViewAsBanner';
import {DeviceProvider} from '@/components/useIsPhone';
import {isPhoneRequest} from '@/lib/device';

/**
 * Chrome-free frame for the sign-in screens: no sidebar, no top nav.
 * Covers /login, /change-password, /join and the public help pages. The
 * request's phone guess lets the sign-in card paint its phone padding first.
 *
 * A super admin viewing as someone can still reach /change-password and
 * /join from that person's pages, so the view-as banner is here too. (On
 * /login it never shows: opening a sign-in page ends view-as.)
 */
export default async function AuthLayout({children}: {children: React.ReactNode}) {
  return (
    <DeviceProvider isPhone={await isPhoneRequest()}>
      <ViewAsBanner />
      {children}
    </DeviceProvider>
  );
}
