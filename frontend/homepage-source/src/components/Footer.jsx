import { useRef } from "react";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import {
  Phone,
  MapPin,
  ArrowUpRight,
  ArrowUp,
  Coffee,
  Leaf,
  Heart,
} from "lucide-react";

import "../styles/Footer.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

// ==========================================
// QUICK LINKS
// ==========================================

const quickLinks = [

  {
    name: "Home",
    link: "#home",
  },

  {
    name: "Our Menu",
    link: "#menu",
  },

  {
    name: "About Us",
    link: "#about",
  },

  {
    name: "Gallery",
    link: "#gallery",
  },

  {
    name: "Guest Reviews",
    link: "#reviews",
  },

  {
    name: "Contact Us",
    link: "#contact",
  },

];

// ==========================================
// FOOD SECTION LINKS
// ==========================================

const foodLinks = [

  {
    name: "Tandoori Chai",
    link: "#home",
  },

  {
    name: "Cold Coffee",
    link: "#coffee",
  },

  {
    name: "Cheese Burger",
    link: "#burger",
  },

  {
    name: "Special Pizza",
    link: "#pizza",
  },

  {
    name: "Full Menu",
    link: "#menu",
  },

];

// ==========================================
// CAFE DETAILS
// ==========================================

const cafeDetails = {

  name: "The Eleven 11 Cafe",

  phone: "+919256468048",

  displayPhone: "+91 92564 68048",

  location:
    "https://maps.app.goo.gl/zzc7hzg2JUAznaf96",

};

// ==========================================
// FOOTER COMPONENT
// ==========================================

function Footer() {

  const footerRef = useRef(null);

  const currentYear =
    new Date().getFullYear();

  // ========================================
  // GSAP FOOTER ANIMATIONS
  // ========================================

  useGSAP(
    () => {

      const mm = gsap.matchMedia();

      mm.add(
        "(prefers-reduced-motion: no-preference)",
        () => {

          const timeline = gsap.timeline({

            scrollTrigger: {

              trigger: footerRef.current,

              start: "top 90%",

              once: true,

            },

          });

          // Top Heading Animation

          timeline.from(
            ".footer-top-content",
            {
              y: 50,

              opacity: 0,

              duration: 0.9,

              ease: "power3.out",
            }
          );

          // Back To Top Button

          timeline.from(
            ".footer-back-top",
            {
              scale: 0,

              rotation: -90,

              opacity: 0,

              duration: 0.8,

              ease: "back.out(1.7)",
            },
            "-=0.6"
          );

          // Footer Columns

          timeline.from(
            ".footer-column",
            {
              y: 45,

              opacity: 0,

              stagger: 0.15,

              duration: 0.8,

              ease: "power3.out",
            },
            "-=0.5"
          );

          // Bottom Area

          timeline.from(
            ".footer-bottom",
            {
              y: 25,

              opacity: 0,

              duration: 0.7,

              ease: "power3.out",
            },
            "-=0.3"
          );

          // Background Typography

          gsap.fromTo(
            ".footer-background-text",

            {
              xPercent: -3,
            },

            {
              xPercent: 3,

              ease: "none",

              scrollTrigger: {

                trigger: footerRef.current,

                start: "top bottom",

                end: "bottom bottom",

                scrub: 1.5,

              },
            }
          );

          // Floating Decorations

          gsap.utils
            .toArray(".footer-decoration")
            .forEach((element, index) => {

              gsap.to(element, {

                y: index % 2 === 0 ? -18 : 18,

                rotation:
                  index % 2 === 0 ? 15 : -15,

                duration: 3 + index,

                repeat: -1,

                yoyo: true,

                ease: "sine.inOut",

              });

            });

        }
      );

      return () => mm.revert();

    },
    {
      scope: footerRef,
    }
  );

  // ========================================
  // FOOTER JSX
  // ========================================

  return (

    <footer
      className="footer"
      id="footer"
      ref={footerRef}
    >

      {/* ====================================
          BACKGROUND DESIGN
      ==================================== */}

      <div
        className="footer-background-text"
        aria-hidden="true"
      >
        ELEVEN
      </div>

      <div className="footer-bg-circle">
      </div>

      {/* Decorative Elements */}

      <div
        className="footer-decoration footer-leaf-one"
        aria-hidden="true"
      >

        <Leaf
          size={95}
          strokeWidth={1}
        />

      </div>

      <div
        className="footer-decoration footer-leaf-two"
        aria-hidden="true"
      >

        <Leaf
          size={65}
          strokeWidth={1}
        />

      </div>

      <div
        className="footer-decoration footer-coffee-icon"
        aria-hidden="true"
      >

        <Coffee
          size={100}
          strokeWidth={1}
        />

      </div>

      {/* ====================================
          FOOTER CONTAINER
      ==================================== */}

      <div className="footer-container">

        {/* ==================================
            FOOTER TOP
        ================================== */}

        <div className="footer-top">

          <div className="footer-top-content">

            <span className="footer-top-label">

              THE ELEVEN 11 CAFE

            </span>

            <h2 className="footer-heading">

              Sip. Bite.{" "}

              <span>Repeat.</span>

            </h2>

          </div>

          {/* Back To Top */}

          <a
            href="#home"
            className="footer-back-top"
            aria-label="Back to top"
            title="Back to top"
          >

            <div className="footer-back-icon">

              <ArrowUp
                size={30}
                strokeWidth={1.6}
              />

            </div>

            <span>Back to Top</span>

          </a>

        </div>

        {/* Divider */}

        <div className="footer-divider"></div>

        {/* ==================================
            FOOTER MAIN GRID
        ================================== */}

        <div className="footer-grid">

          {/* ================================
              COLUMN 1 - BRAND
          ================================ */}

          <div className="footer-column footer-brand">

            <a
              href="#home"
              className="footer-logo"
              aria-label="The Eleven 11 Cafe Home"
            >

              <div className="footer-logo-icon">

                <span>11</span>

                <div className="footer-logo-dot">
                </div>

              </div>

              <div className="footer-logo-content">

                <h3>The Eleven</h3>

                <span>11 CAFE</span>

              </div>

            </a>

            <p className="footer-description">

              From a comforting cup of chai
              to a delicious slice of pizza,
              discover your favourite flavours
              at The Eleven 11 Cafe.

            </p>

            <a
              href="#menu"
              className="footer-explore-btn"
            >

              Explore Our Menu

              <ArrowUpRight size={18} />

            </a>

          </div>

          {/* ================================
              COLUMN 2 - QUICK LINKS
          ================================ */}

          <div className="footer-column">

            <h3 className="footer-column-title">

              Quick Links

            </h3>

            <nav aria-label="Footer navigation">

              <ul className="footer-links">

                {quickLinks.map((item) => (

                  <li key={item.name}>

                    <a
                      href={item.link}
                      className="footer-link"
                    >

                      <span className="footer-link-dot">
                      </span>

                      {item.name}

                    </a>

                  </li>

                ))}

              </ul>

            </nav>

          </div>

          {/* ================================
              COLUMN 3 - FOOD LINKS
          ================================ */}

          <div className="footer-column">

            <h3 className="footer-column-title">

              Our Menu

            </h3>

            <nav aria-label="Featured food sections">

              <ul className="footer-links">

                {foodLinks.map((item) => (

                  <li key={item.name}>

                    <a
                      href={item.link}
                      className="footer-link"
                    >

                      <span className="footer-link-dot">
                      </span>

                      {item.name}

                    </a>

                  </li>

                ))}

              </ul>

            </nav>

          </div>

          {/* ================================
              COLUMN 4 - CONTACT
          ================================ */}

          <div
            className="footer-column footer-contact"
          >

            <h3 className="footer-column-title">

              Get In Touch

            </h3>

            {/* Phone Number */}

            <a
              href={`tel:${cafeDetails.phone}`}
              className="footer-contact-item"
            >

              <div className="footer-contact-icon">

                <Phone
                  size={20}
                  strokeWidth={1.6}
                />

              </div>

              <div className="footer-contact-info">

                <span>Call Us</span>

                <strong>

                  {cafeDetails.displayPhone}

                </strong>

              </div>

            </a>

            {/* Location */}

            <a
              href={cafeDetails.location}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-contact-item"
            >

              <div className="footer-contact-icon">

                <MapPin
                  size={20}
                  strokeWidth={1.6}
                />

              </div>

              <div className="footer-contact-info">

                <span>Visit Us</span>

                <strong>

                  {cafeDetails.name}

                </strong>

              </div>

            </a>

            {/* Google Maps */}

            <a
              href={cafeDetails.location}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-direction-btn"
            >

              Get Directions

              <ArrowUpRight size={18} />

            </a>

          </div>

        </div>

        {/* ==================================
            FOOTER DIVIDER
        ================================== */}

        <div className="footer-divider"></div>

        {/* ==================================
            FOOTER BOTTOM
        ================================== */}

        <div className="footer-bottom">

          {/* Copyright */}

          <p className="footer-copyright">

            © {currentYear} The Eleven 11 Cafe.
            All Rights Reserved.

          </p>

          {/* Tagline */}

          <div className="footer-credit">

            <span>Made with</span>

            <Heart
              size={16}
              fill="currentColor"
              className="footer-heart"
            />

            <span>for food lovers.</span>

          </div>

        </div>

        <div className="footer-developer-credit">
          <span>Developed by</span>
          <a href="tel:7357548523">7357548523</a>
        </div>

      </div>

    </footer>

  );

}

export default Footer;