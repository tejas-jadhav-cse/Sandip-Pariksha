import {notFound} from 'next/navigation';

/**
 * Any address in this area that matches no page. Next sends unmatched URLs to
 * the root not-found page, which has no menu; throwing here instead renders
 * this area's not-found inside its shell. Every real route is more specific
 * than a catch-all, so this never shadows one.
 */
export default function MissingPage(): never {
  notFound();
}
