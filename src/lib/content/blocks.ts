import { z } from "zod";

/**
 * Lesson content model.
 *
 * Lessons store their content as an ordered JSON array of typed blocks (lessons.content).
 * This schema is the contract between the database / future admin CMS and the renderer:
 * every block is validated before rendering, and invalid blocks are skipped (never trusted).
 *
 * Content is never rendered as HTML. Text fields support a tiny inline syntax
 * (**bold**, *italic*, `code`) that is turned into React elements, so stored content
 * can't inject scripts. URLs must be https, and videos only embed from an allowlist.
 */
const text = z.string().min(1).max(10_000);

/** https URLs only: blocks javascript:, data:, http: and relative tricks. */
export const safeUrl = z
  .string()
  .max(2000)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === "https:" && !!u.hostname && !u.username && !u.password;
    } catch {
      return false;
    }
  }, "Must be an https URL");

const codeSample = z.object({ language: z.string().max(20).default("text"), code: z.string().min(1).max(20_000) });

export const headingBlock = z.object({ type: z.literal("heading"), text, level: z.union([z.literal(2), z.literal(3)]).optional() });
export const paragraphBlock = z.object({ type: z.literal("paragraph"), text });
export const listBlock = z.object({
  type: z.literal("list"),
  style: z.enum(["bullet", "number"]).default("bullet"),
  items: z.array(text).min(1).max(100),
});
export const calloutBlock = z.object({
  type: z.literal("callout"),
  variant: z.enum(["hint", "success", "error"]).default("hint"),
  title: z.string().max(120).optional(),
  text,
});
export const codeBlock = z.object({
  type: z.literal("code"),
  language: z.string().max(20).default("text"),
  filename: z.string().max(80).optional(),
  code: z.string().min(1).max(20_000),
});
export const tableBlock = z.object({
  type: z.literal("table"),
  caption: z.string().max(200).optional(),
  columns: z.array(z.string().max(200)).min(1).max(12),
  rows: z.array(z.array(z.string().max(500)).max(12)).max(200),
});
export const keyTermsBlock = z.object({
  type: z.literal("key_terms"),
  items: z.array(z.object({ term: z.string().min(1).max(120), definition: text })).min(1).max(50),
});
/** A worked example: title plus explanation and/or a code sample. */
export const exampleBlock = z
  .object({ type: z.literal("example"), title: z.string().min(1).max(160), text: text.optional(), code: codeSample.optional() })
  .refine((b) => b.text || b.code, "An example needs text or code");
export const imageBlock = z.object({
  type: z.literal("image"),
  src: safeUrl,
  alt: z.string().min(1, "Images need alt text").max(300),
  caption: z.string().max(300).optional(),
});
/** Videos: a meaningful title (used as the player's accessible name) and an optional transcript. */
export const videoBlock = z.object({ type: z.literal("video"), title: z.string().min(1).max(160), url: safeUrl, transcript: z.string().max(20000).optional() });
export const linkBlock = z.object({
  type: z.literal("link"),
  url: safeUrl,
  title: z.string().min(1).max(160),
  description: z.string().max(300).optional(),
});
/** Interactive SQL practice on an approved training dataset (runs in the browser; never graded). */
export const sqlPracticeBlock = z.object({
  type: z.literal("sql_practice"),
  dataset: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60),
  title: z.string().max(120).optional(),
  instructions: z.string().max(1000).optional(),
  starter_sql: z.string().max(5000).default("SELECT *\nFROM \nLIMIT 10;"),
});
/** Placeholder that renders the lesson's resources (lesson_resources) at this position. */
export const resourcesBlock = z.object({ type: z.literal("resources"), title: z.string().max(120).optional() });

export const contentBlock = z.discriminatedUnion("type", [
  headingBlock,
  paragraphBlock,
  listBlock,
  calloutBlock,
  codeBlock,
  tableBlock,
  keyTermsBlock,
  exampleBlock,
  imageBlock,
  videoBlock,
  linkBlock,
  resourcesBlock,
  sqlPracticeBlock,
]);

export type ContentBlock = z.infer<typeof contentBlock>;
export const BLOCK_TYPES = contentBlock.options.map((o) => o.shape.type.value);

export type ParsedContent = {
  blocks: ContentBlock[];
  /** Number of blocks that failed validation and were skipped. */
  invalidCount: number;
};

/** Validates each block independently so one bad block doesn't hide a whole lesson. */
export function parseContent(raw: unknown): ParsedContent {
  if (!Array.isArray(raw)) return { blocks: [], invalidCount: raw == null ? 0 : 1 };
  const blocks: ContentBlock[] = [];
  let invalidCount = 0;
  for (const item of raw) {
    const result = contentBlock.safeParse(item);
    if (result.success) blocks.push(result.data);
    else invalidCount += 1;
  }
  return { blocks, invalidCount };
}

/**
 * Turns an allowlisted video URL into a privacy-friendly embed URL.
 * Only YouTube and Vimeo are embedded, and only by a validated video id; anything else
 * returns null and the renderer shows a plain external link instead of an iframe.
 */
export function videoEmbed(url: string): { provider: "youtube" | "vimeo"; src: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "").replace(/^m\./, "");
  let id: string | null = null;
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = u.pathname === "/watch" ? u.searchParams.get("v") : (u.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1] ?? null);
    if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) return { provider: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}` };
    return null;
  }
  if (host === "youtu.be") {
    id = u.pathname.slice(1);
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? { provider: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}` } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    id = u.pathname.match(/(?:^|\/)(\d{6,12})(?:$|\/)/)?.[1] ?? null;
    return id ? { provider: "vimeo", src: `https://player.vimeo.com/video/${id}?dnt=1` } : null;
  }
  return null;
}
