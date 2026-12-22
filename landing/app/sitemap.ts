import type {MetadataRoute} from 'next';
import {siteUrl} from '@landing/lib/config';

/** One page in two languages (D-167). */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    {
      url: `${base}/`,
      changeFrequency: 'monthly',
      priority: 1,
      alternates: {languages: {en: `${base}/`, mr: `${base}/?lang=mr`}},
    },
  ];
}
