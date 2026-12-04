import {
  CheckCircleIcon,
  InfoIcon,
  WarningIcon,
  XCircleIcon,
  type Icon,
} from '@phosphor-icons/react';
import styles from './StatusLabel.module.css';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const ICONS: Record<StatusTone, Icon> = {
  success: CheckCircleIcon,
  warning: WarningIcon,
  danger: XCircleIcon,
  info: InfoIcon,
  neutral: InfoIcon,
};

/** Status is always conveyed by text and icon, never colour alone. */
export function StatusLabel({ tone, children }: { tone: StatusTone; children: string }) {
  const IconComponent = ICONS[tone];
  return (
    <span className={`${styles.label} ${styles[tone]}`}>
      <IconComponent aria-hidden="true" size={16} weight="bold" />
      {children}
    </span>
  );
}
