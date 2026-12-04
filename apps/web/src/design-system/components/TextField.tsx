import { EyeIcon, EyeSlashIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import {
  TextField as AriaTextField,
  FieldError,
  Input,
  Label,
  TextArea,
  Text,
  ToggleButton,
  type TextFieldProps as AriaTextFieldProps,
  type ValidationResult,
} from 'react-aria-components';
import styles from './Field.module.css';
import { cx } from '../cx.ts';

export interface TextFieldProps extends Omit<
  AriaTextFieldProps,
  'className' | 'style' | 'children'
> {
  label: string;
  description?: string;
  /** Adds a show/hide control for password fields. */
  revealable?: boolean;
  /** Multi-line text (descriptions). */
  multiline?: boolean;
}

/** Human messages for native constraint failures; server and custom messages pass through. */
export function validationMessage(
  label: string,
  { validationDetails, validationErrors }: ValidationResult,
) {
  if (validationDetails.valueMissing) return `Enter ${label.toLowerCase()}.`;
  if (validationDetails.typeMismatch) return 'Enter a valid email address.';
  return validationErrors.join(' ');
}

export function FieldErrorMessage({ label }: { label: string }) {
  return (
    <FieldError className={cx(styles.error)}>
      {(validation) => (
        <>
          <WarningCircleIcon aria-hidden="true" size={18} weight="bold" />
          <span>{validationMessage(label, validation)}</span>
        </>
      )}
    </FieldError>
  );
}

export function TextField({
  label,
  description,
  revealable = false,
  multiline = false,
  type = 'text',
  ...props
}: TextFieldProps) {
  const [revealed, setRevealed] = useState(false);
  return (
    <AriaTextField
      {...props}
      type={revealable && revealed ? 'text' : type}
      className={cx(styles.field, revealable && styles.revealable)}
    >
      <Label className={cx(styles.label)}>{label}</Label>
      {description !== undefined && (
        <Text slot="description" className={cx(styles.description)}>
          {description}
        </Text>
      )}
      <div className={cx(styles.control)}>
        {multiline ? (
          <TextArea className={cx(styles.input, styles.textarea)} rows={4} />
        ) : (
          <Input className={cx(styles.input)} />
        )}
        {revealable && (
          <ToggleButton
            className={cx(styles.reveal)}
            aria-label="Show password"
            isSelected={revealed}
            onChange={setRevealed}
          >
            {revealed ? (
              <EyeSlashIcon aria-hidden="true" size={20} />
            ) : (
              <EyeIcon aria-hidden="true" size={20} />
            )}
          </ToggleButton>
        )}
      </div>
      <FieldErrorMessage label={label} />
    </AriaTextField>
  );
}
