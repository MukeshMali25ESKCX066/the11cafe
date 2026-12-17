import React, { useEffect, useRef, useState } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./HomePage.css";

gsap.registerPlugin(ScrollTrigger);

const ADDRESS = "RH-11, Opp. Ryan International School, Ramchandrapura Chauraha, Vidhani, Jaipur, Rajasthan 302022";
const MAPS_URL = "https://www.google.com/maps/search/?api=1&query=26.7755065%2C75.8672684";
const MAP_EMBED = "https://maps.google.com/maps?q=26.7755065,75.8672684&z=17&output=embed";
const apiBaseUrl = (import.meta.env.VITE_API_URL || "/api").replace(/\/+$/, "");
const apiOrigin = apiBaseUrl.startsWith("http") ? new URL(apiBaseUrl).origin : "";
const assetUrl = url => url?.startsWith("/uploads/") && apiOrigin ? `${apiOrigin}${url}` : url;
const categoryImage = category => {
  const name = String(category || "").toLowerCase();
  if (name.includes("burger")) return "/images/burgers.jpg";
  if (name.includes("pizza")) return "/images/pizza.jpg";
  if (name.includes("shake")) return "/images/shakes.jpg";
  if (name.includes("coffee") || name.includes("drink") || name.includes("beverage")) return "/images/coffee.jpg";
  if (name.includes("snack") || name.includes("fries")) return "/images/snacks.jpg";
  if (name.includes("dessert") || name.includes("sweet")) return "/images/desserts.jpg";
  return "/images/food-poster.jpg";
};
const categorySlug = category => String(category || "other").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "other";
const menuPrice = price => `₹${Number(price || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function Reveal({ children, className = "", delay = 0 }) {
  return <motion.div className={className} initial={{ opacity: 0, y: 38 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .16 }} transition={{ duration: .75, delay, ease: [.2,.8,.2,1] }}>{children}</motion.div>;
}

function MapJourney() {
  const [showMap, setShowMap] = useState(false);
  const globeRef = useRef(null);
  useEffect(() => {
    const tl = gsap.timeline({ scrollTrigger: { trigger: ".eh-map-section", start: "top 72%", once: true }, onComplete: () => setShowMap(true) });
    tl.fromTo(globeRef.current, { scale: .18, rotation: -18, opacity: 0 }, { scale: 1, rotation: 0, opacity: 1, duration: 1.2, ease: "power3.out" })
      .to(globeRef.current, { scale: 7.5, opacity: 0, duration: 1.4, ease: "power3.inOut" });
    return () => tl.kill();
  }, []);
  return (
    <section className="eh-map-section" id="location">
      <div className="eh-map-heading"><p className="eh-kicker">FIND YOUR WAY TO GOOD MOOD</p><h2>Come find <em>your corner.</em></h2><p>We're right here in Vidhani, Jaipur. Your table is waiting.</p></div>
      <div className="eh-map-stage">
        <iframe title="The Elevene 11 Cafe Google Map" src={MAP_EMBED} loading="lazy" referrerPolicy="no-referrer-when-downgrade" allowFullScreen />
        {!showMap && <div className="eh-map-journey">
          <div className="eh-starfield" />
          <div className="eh-globe" ref={globeRef}><div className="eh-globe-grid" /><span>EARTH</span><i>✦</i></div>
          <div className="eh-map-journey-copy"><span>YOUR DESTINATION</span><strong>JAIPUR, INDIA</strong><small>Zooming into The Elevene 11 Cafe</small></div>
        </div>}
        <div className="eh-map-label"><span className="eh-map-pin">⌖</span><div><b>The Elevene 11 Cafe</b><small>Vidhani, Jaipur</small></div></div>
      </div>
      <div className="eh-address-row">
        <div><span className="eh-kicker">VISIT OUR CAFE</span><p>{ADDRESS}</p></div>
        <a className="eh-button eh-gold-btn" href={MAPS_URL} target="_blank" rel="noreferrer">Get Directions ↗</a>
      </div>
    </section>
  );
}

export default function HomePage() {
  const pageRef = useRef(null);
  const [menuItems, setMenuItems] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState("");
  const { scrollYProgress } = useScroll();
  const heroY = useTransform(scrollYProgress, [0, .25], ["0%", "13%"]);

  useEffect(() => {
    let active = true;
    async function loadMenu() {
      try {
        const response = await fetch(`${apiBaseUrl}/public/menu`, { cache: "no-store" });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error || `Menu request failed (${response.status})`);
        if (!Array.isArray(data)) throw new Error("The menu response was invalid.");
        if (active) {
          setMenuItems(data);
          setMenuError("");
        }
      } catch (error) {
        if (active) setMenuError(error instanceof Error ? error.message : "Could not load the menu.");
      } finally {
        if (active) setMenuLoading(false);
      }
    }
    loadMenu();
    const timer = window.setInterval(loadMenu, 30000);
    window.addEventListener("focus", loadMenu);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", loadMenu);
    };
  }, []);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.utils.toArray(".eh-gsap").forEach(el => gsap.fromTo(el, { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: .9, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 86%", once: true } }));
      gsap.to(".eh-leaf", { y: -22, rotation: 10, duration: 3.2, yoyo: true, repeat: -1, ease: "sine.inOut", stagger: .4 });
    }, pageRef);
    return () => ctx.revert();
  }, []);

  const menuGroups = Object.entries(menuItems.reduce((groups, item) => {
    const category = item.category || "Other";
    if (!groups[category]) groups[category] = [];
    groups[category].push(item);
    return groups;
  }, {}));

  return <main className="elevene-site" ref={pageRef}>
    <header className="eh-topbar">
      <a className="eh-logo" href="#home"><img src="/images/cafe-logo.png" alt="The Elevene 11 Cafe logo"/><span>The Elevene 11 <i>Cafe</i><small>GOOD FOOD • GOOD MOOD</small></span></a>
      <nav><a href="#home">Home</a><a href="#menu">Menu⌄</a><a href="#about">About</a><a href="#gallery">Gallery</a><a href="#location">Location</a><a href="#contact">Contact</a></nav>
      <a className="eh-nav-order" href="#full-menu">Explore Menu ↗</a>
    </header>

    <section className="eh-hero" id="home">
      <motion.div className="eh-hero-art" style={{ y: heroY }}>
        <img src="/images/hero-header.jpg" alt="The Elevene 11 Cafe — Good Food Good Mood"/>
        <a className="eh-hero-order-link" href="#full-menu" aria-label="Order now: view the full menu">Order Now →</a>
      </motion.div>
    </section>

    <div className="eh-perks"><span>✦ Fresh & Tasty</span><i/><span>☕ Great Ambience</span><i/><span>⚡ Fast Service</span><i/><span>♡ Happy Customers</span></div>

    <section className="eh-section eh-menu-section" id="menu">
      <Reveal className="eh-section-title"><p className="eh-kicker">A TASTE FOR EVERY MOOD</p><h2>Explore our <em>menu.</em></h2><p>Find your favourite, made fresh and served with a smile.</p></Reveal>
      {menuLoading ? <p className="eh-menu-state" role="status">Loading menu categories…</p> : menuError ? <p className="eh-menu-state eh-menu-error" role="alert">Menu unavailable: {menuError}</p> : menuGroups.length ? <div className="eh-category-grid">{menuGroups.map(([name, items], i) => <Reveal delay={i*.06} key={name}><a className="eh-category-card" href={`#menu-category-${categorySlug(name)}`}><img src={categoryImage(name)} alt=""/><div><b>{name}</b><small>{items.length} {items.length === 1 ? "menu item" : "menu items"}</small><span>↗</span></div></a></Reveal>)}</div> : <p className="eh-menu-state">The menu is being updated. Please check back soon.</p>}
      <div className="eh-center"><a className="eh-button eh-dark-btn" href="#full-menu">View Full Menu ↗</a></div>
    </section>

    <section className="eh-section eh-live-menu" id="full-menu">
      <Reveal className="eh-section-title"><p className="eh-kicker">FRESH FROM OUR KITCHEN</p><h2>The full <em>menu.</em></h2><p>Menu and prices are updated from the cafe dashboard.</p></Reveal>
      {menuLoading ? <p className="eh-menu-state" role="status">Loading menu…</p> : menuError ? <p className="eh-menu-state eh-menu-error" role="alert">Menu unavailable: {menuError}</p> : menuGroups.length ? <div className="eh-live-menu-groups">{menuGroups.map(([name, items]) => <section className="eh-live-menu-group" id={`menu-category-${categorySlug(name)}`} key={name}>
        <div className="eh-live-menu-heading"><h3>{name}</h3><span>{items.length} {items.length === 1 ? "item" : "items"}</span></div>
        <div className="eh-live-menu-grid">{items.map(item => <article className="eh-live-menu-card" key={item.id}>
          <img src={assetUrl(item.image_url) || categoryImage(name)} alt={item.name} loading="lazy"/>
          <div><h4>{item.name}</h4>{item.description && <p>{item.description}</p>}<strong>{menuPrice(item.price)}</strong></div>
        </article>)}</div>
      </section>)}</div> : <p className="eh-menu-state">No menu items are currently available.</p>}
    </section>

    <section className="eh-about" id="about">
      <div className="eh-about-copy eh-gsap"><p className="eh-kicker">MORE THAN JUST A CAFE</p><h2>Eat. Drink.<br/><em>Be happy.</em></h2><p>We're a mood, a vibe and a place where good food brings people together. Enjoy delicious bites, refreshing drinks and unforgettable moments at The Elevene 11 Cafe.</p><a className="eh-button eh-gold-btn" href="#location">Visit Us ↗</a></div>
      <div className="eh-about-photo"><img src="/images/chai-brownie-cafe.png" alt="Coffee and chocolate brownie in a warm cafe"/><span className="eh-leaf">✦</span></div>
    </section>

    <section className="eh-section eh-popular">
      <Reveal className="eh-section-title"><p className="eh-kicker">FROM THE LIVE MENU</p><h2>On the <em>menu.</em></h2><p>Current items and prices from the cafe dashboard.</p></Reveal>
      {menuLoading ? <p className="eh-menu-state" role="status">Loading menu items…</p> : menuError ? <p className="eh-menu-state eh-menu-error" role="alert">Menu unavailable: {menuError}</p> : menuItems.length ? <div className="eh-popular-grid">{menuItems.slice(0, 6).map((item, i) => <Reveal delay={i*.05} key={item.id}><article className="eh-food-card"><div><img src={assetUrl(item.image_url) || categoryImage(item.category)} alt={item.name} loading="lazy"/></div><h3>{item.name}</h3><b>{menuPrice(item.price)}</b></article></Reveal>)}</div> : <p className="eh-menu-state">Menu items will appear here when they are available.</p>}
    </section>

    <section className="eh-gallery" id="gallery">
      <div className="eh-gallery-title"><p className="eh-kicker">A LITTLE LOOK INSIDE</p><h2>Moments worth <em>savouring.</em></h2></div>
      <div className="eh-gallery-grid"><img src="/images/coffee-poster.jpg" alt="Coffee moment"/><img src="/images/burgers.jpg" alt="Cafe burger"/><img src="/images/pizza.jpg" alt="Fresh pizza"/><img src="/images/desserts.jpg" alt="Dessert"/></div>
    </section>

    <section className="eh-video-band">
      <video autoPlay muted loop playsInline poster="/images/coffee-poster.jpg"><source src="/videos/coffee-pour.mp4" type="video/mp4"/></video>
      <div><p className="eh-kicker">GOOD FOOD • GOOD MOOD</p><h2>Make today a<br/><em>little more delicious.</em></h2><a className="eh-button eh-gold-btn" href="#full-menu">Explore Menu ↗</a></div>
    </section>

    <MapJourney/>

    <section className="eh-contact" id="contact">
      <div><p className="eh-kicker">WE'LL BE HAPPY TO SEE YOU</p><h2>See you <em>soon.</em></h2><p className="eh-contact-address">{ADDRESS}</p><a href={MAPS_URL} target="_blank" rel="noreferrer">Open in Google Maps ↗</a></div>
      <div className="eh-contact-cards">
        <a href="tel:9256468048"><small>CAFE OWNER</small><b>+91 9256468048</b><span>Call the cafe owner ↗</span></a>
        <a href="tel:7357548523"><small>WEBSITE & SOFTWARE</small><b>+91 7357548523</b><span>Website / software enquiries ↗</span></a>
      </div>
    </section>

    <footer className="eh-footer">
      <div className="eh-footer-main"><a className="eh-logo" href="#home"><img src="/images/cafe-logo.png" alt="The Elevene 11 Cafe logo"/><span>The Elevene 11 <i>Cafe</i><small>GOOD FOOD • GOOD MOOD</small></span></a><p>{ADDRESS}</p><div className="eh-footer-phones"><a href="tel:9256468048">Owner: 9256468048</a><a href="tel:7357548523">Website & Software: 7357548523</a></div></div>
      <div className="eh-footer-bottom"><span>© {new Date().getFullYear()} The Elevene 11 Cafe. All rights reserved.</span><span>Built with ♥ for good food & good mood.</span></div>
    </footer>
    <a className="eh-whatsapp-button" href="https://wa.me/919256468048" target="_blank" rel="noopener noreferrer" aria-label="Chat with the cafe owner on WhatsApp">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20.5 11.5a8.5 8.5 0 0 1-12.4 7.6L3 20l.9-4.9a8.5 8.5 0 1 1 16.6-3.6Z"/>
        <path d="M8.8 8.2c.2-.5.4-.5.7-.5h.5c.2 0 .4.1.5.4l.7 1.7c.1.2.1.4 0 .6l-.5.7c-.2.2-.2.3-.1.5.1.2.6.9 1.3 1.5.9.8 1.6 1.1 1.8 1.2.2.1.4.1.5-.1l.7-.8c.2-.2.4-.2.6-.1l1.6.8c.2.1.4.2.4.4 0 .2-.1 1-.7 1.4-.5.5-1.2.6-1.7.5-.5-.1-1.2-.3-2.1-.7-1.5-.7-2.6-1.7-3.5-2.8-.9-1.1-1.4-2.1-1.5-2.9-.1-.7.1-1.4.4-1.8Z"/>
      </svg>
      <span>WhatsApp</span>
    </a>
  </main>;
}
