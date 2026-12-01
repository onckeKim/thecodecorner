import { PROJECT_STATE_LABEL, PROJECT_STATE_TONE, type ProjectState } from "@/lib/projects/state";

const TONE_STYLE = {
  neutral: undefined,
  info: { color: "var(--accent)", background: "var(--accent-soft)", borderColor: "transparent" },
  success: { color: "var(--success)", background: "var(--success-soft)", borderColor: "transparent" },
  warning: { color: "var(--warn)", background: "var(--warn-soft)", borderColor: "transparent" },
  error: { color: "var(--error)", background: "var(--error-soft)", borderColor: "transparent" },
} as const;

/** Status tag for a project (label + colour come from the central project state). */
export function ProjectStatusBadge({ state, closed = false }: { state: ProjectState; closed?: boolean }) {
  const label = closed ? `${PROJECT_STATE_LABEL[state]} · no submissions left` : PROJECT_STATE_LABEL[state];
  return (
    <span className="tag" style={TONE_STYLE[PROJECT_STATE_TONE[state]]}>
      {state === "passed" && "✓ "}
      {label}
    </span>
  );
}
