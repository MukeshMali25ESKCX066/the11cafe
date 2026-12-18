import { useState, useEffect, useRef } from "react";
import { Menu, X, Phone, ArrowUpRight } from "lucide-react";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";

import "../styles/Navbar.css";

function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("home");

  const navbarRef = useRef(null);

  const navLinks = [
    { name: "Home", id: "home" },
    { name: "Our Menu", id: "menu" },
    { name: "About Us", id: "about" },
    { name: "Gallery", id: "gallery" },
    { name: "Reviews", id: "reviews" },
    { name: "Contact", id: "contact" },
  ];

  // Navbar entrance animation

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const timeline = gsap.timeline();

        timeline.from(".navbar-logo", {
          y: -30,
          opacity: 0,
          duration: 0.8,
          ease: "power3.out",
        });

        timeline.from(
          ".desktop-nav .nav-link",
          {
            y: -20,
            opacity: 0,
            duration: 0.6,
            stagger: 0.1,
            ease: "power3.out",
          },
          "-=0.5"
        );

        timeline.from(
          ".navbar-actions",
          {
            y: -20,
            opacity: 0,
            duration: 0.6,
            ease: "power3.out",
          },
          "-=0.4"
        );
      });

      return () => mm.revert();
    },
    { scope: navbarRef }
  );

  // Scroll effect and active navigation

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 40);

      const sections = document.querySelectorAll(
        "#home, #menu, #about, #gallery, #reviews, #contact"
      );

      let currentSection = "home";

      sections.forEach((section) => {
        const rect = section.getBoundingClientRect();

        if (rect.top <= 150) {
          currentSection = section.id;
        }
      });

      setActiveSection(currentSection);
    };

    handleScroll();

    window.addEventListener("scroll", handleScroll, {
      passive: true,
    });

    return () => {
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  // Close mobile menu on desktop resize

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 992) {
        setMenuOpen(false);
      }
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  // Close mobile menu with Escape key

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };

    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("keydown", handleEscape);
    };
  }, []);

  // Handle navigation

  const handleNavigation = (id) => {
    setMenuOpen(false);

    if (document.getElementById(id)) {
      setActiveSection(id);
    }
  };

  return (
    <header
      ref={navbarRef}
      className={`navbar ${
        isScrolled ? "navbar-scrolled" : ""
      } ${menuOpen ? "navbar-open" : ""}`}
    >
      <div className="navbar-container">

        {/* ================= LOGO ================= */}

        <a
          href="#home"
          className="navbar-logo"
          onClick={() => handleNavigation("home")}
          aria-label="The Eleven 11 Cafe Home"
        >
          <img
            className="navbar-logo-image"
            src="/eleven-cafe-logo.jpeg"
            alt=""
            aria-hidden="true"
            width="76"
            height="76"
          />
        </a>

        {/* ============== DESKTOP NAVIGATION ============== */}

        <nav
          className="desktop-nav"
          aria-label="Main navigation"
        >
          <ul className="nav-links">
            {navLinks.map((link) => (
              <li key={link.id}>
                <a
                  href={`#${link.id}`}
                  className={`nav-link ${
                    activeSection === link.id
                      ? "active"
                      : ""
                  }`}
                  onClick={() =>
                    handleNavigation(link.id)
                  }
                  aria-current={
                    activeSection === link.id
                      ? "location"
                      : undefined
                  }
                >
                  {link.name}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {/* ============== NAVBAR ACTIONS ============== */}

        <div className="navbar-actions">

          {/* Call Button */}

          <a
            href="tel:+919256468048"
            className="navbar-call-btn"
          >
            <Phone size={17} strokeWidth={1.8} />

            <span>Call Now</span>

            <ArrowUpRight
              size={18}
              className="call-arrow"
            />
          </a>

          {/* Hamburger Button */}

          <button
            type="button"
            className={`hamburger-btn ${
              menuOpen ? "hamburger-active" : ""
            }`}
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label={
              menuOpen ? "Close menu" : "Open menu"
            }
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
          >
            {menuOpen ? (
              <X size={28} strokeWidth={1.7} />
            ) : (
              <Menu size={28} strokeWidth={1.7} />
            )}
          </button>

        </div>
      </div>

      {/* ============== MOBILE NAVIGATION ============== */}

      <nav
        id="mobile-navigation"
        className={`mobile-nav ${
          menuOpen ? "mobile-nav-active" : ""
        }`}
        aria-label="Mobile navigation"
        aria-hidden={!menuOpen}
        inert={!menuOpen}
      >
        <div className="mobile-nav-container">

          <ul className="mobile-nav-links">
            {navLinks.map((link, index) => (
              <li
                key={link.id}
                style={{
                  transitionDelay: menuOpen
                    ? `${index * 0.08}s`
                    : "0s",
                }}
              >
                <a
                  href={`#${link.id}`}
                  className={`mobile-nav-link ${
                    activeSection === link.id
                      ? "active"
                      : ""
                  }`}
                  onClick={() =>
                    handleNavigation(link.id)
                  }
                >
                  <span className="mobile-link-number">
                    0{index + 1}
                  </span>

                  <span>{link.name}</span>

                  <ArrowUpRight
                    size={24}
                    strokeWidth={1.5}
                  />
                </a>
              </li>
            ))}
          </ul>

          {/* Mobile Contact */}

          <div className="mobile-contact">

            <p>GET IN TOUCH</p>

            <a
              href="tel:+919256468048"
              className="mobile-phone"
            >
              <Phone size={20} />

              +91 92564 68048
            </a>

            <a
              href="https://maps.app.goo.gl/zzc7hzg2JUAznaf96"
              target="_blank"
              rel="noopener noreferrer"
              className="mobile-location"
            >
              Get Directions

              <ArrowUpRight size={18} />
            </a>

          </div>

        </div>
      </nav>

      {/* ============== MOBILE OVERLAY ============== */}

      <div
        className={`nav-overlay ${
          menuOpen ? "overlay-active" : ""
        }`}
        onClick={() => setMenuOpen(false)}
        aria-hidden="true"
      ></div>

    </header>
  );
}

export default Navbar;