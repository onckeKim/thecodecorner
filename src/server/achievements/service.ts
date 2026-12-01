import "server-only";

import { cache } from "react";

import { createClient } from "@/lib/supabase/server";
import { DataAccessError } from "@/server/curriculum/service";
import type { AchievementCategory, CertificateStatus } from "@/types/database";

/**
 * Achievements and certificates. Both are awarded/issued only by the database reward engine
 * from trusted completion records; learners can read their own and nothing else.
 */
export type AchievementView = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  icon: string | null;
  category: AchievementCategory;
  badgeReference: string | null;
  earnedAt: string | null;
  /** What earned it, e.g. "Complete a reading lesson: What is data analysis?" (from the ledger). */
  context: string | null;
};

export const ACHIEVEMENT_CATEGORIES: AchievementCategory[] = ["Learning", "Assessments", "SQL", "Projects", "Consistency", "Milestones"];

export const getAchievements = cache(async (userId: string): Promise<AchievementView[]> => {
  const supabase = await createClient();
  const [catalogue, earned] = await Promise.all([
    supabase.from("achievements").select("id, slug, title, description, icon, category, badge_reference").eq("status", "published").order("sort_order"),
    supabase.from("user_achievements").select("achievement_id, awarded_at, qualifying_event_id").eq("user_id", userId),
  ]);
  if (catalogue.error) throw new DataAccessError("achievements", catalogue.error);
  if (earned.error) throw new DataAccessError("your achievements", earned.error);
  const eventIds = (earned.data ?? []).map((e) => e.qualifying_event_id).filter((x): x is string => !!x);
  const contexts = new Map<string, string>();
  if (eventIds.length) {
    const { data } = await supabase.from("xp_transactions").select("reward_event_id, description").in("reward_event_id", eventIds);
    for (const t of data ?? []) if (t.reward_event_id && t.description) contexts.set(t.reward_event_id, t.description);
  }
  const byId = new Map((earned.data ?? []).map((e) => [e.achievement_id, e]));
  return (catalogue.data ?? []).map((a) => {
    const e = byId.get(a.id);
    return {
      id: a.id,
      slug: a.slug,
      title: a.title,
      description: a.description,
      icon: a.icon,
      category: a.category,
      badgeReference: a.badge_reference,
      earnedAt: e?.awarded_at ?? null,
      context: e?.qualifying_event_id ? contexts.get(e.qualifying_event_id) ?? null : null,
    };
  });
});

/** Most recently earned achievement (for the dashboard), or null. */
export async function latestAchievement(userId: string): Promise<AchievementView | null> {
  const all = await getAchievements(userId);
  return all.filter((a) => a.earnedAt).sort((a, b) => b.earnedAt!.localeCompare(a.earnedAt!))[0] ?? null;
}

export type CertificateView = {
  id: string;
  number: string;
  title: string;
  holderName: string;
  status: CertificateStatus;
  issuedAt: string;
  completedAt: string | null;
  verificationCode: string;
  revokedAt: string | null;
  replacesId: string | null;
};

const CERT_COLUMNS = "id, certificate_number, verification_code, issued_at, completed_at, holder_name, path_title, status, revoked_at, replaces_certificate_id" as const;

function toView(r: {
  id: string; certificate_number: string; verification_code: string; issued_at: string; completed_at: string | null;
  holder_name: string | null; path_title: string | null; status: CertificateStatus; revoked_at: string | null; replaces_certificate_id: string | null;
}): CertificateView {
  return {
    id: r.id,
    number: r.certificate_number,
    title: r.path_title ?? "Learning path",
    holderName: r.holder_name ?? "",
    status: r.status,
    issuedAt: r.issued_at,
    completedAt: r.completed_at,
    verificationCode: r.verification_code,
    revokedAt: r.revoked_at,
    replacesId: r.replaces_certificate_id,
  };
}

/** The learner's own certificates (RLS: user_id = auth.uid()), newest first. */
export const getCertificates = cache(async (userId: string): Promise<CertificateView[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("certificates").select(CERT_COLUMNS).eq("user_id", userId).order("issued_at", { ascending: false });
  if (error) throw new DataAccessError("your certificates", error);
  return (data ?? []).map(toView);
});

/** One certificate, only if it belongs to the signed-in learner (RLS returns nothing otherwise). */
export async function getOwnCertificate(userId: string, id: string): Promise<CertificateView | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("certificates").select(CERT_COLUMNS).eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw new DataAccessError("your certificate", error);
  return data ? toView(data) : null;
}

export type CertificateVerification = {
  status: CertificateStatus;
  holderName: string;
  pathTitle: string;
  completedAt: string | null;
  issuedAt: string;
  certificateNumber: string;
  revokedAt: string | null;
  issuer: string;
};

/** Public verification by the unguessable code: only the approved fields, or null. */
export async function verifyCertificate(code: string): Promise<CertificateVerification | null> {
  if (!/^[0-9a-f]{32}$/.test(code)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("verify_certificate", { p_code: code });
  if (error) throw new DataAccessError("certificate verification", error);
  if (!data || typeof data !== "object") return null;
  const v = data as Record<string, string | null>;
  return {
    status: (v.status as CertificateStatus) ?? "revoked",
    holderName: v.holder_name ?? "",
    pathTitle: v.path_title ?? "",
    completedAt: v.completed_at ?? null,
    issuedAt: v.issued_at ?? "",
    certificateNumber: v.certificate_number ?? "",
    revokedAt: v.revoked_at ?? null,
    issuer: v.issuer ?? "The Code Corner",
  };
}
