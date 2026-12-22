import {Link} from '@astryxdesign/core/Link';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {CREATOR, CREATOR_LINKEDIN} from '@/lib/credits';
import {LanguageSwitch} from '@landing/components/LanguageSwitch';
import type {Links} from '@landing/components/Sections';
import type {Messages} from '@landing/lib/i18n';
import {format, type Locale} from '@landing/lib/locale';

/** Footer (D-167): the college, the LMS's public pages, the credit, the language. */
export function SiteFooter({
  t,
  links,
  brand,
  locale,
  year,
}: {
  t: Messages;
  links: Links;
  brand: React.ReactNode;
  locale: Locale;
  year: number;
}) {
  return (
    <footer className="lp-footer">
      <span className="lp-container lp-footer-grid">
        <VStack gap={3}>
          {brand}
          <Text type="supporting" color="secondary">
            {t.footer.address}
          </Text>
        </VStack>
        <nav aria-label={t.footer.linksLabel}>
          <ul className="lp-footer-links">
            <li>
              <Link href={links.help} color="secondary">
                {t.footer.help}
              </Link>
            </li>
            <li>
              <Link href={links.privacy} color="secondary">
                {t.footer.privacy}
              </Link>
            </li>
            <li>
              <Link href={links.about} color="secondary">
                {t.footer.about}
              </Link>
            </li>
          </ul>
        </nav>
        <VStack gap={3} className="lp-footer-end">
          <LanguageSwitch locale={locale} label={t.common.language} />
          <Text type="supporting" color="secondary">
            <Link href={CREATOR_LINKEDIN} color="secondary" isExternalLink>
              {format(t.footer.credit, {name: CREATOR})}
            </Link>
          </Text>
          <Text type="supporting" color="secondary">
            {format(t.footer.copyright, {year})}
          </Text>
        </VStack>
      </span>
    </footer>
  );
}
