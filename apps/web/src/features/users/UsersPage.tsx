import {
  RoleSchema,
  UserListQuerySchema,
  UserStatusSchema,
  type UserSummary,
} from '@elearning/contracts';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ActionMenu, type MenuAction } from '../../design-system/components/ActionMenu.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { Pagination } from '../../design-system/components/Pagination.tsx';
import { Select } from '../../design-system/components/Select.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { useCurrentUser } from '../auth/current-user.ts';
import { runUserAction, USERS_KEY, usersQuery, type UserAction } from './api.ts';
import { InviteUserDialog } from './InviteUserDialog.tsx';
import { ROLE_LABELS, STATUS_LABELS } from './labels.ts';
import styles from '../../design-system/components/ListPage.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const ROLE_FILTERS = [
  { id: 'all', label: 'All roles' },
  ...RoleSchema.options.map((role) => ({ id: role, label: ROLE_LABELS[role] })),
] as const;
const STATUS_FILTERS = [
  { id: 'all', label: 'All statuses' },
  ...UserStatusSchema.options.map((status) => ({ id: status, label: STATUS_LABELS[status].label })),
] as const;

type SortField = 'name' | 'lastSignInAt' | 'createdAt';

const SUCCESS_MESSAGES: Record<UserAction, (user: UserSummary) => string> = {
  deactivate: (u) => `${u.name} has been deactivated and signed out.`,
  reactivate: (u) =>
    u.status === 'ACTIVE'
      ? `${u.name} has been reactivated and can sign in again.`
      : `${u.name} has been reactivated. They still need to set a password from their invitation.`,
  'resend-invitation': (u) => `A new invitation has been sent to ${u.email}.`,
};

export function UsersPage() {
  const currentUser = useCurrentUser();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  // Invalid or tampered URL parameters fall back to the defaults.
  const parsedQuery = UserListQuerySchema.safeParse(Object.fromEntries(searchParams));
  const query = parsedQuery.success ? parsedQuery.data : UserListQuerySchema.parse({});
  const users = useQuery(usersQuery(query));

  const [searchText, setSearchText] = useState(query.search ?? '');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirming, setConfirming] = useState<UserSummary | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  function updateQuery(changes: Record<string, string | undefined>, resetPage = true) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined || value === '' || value === 'all') next.delete(key);
        else next.set(key, value);
      }
      if (resetPage) next.delete('page');
      return next;
    });
  }

  // Search as the Admin types, without a request per keystroke.
  useEffect(() => {
    if (searchText.trim() === (query.search ?? '')) return;
    const timer = setTimeout(() => {
      updateQuery({ search: searchText.trim() });
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  });

  const action = useMutation({
    mutationFn: ({ user, kind }: { user: UserSummary; kind: UserAction }) =>
      runUserAction(user.id, kind),
    onSuccess: (updated, { kind }) => {
      setNotice({ tone: 'success', text: SUCCESS_MESSAGES[kind](updated) });
      setConfirming(null);
      void queryClient.invalidateQueries({ queryKey: USERS_KEY });
    },
    onError: (error) => {
      setNotice({ tone: 'danger', text: error.message });
      setConfirming(null);
    },
  });

  function actionsFor(user: UserSummary): MenuAction[] {
    const run = (kind: UserAction) => () => {
      setNotice(null);
      action.mutate({ user, kind });
    };
    const actions: MenuAction[] = [];
    if (user.status === 'INVITED') {
      actions.push({
        id: 'resend',
        label: 'Resend invitation',
        onAction: run('resend-invitation'),
      });
    }
    if (user.status === 'DEACTIVATED') {
      actions.push({ id: 'reactivate', label: 'Reactivate', onAction: run('reactivate') });
    } else if (user.id !== currentUser.id) {
      actions.push({
        id: 'deactivate',
        label: 'Deactivate',
        tone: 'danger',
        onAction: () => {
          setNotice(null);
          setConfirming(user);
        },
      });
    }
    return actions;
  }

  function sortHeader(field: SortField, label: string) {
    const active = query.sort === field;
    const ascending = query.direction === 'asc';
    return (
      <th scope="col" aria-sort={active ? (ascending ? 'ascending' : 'descending') : undefined}>
        <button
          type="button"
          className={styles.sortButton}
          onClick={() => {
            updateQuery({ sort: field, direction: active && ascending ? 'desc' : 'asc' });
          }}
        >
          {label}
          {active &&
            (ascending ? (
              <ArrowUpIcon aria-hidden="true" size={14} weight="bold" />
            ) : (
              <ArrowDownIcon aria-hidden="true" size={14} weight="bold" />
            ))}
        </button>
      </th>
    );
  }

  const hasFilters =
    query.search !== undefined || query.role !== undefined || query.status !== undefined;
  const data = users.data;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Users"
        description="Invite Admins and User/Learners, and control who can sign in."
        actions={
          <Button
            onPress={() => {
              setNotice(null);
              setInviteOpen(true);
            }}
          >
            <PlusIcon aria-hidden="true" size={18} weight="bold" />
            Invite user
          </Button>
        }
      />

      {notice !== null && <Banner tone={notice.tone}>{notice.text}</Banner>}

      <search className={styles.filters} aria-label="Filter users">
        <TextField
          label="Search"
          description="Name or email address"
          type="search"
          value={searchText}
          onChange={setSearchText}
        />
        <Select
          label="Role"
          options={ROLE_FILTERS}
          value={query.role ?? 'all'}
          onChange={(role) => {
            updateQuery({ role: role ?? undefined });
          }}
        />
        <Select
          label="Status"
          options={STATUS_FILTERS}
          value={query.status ?? 'all'}
          onChange={(status) => {
            updateQuery({ status: status ?? undefined });
          }}
        />
      </search>

      {users.isError && (
        <Banner
          tone="danger"
          title="Users could not be loaded"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void users.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {users.error.message}
        </Banner>
      )}

      {users.isPending && (
        <p role="status" className={styles.loading}>
          Loading users…
        </p>
      )}

      {data?.items.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>
            {hasFilters ? 'No users match these filters' : 'No users yet'}
          </p>
          {hasFilters && (
            <Button
              variant="secondary"
              onPress={() => {
                setSearchText('');
                updateQuery({ search: undefined, role: undefined, status: undefined });
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
      )}

      {data !== undefined && data.items.length > 0 && (
        <>
          <div
            className={styles.tableWrap}
            role="region"
            aria-labelledby="users-caption"
            tabIndex={0}
            aria-busy={users.isFetching}
          >
            <table className={styles.table}>
              <caption id="users-caption" className="visually-hidden">
                Users
              </caption>
              <thead>
                <tr>
                  {sortHeader('name', 'Name')}
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  {sortHeader('lastSignInAt', 'Last signed in')}
                  {sortHeader('createdAt', 'Added')}
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((user) => {
                  const actions = actionsFor(user);
                  const status = STATUS_LABELS[user.status];
                  return (
                    <tr key={user.id}>
                      <td>
                        <span className={styles.name}>
                          {user.name}
                          {user.id === currentUser.id && <span className={styles.you}> (you)</span>}
                        </span>
                        <span className={styles.email}>{user.email}</span>
                      </td>
                      <td>{ROLE_LABELS[user.role]}</td>
                      <td>
                        <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
                      </td>
                      <td className={styles.date}>
                        {user.lastSignInAt === null
                          ? 'Never'
                          : dateFormat.format(new Date(user.lastSignInAt))}
                      </td>
                      <td className={styles.date}>{dateFormat.format(new Date(user.createdAt))}</td>
                      <td className={styles.actionsCell}>
                        {actions.length > 0 && (
                          <ActionMenu label={`Actions for ${user.name}`} actions={actions} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            noun="users"
            onPageChange={(page) => {
              updateQuery({ page: String(page) }, false);
            }}
          />
        </>
      )}

      <InviteUserDialog
        isOpen={inviteOpen}
        onOpenChange={setInviteOpen}
        onInvited={(user) => {
          setNotice({ tone: 'success', text: `Invitation sent to ${user.email}.` });
          void queryClient.invalidateQueries({ queryKey: USERS_KEY });
        }}
      />

      <Dialog
        role="alertdialog"
        title={confirming === null ? 'Deactivate user' : `Deactivate ${confirming.name}?`}
        isOpen={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      >
        <p className={styles.dialogText}>
          They will be signed out immediately and will not be able to sign in. Their records are
          kept, and you can reactivate the account later.
        </p>
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={action.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            isPending={action.isPending}
            onPress={() => {
              if (confirming !== null) action.mutate({ user: confirming, kind: 'deactivate' });
            }}
          >
            {action.isPending ? 'Deactivating…' : 'Deactivate'}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}
