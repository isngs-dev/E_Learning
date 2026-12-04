import { PASSWORD_MIN_LENGTH } from '@elearning/contracts';
import { CheckCircleIcon, CircleIcon } from '@phosphor-icons/react';
import styles from './PasswordGuidance.module.css';

/**
 * Live guidance for a new password. Only length can be checked in the browser; the
 * server also rejects common passwords and passwords containing the email address.
 */
export function PasswordGuidance({ password }: { password: string }) {
  const length = Array.from(password).length;
  const longEnough = length >= PASSWORD_MIN_LENGTH;
  return (
    <ul className={styles.list} aria-label="Password requirements">
      <li className={longEnough ? styles.met : undefined}>
        {longEnough ? (
          <CheckCircleIcon aria-hidden="true" size={18} weight="fill" />
        ) : (
          <CircleIcon aria-hidden="true" size={18} />
        )}
        <span>
          At least {PASSWORD_MIN_LENGTH} characters{' '}
          <span className={styles.count}>
            ({length} {longEnough ? '— met' : 'so far'})
          </span>
        </span>
      </li>
      <li>
        <CircleIcon aria-hidden="true" size={18} />
        <span>Not a commonly used password or your email address (checked when you save)</span>
      </li>
    </ul>
  );
}
