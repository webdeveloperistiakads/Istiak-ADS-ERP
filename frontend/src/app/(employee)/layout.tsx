import { AppShell } from "@/components/shell/app-shell";

export default function EmployeeLayout({ children }: { children: React.ReactNode }) {
  return <AppShell panel="employee">{children}</AppShell>;
}
