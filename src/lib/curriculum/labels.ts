import type { LessonType, ResourceFormat } from "@/types/database";

export const LESSON_TYPE_LABELS: Record<LessonType, string> = {
  reading: "Reading",
  video: "Video",
  practical: "Practical",
  resource: "Resource",
  mixed: "Mixed",
  exercise: "Exercise",
  quiz: "Quiz",
  project: "Project",
};

export const RESOURCE_FORMAT_LABELS: Record<ResourceFormat, string> = {
  pdf: "PDF",
  spreadsheet: "Spreadsheet",
  csv: "CSV",
  dataset: "Dataset",
  document: "Document",
  image: "Image",
  link: "Link",
  other: "File",
};

export function formatBytes(bytes: number | null | undefined): string | null {
  if (bytes == null || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / (1024 * 102.4)) / 10} MB`;
}
