import {
  CheckCircleIcon,
  InfoIcon,
  WarningIcon,
  XCircleIcon,
  type Icon,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import styles from './Banner.module.css';

export type BannerTone = 'success' | 'warning' | 'danger' | 'info';

const ICONS: Record<BannerTone, Icon> = {
  success: CheckCircleIcon,
  warning: WarningIcon,
  danger: XCircleIcon,
  info: InfoIcon,
};

export interface BannerProps {
  tone: BannerTone;
  title?: string;
  children?: ReactNode;
  actions?: ReactNode;
}

/**
 * Inline message for a page or form. Errors are announced assertively, everything else
 * politely. Render it conditionally so screen readers announce it when it appears.
 */
export function Banner({ tone, title, children, actions }: BannerProps) {
  const IconComponent = ICONS[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`${styles.banner} ${styles[tone]}`}
    >
      <IconComponent aria-hidden="true" size={20} weight="bold" className={styles.icon} />
      <div className={styles.body}>
        {title !== undefined && <p className={styles.title}>{title}</p>}
        {children !== undefined && <div>{children}</div>}
        {actions !== undefined && <div className={styles.actions}>{actions}</div>}
      </div>
    </div>
  );
}
