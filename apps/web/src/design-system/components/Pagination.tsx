import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { Button } from './Button.tsx';
import styles from './Pagination.module.css';

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  /** Plural noun for the summary, e.g. "users". */
  noun: string;
  onPageChange: (page: number) => void;
}

const numberFormat = new Intl.NumberFormat();

export function Pagination({ page, pageSize, total, noun, onPageChange }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className={styles.pagination}>
      <p className={styles.summary}>
        {numberFormat.format(first)}–{numberFormat.format(last)} of {numberFormat.format(total)}{' '}
        {noun}
      </p>
      <div className={styles.controls}>
        <Button
          variant="secondary"
          isDisabled={page <= 1}
          onPress={() => {
            onPageChange(page - 1);
          }}
        >
          <CaretLeftIcon aria-hidden="true" size={16} />
          Previous
        </Button>
        <span className={styles.page}>
          Page {page} of {pages}
        </span>
        <Button
          variant="secondary"
          isDisabled={page >= pages}
          onPress={() => {
            onPageChange(page + 1);
          }}
        >
          Next
          <CaretRightIcon aria-hidden="true" size={16} />
        </Button>
      </div>
    </nav>
  );
}
