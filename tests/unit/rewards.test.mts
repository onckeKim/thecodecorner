// Unit tests for Phase 9 reward display logic and the certificate PDF. XP, streak storage,
// achievements and certificate issuance are tested in the database suite. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

const { levelProgress, safeXp, DEFAULT_LEVELS } = await import("../../src/lib/rewards/levels.ts");
const { computeStreak, localDay, streakMessage } = await import("../../src/lib/rewards/streak.ts");
const { buildCertificatePdf, pdfSafeText, certificateDate } = await import("../../src/lib/rewards/certificate-pdf.ts");

test("level thresholds", () => {
  const cases: [number, number, string][] = [
    [0, 1, "Explorer"], [249, 1, "Explorer"], [250, 2, "Learner"], [599, 2, "Learner"], [600, 3, "Discoverer"],
    [1000, 4, "Problem Solver"], [1500, 5, "Builder"], [2200, 6, "Practitioner"], [3000, 7, "Analyst"],
    [4000, 8, "Specialist"], [5500, 9, "Advanced Practitioner"], [7499, 9, "Advanced Practitioner"], [7500, 10, "Master Builder"], [99999, 10, "Master Builder"],
  ];
  for (const [xp, level, title] of cases) {
    const p = levelProgress(xp);
    assert.equal(p.level, level, `xp ${xp}`);
    assert.equal(p.title, title, `xp ${xp}`);
  }
});

test("level progress within a level", () => {
  const p = levelProgress(425); // Level 2 (250) → Level 3 (600): 175 of 350
  assert.equal(p.xpIntoLevel, 175);
  assert.equal(p.xpToNext, 175);
  assert.equal(p.percent, 50);
  assert.equal(p.next?.title, "Discoverer");
  assert.equal(levelProgress(249).percent, 99, "never rounds up to a full bar before the threshold");
  assert.equal(levelProgress(250).percent, 0);
});

test("maximum level", () => {
  const p = levelProgress(12000);
  assert.equal(p.isMaxLevel, true);
  assert.equal(p.next, null);
  assert.equal(p.percent, 100);
  assert.equal(p.xpToNext, 0);
});

test("bad totals never produce NaN, negative or >100% progress", () => {
  for (const bad of [Number.NaN, -500, Infinity, -Infinity, undefined, null, "abc", "300", 12.7]) {
    const p = levelProgress(bad);
    assert.ok(Number.isFinite(p.percent) && p.percent >= 0 && p.percent <= 100, String(bad));
    assert.ok(p.totalXp >= 0 && Number.isInteger(p.totalXp), String(bad));
    assert.ok(p.xpIntoLevel >= 0 && p.xpToNext >= 0, String(bad));
  }
  assert.equal(levelProgress(-500).level, 1);
  assert.equal(levelProgress("300").level, 2);
  assert.equal(safeXp(12.7), 12);
  assert.equal(levelProgress(Infinity).level, 1, "an impossible total is treated as 0");
});

test("level table order and empty table", () => {
  const shuffled = [...DEFAULT_LEVELS].reverse();
  assert.equal(levelProgress(1600, shuffled).title, "Builder");
  assert.equal(levelProgress(1600, []).title, "Builder", "falls back to the default table");
});

test("streak: consecutive days, gaps and duplicates", () => {
  assert.deepEqual(computeStreak([], "2026-03-02"), { current: 0, longest: 0, lastActivityDate: null });
  assert.equal(computeStreak(["2026-03-02"], "2026-03-02").current, 1);
  const s = computeStreak(["2026-03-02", "2026-03-03", "2026-03-03", "2026-03-04"], "2026-03-04");
  assert.equal(s.current, 3);
  assert.equal(s.longest, 3);
  assert.equal(computeStreak(["2026-03-02", "2026-03-03", "2026-03-04"], "2026-03-05").current, 3, "alive until the end of the next day");
  assert.equal(computeStreak(["2026-03-02", "2026-03-03", "2026-03-04"], "2026-03-06").current, 0, "a missed day resets");
  const gap = computeStreak(["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-06"], "2026-03-06");
  assert.equal(gap.current, 1);
  assert.equal(gap.longest, 3, "longest is kept");
  assert.equal(computeStreak(["2026-03-02", "2026-03-09"], "2026-03-05").current, 0, "future dates are ignored");
});

test("streak across month and year boundaries", () => {
  assert.equal(computeStreak(["2026-02-27", "2026-02-28", "2026-03-01"], "2026-03-01").current, 3);
  assert.equal(computeStreak(["2025-12-31", "2026-01-01"], "2026-01-01").current, 2);
});

test("activity days use South African time", () => {
  assert.equal(localDay(new Date("2026-03-04T21:59:00Z")), "2026-03-04", "23:59 SAST is still Wednesday");
  assert.equal(localDay(new Date("2026-03-04T22:00:00Z")), "2026-03-05", "00:00 SAST is Thursday");
});

test("streak messages", () => {
  assert.match(streakMessage({ current: 0, longest: 0, lastActivityDate: null }, "2026-03-02"), /start a streak/);
  assert.match(streakMessage({ current: 3, longest: 3, lastActivityDate: "2026-03-02" }, "2026-03-02"), /3 days in a row/);
  assert.match(streakMessage({ current: 3, longest: 3, lastActivityDate: "2026-03-01" }, "2026-03-02"), /keep it going/);
});

/** Visible text of a pdf-lib PDF: inflate content streams and decode the hex text operands. */
async function pdfText(bytes: Uint8Array): Promise<string> {
  const { inflateSync } = await import("node:zlib");
  const raw = Buffer.from(bytes).toString("latin1");
  let out = "";
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    let body = m[1]!;
    try { body = inflateSync(Buffer.from(body, "latin1")).toString("latin1"); } catch { /* not compressed */ }
    for (const h of body.matchAll(/<([0-9A-Fa-f]+)> Tj/g)) out += Buffer.from(h[1]!, "hex").toString("latin1") + "\n";
  }
  return out;
}

const cert = {
  holderName: "Nomvula Dlamini", pathTitle: "Data Analyst", certificateNumber: "TCC-DA-2026-7A1BF9B0A8",
  completedAt: "2026-03-04T21:30:00Z", issuedAt: "2026-03-04T21:31:00Z", verificationUrl: "https://example.test/verify/0123456789abcdef0123456789abcdef", status: "active" as const,
};

test("certificate PDF is valid and identical on every download", async () => {
  const a = await buildCertificatePdf(cert);
  const b = await buildCertificatePdf(cert);
  assert.equal(Buffer.from(a.slice(0, 5)).toString(), "%PDF-");
  assert.ok(a.length > 1000);
  assert.deepEqual(Buffer.from(a), Buffer.from(b));
  const text = await pdfText(a);
  for (const s of ["Certificate of Completion", "Nomvula Dlamini", "Data Analyst learning path", "TCC-DA-2026-7A1BF9B0A8", "4 March 2026", "/verify/"]) {
    assert.ok(text.includes(s), `contains ${s}`);
  }
  assert.ok(text.includes("is not an accredited qualification"), "states it is not an accredited qualification");
  assert.ok(!/\b(accredited by|SAQA|NQF|credits)\b/i.test(text), "makes no accreditation claim");
});

test("certificate dates use South African time", () => {
  assert.equal(certificateDate("2026-03-04T21:30:00Z"), "4 March 2026");
  assert.equal(certificateDate("2026-03-04T22:30:00Z"), "5 March 2026");
});

test("names outside the PDF font are simplified, not rejected", async () => {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.HelveticaBold);
  assert.equal(pdfSafeText("Zoë Müller", font), "Zoë Müller");
  assert.equal(pdfSafeText("Nguyễn Thị", font), "Nguyen Thi");
  assert.equal(pdfSafeText("李雷", font), "??");
  const pdf = await buildCertificatePdf({ ...cert, holderName: "Nguyễn Thị Ánh" });
  assert.ok(pdf.length > 1000);
});

test("non-active certificates are watermarked", async () => {
  const text = await pdfText(await buildCertificatePdf({ ...cert, status: "revoked" }));
  assert.ok(text.includes("REVOKED - NOT VALID"));
});

test("weekly target counts qualifying days only when reward data is given", async () => {
  const { weeklySummary } = await import("../../src/server/progress/insights.ts");
  const now = new Date("2026-11-26T10:00:00Z"); // Thursday
  const viewedOnly = [{ status: "in_progress", startedAt: "2026-11-24T08:00:00Z", lastViewedAt: "2026-11-25T08:00:00Z", completedAt: null }];
  const any = weeklySummary(viewedOnly as never, { now, timeZone: "Africa/Johannesburg", targetDays: 3 });
  assert.equal(any.activeDays, 2, "legacy measure counts viewing days");
  const activity = { lessons: 2, quizzes: 1, challenges: 0, projects: 0 };
  const q = weeklySummary(viewedOnly as never, { now, timeZone: "Africa/Johannesburg", targetDays: 3, qualifying: { days: ["2026-11-20", "2026-11-23", "2026-11-26"], activity } });
  assert.equal(q.activeDays, 2, "views don't count; last week's day is excluded");
  assert.equal(q.percent, 67);
  assert.equal(q.met, false);
  assert.deepEqual(q.activity, activity);
});

test("rate limiter allows the limit then blocks until the window resets", async () => {
  const { rateLimit } = await import("../../src/lib/rate-limit.ts");
  const t = 1_000_000;
  for (let i = 0; i < 3; i++) assert.equal(rateLimit("k", 3, 1000, t).ok, true);
  const blocked = rateLimit("k", 3, 1000, t + 10);
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  assert.equal(rateLimit("k", 3, 1000, t + 1001).ok, true);
  assert.equal(rateLimit("other", 3, 1000, t + 10).ok, true, "keys are independent");
});
