import {getFormatter, getTranslations} from 'next-intl/server';
import {LogOut} from 'lucide-react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {getCurrentUser} from '@/lib/auth/current-user';
import {viewAsCookiePresent} from '@/lib/auth/view-as';
import {VIEW_AS_EXIT_PATH} from '@/lib/auth/view-as-token';

/**
 * "Viewing as Aarav Patil (2026SUJC01234) — read-only", in red, above every
 * page while a super admin is viewing as someone (spec §12.4), with the one
 * way out.
 *
 * It also shows when the browser still holds a ticket the server would not
 * honour (the person was blocked meanwhile, say): every write is still being
 * refused for that browser, and this is where it learns why and how to stop.
 *
 * Exit is a plain form post, not a server action — server actions are exactly
 * what view-as refuses — and it reloads the whole page, so nothing rendered as
 * the other person survives in the router's cache.
 */
export async function ViewAsBanner({
  container = 'section',
}: {
  /** `section` runs the full width above a page; `card` sits in a column. */
  container?: 'section' | 'card';
} = {}) {
  // No cookie, no view-as: the common case costs one cookie lookup.
  if (!(await viewAsCookiePresent())) return null;
  const user = await getCurrentUser();

  const t = await getTranslations('viewAs');
  const format = await getFormatter();

  const exit = (
    // `display: contents`: the form is only there to post; the button is what
    // the banner lays out.
    <form method="post" action={VIEW_AS_EXIT_PATH} style={{display: 'contents'}}>
      <Button
        type="submit"
        variant="secondary"
        size="sm"
        icon={<LogOut size={16} aria-hidden="true" />}
        label={t('exit')}
      />
    </form>
  );

  if (user?.viewAs) {
    return (
      <Banner
        status="error"
        container={container}
        collapsible={false}
        title={t('bannerTitle', {name: user.name, loginId: user.loginId})}
        description={t('bannerBody', {
          time: format.dateTime(new Date(user.viewAs.expiresAt), {
            hour: 'numeric',
            minute: '2-digit',
          }),
        })}
        endContent={exit}
      />
    );
  }

  return (
    <Banner
      status="error"
      container={container}
      collapsible={false}
      title={t('endedTitle')}
      description={t('endedBody')}
      endContent={exit}
    />
  );
}
