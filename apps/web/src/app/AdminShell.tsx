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

export function AdminShell() {
  return (
    <RequireRole role="ADMIN">
      {(user) =>
        user.mfaSetupRequired ? (
          // D-35: nothing else is reachable until the authenticator app is set up.
          <Shell user={user} nav={[]} layout="top" home="/admin/dashboard">
            <TwoFactorSetup />
          </Shell>
        ) : (
          // Optional two-step sign-in is set up from Account, not offered at sign-in.
          <Shell user={user} nav={ADMIN_NAV} layout="sidebar" home="/admin/dashboard" />
        )
      }
    </RequireRole>
  );
}
