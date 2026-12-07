import { BookOpenTextIcon, CertificateIcon, ChartLineUpIcon } from '@phosphor-icons/react';
import { Link, Outlet } from 'react-router';
import { PRODUCT_NAME } from '../design-system/components/PageHeader.tsx';
import styles from './PublicLayout.module.css';

/** Layout for pages used without signing in: sign-in, password links, not found. */
export function PublicLayout() {
  return (
    <div className={styles.layout}>
      <a className={styles.skipLink} href="#main">
        Skip to main content
      </a>
      <header className={styles.topBar}>
        <Link to="/" className={styles.wordmark}>
          <span className={styles.mark} aria-hidden="true">
            EL
          </span>
          {PRODUCT_NAME}
        </Link>
      </header>
      <aside className={styles.aside} aria-label="About this platform">
        <p className={styles.asideTitle}>Learn at your own pace, and see what improves.</p>
        <ul className={styles.points}>
          <li>
            <BookOpenTextIcon aria-hidden="true" size={22} />
            Self-paced courses with modules, topics and materials
          </li>
          <li>
            <ChartLineUpIcon aria-hidden="true" size={22} />
            Assessments before and after, with your change in score
          </li>
          <li>
            <CertificateIcon aria-hidden="true" size={22} />
            Certificates you can download and anyone can verify
          </li>
        </ul>
      </aside>
      <main id="main" tabIndex={-1} className={styles.main}>
        <div className={styles.inner}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
