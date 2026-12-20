import { useRef } from "react";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";

import "../styles/Preloader.css";

gsap.registerPlugin(useGSAP);

// ==========================================
// THE ELEVEN 11 CAFE
// CINEMATIC PRELOADER
// ==========================================

function Preloader({ onComplete }) {

  const loaderRef = useRef(null);
  const contentRef = useRef(null);
  const liquidRef = useRef(null);
  const progressRef = useRef(null);
  const topCurtainRef = useRef(null);
  const bottomCurtainRef = useRef(null);

  useGSAP(
    () => {

      // =====================================
      // REDUCED MOTION SUPPORT
      // =====================================

      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;

      if (reducedMotion) {

        onComplete?.();

        return;

      }

      // =====================================
      // DISABLE SCROLL DURING LOADING
      // =====================================

      const previousOverflow =
        document.documentElement.style.overflow;

      document.documentElement.style.overflow =
        "hidden";

      // =====================================
      // STEAM ANIMATION
      // =====================================

      gsap.utils
        .toArray(".preloader-steam")
        .forEach((steam, index) => {

          gsap.fromTo(

            steam,

            {
              y: 8,
              opacity: 0,
            },

            {
              y: -14,

              opacity: 0.8,

              duration: 1.1,

              delay: index * 0.25,

              repeat: -1,

              yoyo: true,

              ease: "sine.inOut",

            }

          );

        });

      // =====================================
      // CIRCULAR RING ANIMATION
      // =====================================

      gsap.to(".preloader-ring-outer", {

        rotation: 360,

        duration: 12,

        repeat: -1,

        ease: "none",

      });

      gsap.to(".preloader-ring-inner", {

        rotation: -360,

        duration: 8,

        repeat: -1,

        ease: "none",

      });

      // =====================================
      // MAIN LOADING TIMELINE
      // =====================================

      const timeline = gsap.timeline({

        onComplete: () => {

          document.documentElement.style.overflow =
            previousOverflow;

          onComplete?.();

        },

      });

      // Coffee Cup Entrance

      timeline.from(
        ".preloader-cup-wrapper",

        {
          scale: 0.5,

          opacity: 0,

          y: 35,

          duration: 0.7,

          ease: "back.out(1.7)",
        },

        0
      );

      // Outer Rings Entrance

      timeline.from(
        ".preloader-ring",

        {
          scale: 0.7,

          opacity: 0,

          duration: 0.8,

          stagger: 0.12,

          ease: "power3.out",
        },

        0.15
      );

      // Coffee Filling Animation

      timeline.fromTo(
        liquidRef.current,

        {
          y: 95,
        },

        {
          y: 0,

          duration: 1.4,

          ease: "power2.inOut",
        },

        0.35
      );

      // Cafe Name Reveal

      timeline.from(
        ".preloader-title",

        {
          y: 35,

          opacity: 0,

          duration: 0.8,

          ease: "power3.out",
        },

        0.4
      );

      // Tagline Reveal

      timeline.from(
        ".preloader-tagline",

        {
          y: 20,

          opacity: 0,

          duration: 0.6,

          ease: "power3.out",
        },

        0.65
      );

      // Progress Bar Entrance

      timeline.from(
        ".preloader-progress-wrapper",

        {
          opacity: 0,

          y: 15,

          duration: 0.4,

          ease: "power2.out",
        },

        0.5
      );

      // Progress Bar Filling

      timeline.fromTo(
        progressRef.current,

        {
          scaleX: 0,

          transformOrigin: "left center",
        },

        {
          scaleX: 1,

          duration: 1.8,

          ease: "power2.inOut",
        },

        0.5
      );

      // Coffee Cup Final Bounce

      timeline.to(
        ".preloader-cup-wrapper",

        {
          scale: 1.08,

          duration: 0.25,

          yoyo: true,

          repeat: 1,

          ease: "sine.inOut",
        },

        1.65
      );

      // Complete Content Exit

      timeline.to(
        contentRef.current,

        {
          opacity: 0,

          scale: 0.92,

          y: -25,

          duration: 0.35,

          ease: "power3.inOut",
        },

        1.95
      );

      // Top Curtain Opening

      timeline.to(
        topCurtainRef.current,

        {
          yPercent: -101,

          duration: 0.65,

          ease: "power4.inOut",
        },

        2.15
      );

      // Bottom Curtain Opening

      timeline.to(
        bottomCurtainRef.current,

        {
          yPercent: 101,

          duration: 0.65,

          ease: "power4.inOut",
        },

        2.15
      );

      // Cleanup

      return () => {

        document.documentElement.style.overflow =
          previousOverflow;

      };

    },

    {
      scope: loaderRef,
    }
  );

  // ========================================
  // PRELOADER JSX
  // ========================================

  return (

    <div
      className="preloader"
      ref={loaderRef}
      role="status"
      aria-label="Loading The Eleven 11 Cafe"
      data-lenis-prevent=""
    >

      {/* ====================================
          TOP CURTAIN
      ==================================== */}

      <div
        className="preloader-curtain-top"
        ref={topCurtainRef}
      ></div>

      {/* ====================================
          BOTTOM CURTAIN
      ==================================== */}

      <div
        className="preloader-curtain-bottom"
        ref={bottomCurtainRef}
      ></div>

      {/* ====================================
          MAIN LOADING CONTENT
      ==================================== */}

      <div
        className="preloader-content"
        ref={contentRef}
      >

        {/* ==================================
            COFFEE ANIMATION AREA
        ================================== */}

        <div className="preloader-animation">

          {/* Outer Ring */}

          <div
            className="
              preloader-ring
              preloader-ring-outer
            "
          ></div>

          {/* Inner Ring */}

          <div
            className="
              preloader-ring
              preloader-ring-inner
            "
          ></div>

          {/* Coffee Cup */}

          <div className="preloader-cup-wrapper">

            <svg
              width="180"
              height="180"
              viewBox="0 0 200 200"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >

              {/* ============================
                  SVG DEFINITIONS
              ============================ */}

              <defs>

                {/* Coffee Gradient */}

                <linearGradient
                  id="preloaderCoffeeGradient"
                  x1="0%"
                  y1="0%"
                  x2="0%"
                  y2="100%"
                >

                  <stop
                    offset="0%"
                    stopColor="#10B981"
                  />

                  <stop
                    offset="50%"
                    stopColor="#087F6B"
                  />

                  <stop
                    offset="100%"
                    stopColor="#064E3B"
                  />

                </linearGradient>

                {/* Coffee Cup Clipping */}

                <clipPath id="preloaderCupClip">

                  <path
                    d="
                      M45 78
                      L155 78
                      L145 135
                      Q140 160 100 160
                      Q60 160 55 135
                      Z
                    "
                  />

                </clipPath>

              </defs>

              {/* ============================
                  STEAM LINE 1
              ============================ */}

              <path
                className="preloader-steam"
                d="
                  M75 61
                  C60 46 90 38 75 23
                "
                stroke="#087F6B"
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />

              {/* Steam Line 2 */}

              <path
                className="preloader-steam"
                d="
                  M100 58
                  C85 43 115 32 100 15
                "
                stroke="#064E3B"
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />

              {/* Steam Line 3 */}

              <path
                className="preloader-steam"
                d="
                  M125 61
                  C110 46 140 38 125 23
                "
                stroke="#087F6B"
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />

              {/* ============================
                  CUP HANDLE
              ============================ */}

              <path
                d="
                  M154 88
                  C190 80 192 132 148 130
                "
                stroke="#064E3B"
                strokeWidth="6"
                strokeLinecap="round"
                fill="none"
              />

              {/* ============================
                  CUP BACKGROUND
              ============================ */}

              <path
                d="
                  M45 78
                  L155 78
                  L145 135
                  Q140 160 100 160
                  Q60 160 55 135
                  Z
                "
                fill="#DDF5EB"
              />

              {/* ============================
                  LIQUID FILL
              ============================ */}

              <g clipPath="url(#preloaderCupClip)">

                <g ref={liquidRef}>

                  <path
                    d="
                      M20 88
                      Q45 78 70 88
                      T120 88
                      T170 88
                      L190 180
                      L20 180
                      Z
                    "
                    fill="url(#preloaderCoffeeGradient)"
                  />

                  {/* Liquid Wave Highlight */}

                  <path
                    d="
                      M20 88
                      Q45 78 70 88
                      T120 88
                      T170 88
                    "
                    stroke="#6EE7B7"
                    strokeWidth="3"
                    fill="none"
                  />

                </g>

              </g>

              {/* ============================
                  CUP OUTLINE
              ============================ */}

              <path
                d="
                  M45 78
                  L155 78
                  L145 135
                  Q140 160 100 160
                  Q60 160 55 135
                  Z
                "
                stroke="#064E3B"
                strokeWidth="5"
                strokeLinejoin="round"
                fill="none"
              />

              {/* ============================
                  CAFE LOGO INSIDE CUP
              ============================ */}

              <text
                x="100"
                y="135"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="40"
                fontWeight="700"
                fontStyle="italic"
                fontFamily="Georgia, serif"
              >
                11
              </text>

              {/* ============================
                  CUP PLATE
              ============================ */}

              <path
                d="
                  M30 174
                  Q100 190 170 174
                "
                stroke="#064E3B"
                strokeWidth="5"
                strokeLinecap="round"
                fill="none"
              />

              <path
                d="M40 172 L160 172"
                stroke="#087F6B"
                strokeWidth="4"
                strokeLinecap="round"
              />

            </svg>

          </div>

        </div>

        {/* ==================================
            CAFE NAME
        ================================== */}

        <h1 className="preloader-title">

          The Eleven{" "}

          <span>11 Cafe</span>

        </h1>

        {/* ==================================
            TAGLINE
        ================================== */}

        <p className="preloader-tagline">

          SIP. BITE. REPEAT.

        </p>

        {/* ==================================
            LOADING PROGRESS
        ================================== */}

        <div className="preloader-progress-wrapper">

          <div className="preloader-progress-track">

            <div
              className="preloader-progress-fill"
              ref={progressRef}
            ></div>

          </div>

          <span className="preloader-loading-text">

            Brewing something special...

          </span>

        </div>

      </div>

    </div>

  );

}

export default Preloader;