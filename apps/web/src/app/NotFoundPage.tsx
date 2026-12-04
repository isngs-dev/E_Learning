import { Link } from 'react-router';
import { PageHeader } from '../design-system/components/PageHeader.tsx';
import styles from './NotFoundPage.module.css';

export function NotFoundPage() {
  return (
    <div className={styles.page}>
      <PageHeader
        title="Page not found"
        description="The address may be mistyped, or the page may have moved."
      />
      <p>
        <Link to="/">Go to the start page</Link>
      </p>
    </div>
  );
}
