import { Badge } from "@/components/surface/badge";
import type { AttendanceDay } from "@/lib/api/admin-types";
import { t } from "@/lib/i18n";
import { formatDayMonth, formatShortDate } from "@/lib/format";
import { todayDate } from "@/lib/clock";

const statusColors = {
  on_time: "fill-sky",
  late: "fill-warning",
  absent: "fill-danger",
  leave: "fill-violet",
} as const;

export function AttendanceChart({ days, total }: { days: AttendanceDay[]; total: number }) {
  const max = Math.max(total, ...days.map((day) => day.records.length), 1);
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-x-4 gap-y-2">
        {(["on_time", "late", "absent", "leave"] as const).map((status) => (
          <Badge
            key={status}
            tone={
              status === "on_time"
                ? "info"
                : status === "late"
                  ? "warning"
                  : status === "absent"
                    ? "danger"
                    : "violet"
            }
          >
            {t(`status.attendance.${status}`)}
          </Badge>
        ))}
        <Badge>{t("dashboard.weeklyOff")}</Badge>
      </div>
      <svg viewBox="0 0 660 270" className="w-full" role="img" aria-label={t("dashboard.attendance")}>
        {[0, 1, 2, 3].map((step) => {
          const y = 225 - step * 65;
          return (
            <g key={step}>
              <line x1="36" x2="650" y1={y} y2={y} className="stroke-line-soft" strokeDasharray="3 3" />
              <text x="26" y={y + 4} textAnchor="end" className="fill-muted text-xs">
                {Math.round((max / 3) * step)}
              </text>
            </g>
          );
        })}
        {days.map((day, index) => {
          const slot = 600 / Math.max(days.length, 1);
          const barWidth = Math.min(56, slot * 0.7);
          const x = 44 + index * slot;
          let y = 225;
          const dayTitle = day.weeklyOff
            ? t("dashboard.weeklyOff")
            : (Object.keys(statusColors) as (keyof typeof statusColors)[])
                .map(
                  (status) =>
                    `${t(`status.attendance.${status}`)} ${
                      day.records.filter((r) => r.status === status).length
                    }`,
                )
                .join(", ");
          const dayName =
            day.date === todayDate() ? t("common.today") : formatShortDate(day.date).split(" ")[0];
          const showLabel = days.length <= 7 || index % 5 === 0 || index === days.length - 1;
          return (
            <g key={day.date}>
              <title>
                {formatShortDate(day.date)}: {day.records.length ? dayTitle : t("qa.noRecords")}
              </title>
              {day.weeklyOff ? (
                <rect
                  x={x}
                  y="30"
                  width={barWidth}
                  height="195"
                  rx="4"
                  className="fill-white/5 stroke-line"
                  strokeDasharray="3 3"
                />
              ) : (
                (Object.keys(statusColors) as (keyof typeof statusColors)[]).map((status) => {
                  const count = day.records.filter((r) => r.status === status).length;
                  const height = (count / max) * 195;
                  y -= height;
                  return (
                    <rect
                      key={status}
                      x={x}
                      y={y}
                      width={barWidth}
                      height={Math.max(0, height - (count ? 2 : 0))}
                      rx="4"
                      className={statusColors[status]}
                    />
                  );
                })
              )}
              <text x={x + barWidth / 2} y="246" textAnchor="middle" className="fill-body text-xs">
                {showLabel ? dayName : ""}
              </text>
              <text x={x + barWidth / 2} y="264" textAnchor="middle" className="fill-muted text-xs">
                {showLabel ? formatDayMonth(day.date) : ""}
              </text>
            </g>
          );
        })}
      </svg>
    </>
  );
}
