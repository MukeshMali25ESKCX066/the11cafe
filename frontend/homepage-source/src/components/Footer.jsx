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
import { cafeContactDetails, publicFooterGroups } from "../../../src/public-footer-data.js";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const { quickLinks, legalLinks, supportLinks } = publicFooterGroups;
const cafeDetails = cafeContactDetails;

// ==========================================
// FOOTER COMPONENT
// ==========================================

function Footer() {

  const footerRef = useRef(null);
  const isPolicyPage = Boolean(
    new URLSearchParams(window.location.search).get("policy")
  );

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

              THE ELEVENE 11 CAFE · EAT · SIP · ENJOY

            </span>

            <h2 className="footer-heading">

              Sip. Bite.{" "}

              <span>Repeat.</span>

            </h2>

          </div>

          {/* Back To Top */}

          <a
            href={isPolicyPage ? "/" : "#home"}
            target={isPolicyPage ? "_top" : undefined}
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
              href={isPolicyPage ? "/" : "#home"}
              target={isPolicyPage ? "_top" : undefined}
              className="footer-logo"
              aria-label="The Elevene 11 Cafe Home"
            >

              <div className="footer-logo-icon">
                <img src="/logo.png" alt="" />
              </div>

              <div className="footer-logo-content">

                <h3>The Elevene</h3>

                <span>11 CAFE</span>

              </div>

            </a>

            <p className="footer-tagline">Eat • Sip • Enjoy</p>

            <p className="footer-description">

              From a comforting cup of chai
              to a delicious slice of pizza,
              discover your favourite flavours
              at The Elevene 11 Cafe.

            </p>

            <a
              href={isPolicyPage ? "/order" : "#menu"}
              target={isPolicyPage ? "_top" : undefined}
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
                      href={isPolicyPage ? item.href : item.anchor}
                      target={isPolicyPage ? "_top" : undefined}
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
              COLUMN 3 - LEGAL & POLICIES
          ================================ */}

          <div className="footer-column">

            <h3 className="footer-column-title">

              Legal & Policies

            </h3>

            <nav aria-label="Legal and policy pages">

              <ul className="footer-links">

                {legalLinks.map((item) => (

                  <li key={item.name}>

                    <a
                      href={item.href}
                      target="_top"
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
              COLUMN 4 - CUSTOMER SUPPORT
          ================================ */}

          <div
            className="footer-column footer-contact"
          >

            <h3 className="footer-column-title">

              Customer Support

            </h3>

            <nav aria-label="Customer support links">
              <ul className="footer-links">
                {supportLinks.map((item) => (
                  <li key={item.name}>
                    <a
                      href={item.href}
                      target={item.href.startsWith("/") ? "_top" : undefined}
                      className="footer-link"
                    >
                      <span className="footer-link-dot" />
                      {item.name}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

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

          © {currentYear} The Elevene 11 Cafe.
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