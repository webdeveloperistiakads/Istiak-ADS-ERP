import { AppShell } from "@/components/shell/app-shell";
import { RouteGuard } from "@/features/auth/route-guard";

export default function EmployeeLayout({ children }: { children: React.ReactNode }) {
  return (
    <RouteGuard>
      <AppShell panel="employee">{children}</AppShell>
    </RouteGuard>
  );
}
