import type { QuestionContent } from '@elearning/contracts';
import { CheckIcon } from '@phosphor-icons/react';
import styles from './Assessments.module.css';

/**
 * Renderers, one per format. `AnswerKey` is the Admin's view with the correct answers;
 * `QuestionPreview` is what learners see (no answers), and is what Sprint 5 builds on.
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
          {question.rubric === '' ? 'Graded by an Admin. No rubric.' : `Rubric: ${question.rubric}`}
        </p>
      );
  }
}

export function QuestionPreview({
  question,
  number,
  marks,
}: {
  question: QuestionContent;
  number: number;
  marks: number;
}) {
  const name = `preview-${String(number)}`;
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
    case 'MULTIPLE_SELECT': {
      const type = question.type === 'SINGLE_CHOICE' ? 'radio' : 'checkbox';
      return (
        <fieldset className={styles.previewQuestion}>
          {legend}
          {question.type === 'MULTIPLE_SELECT' && (
            <p className={styles.meta}>Select all that apply.</p>
          )}
          {question.options.map((o) => (
            <label key={o.id} className={styles.choice}>
              <input type={type} name={name} value={o.id} />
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
          {(['True', 'False'] as const).map((label) => (
            <label key={label} className={styles.choice}>
              <input type="radio" name={name} value={label} />
              {label}
            </label>
          ))}
        </fieldset>
      );
    case 'DESCRIPTIVE':
      return (
        <fieldset className={styles.previewQuestion}>
          {legend}
          <label htmlFor={`${name}-answer`} className="visually-hidden">
            Your answer
          </label>
          <textarea id={`${name}-answer`} className={styles.answerBox} rows={5} />
        </fieldset>
      );
  }
}
