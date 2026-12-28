/** `sitemap.xml`: every page, each with its versions in every language. */

import type { Page } from './pages';

const escape = (text: string): string => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/"/gu, '&quot;');

export function sitemapOf(pages: readonly Page[]): string {
  const urls = pages.map(({ url, alternates }) => {
    const links = [...alternates].map(
      ([lang, href]) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${escape(href)}"/>\n`,
    );
    return `  <url>\n    <loc>${escape(url)}</loc>\n${links.join('')}  </url>\n`;
  });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    `${urls.join('')}</urlset>\n`
  );
}
