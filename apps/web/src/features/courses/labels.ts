import type { CourseStatus, FileStatus, ResourceKind } from '@elearning/contracts';
import type { StatusTone } from '../../design-system/components/StatusLabel.tsx';

export const COURSE_STATUS: Record<CourseStatus, { label: string; tone: StatusTone }> = {
  DRAFT: { label: 'Draft', tone: 'info' },
  PUBLISHED: { label: 'Published', tone: 'success' },
  DEACTIVATED: { label: 'Deactivated', tone: 'neutral' },
};

export const FILE_STATUS: Record<FileStatus, { label: string; tone: StatusTone }> = {
  QUARANTINED: { label: 'Checking', tone: 'warning' },
  AVAILABLE: { label: 'Ready', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};

export const KIND_LABELS: Record<ResourceKind, string> = {
  VIDEO: 'Video',
  PDF: 'PDF',
  DOCUMENT: 'Document',
};

const sizeFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function formatBytes(bytes: number): string {
  const units = ['bytes', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${sizeFormat.format(value)} ${units[unit] ?? 'bytes'}`;
}
