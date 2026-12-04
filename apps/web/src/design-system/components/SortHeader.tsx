import { ArrowDownIcon, ArrowUpIcon } from '@phosphor-icons/react';
import styles from './ListPage.module.css';

export interface SortHeaderProps {
  label: string;
  field: string;
  query: { sort: string; direction: 'asc' | 'desc' };
  onSort: (changes: { sort: string; direction: 'asc' | 'desc' }) => void;
}

/** A table column header that sorts by its field; pressing it again reverses the order. */
export function SortHeader({ label, field, query, onSort }: SortHeaderProps) {
  const active = query.sort === field;
  const ascending = query.direction === 'asc';
  return (
    <th scope="col" aria-sort={active ? (ascending ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        className={styles.sortButton}
        onClick={() => {
          onSort({ sort: field, direction: active && ascending ? 'desc' : 'asc' });
        }}
      >
        {label}
        {active &&
          (ascending ? (
            <ArrowUpIcon aria-hidden="true" size={14} weight="bold" />
          ) : (
            <ArrowDownIcon aria-hidden="true" size={14} weight="bold" />
          ))}
      </button>
    </th>
  );
}
