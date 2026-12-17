import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { formatPaiseToInr } from './accounting.ts';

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
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.rect(48, 44, 499, 74).fill('#0f2347');
    doc.fillColor('#ffffff').fontSize(18).font('Helvetica-Bold').text(data.schoolName, 64, 58);
    doc.fillColor('#f5ebd4').fontSize(9).font('Helvetica').text(data.schoolAddress, 64, 82);
    doc.text(`Phone: ${data.schoolPhone}`, 64, 96);

    doc.fillColor('#ffffff').fontSize(11).font('Helvetica-Bold').text('OFFICIAL FEE RECEIPT', 370, 62, {
      align: 'right',
      width: 160,
    });
    doc.fillColor('#f5ebd4').fontSize(9).font('Helvetica').text(data.receiptNumber, 370, 80, {
      align: 'right',
      width: 160,
    });
    if (data.receiptStatus === 'cancelled') {
      doc.fillColor('#fca5a5').fontSize(10).font('Helvetica-Bold').text('CANCELLED', 370, 96, {
        align: 'right',
        width: 160,
      });
    }

    doc.fillColor('#0f172a');
    let y = 140;

    // Student & Payment Metadata
    doc.fontSize(10).font('Helvetica-Bold').text('Student & Guardian Details', 48, y);
    doc.text('Payment Details', 310, y);
    y += 16;
    doc.font('Helvetica').fontSize(9.5);
    doc.text(`Student Name: ${data.studentName}`, 48, y);
    doc.text(`Payment Date: ${data.paymentDate}`, 310, y);
    y += 15;
    doc.text(`Admission No: ${data.admissionNumber}`, 48, y);
    doc.text(`Method: ${data.paymentMethod}`, 310, y);
    y += 15;
    doc.text(`Class & Section: ${data.className} - ${data.sectionName}`, 48, y);
    doc.text(`Reference: ${data.transactionReference}`, 310, y);
    y += 15;
    doc.text(`Academic Session: ${data.academicYear}`, 48, y);
    doc.text(`Verified By: ${data.verifiedBy}`, 310, y);
    y += 15;
    doc.text(`Parent/Guardian: ${data.guardianName} (${data.guardianPhone})`, 48, y);

    y += 28;
    doc.moveTo(48, y).lineTo(547, y).strokeColor('#cbd5e1').stroke();
    y += 14;

    // Breakdown Table Header
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0f2347');
    doc.text('Fee Component', 48, y);
    doc.text('Amount Allocated', 400, y, { width: 147, align: 'right' });
    y += 16;
    doc.moveTo(48, y).lineTo(547, y).strokeColor('#0f2347').stroke();
    y += 10;

    doc.font('Helvetica').fontSize(9.5).fillColor('#1e293b');
    if (data.breakdown.length === 0) {
      doc.text('General Tuition / Advance Fee Credit', 48, y);
      doc.text(formatPaiseToInr(data.amountPaidPaise), 400, y, { width: 147, align: 'right' });
      y += 18;
    } else {
      for (const item of data.breakdown) {
        doc.text(item.title, 48, y);
        doc.text(formatPaiseToInr(item.allocatedPaise), 400, y, { width: 147, align: 'right' });
        y += 18;
      }
    }

    y += 12;
    doc.moveTo(48, y).lineTo(547, y).strokeColor('#cbd5e1').stroke();
    y += 16;

    // Totals
    doc.font('Helvetica').fontSize(10).text('Previous Outstanding Balance:', 280, y);
    doc.text(formatPaiseToInr(data.previousBalancePaise), 440, y, { width: 107, align: 'right' });
    y += 18;
    doc.font('Helvetica-Bold').fillColor('#0f2347').text('Total Amount Paid:', 280, y);
    doc.text(formatPaiseToInr(data.amountPaidPaise), 440, y, { width: 107, align: 'right' });
    y += 18;
    doc.font('Helvetica').fillColor('#1e293b').text('Remaining Outstanding Balance:', 280, y);
    doc.text(formatPaiseToInr(data.remainingBalancePaise), 440, y, { width: 107, align: 'right' });

    y += 46;
    doc.fontSize(8.5).fillColor('#64748b').text(
      'This is a system-generated receipt issued after accountant verification. Financial ledger records are immutable.',
      48,
      y,
      { width: 499 }
    );

    doc.end();
  });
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
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.rect(48, 44, 499, 70).fill('#0f2347');
    doc.fillColor('#ffffff').fontSize(17).font('Helvetica-Bold').text(data.schoolName, 64, 58);
    doc.fillColor('#f5ebd4').fontSize(9.5).font('Helvetica').text(`${data.examName} — Academic Report Card (${data.academicYear})`, 64, 82);
    doc.text(data.schoolAddress, 64, 96);

    let y = 136;
    doc.fillColor('#0f172a').fontSize(10).font('Helvetica-Bold');
    doc.text(`Student: ${data.studentName}`, 48, y);
    doc.text(`Admission No: ${data.admissionNumber}`, 320, y);
    y += 16;
    doc.font('Helvetica').text(`Class & Section: ${data.className} - ${data.sectionName}`, 48, y);
    doc.text(`Overall Result: ${data.percentage.toFixed(2)}% (Grade ${data.overallGrade})`, 320, y);

    y += 28;
    doc.font('Helvetica-Bold').fillColor('#0f2347');
    doc.text('Subject', 48, y);
    doc.text('Max', 270, y, { width: 60, align: 'right' });
    doc.text('Obtained', 340, y, { width: 70, align: 'right' });
    doc.text('Grade', 425, y, { width: 50, align: 'center' });
    doc.text('Remarks', 480, y, { width: 67 });
    y += 16;
    doc.moveTo(48, y).lineTo(547, y).strokeColor('#0f2347').stroke();
    y += 10;

    doc.font('Helvetica').fontSize(9.5).fillColor('#1e293b');
    for (const s of data.subjects) {
      doc.text(s.subjectName, 48, y, { width: 215 });
      doc.text(String(s.maxMarks), 270, y, { width: 60, align: 'right' });
      doc.text(String(s.obtainedMarks), 340, y, { width: 70, align: 'right' });
      doc.text(s.grade, 425, y, { width: 50, align: 'center' });
      doc.text(s.remarks || '-', 480, y, { width: 67 });
      y += 20;
    }

    y += 8;
    doc.moveTo(48, y).lineTo(547, y).strokeColor('#cbd5e1').stroke();
    y += 14;
    doc.font('Helvetica-Bold').fillColor('#0f2347');
    doc.text('Grand Total', 48, y);
    doc.text(String(data.totalMax), 270, y, { width: 60, align: 'right' });
    doc.text(String(data.totalObtained), 340, y, { width: 70, align: 'right' });
    doc.text(data.overallGrade, 425, y, { width: 50, align: 'center' });

    doc.end();
  });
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
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.rect(36, 36, 523, 770).lineWidth(2).strokeColor('#0f2347').stroke();
    doc.rect(42, 42, 511, 758).lineWidth(0.75).strokeColor('#c6922c').stroke();

    doc.fillColor('#0f2347').fontSize(20).font('Helvetica-Bold').text(data.schoolName, 56, 78, { align: 'center' });
    doc.fillColor('#475569').fontSize(10).font('Helvetica').text(data.schoolAddress, 56, 106, { align: 'center' });

    doc.moveTo(90, 134).lineTo(505, 134).strokeColor('#c6922c').stroke();

    doc.fillColor('#0f2347').fontSize(15).font('Helvetica-Bold').text(data.title.toUpperCase(), 56, 160, {
      align: 'center',
    });

    doc.fillColor('#475569').fontSize(9.5).font('Helvetica').text(`Certificate No: ${data.documentNumber}`, 64, 204);
    doc.text(`Issue Date: ${data.issuedDate}`, 64, 204, { align: 'right', width: 467 });

    doc.fillColor('#0f172a').fontSize(11.5).font('Helvetica').text(data.bodyText, 64, 254, {
      width: 467,
      lineGap: 7,
      align: 'left',
    });

    doc.fontSize(10).font('Helvetica-Bold').fillColor('#0f2347').text(data.principalName, 360, 660, {
      width: 170,
      align: 'center',
    });
    doc.font('Helvetica').fontSize(9).fillColor('#475569').text('Principal / Authorised Signatory', 360, 676, {
      width: 170,
      align: 'center',
    });

    doc.end();
  });
}

export async function generateExcelReportBuffer(params: {
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(params.sheetName.slice(0, 31));
  sheet.addRow(params.headers);
  sheet.getRow(1).font = { bold: true };
  for (const r of params.rows) {
    sheet.addRow(r);
  }
  sheet.columns.forEach((col) => {
    col.width = 20;
  });
  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
