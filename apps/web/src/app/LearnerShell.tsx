import { UserCircleIcon } from '@phosphor-icons/react';
import { RequireRole } from './RequireRole.tsx';
import { Shell, type NavItem } from './Shell.tsx';

// "My learning" joins this list when courses and enrolment exist (Sprints 2–3).
const LEARNER_NAV: readonly NavItem[] = [
  { to: '/learner/account', label: 'Account', icon: UserCircleIcon },
];

export function LearnerShell() {
  return (
    <RequireRole role="LEARNER">
      {(user) => <Shell user={user} nav={LEARNER_NAV} layout="top" home="/learner/account" />}
    </RequireRole>
  );
}
