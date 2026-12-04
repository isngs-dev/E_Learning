import { BooksIcon, UserCircleIcon } from '@phosphor-icons/react';
import { RequireRole } from './RequireRole.tsx';
import { Shell, type NavItem } from './Shell.tsx';

const LEARNER_NAV: readonly NavItem[] = [
  { to: '/learner/courses', label: 'My courses', icon: BooksIcon },
  { to: '/learner/account', label: 'Account', icon: UserCircleIcon },
];

export function LearnerShell() {
  return (
    <RequireRole role="LEARNER">
      {(user) => <Shell user={user} nav={LEARNER_NAV} layout="top" home="/learner/courses" />}
    </RequireRole>
  );
}
