import { BenchmarkMetricSchema, type Benchmark, type BenchmarkMetric } from '@elearning/contracts';
import { PlusIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { ActionMenu } from '../../design-system/components/ActionMenu.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Checkbox } from '../../design-system/components/Checkbox.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { Select } from '../../design-system/components/Select.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues } from '../../lib/api-client.ts';
import editor from '../courses/CourseEditor.module.css';
import {
  ASSESSMENTS_KEY,
  benchmarksQuery,
  createBenchmark,
  objectivesQuery,
  setBenchmarkArchived,
  updateBenchmark,
} from './api.ts';
import styles from './Assessments.module.css';
import { METRIC_LABELS } from './labels.ts';

type Editing = { mode: 'create' } | { mode: 'edit'; benchmark: Benchmark } | null;
type Notice = { tone: 'success' | 'danger'; text: string } | null;

/** "Post-assessment score ≥ 80% · Module one" */
export function ruleText(b: Benchmark): string {
  const { label, unit } = METRIC_LABELS[b.metric];
  const scope =
    b.metric === 'OBJECTIVE_SCORE'
      ? `“${b.objectiveStatement ?? ''}”`
      : (b.moduleTitle ?? 'Whole course');
  return `${label} ≥ ${String(b.threshold)}${unit} · ${scope}`;
}

export function BenchmarksSection({
  courseId,
  modules,
  onNotice,
}: {
  courseId: string;
  modules: { id: string; title: string }[];
  onNotice: (notice: Notice) => void;
}) {
  const queryClient = useQueryClient();
  const benchmarks = useQuery(benchmarksQuery(courseId));
  const [editing, setEditing] = useState<Editing>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY });

  const archive = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      setBenchmarkArchived(id, archived),
    onSuccess: (b) => {
      onNotice({
        tone: 'success',
        text: b.status === 'ARCHIVED' ? `${b.name} archived.` : `${b.name} active again.`,
      });
      void refresh();
    },
    onError: (error) => {
      onNotice({ tone: 'danger', text: error.message });
    },
  });

  const items = benchmarks.data?.items;
  return (
    <section aria-labelledby="benchmarks-heading" className={styles.section}>
      <div className={editor.sectionHeader}>
        <h2 id="benchmarks-heading" className={editor.sectionTitle}>
          Benchmarks and KRAs
        </h2>
        <Button
          variant="secondary"
          onPress={() => {
            onNotice(null);
            setEditing({ mode: 'create' });
          }}
        >
          <PlusIcon aria-hidden="true" size={18} weight="bold" />
          Add benchmark
        </Button>
      </div>
      <p className={editor.muted}>
        Targets a learner should reach. Each is checked against assessment results once learners
        complete them.
      </p>

      {benchmarks.isError && <Banner tone="danger">{benchmarks.error.message}</Banner>}
      {benchmarks.isPending && (
        <p role="status" className={list.loading}>
          Loading benchmarks…
        </p>
      )}
      {items?.length === 0 && (
        <div className={editor.empty}>
          <p className={editor.emptyTitle}>No benchmarks yet</p>
          <p className={editor.muted}>
            Add a target such as “Post-assessment score of at least 80%” and mark key ones as KRAs.
          </p>
        </div>
      )}
      {items !== undefined && items.length > 0 && (
        <ul className={styles.rows} aria-label="Benchmarks and KRAs">
          {items.map((b) => (
            <li key={b.id} className={cx(styles.row, b.status === 'ARCHIVED' && styles.archived)}>
              <span className={styles.main}>
                <span className={styles.rowTitle}>
                  {b.name} {b.isKra && <span className={styles.kra}>KRA</span>}
                </span>
                <span className={styles.meta}>{ruleText(b)}</span>
              </span>
              <span className={styles.side}>
                {b.status === 'ARCHIVED' && <StatusLabel tone="neutral">Archived</StatusLabel>}
                <ActionMenu
                  label={`Actions for ${b.name}`}
                  actions={[
                    {
                      id: 'edit',
                      label: 'Edit',
                      onAction: () => {
                        onNotice(null);
                        setEditing({ mode: 'edit', benchmark: b });
                      },
                    },
                    {
                      id: 'archive',
                      label: b.status === 'ACTIVE' ? 'Archive' : 'Reactivate',
                      onAction: () => {
                        onNotice(null);
                        archive.mutate({ id: b.id, archived: b.status === 'ACTIVE' });
                      },
                    },
                  ]}
                />
              </span>
            </li>
          ))}
        </ul>
      )}

      <Dialog
        title={editing?.mode === 'edit' ? 'Edit benchmark' : 'Add a benchmark'}
        isOpen={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        {editing !== null && (
          <BenchmarkForm
            courseId={courseId}
            modules={modules}
            benchmark={editing.mode === 'edit' ? editing.benchmark : undefined}
            onSaved={(b) => {
              onNotice({
                tone: 'success',
                text: editing.mode === 'edit' ? `${b.name} saved.` : `${b.name} added.`,
              });
              setEditing(null);
              void refresh();
            }}
          />
        )}
      </Dialog>
    </section>
  );
}

const METRIC_OPTIONS = BenchmarkMetricSchema.options.map((m) => ({
  id: m,
  label: METRIC_LABELS[m].label,
}));

function BenchmarkForm({
  courseId,
  modules,
  benchmark,
  onSaved,
}: {
  courseId: string;
  modules: { id: string; title: string }[];
  benchmark: Benchmark | undefined;
  onSaved: (b: Benchmark) => void;
}) {
  const objectives = useQuery(objectivesQuery(courseId));
  const [metric, setMetric] = useState<BenchmarkMetric>(benchmark?.metric ?? 'POST_SCORE');
  const [moduleId, setModuleId] = useState<string>(benchmark?.moduleId ?? 'course');
  const [objectiveId, setObjectiveId] = useState<string | null>(benchmark?.objectiveId ?? null);
  const [isKra, setIsKra] = useState(benchmark?.isKra ?? false);

  const save = useMutation({
    mutationFn: (values: Record<string, string>) => {
      const body = {
        name: values.name ?? '',
        isKra,
        metric,
        moduleId: metric === 'OBJECTIVE_SCORE' || moduleId === 'course' ? null : moduleId,
        objectiveId: metric === 'OBJECTIVE_SCORE' ? objectiveId : null,
        threshold: Number(values.threshold),
      };
      return benchmark === undefined
        ? createBenchmark(courseId, body)
        : updateBenchmark(benchmark.id, body);
    },
    onSuccess: onSaved,
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  const objectiveOptions = (objectives.data?.items ?? [])
    .filter((o) => o.status === 'ACTIVE' || o.id === benchmark?.objectiveId)
    .map((o) => ({ id: o.id, label: o.statement }));

  return (
    <>
      {save.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(list.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(formValues(event.currentTarget));
        }}
      >
        <TextField
          label="Name"
          name="name"
          description="For example, Safety knowledge target"
          defaultValue={benchmark?.name ?? ''}
          maxLength={120}
          isRequired
          autoFocus
        />
        <Select
          label="Measure"
          options={METRIC_OPTIONS}
          value={metric}
          onChange={(m) => {
            if (m !== null) setMetric(m);
          }}
        />
        {metric === 'OBJECTIVE_SCORE' ? (
          <Select
            label="Objective"
            name="objectiveId"
            options={objectiveOptions}
            value={objectiveId}
            placeholder={objectives.isPending ? 'Loading objectives…' : 'Select…'}
            isRequired
            onChange={setObjectiveId}
          />
        ) : (
          <Select
            label="Applies to"
            name="moduleId"
            options={[
              { id: 'course', label: 'Whole course' },
              ...modules.map((m) => ({ id: m.id, label: m.title })),
            ]}
            value={moduleId}
            onChange={(m) => {
              setModuleId(m ?? 'course');
            }}
          />
        )}
        <TextField
          label={metric === 'IMPROVEMENT' ? 'At least (percentage points)' : 'At least (%)'}
          name="threshold"
          type="number"
          inputMode="numeric"
          description="A whole number from 0 to 100"
          defaultValue={benchmark === undefined ? '' : String(benchmark.threshold)}
          isRequired
        />
        <Checkbox isSelected={isKra} onChange={setIsKra}>
          Key result area (KRA)
        </Checkbox>
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending
              ? 'Saving…'
              : benchmark === undefined
                ? 'Add benchmark'
                : 'Save changes'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
