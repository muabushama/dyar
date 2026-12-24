'use client';

import type { HTMLAttributes, ReactNode, TableHTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { EmptyState } from './feedback';

export function Table({ className, ...props }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full min-w-0 max-w-full overflow-x-auto rounded-md border border-outline-variant bg-surface">
      <table className={cn('w-full border-collapse text-start', className)} {...props} />
    </div>
  );
}

export function THead({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn('bg-surface-subtle', className)} {...props} />;
}

export function TBody(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...props} />;
}

export function TR({ className, ...props }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn('border-t border-outline-variant hover:bg-surface-subtle', className)} {...props} />;
}

export function TH({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn('px-4 py-3 font-label text-label-sm text-on-surface-variant text-start whitespace-nowrap', className)}
      {...props}
    />
  );
}

export function TD({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-4 py-3 font-body text-body-md text-on-surface text-start', className)} {...props} />;
}

export interface DataColumn<T> {
  key: string;
  header: string;
  className?: string;
  numeric?: boolean;
  render?: (row: T) => ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  caption,
}: {
  columns: DataColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  empty: string;
  caption?: string;
}) {
  if (rows.length === 0) {
    return <EmptyState message={empty} />;
  }
  return (
    <Table>
      {caption ? <caption className="px-3 py-2 font-label text-label-sm text-start">{caption}</caption> : null}
      <THead>
        <tr>
          {columns.map((column) => (
            <TH key={column.key} className={column.className} scope="col">
              {column.header}
            </TH>
          ))}
        </tr>
      </THead>
      <TBody>
        {rows.map((row, index) => (
          <TR key={rowKey(row, index)}>
            {columns.map((column) => (
              <TD key={column.key} className={column.className} dir={column.numeric ? 'ltr' : undefined}>
                {column.render
                  ? column.render(row)
                  : String((row as Record<string, unknown>)[column.key] ?? '')}
              </TD>
            ))}
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
