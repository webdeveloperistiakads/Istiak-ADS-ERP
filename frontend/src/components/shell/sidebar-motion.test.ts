import { describe, expect, it } from "vitest";
import { advanceSidebarMotion, sidebarMotionSettled, type SidebarMotion } from "./sidebar-motion";

const rest = (position = 0): SidebarMotion => ({ position, velocity: 0, ripple: 0, phase: 0 });

describe("liquid sidebar spring", () => {
  it("responds on the first frame, then glides rather than jumping", () => {
    const next = advanceSidebarMotion(rest(), 400, 1 / 60);
    expect(next.position).toBeGreaterThan(0);
    expect(next.position).toBeLessThan(20);
    expect(next.ripple).toBeGreaterThan(0);
  });

  it.each([30, 60, 120])("settles at %i fps and lets the animation loop stop", (fps) => {
    let state = rest();
    let steps = 0;
    while (!sidebarMotionSettled(state, 600) && steps < fps * 5) {
      state = advanceSidebarMotion(state, 600, 1 / fps);
      expect(state.position).toBeLessThanOrEqual(600.1);
      expect(state.ripple).toBeLessThanOrEqual(1.35);
      steps++;
    }
    expect(steps).toBeLessThan(fps * 5);
    expect(steps).toBeGreaterThan(fps / 2);
    expect(Math.abs(state.position - 600)).toBeLessThan(0.08);
    expect(state.ripple).toBeLessThan(0.015);
  });

  it("retargets safely during rapid direction changes and returns home", () => {
    let state = rest(60);
    for (const target of [500, 150, 700, 60]) {
      for (let frame = 0; frame < 5; frame++) state = advanceSidebarMotion(state, target, 1 / 60);
      expect(Number.isFinite(state.position)).toBe(true);
    }
    for (let frame = 0; frame < 300 && !sidebarMotionSettled(state, 60); frame++) {
      state = advanceSidebarMotion(state, 60, 1 / 60);
    }
    expect(sidebarMotionSettled(state, 60)).toBe(true);
  });

  it("clamps a long background-tab frame instead of throwing the bar past its target", () => {
    expect(advanceSidebarMotion(rest(), 500, 60)).toEqual(advanceSidebarMotion(rest(), 500, 1 / 30));
    expect(advanceSidebarMotion(rest(), 500, -1)).toEqual(rest());
  });
});
