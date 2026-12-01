/**
 * File rules for project uploads, shared by the browser (fast feedback before uploading) and
 * the server (signature check after uploading). The database enforces extension, size and
 * file-count rules again when an upload is registered; nothing here is trusted on its own.
 */

export type DeliverableRules = {
  allowedExtensions: string[];
  maxSizeBytes: number;
  maxFiles: number;
};

export function fileExtension(name: string): string | null {
  const m = /\.([A-Za-z0-9]+)$/.exec(name.trim());
  return m?.[1] ? m[1].toLowerCase() : null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  const mb = n / (1024 * 1024);
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

export const acceptAttribute = (exts: string[]) => exts.map((e) => `.${e}`).join(",");

/** Returns a learner-facing problem with the chosen file, or null if it can be uploaded. */
export function checkFileChoice(file: { name: string; size: number }, rules: DeliverableRules, filesAlready: number): string | null {
  const ext = fileExtension(file.name);
  const allowed = rules.allowedExtensions.map((e) => `.${e}`).join(", ");
  if (filesAlready >= rules.maxFiles) return rules.maxFiles === 1 ? "Remove the current file before uploading a new one." : `You can upload at most ${rules.maxFiles} files here.`;
  if (!ext) return `This file has no extension. Allowed: ${allowed}.`;
  if (ext === "xlsm") return "Macro-enabled workbooks (.xlsm) aren't accepted. Save a copy as .xlsx and upload that.";
  if (!rules.allowedExtensions.includes(ext)) return `.${ext} files aren't accepted here. Allowed: ${allowed}.`;
  if (file.size <= 0) return "This file is empty.";
  if (file.size > rules.maxSizeBytes) return `This file is ${formatBytes(file.size)}. The limit is ${formatBytes(rules.maxSizeBytes)}.`;
  return null;
}

/** True when the first bytes of a file match the expected signature (hex, e.g. "504b0304"). */
export function matchesSignature(firstBytes: Uint8Array, magicHex: string): boolean {
  if (!/^([0-9a-f]{2})+$/.test(magicHex)) return false;
  const expected = magicHex.match(/../g)!.map((h) => parseInt(h, 16));
  if (firstBytes.length < expected.length) return false;
  return expected.every((b, i) => firstBytes[i] === b);
}

/**
 * True when the bytes look like a plain UTF-8 text file (e.g. a .sql script): valid UTF-8 and
 * no NUL or other binary control characters. A partial multi-byte character at the very end
 * (the sample may be cut mid-character) is allowed.
 */
export function isPlainText(bytes: Uint8Array): boolean {
  if (!bytes.length) return false;
  if (bytes.some((b) => b === 0 || (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d && b !== 0x0c))) return false;
  try {
    // stream: true tolerates only an incomplete final character; any invalid byte still throws.
    new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch {
    return false;
  }
}
