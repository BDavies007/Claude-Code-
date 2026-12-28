import type { LucideIcon } from "lucide-react";
import {
  ResourceTable,
  type ResourceTableProps,
  type Values,
} from "./resource-table";

export type { ActionResult, Field, FieldOption } from "./resource-table";

export interface Column<T> {
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
}

interface ResourceManagerProps<T>
  extends Omit<ResourceTableProps, "rows" | "columns" | "emptyIcon"> {
  rows: T[];
  columns: Column<T>[];
  getId: (row: T) => string;
  /** Map a row to its editable form values (for the edit dialog). */
  toValues: (row: T) => Values;
  emptyIcon: LucideIcon;
}

/**
 * List, create, edit and delete for one kind of record. This half runs on the
 * server and renders the cells, because functions can't be passed to a client
 * component. Keep it free of "use client".
 */
export function ResourceManager<T>({
  rows,
  columns,
  getId,
  toValues,
  emptyIcon: Icon,
  ...rest
}: ResourceManagerProps<T>) {
  return (
    <ResourceTable
      {...rest}
      emptyIcon={<Icon />}
      columns={columns.map(({ header, className }) => ({ header, className }))}
      rows={rows.map((row) => ({
        id: getId(row),
        cells: columns.map((c) => c.cell(row)),
        values: toValues(row),
      }))}
    />
  );
}
