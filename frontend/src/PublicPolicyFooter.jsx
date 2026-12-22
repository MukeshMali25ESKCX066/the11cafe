import { cafeContactDetails, publicFooterGroups } from './public-footer-data.js';

function PublicPolicyFooter() {
  const groups = [
    ['Quick Links', publicFooterGroups.quickLinks],
    ['Legal & Policies', publicFooterGroups.legalLinks],
    ['Customer Support', publicFooterGroups.supportLinks],
  ];

  return (
    <footer className="public-policy-footer">
      <div className="public-policy-footer-brand">
        <a href="/" aria-label="The Elevene 11 Cafe home">
          <img src="/logo.png" alt="" />
          <span>{cafeContactDetails.name}</span>
        </a>
        <span>Eat • Sip • Enjoy</span>
      </div>
      <div className="public-policy-footer-groups">
        {groups.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <h2>{title}</h2>
            <ul>
              {links.map((link) => (
                <li key={link.name}>
                  <a href={link.href}>{link.name}</a>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="public-policy-footer-bottom">
        <a href={`tel:${cafeContactDetails.phone}`}>{cafeContactDetails.displayPhone}</a>
        <p>© {new Date().getFullYear()} {cafeContactDetails.name}. All Rights Reserved.</p>
      </div>
    </footer>
  );
}

export default PublicPolicyFooter;
