import type { AdminCourse } from '@elearning/contracts';
import { useMutation } from '@tanstack/react-query';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import { cx } from '../../design-system/cx.ts';
import styles from '../../design-system/components/ListPage.module.css';
import { TextField } from '../../design-system/components/TextField.tsx';
import { ApiError, formValues } from '../../lib/api-client.ts';
import { addModule, addTopic, updateItem } from './api.ts';

export type ItemDialogTarget =
  | { mode: 'add'; kind: 'module' | 'topic'; parentId: string }
  | {
      mode: 'edit';
      kind: 'module' | 'topic';
      item: { id: string; title: string; description: string };
    };

export interface ItemDialogProps {
  target: ItemDialogTarget | null;
  onClose: () => void;
  onSaved: (course: AdminCourse) => void;
}

/** Add or edit a module or topic. */
export function ItemDialog({ target, onClose, onSaved }: ItemDialogProps) {
  const save = useMutation({
    mutationFn: ({ to, values }: { to: ItemDialogTarget; values: Record<string, string> }) => {
      const body = { title: values.title ?? '', description: values.description ?? '' };
      if (to.mode === 'edit') return updateItem(to.kind, to.item.id, body);
      return to.kind === 'module' ? addModule(to.parentId, body) : addTopic(to.parentId, body);
    },
    onSuccess: (course) => {
      onSaved(course);
      onClose();
    },
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  const noun = target?.kind === 'topic' ? 'topic' : 'module';
  const editing = target?.mode === 'edit' ? target.item : undefined;

  return (
    <Dialog
      title={target?.mode === 'edit' ? `Edit ${noun}` : `Add a ${noun}`}
      isOpen={target !== null}
      onOpenChange={(open) => {
        if (!open) {
          save.reset();
          onClose();
        }
      }}
    >
      {save.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(styles.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          if (target !== null) save.mutate({ to: target, values: formValues(event.currentTarget) });
        }}
      >
        <TextField
          label="Title"
          name="title"
          defaultValue={editing?.title ?? ''}
          maxLength={200}
          isRequired
          autoFocus
        />
        <TextField
          label="Description"
          name="description"
          description="Optional"
          defaultValue={editing?.description ?? ''}
          maxLength={2000}
          multiline
        />
        <DialogActions>
          <Button variant="secondary" slot="close">
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending ? 'Saving…' : target?.mode === 'edit' ? 'Save changes' : `Add ${noun}`}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
