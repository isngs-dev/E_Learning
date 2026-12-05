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
import { RequireRole } from './RequireRole.tsx';
import { Shell, type NavItem } from './Shell.tsx';

const ADMIN_NAV: readonly NavItem[] = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: ChartBarIcon },
  { to: '/admin/courses', label: 'Courses', icon: BooksIcon },
  { to: '/admin/grading', label: 'Grading', icon: ExamIcon },
  { to: '/admin/enrolments', label: 'Enrolments', icon: ClipboardTextIcon },
  { to: '/admin/batches', label: 'Batches', icon: UsersFourIcon },
  { to: '/admin/users', label: 'Users', icon: UsersIcon },
  { to: '/admin/system-status', label: 'System status', icon: PulseIcon },
  { to: '/admin/account', label: 'Account', icon: UserCircleIcon },
];

export function AdminShell() {
  return (
    <RequireRole role="ADMIN">
      {(user) => <Shell user={user} nav={ADMIN_NAV} layout="sidebar" home="/admin/dashboard" />}
    </RequireRole>
  );
}
