/** Slower simulation time keeps the first response immediate without a long
 * transition delay. Clamp resumed tabs so they cannot overshoot in one frame. */
export const LIQUID_TIME_SCALE = 0.78;

export interface SidebarMotion {
  position: number;
  velocity: number;
  ripple: number;
  phase: number;
}

export function advanceSidebarMotion(state: SidebarMotion, target: number, elapsedSeconds: number): SidebarMotion {
  const dt = Math.min(Math.max(elapsedSeconds, 0), 1 / 30) * LIQUID_TIME_SCALE;
  const velocity = state.velocity + ((target - state.position) * 170 - state.velocity * 27) * dt;
  const position = state.position + velocity * dt;
  const energy = Math.min(1.35, Math.abs(velocity) * 0.003);
  const ripple = state.ripple + (energy - state.ripple) * Math.min(1, dt * 9);
  return { position, velocity, ripple, phase: state.phase + dt * 9 };
}

export function sidebarMotionSettled(state: SidebarMotion, target: number) {
  return Math.abs(state.position - target) < 0.08 && Math.abs(state.velocity) < 0.15 && state.ripple < 0.015;
}

/** A shallow wave on each edge, rather than a stretched or bouncing link. */
export function liquidSidebarPaths(width: number, height: number, ripple: number, phase: number) {
  const w = Math.max(0, width - 2);
  const h = Math.max(0, height - 3);
  const r = Math.min(10, w / 2, h / 2);
  const wave = Math.sin(phase) * ripple;
  const side = Math.cos(phase * 0.8) * ripple * 0.35;
  return {
    body: `M ${r} 0 C ${w * 0.3} ${wave} ${w * 0.35} ${-wave} ${w * 0.5} 0
      S ${w * 0.8} ${wave} ${w - r} 0 Q ${w} 0 ${w} ${r}
      C ${w + side} ${h * 0.35} ${w - side} ${h * 0.65} ${w} ${h - r}
      Q ${w} ${h} ${w - r} ${h} C ${w * 0.7} ${h - wave} ${w * 0.65} ${h + wave} ${w * 0.5} ${h}
      S ${w * 0.2} ${h - wave} ${r} ${h} Q 0 ${h} 0 ${h - r}
      C ${-side} ${h * 0.65} ${side} ${h * 0.35} 0 ${r} Q 0 0 ${r} 0 Z`,
    reflection: `M ${r + 3} 2 C ${w * 0.35} ${2 + wave * 0.4} ${w * 0.65} ${2 - wave * 0.4} ${w - r - 3} 2`,
  };
}
