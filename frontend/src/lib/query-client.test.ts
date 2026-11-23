import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/types";
import { resolveRedirect, authRoutes } from "@/lib/auth/guard";
import { createQueryClient } from "./query-client";

describe("loading requests after logout", () => {
  it("turns a late signed-out response into the login redirect", async () => {
    const client = createQueryClient();
    client.setQueryData(["auth", "me"], { id: "admin" });
    await expect(
      client.fetchQuery({
        queryKey: ["dashboard"],
        queryFn: async () => {
          throw new ApiError("Please sign in.", 401, "unauthenticated");
        },
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect(client.getQueryData(["auth", "me"])).toBeNull();
    expect(resolveRedirect(null, "/admin")).toBe(authRoutes.login);
    client.clear();
  });
  it("keeps the session for a validation failure", async () => {
    const client = createQueryClient();
    client.setQueryData(["auth", "me"], { id: "admin" });
    await expect(
      client.fetchQuery({
        queryKey: ["dashboard"],
        queryFn: async () => {
          throw new ApiError("Validation", 422, "validation");
        },
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(client.getQueryData(["auth", "me"])).toEqual({ id: "admin" });
    client.clear();
  });
});
