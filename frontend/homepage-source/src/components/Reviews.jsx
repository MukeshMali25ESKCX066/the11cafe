import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Star,
} from "lucide-react";
import "../styles/Reviews.css";

const cafeMapsUrl = "https://maps.app.goo.gl/zzc7hzg2JUAznaf96";

function safeExternalUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function safeSurveyPath(value) {
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/survey/")) return "";
    return `${url.pathname}${url.search}`;
  } catch {
    return "";
  }
}

function GoogleStars({ rating }) {
  return (
    <span className="google-review-stars" aria-label={`${rating} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, index) => (
        <Star
          key={index}
          size={17}
          fill={index < Math.round(rating) ? "currentColor" : "none"}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function Reviews() {
  const railRef = useRef(null);
  const [reviews, setReviews] = useState([]);
  const [rating, setRating] = useState(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [mapsUrl, setMapsUrl] = useState(cafeMapsUrl);
  const [writeReviewUrl, setWriteReviewUrl] = useState("");
  const [homepageSurvey, setHomepageSurvey] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let homepageResolved = false;
    let googleReviewsLoaded = false;
    let refreshingHomepage = false;

    async function loadGoogleReviews() {
      try {
        const reviewsResponse = await fetch("/api/public/google-reviews", {
          cache: "no-store",
        });
        const reviewsData = await reviewsResponse.json().catch(() => null);

        if (!reviewsResponse.ok) {
          throw new Error(
            reviewsData?.error || `Google reviews request failed (${reviewsResponse.status})`
          );
        }
        if (!Array.isArray(reviewsData?.reviews)) {
          throw new Error("The Google reviews response was invalid.");
        }

        if (!active) return;
        setReviews(reviewsData.reviews);
        setRating(
          reviewsData.rating !== null && Number.isFinite(Number(reviewsData.rating))
            ? Number(reviewsData.rating)
            : null
        );
        setReviewCount(Number(reviewsData.reviewCount) || 0);
        setMapsUrl(safeExternalUrl(reviewsData.mapsUrl) || cafeMapsUrl);
        setError("");
      } catch (loadError) {
        if (!active) return;
        console.error("Google reviews could not be loaded:", loadError);
        setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    async function loadGoogleReviewLink() {
      try {
        const response = await fetch("/api/settings/google-review", {
          cache: "no-store",
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.error || `Google review link request failed (${response.status})`);
        }
        if (active) setWriteReviewUrl(safeExternalUrl(data?.url));
      } catch (loadError) {
        if (active) console.error("Google review link could not be loaded:", loadError);
      }
    }

    async function loadGoogleContent() {
      if (googleReviewsLoaded) return;
      googleReviewsLoaded = true;
      await Promise.all([loadGoogleReviews(), loadGoogleReviewLink()]);
    }

    async function loadHomepageFeedback() {
      if (refreshingHomepage) return;
      refreshingHomepage = true;
      try {
        const response = await fetch("/api/public/homepage-feedback", {
          cache: "no-store",
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.error || `Homepage feedback request failed (${response.status})`);
        }
        if (!active) return;
        homepageResolved = true;
        const surveyPath = safeSurveyPath(data?.survey_url);
        if (data?.type === "SURVEY" && surveyPath && data.survey?.title) {
          setHomepageSurvey({ ...data.survey, surveyPath });
          setLoading(false);
          return;
        }
        setHomepageSurvey(null);
        await loadGoogleContent();
      } catch (loadError) {
        if (!active) return;
        console.error("Homepage feedback could not be loaded:", loadError);
        if (homepageResolved) return;
        homepageResolved = true;
        setHomepageSurvey(null);
        await loadGoogleContent();
      } finally {
        refreshingHomepage = false;
      }
    }

    loadHomepageFeedback();
    const refreshInterval = window.setInterval(loadHomepageFeedback, 30000);
    return () => {
      active = false;
      window.clearInterval(refreshInterval);
    };
  }, []);

  function scrollReviews(direction) {
    railRef.current?.scrollBy({
      left: direction * Math.max(280, railRef.current.clientWidth * 0.8),
      behavior: "smooth",
    });
  }

  return (
    <section className="reviews-section" aria-label="Cafe guest feedback">
      <div className="reviews-glow reviews-glow-one" aria-hidden="true" />
      <div className="reviews-glow reviews-glow-two" aria-hidden="true" />

      <div className="reviews-container">
        {loading ? (
          <p className="reviews-message" role="status">Loading guest feedback…</p>
        ) : homepageSurvey ? (
          <div className="homepage-survey-section">
            <header className="homepage-survey-header">
              <span className="homepage-survey-brand">
                {homepageSurvey.logo_url ? (
                  <img src={homepageSurvey.logo_url} alt="" onError={(event) => { event.currentTarget.hidden = true; }} />
                ) : (
                  <span className="homepage-survey-brand-mark" aria-hidden="true">11</span>
                )}
                The Elevene 11 Cafe
              </span>
              <span className="homepage-survey-eyebrow">WE VALUE YOUR FEEDBACK</span>
              <h2>{homepageSurvey.title}</h2>
              <p>{homepageSurvey.description || "We would love to hear about your visit."}</p>
            </header>

            {homepageSurvey.questions?.length > 0 && (
              <div className="homepage-survey-question-preview" aria-label="Survey questions preview">
                {homepageSurvey.questions.map((question, index) => (
                  <div key={`${question.title}-${index}`}>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <strong>{question.title}</strong>
                  </div>
                ))}
              </div>
            )}

            <a className="homepage-survey-start" href={homepageSurvey.surveyPath}>
              Start Survey <ArrowUpRight size={18} aria-hidden="true" />
            </a>
          </div>
        ) : (
          <>
        <header className="reviews-header">
          <span className="reviews-label">
            <i aria-hidden="true" />
            REAL GUEST EXPERIENCES · GOOGLE
            <i aria-hidden="true" />
          </span>
          <h2 id="reviews-heading">
            Loved by our <span>guests.</span>
          </h2>
          <p>Every visit, a beautiful memory. Hear it from the people who make us who we are.</p>
        </header>

        <div className="reviews-summary">
          <div className="reviews-rating">
            <strong>{rating === null ? "—" : rating.toFixed(1)}</strong>
            {rating !== null && <GoogleStars rating={rating} />}
            <span>
              {rating === null
                ? "Google rating"
                : `Based on ${reviewCount.toLocaleString("en-IN")} Google reviews`}
            </span>
          </div>
          <a
            className="reviews-google-link"
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            View us on Google <ExternalLink size={16} aria-hidden="true" />
          </a>
        </div>

        {loading ? (
          <p className="reviews-message" role="status">Loading Google reviews…</p>
        ) : error ? (
          <p className="reviews-message" role="status">
            Google reviews are unavailable right now. Visit our Google profile for the latest.
          </p>
        ) : reviews.length ? (
          <div className="reviews-rail-wrap">
            <button
              className="reviews-scroll-button"
              type="button"
              onClick={() => scrollReviews(-1)}
              aria-label="Show previous reviews"
            >
              <ChevronLeft size={21} />
            </button>
            <div className="reviews-rail" ref={railRef}>
              {reviews.map((review, index) => {
                const authorUrl = safeExternalUrl(review.authorUrl);
                const authorPhotoUrl = safeExternalUrl(review.authorPhotoUrl);
                return (
                  <article className="google-review-card" key={review.id || `${review.author}-${index}`}>
                    <div className="google-review-card-top">
                      <span className="google-quote-mark" aria-hidden="true">“</span>
                      <GoogleStars rating={review.rating} />
                    </div>
                    <p className="google-review-text">{review.text}</p>
                    <footer className="google-review-author">
                      <div className="google-review-avatar" aria-hidden="true">
                        {authorPhotoUrl ? (
                          <img src={authorPhotoUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                        ) : (
                          (review.author || "G").trim().charAt(0).toUpperCase()
                        )}
                      </div>
                      <div>
                        {authorUrl ? (
                          <a href={authorUrl} target="_blank" rel="noopener noreferrer">
                            {review.author}
                          </a>
                        ) : (
                          <strong>{review.author}</strong>
                        )}
                        <span>{review.publishedAt || "Google reviewer"}</span>
                      </div>
                      <span className="google-review-source">Google</span>
                    </footer>
                  </article>
                );
              })}
            </div>
            <button
              className="reviews-scroll-button"
              type="button"
              onClick={() => scrollReviews(1)}
              aria-label="Show more reviews"
            >
              <ChevronRight size={21} />
            </button>
          </div>
        ) : (
          <p className="reviews-message">
            No Google reviews are available to display yet. We’ll show genuine guest reviews here as soon as Google provides them.
          </p>
        )}

        <div className="reviews-bottom">
          <span>GOOD FOOD <i>•</i> GOOD MOOD <i>•</i> GREAT MEMORIES</span>
          {writeReviewUrl && (
            <a
              className="reviews-write-button"
              href={writeReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Write a Google Review <ArrowUpRight size={18} aria-hidden="true" />
            </a>
          )}
        </div>
          </>
        )}
      </div>
    </section>
  );
}

export default Reviews;
