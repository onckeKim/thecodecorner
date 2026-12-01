/** Route helpers: one place for URL shapes so links stay consistent. */
export const routes = {
  home: "/",
  login: "/login",
  register: "/register",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  onboarding: "/onboarding",
  onboardingStep: (step: string) => `/onboarding/${step}`,
  learn: "/learn",
  paths: "/paths",
  path: (slug: string) => `/paths/${slug}`,
  dashboard: "/dashboard",
  learnPath: (path: string) => `/learn/${path}`,
  learnCourse: (path: string, course: string) => `/learn/${path}/${course}`,
  learnModule: (path: string, course: string, mod: string) => `/learn/${path}/${course}/${mod}`,
  lesson: (path: string, course: string, mod: string, lesson: string) => `/learn/${path}/${course}/${mod}/${lesson}`,
  /** An assessment attempt being taken (start/resume lands here). */
  assessmentAttempt: (path: string, course: string, mod: string, lesson: string, attemptId: string) =>
    `/learn/${path}/${course}/${mod}/${lesson}/assessment/${attemptId}`,
  /** A SQL challenge inside a lesson. */
  challenge: (path: string, course: string, mod: string, lesson: string, slug: string) =>
    `/learn/${path}/${course}/${mod}/${lesson}/challenges/${slug}`,
  sqlPlayground: "/practice/sql",
  /** The result / review of a submitted attempt. */
  assessmentResult: (path: string, course: string, mod: string, lesson: string, attemptId: string) =>
    `/learn/${path}/${course}/${mod}/${lesson}/assessment/results/${attemptId}`,
  practice: "/practice",
  projects: "/projects",
  profile: "/profile",
  achievements: "/achievements",
  certificates: "/certificates",
  /** Owner-only PDF download of an issued certificate. */
  certificateDownload: (id: string) => `/certificates/${id}/download`,
  /** Public verification page (by the certificate's unguessable verification code). */
  verifyCertificate: (code: string) => `/verify/${code}`,
  admin: "/admin",
  /** Access-checked download of a lesson resource file. */
  download: (resourceId: string) => `/downloads/${resourceId}`,
} as const;

/** Areas that require a signed-in user. /learn itself is public; anything below it is not. */
const PROTECTED_PREFIXES = ["/onboarding", "/downloads", "/dashboard", "/practice", "/projects", "/profile", "/achievements", "/certificates", "/admin"];

export function isProtectedPath(pathname: string): boolean {
  if (pathname.startsWith("/learn/")) return true;
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Returns a safe in-app redirect target. Only same-origin relative paths are allowed,
 * which prevents open-redirects via ?next=https://evil.example.
 */
export function safeNextPath(next: unknown, fallback: string = routes.dashboard): string {
  if (typeof next !== "string") return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/^\/(login|register|auth\/|forgot-password|reset-password)/.test(next)) return fallback;
  return next;
}
