import { describe, expect, it, vi } from "vitest";
import { ApiError, type ReauthInput } from "@/lib/api/types";
import { t } from "@/lib/i18n";
import {
  confirmThenRun,
  normalizeReauthCode,
  ReauthFlowError,
  reauthErrorMessage,
  reauthInputError,
} from "./reauth-flow";

function authStub(result: () => Promise<void> = async () => undefined) {
  const calls: ReauthInput[] = [];
  return {
    calls,
    auth: {
      reauthenticate: vi.fn(async (input: ReauthInput) => {
        calls.push(input);
        return result();
      }),
    },
  };
}

describe("Confirm it's you: input", () => {
  it("normalizes 6-digit codes and backup codes", () => {
    expect(normalizeReauthCode(" 123 456 ")).toBe("123456");
    expect(normalizeReauthCode("4k7q9mz2")).toBe("4K7Q-9MZ2");
    expect(normalizeReauthCode("4K7Q-9MZ2")).toBe("4K7Q-9MZ2");
  });

  it("rejects blanks and wrong shapes before any request", () => {
    expect(reauthInputError("", "123456")).toBe(t("auth.reauth.required"));
    expect(reauthInputError("Glass@Sky7", " ")).toBe(t("auth.reauth.required"));
    expect(reauthInputError("Glass@Sky7", "12345")).toBe(t("auth.reauth.codeShape"));
    expect(reauthInputError("Glass@Sky7", "123456")).toBeNull();
    expect(reauthInputError("Glass@Sky7", "4k7q-9mz2")).toBeNull();
  });
});

describe("Confirm it's you: 2-step verification turned off", () => {
  it("needs only the password", () => {
    expect(reauthInputError("", "", false)).toBe(t("auth.reauth.passwordRequired"));
    expect(reauthInputError("Glass@Sky7", "", false)).toBeNull();
  });

  it("sends no code to the server", async () => {
    const { auth, calls } = authStub();
    const action = vi.fn(async () => "done");
    await expect(
      confirmThenRun(
        auth,
        { password: "Glass@Sky7", code: "", purpose: "credential_admin", withCode: false },
        action,
      ),
    ).resolves.toBe("done");
    expect(calls).toEqual([{ currentPassword: "Glass@Sky7", purpose: "credential_admin" }]);
    expect(action).toHaveBeenCalledTimes(1);
  });
});

describe("Confirm it's you: flow", () => {
  it("re-checks with the purpose, then runs the protected action once", async () => {
    const { auth, calls } = authStub();
    const action = vi.fn(async () => ["AAAA-BBBB"]);
    await expect(
      confirmThenRun(auth, { password: "Ember@Field9", code: "123 456", purpose: "backup_codes" }, action),
    ).resolves.toEqual(["AAAA-BBBB"]);
    expect(calls).toEqual([{ currentPassword: "Ember@Field9", code: "123456", purpose: "backup_codes" }]);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("never runs the action when the shape is wrong or the re-check fails", async () => {
    const bad = authStub();
    const action = vi.fn(async () => undefined);
    const shape = confirmThenRun(bad.auth, { password: "x", code: "12", purpose: "backup_codes" }, action);
    await expect(shape).rejects.toMatchObject({ stage: "confirm" });
    expect(bad.auth.reauthenticate).not.toHaveBeenCalled();

    const wrong = authStub(async () => {
      throw new ApiError("Wrong", 422, "invalid_credentials", { attemptsLeft: 4 });
    });
    const failed = confirmThenRun(
      wrong.auth,
      { password: "Wrong@Pass1", code: "123456", purpose: "credential_admin" },
      action,
    );
    await expect(failed).rejects.toBeInstanceOf(ReauthFlowError);
    await failed.catch((error) => expect(reauthErrorMessage(error)).toBe(t("auth.reauth.wrongPassword")));
    expect(action).not.toHaveBeenCalled();
  });

  it("keeps the action's own error when the re-check passed", async () => {
    const { auth } = authStub();
    const failed = confirmThenRun(
      auth,
      { password: "Glass@Sky7", code: "123456", purpose: "credential_admin" },
      async () => {
        throw new ApiError("Reason is required.", 422, "validation");
      },
    );
    await expect(failed).rejects.toMatchObject({ stage: "action" });
    await failed.catch((error) => expect(reauthErrorMessage(error)).toBe("Reason is required."));
  });

  it("explains wrong codes and lockouts", () => {
    const code = new ReauthFlowError("confirm", new ApiError("x", 422, "invalid_code", { attemptsLeft: 1 }));
    expect(reauthErrorMessage(code)).toBe(t("auth.verify.invalidOne"));
    const locked = new ReauthFlowError("confirm", new ApiError("x", 423, "locked", { lockedMinutes: 15 }));
    expect(reauthErrorMessage(locked)).toBe(t("auth.locked", { minutes: 15 }));
    expect(reauthErrorMessage(null)).toBeNull();
  });
});
