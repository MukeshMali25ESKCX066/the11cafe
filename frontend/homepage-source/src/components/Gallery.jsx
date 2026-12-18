import {
  useState,
  useRef,
  useEffect,
} from "react";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

import {
  X,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  ArrowUpRight,
  ImageOff,
} from "lucide-react";

import "../styles/Gallery.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

// ==========================================
// GALLERY IMAGES DATA
// ==========================================

const galleryImages = [

  {
    id: 1,
    name: "Special Pizza",
    image: "/images/gallery/pizza.png",
    category: "Pizza",
    price: 220,
  },

  {
    id: 2,
    name: "Cold Coffee with Ice Cream",
    image: "/images/gallery/coffee.png",
    category: "Beverages",
    price: 90,
  },

  {
    id: 3,
    name: "Cheese Burger",
    image: "/images/gallery/burger.png",
    category: "Burger",
    price: 70,
  },

  {
    id: 4,
    name: "Special Tandoori Chai",
    image: "/images/gallery/chai.png",
    category: "Chai",
    price: 40,
  },

  {
    id: 5,
    name: "Veg Cheese Sandwich",
    image: "/images/gallery/sandwich.png",
    category: "Sandwich",
    price: 70,
  },

  {
    id: 6,
    name: "Peri Peri Fries",
    image: "/images/gallery/fries.png",
    category: "Fries",
    price: 90,
  },

  {
    id: 7,
    name: "Oreo Shake",
    image: "/images/gallery/oreo.png",
    category: "Shakes",
    price: 120,
  },

  {
    id: 8,
    name: "Cheese Maggi",
    image: "/images/gallery/maggi.png",
    category: "Maggi",
    price: 80,
  },

  {
    id: 9,
    name: "Cheese Garlic Bread",
    image: "/images/gallery/garlic-bread.png",
    category: "Garlic Bread",
    price: 130,
  },

];

// ==========================================
// GALLERY COLUMNS
// ==========================================

const galleryColumns = [

  [
    galleryImages[0],
    galleryImages[3],
    galleryImages[6],
  ],

  [
    galleryImages[1],
    galleryImages[4],
    galleryImages[7],
  ],

  [
    galleryImages[2],
    galleryImages[5],
    galleryImages[8],
  ],

];

// ==========================================
// GALLERY IMAGE COMPONENT
// ==========================================

function GalleryImage({ item, onOpen }) {

  const [imageError, setImageError] =
    useState(false);

  return (

    <button
      type="button"
      className="gallery-card"
      onClick={() => onOpen(item.id - 1)}
      aria-label={`View ${item.name}`}
    >

      {/* Food Image */}

      {!imageError ? (

        <img
          src={item.image}
          alt={item.name}
          className="gallery-image"
          loading="lazy"
          decoding="async"
          draggable="false"
          width="800"
          height="1000"
          onError={() => setImageError(true)}
        />

      ) : (

        <div className="gallery-image-fallback">

          <ImageOff
            size={45}
            strokeWidth={1.3}
          />

          <span>{item.name}</span>

        </div>

      )}

      {/* Hover Overlay */}

      <div className="gallery-overlay">

        {/* Expand Icon */}

        <div className="gallery-expand-icon">

          <Maximize2
            size={22}
            strokeWidth={1.7}
          />

        </div>

        {/* Product Information */}

        <div className="gallery-card-content">

          <span className="gallery-card-category">

            {item.category}

          </span>

          <h3>{item.name}</h3>

          <span className="gallery-card-price">

            ₹{item.price}

          </span>

        </div>

      </div>

    </button>

  );

}

// ==========================================
// MAIN GALLERY COMPONENT
// ==========================================

function Gallery() {

  // ========================================
  // REFS
  // ========================================

  const sectionRef = useRef(null);
  const gridRef = useRef(null);
  const dialogRef = useRef(null);

  const touchStartRef = useRef(null);

  // ========================================
  // STATES
  // ========================================

  const [activeIndex, setActiveIndex] =
    useState(null);

  const [previewError, setPreviewError] =
    useState(false);

  // ========================================
  // OPEN IMAGE PREVIEW
  // ========================================

  const openImage = (index) => {

    setPreviewError(false);

    setActiveIndex(index);

    if (!dialogRef.current?.open) {

      dialogRef.current?.showModal();

    }

  };

  // ========================================
  // CLOSE IMAGE PREVIEW
  // ========================================

  const closeImage = () => {

    dialogRef.current?.close();

    setActiveIndex(null);

    setPreviewError(false);

  };

  // ========================================
  // NEXT IMAGE
  // ========================================

  const nextImage = () => {

    setPreviewError(false);

    setActiveIndex((current) => {

      if (current === null) return null;

      return (
        (current + 1) % galleryImages.length
      );

    });

  };

  // ========================================
  // PREVIOUS IMAGE
  // ========================================

  const previousImage = () => {

    setPreviewError(false);

    setActiveIndex((current) => {

      if (current === null) return null;

      return (
        (current - 1 + galleryImages.length) %
        galleryImages.length
      );

    });

  };

  // ========================================
  // KEYBOARD NAVIGATION
  // ========================================

  const handleKeyboard = (event) => {

    if (event.key === "ArrowRight") {

      event.preventDefault();

      nextImage();

    }

    if (event.key === "ArrowLeft") {

      event.preventDefault();

      previousImage();

    }

  };

  // ========================================
  // MOBILE SWIPE CONTROLS
  // ========================================

  const handleTouchStart = (event) => {

    touchStartRef.current = {

      x: event.touches[0].clientX,

      y: event.touches[0].clientY,

    };

  };

  const handleTouchEnd = (event) => {

    if (!touchStartRef.current) return;

    const touchEndX =
      event.changedTouches[0].clientX;

    const touchEndY =
      event.changedTouches[0].clientY;

    const differenceX =
      touchStartRef.current.x - touchEndX;

    const differenceY =
      touchStartRef.current.y - touchEndY;

    touchStartRef.current = null;

    if (
      Math.abs(differenceX) <
      Math.abs(differenceY)
    ) {

      return;

    }

    if (differenceX > 50) {

      nextImage();

    }

    if (differenceX < -50) {

      previousImage();

    }

  };

  // ========================================
  // PREVENT BACKGROUND SCROLL
  // ========================================

  const isPreviewOpen = activeIndex !== null;

  useEffect(() => {

    if (!isPreviewOpen) return;

    const previousOverflow =
      document.documentElement.style.overflow;

    document.documentElement.style.overflow =
      "hidden";

    return () => {

      document.documentElement.style.overflow =
        previousOverflow;

    };

  }, [isPreviewOpen]);

  // ========================================
  // GSAP GALLERY ANIMATIONS
  // ========================================

  useGSAP(
    () => {

      const mm = gsap.matchMedia();

      // ====================================
      // HEADING ANIMATION
      // ====================================

      mm.add(
        "(prefers-reduced-motion: no-preference)",
        () => {

          const timeline = gsap.timeline({

            scrollTrigger: {

              trigger: sectionRef.current,

              start: "top 80%",

              once: true,

            },

          });

          timeline.from(
            ".gallery-label",
            {
              y: 35,
              opacity: 0,

              duration: 0.8,

              ease: "power3.out",
            }
          );

          timeline.from(
            ".gallery-heading",
            {
              y: 70,

              opacity: 0,

              duration: 1,

              ease: "power3.out",
            },
            "-=0.5"
          );

          timeline.from(
            ".gallery-description",
            {
              y: 30,

              opacity: 0,

              duration: 0.8,

              ease: "power3.out",
            },
            "-=0.6"
          );

        }
      );

      // ====================================
      // DESKTOP PARALLAX ANIMATION
      // ====================================

      mm.add(
        "(min-width: 768px) and " +
        "(prefers-reduced-motion: no-preference)",

        () => {

          const columns = gsap.utils.toArray(
            ".gallery-column"
          );

          // Left Column

          gsap.fromTo(
            columns[0],

            {
              yPercent: 6,
            },

            {
              yPercent: -6,

              ease: "none",

              scrollTrigger: {

                trigger: gridRef.current,

                start: "top bottom",

                end: "bottom top",

                scrub: 1.2,

                invalidateOnRefresh: true,

              },
            }
          );

          // Middle Column - Reverse Movement

          gsap.fromTo(
            columns[1],

            {
              yPercent: -9,
            },

            {
              yPercent: 9,

              ease: "none",

              scrollTrigger: {

                trigger: gridRef.current,

                start: "top bottom",

                end: "bottom top",

                scrub: 1.5,

                invalidateOnRefresh: true,

              },
            }
          );

          // Right Column

          gsap.fromTo(
            columns[2],

            {
              yPercent: 10,
            },

            {
              yPercent: -10,

              ease: "none",

              scrollTrigger: {

                trigger: gridRef.current,

                start: "top bottom",

                end: "bottom top",

                scrub: 0.8,

                invalidateOnRefresh: true,

              },
            }
          );

        }
      );

      // ====================================
      // MOBILE IMAGE REVEAL
      // ====================================

      mm.add(
        "(max-width: 767px) and " +
        "(prefers-reduced-motion: no-preference)",

        () => {

          const cards =
            gsap.utils.toArray(".gallery-card");

          cards.forEach((card) => {

            gsap.from(card, {

              y: 45,

              opacity: 0,

              scale: 0.95,

              duration: 0.8,

              ease: "power3.out",

              scrollTrigger: {

                trigger: card,

                start: "top 90%",

                once: true,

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
  // CURRENT SELECTED IMAGE
  // ========================================

  const currentImage =
    activeIndex !== null
      ? galleryImages[activeIndex]
      : null;

  // ========================================
  // GALLERY JSX
  // ========================================

  return (

    <section
      className="gallery-section"
      id="gallery"
      ref={sectionRef}
    >

      {/* ====================================
          BACKGROUND DESIGN
      ==================================== */}

      <div
        className="gallery-background-text"
        aria-hidden="true"
      >
        GALLERY
      </div>

      <div className="gallery-bg-circle"></div>

      {/* ====================================
          MAIN CONTAINER
      ==================================== */}

      <div className="gallery-container">

        {/* ==================================
            HEADER
        ================================== */}

        <div className="gallery-header">

          <div className="gallery-label">

            <span className="gallery-label-line">
            </span>

            THE ELEVEN 11 CAFE

            <span className="gallery-label-line">
            </span>

          </div>

          <h2 className="gallery-heading">

            A Taste of{" "}

            <span>Eleven.</span>

          </h2>

          <p className="gallery-description">

            Explore our favourite flavours,
            from a comforting cup of chai
            to a perfectly cheesy pizza.

          </p>

        </div>

        {/* ==================================
            PARALLAX GALLERY GRID
        ================================== */}

        <div
          className="gallery-grid"
          ref={gridRef}
        >

          {galleryColumns.map(
            (column, columnIndex) => (

              <div
                key={columnIndex}
                className={
                  `gallery-column ` +
                  `gallery-column-${columnIndex + 1}`
                }
              >

                {column.map((item) => (

                  <GalleryImage
                    key={item.id}
                    item={item}
                    onOpen={openImage}
                  />

                ))}

              </div>

            )
          )}

        </div>

        {/* ==================================
            GALLERY BOTTOM
        ================================== */}

        <div className="gallery-bottom">

          <span className="gallery-bottom-label">

            GOOD FOOD. GOOD MOOD.

          </span>

          <h3>

            Hungry{" "}

            <span>Already?</span>

          </h3>

          <a
            href="#menu"
            className="btn-primary"
          >

            Explore Our Menu

            <ArrowUpRight size={20} />

          </a>

        </div>

      </div>

      {/* ====================================
          FULLSCREEN IMAGE VIEWER
      ==================================== */}

      <dialog
        ref={dialogRef}
        className="gallery-lightbox"
        aria-label="Food gallery preview"
        data-lenis-prevent=""
        onKeyDown={handleKeyboard}
        onClose={() => {

          setActiveIndex(null);

          setPreviewError(false);

        }}
        onClick={(event) => {

          if (
            event.target === dialogRef.current
          ) {

            closeImage();

          }

        }}
      >

        {currentImage && (

          <div className="lightbox-container">

            {/* Close Button */}

            <button
              type="button"
              className="lightbox-close"
              onClick={closeImage}
              aria-label="Close image preview"
            >

              <X size={28} />

            </button>

            {/* Previous Image */}

            <button
              type="button"
              className="lightbox-nav lightbox-prev"
              onClick={previousImage}
              aria-label="Previous image"
            >

              <ChevronLeft size={32} />

            </button>

            {/* Main Image */}

            <div
              className="lightbox-content"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              onTouchCancel={() => {
                touchStartRef.current = null;
              }}
            >

              {!previewError ? (

                <img
                  key={currentImage.id}
                  src={currentImage.image}
                  alt={currentImage.name}
                  className="lightbox-image"
                  draggable="false"
                  onError={() =>
                    setPreviewError(true)
                  }
                />

              ) : (

                <div className="lightbox-error">

                  <ImageOff size={60} />

                  <p>Image unavailable</p>

                </div>

              )}

              {/* Product Information */}

              <div
                className="lightbox-info"
                aria-live="polite"
              >

                <div>

                  <span className="lightbox-category">

                    {currentImage.category}

                  </span>

                  <h3>

                    {currentImage.name}

                  </h3>

                </div>

                <div className="lightbox-price">

                  ₹{currentImage.price}

                </div>

              </div>

              {/* Image Counter */}

              <div className="lightbox-counter">

                {String(activeIndex + 1)
                  .padStart(2, "0")}

                {" / "}

                {String(galleryImages.length)
                  .padStart(2, "0")}

              </div>

            </div>

            {/* Next Image */}

            <button
              type="button"
              className="lightbox-nav lightbox-next"
              onClick={nextImage}
              aria-label="Next image"
            >

              <ChevronRight size={32} />

            </button>

          </div>

        )}

      </dialog>

    </section>

  );

}

export default Gallery;