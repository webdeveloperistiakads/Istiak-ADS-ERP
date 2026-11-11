import { AppShell } from "@/components/shell/app-shell";
import { RouteGuard } from "@/features/auth/route-guard";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteGuard>
      <AppShell panel="admin">{children}</AppShell>
    </RouteGuard>
  );
}
