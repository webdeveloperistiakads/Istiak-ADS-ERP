import { t } from "@/lib/i18n";

/**
 * PLACEHOLDER QR — NOT SCANNABLE.
 * Draws a QR-looking pattern (three finder squares + seeded noise) so the screen
 * matches the design without a QR library. The real code must encode the
 * otpauth:// URI from the backend; swap this component when that exists.
 */
const SIZE = 25;

function buildModules(seed: string): boolean[][] {
  // Small deterministic PRNG so server and client render the same pattern.
  let state = Array.from(seed).reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
  const grid = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => random() > 0.52));

  const finder = (row: number, column: number) => {
    for (let y = -1; y <= 7; y++) {
      for (let x = -1; x <= 7; x++) {
        const r = row + y;
        const c = column + x;
        if (r < 0 || c < 0 || r >= SIZE || c >= SIZE) continue;
        const ring = Math.max(Math.abs(y - 3), Math.abs(x - 3));
        grid[r][c] = ring === 3 || ring <= 1;
      }
    }
  };
  finder(0, 0);
  finder(0, SIZE - 7);
  finder(SIZE - 7, 0);
  return grid;
}

export function MockQr({ value, className }: { value: string; className?: string }) {
  const modules = buildModules(value);
  return (
    <svg
      role="img"
      aria-label={t("auth.setup.qrAlt")}
      viewBox={`-2 -2 ${SIZE + 4} ${SIZE + 4}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect x={-2} y={-2} width={SIZE + 4} height={SIZE + 4} rx={2} fill="#fff" />
      {modules.flatMap((row, y) =>
        row.map((on, x) =>
          on ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#0b1a37" /> : null,
        ),
      )}
    </svg>
  );
}
