import { PageHeader } from '../design-system/components/PageHeader.tsx';

/** Shown when rendering a route throws; reveals no technical detail. */
export function RouteError() {
  return (
    <PageHeader
      title="Something went wrong"
      description="This page could not be displayed. Reload the page to try again."
    />
  );
}
