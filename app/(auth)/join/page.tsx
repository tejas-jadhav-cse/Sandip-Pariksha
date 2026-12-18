import {getTranslations} from 'next-intl/server';
import {AuthFrame} from '@/components/auth/AuthFrame';
import {JoinCodeForm} from '@/components/live/JoinCodeForm';

/**
 * "Have a test code?" from the sign-in page (v2 §5): a code box, then
 * /join/<code>. In the sign-in pages' `login-card` frame (D-137).
 */
export default async function JoinCodePage() {
  const t = await getTranslations('join');
  return (
    <AuthFrame width={440} title={t('title')}>
      <JoinCodeForm />
    </AuthFrame>
  );
}
