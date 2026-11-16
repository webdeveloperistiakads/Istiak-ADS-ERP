/** Quote every field and neutralize formula prefixes even after whitespace. */
export function csvText(rows: (string | number | undefined)[][]): string {
  return rows
    .map((row) =>
      row
        .map((value) => {
          const text = String(value ?? "");
          const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text) ? `'${text}` : text;
          return `"${safe.replace(/"/g, '""')}"`;
        })
        .join(","),
    )
    .join("\r\n");
}

export function dateInRange(date: string, from: string, to: string): boolean {
  return Boolean(from && to && from <= to && date >= from && date <= to);
}
