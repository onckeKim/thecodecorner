-- Test-only curriculum fixtures, loaded by scripts/test-db.sh after the seeds.
-- Never part of a production seed.

-- A draft lesson used to test that unpublished content is invisible and can't be completed.
insert into public.lessons (module_id, slug, title, summary, sort_order, status, created_by, content)
select m.id, 'grouping-and-aggregation', 'Grouping and Aggregation', 'GROUP BY, COUNT, SUM and HAVING. Coming soon.', 5, 'draft', null,
       '[{"type":"paragraph","text":"Draft content."}]'::jsonb
from public.modules m where m.slug = 'sql-fundamentals'
on conflict (module_id, slug) do nothing;
