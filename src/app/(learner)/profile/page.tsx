import type { Metadata } from "next";

import { ProfileForm } from "@/components/profile/profile-form";
import { Callout } from "@/components/ui/callout";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/utils";
import { requireOnboardedViewer } from "@/server/auth/session";
import { getLearnerPlan } from "@/server/onboarding/service";
import { getProfile } from "@/server/profile/service";
import { PreferencesForm } from "@/components/profile/preferences-form";
import { LearningRecord, type ProfilePath } from "@/components/profile/learning-record";
import { getAchievements, getCertificates } from "@/server/achievements/service";
import { getDashboardData } from "@/server/dashboard/service";
import { listProjectsForViewer } from "@/server/projects/service";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const viewer = await requireOnboardedViewer();
  const [profile, plan, dashboard, achievements, certificates, projects] = await Promise.all([
    getProfile(viewer.id),
    getLearnerPlan(viewer.id),
    getDashboardData(viewer).catch(() => null),
    getAchievements(viewer.id).catch(() => []),
    getCertificates(viewer.id).catch(() => []),
    listProjectsForViewer(viewer).catch(() => []),
  ]);
  const path: ProfilePath = dashboard?.kind === "ok"
    ? {
        title: dashboard.path.title,
        slug: dashboard.path.slug,
        percent: dashboard.progress.percent,
        completedCourses: dashboard.progress.completedCourses,
        totalCourses: dashboard.progress.totalCourses,
        courses: dashboard.path.courses.map((c) => {
          const st = dashboard.progress.courses[c.id];
          return { title: c.title, percent: st?.percent ?? 0, completed: st?.state === "completed" };
        }),
      }
    : null;
  const passedProjects = projects
    .filter((p) => p.status.state === "passed")
    .map((p) => ({ title: p.title, passedAt: p.status.history.find((h) => h.status === "passed")?.reviewedAt ?? null }));
  const timezones = Intl.supportedValuesOf("timeZone");

  return (
    <div className="site-container max-w-3xl py-12">
      <PageHeader eyebrow="Profile" title="Your profile" description={profile ? `Member since ${formatDate(profile.joinedAt)}` : undefined} />
      {profile ? (
        <div className="grid gap-8">
          <LearningRecord
            path={path}
            rewards={dashboard?.kind === "ok" ? dashboard.rewards : null}
            achievements={achievements}
            projects={passedProjects}
            certificates={certificates}
          />
          <section className="card" aria-labelledby="details-heading">
            <h2 id="details-heading" className="mb-5 text-xl">Your details</h2>
            <ProfileForm profile={profile} timezones={timezones.includes("UTC") ? timezones : ["UTC", ...timezones]} roles={viewer.roles} />
          </section>
          <section className="card" aria-labelledby="prefs-heading">
            <h2 id="prefs-heading" className="mb-1 text-xl">Learning preferences</h2>
            <p className="mb-5 text-sm text-muted">
              Experience: {plan.level ?? "not set"} · Tools: {plan.answers.toolsAnswered ? plan.tools.join(", ") || "none yet" : "not set"}
            </p>
            <PreferencesForm goals={plan.options.goals} weekly={plan.options.weekly} goalId={plan.answers.learningGoalId} weeklyId={plan.answers.weeklyTargetId} />
          </section>
        </div>
      ) : (
        <Callout variant="error" role="alert">We couldn’t find your profile. Try signing out and back in.</Callout>
      )}
    </div>
  );
}
