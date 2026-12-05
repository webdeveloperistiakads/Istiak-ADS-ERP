// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useSession } from "@/lib/auth/session";
import { createQueryClient } from "@/lib/query-client";
import { RouteGuard } from "./route-guard";

const me = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/client", () => ({ api: { auth: { me } } }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/login/",
  useRouter: () => ({ replace: vi.fn() }),
}));

/** Like the login form: a page under the guard that also reads the session. */
function Page() {
  useSession();
  return <p>sign-in page</p>;
}

describe("RouteGuard when the session request fails", () => {
  afterEach(() => {
    cleanup();
    me.mockReset();
  });

  it("shows the page and stops asking, instead of remounting it in a loop", async () => {
    me.mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error("API unavailable")), 5)),
    );
    render(
      <QueryClientProvider client={createQueryClient()}>
        <RouteGuard>
          <Page />
        </RouteGuard>
      </QueryClientProvider>,
    );

    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(screen.queryByText("sign-in page")).not.toBeNull();
    // The first load, plus at most one retry when the page itself mounts.
    expect(me.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
