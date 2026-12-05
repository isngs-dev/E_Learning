import type { Answer, LearnerAssessmentSummary, Result } from '@elearning/contracts';
import type { StatusTone } from '../../design-system/components/StatusLabel.tsx';

/** One status per assessment, in words; colour only repeats it. */
export function assessmentStatus(a: LearnerAssessmentSummary): { label: string; tone: StatusTone } {
  if (a.state === 'IN_PROGRESS') return { label: 'In progress', tone: 'info' };
  if (a.state === 'AVAILABLE') {
    return { label: a.latest === null ? 'Not started' : 'New attempt available', tone: 'info' };
  }
  if (a.latest === null) {
    return { label: a.state === 'LOCKED' ? 'Locked' : 'Closed', tone: 'neutral' };
  }
  if (a.latest.status === 'PENDING_REVIEW') return { label: 'Waiting for grading', tone: 'info' };
  if (a.latest.result === null) return { label: 'Submitted', tone: 'info' };
  return a.latest.result.passed
    ? { label: 'Passed', tone: 'success' }
    : { label: 'Not passed', tone: 'danger' };
}

/** "7 of 10 marks · 70.00%" */
export function resultText(r: Result): string {
  return `${String(r.marks)} of ${String(r.maxMarks)} marks · ${r.percentage}%`;
}

/** Unanswered: nothing chosen, or only whitespace typed. */
export function isUnanswered(answer: Answer | null | undefined): boolean {
  if (answer === null || answer === undefined) return true;
  if (answer.type === 'MULTIPLE_SELECT') return answer.optionIds.length === 0;
  if (answer.type === 'DESCRIPTIVE') return answer.text.trim() === '';
  return false;
}
