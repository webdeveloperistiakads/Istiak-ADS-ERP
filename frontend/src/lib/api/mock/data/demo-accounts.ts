// Fake mock credentials for development only. Delete this file and the demo
// box on /login when the real backend is connected. Nothing here is a secret.
import type { MessageKey } from "@/lib/i18n";

export type DemoRole = "admin" | "employee" | "first_login";

export interface DemoAccount {
  role: DemoRole;
  username: string;
  password: string;
  /** Mock employee record behind an employee account. */
  employeeId?: string;
}

/** The only 2FA code the mock accepts. Six digits, not a sequence. */
export const demoOtp = "739184";

export const demoAccounts: DemoAccount[] = [
  { role: "admin", username: "sadia.karim", password: "Glass@Sky7" },
  { role: "employee", username: "rahim.uddin", password: "Ember@Field9", employeeId: "IA-1024" },
  {
    role: "first_login",
    username: "ayesha.siddika",
    password: "Willow@Tide3",
    employeeId: "IA-1028",
  },
];

export const demoRoleLabels: Record<DemoRole, MessageKey> = {
  admin: "auth.demo.roleAdmin",
  employee: "auth.demo.roleEmployee",
  first_login: "auth.demo.roleFirstLogin",
};

export function findDemoAccount(username: string): DemoAccount | undefined {
  return demoAccounts.find((account) => account.username === username);
}

/**
 * The demo box is mock-only. `NEXT_PUBLIC_SHOW_DEMO_LOGINS=false` hides it
 * even in mock mode; any other value (or leaving it unset) shows it.
 */
export function demoLoginsVisible(
  apiMode: string | undefined,
  showFlag: string | undefined,
): boolean {
  const mode = (apiMode ?? "mock").trim().toLowerCase();
  return mode === "mock" && (showFlag ?? "").trim().toLowerCase() !== "false";
}
