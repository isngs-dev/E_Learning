import type {
  AdminCourse,
  CourseListQuerySchema,
  CourseSummary,
  ResourceKind,
} from '@elearning/contracts';
import type { CourseInputSchema, ItemInputSchema, ResourceInputSchema } from '@elearning/contracts';
import { and, asc, count, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database, Db } from '../../db/client.ts';
import { courses, fileObjects, learningResources, modules, topics } from '../../db/schema/index.ts';
import { AppError, type FieldError } from '../../lib/errors.ts';
import { recordAudit, type AuditContext } from '../audit/record.ts';

type CourseListQuery = z.infer<typeof CourseListQuerySchema>;
type CourseInput = z.infer<typeof CourseInputSchema>;
type ItemInput = z.infer<typeof ItemInputSchema>;
type ResourceInput = z.infer<typeof ResourceInputSchema>;
export type Actor = AuditContext & { actorUserId: string };

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');
const CODE_IN_USE = new AppError(409, 'code-in-use', 'A course with this code already exists.', [
  { path: '/code', message: 'A course with this code already exists.' },
]);

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

/** Escapes LIKE wildcards so search text is matched literally. */
function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// ---------------------------------------------------------------------------
// Ordered curriculum items (modules, topics, resources)
// ---------------------------------------------------------------------------

export type ItemKind = 'module' | 'topic' | 'resource';

/** Table, parent column and parent table for each ordered item. Fixed identifiers only. */
const ORDERED = {
  module: { table: 'modules', parent: 'course_id', parentTable: 'courses' },
  topic: { table: 'topics', parent: 'module_id', parentTable: 'modules' },
  resource: { table: 'learning_resources', parent: 'topic_id', parentTable: 'topics' },
} as const;

/** SQL that resolves an item's course id. */
const COURSE_OF: Record<ItemKind, (id: string) => SQL> = {
  module: (id) => sql`select course_id from modules where id = ${id}`,
  topic: (id) =>
    sql`select m.course_id from topics t join modules m on m.id = t.module_id where t.id = ${id}`,
  resource: (id) => sql`select m.course_id from learning_resources r
    join topics t on t.id = r.topic_id join modules m on m.id = t.module_id where r.id = ${id}`,
};

async function rows<T>(db: Db, query: SQL): Promise<T[]> {
  const result = await db.execute(query);
  return result.rows as T[];
}

/**
 * Locks the parent row, serialising every structural change under it (append,
 * move, archive), and returns the item's parent id and position.
 */
async function lockLiveItem(db: Db, kind: ItemKind, id: string) {
  const o = ORDERED[kind];
  const [item] = await rows<{ parent: string; position: number }>(
    db,
    sql`select ${sql.identifier(o.parent)} as parent, position from ${sql.identifier(o.table)}
        where id = ${id} and archived_at is null`,
  );
  if (item === undefined) throw NOT_FOUND;
  await db.execute(
    sql`select 1 from ${sql.identifier(o.parentTable)} where id = ${item.parent} for update`,
  );
  const [fresh] = await rows<{ position: number | null }>(
    db,
    sql`select position from ${sql.identifier(o.table)} where id = ${id}`,
  );
  if (fresh?.position === undefined || fresh.position === null) throw NOT_FOUND;
  return { parent: item.parent, position: fresh.position };
}

/** Next free position under a live parent (locks the parent). 404 if the parent is gone. */
async function nextPosition(db: Db, kind: ItemKind, parentId: string): Promise<number> {
  const o = ORDERED[kind];
  const liveParent = kind === 'module' ? sql`` : sql` and archived_at is null`;
  const [parent] = await rows<{ id: string }>(
    db,
    sql`select id from ${sql.identifier(o.parentTable)} where id = ${parentId}${liveParent} for update`,
  );
  if (parent === undefined) throw NOT_FOUND;
  const [last] = await rows<{ max: number | null }>(
    db,
    sql`select max(position) as max from ${sql.identifier(o.table)}
        where ${sql.identifier(o.parent)} = ${parentId}`,
  );
  return (last?.max ?? 0) + 1;
}

async function moveItem(db: Db, kind: ItemKind, id: string, direction: 'up' | 'down') {
  const o = ORDERED[kind];
  const item = await lockLiveItem(db, kind, id);
  const target = direction === 'up' ? item.position - 1 : item.position + 1;
  const [neighbour] = await rows<{ id: string }>(
    db,
    sql`select id from ${sql.identifier(o.table)}
        where ${sql.identifier(o.parent)} = ${item.parent} and position = ${target}`,
  );
  if (neighbour === undefined) return false;
  // The position constraint is deferred, so the swap is checked at commit.
  await db.execute(
    sql`update ${sql.identifier(o.table)} set position = ${target} where id = ${id}`,
  );
  await db.execute(
    sql`update ${sql.identifier(o.table)} set position = ${item.position} where id = ${neighbour.id}`,
  );
  return true;
}

async function archiveItem(db: Db, kind: ItemKind, id: string) {
  const o = ORDERED[kind];
  const item = await lockLiveItem(db, kind, id);
  await db.execute(
    sql`update ${sql.identifier(o.table)} set archived_at = now(), position = null where id = ${id}`,
  );
  await db.execute(
    sql`update ${sql.identifier(o.table)} set position = position - 1
        where ${sql.identifier(o.parent)} = ${item.parent} and position > ${item.position}`,
  );
}

async function courseIdOf(db: Db, kind: ItemKind, id: string): Promise<string> {
  const [found] = await rows<{ course_id: string }>(db, COURSE_OF[kind](id));
  const courseId = found?.course_id;
  if (courseId === undefined) throw NOT_FOUND;
  return courseId;
}

export const courseIdOfTopic = (db: Db, topicId: string) => courseIdOf(db, 'topic', topicId);

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

const SORT_COLUMNS = { title: courses.title, code: courses.code, updatedAt: courses.updatedAt };

// Raw SQL: inside a select, Drizzle may print columns unqualified, which would bind to
// the subquery's own table.
const liveModuleCount = sql<number>`(select count(*)::int from modules m
  where m.course_id = "courses"."id" and m.archived_at is null)`;

export async function listCourses(database: Database, query: CourseListQuery) {
  const filters: SQL[] = [];
  if (query.status) filters.push(eq(courses.status, query.status));
  if (query.search) {
    const pattern = likePattern(query.search);
    const match = or(ilike(courses.title, pattern), ilike(courses.code, pattern));
    if (match) filters.push(match);
  }
  const where = filters.length > 0 ? and(...filters) : undefined;
  const direction = query.direction === 'asc' ? asc : desc;

  const [items, totals] = await Promise.all([
    database.db
      .select({
        id: courses.id,
        code: courses.code,
        title: courses.title,
        status: courses.status,
        moduleCount: liveModuleCount,
        publishedAt: courses.publishedAt,
        updatedAt: courses.updatedAt,
      })
      .from(courses)
      .where(where)
      .orderBy(direction(SORT_COLUMNS[query.sort]), asc(courses.id))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    database.db.select({ total: count() }).from(courses).where(where),
  ]);
  return {
    items: items.map((c): CourseSummary => ({
      ...c,
      publishedAt: c.publishedAt?.toISOString() ?? null,
      updatedAt: c.updatedAt.toISOString(),
    })),
    page: query.page,
    pageSize: query.pageSize,
    total: totals[0]?.total ?? 0,
  };
}

/** Full Admin view of a course: every live item, with each file's verification state. */
export async function getAdminCourse(db: Db, courseId: string): Promise<AdminCourse> {
  const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
  if (course === undefined) throw NOT_FOUND;

  const moduleRows = await db
    .select({ id: modules.id, title: modules.title, description: modules.description })
    .from(modules)
    .where(and(eq(modules.courseId, courseId), isNull(modules.archivedAt)))
    .orderBy(asc(modules.position));
  const topicRows = await db
    .select({
      id: topics.id,
      moduleId: topics.moduleId,
      title: topics.title,
      description: topics.description,
    })
    .from(topics)
    .innerJoin(modules, eq(modules.id, topics.moduleId))
    .where(and(eq(modules.courseId, courseId), isNull(topics.archivedAt)))
    .orderBy(asc(topics.position));
  const resourceRows = await db
    .select({
      id: learningResources.id,
      topicId: learningResources.topicId,
      title: learningResources.title,
      description: learningResources.description,
      kind: learningResources.kind,
      isRequired: learningResources.isRequired,
      name: fileObjects.originalFilename,
      sizeBytes: fileObjects.sizeBytes,
      status: fileObjects.status,
      rejectionReason: fileObjects.rejectionReason,
    })
    .from(learningResources)
    .innerJoin(fileObjects, eq(fileObjects.id, learningResources.fileObjectId))
    .innerJoin(topics, eq(topics.id, learningResources.topicId))
    .innerJoin(modules, eq(modules.id, topics.moduleId))
    .where(and(eq(modules.courseId, courseId), isNull(learningResources.archivedAt)))
    .orderBy(asc(learningResources.position));

  return {
    id: course.id,
    code: course.code,
    title: course.title,
    summary: course.summary,
    description: course.description,
    status: course.status,
    publishedAt: course.publishedAt?.toISOString() ?? null,
    updatedAt: course.updatedAt.toISOString(),
    modules: moduleRows.map((m) => ({
      ...m,
      topics: topicRows
        .filter((t) => t.moduleId === m.id)
        .map((t) => ({
          id: t.id,
          title: t.title,
          description: t.description,
          resources: resourceRows
            .filter((r) => r.topicId === t.id)
            .map((r) => ({
              id: r.id,
              title: r.title,
              description: r.description,
              kind: r.kind,
              isRequired: r.isRequired,
              file: {
                name: r.name,
                sizeBytes: r.sizeBytes,
                status: r.status,
                rejectionReason: r.rejectionReason,
              },
            })),
        })),
    })),
  };
}

export async function createCourse(database: Database, actor: Actor, input: CourseInput) {
  return database.transaction(async ({ db }) => {
    const [created] = await db
      .insert(courses)
      .values({ ...input, createdBy: actor.actorUserId })
      .onConflictDoNothing({ target: courses.code })
      .returning({ id: courses.id });
    if (created === undefined) throw CODE_IN_USE;
    await recordAudit(db, actor, {
      action: 'course.created',
      entityType: 'course',
      entityId: created.id,
    });
    return getAdminCourse(db, created.id);
  });
}

export async function updateCourse(
  database: Database,
  actor: Actor,
  courseId: string,
  input: CourseInput,
) {
  try {
    return await database.transaction(async ({ db }) => {
      const [updated] = await db
        .update(courses)
        .set(input)
        .where(eq(courses.id, courseId))
        .returning({ id: courses.id });
      if (updated === undefined) throw NOT_FOUND;
      await recordAudit(db, actor, {
        action: 'course.updated',
        entityType: 'course',
        entityId: courseId,
      });
      return getAdminCourse(db, courseId);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw CODE_IN_USE;
    throw error;
  }
}

/** Reasons a course cannot be published yet, as field errors pointing at each item. */
export function publishProblems(course: AdminCourse): FieldError[] {
  const problems: FieldError[] = [];
  if (course.modules.length === 0) {
    problems.push({ path: '/modules', message: 'Add at least one module.' });
  }
  for (const m of course.modules) {
    if (m.topics.length === 0) {
      problems.push({ path: `/modules/${m.id}`, message: `Module “${m.title}” has no topics.` });
    }
    for (const t of m.topics) {
      if (t.resources.length === 0) {
        problems.push({ path: `/topics/${t.id}`, message: `Topic “${t.title}” has no resources.` });
      }
      for (const r of t.resources) {
        if (r.file.status === 'QUARANTINED') {
          problems.push({
            path: `/resources/${r.id}`,
            message: `“${r.title}” is still being checked. Try again in a moment.`,
          });
        } else if (r.file.status === 'REJECTED') {
          problems.push({
            path: `/resources/${r.id}`,
            message: `“${r.title}” was rejected. Remove it or upload a valid file.`,
          });
        }
      }
    }
  }
  return problems;
}

type Transition = 'publish' | 'deactivate' | 'reactivate';

const TRANSITIONS: Record<
  Transition,
  { from: AdminCourse['status']; to: AdminCourse['status']; validate: boolean; message: string }
> = {
  publish: {
    from: 'DRAFT',
    to: 'PUBLISHED',
    validate: true,
    message: 'Only draft courses can be published.',
  },
  deactivate: {
    from: 'PUBLISHED',
    to: 'DEACTIVATED',
    validate: false,
    message: 'Only published courses can be deactivated.',
  },
  reactivate: {
    from: 'DEACTIVATED',
    to: 'PUBLISHED',
    validate: true,
    message: 'Only deactivated courses can be reactivated.',
  },
};

export async function changeCourseStatus(
  database: Database,
  actor: Actor,
  courseId: string,
  transition: Transition,
) {
  const rule = TRANSITIONS[transition];
  return database.transaction(async ({ db }) => {
    const [locked] = await db
      .select({ status: courses.status })
      .from(courses)
      .where(eq(courses.id, courseId))
      .for('update');
    if (locked === undefined) throw NOT_FOUND;
    if (locked.status === rule.to) return getAdminCourse(db, courseId);
    if (locked.status !== rule.from) throw new AppError(409, 'invalid-status', rule.message);

    if (rule.validate) {
      const problems = publishProblems(await getAdminCourse(db, courseId));
      if (problems.length > 0) {
        throw new AppError(
          422,
          'course-incomplete',
          'This course can’t be published yet.',
          problems,
        );
      }
    }
    await db
      .update(courses)
      .set({
        status: rule.to,
        ...(transition === 'publish'
          ? { publishedAt: sql`coalesce(${courses.publishedAt}, now())` }
          : {}),
      })
      .where(eq(courses.id, courseId));
    await recordAudit(db, actor, {
      action: `course.${transition === 'publish' ? 'published' : `${transition}d`}`,
      entityType: 'course',
      entityId: courseId,
    });
    return getAdminCourse(db, courseId);
  });
}

// ---------------------------------------------------------------------------
// Curriculum
// ---------------------------------------------------------------------------

export async function addModule(
  database: Database,
  actor: Actor,
  courseId: string,
  input: ItemInput,
) {
  return database.transaction(async ({ db }) => {
    const position = await nextPosition(db, 'module', courseId);
    const [created] = await db
      .insert(modules)
      .values({ ...input, courseId, position })
      .returning({ id: modules.id });
    await recordAudit(db, actor, {
      action: 'module.created',
      entityType: 'module',
      entityId: created?.id ?? '',
      metadata: { courseId },
    });
    return getAdminCourse(db, courseId);
  });
}

export async function addTopic(
  database: Database,
  actor: Actor,
  moduleId: string,
  input: ItemInput,
) {
  return database.transaction(async ({ db }) => {
    const position = await nextPosition(db, 'topic', moduleId);
    const [created] = await db
      .insert(topics)
      .values({ ...input, moduleId, position })
      .returning({ id: topics.id });
    const courseId = await courseIdOf(db, 'module', moduleId);
    await recordAudit(db, actor, {
      action: 'topic.created',
      entityType: 'topic',
      entityId: created?.id ?? '',
      metadata: { courseId },
    });
    return getAdminCourse(db, courseId);
  });
}

/** Inserts a resource at the end of a live topic; used when an upload completes. */
export async function insertResource(
  db: Db,
  topicId: string,
  values: ResourceInput & { fileObjectId: string; kind: ResourceKind },
) {
  const position = await nextPosition(db, 'resource', topicId);
  const [created] = await db
    .insert(learningResources)
    .values({ ...values, topicId, position })
    .returning({ id: learningResources.id });
  if (created === undefined) throw new Error('insert failed');
  return created.id;
}

const ITEM_TABLE = { module: modules, topic: topics, resource: learningResources } as const;

export async function updateItem(
  database: Database,
  actor: Actor,
  kind: ItemKind,
  id: string,
  input: ItemInput | ResourceInput,
) {
  return database.transaction(async ({ db }) => {
    const table = ITEM_TABLE[kind];
    const [updated] = await db
      .update(table)
      .set(input)
      .where(and(eq(table.id, id), isNull(table.archivedAt)))
      .returning({ id: table.id });
    if (updated === undefined) throw NOT_FOUND;
    const courseId = await courseIdOf(db, kind, id);
    await recordAudit(db, actor, {
      action: `${kind}.updated`,
      entityType: kind,
      entityId: id,
      metadata: { courseId },
    });
    return getAdminCourse(db, courseId);
  });
}

export async function moveCurriculumItem(
  database: Database,
  actor: Actor,
  kind: ItemKind,
  id: string,
  direction: 'up' | 'down',
) {
  return database.transaction(async ({ db }) => {
    const moved = await moveItem(db, kind, id, direction);
    const courseId = await courseIdOf(db, kind, id);
    if (moved) {
      await recordAudit(db, actor, {
        action: `${kind}.moved`,
        entityType: kind,
        entityId: id,
        metadata: { courseId, direction },
      });
    }
    return getAdminCourse(db, courseId);
  });
}

/** Removes an item from the course. It is archived, never deleted (D-26). */
export async function archiveCurriculumItem(
  database: Database,
  actor: Actor,
  kind: ItemKind,
  id: string,
) {
  return database.transaction(async ({ db }) => {
    await archiveItem(db, kind, id);
    const courseId = await courseIdOf(db, kind, id);
    await recordAudit(db, actor, {
      action: `${kind}.archived`,
      entityType: kind,
      entityId: id,
      metadata: { courseId },
    });
    return getAdminCourse(db, courseId);
  });
}
