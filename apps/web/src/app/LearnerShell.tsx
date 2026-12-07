import { BellIcon, BooksIcon, CompassIcon, UserCircleIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { notificationsQuery } from '../features/learning/api.ts';
import { RequireRole } from './RequireRole.tsx';
import { Shell, type NavItem } from './Shell.tsx';

function learnerNav(unread: number): readonly NavItem[] {
  return [
    { to: '/learner/courses', label: 'My courses', icon: BooksIcon },
    { to: '/learner/catalogue', label: 'Browse courses', icon: CompassIcon },
    { to: '/learner/notifications', label: 'Notifications', icon: BellIcon, count: unread },
    { to: '/learner/account', label: 'Account', icon: UserCircleIcon },
  ];
}

function LearnerLayout({ user }: { user: Parameters<typeof Shell>[0]['user'] }) {
  const notifications = useQuery(notificationsQuery());
  return (
    <Shell
      user={user}
      nav={learnerNav(notifications.data?.unread ?? 0)}
      layout="top"
      home="/learner/courses"
    />
  );
}

export function LearnerShell() {
  return <RequireRole role="LEARNER">{(user) => <LearnerLayout user={user} />}</RequireRole>;
}
