import React, { useEffect } from "react";
import ReactDOM from "react-dom/client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import Lenis from "lenis";
import "lenis/dist/lenis.css";

import App from "./App.jsx";
import "./index.css";

// Register GSAP Plugins

gsap.registerPlugin(ScrollTrigger, useGSAP);

// Smooth Scrolling Component

function SmoothScroll({ children }) {

  useEffect(() => {

    // Keep native touch scrolling and respect reduced motion settings

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    );
    const coarsePointer = window.matchMedia("(pointer: coarse)");

    if (reducedMotion.matches || coarsePointer.matches) {
      return;
    }

    // Initialize Lenis

    const lenis = new Lenis({

      duration: 1.2,

      easing: (t) =>
        Math.min(1, 1.001 - Math.pow(2, -10 * t)),

      orientation: "vertical",

      gestureOrientation: "vertical",

      smoothWheel: true,

      wheelMultiplier: 1,

      touchMultiplier: 1.5,

      infinite: false,

      anchors: true,

      autoRaf: false,

    });

    // Connect Lenis with GSAP

    lenis.on("scroll", ScrollTrigger.update);

    // Animation Frame

    function update(time) {

      lenis.raf(time * 1000);

    }

    gsap.ticker.add(update);

    gsap.ticker.lagSmoothing(0);

    // Refresh ScrollTrigger

    ScrollTrigger.refresh();

    // Cleanup

    return () => {

      gsap.ticker.remove(update);

      lenis.off("scroll", ScrollTrigger.update);

      lenis.destroy();

    };

  }, []);

  return children;

}

// Render Application

ReactDOM.createRoot(
  document.getElementById("root")
).render(

  <React.StrictMode>

    <SmoothScroll>

      <App />

    </SmoothScroll>

  </React.StrictMode>

);