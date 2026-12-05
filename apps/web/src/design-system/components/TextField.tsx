import { EyeIcon, EyeSlashIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { useContext, useState } from 'react';
import {
  TextField as AriaTextField,
  FieldError,
  FieldErrorContext,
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
import { usePointerPressed } from '../usePointerPressed.ts';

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

function ErrorContent({ message }: { message: string }) {
  return (
    <>
      <WarningCircleIcon aria-hidden="true" size={18} weight="bold" />
      <span>{message}</span>
    </>
  );
}

/**
 * The field's error, described by the field while it is invalid. When a correction clears the
 * error on blur because a press elsewhere took focus (for example on the submit button), the
 * line keeps its space, hidden, until the press is released, so the target does not move up
 * under the pointer and lose the click.
 */
export function FieldErrorMessage({ label }: { label: string }) {
  const validation = useContext(FieldErrorContext);
  const message = validation?.isInvalid ? validationMessage(label, validation) : null;
  const [shown, setShown] = useState(message);
  const pressed = usePointerPressed(shown !== null);
  if (message !== null ? message !== shown : shown !== null && !pressed) setShown(message);

  if (message === null) {
    return shown === null ? null : (
      <div className={cx(styles.error, styles.errorHeld)} aria-hidden="true">
        <ErrorContent message={shown} />
      </div>
    );
  }
  return (
    <FieldError className={cx(styles.error)}>
      <ErrorContent message={message} />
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
