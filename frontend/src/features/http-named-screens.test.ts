import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const namedScreens = [
  "src/features/dashboard/dashboard-screen.tsx",
  "src/features/me/tasks-screen.tsx",
  "src/features/work/tasks-screen.tsx",
  "src/features/work/attendance-screen.tsx",
  "src/features/work/points-screen.tsx",
  "src/features/work/rules-screen.tsx",
  "src/features/admin-c/salary-screen.tsx",
  "src/features/admin-c/salary-breakdown.tsx",
  "src/features/admin-c/settings-screen.tsx",
];

function isGuardedMockToken(line: string) {
  return (
    /isMockMode|apiMode\s*===\s*["']mock["']|apiMode\s*!==\s*["']mock["']/.test(line) ||
    /MOCK_TODAY|MOCK_MONTH|mockAdapter|from ["']@\/lib\/api\/mock/.test(line)
  );
}

describe("named screens in HTTP mode", () => {
  for (const file of namedScreens) {
    it(`${file} has no HTTP-renderable mock/demo wording`, () => {
      const src = readFileSync(file, "utf8");
      const lines = src.split(/\r?\n/);
      const offenders = lines
        .map((line, i) => ({ line, n: i + 1 }))
        .filter(({ line }) => /\b(mock|demo)\b/i.test(line))
        .filter(({ line }) => !isGuardedMockToken(line))
        .filter(({ line }) => !/^\s*\/\//.test(line));
      expect(offenders).toEqual([]);
    });
  }
});
