import type {
  LearnerAssessmentSummary,
  LearnerCourse,
  LearnerResource,
  Progress,
} from '@elearning/contracts';
import {
  ArrowLeftIcon,
  DownloadSimpleIcon,
  FilePdfIcon,
  LockSimpleIcon,
  PlayIcon,
} from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Checkbox } from '../../design-system/components/Checkbox.tsx';
import { ProgressBar, ProgressRing } from '../../design-system/components/Charts.tsx';
import { PageHeader, useDocumentTitle } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { ApiError } from '../../lib/api-client.ts';
import { STAGE_LABELS } from '../assessments/labels.ts';
import { formatBytes, KIND_LABELS } from '../courses/labels.ts';
import { InsightView } from '../performance/InsightView.tsx';
import { learnerFileUrl, myCourseQuery, setResourceCompleted } from './api.ts';
import { CertificatePanel } from './CertificatePanel.tsx';
import { MyResults } from './MyResults.tsx';
import { assessmentStatus, resultText } from './labels.ts';
import styles from './Learning.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

const MAX_LINK_REFRESHES = 3;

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
  const src = `${learnerFileUrl(resource.id)}?attempt=${refreshes}`;

  if (failed) {
    return (
      <Banner tone="danger">This video could not be played. Reload the page to try again.</Banner>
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

/** "2 of 3 done · 66%". Nothing when the course or module has nothing to do. */
const progressText = (p: Progress) =>
  p.percent === null
    ? null
    : `${String(p.done)} of ${String(p.total)} done · ${String(p.percent)}%`;

function ResourceItem({
  courseId,
  resource,
  readOnly,
}: {
  courseId: string;
  resource: LearnerResource;
  readOnly: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  const queryClient = useQueryClient();
  const mark = useMutation({
    mutationFn: (completed: boolean) => setResourceCompleted(resource.id, completed),
    onSettled: () => queryClient.invalidateQueries({ queryKey: myCourseQuery(courseId).queryKey }),
  });
  // Shows the learner's choice at once; the page reloads the course when it is saved.
  const completed = mark.isPending ? mark.variables : resource.completed;
  const meta = `${KIND_LABELS[resource.kind]} · ${formatBytes(resource.sizeBytes)} · ${
    resource.isRequired ? 'Required' : 'Optional'
  }`;

  return (
    <li className={styles.resource}>
      <div className={styles.resourceRow}>
        <div className={styles.resourceText}>
          <span className={styles.resourceTitle}>{resource.title}</span>
          <span className={styles.meta}>{meta}</span>
          {resource.description !== '' && (
            <span className={styles.muted}>{resource.description}</span>
          )}
        </div>
        {resource.kind === 'VIDEO' && (
          <Button
            variant="secondary"
            aria-expanded={playing}
            onPress={() => {
              setPlaying((open) => !open);
            }}
          >
            <PlayIcon aria-hidden="true" size={16} weight="bold" />
            {playing ? 'Hide video' : 'Play video'}
          </Button>
        )}
        {resource.kind === 'PDF' && (
          <a
            className={styles.action}
            href={learnerFileUrl(resource.id)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <FilePdfIcon aria-hidden="true" size={16} weight="bold" />
            Open PDF<span className="visually-hidden"> {resource.title} (opens in a new tab)</span>
          </a>
        )}
        {resource.kind === 'DOCUMENT' && (
          <a className={styles.action} href={learnerFileUrl(resource.id)}>
            <DownloadSimpleIcon aria-hidden="true" size={16} weight="bold" />
            Download<span className="visually-hidden"> {resource.fileName}</span>
          </a>
        )}
      </div>
      {playing && <VideoPlayer resource={resource} />}
      <div className={styles.completion}>
        <Checkbox
          aria-label={`Completed: ${resource.title}`}
          isSelected={completed}
          isDisabled={readOnly}
          onChange={(value) => {
            mark.mutate(value);
          }}
        >
          Completed
        </Checkbox>
        {mark.isError && (
          <span role="alert" className={styles.completionError}>
            {mark.error.message}
          </span>
        )}
      </div>
    </li>
  );
}

function actionLabel(a: LearnerAssessmentSummary): string | null {
  switch (a.state) {
    case 'LOCKED':
      return null;
    case 'AVAILABLE':
      return a.latest === null ? 'Start' : 'Start new attempt';
    case 'IN_PROGRESS':
      return 'Continue';
    case 'DONE':
    case 'CLOSED':
      return 'View';
  }
}

function Assessments({
  courseId,
  items,
  label,
}: {
  courseId: string;
  items: LearnerAssessmentSummary[];
  label: string;
}) {
  if (items.length === 0) return null;
  return (
    <ul className={styles.resources} aria-label={label}>
      {items.map((a) => {
        const status = assessmentStatus(a);
        const action = actionLabel(a);
        const result = a.latest?.result ?? null;
        return (
          <li key={a.id} className={styles.resource}>
            <div className={styles.resourceRow}>
              <div className={styles.resourceText}>
                <span className={styles.resourceTitle}>{a.title}</span>
                <span className={styles.meta}>
                  {STAGE_LABELS[a.stage]}
                  {result !== null && ` · ${resultText(result)}`}
                </span>
                {a.lockedReason !== null && <span className={styles.muted}>{a.lockedReason}</span>}
              </div>
              <div className={styles.side}>
                <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
                {action !== null && (
                  <Link
                    className={styles.action}
                    to={`/learner/courses/${courseId}/assessments/${a.id}`}
                  >
                    {action}
                    <span className="visually-hidden"> {a.title}</span>
                  </Link>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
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
      <div className={styles.page}>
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

  return <CourseView data={course.data} />;
}

function CourseView({ data }: { data: LearnerCourse }) {
  useDocumentTitle(data.title);
  const stage = (name: LearnerAssessmentSummary['stage'], moduleId: string | null = null) =>
    data.assessments.filter((a) => a.stage === name && a.moduleId === moduleId);
  const topicCount = data.modules.reduce((n, m) => n + m.topics.length, 0);
  return (
    <div className={styles.page}>
      <Link to="/learner/courses" className={styles.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        My courses
      </Link>
      <header className={styles.hero}>
        <div className={styles.heroText}>
          <p className={styles.heroEyebrow}>{data.code}</p>
          <h1 className={styles.heroTitle}>{data.title}</h1>
          {data.summary !== '' && <p className={styles.heroSummary}>{data.summary}</p>}
          <p className={styles.heroMeta}>
            Assigned {dateFormat.format(new Date(data.enrolledAt))} · {data.modules.length}{' '}
            {data.modules.length === 1 ? 'module' : 'modules'} · {topicCount}{' '}
            {topicCount === 1 ? 'topic' : 'topics'}
          </p>
        </div>
        {data.progress.percent !== null && (
          <div className={styles.heroRing}>
            <ProgressRing value={data.progress.percent} tone="ink" size={104} />
            <span className={styles.heroRingLabel}>complete</span>
          </div>
        )}
      </header>
      {data.status === 'DEACTIVATED' && (
        <Banner tone="info">This course has been closed. You can still read its materials.</Banner>
      )}
      <div className={styles.courseLayout}>
        <div className={styles.courseAside}>
          {data.progress.percent !== null && (
            <section className={styles.panel} aria-labelledby="progress-heading">
              <h2 id="progress-heading" className={styles.panelTitle}>
                Your progress
              </h2>
              <p className={styles.meta}>{progressText(data.progress)}</p>
              <ProgressBar value={data.progress.percent} labelledBy="progress-heading" />
              <p className={styles.muted}>
                Mark materials as completed when you have studied them. Submitted assessments count
                too.
              </p>
            </section>
          )}
          <CertificatePanel
            certificate={data.certificate}
            awardsCertificate={stage('COURSE_POST').length > 0}
          />
        </div>
        <div className={styles.courseMain}>
          <MyResults courseId={data.id} />
          {data.insight !== null && (
            <section className={styles.panel} aria-labelledby="insight-heading">
              <h2 id="insight-heading" className={styles.panelTitle}>
                {data.insight.automatic ? 'Your course summary' : 'Study suggestions'}
              </h2>
              <p className={styles.meta}>
                {data.insight.automatic
                  ? `Written by AI from your starting and final results when you finished the course, on ${dateFormat.format(new Date(data.insight.approvedAt))}. It has not been checked by an administrator.`
                  : `Written by AI from your graded answers and checked by an administrator on ${dateFormat.format(new Date(data.insight.approvedAt))}.`}{' '}
                Suggestions only: they do not change your marks or results.
              </p>
              <InsightView insight={data.insight} linkCourses />
            </section>
          )}
          {data.description !== '' && (
            <section className={styles.about} aria-labelledby="about-heading">
              <h2 id="about-heading" className={styles.sectionTitle}>
                About this course
              </h2>
              <p className={styles.description}>{data.description}</p>
            </section>
          )}

          <section className={styles.content} aria-labelledby="content-heading">
            <h2 id="content-heading" className={styles.sectionTitle}>
              Course content
            </h2>
            <Assessments
              courseId={data.id}
              items={stage('COURSE_PRE')}
              label="Before the modules"
            />
            {data.modules.length === 0 && (
              <p className={styles.muted}>This course has no content yet.</p>
            )}
            <ol className={styles.modules}>
              {data.modules.map((module, index) => (
                <li key={module.id} className={styles.module}>
                  <div className={styles.moduleHeader}>
                    <span className={styles.moduleBadge} aria-hidden="true">
                      {index + 1}
                    </span>
                    <div className={styles.moduleHeading}>
                      <h3 className={styles.moduleTitle}>
                        <span className={styles.number}>Module {index + 1}</span> {module.title}
                      </h3>
                      {progressText(module.progress) !== null && (
                        <p className={styles.meta} id={`progress-${module.id}`}>
                          {progressText(module.progress)}
                        </p>
                      )}
                    </div>
                    {module.progress.percent !== null && (
                      <div className={styles.moduleBar}>
                        <ProgressBar
                          value={module.progress.percent}
                          labelledBy={`progress-${module.id}`}
                        />
                      </div>
                    )}
                  </div>
                  {module.description !== '' && (
                    <p className={styles.muted}>{module.description}</p>
                  )}
                  <Assessments
                    courseId={data.id}
                    items={stage('MODULE_PRE', module.id)}
                    label={`Before ${module.title}`}
                  />
                  {module.locked && (
                    <p className={styles.locked}>
                      <LockSimpleIcon aria-hidden="true" size={16} weight="bold" />
                      <span>
                        <span className="visually-hidden">Locked. </span>
                        {module.lockedReason}
                      </span>
                    </p>
                  )}
                  <ol className={styles.topics}>
                    {module.topics.map((topic) => (
                      <li key={topic.id} className={styles.topic}>
                        <h4 className={styles.topicTitle}>{topic.title}</h4>
                        {topic.description !== '' && (
                          <p className={styles.muted}>{topic.description}</p>
                        )}
                        {topic.resources.length === 0 ? (
                          <p className={styles.muted}>No materials yet.</p>
                        ) : (
                          <ul className={styles.resources}>
                            {topic.resources.map((resource) => (
                              <ResourceItem
                                key={resource.id}
                                courseId={data.id}
                                resource={resource}
                                readOnly={data.status !== 'PUBLISHED'}
                              />
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ol>
                  <Assessments
                    courseId={data.id}
                    items={stage('MODULE_POST', module.id)}
                    label={`After ${module.title}`}
                  />
                </li>
              ))}
            </ol>
            <Assessments
              courseId={data.id}
              items={stage('COURSE_POST')}
              label="After the modules"
            />
          </section>
        </div>
      </div>
    </div>
  );
}
