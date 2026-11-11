import en from "@/messages/en.json";

type Messages = typeof en;
type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type MessageKey = Leaves<Messages>;

/** App-owned message lookup: t("nav.dashboard"), t("table.showing", { from: 1, to: 10, total: 25 }). */
export function t(key: MessageKey, values?: Record<string, string | number>): string {
  let message: unknown = en;
  for (const part of key.split(".")) message = (message as Record<string, unknown>)?.[part];
  if (typeof message !== "string") return key;
  return values
    ? message.replace(/\{(\w+)\}/g, (match, name) => String(values[name] ?? match))
    : message;
}
