"use client";

import {
  Bell,
  CalendarCheck,
  Clock,
  Download,
  Ellipsis,
  Inbox,
  Minus,
  Plus,
  SquareCheck,
  TrendingUp,
  User,
} from "lucide-react";
import * as React from "react";
import { BrandLogo } from "@/components/shell/brand-logo";
import { MobileBottomNav } from "@/components/shell/mobile-bottom-nav";
import { SidebarBrand, SidebarNav } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { Avatar } from "@/components/surface/avatar";
import { Badge, PointsBadge, StatusBadge } from "@/components/surface/badge";
import { DataTable, type Column } from "@/components/surface/data-table";
import { DatePicker } from "@/components/surface/date-picker";
import { EmptyState } from "@/components/surface/empty-state";
import { Field, PasswordInput } from "@/components/surface/field";
import { CardHeader, GlassCard, StatCard } from "@/components/surface/glass-card";
import { OtpInput } from "@/components/surface/otp-input";
import { ProgressBar } from "@/components/surface/progress-bar";
import { SegmentedControl } from "@/components/surface/segmented-control";
import { Select } from "@/components/surface/select";
import { useToast } from "@/components/surface/toast";
import { Button as SurfaceButton, type ButtonProps } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatBdt, parseDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import type { AppNotification, AvatarTone, SessionUser, ShellStatus } from "@/types";

// Dev-only page that recreates page 1 of the design PDF for side-by-side checks.
// Sample copy is inline on purpose: it is reference content, not product UI.

function Button(props: ButtonProps) {
  const toast = useToast();
  return (
    <SurfaceButton {...props} onClick={props.onClick ?? (() => toast({ title: t("qa.previewAction") }))} />
  );
}

const swatches = [
  { name: "Deep Navy", value: "#0B1A37", use: "Background, sidebar", fill: "bg-navy" },
  { name: "Navy Light", value: "#13254A", use: "Cards, panels", fill: "bg-navy-light" },
  { name: "Sky Blue", value: "#47ACE4", use: "Primary, active, charts", fill: "bg-sky" },
  { name: "Sky Soft", value: "rgba(71,172,228,.18)", use: "Glow, hover, focus ring", fill: "bg-sky-soft" },
  {
    name: "Background",
    value: "#13254A ÔåÆ #0B1A37",
    use: "Page gradient + sky glows",
    fill: "bg-gradient-to-b from-navy-light to-navy",
  },
  { name: "White", value: "#FFFFFF", use: "Headings, main text", fill: "bg-white" },
  { name: "Muted", value: "#BECBDE", use: "Labels, sub-text ┬À 9.2:1 on navy", fill: "bg-muted" },
  { name: "Success", value: "#22C55E ┬À text #86EFAC", use: "Done, +points, bonus", fill: "bg-success" },
  { name: "Warning", value: "#F59E0B ┬À text #FCD34D", use: "In progress, late", fill: "bg-warning" },
  {
    name: "Danger",
    value: "#EF4444 ┬À text #FCA5A5",
    use: "Blocked, ÔêÆpoints, deduction",
    fill: "bg-danger",
  },
];

const typeScale = [
  { className: "type-display", sample: "Display 32 / Bold", spec: "32/40 ┬À 700 ┬À ÔêÆ2%" },
  { className: "type-title", sample: "Page title 24 / Bold", spec: "24/32 ┬À 700" },
  { className: "type-section", sample: "Section 18 / Semibold", spec: "18/26 ┬À 600" },
  { className: "type-card", sample: "Card title 16 / Semibold", spec: "16/24 ┬À 600" },
  {
    className: "type-body",
    sample: "Body 14 / Regular ÔÇö readable on glass",
    spec: "14/22 ┬À 400 ┬À #C9D5E8",
  },
  { className: "type-label", sample: "Label 13 / Medium", spec: "13/18 ┬À 500 ┬À #BECBDE" },
  { className: "type-eyebrow", sample: "Eyebrow 11 / Caps", spec: "11/16 ┬À 600 ┬À +10%" },
];

const buttonRows: { label: string; variant: ButtonProps["variant"]; text: string; icon?: React.ReactNode }[] =
  [
    { label: "Primary", variant: "primary", text: "Add employee", icon: <Plus /> },
    { label: "Secondary", variant: "secondary", text: "Export CSV", icon: <Download /> },
    { label: "Ghost", variant: "ghost", text: "View all" },
    { label: "Danger", variant: "danger", text: "Deduct points", icon: <Minus /> },
  ];

// Forced looks for the HOVER and ACTIVE columns (the real states still work on top).
const forcedState: Record<string, { hover: string; active: string }> = {
  primary: {
    hover: "brightness-110 shadow-[var(--shadow-gloss),0_0_0_4px_rgba(71,172,228,0.18)]",
    active: "translate-y-px brightness-90 shadow-[inset_0_2px_4px_rgba(11,26,55,0.35)]",
  },
  secondary: {
    hover: "border-white/30 bg-white/15",
    active: "translate-y-px bg-white/5 shadow-[inset_0_2px_4px_rgba(2,8,24,0.5)]",
  },
  ghost: { hover: "bg-sky-soft", active: "bg-sky/25" },
  danger: {
    hover: "border-danger/70 bg-danger/30 shadow-[0_0_0_4px_rgba(239,68,68,0.18)]",
    active: "translate-y-px bg-danger/15",
  },
};

const roleOptions = ["Campaign Manager", "Media Buyer", "SEO Specialist", "Team Lead"].map((label) => ({
  value: label,
  label,
}));
const departmentOptions = [
  "Digital Marketing",
  "Graphic Design",
  "Video Editing",
  "Web Development",
  "Sales & Content",
].map((label) => ({ value: label, label }));

const sampleUser: SessionUser = {
  username: "sadia.karim",
  role: "admin",
  fullName: "Sadia Karim",
  subtitle: "Admin ┬À HR & Operations",
  avatarTone: "sky",
  firstLogin: false,
  authStep: "done",
};
const sampleStatus: ShellStatus = { scannerOnline: true, lastSync: "17:20", openComplaints: 4 };
const sampleNotifications: AppNotification[] = [
  {
    id: "1",
    title: "New complaint ┬À Facilities",
    body: "AC in editing room not working",
    when: "35 min ago",
    read: false,
  },
  {
    id: "2",
    title: "Overtime waiting approval",
    body: "4 entries need a decision",
    when: "2 h ago",
    read: false,
  },
  {
    id: "3",
    title: "2FA not set",
    body: "Jannatul Ferdous has not turned on 2FA",
    when: "Today",
    read: false,
  },
];

interface SampleRow {
  id: string;
  name: string;
  username: string;
  tone: AvatarTone;
  department: string;
  role: string;
  hours: string;
  today: "on_time" | "late" | "leave";
  kpi: number;
}
const sampleRows: SampleRow[] = [
  {
    id: "IA-1001",
    name: "Nusrat Jahan",
    username: "nusrat.jahan",
    tone: "sky",
    department: "Graphic Design",
    role: "Senior Graphic Designer",
    hours: "10:00 ÔÇô 19:00",
    today: "on_time",
    kpi: 24,
  },
  {
    id: "IA-1002",
    name: "Tanvir Ahmed",
    username: "tanvir.ahmed",
    tone: "lavender",
    department: "Video Editing",
    role: "Video Editor",
    hours: "10:00 ÔÇô 19:00",
    today: "on_time",
    kpi: 21,
  },
  {
    id: "IA-1003",
    name: "Farhana Akter",
    username: "farhana.akter",
    tone: "mint",
    department: "Digital Marketing",
    role: "Campaign Manager",
    hours: "10:00 ÔÇô 19:00",
    today: "late",
    kpi: 19,
  },
  {
    id: "IA-1024",
    name: "Rahim Uddin",
    username: "rahim.uddin",
    tone: "peach",
    department: "Digital Marketing",
    role: "Media Buyer",
    hours: "10:00 ÔÇô 19:00",
    today: "on_time",
    kpi: 13,
  },
  {
    id: "IA-1009",
    name: "Sharmin Sultana",
    username: "sharmin.sultana",
    tone: "pink",
    department: "Sales & Content",
    role: "Content Writer",
    hours: "10:00 ÔÇô 19:00",
    today: "leave",
    kpi: 10,
  },
  {
    id: "IA-1019",
    name: "Imran Kabir",
    username: "imran.kabir",
    tone: "slate",
    department: "Video Editing",
    role: "Motion Designer",
    hours: "10:00 ÔÇô 19:00",
    today: "late",
    kpi: -2,
  },
];
const sampleColumns: Column<SampleRow>[] = [
  {
    key: "employee",
    header: "Employee",
    sortValue: (row) => row.name,
    cell: (row) => (
      <span className="flex items-center gap-3">
        <Avatar name={row.name} tone={row.tone} />
        <span>
          <span className="block font-semibold text-white">{row.name}</span>
          <span className="type-label block text-xs">@{row.username}</span>
        </span>
      </span>
    ),
  },
  { key: "id", header: "ID", sortValue: (row) => row.id, cell: (row) => row.id },
  {
    key: "department",
    header: "Department",
    sortValue: (row) => row.department,
    cell: (row) => row.department,
  },
  { key: "role", header: "Role / Post", cell: (row) => row.role },
  { key: "hours", header: "Office hours", cell: (row) => row.hours },
  { key: "today", header: "Today", cell: (row) => <StatusBadge kind="attendance" status={row.today} /> },
  {
    key: "kpi",
    header: "KPI (Nov)",
    align: "right",
    sortValue: (row) => row.kpi,
    cell: (row) => <PointsBadge points={row.kpi} />,
  },
];

function Section({
  number,
  eyebrow,
  title,
  children,
}: {
  number: string;
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-5">
      <div>
        <p className="type-eyebrow">
          {number} ┬À {eyebrow}
        </p>
        <h2 className="type-title text-[22px]">{title}</h2>
      </div>
      {children}
    </section>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="type-label text-xs">{children}</p>
);
const Mono = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <p className={cn("font-mono text-xs leading-5 text-body", className)}>{children}</p>
);

export function DesignSystemPage() {
  const toast = useToast();
  const previewAction = () => toast({ title: t("qa.previewAction") });
  const [view, setView] = React.useState<"kanban" | "table">("kanban");
  const [range, setRange] = React.useState<"7" | "30">("7");
  const [department, setDepartment] = React.useState("Digital Marketing");
  const [role, setRole] = React.useState("Media Buyer");
  const [deadline, setDeadline] = React.useState("2026-11-14");
  const [inlineDate, setInlineDate] = React.useState<Date | undefined>(parseDate("2026-11-14"));
  const [otp, setOtp] = React.useState("482");
  const [notify, setNotify] = React.useState(true);

  return (
    <main className="mx-auto flex max-w-[1340px] flex-col gap-16 px-4 pb-32 pt-12 sm:px-8 lg:pb-16">
      <header className="flex flex-wrap items-center gap-6">
        <BrandLogo size={72} className="rounded-[20px]" />
        <div>
          <p className="type-eyebrow">Design system ┬À v1.0 ┬À 10 Nov 2026</p>
          <h1 className="type-display">Istiak Ads Management</h1>
          <p className="type-body">
            Glassy + glossy dark theme for the Admin and Employee panels. Desktop first at 1440px. Inter for
            all text.
          </p>
          <p className="type-label mt-2">{t("qa.previewNote")}</p>
        </div>
      </header>

      <Section number="01" eyebrow="Color" title="Palette from the logo">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
          {swatches.map((swatch) => (
            <GlassCard key={swatch.name} padding="none" className="p-3">
              <div className={cn("h-[92px] rounded-[10px] border border-white/10", swatch.fill)} />
              <p className="type-card mt-3 px-1 text-[15px]">{swatch.name}</p>
              <Mono className="px-1 text-[11px] text-muted">{swatch.value}</Mono>
              <p className="type-label px-1 pb-1 text-xs">{swatch.use}</p>
            </GlassCard>
          ))}
        </div>
        <Note>
          Contrast rule: status colors are used as tinted fills with a lighter text shade (e.g. #86EFAC on 13%
          green) so every label stays above 4.5:1 on glass. Primary buttons use navy text on sky (ÔëÑ5:1).
        </Note>
      </Section>

      <div className="grid gap-x-6 gap-y-16 lg:grid-cols-2">
        <Section number="02" eyebrow="Typography" title="Inter, one family">
          <GlassCard className="flex flex-col gap-4">
            {typeScale.map((row) => (
              <div key={row.className} className="flex items-baseline justify-between gap-4">
                <p className={row.className}>{row.sample}</p>
                <Mono className="shrink-0 text-right">{row.spec}</Mono>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-4">
              <p className="tabular text-[28px] font-bold leading-9 text-white">{formatBdt(33500)}</p>
              <Mono>Numbers ┬À tabular</Mono>
            </div>
          </GlassCard>
        </Section>

        <Section number="03" eyebrow="Surfaces" title="Glass, gloss, radius, shadow">
          <div className="grid gap-4 sm:grid-cols-2">
            <GlassCard>
              <p className="type-card mb-2">Glass card</p>
              <Mono>white 6ÔÇô8% ┬À blur 18px</Mono>
              <Mono>border 1px white 16%</Mono>
              <Mono>inset top highlight 18%</Mono>
              <Mono>radius 16</Mono>
            </GlassCard>
            <GlassCard surface="strong">
              <p className="type-card mb-2">Glass strong</p>
              <Mono>navy 86ÔÇô90% ┬À blur 24px</Mono>
              <Mono>for modals, toasts, menus</Mono>
              <Mono>radius 20</Mono>
            </GlassCard>
            <GlassCard surface="tint">
              <p className="type-card mb-2">Glass tint</p>
              <Mono>sky 8ÔÇô20% ┬À border sky 40%</Mono>
              <Mono>highlights, totals, &quot;you&quot;</Mono>
            </GlassCard>
            <GlassCard>
              <p className="type-card mb-3">Radius</p>
              <div className="mb-3 flex items-center gap-3">
                <span className="size-11 rounded-card border border-line bg-white/10" />
                <span className="size-11 rounded-button border border-line bg-white/10" />
                <span className="h-6 w-14 rounded-full border border-line bg-white/10" />
              </div>
              <Mono>card 16 ┬À button 10 ┬À badge pill</Mono>
            </GlassCard>
            <GlassCard className="sm:col-span-2">
              <p className="type-card mb-2">Shadow ┬À soft, layered, blue-tinted</p>
              <Mono>
                0 1 2 rgba(2,8,24,.45) ┬À 0 10 28 ÔêÆ8 rgba(4,16,48,.65) ┬À 0 28 64 ÔêÆ28 rgba(71,172,228,.28)
              </Mono>
            </GlassCard>
          </div>
        </Section>
      </div>

      <Section number="04" eyebrow="Buttons" title="Primary carries the gloss">
        <GlassCard className="overflow-x-auto p-8">
          <div className="grid min-w-[760px] grid-cols-[120px_repeat(4,1fr)] items-center gap-x-6 gap-y-5">
            <span />
            {["Default", "Hover", "Active / pressed", "Disabled"].map((state) => (
              <p key={state} className="type-eyebrow">
                {state}
              </p>
            ))}
            {buttonRows.map((row) => (
              <React.Fragment key={row.label}>
                <p className="type-label">{row.label}</p>
                {(["default", "hover", "active", "disabled"] as const).map((state) => (
                  <div key={state}>
                    <Button
                      variant={row.variant}
                      disabled={state === "disabled"}
                      className={
                        state === "hover" || state === "active" ? forcedState[row.variant!][state] : undefined
                      }
                    >
                      {row.icon}
                      {row.text}
                    </Button>
                  </div>
                ))}
              </React.Fragment>
            ))}
            <p className="type-label">Sizes &amp; icon</p>
            <div className="col-span-4 flex flex-wrap items-center gap-4">
              <Button size="sm">Small ┬À 36</Button>
              <Button>Default ┬À 44</Button>
              <Button size="lg">Large ┬À 52</Button>
              <Button variant="secondary" size="icon" aria-label="Notifications" className="relative">
                <Bell />
                <span className="tabular absolute -right-1 -top-1 flex size-[18px] items-center justify-center rounded-full border-2 border-navy bg-danger text-[10px] font-bold text-navy">
                  3
                </span>
              </Button>
              <Button variant="secondary" size="icon-sm" aria-label="More actions">
                <Ellipsis />
              </Button>
              <SegmentedControl
                aria-label="Task view"
                value={view}
                onChange={setView}
                options={[
                  { value: "kanban", label: "Kanban" },
                  { value: "table", label: "Table" },
                ]}
              />
              <Switch defaultChecked aria-label="Sample toggle, on" />
              <Switch aria-label="Sample toggle, off" />
            </div>
          </div>
        </GlassCard>
      </Section>

      <Section number="05" eyebrow="Form controls" title="Input, select, date picker">
        <div className="grid gap-6 lg:grid-cols-3">
          <GlassCard className="flex flex-col gap-4">
            <Field label="Username" htmlFor="ds-username" hint="Default">
              <Input
                id="ds-username"
                placeholder="e.g. rahim.uddin"
                icon={<User />}
                aria-describedby="ds-username-note"
              />
            </Field>
            <Field label="Employee name" htmlFor="ds-name" hint="Focus ┬À sky border + 4px soft ring">
              <Input
                id="ds-name"
                defaultValue="Nusrat Jahan"
                className="border-sky shadow-ring"
                aria-describedby="ds-name-note"
              />
            </Field>
            <Field
              label="Password"
              htmlFor="ds-password"
              error="Incorrect username or password. 4 attempts left."
            >
              <PasswordInput
                id="ds-password"
                defaultValue="secret"
                aria-invalid
                aria-describedby="ds-password-note"
              />
            </Field>
            <Field label="Office hours" htmlFor="ds-hours" hint="Read-only">
              <Input id="ds-hours" readOnly value="10:00 AM ÔÇô 7:00 PM" aria-describedby="ds-hours-note" />
            </Field>
          </GlassCard>

          <GlassCard className="flex flex-col gap-4">
            <Field label="Department" htmlFor="ds-department" hint="Select ┬À closed">
              <Select
                id="ds-department"
                value={department}
                onChange={setDepartment}
                options={departmentOptions}
              />
            </Field>
            <Field label="Role / Post" htmlFor="ds-role" hint="Select ┬À open menu (glass strong)">
              <Select id="ds-role" value={role} onChange={setRole} options={roleOptions} />
            </Field>
            {/* Static copy of the open menu so it can be compared without clicking. */}
            <ul aria-hidden className="glass-strong rounded-xl p-1.5">
              {roleOptions.map((option) => (
                <li
                  key={option.value}
                  className={cn(
                    "flex h-10 items-center rounded-lg px-3 text-sm text-body",
                    option.value === role && "bg-sky-soft text-white",
                  )}
                >
                  {option.label}
                </li>
              ))}
            </ul>
            <Field label="Reason" htmlFor="ds-reason" hint="Textarea">
              <Textarea
                id="ds-reason"
                defaultValue="Stayed late to help Tanvir export the Shapla Foods reel before the client deadline."
              />
            </Field>
            <label className="flex items-center gap-2.5 text-sm text-body">
              <Checkbox checked={notify} onCheckedChange={(checked) => setNotify(checked === true)} />
              Notify Rahim in the app
            </label>
          </GlassCard>

          <GlassCard className="flex flex-col gap-4">
            <Field label="Deadline" htmlFor="ds-deadline">
              <DatePicker id="ds-deadline" value={deadline} onChange={setDeadline} />
            </Field>
            {/* Inline calendar = what the picker shows when open. */}
            <div className="glass rounded-xl p-4">
              <Calendar
                mode="single"
                selected={inlineDate}
                onSelect={setInlineDate}
                defaultMonth={parseDate("2026-11-01")}
              />
            </div>
            <Field label="6-digit code" htmlFor="ds-otp" hint="OTP input ┬À paste works">
              <div id="ds-otp">
                <OtpInput value={otp} onChange={setOtp} />
              </div>
            </Field>
          </GlassCard>
        </div>
      </Section>

      <Section number="06" eyebrow="Badges" title="Status &amp; points">
        <GlassCard className="grid gap-6 p-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="type-label mb-3">Task status</p>
            <div className="flex flex-wrap gap-2">
              {(["pending", "in_progress", "done", "blocked"] as const).map((status) => (
                <StatusBadge key={status} kind="task" status={status} />
              ))}
            </div>
          </div>
          <div>
            <p className="type-label mb-3">Complaint status</p>
            <div className="flex flex-wrap gap-2">
              {(["review", "resolved", "unsolved"] as const).map((status) => (
                <StatusBadge key={status} kind="complaint" status={status} />
              ))}
            </div>
          </div>
          <div>
            <p className="type-label mb-3">Attendance</p>
            <div className="flex flex-wrap gap-2">
              {(["on_time", "late", "absent", "leave"] as const).map((status) => (
                <StatusBadge key={status} kind="attendance" status={status} />
              ))}
            </div>
          </div>
          <div>
            <p className="type-label mb-3">Points (+1 = +100 BDT)</p>
            <div className="flex flex-wrap gap-2">
              {[5, 1, -1, -2].map((points) => (
                <PointsBadge key={points} points={points} />
              ))}
            </div>
          </div>
        </GlassCard>
      </Section>

      <Section number="07" eyebrow="Navigation" title="Sidebar with logo + topbar">
        <GlassCard padding="none" className="grid overflow-hidden lg:grid-cols-[256px_1fr]">
          <div className="hidden border-r border-line-soft bg-navy/55 px-3.5 pb-5 lg:block">
            <div className="flex h-20 items-center border-b border-line-soft px-2">
              <SidebarBrand panel="admin" />
            </div>
            <SidebarNav
              panel="admin"
              status={sampleStatus}
              activeHref="/admin/dashboard/"
              onLogout={previewAction}
            />
          </div>
          <div className="min-w-0">
            <Topbar
              panel="admin"
              user={sampleUser}
              notifications={sampleNotifications}
              onMarkAllRead={previewAction}
              onLogout={previewAction}
            />
            <div className="flex flex-col gap-6 px-4 py-7 sm:px-8">
              <p className="type-eyebrow">Content area ┬À padding 28 / 32 ┬À gap 24</p>
              <div className="grid gap-6 sm:grid-cols-3">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="h-[120px] rounded-card border border-line bg-white/10" />
                ))}
              </div>
              <div className="h-[290px] rounded-card border border-line bg-white/10" />
            </div>
          </div>
        </GlassCard>
        <Note>
          Below 1024px the sidebar is replaced by the bottom navigation (shown fixed at the bottom of this
          page).
        </Note>
      </Section>

      <Section number="08" eyebrow="Cards" title="Glass card &amp; stat card">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={<CalendarCheck />}
            tone="success"
            label="Present today"
            value="24"
            valueSuffix="/ 27"
            trend="Ôû▓ 2 vs yesterday"
            trendTone="success"
            progress={89}
          />
          <StatCard
            icon={<Clock />}
            tone="warning"
            label="Late today"
            value="3"
            trend="Ôû▓ 1 vs yesterday"
            trendTone="danger"
            hint="After 10:10 AM grace"
          />
          <StatCard
            icon={<TrendingUp />}
            tone="info"
            label="Overtime"
            value="46h"
            valueSuffix="30m"
            trend="This week"
            hint="11 employees"
          />
          <StatCard
            icon={<SquareCheck />}
            tone="danger"
            label="Pending tasks"
            value="12"
            trend="4 overdue"
            trendTone="danger"
            hint="Across 6 departments"
          />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <GlassCard>
            <CardHeader
              title="Upcoming deadlines"
              action={
                <Button variant="ghost" size="sm">
                  View all
                </Button>
              }
            />
            <ul className="divide-y divide-line-soft">
              {[
                {
                  name: "Tanvir Ahmed",
                  tone: "lavender" as const,
                  title: "Shapla Foods winter reel ÔÇö final cut",
                  meta: "Tanvir Ahmed ┬À Video Editing",
                  status: "in_progress" as const,
                },
                {
                  name: "Farhana Akter",
                  tone: "mint" as const,
                  title: "Meghna Textiles retargeting setup",
                  meta: "Farhana Akter ┬À Digital Marketing",
                  status: "pending" as const,
                },
              ].map((task) => (
                <li key={task.title} className="flex items-center gap-3 py-3">
                  <Avatar name={task.name} tone={task.tone} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">{task.title}</p>
                    <p className="type-label truncate text-xs">{task.meta}</p>
                  </div>
                  <StatusBadge kind="task" status={task.status} />
                </li>
              ))}
            </ul>
          </GlassCard>
          <GlassCard surface="tint" className="flex flex-col justify-between gap-4">
            <CardHeader
              title="Glass tint"
              subtitle="Highlights, totals, ÔÇ£youÔÇØ"
              action={<Badge tone="info">You</Badge>}
              className="mb-0"
            />
            <div className="flex items-baseline justify-between">
              <p className="text-sm font-semibold text-white">You&apos;ll receive</p>
              <p className="tabular text-2xl font-bold text-white">{formatBdt(32233)}</p>
            </div>
            <ProgressBar value={50} tone="warning" label="Late days toward next cut" size="md" />
          </GlassCard>
        </div>
      </Section>

      <Section number="09" eyebrow="Data &amp; overlays" title="Table, tabs, modal, toast, empty state">
        <GlassCard padding="none" className="overflow-hidden">
          <DataTable
            caption="Sample employees"
            columns={sampleColumns}
            rows={sampleRows}
            rowKey={(row) => row.id}
            pageSize={4}
          />
        </GlassCard>

        <div className="grid gap-6 lg:grid-cols-3">
          <GlassCard>
            <Tabs defaultValue="company" orientation="vertical" className="flex gap-4">
              <TabsList className="w-40 shrink-0">
                <TabsTrigger value="company">Company info</TabsTrigger>
                <TabsTrigger value="late">Late policy</TabsTrigger>
                <TabsTrigger value="stellar">Stellar API</TabsTrigger>
              </TabsList>
              <TabsContent value="company" className="type-body">
                Shown on payslips, reports and the login screen.
              </TabsContent>
              <TabsContent value="late" className="type-body">
                Every 3 lates in a month = 1 day&apos;s salary.
              </TabsContent>
              <TabsContent value="stellar" className="type-body">
                Fingerprint scanner check-in / check-out sync.
              </TabsContent>
            </Tabs>
            <div className="mt-5 border-t border-line-soft pt-4">
              <SegmentedControl
                aria-label="Chart range"
                size="sm"
                value={range}
                onChange={setRange}
                options={[
                  { value: "7", label: "7 days" },
                  { value: "30", label: "30 days" },
                ]}
              />
            </div>
          </GlassCard>

          <GlassCard className="flex flex-col items-start gap-3">
            <CardHeader title="Modal &amp; toast" subtitle="Glass strong, radius 20" className="mb-1" />
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="secondary">Open modal</Button>
              </DialogTrigger>
              <DialogContent eyebrow="Manual points" title="Give or deduct points">
                <div className="glass-tint flex items-center justify-between rounded-xl px-4 py-3.5">
                  <p className="type-body text-white">Salary effect ┬À November</p>
                  <p className="tabular text-lg font-bold text-success-text">{formatBdt(200, true)}</p>
                </div>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="secondary">Cancel</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button
                      onClick={() =>
                        toast({
                          title: "+2 points given to Rahim Uddin",
                          description: "Salary effect +200 BDT",
                          tone: "success",
                        })
                      }
                    >
                      Give +2 points
                    </Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => toast({ title: "Late policy saved", tone: "success" })}
              >
                Success toast
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  toast({
                    title: "Could not reach Stellar",
                    description: "Check the API key and try again.",
                    tone: "danger",
                  })
                }
              >
                Error toast
              </Button>
            </div>
          </GlassCard>

          <GlassCard>
            <EmptyState
              icon={<Inbox />}
              title="No complaints yet"
              description="New complaints from employees will show up here."
              action={
                <Button variant="secondary" size="sm">
                  Refresh
                </Button>
              }
              className="py-6"
            />
          </GlassCard>
        </div>
      </Section>

      <MobileBottomNav panel="employee" status={sampleStatus} onLogout={previewAction} />
    </main>
  );
}
