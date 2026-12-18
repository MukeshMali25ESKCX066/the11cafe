import { useRef } from "react";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import {
  ArrowUpRight,
  ArrowDown,
  Leaf,
  Flame,
  Pizza,
} from "lucide-react";

import "../styles/PizzaSection.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

// ==========================================
// PIZZA INGREDIENTS DATA
// ==========================================

const ingredients = [

  {
    id: 1,
    name: "Tomato",
    image: "/images/pizza/tomato.png",
    angle: 0,
    size: 19,
    rotation: 120,
  },

  {
    id: 2,
    name: "Capsicum",
    image: "/images/pizza/capsicum.png",
    angle: 45,
    size: 18,
    rotation: -160,
  },

  {
    id: 3,
    name: "Olive",
    image: "/images/pizza/olive.png",
    angle: 90,
    size: 10,
    rotation: 220,
  },

  {
    id: 4,
    name: "Basil",
    image: "/images/pizza/basil.png",
    angle: 135,
    size: 19,
    rotation: -120,
  },

  {
    id: 5,
    name: "Sweet Corn",
    image: "/images/pizza/corn.png",
    angle: 180,
    size: 9,
    rotation: 180,
  },

  {
    id: 6,
    name: "Tomato",
    image: "/images/pizza/tomato.png",
    angle: 225,
    size: 16,
    rotation: -200,
  },

  {
    id: 7,
    name: "Basil",
    image: "/images/pizza/basil.png",
    angle: 270,
    size: 20,
    rotation: 150,
  },

  {
    id: 8,
    name: "Olive",
    image: "/images/pizza/olive.png",
    angle: 315,
    size: 11,
    rotation: -180,
  },

];

// ==========================================
// PIZZA SECTION
// ==========================================

function PizzaSection() {

  const sectionRef = useRef(null);
  const pizzaRef = useRef(null);
  const orbitRef = useRef(null);
  const contentRef = useRef(null);
  const priceRef = useRef(null);
  const backgroundRef = useRef(null);
  const shadowRef = useRef(null);

  // ==========================================
  // GSAP SCROLL ANIMATION
  // ==========================================

  useGSAP(
    () => {

      const mm = gsap.matchMedia();

      mm.add(
        "(prefers-reduced-motion: no-preference)",
        () => {

          const ingredientElements =
            gsap.utils.toArray(".pizza-ingredient");

          // =====================================
          // FLOATING INGREDIENTS
          // =====================================

          gsap.utils
            .toArray(".pizza-ingredient-image")
            .forEach((image, index) => {

              gsap.to(image, {

                y: index % 2 === 0 ? -12 : 12,

                x: index % 2 === 0 ? 5 : -5,

                duration: 2.5 + index * 0.25,

                repeat: -1,

                yoyo: true,

                ease: "sine.inOut",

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
          // PHASE 1 - PIZZA ENTRANCE
          // =====================================

          timeline.fromTo(
            pizzaRef.current,

            {
              scale: 0.65,
              rotation: 0,
              opacity: 0.6,
            },

            {
              scale: 1,
              rotation: 90,
              opacity: 1,

              duration: 1,

              ease: "power2.out",
            },

            0
          );

          // Background Text Entrance

          timeline.from(
            backgroundRef.current,
            {
              scale: 0.8,
              opacity: 0,
              x: -100,

              duration: 1,

              ease: "power2.out",
            },
            0
          );

          // Content Entrance

          timeline.from(
            contentRef.current,
            {
              x: 60,
              opacity: 0.3,

              duration: 1,

              ease: "power3.out",
            },
            0
          );

          // Price Animation

          timeline.from(
            priceRef.current,
            {
              scale: 0,
              rotation: -45,
              opacity: 0,

              duration: 0.8,

              ease: "back.out(1.7)",
            },
            0.2
          );

          // =====================================
          // PHASE 2 - INGREDIENTS EXPLOSION
          // =====================================

          timeline.fromTo(
            orbitRef.current,

            {
              scale: 0.3,
              opacity: 0,
            },

            {
              scale: 1,
              opacity: 1,

              duration: 1,

              ease: "power2.inOut",
            },

            1
          );

          ingredientElements.forEach(
            (element, index) => {

              timeline.fromTo(
                element,

                {
                  rotate: 0,
                  scale: 0.4,
                },

                {
                  rotate: ingredients[index].rotation,

                  scale: 1,

                  duration: 0.8,

                  ease: "power2.out",
                },

                1 + index * 0.025
              );

            }
          );

          // Pizza Rotation

          timeline.to(
            pizzaRef.current,
            {
              rotation: 180,

              scale: 1.05,

              duration: 1,

              ease: "none",
            },
            1
          );

          // =====================================
          // PHASE 3 - PIZZA ZOOM
          // =====================================

          timeline.to(
            pizzaRef.current,
            {
              rotation: 240,

              scale: 1.18,

              duration: 1,

              ease: "sine.inOut",
            },
            2
          );

          // Shadow Animation

          timeline.to(
            shadowRef.current,
            {
              scale: 1.15,
              opacity: 0.7,

              duration: 1,
            },
            2
          );

          // Background Parallax

          timeline.to(
            backgroundRef.current,
            {
              x: 120,
              scale: 1.15,

              duration: 2,

              ease: "none",
            },
            2
          );

          // =====================================
          // PHASE 4 - ORBITAL MOVEMENT
          // =====================================

          timeline.to(
            orbitRef.current,
            {
              rotation: 180,

              duration: 2,

              ease: "none",
            },
            2
          );

          timeline.to(
            pizzaRef.current,
            {
              rotation: 300,

              scale: 1.08,

              duration: 1,

              ease: "none",
            },
            3
          );

          // =====================================
          // PHASE 5 - FINAL ROTATION
          // =====================================

          timeline.to(
            pizzaRef.current,
            {
              rotation: 360,

              scale: 1,

              duration: 1,

              ease: "power2.inOut",
            },
            4
          );

          // Ingredients Return

          timeline.to(
            orbitRef.current,
            {
              scale: 0.65,
              opacity: 0,

              duration: 1,

              ease: "power2.inOut",
            },
            4
          );

          // Restore Shadow

          timeline.to(
            shadowRef.current,
            {
              scale: 1,
              opacity: 1,

              duration: 1,
            },
            4
          );

          // Decorative Leaves

          gsap.utils
            .toArray(".pizza-decoration")
            .forEach((leaf, index) => {

              gsap.to(leaf, {

                y: index % 2 === 0 ? -20 : 20,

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
  // PIZZA SECTION JSX
  // ==========================================

  return (

    <section
      className="pizza-section"
      id="pizza"
      ref={sectionRef}
    >

      {/* ======================================
          BACKGROUND DESIGN
      ====================================== */}

      <div className="pizza-bg-circle"></div>

      <div
        className="pizza-bg-text"
        ref={backgroundRef}
        aria-hidden="true"
      >
        PIZZA
      </div>

      {/* Decorative Leaves */}

      <div
        className="pizza-decoration pizza-leaf-one"
        aria-hidden="true"
      >

        <Leaf
          size={75}
          strokeWidth={1}
        />

      </div>

      <div
        className="pizza-decoration pizza-leaf-two"
        aria-hidden="true"
      >

        <Leaf
          size={55}
          strokeWidth={1}
        />

      </div>

      {/* ======================================
          MAIN CONTAINER
      ====================================== */}

      <div className="pizza-container">

        {/* ====================================
            LEFT SIDE PIZZA VISUAL
        ==================================== */}

        <div className="pizza-visual">

          {/* Background Rings */}

          <div
            className="pizza-ring pizza-ring-one"
          ></div>

          <div
            className="pizza-ring pizza-ring-two"
          ></div>

          <div
            className="pizza-ring pizza-ring-three"
          ></div>

          {/* Product Shadow */}

          <div
            className="pizza-shadow"
            ref={shadowRef}
          ></div>

          {/* ==================================
              MAIN PIZZA
          ================================== */}

          <div
            className="pizza-wrapper"
            ref={pizzaRef}
          >

            <img
              src="/images/pizza/pizza.png"
              alt="The Eleven 11 Cafe Special Veg Pizza"
              className="pizza-image"
              draggable="false"
              loading="lazy"
            />

          </div>

          {/* ==================================
              FLOATING INGREDIENTS
          ================================== */}

          <div
            className="pizza-orbit"
            ref={orbitRef}
            aria-hidden="true"
          >

            {ingredients.map((ingredient) => {

              const angle =
                ingredient.angle * Math.PI / 180;

              const radius = 43;

              const left =
                50 + Math.cos(angle) * radius;

              const top =
                50 + Math.sin(angle) * radius;

              return (

                <div
                  key={ingredient.id}
                  className="pizza-ingredient"
                  style={{
                    position: "absolute",

                    left: `${left}%`,

                    top: `${top}%`,

                    width: `${ingredient.size}%`,

                    translate: "-50% -50%",
                  }}
                >

                  <img
                    src={ingredient.image}
                    alt=""
                    className="pizza-ingredient-image"
                    draggable="false"
                    loading="lazy"
                  />

                </div>

              );

            })}

          </div>

          {/* ==================================
              PRICE BADGE
          ================================== */}

          <div
            className="pizza-price"
            ref={priceRef}
          >

            <span>Only</span>

            <h3>₹220</h3>

            <span>Special Pizza</span>

          </div>

        </div>

        {/* ====================================
            RIGHT SIDE CONTENT
        ==================================== */}

        <div
          className="pizza-content"
          ref={contentRef}
        >

          {/* Brand Label */}

          <div className="pizza-label">

            <span className="pizza-label-line"></span>

            THE ELEVEN 11 CAFE

          </div>

          {/* Main Heading */}

          <h2 className="pizza-heading">

            Every Slice.

            <br />

            <span>A Little</span>

            <br />

            <em>Happiness.</em>

          </h2>

          {/* Description */}

          <p className="pizza-description">

            Golden crust, melted cheese and
            colourful vegetable toppings.
            Grab a slice of our Special Pizza
            and share the happiness.

          </p>

          {/* Pizza Features */}

          <div className="pizza-features">

            <div className="pizza-feature">

              <div className="pizza-feature-icon">

                <Leaf
                  size={23}
                  strokeWidth={1.6}
                />

              </div>

              <span>Veg Pizza</span>

            </div>

            <div className="pizza-feature">

              <div className="pizza-feature-icon">

                <Flame
                  size={23}
                  strokeWidth={1.6}
                />

              </div>

              <span>Oven Baked</span>

            </div>

            <div className="pizza-feature">

              <div className="pizza-feature-icon">

                <Pizza
                  size={23}
                  strokeWidth={1.6}
                />

              </div>

              <span>Cheesy Bites</span>

            </div>

          </div>

          {/* Action Buttons */}

          <div className="pizza-buttons">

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

      </div>

      {/* ======================================
          SCROLL INDICATOR
      ====================================== */}

      <div className="pizza-scroll">

        <span>SCROLL TO EXPLORE</span>

        <ArrowDown
          size={20}
          strokeWidth={1.5}
        />

      </div>

    </section>

  );

}

export default PizzaSection;