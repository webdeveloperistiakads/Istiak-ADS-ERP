import {
  BookOpen,
  Building2,
  CalendarCheck,
  Clock,
  Coffee,
  CreditCard,
  FileText,
  Fingerprint,
  IdCard,
  LayoutDashboard,
  type LucideIcon,
  Palmtree,
  Presentation,
  MessageSquareWarning,
  Settings,
  SlidersVertical,
  Sparkles,
  SquareCheck,
  Star,
  Trophy,
  User,
  Users,
} from "lucide-react";
import { homeRoutes } from "@/lib/auth/guard";
import type { MessageKey } from "@/lib/i18n";
import type { UserRole } from "@/types";

export interface NavItem {
  href: string;
  label: MessageKey;
  icon: LucideIcon;
  /** Shows the open-complaints count. */
  badge?: "complaints";
}

export interface NavGroup {
  label: MessageKey;
  items: NavItem[];
}

// Route map: docs/frontend/frontend-build-plan.md, section C. Static export → trailing slashes.
const admin = {
  dashboard: { href: "/admin/dashboard/", label: "nav.dashboard", icon: LayoutDashboard },
  iris: { href: "/admin/istiak-ai/", label: "nav.iris", icon: Sparkles },
  employees: { href: "/admin/employees/", label: "nav.employees", icon: Users },
  tasks: { href: "/admin/tasks/", label: "nav.tasks", icon: SquareCheck },
  attendance: { href: "/admin/attendance/", label: "nav.attendance", icon: CalendarCheck },
  fingerprint: { href: "/admin/fingerprint/", label: "nav.fingerprint", icon: Fingerprint },
} satisfies Record<string, NavItem>;

const me = {
  dashboard: { href: "/me/dashboard/", label: "nav.myDashboard", icon: LayoutDashboard },
  iris: { href: "/me/istiak-ai/", label: "nav.iris", icon: Sparkles },
  tasks: { href: "/me/tasks/", label: "nav.myTasks", icon: SquareCheck },
  attendance: { href: "/me/attendance/", label: "nav.attendanceOvertime", icon: CalendarCheck },
  points: { href: "/me/points/", label: "nav.myPoints", icon: Star },
} satisfies Record<string, NavItem>;

export const sidebarNav: Record<UserRole, NavGroup[]> = {
  admin: [
    { label: "nav.overview", items: [admin.dashboard, admin.iris] },
    {
      label: "nav.people",
      items: [
        admin.employees,
        admin.fingerprint,
        { href: "/admin/departments/", label: "nav.departments", icon: Building2 },
        { href: "/admin/roles/", label: "nav.roles", icon: IdCard },
      ],
    },
    {
      label: "nav.work",
      items: [
        admin.tasks,
        admin.attendance,
        { href: "/admin/leave/", label: "nav.leave", icon: Palmtree },
        { href: "/admin/overtime/", label: "nav.overtime", icon: Clock },
      ],
    },
    {
      label: "nav.performance",
      items: [
        { href: "/admin/kpi-rules/", label: "nav.kpiRules", icon: SlidersVertical },
        { href: "/admin/points/", label: "nav.points", icon: Star },
        { href: "/admin/leaderboards/", label: "nav.leaderboards", icon: Trophy },
      ],
    },
    {
      label: "nav.payReports",
      items: [
        { href: "/admin/salary/", label: "nav.salary", icon: CreditCard },
        { href: "/admin/daily-reports/", label: "nav.dailyReports", icon: FileText },
        { href: "/admin/ai-reports/", label: "nav.aiReports", icon: Sparkles },
      ],
    },
    {
      label: "nav.support",
      items: [
        {
          href: "/admin/complaints/",
          label: "nav.complaints",
          icon: MessageSquareWarning,
          badge: "complaints",
        },
        { href: "/admin/settings/", label: "nav.settings", icon: Settings },
        { href: "/admin/manual/", label: "nav.manual", icon: BookOpen },
      ],
    },
  ],
  employee: [
    {
      label: "nav.me",
      items: [
        me.dashboard,
        me.iris,
        me.tasks,
        me.attendance,
        { href: "/me/leave/", label: "nav.myLeave", icon: Palmtree },
      ],
    },
    {
      label: "nav.zones",
      items: [
        { href: "/me/meetings/", label: "nav.meetingZone", icon: Presentation },
        { href: "/me/lunch/", label: "nav.lunchZone", icon: Coffee },
      ],
    },
    {
      label: "nav.rewards",
      items: [
        me.points,
        { href: "/me/salary/", label: "nav.mySalary", icon: CreditCard },
        { href: "/me/leaderboards/", label: "nav.leaderboards", icon: Trophy },
      ],
    },
    {
      label: "nav.daily",
      items: [
        { href: "/me/daily-report/", label: "nav.dailyReport", icon: FileText },
        { href: "/me/complaints/", label: "nav.complaintZone", icon: MessageSquareWarning },
        { href: "/me/profile/", label: "nav.myProfile", icon: User },
      ],
    },
    {
      label: "nav.support",
      items: [{ href: "/me/manual/", label: "nav.manual", icon: BookOpen }],
    },
  ],
};

/** Four shortcuts in the mobile bottom bar; "More" opens the full list. */
export const bottomNav: Record<UserRole, NavItem[]> = {
  admin: [{ ...admin.dashboard, label: "nav.home" }, admin.employees, admin.tasks, admin.attendance],
  employee: [
    { ...me.dashboard, label: "nav.home" },
    { ...me.tasks, label: "nav.tasks" },
    { ...me.attendance, label: "nav.attendance" },
    { ...me.points, label: "nav.points" },
  ],
};

export const homeRoute = homeRoutes;

export function isActiveRoute(pathname: string, href: string): boolean {
  const path = pathname.endsWith("/") ? pathname : `${pathname}/`;
  return path === href || path.startsWith(href);
}
