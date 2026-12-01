-- =============================================================================
-- The Code Corner — DEVELOPMENT SEED DATA
--
-- Temporary demo curriculum so the platform can be built and tested before the
-- real curriculum is written. Everything here is ordinary database content and can
-- be replaced through the admin CMS later.
--
-- `supabase db reset` runs this automatically for a local stack. For a hosted
-- project, run it once in the SQL editor (it is safe to re-run: existing rows are
-- left alone).
--
-- Prerequisites stay ENFORCED for learners (Phase 3). Administrators bypass locks, so
-- sign in as an admin to test later courses. Demo learners at different stages of the
-- path are in supabase/dev/demo_learners.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Learning path
-- -----------------------------------------------------------------------------
insert into public.learning_paths (slug, title, summary, description, level, estimated_hours, icon, sort_order, status, created_by)
values (
  'data-analyst',
  'Data Analyst',
  'Go from spreadsheet basics to SQL, Power BI dashboards and a portfolio-ready capstone project.',
  'A structured path for aspiring data analysts. You start with the fundamentals of working with data, build practical skills in Excel, SQL and Power BI, and finish with a capstone project that brings everything together.',
  'beginner', 80, 'chart', 1, 'published', null
)
on conflict (slug) do nothing;

-- -----------------------------------------------------------------------------
-- Courses (completed in order: each course requires the previous one)
-- -----------------------------------------------------------------------------
insert into public.courses (path_id, slug, title, summary, level, estimated_hours, icon, theme, sort_order, status, created_by)
select p.id, c.slug, c.title, c.summary, c.level::public.difficulty_level, c.hours, c.icon, c.theme, c.sort_order, 'published', null
from public.learning_paths p
cross join (values
  ('data-fundamentals',        'Data Fundamentals',        'What data analysis is, what analysts do, and the core ideas behind datasets and KPIs.', 'beginner',     6,  'DF', null,      1),
  ('excel-for-data-analysis',  'Excel for Data Analysis',  'Formulas, lookups, cleaning and pivot tables: the everyday toolkit of an analyst.',       'beginner',     16, 'XL', 'excel',   2),
  ('sql-for-data-analysis',    'SQL for Data Analysis',    'Query relational databases: filter, join, aggregate and summarise data with SQL.',     'intermediate', 20, 'SQL', 'sql',    3),
  ('power-bi',                 'Power BI',                 'Model data, write DAX measures and build clear, interactive dashboards.',              'intermediate', 20, 'BI', 'powerbi', 4),
  ('data-analyst-capstone',    'Data Analyst Capstone',    'Apply everything in an end-to-end analysis project you can add to your portfolio.',    'intermediate', 18, '★',  'dax',     5)
) as c(slug, title, summary, level, hours, icon, theme, sort_order)
where p.slug = 'data-analyst'
on conflict (path_id, slug) do nothing;
-- Phase 8: the capstone is an entry-level (intermediate) capstone.
update public.courses set level = 'intermediate' where slug = 'data-analyst-capstone';

insert into public.course_prerequisites (course_id, required_course_id)
select c.id, prev.id
from public.courses c
join public.courses prev on prev.path_id = c.path_id and prev.sort_order = c.sort_order - 1
join public.learning_paths p on p.id = c.path_id
where p.slug = 'data-analyst'
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Modules
-- -----------------------------------------------------------------------------
insert into public.modules (course_id, slug, title, summary, estimated_minutes, sort_order, status, created_by)
select c.id, m.slug, m.title, m.summary, m.minutes, m.sort_order, m.status::public.content_status, null
from public.courses c
join public.learning_paths p on p.id = c.path_id and p.slug = 'data-analyst'
join (values
  ('data-fundamentals',       'introduction-to-data-analysis', 'Introduction to Data Analysis', 'The role, the process and the vocabulary of data analysis.',        60, 1, 'published'),
  ('data-fundamentals',       'working-with-data',             'Working with Data',             'Data types, data quality and tidy data.',                            45, 2, 'published'),
  ('excel-for-data-analysis', 'excel-essentials',              'Excel Essentials',              'Workbooks, formulas, references and lookups.',                       90, 1, 'published'),
  ('sql-for-data-analysis',   'sql-fundamentals',              'SQL Fundamentals',              'Your first queries: selecting, filtering, sorting and removing duplicates.', 90, 1, 'published'),
  ('sql-for-data-analysis',   'summarising-and-combining-data', 'Summarising and Combining Data', 'Aggregate functions, GROUP BY and JOINs.',                       90, 2, 'published'),
  ('power-bi',                'getting-started-with-power-bi', 'Getting Started with Power BI', 'The Power BI workflow from loading data to publishing a report.',    60, 1, 'published'),
  ('excel-for-data-analysis', 'excel-practical-project',       'Excel Practical Project',       'Clean, analyse and summarise a retail sales dataset in Excel.',      360, 2, 'published'),
  ('power-bi',                'power-bi-practical-project',    'Power BI Practical Project',    'Model logistics data and build an interactive operations report.',   600, 2, 'published'),
  ('data-analyst-capstone',   'capstone-project',              'Capstone Project',              'The brief, the dataset and how your project will be assessed.',      30, 1, 'published')
) as m(course_slug, slug, title, summary, minutes, sort_order, status) on m.course_slug = c.slug
on conflict (course_id, slug) do update set title = excluded.title, summary = excluded.summary, sort_order = excluded.sort_order;

-- -----------------------------------------------------------------------------
-- Lessons (DEVELOPMENT CONTENT — representative, not the final curriculum)
-- Re-running the seed refreshes these lessons' content and order.
-- Content is an ordered array of typed blocks (see src/lib/content/blocks.ts).
-- -----------------------------------------------------------------------------
insert into public.lessons (module_id, slug, title, summary, lesson_type, estimated_minutes, xp_reward, sort_order, is_required, status, created_by, content)
select m.id, l.slug, l.title, l.summary, l.ltype::public.lesson_type, l.minutes, l.xp, l.sort_order, l.required, 'published', null, l.content::jsonb
from public.modules m
join public.courses c on c.id = m.course_id
join public.learning_paths p on p.id = c.path_id and p.slug = 'data-analyst'
join (values
-- Data Fundamentals › Introduction to Data Analysis ---------------------------
('introduction-to-data-analysis', 'what-is-data-analysis', 'What is Data Analysis?',
 'How raw data becomes information that supports better decisions.', 'reading', 10, 10, 1, true, $json$[
  {"type":"paragraph","text":"Every organisation collects data, but data on its own rarely tells anyone what to do. In this lesson you’ll learn what data analysis is, the process analysts follow, and the kinds of questions analysis can answer."},
  {"type":"heading","text":"What is data analysis?"},
  {"type":"paragraph","text":"**Data analysis** is the process of inspecting, cleaning, transforming and modelling data to discover useful information, draw conclusions and support decision-making."},
  {"type":"heading","text":"The analysis process"},
  {"type":"list","style":"number","items":[
    "**Ask:** define the question and how the answer will be used.",
    "**Prepare:** find and collect the data you need.",
    "**Process:** clean it, fix errors and handle missing values.",
    "**Analyse:** explore, summarise and look for patterns.",
    "**Share:** communicate findings with clear visuals.",
    "**Act:** help stakeholders make a decision."
  ]},
  {"type":"example","title":"Example: a coffee shop chain","text":"Sales at three branches fell last month. An analyst asks *which products and which hours* drove the drop, prepares the till data, removes test transactions, compares this month with last, and finds that a new competitor opened near one branch. The shop decides to run a morning promotion there."},
  {"type":"heading","text":"Four types of analysis"},
  {"type":"table","columns":["Type","Question it answers","Example"],"rows":[
    ["Descriptive","What happened?","Monthly revenue report"],
    ["Diagnostic","Why did it happen?","Drill-down into a sales dip by region"],
    ["Predictive","What is likely to happen?","Forecasting next quarter's demand"],
    ["Prescriptive","What should we do?","Recommending optimal stock levels"]
  ]},
  {"type":"callout","variant":"hint","title":"Key takeaways","text":"Analysis starts with a clear question, follows a repeatable process, and ends with a decision someone can act on."}
]$json$),
('introduction-to-data-analysis', 'what-does-a-data-analyst-do', 'What Does a Data Analyst Do?',
 'Day-to-day responsibilities, tools and the skills employers look for.', 'reading', 10, 10, 2, true, $json$[
  {"type":"paragraph","text":"A data analyst helps people make better decisions by finding, preparing and explaining data. The job sits between the business (the people asking questions) and the data (where the answers live)."},
  {"type":"heading","text":"A typical week"},
  {"type":"list","style":"bullet","items":[
    "Meeting stakeholders to understand what they need to know",
    "Writing SQL queries to extract data from databases",
    "Cleaning and reshaping data in Excel or Power Query",
    "Building and maintaining dashboards in Power BI",
    "Presenting findings and recommendations"
  ]},
  {"type":"heading","text":"Core toolkit"},
  {"type":"key_terms","items":[
    {"term":"Excel","definition":"Quick analysis, ad-hoc calculations and sharing small datasets."},
    {"term":"SQL","definition":"Querying data stored in relational databases."},
    {"term":"Power BI","definition":"Data modelling, DAX measures and interactive reports."},
    {"term":"Communication","definition":"Turning numbers into a clear story that leads to action."}
  ]},
  {"type":"callout","variant":"success","title":"You are on the right path","text":"This learning path covers each of these tools in the order most analysts use them."}
]$json$),
('introduction-to-data-analysis', 'understanding-datasets', 'Understanding Datasets',
 'Rows, columns, data types and what makes a dataset easy to analyse.', 'mixed', 12, 10, 3, true, $json$[
  {"type":"paragraph","text":"A **dataset** is a structured collection of data, usually arranged as a table. Each **row** is one record (an order, a customer, a day) and each **column** is one attribute of that record."},
  {"type":"table","caption":"orders: a small example dataset","columns":["order_id","order_date","customer","region","amount"],"rows":[
    ["1001","2024-03-01","Northwind Cafe","North","120.50"],
    ["1002","2024-03-01","Atlas Books","South","89.00"],
    ["1003","2024-03-02","Harbor & Co","North","240.00"]
  ]},
  {"type":"callout","variant":"hint","title":"Tidy data","text":"Each variable is a column, each observation is a row, and each value sits in its own cell. Tidy datasets are much easier to filter, group and chart."},
  {"type":"heading","text":"Try it yourself"},
  {"type":"paragraph","text":"Download the sample orders dataset below and open it in Excel or Google Sheets. How many rows does it have? Which column would you use to total sales by region?"},
  {"type":"resources","title":"Lesson files"}
]$json$),
('introduction-to-data-analysis', 'understanding-kpis', 'Understanding KPIs',
 'Choosing and calculating key performance indicators that matter.', 'reading', 15, 15, 4, true, $json$[
  {"type":"paragraph","text":"Managers can’t watch every number. In this lesson you’ll learn how key performance indicators focus attention on what matters, and how to avoid the most common KPI mistakes."},
  {"type":"heading","text":"What is a KPI?"},
  {"type":"paragraph","text":"A **key performance indicator (KPI)** is a measurable value that shows how effectively an organisation is achieving an important objective."},
  {"type":"example","title":"Example: average order value","text":"An online shop wants customers to spend more per visit. Its KPI is *average order value* = revenue ÷ number of orders.","code":{"language":"sql","code":"-- Average order value for March 2024\nSELECT SUM(amount) / COUNT(*) AS avg_order_value\nFROM orders\nWHERE order_date BETWEEN '2024-03-01' AND '2024-03-31';"}},
  {"type":"heading","text":"Why KPIs matter"},
  {"type":"list","style":"bullet","items":[
    "**Focus:** everyone knows which numbers define success",
    "**Accountability:** each KPI has an owner who can influence it",
    "**Early warning:** a falling KPI flags a problem before it grows"
  ]},
  {"type":"heading","text":"Common mistakes"},
  {"type":"list","style":"bullet","items":[
    "Tracking too many KPIs, so none get attention",
    "Choosing vanity metrics (page views) instead of outcome metrics (conversions)",
    "Changing the formula between reports, so trends can’t be compared"
  ]},
  {"type":"heading","text":"Scenario"},
  {"type":"paragraph","text":"A subscription app’s sign-ups doubled after a campaign, but revenue stayed flat. Which KPI would reveal the problem? *Hint: think about customers who cancel.*"},
  {"type":"callout","variant":"hint","title":"Key takeaways","text":"A good KPI is aligned with a goal, measured the same way every time, and actionable. Always compare it against a target or a previous period."},
  {"type":"resources","title":"Download the KPI cheat sheet"}
]$json$),
('introduction-to-data-analysis', 'data-analysis-glossary', 'Data Analysis Glossary',
 'Optional: a reference list of terms used throughout the path.', 'resource', 5, 0, 5, false, $json$[
  {"type":"paragraph","text":"This optional reference lesson collects the terms you’ll meet throughout the Data Analyst path. It doesn’t count towards course completion, so come back to it whenever you need a reminder."},
  {"type":"key_terms","items":[
    {"term":"Dataset","definition":"A structured collection of records, usually a table."},
    {"term":"KPI","definition":"Key performance indicator: a measurable value tied to an objective."},
    {"term":"Dimension","definition":"A descriptive attribute you group or filter by, such as region."},
    {"term":"Measure","definition":"A numeric value you aggregate, such as revenue."}
  ]},
  {"type":"link","url":"https://en.wikipedia.org/wiki/Data_analysis","title":"Data analysis (Wikipedia)","description":"A broader overview of methods and history."}
]$json$),
-- Data Fundamentals › Working with Data ----------------------------------------
('working-with-data', 'structured-vs-unstructured-data', 'Structured vs Unstructured Data',
 'Where data comes from and how its shape affects analysis.', 'reading', 8, 10, 1, true, $json$[
  {"type":"paragraph","text":"**Structured data** fits neatly into rows and columns, as in a database table or a spreadsheet. **Unstructured data** such as emails, images and free text does not have a predefined model."},
  {"type":"table","columns":["","Structured","Unstructured"],"rows":[
    ["Examples","Sales tables, CRM records","Emails, PDFs, social posts"],
    ["Stored in","Databases, spreadsheets","Files, data lakes"],
    ["Analysed with","SQL, Excel, Power BI","Text analytics, machine learning"]
  ]},
  {"type":"paragraph","text":"Most data analyst work focuses on structured data, which is why SQL and Excel are so central to the role."}
]$json$),
('working-with-data', 'data-types', 'Data Types',
 'Numbers, text, dates and booleans, and why the type matters.', 'reading', 10, 10, 2, true, $json$[
  {"type":"paragraph","text":"Every column has a **data type** that decides what you can do with it. Adding two text values or averaging a date doesn’t make sense, so getting types right is the first step of any analysis."},
  {"type":"table","columns":["Type","Examples","You can…"],"rows":[
    ["Numeric","42, 19.99","Add, average, compare"],
    ["Text","\"North\", \"Atlas Books\"","Group, filter, search"],
    ["Date/time","2024-03-01","Sort, group by month, compare periods"],
    ["Boolean","true / false","Filter and count"]
  ]},
  {"type":"callout","variant":"error","title":"Common mistake","text":"Numbers stored as text (for example \"1,200\") sort alphabetically and can’t be summed. Convert them before analysing."},
  {"type":"code","language":"sql","filename":"types.sql","code":"SELECT CAST('1200' AS INTEGER) + 1 AS total;  -- 1201"}
]$json$),
('working-with-data', 'data-quality-basics', 'Data Quality Basics',
 'Spotting and fixing the most common data quality problems.', 'practical', 10, 10, 3, true, $json$[
  {"type":"paragraph","text":"Analysis is only as good as the data behind it. Before analysing anything, check for these common problems."},
  {"type":"list","style":"bullet","items":[
    "**Missing values:** empty cells or NULLs",
    "**Duplicates:** the same record entered twice",
    "**Inconsistent formats:** `UK`, `U.K.` and `United Kingdom` in the same column",
    "**Outliers:** values far outside the normal range that may be errors"
  ]},
  {"type":"heading","text":"Practical activity"},
  {"type":"list","style":"number","items":[
    "Open the sample orders dataset from *Understanding Datasets*.",
    "Look for a duplicated order and a missing region.",
    "Write down how you would fix each one."
  ]},
  {"type":"callout","variant":"hint","title":"Rule of thumb","text":"Never delete data you don't understand. Flag it, investigate it, then decide."}
]$json$),
-- Excel for Data Analysis › Excel Essentials -------------------------------------
('excel-essentials', 'navigating-workbooks', 'Navigating Workbooks',
 'Workbooks, worksheets, cells, ranges and tables.', 'reading', 10, 10, 1, true, $json$[
  {"type":"paragraph","text":"An Excel **workbook** contains one or more **worksheets**. Each worksheet is a grid of **cells** identified by column letter and row number, such as `B3`."},
  {"type":"list","style":"bullet","items":[
    "A **range** is a block of cells, such as `A1:D20`",
    "Convert ranges to **Excel Tables** (Ctrl+T) so formulas and pivot tables grow with your data",
    "Freeze the header row so column names stay visible as you scroll"
  ]}
]$json$),
('excel-essentials', 'formulas-and-references', 'Formulas and References',
 'Relative, absolute and mixed references and why they matter.', 'reading', 15, 15, 2, true, $json$[
  {"type":"paragraph","text":"Every formula starts with `=`. When you copy a formula, Excel adjusts its cell references unless you lock them with `$`."},
  {"type":"table","columns":["Reference","When copied…"],"rows":[
    ["A1","column and row both change"],
    ["$A$1","nothing changes (absolute)"],
    ["$A1","column fixed, row changes"],
    ["A$1","row fixed, column changes"]
  ]},
  {"type":"code","language":"excel","filename":"formula","code":"=B2*$F$1"},
  {"type":"callout","variant":"hint","text":"Press F4 while editing a reference to cycle through the four reference types."}
]$json$),
('excel-essentials', 'lookups-with-xlookup', 'Lookups with XLOOKUP',
 'Find values in another table with XLOOKUP.', 'reading', 15, 15, 3, true, $json$[
  {"type":"paragraph","text":"`XLOOKUP` searches one range and returns the matching value from another. Unlike `VLOOKUP`, it defaults to an exact match and can look in any direction."},
  {"type":"code","language":"excel","filename":"formula","code":"=XLOOKUP(E2, Products[Code], Products[Price], \"Not found\")"},
  {"type":"list","style":"number","items":["The value to find","Where to look for it","What to return","What to show if nothing matches (optional)"]}
]$json$),
-- SQL for Data Analysis › SQL Fundamentals -------------------------------------
('sql-fundamentals', 'what-is-sql', 'What is SQL?',
 'Relational databases and the language used to query them.', 'reading', 10, 10, 1, true, $json$[
  {"type":"paragraph","text":"**SQL** (Structured Query Language) is the standard language for working with relational databases. Analysts use it to retrieve exactly the data they need, even from tables with millions of rows."},
  {"type":"paragraph","text":"A relational database stores data in tables that are linked by **keys**. In the Ubuntu Logistics practice database, each shipment's `customer_id` matches a `customer_id` in the `customers` table, which lets you join the two."},
  {"type":"code","language":"sql","filename":"first-query.sql","code":"SELECT customer_name, province\nFROM customers;"},
  {"type":"callout","variant":"hint","title":"About the practice database","text":"The practice exercises use **SQLite**, a small SQL engine that runs in your browser. Ubuntu Logistics is a fictional courier company and all its data is synthetic. The SQL you learn here (SELECT, WHERE, ORDER BY, GROUP BY, JOIN) works the same way in PostgreSQL, SQL Server and MySQL; where SQLite differs, the lesson says so."},
  {"type":"sql_practice","dataset":"ubuntu-logistics","title":"Run your first query","instructions":"Press **Run query** to see the result, then try changing the columns.","starter_sql":"SELECT customer_name, province\nFROM customers;"}
]$json$),
-- Power BI › Getting Started -------------------------------------------------------
('getting-started-with-power-bi', 'the-power-bi-workflow', 'The Power BI Workflow',
 'Get data, transform, model, visualise, publish.', 'reading', 10, 10, 1, true, $json$[
  {"type":"list","style":"number","items":[
    "**Get data** from files, databases and online services",
    "**Transform** it in Power Query",
    "**Model** relationships and write DAX measures",
    "**Visualise** with report pages and visuals",
    "**Publish & share** through the Power BI service"
  ]},
  {"type":"callout","variant":"hint","text":"Most report problems are really model problems. Time spent on a clean star schema pays off later."}
]$json$),
('getting-started-with-power-bi', 'loading-data-with-power-query', 'Loading Data with Power Query',
 'Clean and shape data before it reaches the model.', 'reading', 15, 15, 2, true, $json$[
  {"type":"paragraph","text":"Power Query records every cleaning step (removing columns, changing types, splitting text) so the same steps run again on every refresh."},
  {"type":"code","language":"m","filename":"Advanced Editor","code":"let\n    Source = Csv.Document(File.Contents(\"sales.csv\")),\n    Promoted = Table.PromoteHeaders(Source),\n    Typed = Table.TransformColumnTypes(Promoted, {{\"amount\", type number}})\nin\n    Typed"}
]$json$),
-- Capstone ---------------------------------------------------------------------------
('capstone-project', 'capstone-overview', 'Capstone Overview',
 'What the capstone asks of you and how it is assessed.', 'reading', 10, 10, 1, false, $json$[
  {"type":"paragraph","text":"The capstone is the final requirement of the Data Analyst path. You'll investigate a realistic business problem for a (fictional) South African retailer using everything you've learned: preparing data in Excel, querying it with SQL, modelling and visualising it in Power BI, and presenting evidence-based findings and recommendations."},
  {"type":"list","style":"bullet","items":["Less step-by-step guidance than earlier projects: you decide how to analyse the data","A human reviewer scores your work against a published rubric","You can resubmit if the reviewer requests changes","Passing completes the Data Analyst path"]},
  {"type":"callout","variant":"hint","title":"Unlocking the capstone","text":"The capstone opens once you've completed Data Fundamentals, Excel for Data Analysis (including its practical project), SQL for Data Analysis and Power BI (including its practical project)."}
]$json$)
) as l(module_slug, slug, title, summary, ltype, minutes, xp, sort_order, required, content) on l.module_slug = m.slug
on conflict (module_id, slug) do update set
  title = excluded.title, summary = excluded.summary, lesson_type = excluded.lesson_type,
  estimated_minutes = excluded.estimated_minutes, sort_order = excluded.sort_order,
  is_required = excluded.is_required, content = excluded.content;

-- Lesson resources (files live in the private 'learning-resources' bucket; see
-- supabase/dev/resources/ and scripts/upload-dev-resources.mjs).
insert into public.lesson_resources (lesson_id, title, description, resource_type, resource_format, storage_path, external_url, mime_type, file_size_bytes, sort_order, created_by)
select l.id, r.title, r.description, r.rtype, r.format, r.path, r.url, r.mime, r.size, r.ord, null
from (values
  ('understanding-datasets', 'Sample orders dataset', 'A small orders table (CSV) to explore in a spreadsheet.', 'file', 'csv', 'data-analyst/data-fundamentals/sample-orders.csv', null, 'text/csv', 761::bigint, 1),
  ('understanding-kpis', 'KPI cheat sheet', 'One-page summary of common KPIs and their formulas (PDF).', 'file', 'pdf', 'data-analyst/data-fundamentals/kpi-cheat-sheet.pdf', null, 'application/pdf', 28781::bigint, 1),
  ('filtering-data-with-where', 'PostgreSQL: the WHERE clause', 'Official documentation for WHERE conditions.', 'link', 'link', null, 'https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-WHERE', null, null::bigint, 1)
) as r(lesson_slug, title, description, rtype, format, path, url, mime, size, ord)
join public.lessons l on l.slug = r.lesson_slug
where not exists (select 1 from public.lesson_resources x where x.lesson_id = l.id and x.title = r.title);

-- A draft lesson to demonstrate unpublished content (visible to admins only).
insert into public.lessons (module_id, slug, title, summary, sort_order, status, created_by, content)
select m.id, 'grouping-and-aggregation', 'Grouping and Aggregation', 'GROUP BY, COUNT, SUM and HAVING. Coming soon.', 5, 'draft', null,
       '[{"type":"paragraph","text":"Draft content."}]'::jsonb
from public.modules m where m.slug = 'sql-fundamentals'
on conflict (module_id, slug) do nothing;

-- -----------------------------------------------------------------------------
-- Assessments (Phase 5). Development question banks, not the final curriculum.
-- Assessment lessons use completion_type = 'assessment': passing completes them.
-- -----------------------------------------------------------------------------
insert into public.lessons (module_id, slug, title, summary, lesson_type, completion_type, estimated_minutes, xp_reward, sort_order, is_required, status, created_by, content)
select m.id, v.slug, v.title, v.summary, 'quiz', 'assessment', v.minutes, 0, v.ord, true, 'published', null, v.content::jsonb
from public.modules m
join (values
  ('working-with-data', 'data-fundamentals-knowledge-check', 'Data Fundamentals Knowledge Check',
   'Check your understanding of the whole Data Fundamentals course.', 15, 4, $json$[
    {"type":"paragraph","text":"This knowledge check covers everything in Data Fundamentals: what data analysis is, the analyst's role, datasets, structured and unstructured data, data types, data quality and KPIs."},
    {"type":"callout","variant":"hint","title":"How it works","text":"Questions are worth different points. Your answers are saved as you go, so you can leave and come back. Passing completes this lesson."}
  ]$json$),
  ('sql-fundamentals', 'sql-basics-knowledge-check', 'SQL Basics Knowledge Check',
   'A short, timed check of SELECT, FROM, WHERE, ORDER BY, DISTINCT and NULL.', 10, 6, $json$[
    {"type":"paragraph","text":"Test your understanding of the SQL basics covered in this module. This is a conceptual check: you won’t run any queries here."},
    {"type":"callout","variant":"hint","title":"Timed","text":"This check has a time limit and a limited number of attempts. The timer runs on our server, so it keeps counting if you leave the page."}
  ]$json$)
) as v(module_slug, slug, title, summary, minutes, ord, content) on v.module_slug = m.slug
on conflict (module_id, slug) do update set
  title = excluded.title, summary = excluded.summary, lesson_type = excluded.lesson_type,
  completion_type = excluded.completion_type, estimated_minutes = excluded.estimated_minutes,
  sort_order = excluded.sort_order, is_required = excluded.is_required, content = excluded.content;

update public.lessons set sort_order = 7 where slug = 'grouping-and-aggregation';

-- -----------------------------------------------------------------------------
-- SQL challenge lessons (Phase 6). completion_type = 'challenge': the lesson completes when
-- every required SQL challenge on it has been passed (graded on the server). The challenges
-- themselves are generated into supabase/seed_sql.sql by `npm run content:sql`.
-- -----------------------------------------------------------------------------
insert into public.lessons (module_id, slug, title, summary, lesson_type, completion_type, estimated_minutes, xp_reward, sort_order, is_required, status, created_by, content)
select m.id, v.slug, v.title, v.summary, 'practical', 'challenge', v.minutes, 0, v.ord, true, 'published', null, v.content::jsonb
from public.modules m
join (values
  ('sql-fundamentals', 'selecting-columns', 'Selecting Data',
   'Choose which columns a query returns and give them clear names.', 15, 2, $json$[
    {"type":"paragraph","text":"`SELECT` lists the columns you want; `FROM` names the table. `*` means every column. Use `AS` to rename a column in the result: the data itself doesn't change."},
    {"type":"code","language":"sql","filename":"select.sql","code":"SELECT customer_name,\n       province AS customer_province\nFROM customers;"},
    {"type":"callout","variant":"hint","text":"In real projects, avoid SELECT * in saved queries: naming the columns you need makes queries faster and easier to read."},
    {"type":"sql_practice","dataset":"ubuntu-logistics","title":"Explore the customers table","instructions":"Look at the schema, run the query, then try selecting different columns.","starter_sql":"SELECT customer_name, industry\nFROM customers;"},
    {"type":"heading","text":"Challenges"},
    {"type":"paragraph","text":"Complete the three challenges below to finish this lesson. Your query is checked by the result it returns, so any correct query passes."}
  ]$json$),
  ('sql-fundamentals', 'filtering-data-with-where', 'Filtering Data with WHERE',
   'Return only the rows that match your conditions.', 20, 3, $json$[
    {"type":"heading","text":"The concept"},
    {"type":"paragraph","text":"Most questions are about *some* of the data: delayed shipments, customers in one province, shipments above a value. `WHERE` filters rows **before** they are returned, so only matching rows reach your result."},
    {"type":"code","language":"sql","filename":"syntax.sql","code":"SELECT column1, column2\nFROM table_name\nWHERE condition;"},
    {"type":"example","title":"Combining conditions","text":"Use `AND` when both conditions must be true and `OR` when either may be.","code":{"language":"sql","code":"SELECT shipment_id, destination, weight_kg\nFROM shipments\nWHERE destination = 'Cape Town'\n  AND weight_kg > 2000;"}},
    {"type":"table","columns":["Operator","Example"],"rows":[
      ["=, <>, <, >","revenue > 5000"],
      ["IN","province IN ('Gauteng', 'Limpopo')"],
      ["BETWEEN","shipment_date BETWEEN '2025-03-01' AND '2025-03-31'"],
      ["LIKE","customer_name LIKE '%Foods%'"],
      ["IS NULL","delivery_date IS NULL"]
    ]},
    {"type":"heading","text":"Common errors"},
    {"type":"list","style":"bullet","items":[
      "`WHERE delivery_date = NULL` never matches: comparisons with NULL are unknown, so use `IS NULL`.",
      "Text values need single quotes, and matching is case-sensitive: `'Delivered'` is not `'delivered'`.",
      "Mixing `AND` and `OR` without brackets changes the meaning: add parentheses to be explicit."
    ]},
    {"type":"callout","variant":"hint","title":"Dialect note","text":"Dates in the practice database are stored as text in YYYY-MM-DD format, which sorts and compares correctly. PostgreSQL and SQL Server have real date types, but the WHERE syntax is the same."},
    {"type":"sql_practice","dataset":"ubuntu-logistics","title":"Try it","instructions":"Change the condition and see how the rows change.","starter_sql":"SELECT shipment_id, status, delivery_date\nFROM shipments\nWHERE delivery_date IS NULL;"},
    {"type":"heading","text":"Challenges"},
    {"type":"paragraph","text":"Pass the three required challenges to complete this lesson. The fourth is optional practice."},
    {"type":"resources","title":"Further reading"}
  ]$json$),
  ('sql-fundamentals', 'sorting-results', 'Sorting and Limiting Results',
   'Order results with ORDER BY and keep the top rows with LIMIT.', 15, 4, $json$[
    {"type":"code","language":"sql","filename":"order-by.sql","code":"SELECT shipment_id, revenue\nFROM shipments\nORDER BY revenue DESC\nLIMIT 5;"},
    {"type":"paragraph","text":"`ORDER BY` sorts ascending by default; add `DESC` for descending. Later columns break ties. `LIMIT` returns only the first rows of the sorted result."},
    {"type":"callout","variant":"hint","title":"Dialect note","text":"SQL Server uses `SELECT TOP 5 …` instead of `LIMIT 5`. PostgreSQL, MySQL and SQLite all use LIMIT."},
    {"type":"sql_practice","dataset":"ubuntu-logistics","title":"Try it","starter_sql":"SELECT shipment_id, weight_kg\nFROM shipments\nORDER BY weight_kg DESC\nLIMIT 10;"},
    {"type":"heading","text":"Challenges"}
  ]$json$),
  ('sql-fundamentals', 'removing-duplicates', 'Removing Duplicates',
   'Return each value once with SELECT DISTINCT.', 10, 5, $json$[
    {"type":"paragraph","text":"A column like `destination` repeats for every shipment that goes to the same city. `SELECT DISTINCT` removes duplicate rows from the result, so each combination of the selected columns appears once."},
    {"type":"code","language":"sql","filename":"distinct.sql","code":"SELECT DISTINCT status\nFROM shipments;"},
    {"type":"callout","variant":"hint","text":"DISTINCT applies to the whole row: `SELECT DISTINCT origin, destination` returns each origin–destination pair once."},
    {"type":"sql_practice","dataset":"ubuntu-logistics","title":"Try it","starter_sql":"SELECT DISTINCT origin, destination\nFROM shipments\nORDER BY origin;"},
    {"type":"heading","text":"Challenge"}
  ]$json$),
  ('summarising-and-combining-data', 'aggregate-functions', 'Aggregate Functions',
   'Summarise many rows with COUNT, SUM, AVG, MIN and MAX.', 15, 1, $json$[
    {"type":"paragraph","text":"Aggregate functions turn many rows into one value: `COUNT(*)` counts rows, `SUM` adds values, `AVG` averages them and `MIN`/`MAX` find the extremes. NULL values are ignored (except by `COUNT(*)`)."},
    {"type":"code","language":"sql","filename":"aggregates.sql","code":"SELECT COUNT(*)      AS shipments,\n       SUM(revenue)  AS total_revenue,\n       MAX(weight_kg) AS heaviest_kg\nFROM shipments;"},
    {"type":"sql_practice","dataset":"ubuntu-logistics","title":"Try it","starter_sql":"SELECT MIN(shipment_date) AS first_shipment,\n       MAX(shipment_date) AS last_shipment\nFROM shipments;"},
    {"type":"heading","text":"Challenges"}
  ]$json$),
  ('summarising-and-combining-data', 'group-by', 'GROUP BY',
   'Calculate a summary for every group of rows.', 20, 2, $json$[
    {"type":"paragraph","text":"`GROUP BY` splits the rows into groups that share a value, and aggregate functions are then calculated **per group**. Every column in SELECT must either be in GROUP BY or inside an aggregate."},
    {"type":"code","language":"sql","filename":"group-by.sql","code":"SELECT destination, COUNT(*) AS shipments\nFROM shipments\nGROUP BY destination\nORDER BY shipments DESC;"},
    {"type":"callout","variant":"hint","text":"Filter rows **before** grouping with WHERE; filter groups **after** grouping with HAVING, e.g. `HAVING COUNT(*) > 20`."},
    {"type":"sql_practice","dataset":"ubuntu-logistics","title":"Try it","starter_sql":"SELECT status, ROUND(AVG(revenue), 2) AS avg_revenue\nFROM shipments\nGROUP BY status;"},
    {"type":"heading","text":"Challenges"}
  ]$json$),
  ('summarising-and-combining-data', 'joining-tables', 'JOINs',
   'Combine rows from related tables.', 25, 3, $json$[
    {"type":"paragraph","text":"`JOIN` combines rows from two tables where a condition matches, usually a key: `shipments.branch_id = branches.branch_id`. An **inner** JOIN keeps only matching rows; a **LEFT** JOIN keeps every row from the left table and fills unmatched columns with NULL."},
    {"type":"code","language":"sql","filename":"join.sql","code":"SELECT s.shipment_id, b.branch_name\nFROM shipments AS s\nJOIN branches AS b ON b.branch_id = s.branch_id;"},
    {"type":"callout","variant":"error","title":"Common mistake","text":"Forgetting the ON condition (or listing tables with a comma) pairs every row with every other row. 300 shipments × 40 customers is 12 000 rows!"},
    {"type":"sql_practice","dataset":"ubuntu-logistics","title":"Try it","starter_sql":"SELECT b.branch_name, COUNT(*) AS shipments\nFROM shipments AS s\nJOIN branches AS b ON b.branch_id = s.branch_id\nGROUP BY b.branch_name;"},
    {"type":"heading","text":"Challenges"}
  ]$json$)
) as v(module_slug, slug, title, summary, minutes, ord, content) on v.module_slug = m.slug
on conflict (module_id, slug) do update set
  title = excluded.title, summary = excluded.summary, lesson_type = excluded.lesson_type,
  completion_type = excluded.completion_type, estimated_minutes = excluded.estimated_minutes,
  sort_order = excluded.sort_order, is_required = excluded.is_required, content = excluded.content;

-- The filtering lesson is created above, after the general lesson resources, so attach its link here.
insert into public.lesson_resources (lesson_id, title, description, resource_type, resource_format, external_url, sort_order, created_by)
select l.id, 'PostgreSQL: the WHERE clause', 'Official documentation for WHERE conditions (the same syntax works in SQLite).', 'link', 'link',
       'https://www.postgresql.org/docs/current/queries-table-expressions.html#QUERIES-WHERE', 1, null
from public.lessons l
where l.slug = 'filtering-data-with-where'
  and not exists (select 1 from public.lesson_resources x where x.lesson_id = l.id and x.title = 'PostgreSQL: the WHERE clause');

-- Creates an assessment with its questions, options and answer keys from a JSON spec, then
-- publishes it (publishing validates the definition). Skips assessments that already exist
-- so learner attempts are never orphaned by re-running the seed.
create or replace function pg_temp.seed_assessment(p_lesson_slug text, p_title text, p_settings jsonb, p_questions jsonb)
returns void language plpgsql as $$
declare
  v_lesson uuid; v_a uuid; q jsonb; o jsonb; v_q uuid; v_o uuid; v_correct uuid[]; i int := 0; j int;
begin
  select id into v_lesson from public.lessons where slug = p_lesson_slug;
  if v_lesson is null or exists (select 1 from public.assessments where lesson_id = v_lesson and title = p_title) then return; end if;
  insert into public.assessments (lesson_id, title, description, assessment_type, pass_mark_percent, max_attempts,
         time_limit_seconds, shuffle_questions, shuffle_answers, show_answers_after_submission, show_explanations,
         required_for_completion, xp_reward, sort_order, status, created_by)
  values (v_lesson, p_title, p_settings ->> 'description', (p_settings ->> 'type')::public.assessment_type,
          (p_settings ->> 'pass')::int, (p_settings ->> 'max_attempts')::int, (p_settings ->> 'time_limit_seconds')::int,
          coalesce((p_settings ->> 'shuffle_questions')::boolean, false), coalesce((p_settings ->> 'shuffle_answers')::boolean, false),
          coalesce((p_settings ->> 'show_answers')::boolean, true), coalesce((p_settings ->> 'show_explanations')::boolean, true),
          coalesce((p_settings ->> 'required')::boolean, true), 0, 1, 'draft', null)
  returning id into v_a;
  for q in select * from jsonb_array_elements(p_questions) loop
    i := i + 1; j := 0; v_correct := '{}';
    insert into public.assessment_questions (assessment_id, question_type, prompt, code, points, sort_order)
    values (v_a, (q ->> 'type')::public.question_type, q ->> 'prompt', q -> 'code', coalesce((q ->> 'points')::int, 1), i)
    returning id into v_q;
    for o in select * from jsonb_array_elements(coalesce(q -> 'options', '[]'::jsonb)) loop
      j := j + 1;
      insert into public.assessment_question_options (question_id, option_text, sort_order) values (v_q, o ->> 'text', j) returning id into v_o;
      if coalesce((o ->> 'correct')::boolean, false) then v_correct := v_correct || v_o; end if;
    end loop;
    insert into public.assessment_question_keys (question_id, correct_option_ids, accepted_answers, explanation)
    values (v_q, v_correct, coalesce(array(select jsonb_array_elements_text(q -> 'accepted')), '{}'), q ->> 'explanation');
  end loop;
  update public.assessments set status = 'published' where id = v_a;
end $$;

-- Optional practice quiz on a manual lesson (doesn't affect completion).
update public.assessments a set title = 'KPI Quick Check', assessment_type = 'knowledge_check', required_for_completion = false,
       description = 'Three optional practice questions. They don’t affect your progress.'
from public.lessons l where l.id = a.lesson_id and l.slug = 'understanding-kpis' and a.title = 'KPI check';

select pg_temp.seed_assessment('understanding-kpis', 'KPI Quick Check',
  '{"type":"knowledge_check","pass":70,"required":false,"shuffle_answers":true,"description":"Three optional practice questions. They don’t affect your progress."}',
  $json$[
    {"type":"single_choice","prompt":"Which of these is the best KPI for an online shop's checkout performance?","options":[
      {"text":"Number of products in the catalogue"},{"text":"Conversion rate","correct":true},{"text":"Number of employees"}],
     "explanation":"Conversion rate directly measures how many visits turn into orders."},
    {"type":"true_false","prompt":"A KPI should be calculated the same way every time it is reported.","options":[{"text":"True","correct":true},{"text":"False"}],
     "explanation":"Consistency is what makes a KPI comparable over time."},
    {"type":"single_choice","prompt":"Average order value is calculated as…","options":[
      {"text":"orders ÷ revenue"},{"text":"revenue ÷ orders","correct":true},{"text":"revenue − orders"}],
     "explanation":"Divide total revenue by the number of orders."}
  ]$json$);

select pg_temp.seed_assessment('data-fundamentals-knowledge-check', 'Data Fundamentals Knowledge Check',
  '{"type":"knowledge_check","pass":70,"required":true,"shuffle_questions":true,"shuffle_answers":true,"show_answers":true,"show_explanations":true,"description":"Ten questions on the Data Fundamentals course. Questions are worth 1 or 2 points."}',
  $json$[
    {"type":"single_choice","prompt":"Which step of the data analysis process comes first?","options":[
      {"text":"Analyse"},{"text":"Ask","correct":true},{"text":"Share"},{"text":"Process"}],
     "explanation":"Every analysis starts by defining the question and how the answer will be used. Without a clear question, it's impossible to know which data matters."},
    {"type":"single_choice","prompt":"Which type of analysis answers the question “Why did it happen?”","options":[
      {"text":"Descriptive"},{"text":"Diagnostic","correct":true},{"text":"Predictive"},{"text":"Prescriptive"}],
     "explanation":"Diagnostic analysis drills into data to explain causes. Descriptive analysis reports what happened; predictive and prescriptive look forward."},
    {"type":"true_false","prompt":"In a tidy dataset, each row is one record and each column is one attribute of that record.","options":[{"text":"True","correct":true},{"text":"False"}],
     "explanation":"That's the definition of tidy data: one observation per row, one variable per column, one value per cell."},
    {"type":"multiple_choice","points":2,"prompt":"Which of these are usually structured data? Select all that apply.","options":[
      {"text":"A sales table in a database","correct":true},{"text":"Customer emails"},{"text":"A spreadsheet of CRM records","correct":true},{"text":"Product photos"}],
     "explanation":"Structured data fits into rows and columns, like database tables and spreadsheets. Emails and images have no predefined model, so they are unstructured."},
    {"type":"single_choice","prompt":"What happens when numbers are stored as text, for example \"1,200\"?","options":[
      {"text":"They sort alphabetically and can't be summed","correct":true},{"text":"Spreadsheets convert them automatically every time"},{"text":"They are ignored by every tool"},{"text":"They create duplicate rows"}],
     "explanation":"Text values sort character by character (\"1,200\" before \"900\") and aren't included in sums, so convert them to numbers before analysing."},
    {"type":"multiple_choice","points":2,"prompt":"Which of these are common data quality problems? Select all that apply.","options":[
      {"text":"Missing values","correct":true},{"text":"Duplicate records","correct":true},{"text":"Inconsistent formats such as UK and U.K.","correct":true},{"text":"Summarising data with a pivot table"}],
     "explanation":"Missing values, duplicates and inconsistent formats all distort results. A pivot table is an analysis tool, not a quality problem."},
    {"type":"short_answer","prompt":"What does the abbreviation KPI stand for?","accepted":["Key performance indicator","Key performance indicators"],
     "explanation":"KPI stands for key performance indicator: a measurable value that shows how well an objective is being achieved."},
    {"type":"true_false","prompt":"Page views are usually a better KPI than conversions for measuring sales success.","options":[{"text":"True"},{"text":"False","correct":true}],
     "explanation":"Page views are a vanity metric. Conversions measure the outcome the business actually cares about."},
    {"type":"single_choice","prompt":"How is average order value calculated?","options":[
      {"text":"Total revenue ÷ number of orders","correct":true},{"text":"Number of orders ÷ total revenue"},{"text":"Total revenue − number of orders"},{"text":"Number of customers ÷ number of orders"}],
     "explanation":"Average order value = total revenue divided by the number of orders."},
    {"type":"short_answer","prompt":"A column that only holds the values true and false has which data type?","accepted":["Boolean","Bool"],
     "explanation":"True/false values are booleans. They're useful for filtering and counting."}
  ]$json$);

select pg_temp.seed_assessment('sql-basics-knowledge-check', 'SQL Basics Knowledge Check',
  '{"type":"knowledge_check","pass":75,"max_attempts":3,"time_limit_seconds":600,"required":true,"shuffle_questions":true,"shuffle_answers":true,"show_answers":false,"show_explanations":false,"description":"Seven conceptual questions on SQL basics. 10-minute time limit, 3 attempts."}',
  $json$[
    {"type":"single_choice","prompt":"Which SQL clause is primarily used to filter individual rows?","options":[
      {"text":"GROUP BY"},{"text":"HAVING"},{"text":"WHERE","correct":true},{"text":"ORDER BY"}],
     "explanation":"WHERE filters rows before grouping and aggregation. HAVING is normally used to filter groups after aggregation."},
    {"type":"single_choice","prompt":"Which clause names the table a query reads from?","options":[
      {"text":"SELECT"},{"text":"FROM","correct":true},{"text":"WHERE"},{"text":"LIMIT"}],
     "explanation":"FROM names the table; SELECT lists the columns to return."},
    {"type":"short_answer","prompt":"Which SQL keyword removes duplicate rows from a result?","accepted":["DISTINCT"],
     "explanation":"SELECT DISTINCT returns each unique row once."},
    {"type":"true_false","prompt":"WHERE email = NULL returns the rows where email is missing.","options":[{"text":"True"},{"text":"False","correct":true}],
     "explanation":"Comparisons with NULL are unknown, so they never match. Use IS NULL instead."},
    {"type":"multiple_choice","points":2,"prompt":"Which of these are SQL aggregate functions? Select all that apply.","options":[
      {"text":"SUM","correct":true},{"text":"AVG","correct":true},{"text":"WHERE"},{"text":"COUNT","correct":true}],
     "explanation":"SUM, AVG and COUNT aggregate many rows into one value. WHERE is a clause, not a function."},
    {"type":"single_choice","prompt":"In what order does ORDER BY sort results by default?","options":[
      {"text":"Ascending","correct":true},{"text":"Descending"},{"text":"Random"},{"text":"By primary key"}],
     "explanation":"ORDER BY is ascending unless you add DESC."},
    {"type":"single_choice","prompt":"What does this query return?","code":{"language":"sql","code":"SELECT name\nFROM products\nORDER BY price DESC\nLIMIT 1;"},"options":[
      {"text":"The name of the most expensive product","correct":true},{"text":"The name of the cheapest product"},{"text":"Every product name, most expensive first"},{"text":"The first product added to the table"}],
     "explanation":"Sorting by price descending puts the most expensive product first, and LIMIT 1 keeps only that row."}
  ]$json$);

-- The Phase 1 placeholder exercise (sample "shop" dataset) is replaced by the Phase 6 SQL
-- challenges in seed_sql.sql. It's archived rather than deleted.
update public.exercises set status = 'archived' where title = 'Customers in Amsterdam' and slug is null;

-- -----------------------------------------------------------------------------
-- Practical project lessons (Phase 7). completion_type = 'project': the lesson completes when
-- its required project passes manual review. Project content lives in seed_projects.sql.
-- -----------------------------------------------------------------------------
insert into public.lessons (module_id, slug, title, summary, lesson_type, completion_type, estimated_minutes, xp_reward, sort_order, is_required, status, created_by, content)
select m.id, v.slug, v.title, v.summary, 'project', 'project', v.minutes, 0, case when v.slug = 'mzansi-commerce-capstone' then 2 else 1 end, true, 'published', null, v.content::jsonb
from public.modules m
join (values
  ('excel-practical-project', 'mzansi-retail-sales-analysis', 'Project: Mzansi Retail Sales Analysis',
   'Clean a raw sales extract, analyse performance and build a management summary in Excel.', 360, $json$[
    {"type":"paragraph","text":"This practical project brings together everything from Excel Essentials. You'll work with a realistic (synthetic) sales extract, clean it, analyse it and present what you find."},
    {"type":"callout","variant":"hint","title":"How it works","text":"Read the brief, download the dataset, build your workbook and submit it here. A reviewer scores it against the published rubric. Passing completes this lesson."}
  ]$json$),
  ('power-bi-practical-project', 'ubuntu-logistics-operations-dashboard', 'Project: Ubuntu Logistics Operations Dashboard',
   'Prepare and model shipment data, write DAX measures and build an operations report in Power BI.', 600, $json$[
    {"type":"paragraph","text":"This practical project brings together the Power BI workflow: loading and cleaning data, modelling it, writing measures and designing a report people can use."},
    {"type":"callout","variant":"hint","title":"How it works","text":"Read the brief, download the data files, build your report in Power BI Desktop and submit the .pbix file here. A reviewer scores it against the published rubric. Passing completes this lesson."}
  ]$json$),
  ('capstone-project', 'mzansi-commerce-capstone', 'Capstone: Mzansi Commerce Performance Analysis',
   'Investigate a multi-channel retailer’s performance with Excel, SQL and Power BI, and present your findings to management.', 960, $json$[
    {"type":"paragraph","text":"This is the Data Analyst capstone. You'll receive a business problem, five related datasets and management's objectives, and decide for yourself how to prepare, query, model and present the data."},
    {"type":"callout","variant":"hint","title":"How it works","text":"Read the brief and the rubric, download the data, do the work in Excel, a SQL tool and Power BI Desktop, then submit your files with your findings and recommendations. A reviewer scores it. Passing completes this lesson and the Data Analyst path."}
  ]$json$)
) as v(module_slug, slug, title, summary, minutes, content) on v.module_slug = m.slug
on conflict (module_id, slug) do update set
  title = excluded.title, summary = excluded.summary, lesson_type = excluded.lesson_type,
  completion_type = excluded.completion_type, estimated_minutes = excluded.estimated_minutes,
  sort_order = excluded.sort_order, is_required = excluded.is_required, content = excluded.content;

-- Each project module opens once the course's teaching module is complete.
insert into public.module_prerequisites (module_id, required_module_id)
select m.id, r.id
from (values ('excel-practical-project', 'excel-essentials'), ('power-bi-practical-project', 'getting-started-with-power-bi')) as v(module_slug, required_slug)
join public.modules m on m.slug = v.module_slug
join public.modules r on r.slug = v.required_slug
on conflict do nothing;

-- The capstone opens only when every earlier course is complete, which includes passing both
-- practical projects (they are required lessons of the Excel and Power BI courses).
insert into public.course_prerequisites (course_id, required_course_id)
select cap.id, c.id
from public.courses cap
join public.courses c on c.path_id = cap.path_id and c.sort_order < cap.sort_order and c.status = 'published'
where cap.slug = 'data-analyst-capstone'
on conflict do nothing;

-- The Phase 1 placeholder project (no lesson, no rubric) is superseded by the Phase 7 projects
-- and archived rather than deleted.
update public.projects set status = 'archived' where slug = 'retail-sales-analysis';

-- -----------------------------------------------------------------------------
-- Achievements
-- -----------------------------------------------------------------------------
insert into public.achievements (slug, title, description, icon, xp_reward, criteria, sort_order, status) values
  ('first-lesson',   'First Steps',        'Complete your first lesson.',            '🚀', 10,  '{"type":"lessons_completed","threshold":1}',  1, 'published'),
  ('five-lessons',   'Getting Into It',    'Complete five lessons.',                 '📘', 25,  '{"type":"lessons_completed","threshold":5}',  2, 'published'),
  ('first-course',   'Course Complete',    'Finish every lesson in a course.',       '🏁', 50,  '{"type":"courses_completed","threshold":1}',  3, 'published'),
  ('streak-3',       'On a Roll',          'Learn three days in a row.',             '🔥', 15,  '{"type":"streak_days","threshold":3}',        4, 'published'),
  ('streak-7',       'Week Warrior',       'Learn seven days in a row.',             '⚡', 50,  '{"type":"streak_days","threshold":7}',        5, 'published'),
  ('xp-250',         'Quarter Thousand',   'Earn 250 XP.',                           '⭐', 0,   '{"type":"xp_total","threshold":250}',         6, 'published')
on conflict (slug) do nothing;
