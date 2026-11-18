import { expect, it } from "vitest";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import config from "../../../next.config";

it("allows the Django daily-summary deadline through the dev proxy without changing static export", () => {
  const dev = config(PHASE_DEVELOPMENT_SERVER);
  expect(dev.experimental?.proxyTimeout).toBeGreaterThan(120_000);
  const production = config(PHASE_PRODUCTION_BUILD);
  expect(production.output).toBe("export");
  expect(production.rewrites).toBeUndefined();
});
