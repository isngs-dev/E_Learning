import { DotsThreeVerticalIcon } from '@phosphor-icons/react';
import { Button as AriaButton, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import styles from './ActionMenu.module.css';
import { cx } from '../cx.ts';

export interface MenuAction {
  id: string;
  label: string;
  tone?: 'danger';
  onAction: () => void;
}

/** Row-level actions behind one labelled button; keyboard and screen-reader operable. */
export function ActionMenu({ label, actions }: { label: string; actions: readonly MenuAction[] }) {
  return (
    <MenuTrigger>
      <AriaButton aria-label={label} className={cx(styles.trigger)}>
        <DotsThreeVerticalIcon aria-hidden="true" size={20} weight="bold" />
      </AriaButton>
      <Popover placement="bottom end" className={cx(styles.popover)}>
        <Menu
          className={cx(styles.menu)}
          items={actions}
          onAction={(key) => actions.find((action) => action.id === key)?.onAction()}
        >
          {(action) => (
            <MenuItem
              id={action.id}
              className={cx(styles.item, action.tone === 'danger' && styles.danger)}
            >
              {action.label}
            </MenuItem>
          )}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}
