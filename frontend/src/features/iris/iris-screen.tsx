"use client";

import { IrisChat } from "@/components/iris/iris-chat";
import type { UserRole } from "@/types";

export function IrisScreen({ role }: { role: UserRole }) {
  return <IrisChat role={role} />;
}
