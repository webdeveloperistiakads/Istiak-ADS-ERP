"use client";

import { ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp } from "lucide-react";
import * as React from "react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface Column<Row> {
  key: string;
  header: string;
  cell: (row: Row) => React.ReactNode;
  /** Return a comparable value to make the header sortable. */
  sortValue?: (row: Row) => string | number;
  align?: "left" | "right" | "center";
  className?: string;
}

interface DataTableProps<Row> {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  /** Rows per page; omit to show every row without pagination. */
  pageSize?: number;
  /** Footer text builder; defaults to "Showing 1–10 of 25". */
  summary?: (range: { from: number; to: number; total: number }) => string;
  /** Shown when there are no rows. */
  empty?: React.ReactNode;
  caption: string;
  className?: string;
  onRowSelect?: (row: Row) => void;
  selectedRowKey?: string;
}

const alignClass = { left: "text-left", right: "text-right", center: "text-center" };

/** Glass table: sortable headers, horizontal scroll on narrow screens, pagination. */
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  pageSize,
  summary,
  empty,
  caption,
  className,
  onRowSelect,
  selectedRowKey,
}: DataTableProps<Row>) {
  const [sort, setSort] = React.useState<{ key: string; direction: 1 | -1 } | null>(null);
  const [page, setPage] = React.useState(1);

  const sorted = React.useMemo(() => {
    const column = sort && columns.find((item) => item.key === sort.key);
    if (!sort || !column?.sortValue) return rows;
    const value = column.sortValue;
    return [...rows].sort((a, b) => {
      const left = value(a);
      const right = value(b);
      const order =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : String(left).localeCompare(String(right));
      return order * sort.direction;
    });
  }, [rows, columns, sort]);

  const size = pageSize ?? Math.max(sorted.length, 1);
  const pageCount = Math.max(1, Math.ceil(sorted.length / size));
  const current = Math.min(page, pageCount);
  const visible = sorted.slice((current - 1) * size, current * size);
  const range = {
    from: sorted.length ? (current - 1) * size + 1 : 0,
    to: Math.min(current * size, sorted.length),
    total: sorted.length,
  };

  function toggleSort(key: string) {
    setPage(1);
    setSort((previous) =>
      previous?.key !== key
        ? { key, direction: 1 }
        : previous.direction === 1
          ? { key, direction: -1 }
          : null,
    );
  }

  return (
    <div className={cn("flex flex-col", className)}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-y border-line-soft bg-white/[0.04]">
              {columns.map((column) => {
                const active = sort?.key === column.key;
                const SortIcon = !active ? ChevronsUpDown : sort.direction === 1 ? ChevronUp : ChevronDown;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={active ? (sort.direction === 1 ? "ascending" : "descending") : undefined}
                    className={cn(
                      "h-11 whitespace-nowrap px-4 text-xs font-semibold text-muted first:pl-[22px] last:pr-[22px]",
                      alignClass[column.align ?? "left"],
                      column.className,
                    )}
                  >
                    {column.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(column.key)}
                        title={t("table.sortBy", { column: column.header })}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md hover:text-white",
                          active && "text-white",
                        )}
                      >
                        {column.header}
                        <SortIcon className="size-3.5" />
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={rowKey(row)}
                tabIndex={onRowSelect ? 0 : undefined}
                aria-selected={onRowSelect ? rowKey(row) === selectedRowKey : undefined}
                onClick={onRowSelect ? () => onRowSelect(row) : undefined}
                onKeyDown={
                  onRowSelect
                    ? (event) => {
                        if (
                          event.target === event.currentTarget &&
                          (event.key === "Enter" || event.key === " ")
                        ) {
                          event.preventDefault();
                          onRowSelect(row);
                        }
                      }
                    : undefined
                }
                className={cn(
                  "border-b border-line-soft transition-colors last:border-b-0 hover:bg-white/[0.03]",
                  onRowSelect && "cursor-pointer",
                  rowKey(row) === selectedRowKey && "bg-sky-soft",
                )}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(
                      "tabular h-14 px-4 text-body first:pl-[22px] last:pr-[22px]",
                      alignClass[column.align ?? "left"],
                      column.className,
                    )}
                  >
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sorted.length === 0 &&
        (empty ?? <p className="type-label px-6 py-10 text-center">{t("table.empty")}</p>)}

      {pageSize !== undefined && sorted.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft px-[22px] py-3.5">
          <p className="type-label tabular">{summary ? summary(range) : t("table.showing", range)}</p>
          <Pagination page={current} pageCount={pageCount} onChange={setPage} />
        </div>
      )}
    </div>
  );
}

interface PaginationProps {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}

const pageButton =
  "tabular flex size-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-[13px] font-semibold text-body transition-colors hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-40";

/** Shows first, last and the pages around the current one: 1 2 3 … 26. */
function Pagination({ page, pageCount, onChange }: PaginationProps) {
  const pages = Array.from({ length: pageCount }, (_, index) => index + 1).filter(
    (item) => item === 1 || item === pageCount || Math.abs(item - page) <= 1 || (page <= 2 && item <= 3),
  );

  return (
    <nav aria-label={t("table.pagination")} className="flex items-center gap-1.5">
      <button
        type="button"
        className={pageButton}
        disabled={page === 1}
        aria-label={t("table.previous")}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft className="size-4" />
      </button>
      {pages.map((item, index) => (
        <React.Fragment key={item}>
          {index > 0 && item - pages[index - 1] > 1 && (
            <span aria-hidden className="px-1 text-muted">
              …
            </span>
          )}
          <button
            type="button"
            aria-label={t("table.page", { page: item })}
            aria-current={item === page ? "page" : undefined}
            onClick={() => onChange(item)}
            className={cn(pageButton, item === page && "border-sky/60 bg-sky-soft text-white")}
          >
            {item}
          </button>
        </React.Fragment>
      ))}
      <button
        type="button"
        className={pageButton}
        disabled={page === pageCount}
        aria-label={t("table.next")}
        onClick={() => onChange(page + 1)}
      >
        <ChevronRight className="size-4" />
      </button>
    </nav>
  );
}
