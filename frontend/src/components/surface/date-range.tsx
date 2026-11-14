"use client";

import { DatePicker } from "./date-picker";
import { Field } from "./field";
import { t } from "@/lib/i18n";

export function DateRange({
  from,
  to,
  onFrom,
  onTo,
}: {
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  return (
    <div className="flex w-full flex-wrap items-start gap-3">
      <Field label={t("qa.rangeFrom")} htmlFor="range-from" className="w-full sm:w-56">
        <DatePicker id="range-from" value={from} onChange={onFrom} invalid={Boolean(to && from > to)} />
      </Field>
      <Field label={t("qa.rangeTo")} htmlFor="range-to" className="w-full sm:w-56">
        <DatePicker id="range-to" value={to} onChange={onTo} invalid={Boolean(from && to < from)} />
      </Field>
      {from && to && from > to && (
        <p role="alert" className="w-full text-sm text-danger-text">
          {t("qa.rangeError")}
        </p>
      )}
    </div>
  );
}
