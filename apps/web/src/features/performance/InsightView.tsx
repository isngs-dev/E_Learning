import type { AiInsight } from '@elearning/contracts';
import styles from './Performance.module.css';

const LISTS = [
  ['strengths', 'Strengths'],
  ['weaknesses', 'Areas to work on'],
  ['recommendations', 'Suggested next steps'],
] as const;

/** AI-generated advice, shown as plain text (never HTML). Used for Admins and learners. */
export function InsightView({ insight }: { insight: AiInsight }) {
  return (
    <div className={styles.insight}>
      <p>{insight.summary}</p>
      {LISTS.map(([key, heading]) =>
        insight[key].length === 0 ? null : (
          <div key={key}>
            <h3 className={styles.insightHeading}>{heading}</h3>
            <ul>
              {insight[key].map((point, i) => (
                <li key={i}>{point}</li>
              ))}
            </ul>
          </div>
        ),
      )}
    </div>
  );
}
