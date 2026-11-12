"use client";

import { Avatar } from "@/components/surface/avatar";
import type { Employee } from "@/types";

export function Person({ employee, department }: {
  employee?: Employee;
  department?: string;
}) {
  return employee ? (
    <div className="flex items-center gap-3 py-2">
      <Avatar name={employee.fullName} tone={employee.avatarTone} />
      <div>
        <p className="font-semibold text-white">{employee.fullName}</p>
        {department && <p className="type-label text-xs">{department}</p>}
      </div>
    </div>
  ) : (
    <span>—</span>
  );
}
