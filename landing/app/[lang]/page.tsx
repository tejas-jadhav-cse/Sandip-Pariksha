import {notFound} from 'next/navigation';
import {BrandLockup} from '@landing/components/BrandLockup';
import {
  Faq,
  Features,
  FinalCta,
  ForFaculty,
  Hero,
  HowItWorks,
  type Links,
  Reliability,
  TrustLine,
} from '@landing/components/Sections';
import {SiteFooter} from '@landing/components/SiteFooter';
import {SiteHeader} from '@landing/components/SiteHeader';
import {StickyBar} from '@landing/components/StickyBar';
import {getLandingBranding} from '@landing/lib/branding';
import {readTestedStudents} from '@landing/lib/claims';
import {appHref, siteUrl} from '@landing/lib/config';
import {getMessages} from '@landing/lib/i18n';
import {format, isLocale, localePath} from '@landing/lib/locale';
import {faqJsonLd, jsonLdString, organizationJsonLd} from '@landing/lib/structured-data';

/**
 * The public landing page (D-167). Static per language and revalidated in
 * the background: the branding comes from the LMS's manifest at that time,
 * never on a visit.
 */
export const revalidate = 600;
export const dynamicParams = false;

export default async function LandingPage({params}: {params: Promise<{lang: string}>}) {
  const {lang} = await params;
  if (!isLocale(lang)) notFound();
  const t = getMessages(lang);
  const branding = await getLandingBranding();
  const testedStudents = readTestedStudents();

  const links: Links = {
    signIn: appHref('/login'),
    join: appHref('/join'),
    privacy: appHref('/privacy'),
    help: appHref('/help'),
    about: appHref('/about'),
  };
  const brand = <BrandLockup appName={branding.appName} logoSrc={branding.logoSrc} />;
  const nav = [
    {id: 'features', label: t.nav.features},
    {id: 'how-it-works', label: t.nav.howItWorks},
    {id: 'for-faculty', label: t.nav.forFaculty},
    {id: 'faq', label: t.nav.faq},
  ];
  const structured = [
    organizationJsonLd({
      name: t.common.collegeName,
      url: siteUrl(),
      locality: t.common.locality,
      region: t.common.region,
    }),
    faqJsonLd(t.faq.items.map(({question, answer}) => ({question, answer}))),
  ];

  return (
    <>
      <a href="#main" className="lp-skip-link">
        {t.common.skipToContent}
      </a>
      <SiteHeader
        brand={brand}
        homeHref={localePath(lang)}
        homeLabel={format(t.common.homeLink, {appName: branding.appName})}
        links={nav}
        navLabel={t.nav.label}
        locale={lang}
        strings={{
          signIn: t.common.signIn,
          joinExam: t.common.joinExam,
          language: t.common.language,
          openMenu: t.common.openMenu,
          menuTitle: t.common.menuTitle,
        }}
        signInHref={links.signIn}
        joinHref={links.join}
      />
      <main id="main" tabIndex={-1}>
        <Hero t={t} links={links} />
        <TrustLine t={t} />
        <Features t={t} links={links} />
        <HowItWorks t={t} />
        <ForFaculty t={t} links={links} />
        <Reliability t={t} testedStudents={testedStudents} />
        <Faq t={t} links={links} />
        <FinalCta t={t} links={links} />
      </main>
      <SiteFooter t={t} links={links} brand={brand} locale={lang} year={new Date().getFullYear()} />
      <StickyBar
        heroId="hero"
        ctaId="get-started"
        strings={{signIn: t.common.signIn, joinExam: t.common.joinExam}}
        signInHref={links.signIn}
        joinHref={links.join}
      />
      {structured.map((data, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{__html: jsonLdString(data)}}
        />
      ))}
    </>
  );
}
