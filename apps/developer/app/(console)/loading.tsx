import { PageSkeleton } from '@greenscape/ui/components/skeletons';

// Rendered inside the console shell: the sidebar and header stay put and only the page area shows placeholders,
// with a thin progress line at the top of the window (globals.css `.route-bar`).
export default function Loading() {
  return (
    <>
      <div aria-hidden className="route-bar" />
      <PageSkeleton />
    </>
  );
}
