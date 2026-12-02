/** Learning-resource file types admins may upload (extension → stored format, MIME and signature). */
export const RESOURCE_TYPES: Record<string, { format: "pdf" | "spreadsheet" | "csv" | "dataset" | "document" | "image" | "other"; mime: string; magic?: string; text?: boolean }> = {
  pdf: { format: "pdf", mime: "application/pdf", magic: "25504446" },
  csv: { format: "csv", mime: "text/csv", text: true },
  txt: { format: "document", mime: "text/plain", text: true },
  xlsx: { format: "spreadsheet", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: "504b0304" },
  docx: { format: "document", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: "504b0304" },
  pptx: { format: "document", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: "504b0304" },
  zip: { format: "dataset", mime: "application/zip", magic: "504b0304" },
  sqlite: { format: "dataset", mime: "application/vnd.sqlite3", magic: "53514c69746520666f726d6174203300" },
  png: { format: "image", mime: "image/png", magic: "89504e470d0a1a0a" },
  jpg: { format: "image", mime: "image/jpeg", magic: "ffd8ff" },
  jpeg: { format: "image", mime: "image/jpeg", magic: "ffd8ff" },
  webp: { format: "image", mime: "image/webp", magic: "52494646" },
  gif: { format: "image", mime: "image/gif", magic: "47494638" },
};
export const RESOURCE_ACCEPT = Object.keys(RESOURCE_TYPES).map((e) => `.${e}`).join(",");
