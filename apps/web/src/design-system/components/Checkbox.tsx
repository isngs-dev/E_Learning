import { CheckIcon } from '@phosphor-icons/react';
import { CheckboxButton, CheckboxField, type CheckboxFieldProps } from 'react-aria-components';
import styles from './Field.module.css';
import { cx } from '../cx.ts';

export interface CheckboxProps extends Omit<
  CheckboxFieldProps,
  'className' | 'style' | 'children'
> {
  children: string;
}

export function Checkbox({ children, ...props }: CheckboxProps) {
  return (
    <CheckboxField {...props}>
      <CheckboxButton className={cx(styles.checkbox)}>
        {({ isSelected }) => (
          <>
            <span className={cx(styles.box)} aria-hidden="true">
              {isSelected && <CheckIcon size={14} weight="bold" />}
            </span>
            {children}
          </>
        )}
      </CheckboxButton>
    </CheckboxField>
  );
}
