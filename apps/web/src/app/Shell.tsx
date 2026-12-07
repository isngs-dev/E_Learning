import type { CurrentUser } from '@elearning/contracts';
import { ListIcon, SignOutIcon, XIcon, type Icon } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { Banner } from '../design-system/components/Banner.tsx';
import { Button } from '../design-system/components/Button.tsx';
import { PRODUCT_NAME } from '../design-system/components/PageHeader.tsx';
import { SESSION_KEY } from '../features/auth/session.ts';
import { postJson } from '../lib/api-client.ts';
import styles from './Shell.module.css';
import { cx } from '../design-system/cx.ts';

export interface NavItem {
  to: string;
  label: string;
  icon: Icon;
  /** Unread count shown after the label; hidden when zero. */
  count?: number;
  /** Sidebar heading shown above the first item of each group. */
  group?: string;
}

export interface ShellProps {
  user: CurrentUser;
  nav: readonly NavItem[];
  /** Admin: sidebar navigation. Learner: navigation in the top bar. */
  layout: 'sidebar' | 'top';
  home: string;
  /** Shown instead of the routed page (Admin two-step set-up). */
  children?: ReactNode;
}

function SignOutButton() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signOut = useMutation({
    mutationFn: () => postJson('/api/v1/auth/sign-out'),
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(SESSION_KEY, null);
      // Forgets "Not now" for two-step sign-in, so the next Admin to sign in is asked.
      sessionStorage.clear();
      void navigate('/sign-in', { replace: true });
    },
  });
  return (
    <>
      <Button
        variant="tertiary"
        isPending={signOut.isPending}
        onPress={() => {
          signOut.mutate();
        }}
      >
        <SignOutIcon aria-hidden="true" size={18} />
        Sign out
      </Button>
      {signOut.isError && (
        <div className={cx(styles.signOutError)}>
          <Banner tone="danger">Sign-out failed. Check your connection and try again.</Banner>
        </div>
      )}
    </>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((part) => part !== '')
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

export function Shell({ user, nav, layout, home, children }: ShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const navId = useId();
  const navLinks = (
    <ul className={cx(styles.navList)}>
      {nav.map(({ to, label, icon: IconComponent, count = 0, group }, index) => (
        <li key={to}>
          {layout === 'sidebar' && group !== undefined && group !== nav[index - 1]?.group && (
            <span className={cx(styles.navGroup)} aria-hidden="true">
              {group}
            </span>
          )}
          <NavLink
            to={to}
            className={cx(styles.navLink)}
            onClick={() => {
              setMenuOpen(false);
            }}
          >
            <IconComponent aria-hidden="true" size={20} className={cx(styles.navIcon)} />
            {label}
            {count > 0 && (
              <span className={cx(styles.count)}>
                {count}
                <span className="visually-hidden"> unread</span>
              </span>
            )}
          </NavLink>
        </li>
      ))}
    </ul>
  );

  return (
    <div className={cx(styles.shell, layout === 'sidebar' && styles.layoutSidebar)}>
      <a className={cx(styles.skipLink)} href="#main">
        Skip to main content
      </a>
      <header className={cx(styles.topBar)}>
        {layout === 'sidebar' && (
          <button
            type="button"
            className={cx(styles.menuButton)}
            aria-expanded={menuOpen}
            aria-controls={navId}
            onClick={() => {
              setMenuOpen((open) => !open);
            }}
          >
            {menuOpen ? (
              <XIcon aria-hidden="true" size={22} />
            ) : (
              <ListIcon aria-hidden="true" size={22} />
            )}
            <span className="visually-hidden">Menu</span>
          </button>
        )}
        <Link to={home} className={cx(styles.wordmark)}>
          <span className={cx(styles.mark)} aria-hidden="true">
            EL
          </span>
          <span className={cx(styles.wordmarkText)}>{PRODUCT_NAME}</span>
        </Link>
        {layout === 'top' && nav.length > 0 && (
          <nav aria-label="Main" className={cx(styles.topNav)}>
            {navLinks}
          </nav>
        )}
        <div className={cx(styles.account)}>
          <span className={cx(styles.avatar)} aria-hidden="true">
            {initials(user.name)}
          </span>
          <span className={cx(styles.userName)}>{user.name}</span>
          <SignOutButton />
        </div>
      </header>
      {layout === 'sidebar' && (
        <nav id={navId} aria-label="Main" className={cx(styles.sidebar, menuOpen && styles.open)}>
          {navLinks}
        </nav>
      )}
      <main id="main" tabIndex={-1} className={cx(styles.main)}>
        <div className={cx(styles.content)}>{children ?? <Outlet />}</div>
      </main>
    </div>
  );
}
