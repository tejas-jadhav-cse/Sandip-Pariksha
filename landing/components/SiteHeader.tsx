'use client';

import {useEffect, useState} from 'react';
import {Menu} from 'lucide-react';
import {Button} from '@astryxdesign/core/Button';
import {Drawer} from '@astryxdesign/core/Drawer';
import {Icon} from '@astryxdesign/core/Icon';
import {IconButton} from '@astryxdesign/core/IconButton';
import {VStack} from '@astryxdesign/core/Stack';
import {Heading} from '@astryxdesign/core/Heading';
import {LanguageSwitch} from '@landing/components/LanguageSwitch';
import type {Locale} from '@landing/lib/locale';

export interface NavLink {
  id: string;
  label: string;
}

/**
 * Sticky header (D-167): lockup, section links with the one in view marked,
 * EN | मराठी, Join exam and Sign in — the only accent button up here. Below
 * 1024 px the links and actions move into a drawer behind a menu button.
 */
export function SiteHeader({
  brand,
  homeHref,
  homeLabel,
  links,
  navLabel,
  locale,
  strings,
  signInHref,
  joinHref,
}: {
  brand: React.ReactNode;
  homeHref: string;
  homeLabel: string;
  links: NavLink[];
  navLabel: string;
  locale: Locale;
  strings: {
    signIn: string;
    joinExam: string;
    language: string;
    openMenu: string;
    menuTitle: string;
  };
  signInHref: string;
  joinHref: string;
}) {
  const [isElevated, setIsElevated] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setIsElevated(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, {passive: true});
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const sections = links
      .map((link) => document.getElementById(link.id))
      .filter((el): el is HTMLElement => el !== null);
    const visible = new Map<string, boolean>();
    // A section counts as "in view" while it crosses the band just under the header.
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) visible.set(entry.target.id, entry.isIntersecting);
        const first = links.find((link) => visible.get(link.id));
        setActive(first ? first.id : null);
      },
      {rootMargin: '-30% 0px -60% 0px'},
    );
    sections.forEach((section) => io.observe(section));
    return () => io.disconnect();
  }, [links]);

  const linkButtons = (onPick?: () => void) =>
    links.map((link) => (
      <li key={link.id}>
        <Button
          href={`#${link.id}`}
          label={link.label}
          variant={active === link.id ? 'secondary' : 'ghost'}
          size="sm"
          aria-current={active === link.id ? 'true' : undefined}
          onClick={onPick}
        />
      </li>
    ));

  return (
    <header className="lp-header" data-elevated={isElevated ? '' : undefined}>
      <nav className="lp-container lp-header-inner" aria-label={navLabel}>
        <a href={homeHref} className="lp-home-link" aria-label={homeLabel}>
          {brand}
        </a>
        <ul className="lp-nav-links lp-wide-only">{linkButtons()}</ul>
        <span className="lp-header-actions lp-wide-only">
          <LanguageSwitch locale={locale} label={strings.language} />
          <Button href={joinHref} label={strings.joinExam} variant="secondary" />
          <Button href={signInHref} label={strings.signIn} variant="primary" />
        </span>
        <span className="lp-narrow-only lp-touch">
          <IconButton
            label={strings.openMenu}
            icon={<Icon icon={Menu} />}
            variant="ghost"
            size="lg"
            onClick={() => setIsOpen(true)}
          />
        </span>
      </nav>
      <Drawer
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        label={strings.menuTitle}
        width={320}
        padding={6}
        experimental={{isFullWidthOnMobile: true}}
      >
        <VStack gap={6}>
          <Heading level={2}>{strings.menuTitle}</Heading>
          <ul className="lp-drawer-links">{linkButtons(() => setIsOpen(false))}</ul>
          <VStack gap={3} className="lp-touch">
            <Button
              href={signInHref}
              label={strings.signIn}
              variant="primary"
              size="lg"
              width="100%"
            />
            <Button
              href={joinHref}
              label={strings.joinExam}
              variant="secondary"
              size="lg"
              width="100%"
            />
          </VStack>
          <LanguageSwitch locale={locale} label={strings.language} />
        </VStack>
      </Drawer>
    </header>
  );
}
