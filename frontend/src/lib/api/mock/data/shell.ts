import { t } from "@/lib/i18n";
import { MOCK_SYNC_TIME } from "@/lib/clock";
import type { AppNotification, UserRole } from "@/types";

export const shellStatus = {
  scannerOnline: true,
  lastSync: MOCK_SYNC_TIME,
};

// The PDF shows only the unread counts (admin 3, employee 2). The items below
// are written from events that appear elsewhere in the PDF.
export const notifications: Record<UserRole, AppNotification[]> = {
  admin: [
    {
      id: "N-A1",
      title: t("shell.notificationComplaintTitle"),
      body: t("shell.notificationComplaintBody"),
      when: "35 min ago",
      read: false,
    },
    {
      id: "N-A2",
      title: t("shell.notificationOvertimeTitle"),
      body: t("shell.notificationOvertimeBody"),
      when: "2 h ago",
      read: false,
    },
    {
      id: "N-A3",
      title: t("shell.notificationTwoFactorTitle"),
      body: t("shell.notificationTwoFactorBody"),
      when: "Today",
      read: false,
    },
    {
      id: "N-A4",
      title: t("shell.notificationReportsTitle"),
      body: t("shell.notificationReportsBody"),
      when: "Yesterday",
      read: true,
    },
  ],
  employee: [
    {
      id: "N-E1",
      title: t("shell.notificationPointsTitle"),
      body: t("shell.notificationPointsBody"),
      when: "Today",
      read: false,
    },
    {
      id: "N-E2",
      title: t("shell.notificationTaskTitle"),
      body: t("shell.notificationTaskBody"),
      when: "Today",
      read: false,
    },
    {
      id: "N-E3",
      title: t("shell.notificationLateTitle"),
      body: t("shell.notificationLateBody"),
      when: "Mon 9 Nov",
      read: true,
    },
  ],
};
