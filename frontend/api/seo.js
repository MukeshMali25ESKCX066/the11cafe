import {readFile} from 'node:fs/promises';
import {
  getPage,
  metaTags,
  normalizePath,
  robotsTxt,
  sitemapXml,
} from '../server/seo.js';

const cachedIndexHtml = readFile(new URL('../dist/index.html', import.meta.url), 'utf8');

export default async function seoHandler(request, response) {
  const requestUrl = new URL(request.url || '/', 'https://the11.cafe');
  const requestedPath = request.query?.path || requestUrl.searchParams.get('path') || requestUrl.pathname;
  const path = normalizePath(requestedPath);

  if (path === '/robots.txt') {
    response.statusCode = 200;
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=300');
    response.end(request.method === 'HEAD' ? undefined : robotsTxt());
    return;
  }
  if (path === '/sitemap.xml') {
    response.statusCode = 200;
    response.setHeader('Content-Type', 'application/xml; charset=utf-8');
    response.setHeader('Cache-Control', 'public, max-age=300');
    response.end(request.method === 'HEAD' ? undefined : sitemapXml());
    return;
  }

  const page = getPage(path);
  response.statusCode = 200;
  response.setHeader(
    'X-Robots-Tag',
    page ? (page.robots || 'index, follow, max-image-preview:large') : 'noindex, nofollow',
  );
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600');

  try {
    const html = await cachedIndexHtml;
    const body = html.replace('</head>', `${metaTags(path)}\n</head>`);
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    console.error('SEO HTML response failed:', error);
    response.statusCode = 500;
    response.end('Could not render the page.');
  }
}
