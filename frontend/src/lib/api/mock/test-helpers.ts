import { vi } from "vitest";
import { mockAdapter } from "./mock-adapter";

/** Test-only helpers shared by the Phase 8 mock API tests. */

export const RAHIM = "IA-1024";
export const OTHER = "IA-1003";

/** A fresh, empty tab session. Call in `beforeEach`. */
export function stubSession() {
  const values = new Map<string, string>();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  return values;
}

const logins = {
  admin: ["sadia.karim", "Glass@Sky7"],
  employee: ["rahim.uddin", "Ember@Field9"],
} as const;

export async function signIn(role: "admin" | "employee" = "admin") {
  await mockAdapter.auth.logout();
  const [username, password] = logins[role];
  await mockAdapter.auth.login(username, password);
  await mockAdapter.auth.verifyCode("739184");
}

type Call = () => Promise<unknown>;

/** Admin-only methods: 401 when signed out, 403 for an employee. */
export async function expectAdminOnly(calls: Call[]) {
  await mockAdapter.auth.logout();
  for (const call of calls) await expectStatus(call, 401);
  await signIn("employee");
  for (const call of calls) await expectStatus(call, 403);
}

/** Employee-only methods: 401 when signed out, 403 for an admin. */
export async function expectEmployeeOnly(calls: Call[]) {
  await mockAdapter.auth.logout();
  for (const call of calls) await expectStatus(call, 401);
  await signIn("admin");
  for (const call of calls) await expectStatus(call, 403);
}

/** Any signed-in user may call these; signed-out callers get 401. */
export async function expectSignedIn(calls: Call[]) {
  await mockAdapter.auth.logout();
  for (const call of calls) await expectStatus(call, 401);
}

export async function expectStatus(call: Call, status: number) {
  let caught: unknown;
  try {
    await call();
  } catch (error) {
    caught = error;
  }
  if ((caught as { status?: number } | undefined)?.status !== status) {
    throw new Error(`Expected status ${status}, got ${JSON.stringify(caught ?? "a successful result")}`);
  }
}
