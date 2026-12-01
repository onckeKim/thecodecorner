-- =============================================================================
-- The Code Corner — practical projects (Phase 7). DEVELOPMENT CONTENT.
-- Run after seed.sql (which creates the project lessons). Then run seed_project_data.sql
-- (generated: dataset downloads, data dictionaries, reviewer guides).
-- Safe to re-run: projects, rubric criteria and deliverables are upserted (rows that
-- submissions reference keep their ids); requirements are replaced.
-- =============================================================================

-- Projects ------------------------------------------------------------------------------------
insert into public.projects (path_id, course_id, lesson_id, slug, title, summary, project_type, level, estimated_hours, xp_reward, sort_order,
  brief, learning_objectives, insight_prompt, insight_required, insight_min_chars, required_for_completion, pass_mark_percent,
  max_submissions, portfolio_eligible, status, created_by)
select p.id, c.id, l.id, v.slug, v.title, v.summary, v.ptype, v.level::public.difficulty_level, v.hours, 0, v.ord,
       v.brief::jsonb, v.objectives::jsonb, v.insight_prompt, v.insight_required, v.insight_min, true, 70, null, true, 'published', null
from public.learning_paths p
join (values
  ('excel-for-data-analysis', 'mzansi-retail-sales-analysis', 'mzansi-retail-sales-analysis', 'Mzansi Retail Sales Analysis',
   'Clean a raw retail sales extract and turn it into an Excel summary that management can use.', 'excel', 'beginner', 6, 1,
   $json$[
    {"type":"heading","level":2,"text":"Business scenario"},
    {"type":"paragraph","text":"You have joined **Mzansi Retail** as a Junior Data Analyst. Mzansi Retail is a (fictional) South African retailer with ten branches across six provinces."},
    {"type":"paragraph","text":"Management has given you the till system's transaction extract for 2025. They want to understand sales performance across branches, provinces and product categories, and to know where to look for improvement."},
    {"type":"heading","level":2,"text":"Your task"},
    {"type":"paragraph","text":"Clean the supplied dataset, analyse performance and build an Excel workbook that management can use to understand the business. The extract hasn't been cleaned: part of the job is noticing what needs fixing and fixing it sensibly."},
    {"type":"callout","variant":"hint","title":"Work like an analyst","text":"Keep the raw data untouched on its own sheet and do your cleaning in a copy or a Table. Reviewers look for a workbook another person could pick up and trust."}
   ]$json$,
   $json$["Inspect a raw dataset and identify data-quality problems","Clean and standardise data so totals can be trusted","Summarise data with formulas and PivotTables","Choose charts that answer a business question","Communicate evidence-based findings to management"]$json$,
   'Optional: share 3–5 key business insights from your analysis, each backed by a number from your workbook. You can also include them in the workbook itself.',
   false, 0),
  ('power-bi', 'ubuntu-logistics-operations-dashboard', 'ubuntu-logistics-operations-dashboard', 'Ubuntu Logistics Operations Dashboard',
   'Prepare and model shipment data, write DAX measures and build an interactive operations report.', 'power_bi', 'intermediate', 10, 2,
   $json$[
    {"type":"heading","level":2,"text":"Business scenario"},
    {"type":"paragraph","text":"You are a Data Analyst supporting **Ubuntu Logistics**, a (fictional) South African freight company with ten branches."},
    {"type":"paragraph","text":"Management needs a reporting solution that gives visibility of national shipment performance: shipment volumes, delivery performance, revenue, branch performance and customer performance."},
    {"type":"heading","level":2,"text":"Your task"},
    {"type":"paragraph","text":"You have been given shipment, customer and branch data for 2025. Clean and model the data, create meaningful measures and build an interactive Power BI report that helps management understand operational performance."},
    {"type":"callout","variant":"hint","title":"Design is your call","text":"There is no prescribed layout or colour scheme. Make report-design decisions the way you've been taught: clear titles, the right visual for each question, and nothing that distracts."}
   ]$json$,
   $json$["Import and prepare data in Power Query","Build a star-schema model with correct relationships","Write DAX measures for operational KPIs","Design report pages that answer management's questions","Communicate findings from a dashboard"]$json$,
   'Share 3–5 findings from your dashboard that management should pay attention to. Back each one with a number from your report.',
   true, 150)
) as v(course_slug, lesson_slug, slug, title, summary, ptype, level, hours, ord, brief, objectives, insight_prompt, insight_required, insight_min) on true
join public.courses c on c.path_id = p.id and c.slug = v.course_slug
join public.lessons l on l.slug = v.lesson_slug
where p.slug = 'data-analyst'
on conflict (path_id, slug) do update set
  course_id = excluded.course_id, lesson_id = excluded.lesson_id, title = excluded.title, summary = excluded.summary,
  project_type = excluded.project_type, level = excluded.level, estimated_hours = excluded.estimated_hours, sort_order = excluded.sort_order,
  brief = excluded.brief, learning_objectives = excluded.learning_objectives, insight_prompt = excluded.insight_prompt,
  insight_required = excluded.insight_required, insight_min_chars = excluded.insight_min_chars,
  required_for_completion = excluded.required_for_completion, pass_mark_percent = excluded.pass_mark_percent,
  max_submissions = excluded.max_submissions, portfolio_eligible = excluded.portfolio_eligible, status = excluded.status;

-- Rubrics (matched on title so existing review scores keep their criterion) ------------------
drop table if exists pg_temp.tmp_rubric;
create temporary table tmp_rubric (project_slug text, title text, description text, max_points int, ord int);
insert into tmp_rubric values
  ('mzansi-retail-sales-analysis', 'Data preparation', 'Duplicates handled, values standardised (categories, branches, whitespace), dates and numbers stored as the right types, blanks dealt with sensibly.', 20, 1),
  ('mzansi-retail-sales-analysis', 'Analysis', 'Accurate totals and summaries; sensible use of formulas and PivotTables; every business question answered from the cleaned data.', 30, 2),
  ('mzansi-retail-sales-analysis', 'Visual analysis', 'Charts suit the question they answer, are labelled and readable, and support the summary.', 20, 3),
  ('mzansi-retail-sales-analysis', 'Business insights', 'Findings are relevant, backed by evidence from the analysis and useful to management.', 20, 4),
  ('mzansi-retail-sales-analysis', 'Workbook quality', 'Clear sheet structure and names, raw data preserved, easy for someone else to follow.', 10, 5),
  ('ubuntu-logistics-operations-dashboard', 'Data preparation', 'Files imported with correct data types; status, text and blank values cleaned in Power Query; in-transit and cancelled shipments handled correctly.', 15, 1),
  ('ubuntu-logistics-operations-dashboard', 'Data model', 'Fact and dimension tables identified; one-to-many relationships on the right keys; no unnecessary many-to-many or bidirectional filters; a date table is a plus.', 20, 2),
  ('ubuntu-logistics-operations-dashboard', 'DAX measures', 'Required measures exist as measures (not calculated columns), return correct values and are named clearly.', 20, 3),
  ('ubuntu-logistics-operations-dashboard', 'Report analysis', 'Pages cover the overview, branch and customer questions with suitable visuals and interactions.', 20, 4),
  ('ubuntu-logistics-operations-dashboard', 'Business insights', 'Findings are relevant, specific and supported by the report.', 15, 5),
  ('ubuntu-logistics-operations-dashboard', 'Report usability', 'Clear titles and labels, consistent formatting, slicers or filters that help, nothing misleading.', 10, 6);
update public.project_rubric_criteria c set description = t.description, max_points = t.max_points, sort_order = t.ord
from tmp_rubric t join public.projects p on p.slug = t.project_slug
where c.project_id = p.id and c.title = t.title;
insert into public.project_rubric_criteria (project_id, title, description, max_points, sort_order)
select p.id, t.title, t.description, t.max_points, t.ord
from tmp_rubric t join public.projects p on p.slug = t.project_slug
where not exists (select 1 from public.project_rubric_criteria c where c.project_id = p.id and c.title = t.title);

-- Deliverables (upserted on key: submitted files reference them) -------------------------------
insert into public.project_deliverables (project_id, key, title, description, is_required, allowed_extensions, max_size_bytes, max_files, sort_order)
select p.id, v.key, v.title, v.description, v.required, v.exts, v.max_bytes, v.max_files, v.ord
from (values
  ('mzansi-retail-sales-analysis', 'workbook', 'Excel workbook', 'Your completed workbook with cleaned data, analysis, charts and summary. Save as .xlsx (macro-enabled .xlsm files are not accepted).', true, array['xlsx'], 20971520::bigint, 1, 1),
  ('ubuntu-logistics-operations-dashboard', 'report', 'Power BI report (.pbix)', 'Your Power BI Desktop file. This is the main evidence reviewers assess.', true, array['pbix'], 52428800::bigint, 1, 1),
  ('ubuntu-logistics-operations-dashboard', 'pdf_export', 'PDF export (optional)', 'A PDF export of your report pages, useful if the .pbix is large.', false, array['pdf'], 20971520::bigint, 1, 2),
  ('ubuntu-logistics-operations-dashboard', 'screenshots', 'Screenshots (optional)', 'Up to five PNG or JPG screenshots of your report pages.', false, array['png', 'jpg', 'jpeg'], 10485760::bigint, 5, 3)
) as v(project_slug, key, title, description, required, exts, max_bytes, max_files, ord)
join public.projects p on p.slug = v.project_slug
on conflict (project_id, key) do update set
  title = excluded.title, description = excluded.description, is_required = excluded.is_required,
  allowed_extensions = excluded.allowed_extensions, max_size_bytes = excluded.max_size_bytes,
  max_files = excluded.max_files, sort_order = excluded.sort_order;

-- Requirements (replaced; linked to rubric criteria by title) ---------------------------------
delete from public.project_requirements where project_id in (select id from public.projects where slug in ('mzansi-retail-sales-analysis', 'ubuntu-logistics-operations-dashboard'));
insert into public.project_requirements (project_id, section, title, description, is_required, criterion_id, sort_order)
select p.id, v.section, v.title, v.description, v.required,
       (select c.id from public.project_rubric_criteria c where c.project_id = p.id and c.title = v.criterion), v.ord
from (values
  -- Mzansi Retail
  ('mzansi-retail-sales-analysis', 'Data preparation', 'Inspect the dataset', 'Review every column and note the data-quality problems you find.', true, 'Data preparation', 1),
  ('mzansi-retail-sales-analysis', 'Data preparation', 'Remove duplicates', 'Identify and remove rows that are true duplicates, without losing genuine transactions.', true, 'Data preparation', 2),
  ('mzansi-retail-sales-analysis', 'Data preparation', 'Standardise values', 'Make text values consistent so that each branch, category and product is counted once.', true, 'Data preparation', 3),
  ('mzansi-retail-sales-analysis', 'Data preparation', 'Confirm data types', 'Make sure dates are real dates and numeric columns are numbers before you calculate anything.', true, 'Data preparation', 4),
  ('mzansi-retail-sales-analysis', 'Business questions', '1. What is total revenue for the reporting period?', 'Also report the number of transactions and the average transaction value.', true, 'Analysis', 10),
  ('mzansi-retail-sales-analysis', 'Business questions', '2. Which branch generated the highest revenue?', 'Show revenue for every branch, ranked.', true, 'Analysis', 11),
  ('mzansi-retail-sales-analysis', 'Business questions', '3. Which province contributed the most revenue?', null, true, 'Analysis', 12),
  ('mzansi-retail-sales-analysis', 'Business questions', '4. Which product category generated the most revenue?', null, true, 'Analysis', 13),
  ('mzansi-retail-sales-analysis', 'Business questions', '5. What is the monthly sales trend?', 'Show revenue by month across the year.', true, 'Visual analysis', 14),
  ('mzansi-retail-sales-analysis', 'Business questions', '6. Which products are the strongest performers?', 'Identify the top products and explain how you ranked them.', true, 'Analysis', 15),
  ('mzansi-retail-sales-analysis', 'Business questions', '7. What patterns or issues should management investigate?', 'Look beyond the totals: branches, months, discounts or payment methods that stand out.', true, 'Business insights', 16),
  ('mzansi-retail-sales-analysis', 'Business questions', 'Payment methods', 'Where it helps your story, show how customers pay.', false, 'Analysis', 17),
  ('mzansi-retail-sales-analysis', 'Excel features', 'Excel Tables and formulas', 'Store the cleaned data as an Excel Table and use formulas for your key figures.', true, 'Analysis', 20),
  ('mzansi-retail-sales-analysis', 'Excel features', 'PivotTables', 'Use PivotTables for your breakdowns.', true, 'Analysis', 21),
  ('mzansi-retail-sales-analysis', 'Excel features', 'Charts', 'Use PivotCharts or charts to show trends and comparisons.', true, 'Visual analysis', 22),
  ('mzansi-retail-sales-analysis', 'Excel features', 'Slicers, filters and conditional formatting', 'Use them where they genuinely help the reader. They are not required for their own sake.', false, 'Workbook quality', 23),
  ('mzansi-retail-sales-analysis', 'Deliverable', 'A management-ready workbook', 'Your workbook should show the cleaned data, your calculations, a summary sheet and your charts.', true, 'Workbook quality', 30),
  -- Ubuntu Logistics
  ('ubuntu-logistics-operations-dashboard', 'Data preparation', 'Import the files', 'Load shipments.csv, customers.csv and branches.csv with Power Query.', true, 'Data preparation', 1),
  ('ubuntu-logistics-operations-dashboard', 'Data preparation', 'Review data types', 'Set dates, numbers and text correctly for every column.', true, 'Data preparation', 2),
  ('ubuntu-logistics-operations-dashboard', 'Data preparation', 'Clean values and handle blanks', 'Standardise inconsistent text and decide how to treat missing values. Think about what a blank delivery date means.', true, 'Data preparation', 3),
  ('ubuntu-logistics-operations-dashboard', 'Data preparation', 'Create the transformations you need', 'For example, delivery time in days or a late-delivery flag.', true, 'Data preparation', 4),
  ('ubuntu-logistics-operations-dashboard', 'Data model', 'Fact and dimension tables', 'Identify which table holds events and which describe them.', true, 'Data model', 10),
  ('ubuntu-logistics-operations-dashboard', 'Data model', 'Relationships', 'Create one-to-many relationships on the right keys and avoid unnecessary many-to-many relationships.', true, 'Data model', 11),
  ('ubuntu-logistics-operations-dashboard', 'Measures', 'Core measures', 'Create measures for Total Shipments, Total Revenue, Late Deliveries, Late Delivery % and Average Delivery Time.', true, 'DAX measures', 20),
  ('ubuntu-logistics-operations-dashboard', 'Measures', 'Supporting measures', 'Where useful, add Revenue per Shipment and On-Time Delivery %.', false, 'DAX measures', 21),
  ('ubuntu-logistics-operations-dashboard', 'Report pages', 'Executive overview', 'Headline KPIs (shipments, revenue, late %, average delivery time) with shipment and revenue trends.', true, 'Report analysis', 30),
  ('ubuntu-logistics-operations-dashboard', 'Report pages', 'Branch performance', 'Shipment volume, revenue and delivery performance by branch.', true, 'Report analysis', 31),
  ('ubuntu-logistics-operations-dashboard', 'Report pages', 'Customer analysis', 'Top customers, customer revenue, shipment volumes and segments.', true, 'Report analysis', 32),
  ('ubuntu-logistics-operations-dashboard', 'Report pages', 'Service types', 'Compare service types where it adds insight.', false, 'Report analysis', 33),
  ('ubuntu-logistics-operations-dashboard', 'Insights', 'Findings for management', 'Summarise 3–5 findings management should pay attention to.', true, 'Business insights', 40)
) as v(project_slug, section, title, description, required, criterion, ord)
join public.projects p on p.slug = v.project_slug;
