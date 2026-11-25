import { afterEach, describe, expect, it, vi } from "vitest";
import { demoLoginsVisible } from "./mode";
import { lazyClient } from "./lazy-client";
import type { ApiClient } from "./types";

const mockModuleLoaded = vi.hoisted(() => vi.fn());
vi.mock("./mock/mock-adapter", () => {
  mockModuleLoaded();
  throw new Error("HTTP/production must never evaluate the mock adapter");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("development-only mocks", () => {
  it.each(["mock", "http", undefined])("hides production demo logins for %s", (mode) => {
    expect(demoLoginsVisible(mode, "true", "production")).toBe(false);
  });
  it("shows only development mock logins", () => {
    expect(demoLoginsVisible("http", "true", "development")).toBe(false);
    expect(demoLoginsVisible("mock", "true", "development")).toBe(true);
    expect(demoLoginsVisible("mock", "false", "development")).toBe(false);
    expect(demoLoginsVisible(undefined, "true", "development")).toBe(false);
  });
  it("defaults to http when NEXT_PUBLIC_API_MODE is unset or empty", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "");
    const { apiMode } = await import("./mode");
    expect(apiMode).toBe("http");
  });
  it.each(["mock", "http"])("selects HTTP in production even with %s configured", async (mode) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_API_MODE", mode);
    const { api, apiMode } = await import("./client");
    const { httpAdapter } = await import("./http/http-adapter");
    expect(apiMode).toBe("http");
    expect(api).toBe(httpAdapter);
    expect(mockModuleLoaded).not.toHaveBeenCalled();
  });
  it("does not execute mock code when selecting the HTTP adapter", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
    const { api } = await import("./client");
    const { httpAdapter } = await import("./http/http-adapter");
    expect(api).toBe(httpAdapter);
    expect(mockModuleLoaded).not.toHaveBeenCalled();
  });
  it("loads a development mock only on its first request", async () => {
    const me = vi.fn().mockResolvedValue(null);
    const load = vi.fn().mockResolvedValue({ auth: { me } } as unknown as ApiClient);
    const api = lazyClient(load);
    expect(load).not.toHaveBeenCalled();
    await api.auth.me();
    await api.auth.me();
    expect(load).toHaveBeenCalledTimes(1);
    expect(me).toHaveBeenCalledTimes(2);
  });
});
