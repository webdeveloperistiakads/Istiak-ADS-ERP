import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/types";
import { withRetry } from "./retry";

describe("withRetry", () => {
  it("tries again after a dropped connection and returns the later answer", async () => {
    const task = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValue("ok");
    await expect(withRetry(task, [1, 1])).resolves.toBe("ok");
    expect(task).toHaveBeenCalledTimes(2);
  });

  it("does not retry a refusal such as an expired session", async () => {
    const task = vi.fn().mockRejectedValue(new ApiError("Please sign in", 401, "unauthenticated"));
    await expect(withRetry(task, [1, 1])).rejects.toBeInstanceOf(ApiError);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("gives up after the last delay", async () => {
    const task = vi.fn().mockRejectedValue(new ApiError("down", 502, "bad_gateway"));
    await expect(withRetry(task, [1, 1])).rejects.toBeInstanceOf(ApiError);
    expect(task).toHaveBeenCalledTimes(3);
  });
});
