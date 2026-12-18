import {
  useEffect,
  useState,
  useMemo,
  useRef,
} from "react";

import {
  Search,
  X,
  Phone,
  ArrowUpRight,
  ChevronDown,
  SlidersHorizontal,
  RotateCcw,
  UtensilsCrossed,
} from "lucide-react";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";

import {
  getCategoryFallbackImage,
  originalHomepageMenu,
  withOriginalHomepageMenu,
} from "../data/menuCatalog.js";
import "../styles/Menu.css";

gsap.registerPlugin(useGSAP);

function getCategoryIcon(category) {

  const name = String(category || "").toLowerCase();

  if (name.includes("chai") || name.includes("tea")) return "☕";
  if (name.includes("coffee") || name.includes("beverage") || name.includes("drink")) return "🧋";
  if (name.includes("shake")) return "🥤";
  if (name.includes("pizza")) return "🍕";
  if (name.includes("burger")) return "🍔";
  if (name.includes("sandwich")) return "🥪";
  if (name.includes("fries")) return "🍟";
  if (name.includes("maggi")) return "🍜";
  if (name.includes("patties") || name.includes("patty")) return "🥐";
  if (name.includes("bread") || name.includes("bun")) return "🥖";
  if (name.includes("potato")) return "🥔";

  return "🍽️";

}

// ==========================================
// FOOD IMAGE WITH FALLBACK
// ==========================================

function FoodImage({ item, categoryIcon }) {

  const [fallbackUsed, setFallbackUsed] =
    useState(false);
  const [imageError, setImageError] =
    useState(false);

  const primaryImage = item.image || item.fallbackImage;
  const image = fallbackUsed ? item.fallbackImage : primaryImage;

  if (imageError || !image) {

    return (

      <div className="menu-image-fallback">

        <span
          className="fallback-emoji"
          aria-hidden="true"
        >
          {categoryIcon || "🍽️"}
        </span>

        <span className="fallback-brand">
          THE ELEVEN 11 CAFE
        </span>

      </div>

    );

  }

  return (

    <img
      src={image}
      alt={item.name}
      className="menu-food-image"
      loading="lazy"
      decoding="async"
      onError={() => {
        if (!fallbackUsed && item.fallbackImage && item.fallbackImage !== primaryImage) {
          setFallbackUsed(true);
        } else {
          setImageError(true);
        }
      }}
    />

  );

}

// ==========================================
// MAIN MENU COMPONENT
// ==========================================

function Menu() {

  // ========================================
  // REFS
  // ========================================

  const menuRef = useRef(null);
  const gridRef = useRef(null);
  const searchRef = useRef(null);

  // ========================================
  // STATES
  // ========================================

  const [activeCategory, setActiveCategory] =
    useState("all");

  const [searchQuery, setSearchQuery] =
    useState("");

  const [sortBy, setSortBy] =
    useState("default");

  const [visibleCount, setVisibleCount] =
    useState(8);

  const [menuData, setMenuData] = useState(originalHomepageMenu);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState("");

  useEffect(() => {

    let active = true;

    async function loadMenu() {

      try {

        const response = await fetch("/api/public/menu", {
          cache: "no-store",
        });
        const data = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(data?.error || `Menu request failed (${response.status})`);
        }

        if (!Array.isArray(data)) {
          throw new Error("The menu response was invalid.");
        }

        const items = data.map((item) => ({
          id: item.id,
          name: String(item.name || ""),
          category: String(item.category || "Other").trim() || "Other",
          description: String(item.description || ""),
          price: Number(item.price),
          image: item.image_url || "",
          fallbackImage: getCategoryFallbackImage(item.category),
        }));

        if (items.some((item) => !item.name || !Number.isFinite(item.price))) {
          throw new Error("The menu contains an invalid item.");
        }

        if (active) {
          setMenuData(withOriginalHomepageMenu(items));
          setMenuError("");
        }

      } catch (error) {

        if (active) {
          setMenuError(error instanceof Error ? error.message : "Could not load the menu.");
        }

      } finally {

        if (active) setMenuLoading(false);

      }

    }

    loadMenu();

    const timer = window.setInterval(loadMenu, 30000);
    window.addEventListener("focus", loadMenu);

    return () => {

      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", loadMenu);

    };

  }, []);

  const categories = useMemo(() => {

    const names = [...new Set(menuData.map((item) => item.category))];

    return [
      { id: "all", name: "All Items", icon: "🍽️" },
      ...names.map((name) => ({
        id: name,
        name,
        icon: getCategoryIcon(name),
      })),
    ];

  }, [menuData]);

  useEffect(() => {

    if (activeCategory !== "all"
      && !categories.some((category) => category.id === activeCategory)) {
      setActiveCategory("all");
    }

  }, [activeCategory, categories]);

  // ========================================
  // SEARCH AND CATEGORY FILTER
  // ========================================

  const filteredItems = useMemo(() => {

    let result = [...menuData];

    // Category Filter

    if (activeCategory !== "all") {

      result = result.filter(
        (item) => item.category === activeCategory
      );

    }

    // Search Filter

    const query = searchQuery
      .trim()
      .toLowerCase();

    if (query) {

      result = result.filter((item) => {

        const category = categories.find(
          (category) =>
            category.id === item.category
        );

        return (

          item.name
            .toLowerCase()
            .includes(query)

          ||

          item.description
            .toLowerCase()
            .includes(query)

          ||

          category?.name
            .toLowerCase()
            .includes(query)

        );

      });

    }

    // Price Sorting

    if (sortBy === "low-high") {

      result.sort(
        (a, b) => a.price - b.price
      );

    }

    if (sortBy === "high-low") {

      result.sort(
        (a, b) => b.price - a.price
      );

    }

    // Alphabetical Sorting

    if (sortBy === "a-z") {

      result.sort(
        (a, b) => a.name.localeCompare(b.name)
      );

    }

    return result;

  }, [activeCategory, searchQuery, sortBy, menuData, categories]);

  // ========================================
  // VISIBLE FOOD ITEMS
  // ========================================

  const visibleItems = filteredItems.slice(
    0,
    visibleCount
  );

  // ========================================
  // CATEGORY CHANGE
  // ========================================

  const handleCategoryChange = (categoryId) => {

    setActiveCategory(categoryId);

    setVisibleCount(8);

  };

  // ========================================
  // SEARCH CHANGE
  // ========================================

  const handleSearch = (event) => {

    setSearchQuery(event.target.value);

    setVisibleCount(8);

  };

  // ========================================
  // SORT CHANGE
  // ========================================

  const handleSortChange = (event) => {

    setSortBy(event.target.value);

    setVisibleCount(8);

  };

  // ========================================
  // CLEAR SEARCH
  // ========================================

  const clearSearch = () => {

    setSearchQuery("");

    setVisibleCount(8);

    searchRef.current?.focus();

  };

  // ========================================
  // RESET ALL FILTERS
  // ========================================

  const resetFilters = () => {

    setActiveCategory("all");

    setSearchQuery("");

    setSortBy("default");

    setVisibleCount(8);

  };

  // ========================================
  // LOAD MORE
  // ========================================

  const loadMore = () => {

    setVisibleCount(
      (previous) => previous + 8
    );

  };

  // ========================================
  // CATEGORY COUNT
  // ========================================

  const getCategoryCount = (categoryId) => {

    if (categoryId === "all") {

      return menuData.length;

    }

    return menuData.filter(
      (item) => item.category === categoryId
    ).length;

  };

  // ========================================
  // GSAP CARD ANIMATION
  // ========================================

  useGSAP(
    () => {

      if (!gridRef.current) return;

      const cards =
        gridRef.current.querySelectorAll(
          ".menu-card"
        );

      if (!cards.length) return;

      if (
        window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches
      ) {
        return;
      }

      gsap.fromTo(

        cards,

        {
          opacity: 0,
          y: 28,
          scale: 0.97,
        },

        {
          opacity: 1,
          y: 0,
          scale: 1,

          duration: 0.45,

          stagger: {
            amount: 0.35,
          },

          ease: "power3.out",

          clearProps: "transform,opacity",
        }

      );

    },

    {
      scope: menuRef,

      dependencies: [
        activeCategory,
        searchQuery,
        sortBy,
        visibleCount,
        menuData,
      ],

      revertOnUpdate: true,
    }

  );

  // ========================================
  // MENU JSX
  // ========================================

  return (

    <section
      className="menu-section"
      id="menu"
      ref={menuRef}
    >

      {/* BACKGROUND DESIGN */}

      <div
        className="menu-background-circle"
        aria-hidden="true"
      ></div>

      <div
        className="menu-background-text"
        aria-hidden="true"
      >
        MENU
      </div>

      <div className="menu-container">

        {/* ==================================
            MENU HEADING
        ================================== */}

        <div className="menu-header">

          <div className="menu-label">

            <span className="menu-label-line"></span>

            THE ELEVEN 11 CAFE

            <span className="menu-label-line"></span>

          </div>

          <h2 className="menu-title">

            Explore Our{" "}

            <span>Menu.</span>

          </h2>

          <p className="menu-description">

            From a warm cup of chai to a cheesy
            slice of pizza, find something for
            every craving.

          </p>

        </div>

        {/* ==================================
            SEARCH AND SORT BAR
        ================================== */}

        <div className="menu-toolbar">

          {/* Search Box */}

          <div className="menu-search">

            <Search
              size={22}
              strokeWidth={1.8}
              className="menu-search-icon"
            />

            <input
              ref={searchRef}
              type="search"
              placeholder="Search pizza, coffee, burger..."
              value={searchQuery}
              onChange={handleSearch}
              aria-label="Search food items"
            />

            {searchQuery && (

              <button
                type="button"
                className="search-clear-btn"
                onClick={clearSearch}
                aria-label="Clear search"
              >

                <X size={18} />

              </button>

            )}

          </div>

          {menuLoading && (
            <p className="menu-feed-message" role="status">
              Loading the latest menu…
            </p>
          )}

          {menuError && (
            <p className="menu-feed-message menu-feed-error" role="alert">
              {menuData.length
                ? `Could not refresh the menu. Showing the last loaded items. ${menuError}`
                : `Could not load the menu. ${menuError}`}
            </p>
          )}

          {/* Sort Dropdown */}

          <div className="menu-sort">

            <SlidersHorizontal
              size={19}
              strokeWidth={1.8}
            />

            <select
              value={sortBy}
              onChange={handleSortChange}
              aria-label="Sort menu items"
            >

              <option value="default">
                Default Order
              </option>

              <option value="low-high">
                Price: Low to High
              </option>

              <option value="high-low">
                Price: High to Low
              </option>

              <option value="a-z">
                Name: A to Z
              </option>

            </select>

            <ChevronDown
              size={18}
              className="sort-arrow"
            />

          </div>

        </div>

        {/* ==================================
            CATEGORY FILTERS
        ================================== */}

        <div
          className="menu-categories"
          role="group"
          aria-label="Food categories"
        >

          {categories.map((category) => (

            <button
              type="button"
              key={category.id}
              className={`category-btn ${
                activeCategory === category.id
                  ? "category-active"
                  : ""
              }`}
              onClick={() =>
                handleCategoryChange(category.id)
              }
              aria-pressed={
                activeCategory === category.id
              }
            >

              <span
                className="category-icon"
                aria-hidden="true"
              >
                {category.icon}
              </span>

              <span className="category-name">

                {category.name}

              </span>

              <span className="category-count">

                {getCategoryCount(category.id)}

              </span>

            </button>

          ))}

        </div>

        {/* ==================================
            SEARCH RESULTS INFO
        ================================== */}

        <div className="menu-results-bar">

          <p
            className="menu-results-count"
            aria-live="polite"
          >

            Showing{" "}

            <strong>
              {visibleItems.length}
            </strong>

            {" "}of{" "}

            <strong>
              {filteredItems.length}
            </strong>

            {" "}items

          </p>

          {(activeCategory !== "all" ||
            searchQuery ||
            sortBy !== "default") && (

            <button
              type="button"
              className="menu-reset-btn"
              onClick={resetFilters}
            >

              <RotateCcw size={16} />

              Reset Filters

            </button>

          )}

        </div>

        {/* ==================================
            FOOD CARD GRID
        ================================== */}

        <div
          className="menu-grid"
          ref={gridRef}
        >

          {visibleItems.map((item) => {

            const category = categories.find(
              (category) =>
                category.id === item.category
            );

            return (

              <article
                className="menu-card"
                key={item.id}
              >

                {/* IMAGE AREA */}

                <div className="menu-card-image">

                  {/* Featured Badge */}

                  {/* Product Image */}

                  <FoodImage
                    item={item}
                    categoryIcon={category?.icon}
                  />

                </div>

                {/* CARD CONTENT */}

                <div className="menu-card-content">

                  {/* Category */}

                  <span className="menu-card-category">

                    {category?.name}

                  </span>

                  {/* Name */}

                  <h3 className="menu-card-title">

                    {item.name}

                  </h3>

                  {/* Description */}

                  <p className="menu-card-description">

                    {item.description}

                  </p>

                  {/* Bottom Area */}

                  <div className="menu-card-bottom">

                    {/* Price */}

                    <div className="menu-card-price">

                      <span className="currency">
                        ₹
                      </span>

                      {item.price}

                    </div>

                    {/* Call Button */}

                    <a
                      href="tel:+919256468048"
                      className="menu-card-action"
                      aria-label={`Call cafe about ${item.name}`}
                      title="Call Cafe"
                    >

                      <Phone
                        size={19}
                        strokeWidth={1.8}
                      />

                    </a>

                  </div>

                </div>

              </article>

            );

          })}

        </div>

        {/* ==================================
            NO RESULTS FOUND
        ================================== */}

        {!menuLoading && !menuError && filteredItems.length === 0 && (

          <div className="menu-empty">

            <div className="menu-empty-icon">

              <UtensilsCrossed
                size={65}
                strokeWidth={1.2}
              />

            </div>

            <h3>{menuData.length ? "No Food Items Found" : "No Menu Items Available"}</h3>

            <p>

              Try searching for another item
              or select a different category.

            </p>

            <button
              type="button"
              className="btn-primary"
              onClick={resetFilters}
            >

              <RotateCcw size={18} />

              Show All Items

            </button>

          </div>

        )}

        {/* ==================================
            LOAD MORE BUTTON
        ================================== */}

        {visibleCount < filteredItems.length && (

          <div className="menu-load-more">

            <button
              type="button"
              className="btn-secondary load-more-btn"
              onClick={loadMore}
            >

              Load More

              <ChevronDown size={20} />

            </button>

            <p>

              {filteredItems.length - visibleCount}

              {" "}more items available

            </p>

          </div>

        )}

        {/* ==================================
            BOTTOM CONTACT SECTION
        ================================== */}

        <div className="menu-contact-banner">

          <div className="menu-banner-content">

            <span className="menu-banner-label">

              THE ELEVEN 11 CAFE

            </span>

            <h3>

              Found Your Favourite?

            </h3>

            <p>

              Give us a call or visit our cafe.

            </p>

          </div>

          <div className="menu-banner-actions">

            <a
              href="tel:+919256468048"
              className="menu-call-button"
            >

              <Phone size={19} />

              Call Now

            </a>

            <a
              href="https://maps.app.goo.gl/zzc7hzg2JUAznaf96"
              target="_blank"
              rel="noopener noreferrer"
              className="menu-direction-button"
            >

              Visit Cafe

              <ArrowUpRight size={19} />

            </a>

          </div>

        </div>

      </div>

    </section>

  );

}

export default Menu;