import type { LearnerResource } from '@elearning/contracts';
import { ArrowLeftIcon, DownloadSimpleIcon, FilePdfIcon, PlayIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { ApiError } from '../../lib/api-client.ts';
import { formatBytes, KIND_LABELS } from '../courses/labels.ts';
import { learnerFileUrl, myCourseQuery } from './api.ts';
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

function ResourceItem({ resource }: { resource: LearnerResource }) {
  const [playing, setPlaying] = useState(false);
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
    </li>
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

  const data = course.data;
  return (
    <div className={styles.page}>
      <Link to="/learner/courses" className={styles.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        My courses
      </Link>
      <PageHeader
        title={data.title}
        description={`${data.code} · Assigned ${dateFormat.format(new Date(data.enrolledAt))}`}
      />
      {data.status === 'DEACTIVATED' && (
        <Banner tone="info">This course has been closed. You can still read its materials.</Banner>
      )}
      {data.summary !== '' && <p className={styles.lead}>{data.summary}</p>}
      {data.description !== '' && <p className={styles.description}>{data.description}</p>}

      {data.modules.length === 0 && <p className={styles.muted}>This course has no content yet.</p>}
      <ol className={styles.modules}>
        {data.modules.map((module, index) => (
          <li key={module.id} className={styles.module}>
            <h2 className={styles.moduleTitle}>
              <span className={styles.number}>Module {index + 1}</span> {module.title}
            </h2>
            {module.description !== '' && <p className={styles.muted}>{module.description}</p>}
            <ol className={styles.topics}>
              {module.topics.map((topic) => (
                <li key={topic.id} className={styles.topic}>
                  <h3 className={styles.topicTitle}>{topic.title}</h3>
                  {topic.description !== '' && <p className={styles.muted}>{topic.description}</p>}
                  {topic.resources.length === 0 ? (
                    <p className={styles.muted}>No materials yet.</p>
                  ) : (
                    <ul className={styles.resources}>
                      {topic.resources.map((resource) => (
                        <ResourceItem key={resource.id} resource={resource} />
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ol>
    </div>
  );
}
