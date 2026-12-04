import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react';
import {
  Select as AriaSelect,
  Button as AriaButton,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  SelectValue,
  Text,
  type Key,
} from 'react-aria-components';
import { FieldErrorMessage } from './TextField.tsx';
import styles from './Field.module.css';
import { cx } from '../cx.ts';

export interface SelectOption<K extends string> {
  id: K;
  label: string;
}

export interface SelectProps<K extends string> {
  label: string;
  options: readonly SelectOption<K>[];
  value?: K | null;
  defaultValue?: K;
  onChange?: (value: K | null) => void;
  name?: string;
  description?: string;
  placeholder?: string;
  isRequired?: boolean;
}

/** Single-choice select. Option ids are the values submitted with forms. */
export function Select<K extends string>({
  label,
  options,
  value,
  defaultValue,
  onChange,
  description,
  placeholder = 'Select…',
  ...props
}: SelectProps<K>) {
  const isKnown = (key: Key | null): key is K => options.some((option) => option.id === key);
  return (
    <AriaSelect
      {...props}
      {...(value === undefined ? {} : { value })}
      {...(defaultValue === undefined ? {} : { defaultValue })}
      onChange={(key) => onChange?.(isKnown(key) ? key : null)}
      placeholder={placeholder}
      className={cx(styles.field)}
    >
      <Label className={cx(styles.label)}>{label}</Label>
      {description !== undefined && (
        <Text slot="description" className={cx(styles.description)}>
          {description}
        </Text>
      )}
      <AriaButton className={cx(styles.trigger)}>
        <SelectValue>
          {({ isPlaceholder, defaultChildren }) => (
            <span className={isPlaceholder ? styles.placeholder : undefined}>
              {defaultChildren}
            </span>
          )}
        </SelectValue>
        <CaretDownIcon aria-hidden="true" size={16} />
      </AriaButton>
      <FieldErrorMessage label={label} />
      <Popover className={cx(styles.popover)}>
        <ListBox className={cx(styles.listBox)} items={options}>
          {(option) => (
            <ListBoxItem id={option.id} textValue={option.label} className={cx(styles.option)}>
              {({ isSelected }) => (
                <>
                  {option.label}
                  {isSelected && <CheckIcon aria-hidden="true" size={16} />}
                </>
              )}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </AriaSelect>
  );
}
