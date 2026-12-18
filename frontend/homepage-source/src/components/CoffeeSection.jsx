import { useRef } from "react";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import {
  ArrowUpRight,
  Coffee,
  Snowflake,
  Milk,
  Bean,
} from "lucide-react";

import "../styles/CoffeeSection.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

function CoffeeSection() {

  const sectionRef = useRef(null);
  const coffeeRef = useRef(null);
  const contentRef = useRef(null);
  const backgroundRef = useRef(null);
  const priceRef = useRef(null);

  // Coffee Beans Data

  const beans = [
    { id: 1, size: 45 },
    { id: 2, size: 65 },
    { id: 3, size: 35 },
    { id: 4, size: 55 },
    { id: 5, size: 40 },
    { id: 6, size: 70 },
  ];

  // Coffee Ingredients

  const ingredients = [
    {
      icon: Coffee,
      title: "Rich Coffee",
    },
    {
      icon: Milk,
      title: "Creamy Milk",
    },
    {
      icon: Snowflake,
      title: "Ice Cream",
    },
  ];

  // GSAP Animations

  useGSAP(
    () => {

      const mm = gsap.matchMedia();

      mm.add(
        "(prefers-reduced-motion: no-preference)",
        () => {

          // Floating Coffee Beans

          gsap.utils
            .toArray(".coffee-bean-icon")
            .forEach((bean, index) => {

              gsap.to(bean, {
                y: index % 2 === 0 ? -25 : 25,

                x: index % 2 === 0 ? 12 : -12,

                rotation: index % 2 === 0 ? 25 : -25,

                duration: 3 + index * 0.4,

                repeat: -1,

                yoyo: true,

                ease: "sine.inOut",
              });

            });

          // Main Scroll Animation

          const timeline = gsap.timeline({

            scrollTrigger: {

              trigger: sectionRef.current,

              start: "top 80%",

              end: "bottom 10%",

              scrub: 1.2,

              invalidateOnRefresh: true,

            },

          });

          // Background Text Reveal

          timeline.from(
            backgroundRef.current,
            {
              opacity: 0,
              scale: 0.8,
              duration: 1,
              ease: "power2.out",
            },
            0
          );

          // Coffee Image Entrance

          timeline.from(
            coffeeRef.current,
            {
              x: () =>
                window.innerWidth < 768 ? 0 : -180,

              y: 100,

              scale: 0.65,

              rotation: -18,

              opacity: 0,

              duration: 1.5,

              ease: "power3.out",
            },
            0
          );

          // Coffee Beans Entrance

          timeline.from(
            ".coffee-bean",
            {
              scale: 0,
              opacity: 0,
              rotation: -90,

              stagger: 0.12,

              duration: 0.8,

              ease: "back.out(1.7)",
            },
            0.3
          );

          // Heading Reveal

          timeline.from(
            ".coffee-label",
            {
              y: 40,
              opacity: 0,
              duration: 0.7,
            },
            0.4
          );

          timeline.from(
            ".coffee-heading",
            {
              y: 80,
              opacity: 0,
              duration: 1,
              ease: "power3.out",
            },
            0.5
          );

          // Description Reveal

          timeline.from(
            ".coffee-description",
            {
              y: 50,
              opacity: 0,
              duration: 0.8,
            },
            0.7
          );

          // Ingredients Reveal

          timeline.from(
            ".coffee-ingredient",
            {
              y: 40,
              opacity: 0,
              scale: 0.8,

              stagger: 0.15,

              duration: 0.7,

              ease: "power2.out",
            },
            0.8
          );

          // Price Badge Entry

          timeline.from(
            priceRef.current,
            {
              scale: 0,
              opacity: 0,
              rotation: -45,

              duration: 0.8,

              ease: "back.out(1.7)",
            },
            0.9
          );

          // Buttons Reveal

          timeline.from(
            ".coffee-buttons",
            {
              y: 30,
              opacity: 0,
              duration: 0.6,
            },
            1
          );

          // Coffee Zoom Effect

          timeline.to(
            coffeeRef.current,
            {
              scale: 1.12,
              rotation: 5,

              duration: 1.3,

              ease: "none",
            },
            1.6
          );

          // Background Parallax

          timeline.to(
            backgroundRef.current,
            {
              x: 100,
              scale: 1.1,

              duration: 1.2,

              ease: "none",
            },
            1.6
          );

          // Exit Animation

          timeline.to(
            contentRef.current,
            {
              y: -60,
              opacity: 0.3,

              duration: 0.8,

              ease: "power2.in",
            },
            2.9
          );

          timeline.to(
            coffeeRef.current,
            {
              y: -100,
              rotation: 10,

              duration: 0.8,

              ease: "power2.in",
            },
            2.9
          );

        }
      );

      return () => mm.revert();

    },
    {
      scope: sectionRef,
    }
  );

  return (
    <section
      className="coffee-section"
      id="coffee"
      ref={sectionRef}
    >

      {/* ====================================
          BACKGROUND DESIGN
      ==================================== */}

      <div className="coffee-bg-circle"></div>

      <div
        className="coffee-bg-text"
        ref={backgroundRef}
        aria-hidden="true"
      >
        COFFEE
      </div>

      <div className="coffee-container">

        {/* ====================================
            LEFT SIDE PRODUCT
        ==================================== */}

        <div className="coffee-visual">

          {/* Decorative Rings */}

          <div className="coffee-ring ring-one"></div>

          <div className="coffee-ring ring-two"></div>

          <div className="coffee-ring ring-three"></div>

          {/* Floating Coffee Beans */}

          {beans.map((bean) => (

            <div
              key={bean.id}
              className={`coffee-bean bean-${bean.id}`}
              aria-hidden="true"
            >

              <Bean
                size={bean.size}
                strokeWidth={1.3}
                className="coffee-bean-icon"
              />

            </div>

          ))}

          {/* Main Coffee Product */}

          <div
            className="coffee-product"
            ref={coffeeRef}
          >

            <img
              src="/images/cold-coffee.png"
              alt="Cold Coffee with Vanilla Ice Cream"
              className="coffee-image"
              loading="lazy"
              draggable="false"
            />

            <div className="coffee-shadow"></div>

          </div>

          {/* Price Badge */}

          <div
            className="coffee-price"
            ref={priceRef}
          >

            <span>Only</span>

            <h3>₹90</h3>

            <span>With Ice Cream</span>

          </div>

        </div>

        {/* ====================================
            RIGHT SIDE CONTENT
        ==================================== */}

        <div
          className="coffee-content"
          ref={contentRef}
        >

          {/* Section Label */}

          <div className="coffee-label">

            <span className="coffee-label-line"></span>

            THE ELEVEN 11 CAFE

          </div>

          {/* Main Heading */}

          <h2 className="coffee-heading">

            Cold Coffee.

            <br />

            <span>Sweet</span>

            <br />

            <em>Escape.</em>

          </h2>

          {/* Description */}

          <p className="coffee-description">

            Rich coffee, creamy milk and a generous
            scoop of vanilla ice cream. A little
            sweetness for your everyday coffee break.

          </p>

          {/* Ingredients */}

          <div className="coffee-ingredients">

            {ingredients.map((item) => {

              const Icon = item.icon;

              return (

                <div
                  className="coffee-ingredient"
                  key={item.title}
                >

                  <div className="ingredient-icon">

                    <Icon
                      size={25}
                      strokeWidth={1.5}
                    />

                  </div>

                  <span>{item.title}</span>

                </div>

              );

            })}

          </div>

          {/* Product Buttons */}

          <div className="coffee-buttons">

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

    </section>
  );
}

export default CoffeeSection;