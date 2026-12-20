'use client';

import {useTranslations} from 'next-intl';
import {Selector} from '@astryxdesign/core/Selector';
import {
  MOTION_PREFERENCES,
  parseMotionPreference,
  setMotionPreference,
  useMotionPreference,
} from '@/lib/motion';

/**
 * "Reduce motion: Follow device / On / Off" (D-153). Stored on this device
 * (localStorage), not the account, and applied at once.
 */
export function MotionSetting({
  size = 'sm',
  isLabelHidden = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  isLabelHidden?: boolean;
}) {
  const t = useTranslations('common.motion');
  const pref = useMotionPreference();

  return (
    <Selector
      label={t('label')}
      isLabelHidden={isLabelHidden}
      size={size}
      value={pref}
      onChange={(next) => setMotionPreference(parseMotionPreference(next))}
      options={MOTION_PREFERENCES.map((value) => ({value, label: t(value)}))}
    />
  );
}
