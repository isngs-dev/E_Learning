import styles from './FullPageStatus.module.css';

/** Shown while the session is checked or a route bundle loads. */
export function FullPageStatus({ children = 'Loading…' }: { children?: string }) {
  return (
    <main id="main" className={styles.status}>
      <p role="status">{children}</p>
    </main>
  );
}
