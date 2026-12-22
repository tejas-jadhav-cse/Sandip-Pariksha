/**
 * schema.org data for search engines (D-167): the college — name and address
 * only, nothing it has not published — and the FAQ exactly as shown.
 */

export interface FaqItem {
  question: string;
  answer: string;
}

export function organizationJsonLd(input: {
  name: string;
  url: string;
  locality: string;
  region: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'EducationalOrganization',
    name: input.name,
    url: input.url,
    address: {
      '@type': 'PostalAddress',
      addressLocality: input.locality,
      addressRegion: input.region,
      addressCountry: 'IN',
    },
  };
}

export function faqJsonLd(items: FaqItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {'@type': 'Answer', text: item.answer},
    })),
  };
}

/** JSON for a <script type="application/ld+json">, safe to inline. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
