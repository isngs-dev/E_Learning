import type { Strength } from '@elearning/contracts';
import type { StatusTone } from '../../design-system/components/StatusLabel.tsx';

/** Figures that may be missing show a dash, with the reason for screen readers. */
export const orDash = (value: string | null, suffix = '%') =>
  value === null ? '—' : `${value}${suffix}`;

export const pointsText = (change: string | null) => (change === null ? '—' : `${change} points`);

export const STRENGTH: Record<Strength, { label: string; tone: StatusTone }> = {
  STRONG: { label: 'Strong', tone: 'success' },
  WEAK: { label: 'Weak', tone: 'danger' },
};

export function metText(met: boolean | null): { label: string; tone: StatusTone } {
  if (met === null) return { label: 'Not measured yet', tone: 'neutral' };
  return met ? { label: 'Met', tone: 'success' } : { label: 'Not met', tone: 'danger' };
}
