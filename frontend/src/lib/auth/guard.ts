import type { AuthStep, SessionUser, UserRole } from "@/types";

export const authRoutes = {
  login: "/login/",
  welcome: "/login/welcome/",
  newPassword: "/login/new-password/",
  twoFactorSetup: "/login/2fa-setup/",
  backupCodes: "/login/backup-codes/",
  verify: "/login/verify/",
  forgot: "/login/forgot/",
} as const;

export const homeRoutes: Record<UserRole, string> = {
  admin: "/admin/dashboard/",
  employee: "/me/dashboard/",
};

const panelPrefix: Record<UserRole, string> = { admin: "/admin/", employee: "/me/" };

/** Pages a signed-in person may be on while a sign-in step is still open. */
const stepRoutes: Record<Exclude<AuthStep, "done">, string[]> = {
  new_password: [authRoutes.welcome, authRoutes.newPassword],
  two_factor_setup: [authRoutes.twoFactorSetup],
  backup_codes: [authRoutes.backupCodes],
  verify: [authRoutes.verify],
};

const stepPages = Object.values(stepRoutes).flat();

function withSlash(pathname: string): string {
  return pathname.endsWith("/") ? pathname : `${pathname}/`;
}

/** Where this person belongs right now. */
export function destinationFor(user: SessionUser | null): string {
  if (!user) return authRoutes.login;
  return user.authStep === "done" ? homeRoutes[user.role] : stepRoutes[user.authStep][0];
}

/**
 * Client-side route guard: returns the path to redirect to, or null to stay.
 * Navigation convenience only; the backend enforces access once it exists.
 *
 * - not signed in → /login
 * - sign-in step still open → that step's page
 * - signed in → own panel only (admin ↔ /admin, employee ↔ /me)
 */
export function resolveRedirect(user: SessionUser | null, pathname: string): string | null {
  const path = withSlash(pathname);
  const destination = destinationFor(user);
  const done = user?.authStep === "done";

  if (path === "/") return destination;

  if (path === authRoutes.login || path === authRoutes.forgot) {
    return done ? destination : null;
  }

  if (stepPages.includes(path)) {
    const allowed = user && !done && stepRoutes[user.authStep as Exclude<AuthStep, "done">].includes(path);
    return allowed ? null : destination;
  }

  for (const role of ["admin", "employee"] as const) {
    if (path.startsWith(panelPrefix[role])) {
      return done && user.role === role ? null : destination;
    }
  }

  // Anything else (dev pages, not-found) is public.
  return null;
}
