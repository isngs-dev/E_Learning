import type {
  LearnerAssessmentSummary,
  LearnerCourse,
  LearnerResource,
} from '@elearning/contracts';
import {
  ArrowLeftIcon,
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckCircleIcon,
  CircleIcon,
  ClipboardTextIcon,
  DownloadSimpleIcon,
  FileIcon,
  FilePdfIcon,
  ListBulletsIcon,
  LockSimpleIcon,
  PlayCircleIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';
import { Link, useParams, useSearchParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Checkbox } from '../../design-system/components/Checkbox.tsx';
import { ProgressRing } from '../../design-system/components/Charts.tsx';
import { PageHeader, useDocumentTitle } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError } from '../../lib/api-client.ts';
import { STAGE_LABELS } from '../assessments/labels.ts';
import { formatBytes, KIND_LABELS } from '../courses/labels.ts';
import { InsightView } from '../performance/InsightView.tsx';
import { learnerFileUrl, myCourseQuery, setResourceCompleted } from './api.ts';
import { CertificatePanel } from './CertificatePanel.tsx';
import { MyResults } from './MyResults.tsx';
import { assessmentStatus, resultText } from './labels.ts';
import styles from './CoursePlayer.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

const MAX_LINK_REFRESHES = 3;

type Module = LearnerCourse['modules'][number];
type Topic = Module['topics'][number];

/** One entry in the course content list: a lesson file or an assessment. */
type Item =
  | {
      type: 'resource';
      id: string;
      resource: LearnerResource;
      topic: Topic;
      module: Module;
      label: string;
    }
  | {
      type: 'assessment';
      id: string;
      assessment: LearnerAssessmentSummary;
      module: Module | null;
      label: string;
    };

/**
 * Plays a video from its short-lived link. When the link expires mid-playback the
 * player asks for a fresh one and resumes where it was. Nothing about playback is
 * recorded (no watch time, by design).
 */
function VideoPlayer({ resource }: { resource: LearnerResource }) {
  const video = useRef<HTMLVideoElement>(null);
  const resumeAt = useRef(0);
  const [refreshes, setRefreshes] = useState(0);
  const [failed, setFailed] = useState(false);
  const src = `${learnerFileUrl(resource.id)}?attempt=${String(refreshes)}`;

  if (failed) {
    return (
      <div className={styles.stageCard}>
        <Banner tone="danger">This video could not be played. Reload the page to try again.</Banner>
      </div>
    );
  }
  return (
    <video
      ref={video}
      key={src}
      className={styles.video}
      src={src}
      controls
      autoPlay={refreshes > 0}
      preload="metadata"
      aria-label={resource.title}
      onLoadedMetadata={(event) => {
        if (resumeAt.current > 0) event.currentTarget.currentTime = resumeAt.current;
      }}
      onError={() => {
        if (refreshes >= MAX_LINK_REFRESHES) {
          setFailed(true);
          return;
        }
        resumeAt.current = video.current?.currentTime ?? 0;
        setRefreshes((n) => n + 1);
      }}
    />
  );
}

function actionLabel(a: LearnerAssessmentSummary): string | null {
  switch (a.state) {
    case 'LOCKED':
      return null;
    case 'AVAILABLE':
      return a.latest === null ? 'Start assessment' : 'Start new attempt';
    case 'IN_PROGRESS':
      return 'Continue';
    case 'DONE':
    case 'CLOSED':
      return 'View attempt';
  }
}

/** Never submitted, so the course pre-assessment still hides the modules (D-13). */
const waitingForPre = (pre: LearnerAssessmentSummary | undefined) => pre?.latest === null;

/**
 * The content list in course order. Before the course pre-assessment is submitted only
 * that assessment is listed; a module whose pre-assessment is not submitted lists that
 * assessment and its post-assessment, without lessons.
 */
function courseItems(data: LearnerCourse): Item[] {
  const find = (stage: LearnerAssessmentSummary['stage'], moduleId: string | null = null) =>
    data.assessments.filter((a) => a.stage === stage && a.moduleId === moduleId);
  const assessment = (a: LearnerAssessmentSummary, module: Module | null): Item => ({
    type: 'assessment',
    id: a.id,
    assessment: a,
    module,
    label: a.title,
  });
  const coursePre = find('COURSE_PRE');
  const items = coursePre.map((a) => assessment(a, null));
  if (waitingForPre(coursePre[0])) return items;
  data.modules.forEach((module, m) => {
    items.push(...find('MODULE_PRE', module.id).map((a) => assessment(a, module)));
    module.topics.forEach((topic, t) => {
      for (const resource of topic.resources) {
        items.push({
          type: 'resource',
          id: resource.id,
          resource,
          topic,
          module,
          label: `${String(m + 1)}.${String(t + 1)} ${topic.title}`,
        });
      }
    });
    items.push(...find('MODULE_POST', module.id).map((a) => assessment(a, module)));
  });
  items.push(...find('COURSE_POST').map((a) => assessment(a, null)));
  return items;
}

/** Where a learner picks up: the pre-assessment, the next required lesson, or an open assessment. */
function startingItem(items: Item[]): Item | undefined {
  const first = items[0];
  if (first?.type === 'assessment' && first.assessment.stage === 'COURSE_PRE') {
    if (waitingForPre(first.assessment)) return first;
  }
  return (
    items.find((i) => i.type === 'resource' && i.resource.isRequired && !i.resource.completed) ??
    items.find(
      (i) =>
        i.type === 'assessment' &&
        (i.assessment.state === 'AVAILABLE' || i.assessment.state === 'IN_PROGRESS'),
    ) ??
    first
  );
}

function ItemIcon({ item }: { item: Item }) {
  const props = { 'aria-hidden': true, size: 18 } as const;
  if (item.type === 'assessment') {
    return item.assessment.state === 'LOCKED' ? (
      <LockSimpleIcon {...props} />
    ) : (
      <ClipboardTextIcon {...props} />
    );
  }
  if (item.resource.kind === 'VIDEO') return <PlayCircleIcon {...props} />;
  if (item.resource.kind === 'PDF') return <FilePdfIcon {...props} />;
  return <FileIcon {...props} />;
}

function itemMeta(item: Item): string {
  if (item.type === 'assessment') {
    return `${STAGE_LABELS[item.assessment.stage]} · ${assessmentStatus(item.assessment).label}`;
  }
  const { resource } = item;
  return `${resource.title} · ${KIND_LABELS[resource.kind]}${resource.isRequired ? '' : ' · Optional'}`;
}

/** Done means a resource marked complete, or an assessment submitted at least once. */
const isDone = (item: Item) =>
  item.type === 'resource' ? item.resource.completed : item.assessment.latest !== null;

function ContentRow({ item, current, href }: { item: Item; current: boolean; href: string }) {
  const done = isDone(item);
  return (
    <li>
      <Link
        to={href}
        replace
        className={cx(styles.row, current && styles.rowCurrent)}
        aria-current={current ? 'true' : undefined}
      >
        <span className={cx(styles.rowState, done && styles.rowDone)}>
          {done ? (
            <CheckCircleIcon aria-hidden="true" size={20} weight="fill" />
          ) : (
            <CircleIcon aria-hidden="true" size={20} />
          )}
          <span className="visually-hidden">{done ? 'Done: ' : 'Not done: '}</span>
        </span>
        <span className={styles.rowText}>
          <span className={styles.rowTitle}>{item.label}</span>
          <span className={styles.rowMeta}>
            <ItemIcon item={item} />
            {itemMeta(item)}
          </span>
        </span>
      </Link>
    </li>
  );
}

function ResourceStage({ resource }: { resource: LearnerResource }) {
  if (resource.kind === 'VIDEO') return <VideoPlayer key={resource.id} resource={resource} />;
  const pdf = resource.kind === 'PDF';
  return (
    <div className={styles.stageCard}>
      <span className={styles.stageIcon}>
        {pdf ? (
          <FilePdfIcon aria-hidden="true" size={40} />
        ) : (
          <FileIcon aria-hidden="true" size={40} />
        )}
      </span>
      <p className={styles.stageEyebrow}>
        {KIND_LABELS[resource.kind]} · {formatBytes(resource.sizeBytes)}
      </p>
      <p className={styles.stageTitle}>{resource.title}</p>
      {resource.description !== '' && <p className={styles.stageText}>{resource.description}</p>}
      {pdf ? (
        <a
          className={styles.stageAction}
          href={learnerFileUrl(resource.id)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <FilePdfIcon aria-hidden="true" size={18} weight="bold" />
          Open PDF<span className="visually-hidden"> {resource.title} (opens in a new tab)</span>
        </a>
      ) : (
        <a className={styles.stageAction} href={learnerFileUrl(resource.id)}>
          <DownloadSimpleIcon aria-hidden="true" size={18} weight="bold" />
          Download<span className="visually-hidden"> {resource.fileName}</span>
        </a>
      )}
    </div>
  );
}

function AssessmentStage({
  courseId,
  assessment,
  moduleTitle,
}: {
  courseId: string;
  assessment: LearnerAssessmentSummary;
  moduleTitle: string | null;
}) {
  const status = assessmentStatus(assessment);
  const action = actionLabel(assessment);
  const result = assessment.latest?.result ?? null;
  const intro =
    assessment.stage === 'COURSE_PRE' && assessment.latest === null
      ? 'Start here. This short assessment shows what you already know. Your score does not hold you back: the modules open as soon as you submit it.'
      : assessment.stage === 'MODULE_PRE' && assessment.latest === null
        ? 'Submit this assessment to open the lessons in this module.'
        : null;
  return (
    <div className={styles.stageCard}>
      <span className={styles.stageIcon}>
        {assessment.state === 'LOCKED' ? (
          <LockSimpleIcon aria-hidden="true" size={40} />
        ) : (
          <ClipboardTextIcon aria-hidden="true" size={40} />
        )}
      </span>
      <p className={styles.stageEyebrow}>
        {STAGE_LABELS[assessment.stage]}
        {moduleTitle !== null && ` · ${moduleTitle}`}
      </p>
      <h2 className={styles.stageTitle}>{assessment.title}</h2>
      <p className={styles.stageStatus}>
        <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
        {result !== null && <span>{resultText(result)}</span>}
      </p>
      {intro !== null && <p className={styles.stageText}>{intro}</p>}
      {assessment.lockedReason !== null && (
        <p className={styles.stageText}>
          <span className="visually-hidden">Locked. </span>
          {assessment.lockedReason}
        </p>
      )}
      {action !== null && (
        <Link
          className={styles.stageAction}
          to={`/learner/courses/${courseId}/assessments/${assessment.id}`}
        >
          {action}
          <span className="visually-hidden"> {assessment.title}</span>
        </Link>
      )}
    </div>
  );
}

function CompletionToggle({
  courseId,
  resource,
  readOnly,
}: {
  courseId: string;
  resource: LearnerResource;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const mark = useMutation({
    mutationFn: (completed: boolean) => setResourceCompleted(resource.id, completed),
    onSettled: () => queryClient.invalidateQueries({ queryKey: myCourseQuery(courseId).queryKey }),
  });
  // Shows the learner's choice at once; the course reloads when it is saved.
  const completed = mark.isPending ? mark.variables : resource.completed;
  return (
    <div className={styles.completion}>
      <Checkbox
        aria-label={`Completed: ${resource.title}`}
        isSelected={completed}
        isDisabled={readOnly}
        onChange={(value) => {
          mark.mutate(value);
        }}
      >
        Mark as complete
      </Checkbox>
      {mark.isError && (
        <span role="alert" className={styles.error}>
          {mark.error.message}
        </span>
      )}
    </div>
  );
}

export function LearnerCoursePage() {
  const { courseId = '' } = useParams();
  const course = useQuery(myCourseQuery(courseId));

  if (course.isPending) {
    return (
      <p role="status" className={styles.muted}>
        Loading course…
      </p>
    );
  }
  if (course.isError) {
    const missing = course.error instanceof ApiError && course.error.status === 404;
    return (
      <div className={styles.errorPage}>
        <PageHeader title={missing ? 'Course not available' : 'Course'} />
        <Banner
          tone="danger"
          actions={
            missing ? (
              <Link to="/learner/courses">Back to my courses</Link>
            ) : (
              <Button
                variant="secondary"
                onPress={() => {
                  void course.refetch();
                }}
              >
                Try again
              </Button>
            )
          }
        >
          {missing
            ? 'This course is not assigned to you, or is no longer available.'
            : course.error.message}
        </Banner>
      </div>
    );
  }

  return <CoursePlayer data={course.data} />;
}

function CoursePlayer({ data }: { data: LearnerCourse }) {
  useDocumentTitle(data.title);
  const [params, setParams] = useSearchParams();
  const [contentOpen, setContentOpen] = useState(true);
  const items = courseItems(data);
  const requested = params.get('item');
  const current = items.find((i) => i.id === requested) ?? startingItem(items);
  const index = current === undefined ? -1 : items.indexOf(current);
  const previous = index > 0 ? items[index - 1] : undefined;
  const next = index >= 0 ? items[index + 1] : undefined;
  const href = (item: Item) => `?item=${encodeURIComponent(item.id)}`;
  const coursePre = data.assessments.find((a) => a.stage === 'COURSE_PRE');
  const hideModules = waitingForPre(coursePre);
  const readOnly = data.status !== 'PUBLISHED';

  // The address names the item shown, so a reload or a shared link opens the same one.
  useEffect(() => {
    if (current !== undefined && requested !== current.id) {
      setParams({ item: current.id }, { replace: true });
    }
  }, [current, requested, setParams]);

  // On narrow screens the list sits under the player: bring the player back into view.
  const stage = useRef<HTMLDivElement>(null);
  const shown = useRef(current?.id);
  useEffect(() => {
    if (shown.current === current?.id) return;
    shown.current = current?.id;
    if (window.matchMedia('(max-width: 63.99rem)').matches) {
      stage.current?.scrollIntoView({ block: 'start' });
    }
  }, [current?.id]);

  return (
    <div className={styles.player} data-layout="full">
      <header className={styles.bar}>
        <Link to="/learner/courses" className={styles.barBack}>
          <ArrowLeftIcon aria-hidden="true" size={18} weight="bold" />
          <span className={styles.barBackText}>My courses</span>
        </Link>
        <div className={styles.barTitle}>
          <span className={styles.barCode}>{data.code}</span>
          <h1 className={styles.barHeading}>{data.title}</h1>
        </div>
        {data.progress.percent !== null && (
          <section className={styles.barProgress} aria-label="Your progress">
            <ProgressRing value={data.progress.percent} size={40} tone="ink" />
            <span>
              {data.progress.done} of {data.progress.total} done · {data.progress.percent}%
            </span>
          </section>
        )}
        {!contentOpen && (
          <button
            type="button"
            className={styles.barToggle}
            aria-expanded={false}
            aria-controls="course-content"
            onClick={() => {
              setContentOpen(true);
            }}
          >
            <ListBulletsIcon aria-hidden="true" size={18} weight="bold" />
            Course content
          </button>
        )}
      </header>

      <div className={cx(styles.body, !contentOpen && styles.bodyWide)}>
        <div className={styles.stageArea} ref={stage}>
          {data.status === 'DEACTIVATED' && (
            <Banner tone="info">
              This course has been closed. You can still read its materials.
            </Banner>
          )}
          <div className={styles.stage}>
            {current === undefined ? (
              <div className={styles.stageCard}>
                <h2 className={styles.stageTitle}>This course has no content yet.</h2>
              </div>
            ) : current.type === 'resource' ? (
              <ResourceStage resource={current.resource} />
            ) : (
              <AssessmentStage
                courseId={data.id}
                assessment={current.assessment}
                moduleTitle={current.module?.title ?? null}
              />
            )}
          </div>
          {current !== undefined && (
            <div className={styles.lessonBar}>
              {current.type === 'resource' && (
                <div className={styles.lessonText}>
                  <h2 className={styles.lessonTitle}>{current.label}</h2>
                  <p className={styles.muted}>
                    Module: {current.module.title} ·{' '}
                    {current.resource.isRequired ? 'Required' : 'Optional'}
                  </p>
                </div>
              )}
              {current.type === 'resource' && (
                <CompletionToggle
                  key={current.id}
                  courseId={data.id}
                  resource={current.resource}
                  readOnly={readOnly}
                />
              )}
              <nav className={styles.stepper} aria-label="Lesson">
                {previous !== undefined && (
                  <Link to={href(previous)} replace className={styles.step}>
                    <CaretLeftIcon aria-hidden="true" size={16} weight="bold" />
                    Previous<span className="visually-hidden">: {previous.label}</span>
                  </Link>
                )}
                {next !== undefined && (
                  <Link to={href(next)} replace className={styles.step}>
                    Next<span className="visually-hidden">: {next.label}</span>
                    <CaretRightIcon aria-hidden="true" size={16} weight="bold" />
                  </Link>
                )}
              </nav>
            </div>
          )}
        </div>

        {contentOpen && (
          <aside id="course-content" className={styles.side} aria-labelledby="content-heading">
            <div className={styles.sideHead}>
              <h2 id="content-heading" className={styles.sideTitle}>
                Course content
              </h2>
              <button
                type="button"
                className={styles.sideClose}
                aria-label="Hide course content"
                onClick={() => {
                  setContentOpen(false);
                }}
              >
                <XIcon aria-hidden="true" size={20} />
              </button>
            </div>
            <CourseContent
              data={data}
              items={items}
              currentId={current?.id}
              hideModules={hideModules}
              href={href}
            />
          </aside>
        )}

        <div className={styles.tabsArea}>
          <Tabs className={cx(styles.tabs)}>
            <TabList aria-label="About this course" className={cx(styles.tabList)}>
              <Tab id="overview" className={cx(styles.tab)}>
                Overview
              </Tab>
              <Tab id="results" className={cx(styles.tab)}>
                Results
              </Tab>
              <Tab id="certificate" className={cx(styles.tab)}>
                Certificate
              </Tab>
            </TabList>
            <TabPanel id="overview" className={cx(styles.tabPanel)}>
              {data.insight !== null && <InsightPanel insight={data.insight} />}
              {data.summary !== '' && <p className={styles.summary}>{data.summary}</p>}
              <dl className={styles.facts}>
                <div>
                  <dt>Assigned</dt>
                  <dd>{dateFormat.format(new Date(data.enrolledAt))}</dd>
                </div>
                <div>
                  <dt>Modules</dt>
                  <dd>{data.modules.length}</dd>
                </div>
                {data.progress.percent !== null && (
                  <div>
                    <dt>Progress</dt>
                    <dd>
                      {data.progress.done} of {data.progress.total} done
                    </dd>
                  </div>
                )}
              </dl>
              {current?.type === 'resource' && current.topic.description !== '' && (
                <section aria-labelledby="lesson-heading">
                  <h3 id="lesson-heading" className={styles.subheading}>
                    About this lesson
                  </h3>
                  <p className={styles.text}>{current.topic.description}</p>
                </section>
              )}
              {data.description !== '' && (
                <section aria-labelledby="about-heading">
                  <h3 id="about-heading" className={styles.subheading}>
                    About this course
                  </h3>
                  <p className={styles.text}>{data.description}</p>
                </section>
              )}
            </TabPanel>
            <TabPanel id="results" className={cx(styles.tabPanel)}>
              <MyResults courseId={data.id} />
              {data.insight !== null && <InsightPanel insight={data.insight} />}
            </TabPanel>
            <TabPanel id="certificate" className={cx(styles.tabPanel)}>
              <CertificatePanel
                certificate={data.certificate}
                awardsCertificate={data.assessments.some((a) => a.stage === 'COURSE_POST')}
              />
            </TabPanel>
          </Tabs>
        </div>
      </div>
    </div>
  );
}

/** The collapsible module list beside the player. */
/** AI advice for this course (D-05): on the Overview and Results tabs. Advisory only. */
function InsightPanel({ insight }: { insight: NonNullable<LearnerCourse['insight']> }) {
  const headingId = useId();
  const on = dateFormat.format(new Date(insight.approvedAt));
  const [heading, note] =
    insight.module !== null
      ? [
          `Study suggestions after ${insight.module}`,
          `Written by AI from your results when you finished ${insight.module}, on ${on}. It has not been checked by an administrator.`,
        ]
      : insight.automatic
        ? [
            'Your course summary',
            `Written by AI from your starting and final results when you finished the course, on ${on}. It has not been checked by an administrator.`,
          ]
        : [
            'Study suggestions',
            `Written by AI from your graded answers and checked by an administrator on ${on}.`,
          ];
  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.subheading}>
        {heading}
      </h3>
      <p className={styles.muted}>
        {note} Suggestions only: they do not change your marks or results.
      </p>
      <InsightView insight={insight} linkCourses />
    </section>
  );
}

function CourseContent({
  data,
  items,
  currentId,
  hideModules,
  href,
}: {
  data: LearnerCourse;
  items: Item[];
  currentId: string | undefined;
  hideModules: boolean;
  href: (item: Item) => string;
}) {
  // The current item's module starts open; otherwise the first module the learner can open.
  const firstOpen =
    items.find((i) => i.id === currentId)?.module?.id ?? data.modules.find((m) => !m.locked)?.id;
  const [open, setOpen] = useState(() => new Set(firstOpen === undefined ? [] : [firstOpen]));
  const before = items.filter(
    (i) => i.module === null && i.type === 'assessment' && i.assessment.stage === 'COURSE_PRE',
  );
  const after = items.filter(
    (i) => i.module === null && i.type === 'assessment' && i.assessment.stage === 'COURSE_POST',
  );
  const toggle = (id: string) => {
    setOpen((was) => {
      const now = new Set(was);
      if (now.has(id)) now.delete(id);
      else now.add(id);
      return now;
    });
  };

  return (
    <div className={styles.sideScroll}>
      {before.length > 0 && (
        <section className={styles.section} aria-label="Start here">
          <p className={styles.sectionLabel}>Start here</p>
          <ul className={styles.rows}>
            {before.map((item) => (
              <ContentRow
                key={item.id}
                item={item}
                current={item.id === currentId}
                href={href(item)}
              />
            ))}
          </ul>
        </section>
      )}
      {hideModules ? (
        <p className={styles.gate}>
          <LockSimpleIcon aria-hidden="true" size={18} />
          Submit the pre-assessment to see the {data.modules.length}{' '}
          {data.modules.length === 1 ? 'module' : 'modules'} in this course.
        </p>
      ) : (
        data.modules.map((module, m) => {
          const own = items.filter((i) => i.module?.id === module.id);
          const expanded = open.has(module.id);
          const lessons = module.topics.length;
          return (
            <section key={module.id} className={styles.section}>
              <h3 className={styles.sectionHeading}>
                <button
                  type="button"
                  className={styles.sectionButton}
                  aria-expanded={expanded}
                  aria-controls={`module-${module.id}`}
                  onClick={() => {
                    toggle(module.id);
                  }}
                >
                  <span className={styles.sectionText}>
                    <span className={styles.sectionTitle}>
                      Module {m + 1}: {module.title}
                    </span>
                    <span className={styles.sectionMeta}>
                      {own.filter(isDone).length} / {own.length} done
                      {!module.locked &&
                        ` · ${String(lessons)} ${lessons === 1 ? 'lesson' : 'lessons'}`}
                    </span>
                  </span>
                  <CaretDownIcon
                    aria-hidden="true"
                    size={18}
                    className={cx(styles.caret, expanded && styles.caretOpen)}
                  />
                </button>
              </h3>
              {expanded && (
                <div id={`module-${module.id}`}>
                  <ul className={styles.rows}>
                    {own.map((item) => (
                      <ContentRow
                        key={item.id}
                        item={item}
                        current={item.id === currentId}
                        href={href(item)}
                      />
                    ))}
                  </ul>
                  {module.locked && (
                    <p className={styles.gate}>
                      <LockSimpleIcon aria-hidden="true" size={18} />
                      <span>
                        <span className="visually-hidden">Lessons locked. </span>
                        {module.lockedReason}
                      </span>
                    </p>
                  )}
                </div>
              )}
            </section>
          );
        })
      )}
      {after.length > 0 && (
        <section className={styles.section} aria-label="Final assessment">
          <p className={styles.sectionLabel}>Final assessment</p>
          <ul className={styles.rows}>
            {after.map((item) => (
              <ContentRow
                key={item.id}
                item={item}
                current={item.id === currentId}
                href={href(item)}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
