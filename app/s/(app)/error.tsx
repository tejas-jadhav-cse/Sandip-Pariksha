'use client';

import {AreaError} from '@/components/shell/AreaError';

/** A failed page keeps the sidebar and offers a retry (D-120). */
export default function AreaErrorPage({error, reset}: {error: Error; reset: () => void}) {
  return <AreaError error={error} reset={reset} />;
}
