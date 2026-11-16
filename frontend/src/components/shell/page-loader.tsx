"use client";

import Image from "next/image";
import { useEffect, useId, useState, type CSSProperties } from "react";
import { t } from "@/lib/i18n";
import "./page-loader.css";

const config = {
  background: "#0B1A37",
  glintColour: "#FFFFFF",
  glowColour: "rgba(110,214,255,.7)",
  loopDuration: 2160,
  minimumTime: 1200,
  wordmark: false,
};

const fadeDuration = 600;
const safetyTimeout = 8000;

// OpenCV external contours of logo-loader.png's alpha > 0.5, simplified at 1.5px.
// The body includes the white body and blue arrow as one closed silhouette.
const outlines = [
  {
    name: "body",
    dash: "8 42",
    d: "M28 437 L24 474 L26 496 L33 521 L51 554 L79 584 L100 598 L115 605 L149 613 L183 611 L211 602 L233 591 L269 565 L315 518 L334 537 L343 541 L356 540 L367 532 L372 521 L412 380 L412 362 L405 352 L396 348 L385 348 L239 402 L230 413 L229 428 L236 441 L253 456 L252 459 L229 485 L198 514 L182 524 L162 530 L146 527 L132 519 L119 504 L109 478 L109 460 L114 442 L133 409 L209 319 L235 285 L248 276 L255 274 L268 276 L306 294 L337 301 L360 301 L382 298 L426 283 L433 283 L441 290 L497 468 L537 583 L552 598 L563 603 L578 604 L588 602 L600 595 L607 588 L614 573 L615 558 L611 542 L519 260 L505 235 L489 218 L463 203 L449 199 L421 199 L379 214 L349 217 L322 211 L286 194 L266 190 L250 190 L225 196 L202 207 L180 223 L155 248 L74 349 L44 396 Z",
  },
  {
    name: "dot",
    dash: "14 86",
    d: "M357 26 L341 29 L327 35 L307 52 L296 72 L293 83 L293 110 L303 135 L321 154 L345 165 L370 166 L397 156 L415 139 L427 115 L429 85 L425 69 L419 57 L405 41 L382 29 Z",
  },
];

/** Root layouts persist through client navigation; this state belongs to the document. */
export function PageLoader() {
  const [phase, setPhase] = useState<"visible" | "fading" | "hidden">("visible");
  const filterId = useId().replaceAll(":", "");

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let loaded = document.readyState === "complete";
    let minimumElapsed = false;
    let fading = false;
    let removalTimer: number | undefined;

    function fade() {
      if (fading) return;
      fading = true;
      setPhase("fading");
      removalTimer = window.setTimeout(() => setPhase("hidden"), reducedMotion ? 0 : fadeDuration);
    }

    function finishWhenReady() {
      if (loaded && minimumElapsed) fade();
    }

    function onLoad() {
      loaded = true;
      finishWhenReady();
    }

    // performance.now() measures from this document's navigation start, including
    // time the server-rendered overlay was visible before hydration.
    const minimumTimer = window.setTimeout(
      () => {
        minimumElapsed = true;
        finishWhenReady();
      },
      reducedMotion ? 0 : Math.max(0, config.minimumTime - performance.now()),
    );
    const safetyTimer = window.setTimeout(fade, Math.max(0, safetyTimeout - performance.now()));
    window.addEventListener("load", onLoad, { once: true });

    return () => {
      window.removeEventListener("load", onLoad);
      window.clearTimeout(minimumTimer);
      window.clearTimeout(safetyTimer);
      window.clearTimeout(removalTimer);
    };
  }, []);

  if (phase === "hidden") return null;

  const variables = {
    "--loader-background": config.background,
    "--loader-glint": config.glintColour,
    "--loader-glow": config.glowColour,
    "--loader-loop": `${config.loopDuration}ms`,
    "--loader-fade": `${fadeDuration}ms`,
  } as CSSProperties;

  return (
    <div
      className="page-loader-overlay"
      style={variables}
      data-phase={phase}
      role="status"
      aria-label={t("loader.loading")}
    >
      <div className="page-loader-halo" aria-hidden />
      <div className="page-loader-content">
        <div className="page-loader-logo">
          <Image
            src="/logo-loader.png"
            alt={t("loader.logo")}
            width={640}
            height={640}
            priority
            className="page-loader-image"
          />
          <svg className="page-loader-outline" viewBox="0 0 640 640" aria-hidden>
            <defs>
              <filter id={filterId} x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="4" />
              </filter>
            </defs>
            {outlines.map(({ name, d, dash }) => (
              <g key={name} data-outline={name} fill="none" strokeLinecap="round" strokeLinejoin="round">
                <path
                  className="page-loader-glint"
                  d={d}
                  pathLength="100"
                  stroke="var(--loader-glow)"
                  strokeWidth="10"
                  strokeDasharray={dash}
                  filter={`url(#${filterId})`}
                />
                <path
                  className="page-loader-glint"
                  d={d}
                  pathLength="100"
                  stroke="var(--loader-glint)"
                  strokeWidth="2.6"
                  strokeDasharray={dash}
                />
              </g>
            ))}
          </svg>
        </div>
        {config.wordmark && (
          <p className="page-loader-wordmark">
            {t("loader.istiak")} <span>{t("loader.ads")}</span>
          </p>
        )}
      </div>
    </div>
  );
}
