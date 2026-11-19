"use client";

import { useRef, useState } from "react";
import { FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { http } from "@/lib/api/http/fetcher";
import { sanitize, type PdfContent } from "@/lib/reports/pdf-content";
import { t } from "@/lib/i18n";

export function PayslipButton({
  employeeId,
  month,
  disabled = false,
}: {
  employeeId?: string;
  month: string;
  disabled?: boolean;
}) {
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  async function download() {
    if (busy.current) return;
    busy.current = true;
    setPreparing(true);
    setError("");
    try {
      const path = employeeId
        ? `/employees/${encodeURIComponent(employeeId)}/salary/payslip`
        : "/me/salary/payslip";
      const content = await http.get<PdfContent>(`${path}?month=${encodeURIComponent(month)}`);
      const { downloadPdf } = await import("@/lib/reports/pdf-render");
      await downloadPdf(sanitize(content));
    } catch {
      setError("Could not download payslip. Please try again.");
    } finally {
      busy.current = false;
      setPreparing(false);
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <Button variant="secondary" disabled={disabled || preparing} aria-busy={preparing} onClick={download}>
        <FileDown />
        {preparing ? "Preparing…" : t("adminC.payslip")}
      </Button>
      {error && (
        <p role="alert" className="text-xs text-danger-text">
          {error}
        </p>
      )}
    </div>
  );
}
