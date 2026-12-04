import {
  MAX_OPTIONS,
  QUESTION_TYPES,
  QuestionTypeSchema,
  type AdminAssessment,
  type AssessmentItem,
  type ChoiceOption,
  type Objective,
  type QuestionContentInput,
  type QuestionType,
} from '@elearning/contracts';
import { PlusIcon } from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Checkbox } from '../../design-system/components/Checkbox.tsx';
import { DialogActions } from '../../design-system/components/Dialog.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { Select } from '../../design-system/components/Select.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError } from '../../lib/api-client.ts';
import { addItem, updateItem } from './api.ts';
import styles from './Assessments.module.css';

const TYPE_OPTIONS = QuestionTypeSchema.options.map((t) => ({
  id: t,
  label: `${QUESTION_TYPES[t].label}${QUESTION_TYPES[t].grading === 'MANUAL' ? ' (graded by an Admin)' : ''}`,
}));

const newOption = (): ChoiceOption => ({ id: crypto.randomUUID(), text: '', isCorrect: false });

export interface QuestionFormProps {
  assessmentId: string;
  item: AssessmentItem | undefined;
  objectives: Objective[];
  onSaved: (assessment: AdminAssessment) => void;
}

/** Add or edit a draft question; one editor per format. */
export function QuestionForm({ assessmentId, item, objectives, onSaved }: QuestionFormProps) {
  const initial = item?.question;
  const [type, setType] = useState<QuestionType>(initial?.type ?? 'SINGLE_CHOICE');
  const [stem, setStem] = useState(initial?.stem ?? '');
  const [options, setOptions] = useState<ChoiceOption[]>(
    initial?.type === 'SINGLE_CHOICE' || initial?.type === 'MULTIPLE_SELECT'
      ? initial.options
      : [newOption(), newOption()],
  );
  const [answer, setAnswer] = useState<'true' | 'false' | null>(
    initial?.type === 'TRUE_FALSE' ? (initial.answer ? 'true' : 'false') : null,
  );
  const [rubric, setRubric] = useState(initial?.type === 'DESCRIPTIVE' ? initial.rubric : '');
  const [marks, setMarks] = useState(String(item?.marks ?? 1));
  const [objectiveIds, setObjectiveIds] = useState<string[]>(item?.objectiveIds ?? []);

  function question(): QuestionContentInput {
    switch (type) {
      case 'SINGLE_CHOICE':
      case 'MULTIPLE_SELECT':
        return { type, stem, options };
      case 'TRUE_FALSE':
        return { type, stem, answer: answer === 'true' };
      case 'DESCRIPTIVE':
        return { type, stem, rubric };
    }
  }

  const save = useMutation({
    mutationFn: () => {
      const body = { question: question(), marks: Number(marks), objectiveIds };
      return item === undefined ? addItem(assessmentId, body) : updateItem(item.id, body);
    },
    onSuccess: onSaved,
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  const optionsError = fieldErrors['question/options'];
  const objectivesError = fieldErrors.objectiveIds;
  const choosable = objectives.filter((o) => o.status === 'ACTIVE' || objectiveIds.includes(o.id));

  function setOption(index: number, change: Partial<ChoiceOption>) {
    setOptions((current) =>
      current.map((o, i) => {
        if (i === index) return { ...o, ...change };
        // Single choice: marking one option correct clears the others.
        if (change.isCorrect === true && type === 'SINGLE_CHOICE')
          return { ...o, isCorrect: false };
        return o;
      }),
    );
  }

  return (
    <>
      {save.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(list.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Select
          label="Format"
          options={TYPE_OPTIONS}
          value={type}
          onChange={(t) => {
            if (t !== null) setType(t);
          }}
        />
        <TextField
          label="Question"
          name="question/stem"
          value={stem}
          onChange={setStem}
          maxLength={5000}
          multiline
          isRequired
          autoFocus
        />

        {(type === 'SINGLE_CHOICE' || type === 'MULTIPLE_SELECT') && (
          <fieldset className={styles.picker}>
            <legend>
              Options{' '}
              <span className={styles.meta}>
                {type === 'SINGLE_CHOICE'
                  ? '(mark exactly one as correct)'
                  : '(mark every correct option)'}
              </span>
            </legend>
            <ol className={styles.optionList}>
              {options.map((o, i) => (
                <li key={o.id} className={styles.option}>
                  <TextField
                    label={`Option ${String(i + 1)}`}
                    name={`question/options/${String(i)}/text`}
                    value={o.text}
                    onChange={(text) => {
                      setOption(i, { text });
                    }}
                    maxLength={1000}
                    isRequired
                  />
                  <Checkbox
                    isSelected={o.isCorrect}
                    onChange={(isCorrect) => {
                      setOption(i, { isCorrect });
                    }}
                  >
                    {`Option ${String(i + 1)} is correct`}
                  </Checkbox>
                  {options.length > 2 && (
                    <Button
                      variant="tertiary"
                      onPress={() => {
                        setOptions((current) => current.filter((x) => x.id !== o.id));
                      }}
                    >
                      Remove<span className="visually-hidden"> option {i + 1}</span>
                    </Button>
                  )}
                </li>
              ))}
            </ol>
            {options.length < MAX_OPTIONS && (
              <Button
                variant="tertiary"
                onPress={() => {
                  setOptions((current) => [...current, newOption()]);
                }}
              >
                <PlusIcon aria-hidden="true" size={16} weight="bold" />
                Add option
              </Button>
            )}
            {optionsError !== undefined && (
              <p className={styles.error} role="alert">
                {optionsError}
              </p>
            )}
          </fieldset>
        )}

        {type === 'TRUE_FALSE' && (
          <Select
            label="Correct answer"
            name="question/answer"
            options={[
              { id: 'true', label: 'True' },
              { id: 'false', label: 'False' },
            ]}
            value={answer}
            onChange={setAnswer}
            isRequired
          />
        )}

        {type === 'DESCRIPTIVE' && (
          <TextField
            label="Rubric"
            name="question/rubric"
            description="Optional. Guidance for the Admin who grades the answer; learners never see it."
            value={rubric}
            onChange={setRubric}
            maxLength={5000}
            multiline
          />
        )}

        <TextField
          label="Marks"
          name="marks"
          type="number"
          inputMode="numeric"
          description="A whole number from 1 to 100. No negative marking."
          value={marks}
          onChange={setMarks}
          isRequired
        />

        <fieldset className={styles.picker}>
          <legend>Learning objectives</legend>
          {choosable.length === 0 ? (
            <p className={styles.meta}>
              This course has no active objectives. Add them on the course’s Assessments page first.
            </p>
          ) : (
            choosable.map((o) => (
              <Checkbox
                key={o.id}
                isSelected={objectiveIds.includes(o.id)}
                onChange={(on) => {
                  setObjectiveIds((current) =>
                    on ? [...current, o.id] : current.filter((id) => id !== o.id),
                  );
                }}
              >
                {o.status === 'ARCHIVED' ? `${o.statement} (archived)` : o.statement}
              </Checkbox>
            ))
          )}
          {objectivesError !== undefined && (
            <p className={styles.error} role="alert">
              {objectivesError}
            </p>
          )}
        </fieldset>

        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending ? 'Saving…' : item === undefined ? 'Add question' : 'Save changes'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
