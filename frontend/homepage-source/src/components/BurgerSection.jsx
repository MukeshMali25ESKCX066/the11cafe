import { useRef } from "react";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import {
  ArrowUpRight,
  ArrowDown,
  Leaf,
  Flame,
} from "lucide-react";

import "../styles/BurgerSection.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

function BurgerSection() {

  const sectionRef = useRef(null);
  const burgerRef = useRef(null);
  const contentRef = useRef(null);
  const priceRef = useRef(null);
  const backgroundRef = useRef(null);
  const shadowRef = useRef(null);

  // ==========================================
  // BURGER INGREDIENTS
  // ==========================================

  const layers = [

    {
      id: "top-bun",
      name: "Sesame Bun",
      image: "/images/burger/top-bun.webp",
      zIndex: 7,
      position: -27,
      explode: -40,
      rotate: -9,
      moveX: -5,
    },

    {
      id: "lettuce",
      name: "Fresh Lettuce",
      image: "/images/burger/lettuce.webp",
      zIndex: 6,
      position: -13,
      explode: -28,
      rotate: 8,
      moveX: 6,
    },

    {
      id: "tomato",
      name: "Fresh Tomato",
      image: "/images/burger/tomato.webp",
      zIndex: 5,
      position: -7,
      explode: -15,
      rotate: -7,
      moveX: -6,
    },

    {
      id: "cheese",
      name: "Cheddar Cheese",
      image: "/images/burger/cheese.webp",
      zIndex: 4,
      position: 0,
      explode: 0,
      rotate: 10,
      moveX: 7,
    },

    {
      id: "patty",
      name: "Crispy Veg Patty",
      image: "/images/burger/patty.webp",
      zIndex: 3,
      position: 8,
      explode: 16,
      rotate: -8,
      moveX: -5,
    },

    {
      id: "onion",
      name: "Fresh Onion",
      image: "/images/burger/onion.webp",
      zIndex: 2,
      position: 17,
      explode: 28,
      rotate: 7,
      moveX: 6,
    },

    {
      id: "bottom-bun",
      name: "Toasted Bun",
      image: "/images/burger/bottom-bun.webp",
      zIndex: 1,
      position: 26,
      explode: 40,
      rotate: -5,
      moveX: -3,
    },

  ];

  // ==========================================
  // GSAP SCROLL ANIMATION
  // ==========================================

  useGSAP(
    () => {

      const mm = gsap.matchMedia();

      mm.add(
        "(prefers-reduced-motion: no-preference)",
        () => {

          const layerElements =
            gsap.utils.toArray(".burger-layer");

          // Set Initial Burger Positions

          layerElements.forEach((element, index) => {

            const layer = layers[index];

            gsap.set(element, {

              xPercent: 0,

              yPercent: layer.position,

              rotation: 0,

              scale: 1,

              transformOrigin: "center center",

            });

          });

          // =====================================
          // MAIN SCROLL TIMELINE
          // =====================================

          const timeline = gsap.timeline({

            scrollTrigger: {

              trigger: sectionRef.current,

              start: "top top",

              end: "+=250%",

              scrub: 1.2,

              pin: true,

              anticipatePin: 1,

              invalidateOnRefresh: true,

            },

          });

          // =====================================
          // PHASE 1 - ENTRANCE
          // =====================================

          timeline.fromTo(
            burgerRef.current,

            {
              scale: 0.8,
              rotation: -6,
            },

            {
              scale: 1,
              rotation: 0,
              duration: 1,
              ease: "power2.out",
            },

            0
          );

          // Content Entrance

          timeline.from(
            contentRef.current,
            {
              x: -60,
              opacity: 0.25,
              duration: 1,
              ease: "power2.out",
            },
            0
          );

          // Price Entrance

          timeline.from(
            priceRef.current,
            {
              scale: 0,
              rotation: -40,
              opacity: 0,
              duration: 0.8,
              ease: "back.out(1.7)",
            },
            0.2
          );

          // Background Text

          timeline.from(
            backgroundRef.current,
            {
              scale: 0.8,
              opacity: 0,
              duration: 1,
            },
            0
          );

          // =====================================
          // PHASE 2 - EXPLODE BURGER
          // =====================================

          layerElements.forEach((element, index) => {

            const layer = layers[index];

            timeline.to(
              element,
              {
                yPercent:
                  layer.position + layer.explode,

                xPercent: layer.moveX,

                rotation: layer.rotate,

                duration: 1,

                ease: "power2.inOut",
              },
              1
            );

          });

          // Burger Zoom Out For Layer Space

          timeline.to(
            burgerRef.current,
            {
              scale: 0.85,
              duration: 1,
              ease: "power2.inOut",
            },
            1
          );

          // Product Shadow

          timeline.to(
            shadowRef.current,
            {
              scaleX: 0.7,
              opacity: 0.3,
              duration: 1,
            },
            1
          );

          // =====================================
          // PHASE 3 - FLOATING INGREDIENTS
          // =====================================

          layerElements.forEach((element, index) => {

            const layer = layers[index];

            timeline.to(
              element,
              {
                yPercent:
                  layer.position +
                  layer.explode +
                  (index % 2 === 0 ? -4 : 4),

                xPercent:
                  layer.moveX +
                  (index % 2 === 0 ? 4 : -4),

                rotation:
                  layer.rotate +
                  (index % 2 === 0 ? 5 : -5),

                duration: 1,

                ease: "sine.inOut",
              },
              2
            );

          });

          // Background Parallax

          timeline.to(
            backgroundRef.current,
            {
              x: -100,
              scale: 1.1,
              duration: 2,
              ease: "none",
            },
            2
          );

          // =====================================
          // PHASE 4 - INGREDIENT ROTATION
          // =====================================

          layerElements.forEach((element, index) => {

            const layer = layers[index];

            timeline.to(
              element,
              {
                rotation: layer.rotate * -1,

                xPercent: layer.moveX * -1,

                yPercent:
                  layer.position + layer.explode,

                duration: 1,

                ease: "sine.inOut",
              },
              3
            );

          });

          // =====================================
          // PHASE 5 - BURGER REASSEMBLY
          // =====================================

          layerElements.forEach((element, index) => {

            const layer = layers[index];

            timeline.to(
              element,
              {
                yPercent: layer.position,

                xPercent: 0,

                rotation: 0,

                scale: 1,

                duration: 1,

                ease: "power3.inOut",
              },
              4
            );

          });

          // Final Burger Size

          timeline.to(
            burgerRef.current,
            {
              scale: 1,
              rotation: 0,
              duration: 1,
              ease: "power2.inOut",
            },
            4
          );

          // Restore Shadow

          timeline.to(
            shadowRef.current,
            {
              scaleX: 1,
              opacity: 1,
              duration: 1,
            },
            4
          );

          // Decorative Leaves Animation

          gsap.utils
            .toArray(".burger-leaf")
            .forEach((leaf, index) => {

              gsap.to(leaf, {

                y: index % 2 === 0 ? -25 : 25,

                rotation: index % 2 === 0 ? 20 : -20,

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
      scope: sectionRef,
    }
  );

  // ==========================================
  // BURGER SECTION JSX
  // ==========================================

  return (

    <section
      className="burger-section"
      ref={sectionRef}
    >

      {/* BACKGROUND */}

      <div className="burger-bg-circle"></div>

      <div
        className="burger-bg-text"
        ref={backgroundRef}
        aria-hidden="true"
      >
        BURGER
      </div>

      {/* FLOATING LEAVES */}

      <div
        className="burger-leaf burger-leaf-one"
        aria-hidden="true"
      >
        <Leaf size={65} strokeWidth={1} />
      </div>

      <div
        className="burger-leaf burger-leaf-two"
        aria-hidden="true"
      >
        <Leaf size={85} strokeWidth={1} />
      </div>

      <div
        className="burger-leaf burger-leaf-three"
        aria-hidden="true"
      >
        <Leaf size={45} strokeWidth={1} />
      </div>

      {/* MAIN CONTAINER */}

      <div className="burger-container">

        {/* ================================
            LEFT CONTENT
        ================================ */}

        <div
          className="burger-content"
          ref={contentRef}
        >

          <div className="burger-label">

            <span className="burger-label-line"></span>

            THE ELEVEN 11 CAFE

          </div>

          {/* Heading */}

          <h2 className="burger-heading">

            Big Bite.

            <br />

            <span>Bigger</span>

            <br />

            <em>Flavour.</em>

          </h2>

          {/* Description */}

          <p className="burger-description">

            A crispy vegetarian patty, melted cheese,
            crunchy lettuce and fresh vegetables,
            stacked between golden toasted buns.

          </p>

          {/* Features */}

          <div className="burger-features">

            <div className="burger-feature">

              <div className="burger-feature-icon">

                <Leaf
                  size={22}
                  strokeWidth={1.7}
                />

              </div>

              <span>Veg Burger</span>

            </div>

            <div className="burger-feature">

              <div className="burger-feature-icon">

                <Flame
                  size={22}
                  strokeWidth={1.7}
                />

              </div>

              <span>Crispy Patty</span>

            </div>

          </div>

          {/* Action Buttons */}

          <div className="burger-buttons">

            <a
              href="#menu"
              className="btn-primary"
            >

              Explore Menu

              <ArrowUpRight size={19} />

            </a>

            <a
              href="tel:+919256468048"
              className="btn-secondary"
            >

              Call Now

              <ArrowUpRight size={19} />

            </a>

          </div>

        </div>

        {/* ================================
            RIGHT BURGER VISUAL
        ================================ */}

        <div className="burger-visual">

          {/* Decorative Rings */}

          <div
            className="burger-ring burger-ring-one"
          ></div>

          <div
            className="burger-ring burger-ring-two"
          ></div>

          <div
            className="burger-ring burger-ring-three"
          ></div>

          {/* Burger Assembly */}

          <div
            className="burger-wrapper"
            ref={burgerRef}
            role="img"
            aria-label="Vegetarian Cheese Burger"
          >

            {layers.map((layer) => (

              <div
                key={layer.id}
                className={`burger-layer ${layer.id}`}
                style={{
                  zIndex: layer.zIndex,
                  transform:
                    `translateY(${layer.position}%)`,
                }}
              >

                <img
                  src={layer.image}
                  alt=""
                  className="burger-layer-image"
                  draggable="false"
                  loading="lazy"
                  decoding="async"
                />

              </div>

            ))}

          </div>

          {/* Product Shadow */}

          <div
            className="burger-shadow"
            ref={shadowRef}
          ></div>

          {/* Price Badge */}

          <div
            className="burger-price"
            ref={priceRef}
          >

            <span>Only</span>

            <h3>₹70</h3>

            <span>Cheese Burger</span>

          </div>

        </div>

      </div>

      {/* SCROLL INDICATOR */}

      <div className="burger-scroll">

        <span>SCROLL TO EXPLORE</span>

        <ArrowDown
          size={20}
          strokeWidth={1.5}
        />

      </div>

    </section>

  );

}

export default BurgerSection;