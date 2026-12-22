'use client';

import {Text} from '@astryxdesign/core/Text';
import {useCountUp} from '@/lib/motion/extras/countUp';

/**
 * The board paper at a glance (D-169): three real facts from the HSC IT
 * paper format (spec §2.1), counting up once when the page loads with the
 * app's own count-up (lib/motion/extras), which shows the final numbers at
 * once under Reduce motion. The server renders the final numbers, so nothing
 * depends on script.
 */
export interface Fact {
  value: number;
  label: string;
}

function FactNumber({value}: {value: number}) {
  const shown = useCountUp(value, {from: 0, durationMs: 900});
  return (
    <Text type="display-3" weight="semibold" hasTabularNumbers>
      {shown}
    </Text>
  );
}

export function BoardFacts({facts, label}: {facts: Fact[]; label: string}) {
  return (
    <ul className="lp-facts" aria-label={label}>
      {facts.map((fact) => (
        <li key={fact.label} className="lp-fact">
          <FactNumber value={fact.value} />
          <Text type="supporting" color="secondary">
            {fact.label}
          </Text>
        </li>
      ))}
    </ul>
  );
}
