import {
  useState,
  useEffect,
  useCallback,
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

// ==========================================
// ANIMATED FOOD SECTIONS
// ==========================================

import Hero from "./components/Hero";
import CoffeeSection from "./components/CoffeeSection";
import BurgerSection from "./components/BurgerSection";
import PizzaSection from "./components/PizzaSection";

// ==========================================
// WEBSITE COMPONENTS
// ==========================================

import Menu from "./components/Menu";
import About from "./components/About";
import Gallery from "./components/Gallery";
import Reviews from "./components/Reviews";
import Contact from "./components/Contact";
import Footer from "./components/Footer";

// ==========================================
// MAIN APPLICATION
// ==========================================

function App() {

  // Preloader State

  const [isLoading, setIsLoading] = useState(true);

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

          <CoffeeSection />

          {/* SECTION 3 - EXPLODING BURGER */}

          <BurgerSection />

          {/* SECTION 4 - ROTATING PIZZA */}

          <PizzaSection />

          {/* SECTION 5 - INTERACTIVE MENU */}

          <Menu />

          {/* SECTION 6 - ABOUT US */}

          <About />

          {/* SECTION 7 - ANIMATED GALLERY */}

          <Gallery />

          {/* SECTION 8 - GUEST REVIEWS */}

          <Reviews />

          {/* SECTION 9 - CONTACT */}

          <Contact />

        </main>

        {/* ==================================
            PREMIUM FOOTER
        ================================== */}

        <Footer />

      </div>

    </>
  );
}

export default App;