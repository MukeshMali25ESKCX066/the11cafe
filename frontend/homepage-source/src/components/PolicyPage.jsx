import "../styles/PolicyPage.css";

const updatedOn = "22 December 2026";

const pages = {
  "privacy-policy": {
    title: "Privacy Policy",
    intro: "The Elevene 11 Cafe respects your privacy and is committed to protecting the personal information you share while using our website, browsing our menu or placing an order.",
    sections: [
      {
        title: "1. Introduction",
        paragraphs: [
          "This Privacy Policy explains how we collect, use, store and protect your information.",
        ],
      },
      {
        title: "2. Information We Collect",
        paragraphs: ["Depending on how you use our website, we may collect:"],
        items: [
          "Customer name and mobile number.",
          "Table and order details, including items ordered and transaction information.",
          "Payment confirmation details.",
          "Customer feedback and survey responses.",
          "Information collected through cookies and website technologies.",
        ],
        after: "We only request information relevant to providing our services.",
      },
      {
        title: "3. How We Use Your Information",
        items: [
          "Process and manage food orders.",
          "Identify your table and active ordering session.",
          "Provide order status and preparation updates.",
          "Generate bills and payment records.",
          "Maintain customer accounts and approved credit records, where applicable.",
          "Respond to customer support requests.",
          "Improve our menu, services and customer experience.",
          "Prevent fraud and unauthorized activity.",
        ],
      },
      {
        title: "4. Payment Information",
        paragraphs: [
          "Payments may be made through the payment methods displayed at checkout.",
          "We do not claim to store complete card or banking credentials. Payment information is handled through the applicable payment provider or verification process.",
          "Customers should never share their UPI PIN, OTP or banking password with anyone claiming to represent the cafe.",
        ],
      },
      {
        title: "5. Sharing of Information",
        paragraphs: [
          "We do not sell customers' personal information. Information may be shared with authorized service providers when necessary to operate our website, process payments, provide hosting, maintain records or comply with legal obligations.",
        ],
      },
      {
        title: "6. Data Security",
        paragraphs: [
          "We use reasonable technical and organizational measures to protect customer information against unauthorized access, alteration, disclosure or loss. However, no online system can guarantee absolute security.",
        ],
      },
      {
        title: "7. Data Retention",
        paragraphs: [
          "We retain information for as long as necessary for order processing, accounting, customer support, business records and applicable legal requirements.",
        ],
      },
      {
        title: "8. Cookies",
        paragraphs: [
          "Our website may use cookies and similar technologies to maintain sessions, remember preferences and improve functionality. You can manage cookies through your browser settings. Disabling certain cookies may affect website functionality.",
        ],
      },
      {
        title: "9. Your Privacy Rights",
        paragraphs: [
          "Subject to applicable law, you may request access, correction or deletion of your personal information, or raise a privacy-related concern. Some information may need to be retained where required for legal, accounting or legitimate business purposes.",
        ],
      },
      {
        title: "10. Children's Privacy",
        paragraphs: [
          "Our website is not specifically directed at children. Children should use ordering and payment services with the involvement of a parent or guardian.",
        ],
      },
      {
        title: "11. Policy Updates",
        paragraphs: [
          "We may update this Privacy Policy when our services, technology or legal requirements change. The updated version will be published on this page.",
        ],
      },
      {
        title: "12. Contact Us",
        paragraphs: ["For privacy-related questions or requests, contact The Elevene 11 Cafe."],
        links: [
          { label: "+91 92564 68048", href: "tel:+919256468048" },
          { label: "https://the11.cafe/", href: "https://the11.cafe/" },
        ],
      },
    ],
  },
  "terms-and-conditions": {
    title: "Terms & Conditions",
    sections: [
      {
        title: "1. Acceptance of Terms",
        paragraphs: [
          "By accessing or using The Elevene 11 Cafe website, menu or online ordering system, you agree to these Terms & Conditions.",
        ],
      },
      {
        title: "2. Online Ordering",
        items: [
          "Customers can browse the available menu and place orders using the website.",
          "Orders are subject to product availability and cafe acceptance.",
          "An order request is not officially confirmed until the cafe completes the required order and payment confirmation process.",
          "Scanning a table QR code does not itself create an order or activate a confirmed table session.",
        ],
      },
      {
        title: "3. Prices and Menu",
        items: [
          "Prices are displayed in Indian Rupees (INR).",
          "Applicable taxes and charges will be displayed as part of the bill.",
          "Menu items, descriptions, prices and availability may change.",
          "The final applicable amount is the amount shown on the confirmed bill.",
        ],
      },
      {
        title: "4. Payments",
        paragraphs: [
          "Customers must follow the payment instructions displayed during checkout. An order may remain pending until the cafe confirms the applicable payment.",
          "Customers must not treat an uploaded screenshot or unverified transaction reference as proof of successful payment.",
        ],
      },
      {
        title: "5. Order Preparation and Delivery",
        paragraphs: [
          "Preparation times are estimates and may vary due to order volume, product availability or operational circumstances.",
          "Customers should follow the order status displayed on the website and contact cafe staff if assistance is required.",
        ],
      },
      {
        title: "6. Customer Responsibilities",
        items: [
          "Provide accurate ordering information.",
          "Use the correct table QR code.",
          "Avoid fraudulent or duplicate payment claims.",
          "Do not misuse the website or attempt unauthorized access.",
          "Treat cafe staff and other customers respectfully.",
        ],
      },
      {
        title: "7. Khata / Credit Facility",
        paragraphs: [
          "Any customer credit or Khata facility is subject to explicit cafe approval. A credit entry is not automatically created merely by placing an order. Approved credit transactions and outstanding amounts are recorded in the cafe's customer ledger. Customers are responsible for settling valid outstanding balances.",
        ],
      },
      {
        title: "8. Intellectual Property",
        paragraphs: [
          "The Elevene 11 Cafe name, logo, branding, website design, content and original materials may not be copied or commercially reused without permission.",
        ],
      },
      {
        title: "9. Service Availability",
        paragraphs: [
          "We aim to keep the website and ordering system available. However, maintenance, connectivity issues or technical failures may temporarily affect access.",
        ],
      },
      {
        title: "10. Limitation of Liability",
        paragraphs: [
          "To the extent permitted by applicable law, the cafe is not responsible for indirect losses arising from temporary website interruptions, third-party service failures or inaccurate information supplied by customers.",
          "Nothing in these terms excludes liability that cannot legally be excluded.",
        ],
      },
      {
        title: "11. Changes to Terms",
        paragraphs: [
          "We may update these Terms & Conditions. Updated terms will be published on this page.",
        ],
      },
      {
        title: "12. Contact",
        paragraphs: ["The Elevene 11 Cafe"],
        links: [
          { label: "+91 92564 68048", href: "tel:+919256468048" },
          { label: "https://the11.cafe/", href: "https://the11.cafe/" },
        ],
      },
    ],
  },
  disclaimer: {
    title: "Disclaimer",
    intro: "The information displayed on this website is provided for general customer information and online ordering purposes.",
    sections: [
      {
        title: "1. General Information",
        paragraphs: [
          "We make reasonable efforts to keep website information accurate and updated, but errors or temporary inconsistencies may occur.",
        ],
      },
      {
        title: "2. Menu Images and Descriptions",
        paragraphs: [
          "Food and beverage images are illustrative. Actual presentation, ingredients, portion sizes and appearance may vary.",
          "Please contact cafe staff if you need clarification about any menu item.",
        ],
      },
      {
        title: "3. Product Availability",
        paragraphs: [
          "Menu items may become unavailable due to stock, ingredients or operational conditions. Displaying an item online does not guarantee its availability at the time of ordering.",
        ],
      },
      {
        title: "4. Allergens and Dietary Requirements",
        paragraphs: [
          "Customers with allergies or specific dietary requirements should contact cafe staff before placing an order.",
          "We cannot guarantee the absence of cross-contamination unless specifically confirmed by the cafe.",
        ],
      },
      {
        title: "5. Pricing and Taxes",
        paragraphs: [
          "Displayed prices and applicable taxes are subject to the final bill generated by the cafe's billing system. Any applicable changes will be communicated through the ordering or billing process.",
        ],
      },
      {
        title: "6. Payment Verification",
        paragraphs: [
          "Payment screenshots, UTR numbers and transaction references may be used as supporting information during verification. They do not independently establish that payment has been successfully received.",
        ],
      },
      {
        title: "7. Third-Party Services",
        paragraphs: [
          "Our website may rely on third-party services such as hosting, payment providers, maps, analytics or social media platforms. Their services are governed by their respective policies.",
        ],
      },
      {
        title: "8. Technical Availability",
        paragraphs: [
          "We do not guarantee uninterrupted website access. Temporary downtime, maintenance or internet connectivity issues may affect ordering.",
        ],
      },
      {
        title: "9. Contact",
        paragraphs: ["For clarification about any information on this website, contact The Elevene 11 Cafe."],
        links: [{ label: "+91 92564 68048", href: "tel:+919256468048" }],
      },
    ],
  },
  "cancellation-and-refund-policy": {
    title: "Cancellation & Refund Policy",
    intro: "This policy explains how The Elevene 11 Cafe handles order cancellation requests and payment refunds.",
    sections: [
      {
        title: "1. Order Cancellation",
        paragraphs: [
          "Customers should contact cafe staff as soon as possible if they wish to cancel an order. Cancellation requests are subject to the order's current preparation and fulfilment status.",
        ],
      },
      {
        title: "2. Pending Orders",
        paragraphs: [
          "Orders that are still awaiting cafe confirmation may be rejected or cancelled by the cafe. If a payment has already been received for an order that is rejected or cancelled, the applicable amount will be reviewed for refund.",
        ],
      },
      {
        title: "3. Confirmed Orders",
        paragraphs: [
          "Once an order has been accepted or preparation has started, cancellation may not be possible. Please contact cafe staff for assistance.",
        ],
      },
      {
        title: "4. Refund Eligibility",
        paragraphs: ["Refunds may be considered in situations such as:"],
        items: [
          "Duplicate payment.",
          "Payment received for an order rejected by the cafe.",
          "An order cancelled by the cafe.",
          "Incorrect payment amount.",
          "A valid service or fulfilment issue confirmed by the cafe.",
        ],
      },
      {
        title: "5. Refund Processing",
        paragraphs: [
          "Approved refunds will be processed through the applicable payment method or another mutually agreed method.",
          "The time taken for the amount to appear in the customer's account may depend on the payment provider or bank.",
        ],
      },
      {
        title: "6. Cash Payments",
        paragraphs: [
          "For cash payments, any approved refund will be coordinated directly with cafe staff.",
        ],
      },
      {
        title: "7. KhataBook Transactions",
        paragraphs: [
          "Approved KhataBook credit entries and adjustments will be handled through the cafe's customer ledger. Any correction will be recorded transparently.",
        ],
      },
      {
        title: "8. How to Request Assistance",
        paragraphs: [
          "Please contact the cafe with your order number and relevant payment information.",
        ],
        links: [{ label: "+91 92564 68048", href: "tel:+919256468048" }],
      },
    ],
  },
  "cookie-policy": {
    title: "Cookie Policy",
    intro: "Our website may use cookies and similar technologies to improve functionality and customer experience.",
    sections: [
      {
        title: "1. What Are Cookies?",
        paragraphs: [
          "Cookies are small data files stored in your browser that help websites remember information about your visit.",
        ],
      },
      {
        title: "2. How We Use Cookies",
        paragraphs: ["Cookies and similar technologies may be used to:"],
        items: [
          "Maintain customer ordering sessions.",
          "Support secure login and authentication.",
          "Remember website preferences.",
          "Improve website performance.",
          "Understand website usage where analytics are enabled.",
        ],
      },
      {
        title: "3. Essential Cookies",
        paragraphs: [
          "Some cookies are necessary for core website functionality. Disabling them may prevent certain features, including ordering or session management, from working correctly.",
        ],
      },
      {
        title: "4. Third-Party Cookies",
        paragraphs: [
          "Third-party services integrated into our website may use their own cookies according to their respective privacy policies.",
        ],
      },
      {
        title: "5. Managing Cookies",
        paragraphs: [
          "You can manage or delete cookies through your browser settings.",
        ],
      },
      {
        title: "6. Policy Updates",
        paragraphs: [
          "We may update this Cookie Policy when our website functionality or cookie practices change.",
        ],
      },
      {
        title: "7. Contact",
        paragraphs: ["The Elevene 11 Cafe"],
        links: [
          { label: "+91 92564 68048", href: "tel:+919256468048" },
          { label: "https://the11.cafe/", href: "https://the11.cafe/" },
        ],
      },
    ],
  },
  "contact-us": {
    title: "Contact Us",
    eyebrow: "CUSTOMER SUPPORT",
    intro: "We are happy to help with your orders, menu enquiries, payment questions and feedback.",
    sections: [
      {
        title: "Owner Contact",
        paragraphs: ["Call The Elevene 11 Cafe for customer support."],
        links: [{ label: "+91 92564 68048", href: "tel:+919256468048" }],
      },
      {
        title: "Order Support",
        paragraphs: [
          "For order-related enquiries, please keep your order number available so our team can assist you efficiently.",
        ],
      },
      {
        title: "Payment Help",
        paragraphs: [
          "For payment disputes, please provide the relevant transaction reference and order details.",
        ],
      },
      {
        title: "Website",
        links: [{ label: "https://the11.cafe/", href: "https://the11.cafe/" }],
      },
    ],
  },
};

function PolicyPage({ slug }) {
  const page = pages[slug];

  if (!page) {
    return (
      <main className="policy-page">
        <h1>Page not found</h1>
        <a className="policy-home-link" href="/" target="_top">
          Return to The Elevene 11 Cafe
        </a>
      </main>
    );
  }

  return (
    <main className="policy-page">
      <a className="policy-home-link" href="/" target="_top">
        ← The Elevene 11 Cafe
      </a>
      <header className="policy-page-heading">
        <span className="policy-eyebrow">{page.eyebrow || "LEGAL & POLICIES"}</span>
        <h1>{page.title}</h1>
        {page.intro && <p className="policy-intro">{page.intro}</p>}
        {slug !== "contact-us" && (
          <p className="policy-updated">
            Last Updated: <time dateTime="2026-12-22">{updatedOn}</time>
          </p>
        )}
      </header>
      <div className="policy-content">
        {page.sections.map((section) => {
          const sectionId = `policy-${section.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
          return (
          <section key={section.title} aria-labelledby={sectionId}>
            <h2 id={sectionId}>{section.title}</h2>
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
            {section.items && (
              <ul>
                {section.items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            )}
            {section.after && <p>{section.after}</p>}
            {section.links?.map((link) => (
              <p key={link.href}>
                <a
                  href={link.href}
                  target={link.href.startsWith("http") ? "_top" : undefined}
                >
                  {link.label}
                </a>
              </p>
            ))}
          </section>
          );
        })}
      </div>
    </main>
  );
}

export default PolicyPage;
