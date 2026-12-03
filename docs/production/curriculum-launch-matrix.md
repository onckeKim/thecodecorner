# Curriculum launch matrix

**Platform readiness and curriculum readiness are separate.** Every component below *works*
technically (tested end to end with controlled content). This matrix rates whether the **content**
is fit for paying or public learners.

Ratings: **Production Ready** · **Needs Editing** (sound, needs polish or depth) · **Needs Authoring**
(structure exists, real content must be written) · **Seed/Demo Only** (placeholder depth) · **Missing**.

Validated in Phase 11 (staging data):
- all 20 active quiz questions have correct, unambiguous keys and consistent explanations;
- all 18 published SQL challenges validate against the current dataset version and have hints;
- all 12 resource files exist;
- no published lesson is empty;
- no images or videos are used yet, so there are no alt-text or caption gaps.

## Matrix

| Course | Component | Current state | Rating |
|---|---|---|---|
| **Data Fundamentals** | 2 modules | Structure fine | Production Ready (structure) |
| | 9 lessons (~1,100 characters each) | Clear and correct but short for 10–15 minute estimates | **Needs Authoring** (depth) |
| | 2 quizzes (10 + 3 questions) | Correct. "Average order value" asked in both | Needs Editing (remove the duplicate; aim for 10–15 questions per check) |
| | Resources (KPI cheat sheet PDF, sample orders CSV) | Present | Production Ready |
| **Excel for Data Analysis** | 2 modules, 3 lessons + project lesson (~500 characters each) | Very short; no lessons on PivotTables, charts, cleaning, conditional logic | **Seed/Demo Only** |
| | Assessments | None | **Missing** (knowledge check before the project) |
| | Mzansi Retail project (17 requirements, 1 deliverable, 5 rubric criteria, reviewer guide, dataset xlsx) | Substantial and consistent | Needs Editing (review wording with the final lessons) |
| **SQL for Data Analysis** | 2 modules, 9 published lessons (~870 characters) + 1 draft stub (seed-only, now removed from the production seed) | Correct, practical | **Needs Authoring** (depth, e.g. JOIN types, NULL handling, CASE, subqueries/CTEs, window basics) |
| | 1 knowledge check (7 questions) | Correct | Needs Editing (one check for the whole course is thin) |
| | 18 interactive challenges + hints | Real, validated | **Production Ready** |
| | Ubuntu Logistics training dataset (v1) | Versioned, checksum-protected | Production Ready |
| **Power BI** | 2 modules, 2 lessons + project lesson (~450 characters) | Very short; no Power Query, data modelling, DAX or visual design lessons | **Seed/Demo Only** |
| | Assessments | None | **Missing** |
| | Ubuntu Logistics project (13 requirements, 3 deliverables, 6 rubric criteria, reviewer guide, CSV datasets) | Substantial | Needs Editing |
| **Data Analyst Capstone** | Brief, overview lesson | Substantial (~8,600 characters with requirements) | Needs Editing (final proofread) |
| | Datasets (Mzansi Commerce v1: sqlite + 5 CSVs) | Synthetic, deterministic, documented deliberate issues, no personal data | Production Ready |
| | Rubric (6 criteria) + critical requirements + reviewer guidance (~4,600 characters) | Substantial | Production Ready |

## Before public launch (content blockers)

1. Write the full lessons for **Excel** (core skills that the Mzansi Retail project assumes).
2. Write the full lessons for **Power BI** (Power Query, modelling, DAX basics, visuals, publishing).
3. Deepen **Data Fundamentals** and **SQL** lessons to match their time estimates (or lower the estimates).
4. Add a knowledge check to **Excel** and **Power BI**; extend SQL with a second check.
5. Remove the duplicated quiz question; proofread every lesson, quiz explanation and project brief once.
6. If videos are added: a meaningful title and a transcript for each (the video block supports both).
   Essential learning must not be video-only.

## Minimum for a controlled technical beta

Data Fundamentals and SQL as they are (labelled "beta content"), the Excel and Power BI projects
with a short written primer each, and the capstone. Tell beta learners that the Excel and Power BI
lessons are being written.

## Content-production checklist (per lesson)

- [ ] Learning objective stated at the top
- [ ] Explanation with a worked example using the course dataset (Mzansi Retail / Ubuntu Logistics)
- [ ] Key terms block where new vocabulary appears
- [ ] Practice: SQL practice block / downloadable file / short exercise
- [ ] Estimated minutes match the content
- [ ] Spelling (UK/SA English), terminology consistent with the glossary
- [ ] Code examples run (SQL in the playground; Excel formulas checked)
- [ ] Images with alt text; videos with title and transcript
- [ ] Previewed on a phone width; **Admin → Health** shows no problems
- [ ] Reviewed by a second person, then published
