/** Learner-facing dataset metadata (sql_datasets.schema). */
export type DatasetColumn = { name: string; type: string; primary_key?: boolean; references?: string; note?: string };
export type DatasetTable = { name: string; description?: string; row_count?: number; columns: DatasetColumn[] };
export type DatasetSchema = { tables: DatasetTable[] };

export type DatasetInfo = {
  id: string;
  slug: string;
  version: number;
  name: string;
  description: string | null;
  /** Public URL of the dataset SQL loaded by the browser engine. */
  assetPath: string;
  schema: DatasetSchema;
};

export const SQL_CATEGORY_LABELS: Record<string, string> = {
  select_columns: "Select columns",
  filter_rows: "Filter rows",
  sort_results: "Sort results",
  remove_duplicates: "Remove duplicates",
  aggregate: "Aggregate values",
  group_results: "Group results",
  filter_groups: "Filter groups",
  classify_rows: "Classify rows",
  join_tables: "Join tables",
  null_handling: "Work with NULL",
  subqueries: "Subqueries",
};
