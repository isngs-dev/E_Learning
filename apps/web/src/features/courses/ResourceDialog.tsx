import {
  FILE_TYPES,
  fileExtension,
  type AdminCourse,
  type AdminResource,
} from '@elearning/contracts';
import { WarningCircleIcon } from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Checkbox } from '../../design-system/components/Checkbox.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import fieldStyles from '../../design-system/components/Field.module.css';
import { cx } from '../../design-system/cx.ts';
import styles from '../../design-system/components/ListPage.module.css';
import { TextField } from '../../design-system/components/TextField.tsx';
import { ApiError, formValues } from '../../lib/api-client.ts';
import { updateItem, uploadResource } from './api.ts';
import editorStyles from './CourseEditor.module.css';
import { formatBytes } from './labels.ts';

export type ResourceDialogTarget =
  { mode: 'add'; topicId: string } | { mode: 'edit'; topicId: string; resource: AdminResource };

export interface ResourceDialogProps {
  target: ResourceDialogTarget | null;
  onClose: () => void;
  onSaved: (course: AdminCourse, mode: 'add' | 'edit') => void;
}

const ACCEPT = Object.entries(FILE_TYPES)
  .flatMap(([ext, type]) => [`.${ext}`, type.mimeType])
  .join(',');

/** Checks the chosen file against the allowlist before any upload starts (D-20). */
function fileProblem(file: File | undefined): string | null {
  if (file === undefined) return 'Choose a file to upload.';
  const ext = fileExtension(file.name);
  if (ext === null) return 'Choose a PDF, Word, PowerPoint, Excel, MP4 or WebM file.';
  if (file.size === 0) return 'This file is empty.';
  const limit = FILE_TYPES[ext].maxBytes;
  if (file.size > limit)
    return `This file is larger than the ${formatBytes(limit)} limit for .${ext} files.`;
  return null;
}

/** Add a resource (with its file) or edit a resource's details. */
export function ResourceDialog({ target, onClose, onSaved }: ResourceDialogProps) {
  const fileInputId = useId();
  const fileErrorId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  const save = useMutation({
    mutationFn: async ({
      to,
      values,
    }: {
      to: ResourceDialogTarget;
      values: Record<string, string>;
    }) => {
      const details = {
        title: values.title ?? '',
        description: values.description ?? '',
        isRequired: values.isRequired === 'on',
      };
      if (to.mode === 'edit') return updateItem('resource', to.resource.id, details);
      const file = fileInput.current?.files?.[0];
      if (file === undefined) throw new ApiError('Choose a file to upload.');
      abort.current = new AbortController();
      setProgress(0);
      return uploadResource(to.topicId, file, details, {
        signal: abort.current.signal,
        onProgress: setProgress,
      });
    },
    onSuccess: (course, { to }) => {
      onSaved(course, to.mode);
      close();
    },
    onSettled: () => {
      setProgress(null);
      abort.current = null;
    },
  });

  function close() {
    abort.current?.abort();
    save.reset();
    setFileError(null);
    onClose();
  }

  const adding = target?.mode === 'add';
  const editing = target?.mode === 'edit' ? target.resource : undefined;
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  const serverFileError = fieldErrors.file;
  const shownFileError = fileError ?? serverFileError ?? null;
  const cancelled = save.error instanceof DOMException && save.error.name === 'AbortError';

  return (
    <Dialog
      title={adding ? 'Add a resource' : 'Edit resource'}
      isOpen={target !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {save.isError && !cancelled && serverFileError === undefined && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(styles.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          if (target === null) return;
          if (adding) {
            const problem = fileProblem(fileInput.current?.files?.[0]);
            setFileError(problem);
            if (problem !== null) {
              fileInput.current?.focus();
              return;
            }
          }
          save.mutate({ to: target, values: formValues(event.currentTarget) });
        }}
      >
        {adding && (
          <div className={fieldStyles.field}>
            <label htmlFor={fileInputId} className={fieldStyles.label}>
              File
            </label>
            <span className={fieldStyles.description} id={`${fileInputId}-hint`}>
              PDF, Word, PowerPoint or Excel up to 100 MB; MP4 or WebM video up to 2 GB.
            </span>
            <input
              ref={fileInput}
              id={fileInputId}
              type="file"
              accept={ACCEPT}
              required
              disabled={save.isPending}
              className={editorStyles.fileInput}
              aria-describedby={`${fileInputId}-hint${shownFileError === null ? '' : ` ${fileErrorId}`}`}
              aria-invalid={shownFileError !== null}
              onChange={() => {
                setFileError(null);
              }}
            />
            {shownFileError !== null && (
              <span id={fileErrorId} className={fieldStyles.error}>
                <WarningCircleIcon aria-hidden="true" size={18} weight="bold" />
                <span>{shownFileError}</span>
              </span>
            )}
          </div>
        )}
        <TextField
          label="Title"
          name="title"
          defaultValue={editing?.title ?? ''}
          maxLength={200}
          isRequired
          isDisabled={save.isPending}
        />
        <TextField
          label="Description"
          name="description"
          description="Optional"
          defaultValue={editing?.description ?? ''}
          maxLength={2000}
          multiline
          isDisabled={save.isPending}
        />
        <Checkbox
          name="isRequired"
          defaultSelected={editing?.isRequired ?? true}
          isDisabled={save.isPending}
        >
          Required to complete the course
        </Checkbox>
        {progress !== null && (
          <div className={editorStyles.progress}>
            <progress value={progress} max={1} aria-labelledby={`${fileInputId}-progress`} />
            <span id={`${fileInputId}-progress`} role="status">
              Uploading… {Math.floor(progress * 100)}%
            </span>
          </div>
        )}
        <DialogActions>
          <Button variant="secondary" onPress={close}>
            {save.isPending ? 'Cancel upload' : 'Cancel'}
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending
              ? adding
                ? 'Uploading…'
                : 'Saving…'
              : adding
                ? 'Upload and add'
                : 'Save changes'}
          </Button>
        </DialogActions>
      </Form>
    </Dialog>
  );
}
