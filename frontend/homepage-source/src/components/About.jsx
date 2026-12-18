import { useRef } from "react";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import {
  ArrowUpRight,
  MapPin,
  Coffee,
  UtensilsCrossed,
  IndianRupee,
  Star,
  Leaf,
} from "lucide-react";

import {
  menuData,
  categories,
  featuredItems,
  minimumPrice,
} from "../data/menuData";

import "../styles/About.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

// ==========================================
// ABOUT SECTION STATISTICS
// ==========================================

const statistics = [

  {
    id: 1,
    number: menuData.length,
    label: "Menu Items",
    icon: UtensilsCrossed,
    prefix: "",
  },

  {
    id: 2,
    number: categories.filter(
      (item) => item.id !== "all"
    ).length,
    label: "Categories",
    icon: Coffee,
    prefix: "",
  },

  {
    id: 3,
    number: minimumPrice,
    label: "Starting Price",
    icon: IndianRupee,
    prefix: "₹",
  },

  {
    id: 4,
    number: featuredItems.length,
    label: "Featured Items",
    icon: Star,
    prefix: "",
  },

];

// ==========================================
// ABOUT COMPONENT
// ==========================================

function About() {

  const sectionRef = useRef(null);
  const mainImageRef = useRef(null);
  const secondImageRef = useRef(null);
  const badgeRef = useRef(null);
  const statsRef = useRef(null);

  // ========================================
  // GSAP ANIMATIONS
  // ========================================

  useGSAP(
    () => {

      const mm = gsap.matchMedia();

      mm.add(
        "(prefers-reduced-motion: no-preference)",
        () => {

          // ==================================
          // MAIN ENTRANCE ANIMATION
          // ==================================

          const timeline = gsap.timeline({

            scrollTrigger: {

              trigger: sectionRef.current,

              start: "top 75%",

              toggleActions:
                "play none none none",

              once: true,

            },

          });

          // Main Image Reveal

          timeline.from(
            ".about-main-image-wrapper",
            {
              clipPath: "inset(100% 0% 0% 0%)",

              duration: 1.4,

              ease: "power4.inOut",
            },
            0
          );

          // Second Image Reveal

          timeline.from(
            ".about-secondary-image-wrapper",
            {
              y: 80,

              opacity: 0,

              scale: 0.85,

              duration: 1.2,

              ease: "power3.out",
            },
            0.4
          );

          // Floating Badge Entrance

          timeline.from(
            badgeRef.current,
            {
              scale: 0,

              rotation: -90,

              opacity: 0,

              duration: 1,

              ease: "back.out(1.7)",
            },
            0.7
          );

          // About Label

          timeline.from(
            ".about-label",
            {
              y: 35,

              opacity: 0,

              duration: 0.8,

              ease: "power3.out",
            },
            0.3
          );

          // Heading Reveal

          timeline.from(
            ".about-heading",
            {
              y: 65,

              opacity: 0,

              duration: 1,

              ease: "power3.out",
            },
            0.5
          );

          // Description Reveal

          timeline.from(
            ".about-description",
            {
              y: 35,

              opacity: 0,

              stagger: 0.2,

              duration: 0.8,

              ease: "power3.out",
            },
            0.7
          );

          // Buttons Reveal

          timeline.from(
            ".about-buttons",
            {
              y: 30,

              opacity: 0,

              duration: 0.8,

              ease: "power3.out",
            },
            1
          );

          // ==================================
          // MAIN IMAGE PARALLAX
          // ==================================

          gsap.fromTo(
            mainImageRef.current,

            {
              scale: 1.15,

              yPercent: -5,
            },

            {
              scale: 1.15,

              yPercent: 5,

              ease: "none",

              scrollTrigger: {

                trigger: sectionRef.current,

                start: "top bottom",

                end: "bottom top",

                scrub: 1.2,

                invalidateOnRefresh: true,

              },
            }
          );

          // ==================================
          // SECOND IMAGE PARALLAX
          // ==================================

          gsap.fromTo(
            secondImageRef.current,

            {
              scale: 1.12,

              yPercent: 4,
            },

            {
              scale: 1.12,

              yPercent: -4,

              ease: "none",

              scrollTrigger: {

                trigger: sectionRef.current,

                start: "top bottom",

                end: "bottom top",

                scrub: 1.5,

                invalidateOnRefresh: true,

              },
            }
          );

          // ==================================
          // ROTATING CIRCULAR TEXT
          // ==================================

          gsap.to(".about-badge-text", {

            rotation: 360,

            duration: 25,

            repeat: -1,

            ease: "none",

            transformOrigin: "50% 50%",

          });

          // ==================================
          // FLOATING DECORATIVE LEAVES
          // ==================================

          gsap.utils
            .toArray(".about-leaf")
            .forEach((leaf, index) => {

              gsap.to(leaf, {

                y: index % 2 === 0 ? -20 : 20,

                rotation:
                  index % 2 === 0 ? 15 : -15,

                duration: 3 + index,

                repeat: -1,

                yoyo: true,

                ease: "sine.inOut",

              });

            });

          // ==================================
          // STATISTICS CARDS REVEAL
          // ==================================

          gsap.from(".about-stat-card", {

            y: 55,

            opacity: 0,

            scale: 0.92,

            duration: 0.9,

            stagger: 0.15,

            ease: "power3.out",

            scrollTrigger: {

              trigger: statsRef.current,

              start: "top 85%",

              once: true,

            },

          });

          // ==================================
          // ANIMATED NUMBER COUNTERS
          // ==================================

          const counters =
            gsap.utils.toArray(".about-counter");

          counters.forEach((counter) => {

            const target = Number(
              counter.dataset.value
            );

            const counterObject = {
              value: 0,
            };

            gsap.to(counterObject, {

              value: target,

              duration: 2,

              ease: "power2.out",

              scrollTrigger: {

                trigger: statsRef.current,

                start: "top 85%",

                once: true,

              },

              onUpdate: () => {

                counter.textContent =
                  Math.round(counterObject.value);

              },

              onComplete: () => {

                counter.textContent = target;

              },

            });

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
  // ABOUT SECTION JSX
  // ========================================

  return (

    <section
      className="about-section"
      id="about"
      ref={sectionRef}
    >

      {/* ====================================
          BACKGROUND DESIGN
      ==================================== */}

      <div className="about-background-circle">
      </div>

      <div
        className="about-background-text"
        aria-hidden="true"
      >
        ELEVEN
      </div>

      {/* Decorative Leaves */}

      <div
        className="about-leaf about-leaf-one"
        aria-hidden="true"
      >

        <Leaf
          size={85}
          strokeWidth={1}
        />

      </div>

      <div
        className="about-leaf about-leaf-two"
        aria-hidden="true"
      >

        <Leaf
          size={55}
          strokeWidth={1}
        />

      </div>

      {/* ====================================
          MAIN CONTAINER
      ==================================== */}

      <div className="about-container">

        <div className="about-main">

          {/* ==================================
              LEFT SIDE IMAGES
          ================================== */}

          <div className="about-visual">

            {/* Decorative Background */}

            <div className="about-image-bg">
            </div>

            {/* Main Cafe Interior Image */}

            <div className="about-main-image-wrapper">

              <img
                ref={mainImageRef}
                src="/images/about/cafe-interior.png"
                alt="Green and white cafe interior concept"
                className="about-main-image"
                loading="lazy"
                decoding="async"
              />

            </div>

            {/* Secondary Coffee Image */}

            <div
              className="about-secondary-image-wrapper"
            >

              <img
                ref={secondImageRef}
                src="/images/about/coffee-making.png"
                alt="Barista preparing coffee with latte art"
                className="about-secondary-image"
                loading="lazy"
                decoding="async"
              />

            </div>

            {/* ==================================
                ROTATING CIRCULAR BADGE
            ================================== */}

            <div
              className="about-badge"
              ref={badgeRef}
              aria-hidden="true"
            >

              <svg
                className="about-badge-text"
                viewBox="0 0 150 150"
              >

                <defs>

                  <path
                    id="aboutCirclePath"
                    d="
                      M 75,75
                      m -56,0
                      a 56,56 0 1,1 112,0
                      a 56,56 0 1,1 -112,0
                    "
                  />

                </defs>

                <text>

                  <textPath
                    href="#aboutCirclePath"
                    textLength="350"
                  >

                    THE ELEVEN 11 CAFE • SIP BITE REPEAT •

                  </textPath>

                </text>

              </svg>

              <div className="about-badge-center">

                <span>11</span>

              </div>

            </div>

            {/* Decorative Dots */}

            <div
              className="about-dots"
              aria-hidden="true"
            >

              {Array.from(
                { length: 25 },
                (_, index) => (

                  <span key={index}></span>

                )
              )}

            </div>

          </div>

          {/* ==================================
              RIGHT SIDE CONTENT
          ================================== */}

          <div className="about-content">

            {/* Label */}

            <div className="about-label">

              <span className="about-label-line">
              </span>

              OUR STORY

            </div>

            {/* Main Heading */}

            <h2 className="about-heading">

              More Than

              <br />

              Just a

              <br />

              <span>Cafe.</span>

            </h2>

            {/* Description */}

            <p className="about-description">

              At The Eleven 11 Cafe, we believe
              some of the best conversations
              happen over a cup of chai and
              something delicious to share.

            </p>

            <p className="about-description">

              Whether you're catching up with
              friends over cold coffee, sharing
              a pizza or enjoying a quiet break
              with your favourite snack, there's
              always a reason to take a seat.

            </p>

            {/* Signature */}

            <div className="about-signature">

              <span>
                Sip. Bite. Repeat.
              </span>

            </div>

            {/* Action Buttons */}

            <div className="about-buttons">

              <a
                href="https://maps.app.goo.gl/zzc7hzg2JUAznaf96"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
              >

                <MapPin size={19} />

                Visit Our Cafe

              </a>

              <a
                href="#menu"
                className="btn-secondary"
              >

                Explore Menu

                <ArrowUpRight size={19} />

              </a>

            </div>

          </div>

        </div>

        {/* ====================================
            ANIMATED STATISTICS
        ==================================== */}

        <div
          className="about-statistics"
          ref={statsRef}
        >

          {statistics.map((stat) => {

            const Icon = stat.icon;

            return (

              <div
                className="about-stat-card"
                key={stat.id}
              >

                {/* Icon */}

                <div className="about-stat-icon">

                  <Icon
                    size={29}
                    strokeWidth={1.5}
                  />

                </div>

                {/* Number */}

                <div className="about-stat-content">

                  <h3 className="about-stat-number">

                    {stat.prefix}

                    <span
                      className="about-counter"
                      data-value={stat.number}
                    >

                      {stat.number}

                    </span>

                  </h3>

                  {/* Label */}

                  <p>{stat.label}</p>

                </div>

              </div>

            );

          })}

        </div>

      </div>

    </section>

  );

}

export default About;