import {
  BooksIcon,
  ChartBarIcon,
  ClipboardTextIcon,
  ExamIcon,
  PulseIcon,
  UserCircleIcon,
  UsersFourIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { TwoFactorSetup } from '../features/account/TwoFactorSetup.tsx';
import { RequireRole } from './RequireRole.tsx';
import { Shell, type NavItem } from './Shell.tsx';

const ADMIN_NAV: readonly NavItem[] = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: ChartBarIcon, group: 'Overview' },
  { to: '/admin/courses', label: 'Courses', icon: BooksIcon, group: 'Learning' },
  { to: '/admin/grading', label: 'Grading', icon: ExamIcon, group: 'Learning' },
  { to: '/admin/enrolments', label: 'Enrolments', icon: ClipboardTextIcon, group: 'People' },
  { to: '/admin/batches', label: 'Batches', icon: UsersFourIcon, group: 'People' },
  { to: '/admin/users', label: 'Users', icon: UsersIcon, group: 'People' },
  { to: '/admin/system-status', label: 'System status', icon: PulseIcon, group: 'Settings' },
  { to: '/admin/account', label: 'Account', icon: UserCircleIcon, group: 'Settings' },
];

/** "Not now" lasts for this browser tab, so the offer returns at the next sign-in. */
const SKIPPED_KEY = 'el.two-step-skipped';

export function AdminShell() {
  const [skipped, setSkipped] = useState(() => sessionStorage.getItem(SKIPPED_KEY) !== null);
  const skip = () => {
    sessionStorage.setItem(SKIPPED_KEY, '1');
    setSkipped(true);
  };
  return (
    <RequireRole role="ADMIN">
      {(user) =>
        user.mfaSetupRequired ? (
          // D-35: nothing else is reachable until the authenticator app is set up.
          <Shell user={user} nav={[]} layout="top" home="/admin/dashboard">
            <TwoFactorSetup />
          </Shell>
        ) : !user.twoFactorEnabled && !skipped ? (
          <Shell user={user} nav={[]} layout="top" home="/admin/dashboard">
            <TwoFactorSetup onSkip={skip} />
          </Shell>
        ) : (
          <Shell user={user} nav={ADMIN_NAV} layout="sidebar" home="/admin/dashboard" />
        )
      }
    </RequireRole>
  );
}
