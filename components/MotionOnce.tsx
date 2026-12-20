'use client';

import {useEffect} from 'react';
import {markMotionSeen, type MotionOnceKey} from '@/lib/motion';

/**
 * Marks a once-per-session entrance as played (D-156). Render it next to the
 * element carrying `data-motion-once="<key>"`; motion.css turns that
 * element's entrance off once <html data-motion-seen> lists the key.
 */
export function MotionOnce({id}: {id: MotionOnceKey}) {
  useEffect(() => markMotionSeen(id), [id]);
  return null;
}
