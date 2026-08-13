import PDFDocument from "pdfkit";
import type { SailotechResumeFormat } from "./matcher";

/** Reads native pixel dimensions straight from PNG/JPEG bytes — pdfkit only exposes this via an
 *  internal (untyped) API, so it's cheaper and more reliable to just read the format's own header.
 *  Falls back to a square guess if the format isn't recognized, which just means a right-aligned
 *  logo renders slightly mis-proportioned rather than throwing. */
function readImageDimensions(buf: Buffer): { width: number; height: number } {
  // PNG: 8-byte signature, then a 4-byte chunk length + "IHDR", then width/height as big-endian
  // uint32s starting at byte 16.
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString("ascii", 12, 16) === "IHDR") {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // JPEG: walk the marker segments looking for a Start-Of-Frame marker (0xC0-0xCF, excluding the
  // DHT/JPG/DAC markers), which encodes height then width as big-endian uint16s.
  if (buf.length > 4 && buf.readUInt16BE(0) === 0xffd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      const isSOF = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      const segmentLength = buf.readUInt16BE(offset + 2);
      if (isSOF) {
        return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
      }
      offset += 2 + segmentLength;
    }
  }
  return { width: 1, height: 1 };
}

const GOLD = "#E7B022";
const INK = "#1A1A1A";
const MUTED = "#6B6255";
const RULE_BLUE = "#2E75B6";
const ZEBRA = "#F2F2F2";

/**
 * Builds the "no resume text on file" fallback shape directly from a Submission's own structured
 * fields — used when there's nothing to send the AI reformatter (extraction never ran, or it's a
 * fully manually-entered candidate). Deliberately never invents a job title, employer, or date it
 * doesn't have; a thin export beats a fabricated one.
 */
export function fallbackSailotechResumeFormat(fields: {
  currentEmployer: string | null;
  totalExperience: string | null;
  education: string | null;
  skills: string | null;
  certifications: string | null;
  comments: string | null;
}): SailotechResumeFormat {
  return {
    professionalSummary: fields.comments ?? "",
    coreSkills: (fields.skills ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    workExperience: fields.currentEmployer
      ? [{ title: "", company: fields.currentEmployer, location: "", dates: fields.totalExperience ?? "", bullets: [], subGroups: [] }]
      : [],
    technicalTools: [],
    education: fields.education ? [{ degree: fields.education, institution: "", dates: "", note: "" }] : [],
    activeCertifications: (fields.certifications ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((name) => ({ name, issuer: "", date: "" })),
    languages: [],
  };
}

/** True if the formatted resume has genuinely nothing in it — every section empty. Used to show a
 *  softer "not enough profile data yet" note instead of a mostly-blank multi-page PDF. */
export function isEmptySailotechResumeFormat(f: SailotechResumeFormat): boolean {
  return (
    !f.professionalSummary &&
    f.coreSkills.length === 0 &&
    f.workExperience.length === 0 &&
    f.technicalTools.length === 0 &&
    f.education.length === 0 &&
    f.activeCertifications.length === 0 &&
    f.languages.length === 0
  );
}

/**
 * Renders the Sailotech-branded candidate resume PDF, matching the reference document's own
 * layout: a full-width gold bar and large logo lockup on the cover, a smaller repeated lockup on
 * every continuation page, black section headings with a blue rule, a two-column "Core Skills"
 * grid, pipe-formatted experience headers, and a "CONFIDENTIAL" footer on every page.
 */
export async function buildSailotechResumePdf(data: {
  candidateName: string;
  currentLocation: string | null;
  format: SailotechResumeFormat;
  /** The real Sailotech logo lockup image (decoded from app_settings.logo_base64). Falls back to
   *  no logo at all if the DB has none stored, which should only happen pre-migration. */
  logo?: { buffer: Buffer; mime: string } | null;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = 48;
    const right = doc.page.width - 48;
    const contentWidth = right - left;
    const TOP_BAR_H = 7;

    function topBar() {
      doc.rect(0, 0, doc.page.width, TOP_BAR_H).fill(GOLD);
    }

    /** The real Sailotech logo lockup (icon + wordmark + tagline, one image straight from the DB),
     *  right-aligned, sized by height at its own native aspect ratio (measured directly from the
     *  image bytes — no need to track/store it separately, and it stays correct even if an admin
     *  later swaps in a differently-shaped logo via Settings). */
    function logoLockup(height: number, topY: number): number {
      if (data.logo) {
        try {
          const { width: nativeW, height: nativeH } = readImageDimensions(data.logo.buffer);
          const width = height * (nativeW / nativeH);
          doc.image(data.logo.buffer, right - width, topY, { height });
        } catch {
          // A corrupt/unsupported stored image should never take down the whole export — the rest
          // of the document is still a complete, correctly-branded export without it.
        }
      }
      return topY + height;
    }

    /** Cover page: full-width gold bar, large logo lockup with generous whitespace, then the
     *  candidate's name/location. Only ever called once, for page 1. */
    function drawCoverHeader(): number {
      topBar();
      const afterLogo = logoLockup(56, 40);
      let y = afterLogo + 34;
      doc.fillColor(INK).font("Helvetica-Bold").fontSize(20).text(data.candidateName.toUpperCase(), left, y);
      y += 26;
      if (data.currentLocation) {
        doc.fillColor(MUTED).font("Helvetica").fontSize(10).text(data.currentLocation, left, y);
        y += 18;
      }
      return y + 6;
    }

    /** Continuation-page header: gold bar + a smaller repeated logo lockup, nothing else. */
    function drawContinuationHeader(): number {
      topBar();
      logoLockup(30, 20);
      return 68;
    }

    let y = drawCoverHeader();

    function ensureSpace(needed: number) {
      if (y + needed > doc.page.height - 56) {
        doc.addPage({ size: "A4", margin: 48 });
        y = drawContinuationHeader();
      }
    }

    function sectionHeading(title: string) {
      ensureSpace(28);
      doc.fillColor(INK).font("Helvetica-Bold").fontSize(11).text(title, left, y);
      y += 15;
      doc.moveTo(left, y).lineTo(right, y).strokeColor(RULE_BLUE).lineWidth(1.25).stroke();
      y += 10;
    }

    function bulletList(items: string[], indent = 0) {
      doc.fillColor(INK).font("Helvetica").fontSize(9.5);
      for (const item of items) {
        const w = contentWidth - 14 - indent;
        const h = doc.heightOfString(item, { width: w });
        ensureSpace(h + 6);
        doc.text("•", left + indent, y, { width: 10 });
        doc.text(item, left + indent + 14, y, { width: w });
        y += h + 6;
      }
    }

    const f = data.format;

    if (f.professionalSummary) {
      sectionHeading("PROFESSIONAL SUMMARY");
      // The reference renders multi-paragraph summaries as separate blocks — split on blank lines
      // if the AI produced any, otherwise treat it as one paragraph.
      const paragraphs = f.professionalSummary.split(/\n\s*\n/).filter(Boolean);
      doc.fillColor(INK).font("Helvetica").fontSize(9.5);
      for (const para of paragraphs) {
        const h = doc.heightOfString(para, { width: contentWidth });
        ensureSpace(h);
        doc.text(para, left, y, { width: contentWidth });
        y += h + 10;
      }
      y += 4;
    }

    if (f.coreSkills.length > 0) {
      sectionHeading("CORE SKILLS");
      const gutter = 16;
      const pad = 6;
      const colW = (contentWidth - gutter) / 2;
      doc.font("Helvetica").fontSize(9);
      let rowIndex = 0;
      for (let i = 0; i < f.coreSkills.length; i += 2) {
        const leftItem = f.coreSkills[i];
        const rightItem = f.coreSkills[i + 1];
        const h1 = doc.heightOfString(leftItem, { width: colW - pad * 2 });
        const h2 = rightItem ? doc.heightOfString(rightItem, { width: colW - pad * 2 }) : 0;
        const rowH = Math.max(h1, h2) + pad * 2;
        ensureSpace(rowH);
        if (rowIndex % 2 === 0) doc.rect(left, y, contentWidth, rowH).fill(ZEBRA);
        doc.fillColor(INK).font("Helvetica").fontSize(9);
        doc.text(leftItem, left + pad, y + pad, { width: colW - pad * 2 });
        if (rightItem) doc.text(rightItem, left + colW + gutter + pad, y + pad, { width: colW - pad * 2 });
        y += rowH;
        rowIndex++;
      }
      y += 10;
    }

    if (f.workExperience.length > 0) {
      sectionHeading("PROFESSIONAL EXPERIENCE");
      for (const job of f.workExperience) {
        ensureSpace(36);
        const metaParts = [job.location, job.dates].filter(Boolean).join("  |  ");
        doc.font("Helvetica-Bold").fontSize(10).fillColor(INK).text(job.company || "—", left, y, { continued: !!metaParts, width: contentWidth });
        if (metaParts) doc.font("Helvetica").fontSize(9.5).fillColor(MUTED).text(`  |  ${metaParts}`);
        y = doc.y + 2;
        if (job.title) {
          doc.font("Helvetica-Oblique").fontSize(9.5).fillColor(INK).text(job.title, left, y, { width: contentWidth });
          y = doc.y + 4;
        }
        bulletList(job.bullets);
        for (const group of job.subGroups) {
          ensureSpace(20);
          doc.font("Helvetica-BoldOblique").fontSize(9.5).fillColor(INK).text(group.heading, left, y, { width: contentWidth });
          y = doc.y + 4;
          bulletList(group.bullets);
        }
        y += 10;
      }
    }

    if (f.technicalTools.length > 0) {
      sectionHeading("TECHNICAL TOOLS & PLATFORMS");
      const line = f.technicalTools.join("  •  ");
      const h = doc.heightOfString(line, { width: contentWidth });
      ensureSpace(h);
      doc.fillColor(INK).font("Helvetica").fontSize(9.5).text(line, left, y, { width: contentWidth });
      y += h + 14;
    }

    if (f.activeCertifications.length > 0) {
      sectionHeading("ACTIVE CERTIFICATIONS");
      bulletList(f.activeCertifications.map((c) => [c.name, c.issuer, c.date].filter(Boolean).join(" — ")));
      y += 8;
    }

    if (f.languages.length > 0) {
      sectionHeading("LANGUAGES");
      bulletList(f.languages.map((l) => [l.language, l.level].filter(Boolean).join(" — ")));
      y += 8;
    }

    if (f.education.length > 0) {
      sectionHeading("EDUCATION");
      for (const edu of f.education) {
        ensureSpace(30);
        doc.fillColor(INK).font("Helvetica-Bold").fontSize(9.5).text(edu.degree || "—", left, y, { width: contentWidth });
        y = doc.y + 1;
        const line2 = [edu.institution, edu.dates].filter(Boolean).join("  |  ");
        if (line2) {
          doc.fillColor(MUTED).font("Helvetica").fontSize(9).text(line2, left, y, { width: contentWidth });
          y = doc.y + 2;
        }
        if (edu.note) {
          doc.fillColor(MUTED).font("Helvetica").fontSize(8.5).text(edu.note, left, y, { width: contentWidth });
          y = doc.y;
        }
        y += 8;
      }
    }

    // "CONFIDENTIAL" footer on every page — added as a post-process over every page pdfkit
    // actually created, since we don't know the final page count until all content is laid out.
    // Positioned comfortably inside the page's own bottom margin (48pt): a y at or past that
    // margin boundary makes PDFKit think the text overflows and silently appends a fresh blank
    // page for every single footer draw, once per switchToPage() call in this loop — exactly the
    // footer-placement bug already hit (and fixed) twice elsewhere in this file's PDF siblings.
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .fillColor(MUTED)
        .font("Helvetica")
        .fontSize(7.5)
        .text("CONFIDENTIAL", left, doc.page.height - 60, { width: contentWidth, align: "center" });
    }

    doc.end();
  });
}
