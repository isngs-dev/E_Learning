import type { AdminCourse, AdminResource } from '@elearning/contracts';
import { ArrowLeftIcon, PlusIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ActionMenu, type MenuAction } from '../../design-system/components/ActionMenu.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { ApiError } from '../../lib/api-client.ts';
import {
  adminFileUrl,
  archiveItem,
  changeCourseStatus,
  COURSES_KEY,
  courseQuery,
  moveItem,
  type CourseTransition,
  type ItemKind,
} from './api.ts';
import { CourseDetailsDialog } from './CourseDetailsDialog.tsx';
import styles from './CourseEditor.module.css';
import { ItemDialog, type ItemDialogTarget } from './ItemDialog.tsx';
import { COURSE_STATUS, FILE_STATUS, KIND_LABELS, formatBytes } from './labels.ts';
import { ResourceDialog, type ResourceDialogTarget } from './ResourceDialog.tsx';

interface Notice {
  tone: 'success' | 'danger';
  text: string;
  problems?: { path: string; message: string }[];
}

const KIND_NAMES: Record<ItemKind, string> = {
  module: 'module',
  topic: 'topic',
  resource: 'resource',
};

/** Problem paths from the API ("/topics/<id>") become in-page anchors ("#topic-<id>"). */
function anchorFor(path: string): string | null {
  const match = /^\/(modules|topics|resources)\/(.+)$/.exec(path);
  if (match === null) return null;
  return `#${(match[1] ?? '').replace(/s$/, '')}-${match[2] ?? ''}`;
}

export function CourseEditorPage() {
  const { courseId = '' } = useParams();
  const queryClient = useQueryClient();
  const course = useQuery(courseQuery(courseId));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [itemTarget, setItemTarget] = useState<ItemDialogTarget | null>(null);
  const [resourceTarget, setResourceTarget] = useState<ResourceDialogTarget | null>(null);
  const [removing, setRemoving] = useState<{ kind: ItemKind; id: string; title: string } | null>(
    null,
  );
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  function applied(updated: AdminCourse) {
    queryClient.setQueryData([...COURSES_KEY, 'detail', updated.id], updated);
    void queryClient.invalidateQueries({ queryKey: [...COURSES_KEY, 'list'] });
  }

  const structure = useMutation({
    mutationFn: (run: () => Promise<AdminCourse>) => run(),
    onSuccess: applied,
    onError: (error) => {
      setNotice({ tone: 'danger', text: error.message });
    },
  });

  const lifecycle = useMutation({
    mutationFn: (transition: CourseTransition) => changeCourseStatus(courseId, transition),
    onSuccess: (updated, transition) => {
      applied(updated);
      setConfirmDeactivate(false);
      setNotice({
        tone: 'success',
        text:
          transition === 'deactivate'
            ? 'The course is deactivated. Learners already assigned can still read it.'
            : 'The course is published. Learners assigned to it can now open it.',
      });
    },
    onError: (error) => {
      setConfirmDeactivate(false);
      setNotice({
        tone: 'danger',
        text: error.message,
        ...(error instanceof ApiError && error.code === 'course-incomplete'
          ? { problems: error.problem?.errors ?? [] }
          : {}),
      });
    },
  });

  if (course.isPending) {
    return (
      <p role="status" className={styles.muted}>
        Loading course…
      </p>
    );
  }
  if (course.isError) {
    return (
      <div className={styles.page}>
        <PageHeader title="Course" />
        <Banner
          tone="danger"
          title="This course could not be loaded"
          actions={
            course.error instanceof ApiError && course.error.status === 404 ? (
              <Link to="/admin/courses">Back to courses</Link>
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
          {course.error.message}
        </Banner>
      </div>
    );
  }

  const data = course.data;
  const status = COURSE_STATUS[data.status];
  const busy = structure.isPending || lifecycle.isPending;

  function itemActions(
    kind: ItemKind,
    item: { id: string; title: string },
    index: number,
    count: number,
    edit: () => void,
  ): MenuAction[] {
    const move = (direction: 'up' | 'down') => () => {
      setNotice(null);
      structure.mutate(() => moveItem(kind, item.id, direction));
    };
    const actions: MenuAction[] = [{ id: 'edit', label: 'Edit', onAction: edit }];
    if (index > 0) actions.push({ id: 'up', label: 'Move up', onAction: move('up') });
    if (index < count - 1) actions.push({ id: 'down', label: 'Move down', onAction: move('down') });
    actions.push({
      id: 'remove',
      label: 'Remove',
      tone: 'danger',
      onAction: () => {
        setRemoving({ kind, id: item.id, title: item.title });
      },
    });
    return actions;
  }

  function resourceRow(resource: AdminResource, index: number, count: number, topicId: string) {
    const fileStatus = FILE_STATUS[resource.file.status];
    return (
      <li key={resource.id} id={`resource-${resource.id}`} className={styles.resource}>
        <div className={styles.resourceMain}>
          <span className={styles.resourceTitle}>{resource.title}</span>
          <span className={styles.meta}>
            {KIND_LABELS[resource.kind]} · {resource.file.name} ·{' '}
            {formatBytes(resource.file.sizeBytes)} · {resource.isRequired ? 'Required' : 'Optional'}
          </span>
          {resource.file.rejectionReason !== null && (
            <span className={styles.reason}>{resource.file.rejectionReason}</span>
          )}
        </div>
        <div className={styles.resourceSide}>
          <StatusLabel tone={fileStatus.tone}>{fileStatus.label}</StatusLabel>
          {resource.file.status === 'AVAILABLE' && (
            <a
              href={adminFileUrl(resource.id)}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.link}
            >
              Preview<span className="visually-hidden"> {resource.title} (opens in a new tab)</span>
            </a>
          )}
          <ActionMenu
            label={`Actions for resource ${resource.title}`}
            actions={itemActions('resource', resource, index, count, () => {
              setResourceTarget({ mode: 'edit', topicId, resource });
            })}
          />
        </div>
      </li>
    );
  }

  return (
    <div className={styles.page}>
      <Link to="/admin/courses" className={styles.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        Courses
      </Link>
      <PageHeader
        title={data.title}
        description={`${data.code}${data.summary === '' ? '' : ` · ${data.summary}`}`}
        actions={
          <>
            <Button
              variant="secondary"
              onPress={() => {
                setDetailsOpen(true);
              }}
            >
              Edit details
            </Button>
            {data.status === 'DRAFT' && (
              <Button
                isPending={lifecycle.isPending}
                isDisabled={busy}
                onPress={() => {
                  setNotice(null);
                  lifecycle.mutate('publish');
                }}
              >
                {lifecycle.isPending ? 'Publishing…' : 'Publish'}
              </Button>
            )}
            {data.status === 'PUBLISHED' && (
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  setNotice(null);
                  setConfirmDeactivate(true);
                }}
              >
                Deactivate
              </Button>
            )}
            {data.status === 'DEACTIVATED' && (
              <Button
                isPending={lifecycle.isPending}
                isDisabled={busy}
                onPress={() => {
                  setNotice(null);
                  lifecycle.mutate('reactivate');
                }}
              >
                {lifecycle.isPending ? 'Reactivating…' : 'Reactivate'}
              </Button>
            )}
          </>
        }
      />

      <div className={styles.statusRow}>
        <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
        {data.status === 'PUBLISHED' && (
          <span className={styles.muted}>
            Changes are visible to assigned learners straight away.
          </span>
        )}
        {data.status === 'DEACTIVATED' && (
          <span className={styles.muted}>
            Read-only for learners already assigned; no new assignments.
          </span>
        )}
        <Link to={`/admin/courses/${data.id}/assessments`}>Assessments</Link>
        {data.status !== 'DRAFT' && (
          <>
            <Link to={`/admin/enrolments?courseId=${data.id}`}>View enrolments</Link>
            <Link to={`/admin/courses/${data.id}/performance`}>Performance</Link>
          </>
        )}
      </div>

      {notice !== null && (
        <Banner
          tone={notice.tone}
          {...(notice.problems === undefined ? {} : { title: notice.text })}
        >
          {notice.problems === undefined ? (
            notice.text
          ) : (
            <ul className={styles.problems}>
              {notice.problems.map((problem) => {
                const anchor = anchorFor(problem.path);
                return (
                  <li key={`${problem.path}${problem.message}`}>
                    {anchor === null ? problem.message : <a href={anchor}>{problem.message}</a>}
                  </li>
                );
              })}
            </ul>
          )}
        </Banner>
      )}

      {data.description !== '' && <p className={styles.description}>{data.description}</p>}

      <section aria-labelledby="curriculum-heading" className={styles.curriculum} aria-busy={busy}>
        <div className={styles.sectionHeader}>
          <h2 id="curriculum-heading" className={styles.sectionTitle}>
            Curriculum
          </h2>
          <Button
            variant="secondary"
            onPress={() => {
              setItemTarget({ mode: 'add', kind: 'module', parentId: data.id });
            }}
          >
            <PlusIcon aria-hidden="true" size={18} weight="bold" />
            Add module
          </Button>
        </div>

        {data.modules.length === 0 && (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>No modules yet</p>
            <p className={styles.muted}>
              A course needs at least one module, each with a topic and a resource, before it can be
              published.
            </p>
          </div>
        )}

        <ol className={styles.modules}>
          {data.modules.map((module, mIndex) => (
            <li key={module.id} id={`module-${module.id}`} className={styles.module}>
              <div className={styles.itemHeader}>
                <div>
                  <h3 className={styles.moduleTitle}>
                    <span className={styles.number}>Module {mIndex + 1}</span> {module.title}
                  </h3>
                  {module.description !== '' && (
                    <p className={styles.muted}>{module.description}</p>
                  )}
                </div>
                <ActionMenu
                  label={`Actions for module ${module.title}`}
                  actions={itemActions('module', module, mIndex, data.modules.length, () => {
                    setItemTarget({ mode: 'edit', kind: 'module', item: module });
                  })}
                />
              </div>

              {module.topics.length === 0 && <p className={styles.muted}>No topics yet.</p>}
              <ol className={styles.topics}>
                {module.topics.map((topic, tIndex) => (
                  <li key={topic.id} id={`topic-${topic.id}`} className={styles.topic}>
                    <div className={styles.itemHeader}>
                      <div>
                        <h4 className={styles.topicTitle}>{topic.title}</h4>
                        {topic.description !== '' && (
                          <p className={styles.muted}>{topic.description}</p>
                        )}
                      </div>
                      <ActionMenu
                        label={`Actions for topic ${topic.title}`}
                        actions={itemActions('topic', topic, tIndex, module.topics.length, () => {
                          setItemTarget({ mode: 'edit', kind: 'topic', item: topic });
                        })}
                      />
                    </div>
                    {topic.resources.length === 0 ? (
                      <p className={styles.muted}>No resources yet.</p>
                    ) : (
                      <ol className={styles.resources} aria-label={`Resources in ${topic.title}`}>
                        {topic.resources.map((resource, rIndex) =>
                          resourceRow(resource, rIndex, topic.resources.length, topic.id),
                        )}
                      </ol>
                    )}
                    <Button
                      variant="tertiary"
                      onPress={() => {
                        setResourceTarget({ mode: 'add', topicId: topic.id });
                      }}
                    >
                      <PlusIcon aria-hidden="true" size={16} weight="bold" />
                      Add resource<span className="visually-hidden"> to {topic.title}</span>
                    </Button>
                  </li>
                ))}
              </ol>
              <Button
                variant="tertiary"
                onPress={() => {
                  setItemTarget({ mode: 'add', kind: 'topic', parentId: module.id });
                }}
              >
                <PlusIcon aria-hidden="true" size={16} weight="bold" />
                Add topic<span className="visually-hidden"> to {module.title}</span>
              </Button>
            </li>
          ))}
        </ol>
      </section>

      <CourseDetailsDialog
        course={data}
        isOpen={detailsOpen}
        onOpenChange={setDetailsOpen}
        onSaved={() => {
          setNotice({ tone: 'success', text: 'Course details saved.' });
        }}
      />
      <ItemDialog
        target={itemTarget}
        onClose={() => {
          setItemTarget(null);
        }}
        onSaved={applied}
      />
      <ResourceDialog
        target={resourceTarget}
        onClose={() => {
          setResourceTarget(null);
        }}
        onSaved={(updated, mode) => {
          applied(updated);
          setNotice({
            tone: 'success',
            text:
              mode === 'add'
                ? 'File uploaded. It is being checked and will be ready in a moment.'
                : 'Resource saved.',
          });
        }}
      />

      <Dialog
        role="alertdialog"
        title={
          removing === null
            ? 'Remove item'
            : `Remove ${KIND_NAMES[removing.kind]} “${removing.title}”?`
        }
        isOpen={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
      >
        <p className={styles.muted}>
          {removing?.kind === 'resource'
            ? 'Learners will no longer see this resource.'
            : 'Learners will no longer see it or anything inside it.'}{' '}
          The record is kept for reporting; it is not deleted.
        </p>
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={structure.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            isPending={structure.isPending}
            onPress={() => {
              if (removing === null) return;
              const { kind, id } = removing;
              structure.mutate(() => archiveItem(kind, id), {
                onSettled: () => {
                  setRemoving(null);
                },
              });
            }}
          >
            {structure.isPending ? 'Removing…' : 'Remove'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        role="alertdialog"
        title={`Deactivate ${data.title}?`}
        isOpen={confirmDeactivate}
        onOpenChange={setConfirmDeactivate}
      >
        <p className={styles.muted}>
          No one new can be assigned to it. Learners already assigned can still read it, and you can
          reactivate it later.
        </p>
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={lifecycle.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            isPending={lifecycle.isPending}
            onPress={() => {
              lifecycle.mutate('deactivate');
            }}
          >
            {lifecycle.isPending ? 'Deactivating…' : 'Deactivate'}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
