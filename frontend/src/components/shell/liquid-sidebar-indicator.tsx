"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { advanceSidebarMotion, liquidSidebarPaths, sidebarMotionSettled, type SidebarMotion } from "./sidebar-motion";
import "./sidebar-indicator.css";

interface LiquidSidebarIndicatorProps {
  pathname: string;
}

/** One decorative surface per navigation list, shared by desktop and drawer.
 * Geometry is local to the scrolling content; links retain their own focus
 * and active-page semantics. No React state is updated on animation frames. */
export function LiquidSidebarIndicator({ pathname }: LiquidSidebarIndicatorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const bodyRef = useRef<SVGPathElement>(null);
  const reflectionRef = useRef<SVGPathElement>(null);
  const resetTargetRef = useRef<(() => void) | null>(null);
  const id = useId().replaceAll(":", "");

  useLayoutEffect(() => {
    const svg = svgRef.current;
    const nav = svg?.closest("nav");
    const body = bodyRef.current;
    const reflection = reflectionRef.current;
    if (!nav || !svg || !body || !reflection) return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reducedMotion = media.matches;
    let frame: number | null = null;
    let lastTime = 0;
    let initialized = false;
    let width = 0;
    let height = 0;
    let left = 0;
    let target = 0;
    let hover: HTMLAnchorElement | null = null;
    let requested: HTMLAnchorElement | null = null;
    let pointer: { x: number; y: number } | null = null;
    let state: SidebarMotion = { position: 0, velocity: 0, ripple: 0, phase: 0 };

    const activeLink = () => nav.querySelector<HTMLAnchorElement>('a[data-sidebar-link][aria-current="page"]');
    const linkAt = (element: EventTarget | null) => {
      const link = element instanceof Element ? element.closest<HTMLAnchorElement>("a[data-sidebar-link]") : null;
      return link && nav.contains(link) ? link : null;
    };
    const stop = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      svg.dataset.moving = "false";
    };
    const draw = () => {
      svg.style.transform = `translate3d(${left}px, ${state.position}px, 0)`;
      const paths = liquidSidebarPaths(width, height, state.ripple, state.phase);
      body.setAttribute("d", paths.body);
      reflection.setAttribute("d", paths.reflection);
    };
    const tick = (now: number) => {
      state = advanceSidebarMotion(state, target, (now - lastTime) / 1000);
      lastTime = now;
      if (sidebarMotionSettled(state, target)) {
        state = { position: target, velocity: 0, ripple: 0, phase: 0 };
        draw();
        frame = null;
        svg.dataset.moving = "false";
        return;
      }
      draw();
      frame = requestAnimationFrame(tick);
    };
    const moveTo = (link: HTMLAnchorElement | null) => {
      requested = link;
      if (!link) {
        stop();
        svg.style.visibility = "hidden";
        return;
      }
      const bounds = link.getBoundingClientRect();
      if (!bounds.width || !bounds.height) {
        stop();
        initialized = false;
        svg.style.visibility = "hidden";
        return;
      }
      const origin = nav.getBoundingClientRect();
      // The drawer scales on entrance. Convert viewport measurements back to
      // local layout coordinates so that scale is not applied a second time.
      const scaleX = nav.offsetWidth ? origin.width / nav.offsetWidth : 1;
      const scaleY = nav.offsetHeight ? origin.height / nav.offsetHeight : 1;
      target = (bounds.top - origin.top) / scaleY + nav.scrollTop;
      left = (bounds.left - origin.left) / scaleX + nav.scrollLeft;
      width = bounds.width / scaleX;
      height = bounds.height / scaleY;
      svg.style.width = `${width}px`;
      svg.style.height = `${height}px`;
      svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
      svg.style.visibility = "visible";
      if (!initialized || reducedMotion) {
        stop();
        initialized = true;
        state = { position: target, velocity: 0, ripple: 0, phase: 0 };
        draw();
      } else if (frame === null && !sidebarMotionSettled(state, target)) {
        svg.dataset.moving = "true";
        lastTime = performance.now();
        // Respond during the input event; the remaining glide runs on RAF.
        state = advanceSidebarMotion(state, target, 1 / 60);
        draw();
        frame = requestAnimationFrame(tick);
      } else {
        draw();
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      pointer = { x: event.clientX, y: event.clientY };
      const link = linkAt(event.target);
      if (link === hover) return;
      hover = link;
      moveTo(hover ?? activeLink());
    };
    const onPointerLeave = () => {
      pointer = null;
      hover = null;
      moveTo(activeLink());
    };
    const onFocusIn = (event: FocusEvent) => moveTo(linkAt(event.target) ?? activeLink());
    const onFocusOut = (event: FocusEvent) => {
      if (!linkAt(event.relatedTarget)) moveTo(hover ?? activeLink());
    };
    const onResize = () => moveTo(requested ?? activeLink());
    const onScroll = () => {
      if (pointer) {
        hover = linkAt(document.elementFromPoint(pointer.x, pointer.y));
        moveTo(hover ?? activeLink());
      }
    };
    const onMotionChange = () => {
      reducedMotion = media.matches;
      moveTo(requested ?? activeLink());
    };

    resetTargetRef.current = () => {
      pointer = null;
      hover = null;
      moveTo(activeLink());
    };
    moveTo(activeLink());
    const observer = new ResizeObserver(onResize);
    observer.observe(nav);
    nav.querySelectorAll("a[data-sidebar-link]").forEach((link) => observer.observe(link));
    nav.addEventListener("pointermove", onPointerMove);
    nav.addEventListener("pointerleave", onPointerLeave);
    nav.addEventListener("focusin", onFocusIn);
    nav.addEventListener("focusout", onFocusOut);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    media.addEventListener("change", onMotionChange);
    return () => {
      stop();
      resetTargetRef.current = null;
      observer.disconnect();
      nav.removeEventListener("pointermove", onPointerMove);
      nav.removeEventListener("pointerleave", onPointerLeave);
      nav.removeEventListener("focusin", onFocusIn);
      nav.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("scroll", onScroll, true);
      media.removeEventListener("change", onMotionChange);
    };
  }, []);

  useLayoutEffect(() => {
    // Preserve spring momentum across navigation, while discarding old hover.
    resetTargetRef.current?.();
  }, [pathname]);

  return <svg ref={svgRef} aria-hidden="true" focusable="false" className="sidebar-liquid-indicator"
    data-sidebar-indicator="" data-moving="false">
    <defs>
      <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="var(--color-sky)" stopOpacity="0.23" />
        <stop offset="1" stopColor="var(--color-sky)" stopOpacity="0.1" />
      </linearGradient>
      <linearGradient id={`${id}-reflection`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="white" stopOpacity="0" />
        <stop offset="0.45" stopColor="white" stopOpacity="0.24" />
        <stop offset="1" stopColor="white" stopOpacity="0" />
      </linearGradient>
    </defs>
    <g transform="translate(1 1.5)">
      <path ref={bodyRef} fill={`url(#${id}-fill)`} stroke="var(--color-sky)" strokeOpacity="0.42" strokeWidth="1" />
      <path ref={reflectionRef} fill="none" stroke={`url(#${id}-reflection)`} strokeWidth="1.5" strokeLinecap="round" />
    </g>
  </svg>;
}
