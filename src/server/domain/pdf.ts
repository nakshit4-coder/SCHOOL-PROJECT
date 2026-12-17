import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { formatPaiseToInr } from './accounting.ts';

const NAVY = rgb(15 / 255, 35 / 255, 71 / 255);
const GOLD = rgb(198 / 255, 146 / 255, 44 / 255);
const CREAM = rgb(245 / 255, 235 / 255, 212 / 255);
const WHITE = rgb(1, 1, 1);
const DARK = rgb(15 / 255, 23 / 255, 42 / 255);
const BODY_TEXT = rgb(30 / 255, 41 / 255, 59 / 255);
const MUTED = rgb(100 / 255, 116 / 255, 139 / 255);
const BORDER = rgb(203 / 255, 213 / 255, 225 / 255);
const DANGER = rgb(252 / 255, 165 / 255, 165 / 255);

// pdf-lib standard WinAnsi fonts cannot encode the Unicode Rupee symbol (U+20B9)
function toPdfSafeText(input: string): string {
  return String(input || '')
    .replace(/₹/g, 'INR ')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\xFF]/g, ' ');
}

function pdfCurrency(paise: number): string {
  return toPdfSafeText(formatPaiseToInr(paise));
}

function wrapText(text: string, maxCharsPerLine: number): string[] {
  const safe = toPdfSafeText(text);
  const paragraphs = safe.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const w of words) {
      if (!current) {
        current = w;
      } else if (current.length + 1 + w.length <= maxCharsPerLine) {
        current += ` ${w}`;
      } else {
        lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function generateFeeReceiptPdf(data: {
  schoolName: string;
  schoolAddress: string;
  schoolPhone: string;
  receiptNumber: string;
  receiptStatus: string;
  studentName: string;
  admissionNumber: string;
  className: string;
  sectionName: string;
  academicYear: string;
  guardianName: string;
  guardianPhone: string;
  paymentDate: string;
  paymentMethod: string;
  transactionReference: string;
  verifiedBy: string;
  previousBalancePaise: number;
  amountPaidPaise: number;
  remainingBalancePaise: number;
  breakdown: Array<{ title: string; allocatedPaise: number }>;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4 portrait
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const H = 841.89;
  const topY = (offsetFromTop: number) => H - offsetFromTop;

  // Header Banner
  page.drawRectangle({
    x: 48,
    y: topY(118),
    width: 499,
    height: 74,
    color: NAVY,
  });

  page.drawText(toPdfSafeText(data.schoolName), {
    x: 64,
    y: topY(72),
    size: 18,
    font: fontBold,
    color: WHITE,
  });
  page.drawText(toPdfSafeText(data.schoolAddress), {
    x: 64,
    y: topY(91),
    size: 9,
    font: fontRegular,
    color: CREAM,
  });
  page.drawText(toPdfSafeText(`Phone: ${data.schoolPhone}`), {
    x: 64,
    y: topY(105),
    size: 9,
    font: fontRegular,
    color: CREAM,
  });

  const drawRightText = (
    text: string,
    rightEdge: number,
    yPos: number,
    size: number,
    font: typeof fontRegular,
    color: typeof DARK
  ) => {
    const safe = toPdfSafeText(text);
    const width = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, {
      x: Math.max(48, rightEdge - width),
      y: yPos,
      size,
      font,
      color,
    });
  };

  drawRightText('OFFICIAL FEE RECEIPT', 530, topY(72), 11, fontBold, WHITE);
  drawRightText(data.receiptNumber, 530, topY(90), 9, fontRegular, CREAM);
  if (data.receiptStatus === 'cancelled') {
    drawRightText('CANCELLED', 530, topY(106), 10, fontBold, DANGER);
  }

  let y = 148;
  page.drawText('Student & Guardian Details', { x: 48, y: topY(y), size: 10, font: fontBold, color: DARK });
  page.drawText('Payment Details', { x: 310, y: topY(y), size: 10, font: fontBold, color: DARK });

  y += 18;
  const metaPairs: Array<[string, string]> = [
    [`Student Name: ${data.studentName}`, `Payment Date: ${data.paymentDate}`],
    [`Admission No: ${data.admissionNumber}`, `Method: ${data.paymentMethod}`],
    [`Class & Section: ${data.className} - ${data.sectionName}`, `Reference: ${data.transactionReference}`],
    [`Academic Session: ${data.academicYear}`, `Verified By: ${data.verifiedBy}`],
  ];
  for (const [left, right] of metaPairs) {
    page.drawText(toPdfSafeText(left), { x: 48, y: topY(y), size: 9.5, font: fontRegular, color: DARK });
    page.drawText(toPdfSafeText(right), { x: 310, y: topY(y), size: 9.5, font: fontRegular, color: DARK });
    y += 15;
  }
  page.drawText(toPdfSafeText(`Parent/Guardian: ${data.guardianName} (${data.guardianPhone})`), {
    x: 48,
    y: topY(y),
    size: 9.5,
    font: fontRegular,
    color: DARK,
  });

  y += 26;
  page.drawLine({ start: { x: 48, y: topY(y) }, end: { x: 547, y: topY(y) }, thickness: 1, color: BORDER });
  y += 18;

  page.drawText('Fee Component', { x: 48, y: topY(y), size: 10, font: fontBold, color: NAVY });
  drawRightText('Amount Allocated', 547, topY(y), 10, fontBold, NAVY);
  y += 10;
  page.drawLine({ start: { x: 48, y: topY(y) }, end: { x: 547, y: topY(y) }, thickness: 1, color: NAVY });
  y += 16;

  if (data.breakdown.length === 0) {
    page.drawText('General Tuition / Advance Fee Credit', {
      x: 48,
      y: topY(y),
      size: 9.5,
      font: fontRegular,
      color: BODY_TEXT,
    });
    drawRightText(pdfCurrency(data.amountPaidPaise), 547, topY(y), 9.5, fontRegular, BODY_TEXT);
    y += 18;
  } else {
    for (const item of data.breakdown) {
      page.drawText(toPdfSafeText(item.title), {
        x: 48,
        y: topY(y),
        size: 9.5,
        font: fontRegular,
        color: BODY_TEXT,
      });
      drawRightText(pdfCurrency(item.allocatedPaise), 547, topY(y), 9.5, fontRegular, BODY_TEXT);
      y += 18;
    }
  }

  y += 10;
  page.drawLine({ start: { x: 48, y: topY(y) }, end: { x: 547, y: topY(y) }, thickness: 1, color: BORDER });
  y += 20;

  page.drawText('Previous Outstanding Balance:', { x: 280, y: topY(y), size: 10, font: fontRegular, color: BODY_TEXT });
  drawRightText(pdfCurrency(data.previousBalancePaise), 547, topY(y), 10, fontRegular, BODY_TEXT);
  y += 18;

  page.drawText('Total Amount Paid:', { x: 280, y: topY(y), size: 10, font: fontBold, color: NAVY });
  drawRightText(pdfCurrency(data.amountPaidPaise), 547, topY(y), 10, fontBold, NAVY);
  y += 18;

  page.drawText('Remaining Outstanding Balance:', {
    x: 280,
    y: topY(y),
    size: 10,
    font: fontRegular,
    color: BODY_TEXT,
  });
  drawRightText(pdfCurrency(data.remainingBalancePaise), 547, topY(y), 10, fontRegular, BODY_TEXT);
  y += 42;

  page.drawText(
    'This is a system-generated receipt issued after accountant verification. Financial ledger records are immutable.',
    { x: 48, y: topY(y), size: 8.5, font: fontRegular, color: MUTED }
  );

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

export async function generateReportCardPdf(data: {
  schoolName: string;
  schoolAddress: string;
  examName: string;
  academicYear: string;
  studentName: string;
  admissionNumber: string;
  className: string;
  sectionName: string;
  subjects: Array<{ subjectName: string; maxMarks: number; obtainedMarks: number; grade: string; remarks: string }>;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  overallGrade: string;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const H = 841.89;
  const topY = (offsetFromTop: number) => H - offsetFromTop;

  page.drawRectangle({ x: 48, y: topY(114), width: 499, height: 70, color: NAVY });
  page.drawText(toPdfSafeText(data.schoolName), { x: 64, y: topY(70), size: 17, font: fontBold, color: WHITE });
  page.drawText(toPdfSafeText(`${data.examName} - Academic Report Card (${data.academicYear})`), {
    x: 64,
    y: topY(89),
    size: 9.5,
    font: fontRegular,
    color: CREAM,
  });
  page.drawText(toPdfSafeText(data.schoolAddress), { x: 64, y: topY(103), size: 9, font: fontRegular, color: CREAM });

  let y = 144;
  page.drawText(toPdfSafeText(`Student: ${data.studentName}`), { x: 48, y: topY(y), size: 10, font: fontBold, color: DARK });
  page.drawText(toPdfSafeText(`Admission No: ${data.admissionNumber}`), {
    x: 320,
    y: topY(y),
    size: 10,
    font: fontBold,
    color: DARK,
  });
  y += 16;
  page.drawText(toPdfSafeText(`Class & Section: ${data.className} - ${data.sectionName}`), {
    x: 48,
    y: topY(y),
    size: 10,
    font: fontRegular,
    color: DARK,
  });
  page.drawText(toPdfSafeText(`Overall Result: ${data.percentage.toFixed(2)}% (Grade ${data.overallGrade})`), {
    x: 320,
    y: topY(y),
    size: 10,
    font: fontRegular,
    color: DARK,
  });

  y += 30;
  page.drawText('Subject', { x: 48, y: topY(y), size: 10, font: fontBold, color: NAVY });
  page.drawText('Max', { x: 295, y: topY(y), size: 10, font: fontBold, color: NAVY });
  page.drawText('Obtained', { x: 355, y: topY(y), size: 10, font: fontBold, color: NAVY });
  page.drawText('Grade', { x: 430, y: topY(y), size: 10, font: fontBold, color: NAVY });
  page.drawText('Remarks', { x: 480, y: topY(y), size: 10, font: fontBold, color: NAVY });

  y += 10;
  page.drawLine({ start: { x: 48, y: topY(y) }, end: { x: 547, y: topY(y) }, thickness: 1, color: NAVY });
  y += 16;

  for (const s of data.subjects) {
    page.drawText(toPdfSafeText(s.subjectName).slice(0, 38), {
      x: 48,
      y: topY(y),
      size: 9.5,
      font: fontRegular,
      color: BODY_TEXT,
    });
    page.drawText(String(s.maxMarks), { x: 295, y: topY(y), size: 9.5, font: fontRegular, color: BODY_TEXT });
    page.drawText(String(s.obtainedMarks), { x: 365, y: topY(y), size: 9.5, font: fontRegular, color: BODY_TEXT });
    page.drawText(toPdfSafeText(s.grade), { x: 438, y: topY(y), size: 9.5, font: fontRegular, color: BODY_TEXT });
    page.drawText(toPdfSafeText(s.remarks || '-').slice(0, 14), {
      x: 480,
      y: topY(y),
      size: 9.5,
      font: fontRegular,
      color: BODY_TEXT,
    });
    y += 20;
  }

  y += 6;
  page.drawLine({ start: { x: 48, y: topY(y) }, end: { x: 547, y: topY(y) }, thickness: 1, color: BORDER });
  y += 18;
  page.drawText('Grand Total', { x: 48, y: topY(y), size: 10, font: fontBold, color: NAVY });
  page.drawText(String(data.totalMax), { x: 295, y: topY(y), size: 10, font: fontBold, color: NAVY });
  page.drawText(String(data.totalObtained), { x: 365, y: topY(y), size: 10, font: fontBold, color: NAVY });
  page.drawText(toPdfSafeText(data.overallGrade), { x: 438, y: topY(y), size: 10, font: fontBold, color: NAVY });

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

export async function generateCertificatePdf(data: {
  schoolName: string;
  schoolAddress: string;
  documentNumber: string;
  title: string;
  bodyText: string;
  issuedDate: string;
  principalName: string;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const H = 841.89;
  const topY = (offsetFromTop: number) => H - offsetFromTop;

  page.drawRectangle({
    x: 36,
    y: 36,
    width: 523,
    height: 770,
    borderColor: NAVY,
    borderWidth: 2,
  });
  page.drawRectangle({
    x: 42,
    y: 42,
    width: 511,
    height: 758,
    borderColor: GOLD,
    borderWidth: 0.75,
  });

  const drawCentered = (
    text: string,
    yPos: number,
    size: number,
    font: typeof fontRegular,
    color: typeof DARK
  ) => {
    const safe = toPdfSafeText(text);
    const w = font.widthOfTextAtSize(safe, size);
    page.drawText(safe, {
      x: Math.max(56, (595.28 - w) / 2),
      y: yPos,
      size,
      font,
      color,
    });
  };

  drawCentered(data.schoolName, topY(92), 20, fontBold, NAVY);
  drawCentered(data.schoolAddress, topY(116), 10, fontRegular, MUTED);
  page.drawLine({ start: { x: 90, y: topY(134) }, end: { x: 505, y: topY(134) }, thickness: 1, color: GOLD });
  drawCentered(data.title.toUpperCase(), topY(172), 15, fontBold, NAVY);

  page.drawText(toPdfSafeText(`Certificate No: ${data.documentNumber}`), {
    x: 64,
    y: topY(212),
    size: 9.5,
    font: fontRegular,
    color: MUTED,
  });
  const issueStr = toPdfSafeText(`Issue Date: ${data.issuedDate}`);
  const issueW = fontRegular.widthOfTextAtSize(issueStr, 9.5);
  page.drawText(issueStr, {
    x: 531 - issueW,
    y: topY(212),
    size: 9.5,
    font: fontRegular,
    color: MUTED,
  });

  const bodyLines = wrapText(data.bodyText, 76);
  let y = 262;
  for (const line of bodyLines) {
    if (y > 620) break;
    page.drawText(line, { x: 64, y: topY(y), size: 11.5, font: fontRegular, color: DARK });
    y += 18;
  }

  const pName = toPdfSafeText(data.principalName);
  const pW = fontBold.widthOfTextAtSize(pName, 10);
  page.drawText(pName, { x: 445 - pW / 2, y: topY(668), size: 10, font: fontBold, color: NAVY });
  const sigLabel = 'Principal / Authorised Signatory';
  const sW = fontRegular.widthOfTextAtSize(sigLabel, 9);
  page.drawText(sigLabel, { x: 445 - sW / 2, y: topY(684), size: 9, font: fontRegular, color: MUTED });

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

// Pure-TypeScript OOXML (.xlsx) generator using STORE ZIP archive (zero Node fs or legacy zip dependencies)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createStoreZip(entries: Array<{ name: string; data: Uint8Array }>): Buffer {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true); // STORE (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function xmlEscape(val: string): string {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colRef(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let ref = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    ref = String.fromCharCode(65 + rem) + ref;
    n = Math.floor((n - 1) / 26);
  }
  return ref;
}

export async function generateExcelReportBuffer(params: {
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}): Promise<Buffer> {
  const safeSheet = xmlEscape(params.sheetName.slice(0, 31) || 'Report');
  const allRows: Array<Array<string | number>> = [params.headers, ...params.rows];

  const rowsXml = allRows
    .map((row, rowIdx) => {
      const rNum = rowIdx + 1;
      const cellsXml = row
        .map((cell, colIdx) => {
          const ref = `${colRef(colIdx)}${rNum}`;
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            return `<c r="${ref}"><v>${cell}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(String(cell ?? ''))}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join('');

  const encoder = new TextEncoder();
  const entries = [
    {
      name: '[Content_Types].xml',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '</Types>'
      ),
    },
    {
      name: '_rels/.rels',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>'
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          `<sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>` +
          '</workbook>'
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '</Relationships>'
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: encoder.encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          `<sheetData>${rowsXml}</sheetData>` +
          '</worksheet>'
      ),
    },
  ];

  return createStoreZip(entries);
}
