import React, { useEffect, useRef, useState } from "react";
import { motion, useScroll, useTransform } from "framer-motion";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import "./HomePage.css";

gsap.registerPlugin(ScrollTrigger);

const ADDRESS = "RH-11, Opp. Ryan International School, Ramchandrapura Chauraha, Vidhani, Jaipur, Rajasthan 302022";
const MAPS_URL = "https://www.google.com/maps/search/?api=1&query=26.7755065%2C75.8672684";
const MAP_EMBED = "https://maps.google.com/maps?q=26.7755065,75.8672684&z=17&output=embed";

const categories = [
  ["Burgers", "/images/burgers.jpg", "Freshly stacked favourites"],
  ["Pizzas", "/images/pizza.jpg", "Made for sharing"],
  ["Shakes", "/images/shakes.jpg", "Thick, chilled & delicious"],
  ["Coffee", "/images/coffee.jpg", "Your daily happy place"],
  ["Snacks", "/images/snacks.jpg", "Little bites, big joy"],
  ["Desserts", "/images/desserts.jpg", "A sweet ending"],
];

const popular = [
  ["Paneer Burger", "₹149", "/images/burgers.jpg"],
  ["Margherita Pizza", "₹249", "/images/pizza.jpg"],
  ["Chocolate Shake", "₹139", "/images/shakes.jpg"],
  ["Cold Coffee", "₹129", "/images/chai-brownie-cafe.png"],
  ["French Fries", "₹99", "/images/snacks.jpg"],
  ["Chocolate Cake", "₹149", "/images/desserts.jpg"],
];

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
  const { scrollYProgress } = useScroll();
  const heroY = useTransform(scrollYProgress, [0, .25], ["0%", "13%"]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.utils.toArray(".eh-gsap").forEach(el => gsap.fromTo(el, { y: 50, opacity: 0 }, { y: 0, opacity: 1, duration: .9, ease: "power3.out", scrollTrigger: { trigger: el, start: "top 86%", once: true } }));
      gsap.to(".eh-leaf", { y: -22, rotation: 10, duration: 3.2, yoyo: true, repeat: -1, ease: "sine.inOut", stagger: .4 });
    }, pageRef);
    return () => ctx.revert();
  }, []);

  return <main className="elevene-site" ref={pageRef}>
    <header className="eh-topbar">
      <a className="eh-logo" href="#home"><img src="/images/elevene11-logo.png" alt="The Elevene 11 Cafe logo"/><span>The Elevene 11 <i>Cafe</i><small>GOOD FOOD • GOOD MOOD</small></span></a>
      <nav><a href="#home">Home</a><a href="#menu">Menu⌄</a><a href="#about">About</a><a href="#gallery">Gallery</a><a href="#location">Location</a><a href="#contact">Contact</a></nav>
      <a className="eh-nav-order" href="#menu">Explore Menu ↗</a>
    </header>

    <section className="eh-hero" id="home">
      <motion.div className="eh-hero-art" style={{ y: heroY }}><img src="/images/hero-header.jpg" alt="The Elevene 11 Cafe — Good Food Good Mood"/></motion.div>
    </section>

    <div className="eh-perks"><span>✦ Fresh & Tasty</span><i/><span>☕ Great Ambience</span><i/><span>⚡ Fast Service</span><i/><span>♡ Happy Customers</span></div>

    <section className="eh-section eh-menu-section" id="menu">
      <Reveal className="eh-section-title"><p className="eh-kicker">A TASTE FOR EVERY MOOD</p><h2>Explore our <em>menu.</em></h2><p>Find your favourite, made fresh and served with a smile.</p></Reveal>
      <div className="eh-category-grid">{categories.map(([name, image, note], i) => <Reveal delay={i*.06} key={name}><a className="eh-category-card" href="#menu"><img src={image} alt={name}/><div><b>{name}</b><small>{note}</small><span>↗</span></div></a></Reveal>)}</div>
      <div className="eh-center"><a className="eh-button eh-dark-btn" href="#menu">View Full Menu ↗</a></div>
    </section>

    <section className="eh-about" id="about">
      <div className="eh-about-copy eh-gsap"><p className="eh-kicker">MORE THAN JUST A CAFE</p><h2>Eat. Drink.<br/><em>Be happy.</em></h2><p>We're a mood, a vibe and a place where good food brings people together. Enjoy delicious bites, refreshing drinks and unforgettable moments at The Elevene 11 Cafe.</p><a className="eh-button eh-gold-btn" href="#location">Visit Us ↗</a></div>
      <div className="eh-about-photo"><img src="/images/chai-brownie-cafe.png" alt="Coffee and chocolate brownie in a warm cafe"/><span className="eh-leaf">✦</span></div>
    </section>

    <section className="eh-section eh-popular">
      <Reveal className="eh-section-title"><p className="eh-kicker">CUSTOMER FAVOURITES</p><h2>Our popular <em>items.</em></h2><p>A few delicious reasons to come back again.</p></Reveal>
      <div className="eh-popular-grid">{popular.map(([name, price, image], i) => <Reveal delay={i*.05} key={name}><article className="eh-food-card"><div><img src={image} alt={name}/></div><h3>{name}</h3><b>{price}</b></article></Reveal>)}</div>
    </section>

    <section className="eh-gallery" id="gallery">
      <div className="eh-gallery-title"><p className="eh-kicker">A LITTLE LOOK INSIDE</p><h2>Moments worth <em>savouring.</em></h2></div>
      <div className="eh-gallery-grid"><img src="/images/coffee-poster.jpg" alt="Coffee moment"/><img src="/images/burgers.jpg" alt="Cafe burger"/><img src="/images/pizza.jpg" alt="Fresh pizza"/><img src="/images/desserts.jpg" alt="Dessert"/></div>
    </section>

    <section className="eh-video-band">
      <video autoPlay muted loop playsInline poster="/images/coffee-poster.jpg"><source src="/videos/coffee-pour.mp4" type="video/mp4"/></video>
      <div><p className="eh-kicker">GOOD FOOD • GOOD MOOD</p><h2>Make today a<br/><em>little more delicious.</em></h2><a className="eh-button eh-gold-btn" href="#menu">Explore Menu ↗</a></div>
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
      <div className="eh-footer-main"><a className="eh-logo" href="#home"><img src="/images/elevene11-logo.png" alt="Cafe logo"/><span>The Elevene 11 <i>Cafe</i><small>GOOD FOOD • GOOD MOOD</small></span></a><p>{ADDRESS}</p><div className="eh-footer-phones"><a href="tel:9256468048">Owner: 9256468048</a><a href="tel:7357548523">Website & Software: 7357548523</a></div></div>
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
