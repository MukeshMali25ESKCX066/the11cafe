import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getPage,
  metaTags,
  normalizePath,
  pages,
  publicPagePaths,
  robotsTxt,
  sitemapXml,
} from './seo.js';

test('public SEO aliases map to the expected page metadata', () => {
  assert.deepEqual(Object.keys(pages), [
    '/',
    '/order',
    '/about',
    '/contact',
    '/contact-us',
    '/offers',
    '/privacy-policy',
    '/terms-and-conditions',
    '/disclaimer',
    '/cancellation-and-refund-policy',
    '/cookie-policy',
  ]);
  assert.equal(getPage('/order/').title, 'Menu | The Elevene 11 Cafe');
  assert.equal(getPage('/about').title, 'About Us | The Elevene 11 Cafe');
  assert.equal(getPage('/contact').title, 'Contact | The Elevene 11 Cafe');
  assert.equal(getPage('/contact-us').title, 'Contact Us | The Elevene 11 Cafe');
  assert.equal(getPage('/offers').title, 'Offers | The Elevene 11 Cafe');
  assert.equal(getPage('/privacy-policy').title, 'Privacy Policy | The Elevene 11 Cafe');
  assert.equal(normalizePath('/about/?campaign=social'), '/about');
});

test('public head metadata has canonical social, robot, and icon tags', () => {
  const tags = metaTags('/order');
  assert.match(tags, /<title>Menu \| The Elevene 11 Cafe<\/title>/);
  assert.match(tags, /name="robots" content="index,follow,max-image-preview:large"/);
  assert.match(tags, /rel="canonical" href="https:\/\/the11\.cafe\/order"/);
  assert.match(tags, /property="og:image" content="https:\/\/the11\.cafe\/og-image\.jpg"/);
  assert.match(tags, /property="og:image:width" content="1200"/);
  assert.match(tags, /property="og:image:height" content="630"/);
  assert.match(tags, /name="twitter:card" content="summary_large_image"/);
  assert.match(tags, /apple-touch-icon\.png/);
});

test('policy pages have canonical noindex metadata and are excluded from the sitemap', () => {
  const policyPaths = [
    '/privacy-policy',
    '/terms-and-conditions',
    '/disclaimer',
    '/cancellation-and-refund-policy',
    '/cookie-policy',
  ];

  for (const path of policyPaths) {
    const tags = metaTags(path);
    const title = getPage(path).title.replaceAll('&', '&amp;');
    assert.ok(tags.includes(`<title>${title}</title>`));
    assert.match(tags, /name="robots" content="noindex,follow"/);
    assert.match(tags, new RegExp(`rel="canonical" href="https:\\/\\/the11\\.cafe${path}"`));
  }

  assert.match(metaTags('/contact-us'), /name="robots" content="index,follow,max-image-preview:large"/);
  const sitemap = sitemapXml();
  assert.ok(sitemap.includes('https://the11.cafe/contact-us'));
  for (const path of policyPaths) assert.ok(!sitemap.includes(`https://the11.cafe${path}`));
});

test('admin, login, and unknown routes are noindex and excluded from the sitemap', () => {
  for (const path of ['/login', '/dashboard', '/menu', '/unknown']) {
    assert.equal(metaTags(path), '<meta name="robots" content="noindex,nofollow">');
    assert.equal(getPage(path), null);
  }

  const sitemap = sitemapXml();
  for (const path of publicPagePaths.filter((path) => pages[path].robots !== 'noindex,follow')) {
    assert.ok(sitemap.includes(`https://the11.cafe${path}`));
  }
  for (const path of ['/login', '/dashboard', '/menu']) assert.ok(!sitemap.includes(path));
  assert.match(robotsTxt(), /Disallow: \/api\//);
  assert.match(robotsTxt(), /Sitemap: https:\/\/the11\.cafe\/sitemap\.xml/);
});
