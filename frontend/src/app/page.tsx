import { RouteGuard } from "@/features/auth/route-guard";

// "/" has no screen of its own: the guard sends visitors to /login, to their
// open sign-in step, or to their dashboard.
export default function RootPage() {
  return <RouteGuard />;
}
