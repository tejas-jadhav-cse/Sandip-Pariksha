'use client';

import {useTranslations} from 'next-intl';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './TotpEnrolmentPanel.module.css';

/**
 * First-sign-in enrolment for the super admin's authenticator app
 * (spec §17 M2: "setup flow shows QR on first login").
 *
 * The QR arrives as an SVG string from the server and is injected as markup.
 * That is the one place in the app where `dangerouslySetInnerHTML` is
 * justified, and it is safe here for a specific reason: the string is produced
 * by `qrcode` from an `otpauth://` URI we built ourselves, never from anything
 * a person typed. It never touches a database or a request body.
 *
 * The key is also shown as text, because lab PCs sometimes have no camera and
 * a phone cannot always scan a screen behind glare.
 */
export function TotpEnrolmentPanel({qrSvg, typedKey}: {qrSvg: string; typedKey: string}) {
  const t = useTranslations('superAdminLogin');

  return (
    <Card variant="muted" padding={4}>
      <Stack gap={3}>
        <Stack gap={1}>
          <Heading level={4}>{t('enrolTitle')}</Heading>
          <Text type="supporting" color="secondary">
            {t('enrolBody')}
          </Text>
        </Stack>

        <Stack hAlign="center">
          <span
            className={styles.qr}
            aria-label={t('enrolQrLabel')}
            role="img"
            // Server-generated SVG from a URI this app built; see the note above.
            dangerouslySetInnerHTML={{__html: qrSvg}}
          />
        </Stack>

        <Stack gap={1}>
          <Text type="supporting" color="secondary">
            {t('enrolManual')}
          </Text>
          <Card padding={2}>
            <output aria-label={t('enrolKeyLabel')}>
              <Text type="code">{typedKey}</Text>
            </output>
          </Card>
        </Stack>
      </Stack>
    </Card>
  );
}
