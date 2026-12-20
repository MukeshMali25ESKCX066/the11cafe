import { useRef } from "react";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import {
  ArrowDown,
  ArrowUpRight,
  Leaf,
} from "lucide-react";

import "../styles/Hero.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

function Hero() {

  const heroRef = useRef(null);
  const cupRef = useRef(null);
  const pourRef = useRef(null);
  const contentRef = useRef(null);
  const backgroundRef = useRef(null);

  useGSAP(
    () => {

      const mm = gsap.matchMedia();

      mm.add(
        "(prefers-reduced-motion: no-preference)",
        () => {

          // Initial loading animation

          const intro = gsap.timeline();

          intro.from(".hero-label", {
            opacity: 0,
            y: 30,
            duration: 0.8,
            ease: "power3.out",
          });

          intro.from(
            ".hero-heading",
            {
              opacity: 0,
              y: 70,
              duration: 1.2,
              ease: "power4.out",
            },
            "-=0.5"
          );

          intro.from(
            ".kulhad-image",
            {
              opacity: 0,
              scale: 0.65,
              y: 100,
              rotation: -8,
              duration: 1.5,
              ease: "power3.out",
            },
            "-=0.8"
          );

          intro.from(
            ".hero-description, .hero-buttons",
            {
              opacity: 0,
              y: 30,
              duration: 0.8,
              stagger: 0.15,
              ease: "power3.out",
            },
            "-=0.7"
          );

          intro.from(
            ".chai-price",
            {
              scale: 0,
              opacity: 0,
              rotation: -30,
              duration: 0.8,
              ease: "back.out(1.7)",
            },
            "-=0.6"
          );

          // Chai pouring entrance

          intro.from(
            ".pour-liquid",
            {
              scaleY: 0,
              transformOrigin: "top center",
              duration: 1,
              ease: "power2.inOut",
            },
            "-=0.8"
          );

          // Floating decorative elements

          gsap.utils.toArray(".hero-leaf").forEach(
            (leaf, index) => {

              gsap.to(leaf, {
                y: index % 2 === 0 ? -24 : 24,
                rotation: index % 2 === 0 ? 15 : -15,
                duration: 3 + index * 0.4,
                repeat: -1,
                yoyo: true,
                ease: "sine.inOut",
              });

            }
          );

          // Steam animation

          gsap.utils.toArray(".steam").forEach(
            (steam, index) => {

              gsap.fromTo(
                steam,
                {
                  y: 0,
                  opacity: 0,
                  scale: 0.7,
                },
                {
                  y: -100,
                  opacity: 0.65,
                  scale: 1.5,
                  duration: 3,
                  delay: index * 0.8,
                  repeat: -1,
                  ease: "sine.out",
                }
              );

            }
          );

          // Scroll based animation

          const scrollTimeline = gsap.timeline({
            scrollTrigger: {
              trigger: heroRef.current,
              start: "top top",
              end: "+=120%",
              scrub: 1.2,
              pin: true,
              anticipatePin: 1,
              invalidateOnRefresh: true,
            },
          });

          // Hide pouring stream

          scrollTimeline.to(
            pourRef.current,
            {
              scaleY: 0,
              opacity: 0,
              transformOrigin: "top center",
              duration: 0.4,
              ease: "none",
            },
            0
          );

          // Fade out text

          scrollTimeline.to(
            contentRef.current,
            {
              y: -100,
              opacity: 0,
              duration: 0.6,
              ease: "none",
            },
            0
          );

          // Zoom kulhad

          scrollTimeline.to(
            cupRef.current,
            {
              scale: () =>
                window.innerWidth < 768 ? 1.4 : 1.7,

              x: () =>
                window.innerWidth < 768
                  ? 0
                  : -window.innerWidth * 0.22,

              y: () =>
                window.innerWidth < 768 ? -100 : 0,

              rotation: -5,
              duration: 1,
              ease: "power2.inOut",
            },
            0
          );

          // Background typography animation

          scrollTimeline.to(
            backgroundRef.current,
            {
              scale: 1.3,
              opacity: 0,
              duration: 0.8,
            },
            0
          );

          // Hide price and scroll indicator

          scrollTimeline.to(
            ".chai-price, .hero-scroll",
            {
              opacity: 0,
              duration: 0.3,
            },
            0
          );

          // Final transition

          scrollTimeline.to(
            cupRef.current,
            {
              y: -200,
              opacity: 0,
              duration: 0.5,
              ease: "power2.in",
            }
          );

        }
      );

      return () => mm.revert();

    },
    { scope: heroRef }
  );

  return (
    <section
      className="hero-section"
      id="home"
      ref={heroRef}
    >

      {/* BACKGROUND */}

      <div className="hero-bg-circle"></div>

      <div
        className="hero-bg-text"
        ref={backgroundRef}
        aria-hidden="true"
      >
        CHAI
      </div>

      {/* DECORATIVE LEAVES */}

      <div
        className="hero-leaf leaf-one"
        aria-hidden="true"
      >
        <Leaf size={65} strokeWidth={1} />
      </div>

      <div
        className="hero-leaf leaf-two"
        aria-hidden="true"
      >
        <Leaf size={90} strokeWidth={1} />
      </div>

      <div
        className="hero-leaf leaf-three"
        aria-hidden="true"
      >
        <Leaf size={45} strokeWidth={1} />
      </div>

      {/* MAIN CONTAINER */}

      <div className="hero-container">

        {/* LEFT CONTENT */}

        <div
          className="hero-content"
          ref={contentRef}
        >

          <div className="hero-label">

            <span className="hero-label-line"></span>

            THE ELEVEN 11 CAFE

          </div>

          <h1 className="hero-heading">

            A Little

            <br />

            <span>Chai.</span>

            <br />

            A Lot of

            <br />

            <em>Love.</em>

          </h1>

          <p className="hero-description">

            Take a break from the rush with our
            Special Tandoori Chai, served in a
            traditional clay kulhad.

          </p>

          <div className="hero-buttons">

            <a
              href="#menu"
              className="btn-primary"
            >
              Explore Menu

              <ArrowUpRight size={20} />
            </a>

            <a
              href="https://maps.app.goo.gl/zzc7hzg2JUAznaf96"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary"
            >
              Visit Cafe

              <ArrowUpRight size={20} />
            </a>

          </div>

        </div>

        {/* RIGHT PRODUCT VISUAL */}

        <div className="hero-visual">

          {/* CHAI POURING */}

          <div
            className="chai-pouring"
            ref={pourRef}
            aria-hidden="true"
          >

            <svg
              className="pour-liquid"
              viewBox="0 0 100 600"
              preserveAspectRatio="none"
            >

              <defs>

                <linearGradient
                  id="chaiGradient"
                  x1="0%"
                  y1="0%"
                  x2="100%"
                  y2="0%"
                >

                  <stop
                    offset="0%"
                    stopColor="#8B4513"
                  />

                  <stop
                    offset="30%"
                    stopColor="#D28A45"
                  />

                  <stop
                    offset="55%"
                    stopColor="#F1BC7A"
                  />

                  <stop
                    offset="80%"
                    stopColor="#C67B36"
                  />

                  <stop
                    offset="100%"
                    stopColor="#93501F"
                  />

                </linearGradient>

              </defs>

              <path
                fill="url(#chaiGradient)"
                d="
                  M 15 0
                  Q 20 180 28 300
                  Q 35 450 30 570
                  Q 25 590 10 600
                  L 90 600
                  Q 70 590 68 570
                  Q 65 450 72 300
                  Q 80 180 85 0
                  Z
                "
              />

            </svg>

          </div>

          {/* KULHAD */}

          <div
            className="kulhad-wrapper"
            ref={cupRef}
          >

            {/* STEAM */}

            <div
              className="steam-container"
              aria-hidden="true"
            >
              <span className="steam steam-one"></span>

              <span className="steam steam-two"></span>

              <span className="steam steam-three"></span>
            </div>

            {/* PRODUCT IMAGE */}

            <img
              src="/images/kulhad-chai.webp"
              alt="Special Tandoori Chai in a kulhad"
              className="kulhad-image"
              fetchPriority="high"
              draggable="false"
            />

            {/* PRODUCT SHADOW */}

            <div className="kulhad-shadow"></div>

          </div>

          {/* PRICE BADGE */}

          <div className="chai-price">

            <span>Special</span>

            <h3>₹40</h3>

            <span>Tandoori Chai</span>

          </div>

        </div>

      </div>

      {/* SCROLL INDICATOR */}

      <div className="hero-scroll">

        <span>SCROLL TO EXPLORE</span>

        <ArrowDown
          size={20}
          strokeWidth={1.5}
        />

      </div>

    </section>
  );
}

export default Hero;