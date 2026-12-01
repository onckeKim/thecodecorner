import type { Metadata } from "next";
import Link from "next/link";

import { ContinueLearning } from "@/components/dashboard/continue-learning";
import { PathSummary } from "@/components/dashboard/path-summary";
import { RewardsCard } from "@/components/dashboard/rewards-card";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { RoadmapSummary } from "@/components/dashboard/roadmap-summary";
import { UpNext } from "@/components/dashboard/up-next";
import { WeeklyTarget } from "@/components/dashboard/weekly-target";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { NotConfigured } from "@/components/ui/not-configured";
import { isSupabaseConfigured } from "@/lib/env";
import { routes } from "@/lib/routes";
import { requireOnboardedViewer } from "@/server/auth/session";
import { getDashboardData } from "@/server/dashboard/service";

export const metadata: Metadata = { title: "Dashboard" };

type Props = { searchParams: Promise<{ welcome?: string }> };

const MISSING_ENROLMENT: Record<string, { title: string; body: string }> = {
  withdrawn: { title: "You’ve left this learning path", body: "Your earlier progress is saved. Contact support if you’d like to rejoin." },
  no_default_path: { title: "No learning path is available yet", body: "There’s no published learning path to enrol you in right now. Please check back soon." },
  recovery_failed: { title: "We couldn’t load your learning path", body: "Something went wrong while restoring your enrolment. Please try again in a moment." },
  not_onboarded: { title: "You’re not enrolled in a learning path", body: "Choose a learning path to start tracking your progress." },
};

export default async function DashboardPage({ searchParams }: Props) {
  // The learner comes from the server session only; nothing in the URL selects a user.
  const viewer = await requireOnboardedViewer();
  const { welcome } = await searchParams;
  if (!isSupabaseConfigured()) return <div className="site-container py-12"><NotConfigured /></div>;

  const data = await getDashboardData(viewer);
  const firstName = viewer.firstName?.trim() || viewer.displayName.split(" ")[0] || "there";

  if (data.kind !== "ok") {
    const missing = data.kind === "no_enrolment" ? MISSING_ENROLMENT[data.reason] : null;
    return (
      <div className="site-container py-12">
        <header className="section-head mb-8">
          <span className="eyebrow">Dashboard</span>
          <h1 className="text-[clamp(1.9rem,1.3rem+2.4vw,2.75rem)]">Welcome, {firstName}</h1>
        </header>
        {data.kind === "no_curriculum" ? (
          <EmptyState
            title="Your course content is on its way"
            description={`${data.pathTitle ?? "Your learning path"} doesn’t have any published lessons yet. We’ll show your first lesson here as soon as it’s ready.`}
            action={<Link className="btn btn--ghost" href={routes.paths}>Browse learning paths</Link>}
          />
        ) : (
          <EmptyState
            title={missing!.title}
            description={missing!.body}
            action={
              data.reason === "recovery_failed" ? (
                <Link className="btn btn--primary" href={routes.dashboard}>Try again</Link>
              ) : (
                <Link className="btn btn--primary" href={routes.paths}>Browse learning paths</Link>
              )
            }
          />
        )}
      </div>
    );
  }

  const { path, progress } = data;
  const hasStarted = progress.completedLessons > 0 || progress.current?.reason === "resume" || data.activity.some((a) => a.kind !== "enrolled");
  return (
    <div className="site-container py-12">
      <header className="section-head mb-8">
        <span className="eyebrow">Dashboard</span>
        <h1 className="text-[clamp(1.9rem,1.3rem+2.4vw,2.75rem)]">
          {welcome ? `Welcome, ${firstName}!` : hasStarted ? `Welcome back, ${firstName}` : `Welcome, ${firstName}`}
        </h1>
        <p>{data.message}</p>
      </header>

      {welcome && (
        <Callout variant="success" title="You’re all set." className="mb-8" role="status">
          You’re enrolled in the {path.title} path. Your first lesson is ready below.
        </Callout>
      )}
      {data.recovered && !welcome && (
        <Callout variant="hint" className="mb-8" role="status">
          We restored your {path.title} enrolment. Your progress is unchanged.
        </Callout>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        <ContinueLearning path={path} progress={progress} />
        <PathSummary path={path} progress={progress} enrolment={data.enrolment} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        <RoadmapSummary path={path} progress={progress} />
        <div className="grid content-start gap-6">
          <WeeklyTarget weekly={data.weekly} label={data.weeklyLabel} />
          {data.rewards && <RewardsCard rewards={data.rewards} latest={data.latestAchievement} />}
          <UpNext path={path} progress={progress} />
          <RecentActivity items={data.activity} pathSlug={path.slug} />
          {(data.goal || data.level) && (
            <section aria-label="Your learning plan" className="card grid gap-2 text-sm">
              {data.goal && <p><span className="text-muted">Goal: </span><b>{data.goal}</b></p>}
              {data.level && <p><span className="text-muted">Starting level: </span><b>{data.level}</b></p>}
              <Link className="link" href={routes.profile}>Edit preferences</Link>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
