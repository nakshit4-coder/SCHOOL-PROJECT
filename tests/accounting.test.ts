import { describe, expect, it } from 'vitest';
import {
  calculateFeeSummary,
  computeAssignmentStatus,
  computeNetFeePaise,
  computeOutstandingPaise,
  parseBankCsv,
} from '../src/server/domain/accounting.ts';
import { generateExcelReportBuffer, generateFeeReceiptPdf } from '../src/server/domain/pdf.ts';

describe('Accounting Domain Precision & Integrity', () => {
  it('computes net, paid, and outstanding balances using integer paise without floating-point drift', () => {
    const item = {
      amountPaise: 230000, // INR 2,300.00
      discountPaise: 30000, // INR 300.00
      lateFeePaise: 5000, // INR 50.00
      paidPaise: 100000, // INR 1,000.00
    };
    expect(computeNetFeePaise(item)).toBe(205000);
    expect(computeOutstandingPaise(item)).toBe(105000);
  });

  it('aggregates student fee summary across multiple components', () => {
    const summary = calculateFeeSummary([
      { amountPaise: 100000, discountPaise: 0, lateFeePaise: 0, paidPaise: 100000 },
      { amountPaise: 50000, discountPaise: 10000, lateFeePaise: 0, paidPaise: 20000 },
      { amountPaise: 60000, discountPaise: 0, lateFeePaise: 5000, paidPaise: 0 },
    ]);
    expect(summary.totalGrossPaise).toBe(210000);
    expect(summary.totalDiscountPaise).toBe(10000);
    expect(summary.totalLateFeePaise).toBe(5000);
    expect(summary.totalNetPaise).toBe(205000);
    expect(summary.totalPaidPaise).toBe(120000);
    expect(summary.totalOutstandingPaise).toBe(85000);
  });

  it('determines paid, partially_paid, overdue, and pending statuses accurately', () => {
    expect(
      computeAssignmentStatus({ amountPaise: 10000, discountPaise: 0, lateFeePaise: 0, paidPaise: 10000 })
    ).toBe('paid');
    expect(
      computeAssignmentStatus({ amountPaise: 10000, discountPaise: 0, lateFeePaise: 0, paidPaise: 4000 })
    ).toBe('partially_paid');
    expect(
      computeAssignmentStatus(
        { amountPaise: 10000, discountPaise: 0, lateFeePaise: 0, paidPaise: 0, dueDate: '2026-01-01' },
        '2026-12-16'
      )
    ).toBe('overdue');
    expect(
      computeAssignmentStatus(
        { amountPaise: 10000, discountPaise: 0, lateFeePaise: 0, paidPaise: 0, dueDate: '2027-02-01' },
        '2026-12-16'
      )
    ).toBe('pending');
  });

  it('parses bank statement CSV rows and normalizes UPI references', () => {
    const csv = `date,reference,amount,note
2026-12-16,upi409812349901,2300.00,Aarav Sharma Fee
2026-12-16,"utr99887766",1500.50,"Transport"`;
    const rows = parseBankCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].upiReference).toBe('UPI409812349901');
    expect(rows[0].amountPaise).toBe(230000);
    expect(rows[1].amountPaise).toBe(150050);
  });

  it('generates valid PDF receipt and Excel spreadsheet buffers', async () => {
    const pdfBuf = await generateFeeReceiptPdf({
      schoolName: 'Royal International School',
      schoolAddress: 'Academic Avenue',
      schoolPhone: '+91-0000000000',
      receiptNumber: 'RIS-RCPT-2026-00001',
      receiptStatus: 'issued',
      studentName: 'Aarav Sharma',
      admissionNumber: 'RIS-2026-0001',
      className: 'Grade 5',
      sectionName: 'A',
      academicYear: '2026-2027',
      guardianName: 'Rajesh Sharma',
      guardianPhone: '9876543210',
      paymentDate: '2026-12-16',
      paymentMethod: 'upi_online',
      transactionReference: 'UPI409812349901',
      verifiedBy: 'accountant@royalschool.demo',
      previousBalancePaise: 230000,
      amountPaidPaise: 230000,
      remainingBalancePaise: 0,
      breakdown: [{ title: 'Tuition Fee ₹2,300 — Session 2026–27', allocatedPaise: 230000 }],
    });
    expect(pdfBuf.subarray(0, 4).toString('utf8')).toBe('%PDF');

    const xlsxBuf = await generateExcelReportBuffer({
      sheetName: 'Collections',
      headers: ['Date', 'Amount'],
      rows: [['2026-12-16', 2300]],
    });
    expect(xlsxBuf.subarray(0, 2).toString('utf8')).toBe('PK');
    expect(xlsxBuf.length).toBeGreaterThan(1000);
  });
});
