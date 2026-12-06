import { cn } from "@/lib/utils";

const BUILD_SHA: string | null = typeof __BUILD_SHA__ !== "undefined" ? __BUILD_SHA__ : null;

/**
 * Displays the short git commit SHA this bundle was built from, or renders
 * nothing when the commit is unknown.
 */
export function BuildStamp({ className }: { className?: string }) {
  if (!BUILD_SHA) return null;
  return (
    <span
      data-testid="build-stamp"
      title="The git commit this page was built from."
      className={cn("font-mono text-xs text-on-chrome-muted", className)}
    >
      build {BUILD_SHA}
    </span>
  );
}
