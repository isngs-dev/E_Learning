import type { AdminCourse } from '@elearning/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import { cx } from '../../design-system/cx.ts';
import styles from '../../design-system/components/ListPage.module.css';
import { TextField } from '../../design-system/components/TextField.tsx';
import { ApiError, formValues } from '../../lib/api-client.ts';
import { COURSES_KEY, createCourse, updateCourse } from './api.ts';

export interface CourseDetailsDialogProps {
  /** Omit to create a new draft course. */
  course?: AdminCourse;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onSaved: (course: AdminCourse) => void;
}

export function CourseDetailsDialog({
  course,
  isOpen,
  onOpenChange,
  onSaved,
}: CourseDetailsDialogProps) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (values: Record<string, string>) => {
      const body = {
        code: values.code ?? '',
        title: values.title ?? '',
        summary: values.summary ?? '',
        description: values.description ?? '',
      };
      return course === undefined ? createCourse(body) : updateCourse(course.id, body);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData([...COURSES_KEY, 'detail', saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: [...COURSES_KEY, 'list'] });
      onSaved(saved);
      onOpenChange(false);
    },
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};

  return (
    <Dialog
      title={course === undefined ? 'New course' : 'Edit course details'}
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) save.reset();
        onOpenChange(open);
      }}
    >
      {course === undefined && (
        <p className={styles.dialogText}>
          The course starts as a draft. Learners see it only after you publish it and it is assigned
          to them.
        </p>
      )}
      {save.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(styles.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(formValues(event.currentTarget));
        }}
      >
        <TextField
          label="Title"
          name="title"
          defaultValue={course?.title ?? ''}
          maxLength={200}
          isRequired
          autoFocus
        />
        <TextField
          label="Code"
          name="code"
          description="A short unique reference, for example SAFE-101"
          defaultValue={course?.code ?? ''}
          minLength={2}
          maxLength={32}
          pattern="[A-Za-z0-9][A-Za-z0-9._\-]*"
          isRequired
        />
        <TextField
          label="Summary"
          name="summary"
          description="One or two sentences shown in course lists"
          defaultValue={course?.summary ?? ''}
          maxLength={500}
          multiline
        />
        <TextField
          label="Description"
          name="description"
          defaultValue={course?.description ?? ''}
          maxLength={10_000}
          multiline
        />
        <DialogActions>
          <Button variant="secondary" slot="close">
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending ? 'Saving…' : course === undefined ? 'Create course' : 'Save changes'}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
