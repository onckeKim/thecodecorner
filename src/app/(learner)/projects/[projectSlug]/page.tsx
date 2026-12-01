import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Breadcrumbs } from "@/components/curriculum/breadcrumbs";
import { LessonContent } from "@/components/curriculum/lesson-content";
import { ResourceList } from "@/components/curriculum/resource-list";
import { ProjectStatusBadge } from "@/components/projects/project-status-badge";
import { ProjectWorkspace } from "@/components/projects/project-workspace";
import { ReflectionForm } from "@/components/projects/reflection-form";
import { StartProjectForm } from "@/components/projects/start-project-form";
import { SubmissionHistory } from "@/components/projects/submission-history";
import { Callout } from "@/components/ui/callout";
import { formatBytes } from "@/lib/projects/files";
import { primaryAction } from "@/lib/projects/state";
import { routes } from "@/lib/routes";
import { pluralise } from "@/lib/utils";
import { requireOnboardedViewer } from "@/server/auth/session";
import { getProjectDetail, PROJECT_TYPE_LABELS } from "@/server/projects/service";

type Props = { params: Promise<{ projectSlug: string }>; searchParams: Promise<{ submitted?: string }> };

const LEVEL = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { projectSlug } = await params;
  const viewer = await requireOnboardedViewer();
  const p = /^[a-z0-9-]{1,100}$/.test(projectSlug) ? await getProjectDetail(viewer, projectSlug) : null;
  return { title: p?.title ?? "Project" };
}

/**
 * Project page. The slug is validated and resolved on the server; access (enrolment,
 * prerequisites, publication) comes from the same progress service as lessons, and every
 * write is re-checked by the database workflow functions.
 */
export default async function ProjectPage({ params, searchParams }: Props) {
  const [{ projectSlug }, { submitted }] = await Promise.all([params, searchParams]);
  if (!/^[a-z0-9-]{1,100}$/.test(projectSlug)) notFound();
  const viewer = await requireOnboardedViewer();
  const p = await getProjectDetail(viewer, projectSlug);
  if (!p) notFound();

  const s = p.status;
  const draft = s.draft ? p.submissions.find((x) => x.id === s.draft!.id) : undefined;
  const history = p.submissions.filter((x) => x.submissionNumber !== null);
  const passedVersion = history.find((x) => x.status === "passed");
  const action = primaryAction(s);
  const sections = [...new Set(p.requirements.map((r) => r.section))];
  const justSubmitted = submitted && /^\d+$/.test(submitted) ? Number(submitted) : null;
  const totalPoints = p.rubric.reduce((n, c) => n + c.maxPoints, 0);

  const facts = [
    PROJECT_TYPE_LABELS[p.type],
    p.level && LEVEL[p.level],
    p.estimatedHours && (p.estimatedHoursMax ? `≈ ${p.estimatedHours}–${p.estimatedHoursMax} hours (estimate)` : `≈ ${pluralise(p.estimatedHours, "hour")} (estimate)`),
    p.datasetVersion && `Dataset ${p.datasetVersion}`,
  ].filter(Boolean) as string[];

  return (
    <div className="site-container max-w-4xl py-10" data-topic={p.type === "power_bi" ? "powerbi" : p.type}>
      <Breadcrumbs items={[{ label: "Projects", href: routes.projects }, ...(p.location ? [{ label: p.location.courseTitle, href: p.location.href }] : []), { label: p.title }]} />

      <header className="mb-8 grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="tag tag--topic">Practical project</span>
          <span className="tag">{p.required ? "Required" : "Optional"}</span>
          <ProjectStatusBadge state={s.state} closed={s.closed} />
        </div>
        <div>
          <p className="m-0 font-code text-xs text-subtle">{facts.join(" · ")}</p>
          <h1 className="mt-2 text-[clamp(1.9rem,1.3rem+2.4vw,2.75rem)]">{p.title}</h1>
          {p.summary && <p className="mt-3 text-lg text-muted">{p.summary}</p>}
        </div>
      </header>

      {justSubmitted && s.latest?.submissionNumber === justSubmitted && (
        <Callout variant="success" title={`Submission #${justSubmitted} received.`} role="status" className="mb-8">
          A reviewer will assess it against the rubric below. Your files and answers for this version are now locked. The outcome and feedback will appear on this page.
        </Callout>
      )}

      <section id="status" aria-labelledby="status-heading" className="card mb-10 grid gap-4">
        <h2 id="status-heading" className="m-0 text-xl">Your progress</h2>
        <StatusMessage state={s.state} closed={s.closed} lockedReason={p.lockedReason} passMark={p.passMark} />
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 font-code text-xs text-subtle">
          <li>Pass mark {p.passMark}%</li>
          <li>{p.maxSubmissions === null ? "Unlimited submissions" : `${s.submissionsUsed} of ${pluralise(p.maxSubmissions, "submission")} used`}</li>
          {p.required && p.location && <li>Passing completes the “{p.location.courseTitle}” project lesson</li>}
        </ul>
        <div className="flex flex-wrap gap-3">
          {s.state === "locked" && p.location && <Link className="btn btn--ghost" href={routes.learnPath(p.location.pathSlug)}>Go to the roadmap</Link>}
          {s.canWork && !draft && action && action.kind !== "view" && (
            <StartProjectForm projectId={p.id} projectSlug={p.slug} label={action.label} />
          )}
          {draft && <a className="btn btn--primary" href="#workspace">Continue your draft</a>}
          {p.location && s.state !== "locked" && <Link className="btn btn--ghost" href={p.location.href}>Open the project lesson</Link>}
        </div>
      </section>

      <div className="grid gap-12">
        <section aria-labelledby="brief-heading">
          <h2 id="brief-heading" className="sr-only">Project brief</h2>
          <LessonContent content={p.brief} />
        </section>

        {p.objectives.length > 0 && (
          <section aria-labelledby="objectives-heading">
            <h2 id="objectives-heading" className="mb-3 text-xl">What you’ll practise</h2>
            <ul className="m-0 grid gap-1 pl-5">{p.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
          </section>
        )}

        <section aria-labelledby="requirements-heading" className="grid gap-6">
          <h2 id="requirements-heading" className="m-0 text-xl">Requirements</h2>
          {sections.map((section) => (
            <div key={section}>
              <h3 className="mb-2 text-lg">{section}</h3>
              <ul className="m-0 grid list-none gap-2 p-0">
                {p.requirements.filter((r) => r.section === section).map((r) => (
                  <li key={r.id} className="card p-4">
                    <span className="font-medium text-ink">{r.title}</span>
                    {!r.required && <span className="tag ml-2">Optional</span>}
                    {r.description && <span className="mt-1 block text-sm text-muted">{r.description}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section aria-labelledby="data-heading" className="grid gap-4">
          <h2 id="data-heading" className="m-0 text-xl">Data</h2>
          {s.state === "locked" ? (
            <p className="m-0 text-muted">The data files become available when this project unlocks.</p>
          ) : (
            <ResourceList resources={p.resources} title="Download the project files" />
          )}
          <p className="m-0 text-sm text-subtle">All project data is synthetic: the companies, branches, customers and products are fictional.</p>
          {p.dictionary.length > 0 && (
            <details className="card p-4">
              <summary className="cursor-pointer font-medium">Data dictionary ({p.dictionary.length} columns)</summary>
              <div className="table-wrap mt-4">
                <table className="data">
                  <caption className="sr-only">Columns in the project data</caption>
                  <thead><tr><th scope="col">File</th><th scope="col">Column</th><th scope="col">Type</th><th scope="col">Description</th></tr></thead>
                  <tbody>
                    {p.dictionary.map((d) => (
                      <tr key={`${d.file}.${d.column}`}>
                        <td className="font-code text-xs">{d.file}</td>
                        <th scope="row" className="font-code text-xs">{d.column}</th>
                        <td className="text-sm">{d.type}</td>
                        <td className="text-sm text-muted">{d.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </section>

        <section aria-labelledby="deliverables-heading" className="grid gap-4">
          <h2 id="deliverables-heading" className="m-0 text-xl">What to submit</h2>
          <ul className="m-0 grid list-none gap-2 p-0">
            {p.deliverables.map((d) => (
              <li key={d.id} className="card p-4">
                <span className="font-medium text-ink">{d.title}</span> <span className="tag ml-1">{d.required ? "Required" : "Optional"}</span>
                {d.description && <span className="mt-1 block text-sm text-muted">{d.description}</span>}
                <span className="mt-1 block font-code text-xs text-subtle">
                  {d.extensions.map((e) => `.${e}`).join(", ")} · max {formatBytes(d.maxSizeBytes)}{d.maxFiles > 1 ? ` each · up to ${d.maxFiles} files` : ""}
                </span>
              </li>
            ))}
            <li className="card p-4">
              <span className="font-medium text-ink">{p.recommendations ? "Management findings" : "Insight summary"}</span> <span className="tag ml-1">{p.insightRequired ? "Required" : "Optional"}</span>
              {p.insightPrompt && <span className="mt-1 block text-sm text-muted">{p.insightPrompt}</span>}
            </li>
            {p.recommendations && (
              <li className="card p-4">
                <span className="font-medium text-ink">Recommendations</span> <span className="tag ml-1">{p.recommendations.required ? "Required" : "Optional"}</span>
                {p.recommendations.prompt && <span className="mt-1 block text-sm text-muted">{p.recommendations.prompt}</span>}
              </li>
            )}
            {p.declarationText && (
              <li className="card p-4">
                <span className="font-medium text-ink">Declaration</span> <span className="tag ml-1">Required</span>
                <span className="mt-1 block text-sm text-muted">When you submit, you confirm: “{p.declarationText}”</span>
              </li>
            )}
          </ul>
        </section>

        <section aria-labelledby="rubric-heading" className="grid gap-4">
          <h2 id="rubric-heading" className="m-0 text-xl">How it’s assessed</h2>
          <p className="m-0 text-muted">
            A reviewer scores your submission against this rubric. Your score is the points awarded out of {totalPoints}, and you pass at {p.passMark}% or more.
            If something needs fixing, the reviewer will request changes and you can resubmit.
          </p>
          <div className="table-wrap">
            <table className="data">
              <caption className="sr-only">Assessment rubric</caption>
              <thead><tr><th scope="col">Criterion</th><th scope="col">What reviewers look for</th><th scope="col">Points</th></tr></thead>
              <tbody>
                {p.rubric.map((c) => (
                  <tr key={c.id}>
                    <th scope="row" className="font-medium">{c.title}</th>
                    <td className="text-sm text-muted">{c.description}{c.minPoints != null && ` (minimum ${c.minPoints} to pass)`}</td>
                    <td className="font-code">{c.maxPoints}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {p.criticalRequirements.length > 0 && (
            <div className="grid gap-2">
              <h3 className="m-0 text-lg">Critical requirements</h3>
              <p className="m-0 text-sm text-muted">
                A submission can only pass if the reviewer confirms every one of these, whatever the total score.
              </p>
              <ul className="m-0 grid list-none gap-2 p-0">
                {p.criticalRequirements.map((c) => (
                  <li key={c.id} className="card p-4">
                    <span className="font-medium text-ink">{c.title}</span>
                    {c.description && <span className="mt-1 block text-sm text-muted">{c.description}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {draft && (
          <section id="workspace" aria-labelledby="workspace-heading" className="grid gap-4 scroll-mt-24">
            <h2 id="workspace-heading" className="m-0 text-xl">{history.length ? `Your resubmission (#${history.length + 1})` : "Your submission"}</h2>
            <ProjectWorkspace
              projectSlug={p.slug}
              submissionId={draft.id}
              isResubmission={history.length > 0}
              deliverables={p.deliverables}
              files={draft.files}
              notes={draft.notes ?? ""}
              insightSummary={draft.insightSummary ?? ""}
              insight={{ prompt: p.insightPrompt, required: p.insightRequired, minChars: p.insightMinChars }}
              recommendations={p.recommendations ? { ...p.recommendations, value: draft.recommendations ?? "" } : null}
              declarationText={p.declarationText}
            />
          </section>
        )}

        {passedVersion && (
          <section aria-labelledby="reflection-heading" className="card grid gap-3">
            <h2 id="reflection-heading" className="m-0 text-xl">Reflect on your project</h2>
            <ReflectionForm submissionId={passedVersion.id} projectSlug={p.slug} initial={passedVersion.reflection ?? ""} />
            {p.portfolioEligible && <p className="m-0 text-xs text-subtle">This project is portfolio-ready. Portfolio sharing arrives in a later phase; nothing is public.</p>}
          </section>
        )}

        <SubmissionHistory history={history} />
      </div>
    </div>
  );
}

function StatusMessage({ state, closed, lockedReason, passMark }: { state: string; closed: boolean; lockedReason: string | null; passMark: number }) {
  if (closed) return <p className="m-0">You’ve used all your submissions for this project without passing. Review the feedback below, and contact support if you need another attempt.</p>;
  switch (state) {
    case "locked":
      return <p className="m-0">🔒 {lockedReason ?? "This project is locked."}</p>;
    case "available":
      return <p className="m-0">Read the brief, download the data and build your solution. When you’re ready, start a submission to upload your files.</p>;
    case "draft":
      return <p className="m-0">You have a draft in progress. Upload your files and submit when you’re ready. Nothing is sent to a reviewer until you submit.</p>;
    case "submitted":
      return <p className="m-0">Your submission is waiting for a reviewer. You can’t change it while it’s being reviewed.</p>;
    case "under_review":
      return <p className="m-0">A reviewer is assessing your submission.</p>;
    case "changes_requested":
      return <p className="m-0">The reviewer has requested changes. Read the feedback below, update your work and resubmit.</p>;
    case "not_passed":
      return <p className="m-0">This submission didn’t reach the pass mark of {passMark}%. Read the feedback below, then start a new submission.</p>;
    case "passed":
      return <p className="m-0" style={{ color: "var(--success)" }}><b>✓ You passed this project.</b></p>;
    default:
      return null;
  }
}
