import { RouteGuard } from "@/features/auth/route-guard";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <RouteGuard>{children}</RouteGuard>;
}
