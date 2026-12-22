import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";

import { ScrollTrigger } from "gsap/ScrollTrigger";

// ==========================================
// PRELOADER
// ==========================================

import Preloader from "./components/Preloader";

// ==========================================
// NAVIGATION
// ==========================================

import Navbar from "./components/Navbar";

import Hero from "./components/Hero";

const CoffeeSection = lazy(() => import("./components/CoffeeSection"));
const BurgerSection = lazy(() => import("./components/BurgerSection"));
const PizzaSection = lazy(() => import("./components/PizzaSection"));
const Menu = lazy(() => import("./components/Menu"));
const About = lazy(() => import("./components/About"));
const Gallery = lazy(() => import("./components/Gallery"));
const Reviews = lazy(() => import("./components/Reviews"));
const Contact = lazy(() => import("./components/Contact"));
const Footer = lazy(() => import("./components/Footer"));
const PolicyPage = lazy(() => import("./components/PolicyPage"));

function DeferredSection({ id, children, minHeight = "100svh" }) {
  const sectionRef = useRef(null);
  const [isNearViewport, setIsNearViewport] = useState(false);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || !("IntersectionObserver" in window)) {
      setIsNearViewport(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: "500px 0px" }
    );

    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isNearViewport) return undefined;
    const frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(frame);
  }, [isNearViewport]);

  return (
    <div
      id={id}
      ref={sectionRef}
      className="homepage-deferred-section"
      style={{ minHeight }}
      data-home-nav-section
    >
      {isNearViewport ? (
        <Suspense fallback={<div className="homepage-section-loading" aria-hidden="true" />}>
          {children}
        </Suspense>
      ) : null}
    </div>
  );
}

// ==========================================
// MAIN APPLICATION
// ==========================================

function App() {

  const policySlug = new URLSearchParams(window.location.search).get("policy");

  // Preloader State

  const [isLoading, setIsLoading] = useState(!policySlug);

  // ========================================
  // PRELOADER COMPLETE
  // ========================================

  const handleLoadingComplete = useCallback(() => {

    setIsLoading(false);

  }, []);

  // ========================================
  // REFRESH GSAP AFTER LOADING
  // ========================================

  useEffect(() => {

    if (isLoading) return;

    const frame = requestAnimationFrame(() => {

      ScrollTrigger.refresh();

    });

    return () => {

      cancelAnimationFrame(frame);

    };

  }, [isLoading]);

  // ========================================
  // LOADING SAFETY TIMEOUT
  // ========================================

  useEffect(() => {

    if (!isLoading) return;

    const timer = setTimeout(() => {

      setIsLoading(false);

    }, 6000);

    return () => {

      clearTimeout(timer);

    };

  }, [isLoading]);

  if (policySlug) {
    return (
      <div className="website-wrapper policy-website">
        <Suspense fallback={<main className="policy-page" role="status">Loading page…</main>}>
          <PolicyPage slug={policySlug} />
        </Suspense>
        <Suspense fallback={<footer className="footer" />}>
          <Footer />
        </Suspense>
      </div>
    );
  }

  // ========================================
  // MAIN WEBSITE JSX
  // ========================================

  return (
    <>

      {/* ====================================
          CINEMATIC PRELOADER
      ==================================== */}

      {isLoading && (

        <Preloader
          onComplete={handleLoadingComplete}
        />

      )}

      {/* ====================================
          WEBSITE WRAPPER
      ==================================== */}

      <div
        className="website-wrapper"
        inert={isLoading}
        aria-busy={isLoading}
      >

        {/* ==================================
            PREMIUM NAVBAR
        ================================== */}

        <Navbar />

        {/* ==================================
            MAIN WEBSITE
        ================================== */}

        <main>

          {/* SECTION 1 - KULHAD CHAI */}

          <Hero />

          {/* SECTION 2 - COLD COFFEE */}

          <DeferredSection id="coffee"><CoffeeSection /></DeferredSection>

          {/* SECTION 3 - EXPLODING BURGER */}

          <DeferredSection id="burger"><BurgerSection /></DeferredSection>

          {/* SECTION 4 - ROTATING PIZZA */}

          <DeferredSection id="pizza"><PizzaSection /></DeferredSection>

          {/* SECTION 5 - INTERACTIVE MENU */}

          <DeferredSection id="menu" minHeight="120svh"><Menu /></DeferredSection>

          {/* SECTION 6 - ABOUT US */}

          <DeferredSection id="about"><About /></DeferredSection>

          {/* SECTION 7 - ANIMATED GALLERY */}

          <DeferredSection id="gallery"><Gallery /></DeferredSection>

          {/* SECTION 8 - GUEST REVIEWS */}

          <DeferredSection id="reviews"><Reviews /></DeferredSection>

          {/* SECTION 9 - CONTACT */}

          <DeferredSection id="contact"><Contact /></DeferredSection>

        </main>

        {/* ==================================
            PREMIUM FOOTER
        ================================== */}

        <DeferredSection id="footer" minHeight="320px"><Footer /></DeferredSection>

      </div>

    </>
  );
}

export default App;