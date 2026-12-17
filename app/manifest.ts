import type {MetadataRoute} from 'next';
import {getBranding} from '@/lib/branding';

/**
 * The PWA manifest (Phase 2 §G1.3). Names and icon come from the branding,
 * so a rename reaches a phone's home screen the next time it is opened.
 *
 * The colours are the Neutral theme's body background and accent (spec
 * §5.2); a manifest is JSON read by the phone, outside the page's CSS.
 */
export const dynamic = 'force-dynamic';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const branding = await getBranding();
  const icons: MetadataRoute.Manifest['icons'] = branding.logoPath
    ? [{src: branding.logoPath, sizes: 'any', purpose: 'any'}]
    : [
        {src: '/brand-icon?size=192', sizes: '192x192', type: 'image/png'},
        {src: '/brand-icon?size=512', sizes: '512x512', type: 'image/png'},
      ];

  return {
    name: branding.appName,
    short_name: branding.shortName,
    description: branding.tagline,
    start_url: '/',
    display: 'standalone',
    background_color: '#F1F1F1',
    theme_color: '#1B1B1B',
    icons,
  };
}
