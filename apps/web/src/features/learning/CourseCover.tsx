import { BookOpenTextIcon } from '@phosphor-icons/react';
import styles from './Learning.module.css';

const TONES = 6;

/** Same course, same tone: a small stable hash of the course code. */
function toneFor(code: string): number {
  let hash = 0;
  for (const char of code) hash = (hash * 31 + char.charCodeAt(0)) % 9973;
  return (hash % TONES) + 1;
}

/** A solid-colour cover with the course code. Decorative; the card title names the course. */
export function CourseCover({ code }: { code: string }) {
  return (
    <div className={styles.cover} data-tone={toneFor(code)} aria-hidden="true">
      <BookOpenTextIcon size={28} weight="duotone" />
      <span className={styles.coverCode}>{code}</span>
    </div>
  );
}
