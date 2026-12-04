import { RoleSchema, type UserSummary } from '@elearning/contracts';
import { useMutation } from '@tanstack/react-query';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import { Select } from '../../design-system/components/Select.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { ApiError, formValues } from '../../lib/api-client.ts';
import { inviteUser } from './api.ts';
import { ROLE_LABELS } from './labels.ts';
import styles from '../../design-system/components/ListPage.module.css';
import { cx } from '../../design-system/cx.ts';

const ROLE_OPTIONS = RoleSchema.options.map((role) => ({ id: role, label: ROLE_LABELS[role] }));

export interface InviteUserDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onInvited: (user: UserSummary) => void;
}

export function InviteUserDialog({ isOpen, onOpenChange, onInvited }: InviteUserDialogProps) {
  const invite = useMutation({
    mutationFn: (values: Record<string, string>) => {
      const role = RoleSchema.parse(values.role);
      return inviteUser({ name: values.name ?? '', email: values.email ?? '', role });
    },
    onSuccess: (user) => {
      onInvited(user);
      onOpenChange(false);
    },
  });

  return (
    <Dialog
      title="Invite a user"
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) invite.reset();
        onOpenChange(open);
      }}
    >
      <p className={cx(styles.dialogText)}>
        We will email them a link to set their password. The link expires after 72 hours; you can
        send a new one from the user list.
      </p>
      {invite.isError && !(invite.error instanceof ApiError && invite.error.status === 409) && (
        <Banner tone="danger">{invite.error.message}</Banner>
      )}
      <Form
        className={cx(styles.dialogForm)}
        validationErrors={invite.error instanceof ApiError ? invite.error.fieldErrors : {}}
        onSubmit={(event) => {
          event.preventDefault();
          invite.mutate(formValues(event.currentTarget));
        }}
      >
        <TextField
          label="Full name"
          name="name"
          autoComplete="off"
          maxLength={120}
          isRequired
          autoFocus
        />
        <TextField label="Email address" name="email" type="email" autoComplete="off" isRequired />
        <Select label="Role" name="role" options={ROLE_OPTIONS} defaultValue="LEARNER" isRequired />
        <DialogActions>
          <Button variant="secondary" slot="close">
            Cancel
          </Button>
          <Button type="submit" isPending={invite.isPending}>
            {invite.isPending ? 'Sending…' : 'Send invitation'}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
