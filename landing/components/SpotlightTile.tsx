'use client';

import type {ReactNode} from 'react';
import SpotlightCard from '@landing/components/reactbits/SpotlightCard';

/**
 * A feature tile's surface (D-169): React Bits' SpotlightCard, so a soft light
 * follows the pointer across the tile and reaches the tiles beside it. Its
 * surface, border and light are Astryx tokens (the light is the text colour,
 * faint), its own padding, radius and shadow are replaced with the Card's,
 * and the Astryx Card inside is transparent. Keyboard focus lights it too.
 */
export function SpotlightTile({
  children,
  tone = 'plain',
}: {
  children: ReactNode;
  tone?: 'plain' | 'tint';
}) {
  return (
    <SpotlightCard
      theme="light"
      spotlightColor="var(--color-text-primary)"
      intensity={0.18}
      spotlightSize={280}
      borderGlow={0.8}
      proximity={120}
      flare={false}
      style={{
        '--spotlight-card-surface':
          tone === 'tint' ? 'var(--color-accent-muted)' : 'var(--color-background-card)',
        '--spotlight-card-border': 'var(--color-border)',
        '--spotlight-card-shadow': 'none',
        padding: 0,
        borderRadius: 'var(--radius-container)',
        height: '100%',
      }}
    >
      {children}
    </SpotlightCard>
  );
}
