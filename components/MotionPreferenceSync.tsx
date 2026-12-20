'use client';

import {useEffect} from 'react';
import {applyMotionPreference, readMotionPreference} from '@/lib/motion';

/**
 * Re-applies the device's Reduce motion choice to <html> after hydration
 * (D-153). The head script sets it before first paint, but Astryx's root
 * Theme resets its own reduced-motion mark in a layout effect when it
 * mounts; this passive effect runs after that and puts it back.
 */
export function MotionPreferenceSync() {
  useEffect(() => {
    applyMotionPreference(document.documentElement, readMotionPreference());
  }, []);
  return null;
}
