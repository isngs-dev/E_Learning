import { Link, Outlet } from 'react-router';
import { PRODUCT_NAME } from '../design-system/components/PageHeader.tsx';
import styles from './PublicLayout.module.css';

/** Layout for pages used without signing in: sign-in, password links, not found. */
export function PublicLayout() {
  return (
    <>
      <a className={styles.skipLink} href="#main">
        Skip to main content
      </a>
      <header className={styles.topBar}>
        <div className={styles.inner}>
          <Link to="/" className={styles.wordmark}>
            {PRODUCT_NAME}
          </Link>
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
