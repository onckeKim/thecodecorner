# Privacy and data (technical preparation)

This document records what The Code Corner stores and how, so the business and its legal adviser
can write the Privacy Policy and Terms and decide retention. **It is not legal advice and makes no
claim of legal compliance.** The business operates from South Africa, so the **Protection of
Personal Information Act (POPIA)** is the relevant framework; learners elsewhere may bring other laws
(e.g. GDPR) into scope.

## Learner data inventory

| Data | Purpose | Stored in | Visibility | Retention decision needed |
|---|---|---|---|---|
| Email address, password (hashed by Supabase Auth) | Sign-in, account emails | Supabase Auth | Learner; admins (learner record) | Account lifetime + ? |
| First and last name, display name, username, bio, time zone | Profile, certificates, streak calculation | `profiles` | Learner; admins; reviewers see the name on submissions | Account lifetime |
| Onboarding answers (goal, experience level, tools, weekly target) | Personalising the dashboard | `learner_preferences`, `learner_tools` | Learner; admins | Account lifetime |
| Enrolments, lesson and course progress, learning days (streaks) | Progress tracking | `enrolments`, `lesson_progress`, `course_progress`, `learning_days`, `user_streaks` | Learner; admins | ? |
| Quiz attempts and answers, scores | Assessment | `assessment_attempts`, `assessment_attempt_questions` | Learner; admins | ? |
| SQL attempts (query text, result status) and hint reveals | Graded challenges | `exercise_attempts`, `exercise_hint_reveals` | Learner; admins | ? (failed attempts are low value) |
| SQL drafts in the editor | Convenience | **Browser localStorage only** (never sent to the server) | That browser | Cleared by the learner/browser |
| Project and capstone submissions: notes, insight summary, recommendations, reflection, declaration | Project review | `project_submissions` | Learner; reviewers; admins | ? |
| Uploaded project files (xlsx, pbix, sql, pdf, images) | Project review | Storage `project-submissions` (private) | Learner; reviewers; admins via short-lived signed links | ? (largest storage cost) |
| Reviewer scores, feedback, critical-requirement checks | Assessment of projects | `project_review_scores`, `project_review_checks`, `project_submissions` | Learner; reviewers; admins | Tied to the submission |
| XP ledger, achievements, reward notifications | Gamification | `xp_transactions`, `user_achievements`, `reward_notifications`, `reward_events` | Learner; admins | ? |
| Certificates (holder name snapshot, path, dates, number, verification code, status) | Proof of completion | `certificates` | Learner; admins; **public via verification link** | Long-lived: verification must keep working |
| Admin audit log (actor, action, entity, reason, old/new values) | Accountability, security | `admin_audit_log` (append-only) | Admins | Business decision (often several years) |
| Rate-limit counters | Abuse prevention | `private.rate_limits`: one-way hashes only, no emails or IPs; expire after a day | Nobody (server only) | Automatic |
| Server logs | Operations | Host function logs: no names, emails, answers, SQL, files, tokens or IPs (see monitoring doc) | Operators | Host's retention |

**Processors and locations:** Supabase (database, auth, storage; region **us-east-2**, USA, for the
current project), the hosting provider (Netlify or Vercel), the future SMTP provider, and YouTube
(privacy-enhanced `youtube-nocookie.com`) / Vimeo (`dnt=1`) only on lessons that embed a video.
Data leaves South Africa, so the Privacy Policy must cover **cross-border transfer** (POPIA s72),
and the production region choice in Phase 12 should consider it.

## Public certificate verification

Anyone with a certificate's verification link (`/verify/<code>`) sees exactly:
**holder name as printed on the certificate, learning path, completion date, issue date,
certificate number, issuer, and status** (valid / revoked / superseded, with the revocation date).

They do not see the email, account ID, other courses, scores, submissions or the internal revocation reason.
Codes are 128-bit random values; the page isn't indexed by search engines and is rate limited.

Learner-facing disclosure already in place: the **Certificates** page explains the public
verification page, and the **Profile** page explains that the first and last name are printed on
certificates and shown on verification. **Phase 12:** the Privacy Policy must state this, and
the business should decide whether certificate issue needs explicit consent (the learner
currently can't opt out of verification once a certificate exists; revocation is admin-only).

## Account deletion architecture

**Current behaviour:** there is no self-service deletion. If an operator deletes a user in Supabase
Auth, the database **cascades** and removes the profile, preferences, enrolments, progress,
attempts, submissions (records), XP, achievements, notifications **and certificates**. Records the
user *made as staff* survive with the actor set to empty (reviews, XP adjustments, the audit log).
Stored **files are not deleted** automatically (Storage isn't cascaded).

Recommended design (implement once the policy decisions below are made):

1. **Request:** learner emails support from their registered address (no self-service in the MVP).
2. **Export first** if requested: Admin → Learners → *Export this learner's data* (JSON, audited).
3. **Certificates:** to keep verification honest after deletion, choose one:
   (a) delete them, so verification says "not found" (simplest);
   (b) keep the certificate record as an anonymised verification stub (number, path, dates, status) with the holder name removed;
   (c) keep the name under a legitimate-interest basis. Needs legal input.
4. **Files:** delete the learner's folder in `project-submissions` (`<user id>/…`) **before** deleting
   the account. List with `select name from storage.objects where bucket_id = 'project-submissions' and name like '<user id>/%'`.
   Delete through the dashboard or an admin session.
5. **Account:** delete the user in Supabase Auth (cascade removes the database records).
6. **Audit:** the audit log keeps entries *about* the learner (e.g. "XP adjusted for Jane Doe"),
   including names in labels and old/new values. Decide whether audit retention overrides deletion
   (common for accountability) or whether labels should be pseudonymised.
7. **Backups:** deleted data persists in backups until they expire. State this in the policy.

**Decisions required (business + legal) before launch:** retention periods per row of the table
above, certificate handling after deletion (3a/3b/3c), audit-log retention and pseudonymisation,
whether reviewers may download files after a project passes, inactivity rule for dormant accounts.

## Handling privacy requests (MVP procedure)

Verify the requester through the registered email address, log the request (date, type,
reference), answer within the legal timeframe, and record the action reason in the admin tools.

| Request | How |
|---|---|
| Access ("what do you hold about me?") | Admin → Learners → record → *Export this learner's data* (reason = request reference). Add uploaded files from Storage if requested. Send securely |
| Correction | Learner can edit name/profile themselves; admins correct progress/XP with audited tools; certificate name → *Reissue* |
| Deletion | Steps in *Account deletion architecture* above |
| Objection / withdraw marketing consent | No marketing emails exist today |

## Cookies and tracking (audited in Phase 11)

| Name | Type | Set by | Purpose | Necessary? |
|---|---|---|---|---|
| `sb-<project-ref>-auth-token` (may be split into `.0`, `.1` chunks) | Cookie, HTTP-only, first-party | Supabase SSR (this site) | Keeps the learner signed in | Strictly necessary |
| `tcc:theme` | localStorage | This site | Remembers light/dark choice | Functional, no personal data |
| `tcc:challenge:…`, `tcc:playground:…` drafts | localStorage | This site | Keeps an unsent SQL query | Functional, stays in the browser |

**No analytics, advertising, tracking pixels, fingerprinting or third-party scripts.** The CSP
only allows scripts from this site. Embedded YouTube (privacy-enhanced) or Vimeo (do-not-track)
players appear only on lessons containing a video block; they may set their own cookies **when played**.
**Conclusion:** a consent banner isn't required for the current implementation. The Privacy Policy
needs a short cookie section listing the above. Revisit this if analytics or more embeds are added.

## POPIA-related technical considerations (for the legal review)

- **Information Officer:** register with the Information Regulator; name them in the policy.
- **Purpose specification and minimality:** inventory above; no data is collected without a feature using it.
- **Security safeguards (s19):** RLS on every table, private storage with short-lived signed links,
  admin actions audited, rate limits, CSP/HSTS, no service-role key in the app, secrets only in env.
  Release-gate tests prove the controls.
- **Cross-border transfer (s72):** Supabase US region and US hosting.
- **Data-subject rights:** access (export), correction (admin tools), deletion (procedure above).
- **Breach notification (s22):** see *Suspected security issue* in the operations runbook.
- **Children:** the platform doesn't verify age. Decide a minimum age in the Terms.
