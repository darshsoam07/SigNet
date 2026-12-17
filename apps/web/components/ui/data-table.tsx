"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface DataTableColumn<Row> {
  key: string;
  header: string;
  className?: string;
  render: (row: Row) => ReactNode;
}

interface DataTableProps<Row> {
  columns: DataTableColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  onRowSelect?: (row: Row) => void;
  selectedKey?: string | null;
  caption: string;
  emptyMessage: string;
  className?: string;
}

/**
 * Glassmorphic data table with WAI-ARIA grid keyboard support:
 * ArrowUp/ArrowDown move between rows (roving tabindex), Enter/Space
 * selects the focused row.
 */
export function DataTable<Row>({
  columns,
  rows,
  rowKey,
  onRowSelect,
  selectedKey,
  caption,
  emptyMessage,
  className,
}: DataTableProps<Row>) {
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      rowRefs.current[Math.min(index + 1, rows.length - 1)]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      rowRefs.current[Math.max(index - 1, 0)]?.focus();
    } else if ((event.key === "Enter" || event.key === " ") && onRowSelect) {
      event.preventDefault();
      const row = rows[index];
      if (row) onRowSelect(row);
    }
  };

  return (
    <div className={cn("glass overflow-hidden rounded-xl", className)}>
      <div className="log-scroll overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-border bg-obsidian-800/70 text-left">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    "px-4 py-3 font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground",
                    column.className,
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-10 text-center text-muted-foreground"
                >
                  {emptyMessage}
                </td>
              </tr>
            )}
            {rows.map((row, index) => {
              const key = rowKey(row);
              const selected = key === selectedKey;
              return (
                <tr
                  key={key}
                  ref={(node) => {
                    rowRefs.current[index] = node;
                  }}
                  tabIndex={index === 0 ? 0 : -1}
                  aria-selected={selected}
                  onClick={() => onRowSelect?.(row)}
                  onKeyDown={(event) => onKeyDown(event, index)}
                  className={cn(
                    "border-b border-border/60 transition-colors duration-200 last:border-0",
                    onRowSelect && "cursor-pointer",
                    selected
                      ? "bg-primary/10 shadow-[inset_2px_0_0_var(--primary)]"
                      : "hover:bg-secondary/50",
                  )}
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={cn("px-4 py-3 align-middle", column.className)}
                    >
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
