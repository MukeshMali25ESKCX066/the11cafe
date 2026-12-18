import {
  useState,
  useRef,
  useEffect,
} from "react";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import {
  Phone,
  MapPin,
  ArrowUpRight,
  Navigation,
  Copy,
  Check,
  Coffee,
  Leaf,
  UtensilsCrossed,
} from "lucide-react";

import "../styles/Contact.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

// ==========================================
// CAFE CONTACT DETAILS
// ==========================================

const cafeDetails = {

  name: "The Eleven 11 Cafe",

  phone: "+919256468048",

  displayPhone: "+91 92564 68048",

  location:
    "https://maps.app.goo.gl/zzc7hzg2JUAznaf96",

};

// ==========================================
// CONTACT COMPONENT
// ==========================================

function Contact() {

  const sectionRef = useRef(null);

  const timeoutRef = useRef(null);

  const [copyStatus, setCopyStatus] =
    useState("");

  // ========================================
  // COPY PHONE NUMBER
  // ========================================

  const copyPhoneNumber = async () => {

    try {

      await navigator.clipboard.writeText(
        cafeDetails.phone
      );

      setCopyStatus("Copied!");

    } catch {

      setCopyStatus("Copy manually");

    }

    clearTimeout(timeoutRef.current);

    timeoutRef.current = setTimeout(() => {

      setCopyStatus("");

    }, 2500);

  };

  // Cleanup

  useEffect(() => {

    return () => {

      clearTimeout(timeoutRef.current);

    };

  }, []);

  // ========================================
  // GSAP SCROLL ANIMATIONS
  // ========================================

  useGSAP(
    () => {

      const mm = gsap.matchMedia();

      mm.add(
        "(prefers-reduced-motion: no-preference)",
        () => {

          // Main Timeline

          const timeline = gsap.timeline({

            scrollTrigger: {

              trigger: sectionRef.current,

              start: "top 75%",

              once: true,

            },

          });

          // Label Animation

          timeline.from(
            ".contact-label",
            {
              y: 35,

              opacity: 0,

              duration: 0.8,

              ease: "power3.out",
            }
          );

          // Heading Animation

          timeline.from(
            ".contact-heading",
            {
              y: 70,

              opacity: 0,

              duration: 1,

              ease: "power3.out",
            },
            "-=0.5"
          );

          // Description Animation

          timeline.from(
            ".contact-description",
            {
              y: 35,

              opacity: 0,

              duration: 0.8,

              ease: "power3.out",
            },
            "-=0.6"
          );

          // Contact Cards Animation

          timeline.from(
            ".contact-card",
            {
              y: 65,

              opacity: 0,

              scale: 0.95,

              stagger: 0.18,

              duration: 0.9,

              ease: "power3.out",
            },
            "-=0.4"
          );

          // Contact Banner Animation

          timeline.from(
            ".contact-location-banner",
            {
              y: 80,

              opacity: 0,

              duration: 1,

              ease: "power3.out",
            },
            "-=0.5"
          );

          // Floating Decorations

          gsap.utils
            .toArray(".contact-decoration")
            .forEach((element, index) => {

              gsap.to(element, {

                y: index % 2 === 0 ? -25 : 25,

                rotation:
                  index % 2 === 0 ? 15 : -15,

                duration: 3 + index * 0.5,

                repeat: -1,

                yoyo: true,

                ease: "sine.inOut",

              });

            });

          // Background Parallax

          gsap.to(".contact-bg-text", {

            xPercent: -8,

            ease: "none",

            scrollTrigger: {

              trigger: sectionRef.current,

              start: "top bottom",

              end: "bottom top",

              scrub: 1.5,

            },

          });

        }
      );

      return () => mm.revert();

    },
    {
      scope: sectionRef,
    }
  );

  // ========================================
  // CONTACT SECTION JSX
  // ========================================

  return (

    <section
      className="contact-section"
      id="contact"
      ref={sectionRef}
    >

      {/* ====================================
          BACKGROUND DESIGN
      ==================================== */}

      <div
        className="contact-bg-text"
        aria-hidden="true"
      >
        HELLO
      </div>

      <div className="contact-bg-circle">
      </div>

      {/* Decorative Elements */}

      <div
        className="contact-decoration contact-leaf-one"
        aria-hidden="true"
      >

        <Leaf
          size={90}
          strokeWidth={1}
        />

      </div>

      <div
        className="contact-decoration contact-leaf-two"
        aria-hidden="true"
      >

        <Leaf
          size={60}
          strokeWidth={1}
        />

      </div>

      <div
        className="contact-decoration contact-coffee"
        aria-hidden="true"
      >

        <Coffee
          size={85}
          strokeWidth={1}
        />

      </div>

      {/* ====================================
          MAIN CONTAINER
      ==================================== */}

      <div className="contact-container">

        {/* ==================================
            CONTACT HEADER
        ================================== */}

        <div className="contact-header">

          <div className="contact-label">

            <span className="contact-label-line">
            </span>

            GET IN TOUCH

            <span className="contact-label-line">
            </span>

          </div>

          <h2 className="contact-heading">

            Let's Meet Over

            <br />

            <span>Coffee.</span>

          </h2>

          <p className="contact-description">

            Planning a coffee break or craving
            something delicious? Give us a call
            or find your way to The Eleven 11 Cafe.

          </p>

        </div>

        {/* ==================================
            CONTACT CARDS
        ================================== */}

        <div className="contact-grid">

          {/* ================================
              PHONE CARD
          ================================ */}

          <div className="contact-card">

            <div className="contact-card-top">

              <div className="contact-icon">

                <Phone
                  size={30}
                  strokeWidth={1.6}
                />

              </div>

              <span className="contact-card-number">
                01
              </span>

            </div>

            <div className="contact-card-content">

              <h3>Call Us</h3>

              <p>
                Have a question about our menu?
                Give us a call.
              </p>

              <a
                href={`tel:${cafeDetails.phone}`}
                className="contact-phone-number"
              >

                {cafeDetails.displayPhone}

              </a>

            </div>

            <div className="contact-card-actions">

              <a
                href={`tel:${cafeDetails.phone}`}
                className="contact-action-link"
              >

                Call Now

                <ArrowUpRight size={19} />

              </a>

              <button
                type="button"
                className="contact-copy-btn"
                onClick={copyPhoneNumber}
                aria-label="Copy phone number"
                title="Copy phone number"
              >

                {copyStatus === "Copied!" ? (

                  <Check size={20} />

                ) : (

                  <Copy size={19} />

                )}

              </button>

            </div>

            <span
              className="contact-copy-status"
              aria-live="polite"
            >

              {copyStatus}

            </span>

          </div>

          {/* ================================
              LOCATION CARD
          ================================ */}

          <div className="contact-card">

            <div className="contact-card-top">

              <div className="contact-icon">

                <MapPin
                  size={30}
                  strokeWidth={1.6}
                />

              </div>

              <span className="contact-card-number">
                02
              </span>

            </div>

            <div className="contact-card-content">

              <h3>Visit Us</h3>

              <p>
                Find our cafe on Google Maps
                and plan your next visit.
              </p>

              <span className="contact-location-name">

                {cafeDetails.name}

              </span>

            </div>

            <div className="contact-card-actions">

              <a
                href={cafeDetails.location}
                target="_blank"
                rel="noopener noreferrer"
                className="contact-action-link"
              >

                Get Directions

                <ArrowUpRight size={19} />

              </a>

              <a
                href={cafeDetails.location}
                target="_blank"
                rel="noopener noreferrer"
                className="contact-round-btn"
                aria-label="Open Google Maps"
              >

                <Navigation size={20} />

              </a>

            </div>

          </div>

          {/* ================================
              EXPLORE MENU CARD
          ================================ */}

          <div className="contact-card">

            <div className="contact-card-top">

              <div className="contact-icon">

                <UtensilsCrossed
                  size={30}
                  strokeWidth={1.6}
                />

              </div>

              <span className="contact-card-number">
                03
              </span>

            </div>

            <div className="contact-card-content">

              <h3>Explore Menu</h3>

              <p>
                Discover your favourite chai,
                coffee, burgers, pizzas and more.
              </p>

              <span className="contact-location-name">

                Something for every craving.

              </span>

            </div>

            <div className="contact-card-actions">

              <a
                href="#menu"
                className="contact-action-link"
              >

                View Full Menu

                <ArrowUpRight size={19} />

              </a>

              <a
                href="#menu"
                className="contact-round-btn"
                aria-label="Explore menu"
              >

                <Coffee size={20} />

              </a>

            </div>

          </div>

        </div>

        {/* ==================================
            LOCATION BANNER
        ================================== */}

        <div className="contact-location-banner">

          {/* Background Rings */}

          <div className="contact-banner-ring ring-a">
          </div>

          <div className="contact-banner-ring ring-b">
          </div>

          <div className="contact-banner-ring ring-c">
          </div>

          {/* Left Content */}

          <div className="contact-banner-content">

            <span className="contact-banner-label">

              THE ELEVEN 11 CAFE

            </span>

            <h3>

              Your Next

              <br />

              <span>Coffee Break.</span>

            </h3>

            <p>

              Bring your friends, pick your
              favourite snack and enjoy a little
              time together.

            </p>

            <a
              href={cafeDetails.location}
              target="_blank"
              rel="noopener noreferrer"
              className="contact-map-button"
            >

              <MapPin size={20} />

              Open Google Maps

              <ArrowUpRight size={20} />

            </a>

          </div>

          {/* Right Location Visual */}

          <div className="contact-location-visual">

            <div className="location-pulse pulse-one">
            </div>

            <div className="location-pulse pulse-two">
            </div>

            <div className="location-pulse pulse-three">
            </div>

            <div className="location-pin">

              <MapPin
                size={75}
                strokeWidth={1.4}
              />

            </div>

            <div className="location-cafe-label">

              <Coffee size={20} />

              <span>

                {cafeDetails.name}

              </span>

            </div>

          </div>

        </div>

      </div>

    </section>

  );

}

export default Contact;