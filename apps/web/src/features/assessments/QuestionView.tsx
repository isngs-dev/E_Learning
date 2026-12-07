import type { Answer, LearnerQuestion, QuestionContent } from '@elearning/contracts';
import type { ChangeEvent } from 'react';
import { CheckIcon } from '@phosphor-icons/react';
import styles from './Assessments.module.css';

/**
 * Renderers, one per format. `AnswerKey` is the Admin's view with the correct answers;
 * `QuestionInput` is what learners see and answer (no answers shown).
 */
export function AnswerKey({ question }: { question: QuestionContent }) {
  switch (question.type) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_SELECT':
      return (
        <ul className={styles.answers} aria-label="Options">
          {question.options.map((o) => (
            <li key={o.id} className={o.isCorrect ? styles.correct : undefined}>
              {o.text}
              {o.isCorrect && (
                <>
                  {' '}
                  <CheckIcon aria-hidden="true" size={14} weight="bold" />
                  <span className="visually-hidden"> (correct)</span>
                </>
              )}
            </li>
          ))}
        </ul>
      );
    case 'TRUE_FALSE':
      return <p className={styles.meta}>Correct answer: {question.answer ? 'True' : 'False'}</p>;
    case 'DESCRIPTIVE':
      return (
        <p className={styles.meta}>
          {question.rubric === ''
            ? 'No rubric: AI marks it against the question alone.'
            : `Rubric: ${question.rubric}`}
        </p>
      );
  }
}

interface QuestionInputProps {
  question: LearnerQuestion;
  number: number;
  marks: number;
  /** With `onChange` the input is controlled (learners); without, it is a free preview. */
  answer?: Answer | null;
  onChange?: (answer: Answer | null) => void;
  /** Descriptive answers report when the learner leaves the box, to save at once. */
  onBlur?: () => void;
}

/** One question as learners answer it. The Admin preview uses the same renderer. */
export function QuestionInput({
  question,
  number,
  marks,
  answer,
  onChange,
  onBlur,
}: QuestionInputProps) {
  const name = `question-${String(number)}`;
  const controlled = onChange !== undefined;
  const legend = (
    <legend>
      {number}. {question.stem}{' '}
      <span className={styles.meta}>
        ({marks} {marks === 1 ? 'mark' : 'marks'})
      </span>
    </legend>
  );
  switch (question.type) {
    case 'SINGLE_CHOICE':
      return (
        <fieldset className={styles.previewQuestion}>
          {legend}
          {question.options.map((o) => (
            <label key={o.id} className={styles.choice}>
              <input
                type="radio"
                name={name}
                value={o.id}
                {...(controlled && {
                  checked: answer?.type === 'SINGLE_CHOICE' && answer.optionId === o.id,
                  onChange: () => {
                    onChange({ type: 'SINGLE_CHOICE', optionId: o.id });
                  },
                })}
              />
              {o.text}
            </label>
          ))}
        </fieldset>
      );
    case 'MULTIPLE_SELECT': {
      const chosen = answer?.type === 'MULTIPLE_SELECT' ? answer.optionIds : [];
      return (
        <fieldset className={styles.previewQuestion}>
          {legend}
          <p className={styles.meta}>Select all that apply.</p>
          {question.options.map((o) => (
            <label key={o.id} className={styles.choice}>
              <input
                type="checkbox"
                name={name}
                value={o.id}
                {...(controlled && {
                  checked: chosen.includes(o.id),
                  onChange: (event: ChangeEvent<HTMLInputElement>) => {
                    onChange({
                      type: 'MULTIPLE_SELECT',
                      // Keep the question's option order.
                      optionIds: question.options
                        .map((x) => x.id)
                        .filter((id) => (id === o.id ? event.target.checked : chosen.includes(id))),
                    });
                  },
                })}
              />
              {o.text}
            </label>
          ))}
        </fieldset>
      );
    }
    case 'TRUE_FALSE':
      return (
        <fieldset className={styles.previewQuestion}>
          {legend}
          {[true, false].map((value) => (
            <label key={String(value)} className={styles.choice}>
              <input
                type="radio"
                name={name}
                value={String(value)}
                {...(controlled && {
                  checked: answer?.type === 'TRUE_FALSE' && answer.value === value,
                  onChange: () => {
                    onChange({ type: 'TRUE_FALSE', value });
                  },
                })}
              />
              {value ? 'True' : 'False'}
            </label>
          ))}
        </fieldset>
      );
    case 'DESCRIPTIVE':
      return (
        <fieldset className={styles.previewQuestion}>
          {legend}
          <label htmlFor={`${name}-answer`} className="visually-hidden">
            Your answer to question {number}
          </label>
          <textarea
            id={`${name}-answer`}
            className={styles.answerBox}
            rows={5}
            maxLength={20_000}
            {...(controlled && {
              value: answer?.type === 'DESCRIPTIVE' ? answer.text : '',
              onChange: (event: ChangeEvent<HTMLTextAreaElement>) => {
                onChange({ type: 'DESCRIPTIVE', text: event.target.value });
              },
              onBlur,
            })}
          />
        </fieldset>
      );
  }
}

/** A learner's saved answer, as the Admin sees it when grading. */
export function LearnerAnswer({
  question,
  answer,
}: {
  question: QuestionContent;
  answer: Answer | null;
}) {
  if (answer === null) return <p className={styles.meta}>Not answered.</p>;
  switch (answer.type) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_SELECT': {
      const ids = answer.type === 'SINGLE_CHOICE' ? [answer.optionId] : answer.optionIds;
      const options =
        question.type === 'SINGLE_CHOICE' || question.type === 'MULTIPLE_SELECT'
          ? question.options.filter((o) => ids.includes(o.id))
          : [];
      if (options.length === 0) return <p className={styles.meta}>Nothing selected.</p>;
      return (
        <ul className={styles.answers}>
          {options.map((o) => (
            <li key={o.id}>{o.text}</li>
          ))}
        </ul>
      );
    }
    case 'TRUE_FALSE':
      return <p>{answer.value ? 'True' : 'False'}</p>;
    case 'DESCRIPTIVE':
      return answer.text.trim() === '' ? (
        <p className={styles.meta}>Not answered.</p>
      ) : (
        <p className={styles.learnerText}>{answer.text}</p>
      );
  }
}
