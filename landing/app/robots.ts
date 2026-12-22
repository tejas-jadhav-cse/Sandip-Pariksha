import type {MetadataRoute} from 'next';
import {siteUrl} from '@landing/lib/config';

/**
 * Search engines may index the landing page, and nothing of the LMS behind
 * it (D-167). The LMS's own pages also say noindex (app/layout.tsx).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/$', '/lp/'],
        // Prefixes with their slash: a bare '/s' would also block /sitemap.xml.
        disallow: ['/s/', '/s$', '/f/', '/f$', '/sa/', '/sa$', '/api/', '/join', '/rt/', '/login'],
      },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
