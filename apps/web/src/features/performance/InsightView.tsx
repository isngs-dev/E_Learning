import type { AiInsight } from '@elearning/contracts';
import { Link } from 'react-router';
import styles from './Performance.module.css';

/** A suggested course; learners get the title and a link, Admins see the code the AI chose. */
interface Suggestion {
  code: string;
  reason: string;
  title?: string;
}

const LISTS = [
  ['strengths', 'Strengths'],
  ['weaknesses', 'Areas to work on'],
  ['recommendations', 'Suggested next steps'],
] as const;

/** AI-generated advice, shown as plain text (never HTML). Used for Admins and learners. */
export function InsightView({
  insight,
  linkCourses = false,
}: {
  insight: Omit<AiInsight, 'nextCourses'> & { nextCourses: Suggestion[] };
  /** Links each suggestion to its card in the learner catalogue. */
  linkCourses?: boolean;
}) {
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
      {insight.nextCourses.length > 0 && (
        <div>
          <h3 className={styles.insightHeading}>Recommended next courses</h3>
          <ul>
            {insight.nextCourses.map((c) => (
              <li key={c.code}>
                {linkCourses ? (
                  <Link to={`/learner/catalogue#course-${c.code}`}>{c.title ?? c.code}</Link>
                ) : (
                  <strong>{c.title ?? c.code}</strong>
                )}
                : {c.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
