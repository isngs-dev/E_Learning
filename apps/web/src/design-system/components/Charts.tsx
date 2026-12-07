import type { CSSProperties, ReactNode } from 'react';
import { cx } from '../cx.ts';
import styles from './Charts.module.css';

/*
 * Small, dependency-free charts drawn with HTML and CSS. Every chart sits next to a table or
 * list with the same figures, which is the text alternative, so the drawing itself is hidden
 * from assistive technology. Series differ by pattern and printed value, never by colour alone.
 */

/** API percentages are 2-decimal strings; null means nothing to measure yet. */
export const toNumber = (value: string | null | undefined): number | null =>
  value === null || value === undefined ? null : Number(value);

const clamp = (value: number) => Math.max(0, Math.min(100, value));
const percentText = (value: number) => `${String(Math.round(value))}%`;
const cssVar = (name: string, value: number): CSSProperties => ({ [name]: String(value / 100) });

function ChartFrame({
  title,
  note,
  legend,
  children,
}: {
  title: string;
  note?: string | undefined;
  legend?: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className={cx(styles.figure)}>
      <figcaption className={cx(styles.caption)}>
        <span className={cx(styles.title)}>{title}</span>
        {note !== undefined && <span className={cx(styles.note)}>{note}</span>}
      </figcaption>
      {legend}
      <div aria-hidden="true" className={cx(styles.plot)}>
        {children}
      </div>
    </figure>
  );
}

function Legend({ items }: { items: { label: string; swatch: string }[] }) {
  return (
    <ul className={cx(styles.legend)} aria-hidden="true">
      {items.map((item) => (
        <li key={item.label}>
          <span className={cx(styles.swatch, styles[item.swatch])} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/** Axis labels, laid out on the same grid as the rows so they line up with the bars. */
function Scale() {
  return (
    <div className={cx(styles.row)}>
      <span />
      <div className={cx(styles.barLine)}>
        <span />
        <div className={cx(styles.scale)}>
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
        <span />
      </div>
    </div>
  );
}

export interface ComparisonRow {
  key: string;
  label: string;
  pre: number | null;
  post: number | null;
}

/** Pre and post percentages side by side for each row (course, module, objective, learner). */
export function ComparisonChart({
  title,
  note,
  rows,
  preLabel = 'Pre',
  postLabel = 'Post',
}: {
  title: string;
  note?: string | undefined;
  rows: ComparisonRow[];
  preLabel?: string;
  postLabel?: string;
}) {
  return (
    <ChartFrame
      title={title}
      note={note}
      legend={
        <Legend
          items={[
            { label: preLabel, swatch: 'swatchPre' },
            { label: postLabel, swatch: 'swatchPost' },
          ]}
        />
      }
    >
      <div className={cx(styles.rows)}>
        {rows.map((row) => (
          <div key={row.key} className={cx(styles.row)}>
            <span className={cx(styles.rowLabel)}>{row.label}</span>
            <div className={cx(styles.pair)}>
              {(
                [
                  [preLabel, row.pre, styles.barPre],
                  [postLabel, row.post, styles.barPost],
                ] as const
              ).map(([label, value, barClass]) => (
                <div key={label} className={cx(styles.barLine)}>
                  <span className={cx(styles.series)}>{label}</span>
                  <div className={cx(styles.track)}>
                    {value !== null && (
                      <div
                        className={cx(styles.bar, barClass)}
                        style={cssVar('--fill', clamp(value))}
                      />
                    )}
                  </div>
                  <span className={cx(styles.value)}>
                    {value === null ? 'None yet' : percentText(value)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Scale />
    </ChartFrame>
  );
}

export interface ChangeRow {
  key: string;
  label: string;
  change: number | null;
}

/** Learning gain in percentage points, drawn either side of zero. */
export function ChangeChart({
  title,
  note,
  rows,
}: {
  title: string;
  note?: string | undefined;
  rows: ChangeRow[];
}) {
  const largest = Math.max(10, ...rows.map((r) => Math.abs(r.change ?? 0)));
  const domain = Math.ceil(largest / 10) * 10;
  return (
    <ChartFrame
      title={title}
      note={note}
      legend={
        <Legend
          items={[
            { label: 'Gain', swatch: 'swatchPost' },
            { label: 'Drop', swatch: 'swatchDrop' },
          ]}
        />
      }
    >
      <div className={cx(styles.rows)}>
        {rows.map((row) => {
          const change = row.change;
          const share = change === null ? 0 : (Math.abs(change) / domain) * 100;
          return (
            <div key={row.key} className={cx(styles.changeRow)}>
              <span className={cx(styles.rowLabel)}>{row.label}</span>
              <div className={cx(styles.diverging)}>
                <div className={cx(styles.half, styles.halfNegative)}>
                  {change !== null && change < 0 && (
                    <div
                      className={cx(styles.bar, styles.barDrop)}
                      style={cssVar('--fill', share)}
                    />
                  )}
                </div>
                <div className={cx(styles.half)}>
                  {change !== null && change > 0 && (
                    <div
                      className={cx(styles.bar, styles.barPost)}
                      style={cssVar('--fill', share)}
                    />
                  )}
                </div>
              </div>
              <span className={cx(styles.value)}>
                {change === null
                  ? 'None yet'
                  : `${change > 0 ? '+' : change < 0 ? '−' : ''}${String(Math.abs(Math.round(change)))} pts`}
              </span>
            </div>
          );
        })}
      </div>
      <div className={cx(styles.changeRow)}>
        <span className={cx(styles.scaleSpacer)} />
        <div className={cx(styles.scale)}>
          <span>−{domain}</span>
          <span>0</span>
          <span>+{domain}</span>
        </div>
        <span />
      </div>
    </ChartFrame>
  );
}

export interface RatioRow {
  key: string;
  label: string;
  value: number;
  total: number;
  /** Shown instead of a bar when there is nothing to measure. */
  emptyText?: string;
}

/** "x of y" rates such as pass rate, benchmark attainment and certificates. */
export function RatioChart({
  title,
  note,
  rows,
  unit,
}: {
  title: string;
  note?: string | undefined;
  rows: RatioRow[];
  /** What is being counted, for example "passed". */
  unit: string;
}) {
  return (
    <ChartFrame title={title} note={note}>
      <div className={cx(styles.rows)}>
        {rows.map((row) => {
          const share = row.total === 0 ? null : (row.value / row.total) * 100;
          return (
            <div key={row.key} className={cx(styles.ratioRow)}>
              <span className={cx(styles.rowLabel)}>{row.label}</span>
              <div className={cx(styles.track, styles.trackThick)}>
                {share !== null && (
                  <div
                    className={cx(styles.bar, styles.barPost)}
                    style={cssVar('--fill', clamp(share))}
                  />
                )}
              </div>
              <span className={cx(styles.value, styles.valueWide)}>
                {share === null
                  ? (row.emptyText ?? 'None yet')
                  : `${String(row.value)} of ${String(row.total)} ${unit} · ${percentText(share)}`}
              </span>
            </div>
          );
        })}
      </div>
    </ChartFrame>
  );
}

export type SegmentPattern = 'solid' | 'hatch' | 'dots' | 'muted';

export interface Segment {
  label: string;
  value: number;
  pattern: SegmentPattern;
}

/** Parts of a whole (for example published, draft and deactivated courses). */
export function SegmentBar({ label, segments }: { label: string; segments: Segment[] }) {
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  return (
    <div className={cx(styles.segmentBlock)} aria-hidden="true">
      <div className={cx(styles.segments)} title={label}>
        {total === 0 ? (
          <div className={cx(styles.segmentEmpty)} />
        ) : (
          segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <div
                key={s.label}
                className={cx(styles.segment, styles[`pattern-${s.pattern}`])}
                style={{ flexGrow: s.value }}
              />
            ))
        )}
      </div>
      <ul className={cx(styles.segmentLegend)}>
        {segments.map((s) => (
          <li key={s.label}>
            <span className={cx(styles.swatch, styles[`pattern-${s.pattern}`])} />
            {s.label} <strong>{s.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A circular gauge for one percentage; decorative next to the same figure in text. */
export function ProgressRing({
  value,
  size = 88,
  tone = 'brand',
}: {
  value: number;
  size?: number;
  tone?: 'brand' | 'ink';
}) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      className={cx(styles.ring, tone === 'ink' && styles.ringInk)}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      aria-hidden="true"
      focusable="false"
    >
      <circle className={cx(styles.ringTrack)} cx="50" cy="50" r={radius} />
      <circle
        className={cx(styles.ringValue)}
        cx="50"
        cy="50"
        r={radius}
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - clamp(value) / 100)}
        style={{ '--circumference': String(circumference) } as CSSProperties}
      />
      <text className={cx(styles.ringText)} x="50" y="50" dominantBaseline="central">
        {percentText(value)}
      </text>
    </svg>
  );
}

/** Linear progress with an accessible name; the visible text nearby carries the figures. */
export function ProgressBar({
  value,
  labelledBy,
  valueText,
}: {
  value: number;
  labelledBy: string;
  valueText?: string;
}) {
  return (
    <div
      className={cx(styles.progressTrack)}
      role="progressbar"
      aria-labelledby={labelledBy}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={valueText}
    >
      <div className={cx(styles.progressFill)} style={cssVar('--fill', clamp(value))} />
    </div>
  );
}

export interface PercentRow {
  key: string;
  label: string;
  value: number | null;
}

/** One percentage per row, such as average progress by course. */
export function PercentChart({
  title,
  note,
  rows,
}: {
  title: string;
  note?: string | undefined;
  rows: PercentRow[];
}) {
  return (
    <ChartFrame title={title} note={note}>
      <div className={cx(styles.rows)}>
        {rows.map((row) => (
          <div key={row.key} className={cx(styles.ratioRow)}>
            <span className={cx(styles.rowLabel)}>{row.label}</span>
            <div className={cx(styles.track, styles.trackThick)}>
              {row.value !== null && (
                <div
                  className={cx(styles.bar, styles.barPost)}
                  style={cssVar('--fill', clamp(row.value))}
                />
              )}
            </div>
            <span className={cx(styles.value, styles.valueWide)}>
              {row.value === null ? 'Nothing to measure yet' : percentText(row.value)}
            </span>
          </div>
        ))}
      </div>
    </ChartFrame>
  );
}

/** Lays charts out in two columns where there is room. */
export function ChartGrid({ children }: { children: ReactNode }) {
  return (
    <div className={cx(styles.gridWrap)}>
      <div className={cx(styles.grid)}>{children}</div>
    </div>
  );
}
