const SITE_URL = 'https://the11.cafe';
const SITE_NAME = 'The Elevene 11 Cafe';
const SOCIAL_IMAGE = `${SITE_URL}/og-image.jpg`;

export const pages = Object.freeze({
  '/': {
    title: 'The Elevene 11 Cafe | Order Online',
    description: 'Discover The Elevene 11 Cafe. Explore our delicious menu, scan your table QR, order your favourites and enjoy a seamless dining experience.',
  },
  '/order': {
    title: 'Menu | The Elevene 11 Cafe',
    description: 'Browse coffee, sandwiches, snacks and more at The Elevene 11 Cafe. Scan, order and enjoy.',
    section: 'menu',
  },
  '/about': {
    title: 'About Us | The Elevene 11 Cafe',
    description: 'Our story, our food and our cozy ambience. Good Food, Good Mood at The Elevene 11 Cafe.',
    section: 'about',
  },
  '/contact': {
    title: 'Contact | The Elevene 11 Cafe',
    description: 'Find The Elevene 11 Cafe, get in touch, and plan your visit.',
    section: 'contact',
  },
  '/contact-us': {
    title: 'Contact Us | The Elevene 11 Cafe',
    description: 'Contact The Elevene 11 Cafe for order support, payment questions, menu enquiries and customer feedback.',
    section: 'contact-us',
  },
  '/offers': {
    title: 'Offers | The Elevene 11 Cafe',
    description: 'Latest deals and offers at The Elevene 11 Cafe. Great coffee and food for less.',
    section: 'menu',
  },
  '/privacy-policy': {
    title: 'Privacy Policy | The Elevene 11 Cafe',
    description: 'Learn how The Elevene 11 Cafe collects, uses, stores and protects customer information.',
    section: 'privacy-policy',
    robots: 'noindex,follow',
  },
  '/terms-and-conditions': {
    title: 'Terms & Conditions | The Elevene 11 Cafe',
    description: 'Read the terms for using The Elevene 11 Cafe website, menu, ordering and payment services.',
    section: 'terms-and-conditions',
    robots: 'noindex,follow',
  },
  '/disclaimer': {
    title: 'Disclaimer | The Elevene 11 Cafe',
    description: 'Important information about menu images, availability, allergens, prices, payments and website services.',
    section: 'disclaimer',
    robots: 'noindex,follow',
  },
  '/cancellation-and-refund-policy': {
    title: 'Cancellation & Refund Policy | The Elevene 11 Cafe',
    description: 'Review The Elevene 11 Cafe order cancellation, payment review and refund guidance.',
    section: 'cancellation-and-refund-policy',
    robots: 'noindex,follow',
  },
  '/cookie-policy': {
    title: 'Cookie Policy | The Elevene 11 Cafe',
    description: 'Find out how The Elevene 11 Cafe uses cookies and similar technologies on its website.',
    section: 'cookie-policy',
    robots: 'noindex,follow',
  },
});

export const publicPagePaths = Object.freeze(Object.keys(pages));

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

export function normalizePath(path) {
  const rawPath = String(path || '/').split(/[?#]/, 1)[0];
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    decodedPath = rawPath;
  }
  const normalized = `/${decodedPath.split('/').filter(Boolean).join('/')}`;
  return normalized === '/' ? normalized : normalized.replace(/\/+$/, '');
}

export function getPage(path) {
  return pages[normalizePath(path)] || null;
}

export function metaTags(path) {
  const page = getPage(path);
  if (!page) return '<meta name="robots" content="noindex,nofollow">';

  const canonical = `${SITE_URL}${normalizePath(path)}`;
  const values = {
    title: page.title,
    description: page.description,
    robots: page.robots || 'index,follow,max-image-preview:large',
    canonical,
    image: SOCIAL_IMAGE,
    imageAlt: `${SITE_NAME} social preview`,
  };
  const tag = (name, value, property = false) => (
    `<meta ${property ? 'property' : 'name'}="${name}" content="${escapeHtml(value)}">`
  );

  return [
    `<title>${escapeHtml(values.title)}</title>`,
    tag('description', values.description),
    tag('robots', values.robots),
    tag('theme-color', '#0f5c4d'),
    `<link rel="canonical" href="${escapeHtml(values.canonical)}">`,
    '<link rel="icon" href="https://the11.cafe/favicon.ico" sizes="any">',
    '<link rel="icon" type="image/png" sizes="32x32" href="https://the11.cafe/favicon-32.png">',
    '<link rel="apple-touch-icon" href="https://the11.cafe/apple-touch-icon.png">',
    tag('og:type', 'website', true),
    tag('og:site_name', SITE_NAME, true),
    tag('og:locale', 'en_IN', true),
    tag('og:title', values.title, true),
    tag('og:description', values.description, true),
    tag('og:url', values.canonical, true),
    tag('og:image', values.image, true),
    tag('og:image:secure_url', values.image, true),
    tag('og:image:type', 'image/jpeg', true),
    tag('og:image:width', '1200', true),
    tag('og:image:height', '630', true),
    tag('og:image:alt', values.imageAlt, true),
    tag('twitter:card', 'summary_large_image'),
    tag('twitter:title', values.title),
    tag('twitter:description', values.description),
    tag('twitter:image', values.image),
  ].join('\n');
}

export function robotsTxt() {
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /dashboard',
    'Disallow: /api/',
    'Disallow: /login',
    'Disallow: /menu',
    'Disallow: /tables',
    'Disallow: /orders',
    'Disallow: /analytics',
    'Disallow: /billing',
    'Disallow: /customers',
    'Disallow: /users',
    'Disallow: /settings',
    'Disallow: /security',
    'Disallow: /customer/',
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    '',
  ].join('\n');
}

export function sitemapXml() {
  const urls = publicPagePaths.filter((path) => pages[path].robots !== 'noindex,follow').map((path) => (
    `  <url><loc>${escapeHtml(`${SITE_URL}${path}`)}</loc></url>`
  ));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}
