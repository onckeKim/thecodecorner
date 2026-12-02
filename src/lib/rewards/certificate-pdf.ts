import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/**
 * Builds a certificate PDF from the certificate's issued snapshot. Everything printed comes
 * from the stored record (holder name, path title, dates, number), never from the learner's
 * current profile, and the document metadata is fixed, so the same certificate always
 * produces the same bytes no matter how often it is downloaded.
 *
 * Wording rule: The Code Corner is not an accredited institution, so the certificate says
 * what was completed on the platform and nothing about accreditation, qualifications or
 * professional standing.
 */
export type CertificatePdfInput = {
  holderName: string;
  pathTitle: string;
  certificateNumber: string;
  completedAt: string;
  issuedAt: string;
  verificationUrl: string;
  status: "active" | "revoked" | "superseded";
  /** Issuer named in the footer (platform setting certificate_issuer_name). */
  issuer?: string;
};

export const CERTIFICATE_TEMPLATE_VERSION = 1;

const ACCENT = rgb(0x34 / 255, 0x57 / 255, 0xd5 / 255);
const INK = rgb(0x0f / 255, 0x17 / 255, 0x2a / 255);
const MUTED = rgb(0x5b / 255, 0x64 / 255, 0x78 / 255);
const BORDER = rgb(0xd5 / 255, 0xda / 255, 0xe6 / 255);
const SOFT = rgb(0xee / 255, 0xf1 / 255, 0xfc / 255);
const WARN = rgb(0xb4 / 255, 0x23 / 255, 0x18 / 255);

/** Dates on the certificate: "4 March 2026", in the platform time zone. */
export function certificateDate(iso: string): string {
  return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Johannesburg" }).format(new Date(iso));
}

/**
 * The standard PDF fonts only cover Windows-1252. Characters outside it (e.g. "ễ") are
 * reduced to their base letter rather than failing the download; anything else unknown
 * becomes "?". The stored record keeps the exact name.
 */
export function pdfSafeText(text: string, font: PDFFont): string {
  const supported = new Set(font.getCharacterSet());
  let out = "";
  for (const ch of text.normalize("NFC")) {
    if (supported.has(ch.codePointAt(0)!)) { out += ch; continue; }
    const base = ch.normalize("NFD").replace(/\p{M}/gu, "");
    out += [...base].every((c) => supported.has(c.codePointAt(0)!)) && base ? base : "?";
  }
  return out;
}

function centred(page: PDFPage, text: string, y: number, font: PDFFont, size: number, color = INK, maxWidth = 640) {
  let s = size;
  while (font.widthOfTextAtSize(text, s) > maxWidth && s > 10) s -= 1;
  const w = font.widthOfTextAtSize(text, s);
  page.drawText(text, { x: (page.getWidth() - w) / 2, y, size: s, font, color });
}

export async function buildCertificatePdf(input: CertificatePdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const fixed = new Date(input.issuedAt);
  doc.setTitle(`Certificate of Completion ${input.certificateNumber}`, { showInWindowTitleBar: true });
  doc.setAuthor("The Code Corner");
  doc.setSubject(`${input.pathTitle} learning path`);
  doc.setCreator("The Code Corner");
  doc.setProducer("The Code Corner certificate template v" + CERTIFICATE_TEMPLATE_VERSION);
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);

  const page = doc.addPage([842, 595]); // A4 landscape
  const [regular, bold, mono] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedFont(StandardFonts.Courier),
  ]);
  const W = page.getWidth();
  const H = page.getHeight();

  page.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: BORDER, borderWidth: 1.5 });
  page.drawRectangle({ x: 24, y: H - 32, width: W - 48, height: 8, color: ACCENT });

  centred(page, "THE CODE CORNER", H - 92, bold, 14, ACCENT);
  centred(page, "Certificate of Completion", H - 148, bold, 38, INK);
  centred(page, "This certifies that", H - 196, regular, 13, MUTED);
  centred(page, pdfSafeText(input.holderName, bold), H - 248, bold, 34, INK);
  page.drawLine({ start: { x: W / 2 - 200, y: H - 262 }, end: { x: W / 2 + 200, y: H - 262 }, thickness: 1, color: BORDER });
  centred(page, "has completed the", H - 296, regular, 13, MUTED);
  centred(page, pdfSafeText(`${input.pathTitle} learning path`, bold), H - 332, bold, 24, INK);
  centred(page, "on The Code Corner learning platform, including its required courses, assessments and projects.", H - 362, regular, 11.5, MUTED);

  // Details panel
  const panelY = 92;
  page.drawRectangle({ x: 96, y: panelY, width: W - 192, height: 84, color: SOFT });
  const cols = [
    { label: "COMPLETED", value: certificateDate(input.completedAt), font: bold },
    { label: "ISSUED", value: certificateDate(input.issuedAt), font: bold },
    { label: "CERTIFICATE NO.", value: input.certificateNumber, font: mono },
  ];
  const colW = (W - 192) / cols.length;
  cols.forEach((c, i) => {
    const cx = 96 + colW * i + colW / 2;
    const lw = regular.widthOfTextAtSize(c.label, 8.5);
    page.drawText(c.label, { x: cx - lw / 2, y: panelY + 54, size: 8.5, font: regular, color: MUTED });
    const vw = c.font.widthOfTextAtSize(c.value, 13);
    page.drawText(c.value, { x: cx - vw / 2, y: panelY + 30, size: 13, font: c.font, color: INK });
  });

  centred(page, `Verify this certificate at ${input.verificationUrl}`, 64, regular, 9.5, MUTED, 760);
  centred(page, pdfSafeText(`Issued by ${input.issuer || "The Code Corner"}. This certificate confirms completion of platform coursework and is not an accredited qualification.`, regular), 48, regular, 8, MUTED, 760);

  if (input.status !== "active") {
    const label = input.status === "revoked" ? "REVOKED - NOT VALID" : "SUPERSEDED - NOT VALID";
    const w = bold.widthOfTextAtSize(label, 44);
    page.drawText(label, { x: (W - w) / 2, y: H / 2 - 10, size: 44, font: bold, color: WARN, opacity: 0.35 });
  }

  return doc.save({ useObjectStreams: false });
}
