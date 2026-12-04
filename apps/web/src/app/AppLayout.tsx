import { Outlet } from 'react-router';
import styles from './AppLayout.module.css';

export function AppLayout() {
  return (
    <>
      <a className={styles.skipLink} href="#main">
        Skip to main content
      </a>
      <header className={styles.topBar}>
        <div className={styles.inner}>
          <span className={styles.wordmark}>E-Learning &amp; Training Performance Analytics</span>
        </div>
      </header>
      <main id="main" tabIndex={-1} className={styles.main}>
        <div className={styles.inner}>
          <Outlet />
        </div>
      </main>
    </>
  );
}
