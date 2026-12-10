import { PageSkeleton } from '@greenscape/ui/components/skeletons';

// Per section, never on the dashboard: a loading fallback is only swapped out by JavaScript, and clocking in must work without it.
export default function Loading() {
  return <PageSkeleton />;
}
