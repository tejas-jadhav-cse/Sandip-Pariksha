import {redirect} from 'next/navigation';

/**
 * Practice used to run as an attempt at this address. It is a session now
 * (v2 §4) and leaves no attempt to open, so an old link lands on Practice.
 */
export default function OldPracticeRunPage() {
  redirect('/s/practice');
}
