import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  RefreshCw,
  Upload,
  XCircle,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../lib/firebase';
import { formatDateShort, formatInr, type ClassItem } from '../../types/erp';
import {
  Card,
  downloadAuthenticatedBlob,
  EmptyState,
  KpiMetric,
  LoadingRows,
  Modal,
  PrivateFileButton,
  StatusText,
} from '../ui/Primitives';

interface AccountingDashboard {
  stats: {
    totalGeneratedPaise: number;
    totalCollectedPaise: number;
    outstandingPaise: number;
    discountsPaise: number;
    overduePaise: number;
    todayPaise: number;
    weeklyPaise: number;
    monthlyPaise: number;
    yearlyPaise: number;
    pendingVerificationCount: number;
    rejectedCount: number;
    totalRefundedPaise: number;
  };
  paymentMethodBreakdown: Array<{ method: string; amountPaise: number }>;
  recentTransactions: Array<{
    id: number;
    studentName: string;
    admissionNumber: string;
    amountPaise: number;
    paymentMethod: string;
    transactionReference: string;
    clearanceStatus: string;
    status: string;
    paymentDate: string;
  }>;
}

interface SubmissionRow {
  id: number;
  studentId: number;
  studentName: string;
  admissionNumber: string;
  amountPaise: number;
  upiReference: string;
  paymentDate: string;
  screenshotPath: string;
  notes: string;
  status: string;
  rejectionReason: string;
  createdAt: string;
}

interface FeeComponent {
  id: number;
  code: string;
  name: string;
  defaultAmountPaise: number;
  frequency: string;
  isActive: boolean;
}

interface StudentOption {
  id: number;
  admissionNumber: string;
  fullName: string;
  className: string;
  sectionName: string;
}

interface ReceiptRow {
  id: number;
  receiptNumber: string;
  studentId: number;
  studentName: string;
  admissionNumber: string;
  amountPaidPaise: number;
  previousBalancePaise: number;
  remainingBalancePaise: number;
  status: string;
  cancelReason: string;
  createdAt: string;
}

interface RefundRow {
  id: number;
  paymentId: number;
  studentId: number;
  studentName: string;
  admissionNumber: string;
  amountPaise: number;
  reason: string;
  status: string;
  refundDate: string;
}

interface ReconRow {
  id: number;
  matchStatus: string;
  notes: string;
  batchCode: string;
  transactionDate: string;
  upiReference: string;
  amountPaise: number;
}

interface ReportData {
  collectionSummary: {
    totalGrossPaise: number;
    totalDiscountPaise: number;
    totalNetPaise: number;
    totalPaidPaise: number;
    totalOutstandingPaise: number;
  };
  payments: Array<{
    id: number;
    studentName: string;
    admissionNumber: string;
    className: string;
    amountPaise: number;
    paymentMethod: string;
    transactionReference: string;
    status: string;
    paymentDate: string;
  }>;
  defaulters: Array<{
    studentId: number;
    studentName: string;
    admissionNumber: string;
    className: string;
    sectionName: string;
    outstandingPaise: number;
    overduePaise: number;
  }>;
}

export function AccountingModule() {
  const { user, pushToast } = useAuth();
  const canMutate = user?.roleKey === 'super_admin' || user?.roleKey === 'accountant';
  const canReviewRefund = canMutate || user?.roleKey === 'principal';

  const [subtab, setSubtab] = useState<'overview' | 'structures' | 'offline' | 'receipts' | 'reports'>('overview');
  const [loading, setLoading] = useState(true);

  const [dash, setDash] = useState<AccountingDashboard | null>(null);
  const [submissions, setSubmissions] = useState<SubmissionRow[]>([]);
  const [components, setComponents] = useState<FeeComponent[]>([]);
  const [structures, setStructures] = useState<Array<{ id: number; name: string; classId: number | null; isActive: boolean }>>([]);
  const [structureItems, setStructureItems] = useState<Array<{ id: number; feeStructureId: number; feeComponentId: number; amountPaise: number; dueDate: string }>>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [reconRecords, setReconRecords] = useState<ReconRow[]>([]);
  const [reportData, setReportData] = useState<ReportData | null>(null);

  // Modals / Forms
  const [rejectModal, setRejectModal] = useState<SubmissionRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [cancelReceiptModal, setCancelReceiptModal] = useState<ReceiptRow | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const [compForm, setCompForm] = useState({ code: '', name: '', amountRupees: '', frequency: 'monthly' });
  const [structForm, setStructForm] = useState({
    name: '',
    classId: '',
    feeComponentId: '',
    amountRupees: '',
    dueDate: new Date().toISOString().slice(0, 10),
  });
  const [structDraftItems, setStructDraftItems] = useState<Array<{ feeComponentId: number; componentName: string; amountRupees: number; dueDate: string }>>([]);
  const [applyStructForm, setApplyStructForm] = useState({ feeStructureId: '', targetType: 'class' as 'class' | 'student', classId: '', studentId: '' });

  const [ledgerStudentId, setLedgerStudentId] = useState('');
  const [ledgerData, setLedgerData] = useState<{
    summary: { totalNetPaise: number; totalPaidPaise: number; totalOutstandingPaise: number };
    assignments: Array<{ id: number; title: string; dueDate: string; amountPaise: number; discountPaise: number; lateFeePaise: number; paidPaise: number; outstandingPaise: number; effectiveStatus: string }>;
  } | null>(null);
  const [adjustModal, setAdjustModal] = useState<{ id: number; title: string } | null>(null);
  const [adjustForm, setAdjustForm] = useState({ lateFeeRupees: '0', discountRupees: '0', reason: '' });

  const [assignForm, setAssignForm] = useState({
    targetType: 'class' as 'class' | 'student',
    classId: '',
    studentId: '',
    feeComponentId: '',
    title: '',
    dueDate: new Date().toISOString().slice(0, 10),
    amountRupees: '',
    discountRupees: '0',
    discountReason: '',
  });

  const [offlineForm, setOfflineForm] = useState({
    studentId: '',
    amountRupees: '',
    paymentMethod: 'cash' as 'cash' | 'upi_offline' | 'cheque' | 'card',
    transactionReference: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    chequeNumber: '',
    bankName: '',
    clearanceStatus: 'cleared' as 'cleared' | 'pending',
  });

  const [refundForm, setRefundForm] = useState({ paymentId: '', amountRupees: '', reason: '' });
  const [csvContent, setCsvContent] = useState(
    'date,reference,amount,note\n2026-12-16,UPI409812349901,2300,Aarav Sharma Dec Fee'
  );
  const [reportFilters, setReportFilters] = useState({ from: '', to: '', classId: '' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, subRes, fsRes, metaRes, stRes, rcptRes, refRes, recRes, repRes] = await Promise.all([
        authFetch('/api/accounting/dashboard'),
        authFetch('/api/accounting/submissions'),
        authFetch('/api/accounting/fee-structures'),
        authFetch('/api/admin/academics/meta'),
        authFetch('/api/admin/students'),
        authFetch('/api/accounting/receipts'),
        authFetch('/api/accounting/refunds'),
        authFetch('/api/accounting/reconciliation'),
        authFetch(
          `/api/accounting/reports?from=${reportFilters.from}&to=${reportFilters.to}&classId=${reportFilters.classId}`
        ),
      ]);

      const dJson = await dRes.json();
      const subJson = await subRes.json();
      const fsJson = await fsRes.json();
      const metaJson = await metaRes.json();
      const stJson = await stRes.json();
      const rcptJson = await rcptRes.json();
      const refJson = await refRes.json();
      const recJson = await recRes.json();
      const repJson = await repRes.json();

      setDash(dJson);
      setSubmissions(subJson.submissions || []);
      setComponents(fsJson.components || []);
      setStructures(fsJson.structures || []);
      setStructureItems(fsJson.items || []);
      setClasses(metaJson.classes || []);
      setStudents(stJson.students || []);
      setReceipts(rcptJson.receipts || []);
      setRefunds(refJson.refunds || []);
      setReconRecords(recJson.records || []);
      setReportData(repJson);

      if (fsJson.components?.length && !assignForm.feeComponentId) {
        const c0 = fsJson.components[0];
        setAssignForm((prev) => ({
          ...prev,
          feeComponentId: String(c0.id),
          title: `${c0.name} (${new Date().toLocaleString('en-US', { month: 'short' })})`,
          amountRupees: String(c0.defaultAmountPaise / 100),
          classId: metaJson.classes?.[0] ? String(metaJson.classes[0].id) : '',
          studentId: stJson.students?.[0] ? String(stJson.students[0].id) : '',
        }));
        setStructForm((prev) => ({
          ...prev,
          feeComponentId: String(c0.id),
          amountRupees: String(c0.defaultAmountPaise / 100),
          classId: metaJson.classes?.[0] ? String(metaJson.classes[0].id) : '',
        }));
      }
      if (fsJson.structures?.length && !applyStructForm.feeStructureId) {
        setApplyStructForm((prev) => ({
          ...prev,
          feeStructureId: String(fsJson.structures[0].id),
          classId: metaJson.classes?.[0] ? String(metaJson.classes[0].id) : '',
          studentId: stJson.students?.[0] ? String(stJson.students[0].id) : '',
        }));
      }
      if (stJson.students?.length && !offlineForm.studentId) {
        setOfflineForm((prev) => ({ ...prev, studentId: String(stJson.students[0].id) }));
      }
      if (stJson.students?.length && !ledgerStudentId) {
        setLedgerStudentId(String(stJson.students[0].id));
      }
    } catch {
      pushToast('error', 'Failed to load accounting workspace.');
    } finally {
      setLoading(false);
    }
  }, [applyStructForm.feeStructureId, assignForm.feeComponentId, ledgerStudentId, offlineForm.studentId, pushToast, reportFilters.classId, reportFilters.from, reportFilters.to]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const loadStudentLedger = useCallback(async (sid: string) => {
    if (!sid) return;
    const res = await authFetch(`/api/accounting/student-ledger/${sid}`);
    if (res.ok) {
      setLedgerData(await res.json());
    }
  }, []);

  useEffect(() => {
    if (subtab === 'structures' && ledgerStudentId) {
      loadStudentLedger(ledgerStudentId);
    }
  }, [ledgerStudentId, loadStudentLedger, subtab]);

  const handleAddStructItem = () => {
    const comp = components.find((c) => String(c.id) === structForm.feeComponentId);
    if (!comp || !structForm.amountRupees) return;
    setStructDraftItems((prev) => [
      ...prev,
      {
        feeComponentId: comp.id,
        componentName: comp.name,
        amountRupees: Number(structForm.amountRupees),
        dueDate: structForm.dueDate,
      },
    ]);
  };

  const handleCreateStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const itemsToSend =
        structDraftItems.length > 0
          ? structDraftItems
          : structForm.feeComponentId && structForm.amountRupees
            ? [{ feeComponentId: Number(structForm.feeComponentId), amountRupees: Number(structForm.amountRupees), dueDate: structForm.dueDate }]
            : [];
      const res = await authFetch('/api/accounting/fee-structures', {
        method: 'POST',
        body: JSON.stringify({
          name: structForm.name,
          classId: structForm.classId ? Number(structForm.classId) : null,
          items: itemsToSend,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Fee structure "${json.structure.name}" saved.`);
      setStructForm((s) => ({ ...s, name: '' }));
      setStructDraftItems([]);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to create structure.');
    }
  };

  const handleApplyStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/accounting/apply-structure', {
        method: 'POST',
        body: JSON.stringify(applyStructForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Applied template to ${json.assignedStudents} student(s).`);
      loadAll();
      if (ledgerStudentId) loadStudentLedger(ledgerStudentId);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to apply structure.');
    }
  };

  const handleAdjustAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModal) return;
    try {
      const res = await authFetch(`/api/accounting/assignments/${adjustModal.id}/late-fee`, {
        method: 'POST',
        body: JSON.stringify(adjustForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Fee ledger adjustment recorded.');
      setAdjustModal(null);
      setAdjustForm({ lateFeeRupees: '0', discountRupees: '0', reason: '' });
      loadStudentLedger(ledgerStudentId);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Adjustment failed.');
    }
  };

  const handleApproveSubmission = async (id: number) => {
    try {
      const res = await authFetch(`/api/accounting/submissions/${id}/approve`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Payment approved & receipt ${json.receipt?.receiptNumber} generated.`);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Approval failed.');
    }
  };

  const handleRejectSubmission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModal) return;
    try {
      const res = await authFetch(`/api/accounting/submissions/${rejectModal.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('info', 'Submission rejected and parent notified.');
      setRejectModal(null);
      setRejectReason('');
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Rejection failed.');
    }
  };

  const handleCreateComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/accounting/fee-components', {
        method: 'POST',
        body: JSON.stringify(compForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Fee component ${json.component.name} added.`);
      setCompForm({ code: '', name: '', amountRupees: '', frequency: 'monthly' });
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Create component failed.');
    }
  };

  const handleToggleComponent = async (id: number) => {
    const res = await authFetch(`/api/accounting/fee-components/${id}/toggle`, { method: 'PATCH' });
    if (res.ok) {
      pushToast('info', 'Fee component status updated.');
      loadAll();
    }
  };

  const handleAssignFee = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/accounting/assign-fee', {
        method: 'POST',
        body: JSON.stringify(assignForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Assigned fee to ${json.assignedCount} student ledger(s).`);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Fee assignment failed.');
    }
  };

  const handleOfflinePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/accounting/offline-payments', {
        method: 'POST',
        body: JSON.stringify(offlineForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast(
        'success',
        json.receipt
          ? `Recorded offline payment & receipt ${json.receipt.receiptNumber}`
          : 'Cheque recorded as pending clearance.'
      );
      setOfflineForm((prev) => ({ ...prev, amountRupees: '', transactionReference: '', chequeNumber: '' }));
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Offline payment failed.');
    }
  };

  const handleChequeStatus = async (paymentId: number, clearanceStatus: 'cleared' | 'bounced') => {
    try {
      const res = await authFetch(`/api/accounting/payments/${paymentId}/cheque-status`, {
        method: 'POST',
        body: JSON.stringify({ clearanceStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Cheque marked ${clearanceStatus}.`);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Cheque update failed.');
    }
  };

  const handleCancelReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelReceiptModal) return;
    try {
      const res = await authFetch(`/api/accounting/receipts/${cancelReceiptModal.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('info', `Receipt ${cancelReceiptModal.receiptNumber} cancelled with audit record.`);
      setCancelReceiptModal(null);
      setCancelReason('');
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Cancellation failed.');
    }
  };

  const handleCreateRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/accounting/refunds', {
        method: 'POST',
        body: JSON.stringify(refundForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Refund request logged for approval.');
      setRefundForm({ paymentId: '', amountRupees: '', reason: '' });
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Refund creation failed.');
    }
  };

  const handleReviewRefund = async (id: number, decision: 'approved' | 'rejected') => {
    try {
      const res = await authFetch(`/api/accounting/refunds/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Refund ${decision}.`);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Refund review failed.');
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/accounting/reconciliation/import-csv', {
        method: 'POST',
        body: JSON.stringify({ csvContent }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Reconciled ${json.imported} bank rows (Batch ${json.batchCode}).`);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'CSV import failed.');
    }
  };

  if (loading && !dash) return <LoadingRows rows={6} />;

  const pendingSubs = submissions.filter((s) => s.status === 'pending_verification');

  return (
    <div className="space-y-5">
      {/* Navigation Subtabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
          {(
            [
              ['overview', `Verification & Ledger (${pendingSubs.length})`],
              ['structures', 'Fee Structures & Assign'],
              ['offline', 'Offline & Cheques'],
              ['receipts', 'Receipts & Refunds'],
              ['reports', 'Reconciliation & Reports'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubtab(id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
                subtab === id ? 'bg-[#0f2347] text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Overview & UPI Verification Queue */}
      {subtab === 'overview' && dash && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiMetric
              label="Total Fees Generated"
              value={formatInr(dash.stats.totalGeneratedPaise)}
              subtext={`Discounts: ${formatInr(dash.stats.discountsPaise)}`}
            />
            <KpiMetric
              label="Total Collected"
              value={formatInr(dash.stats.totalCollectedPaise)}
              subtext={`Today: ${formatInr(dash.stats.todayPaise)} · Month: ${formatInr(dash.stats.monthlyPaise)}`}
              tone="success"
            />
            <KpiMetric
              label="Outstanding Balance"
              value={formatInr(dash.stats.outstandingPaise)}
              subtext={`Overdue: ${formatInr(dash.stats.overduePaise)}`}
              tone={dash.stats.overduePaise > 0 ? 'danger' : 'warning'}
            />
            <KpiMetric
              label="UPI Verification Queue"
              value={`${dash.stats.pendingVerificationCount} Pending`}
              subtext={`${dash.stats.rejectedCount} Rejected · Refunds: ${formatInr(dash.stats.totalRefundedPaise)}`}
              tone={dash.stats.pendingVerificationCount > 0 ? 'warning' : 'default'}
            />
          </div>

          <Card
            title="Pending UPI Payment Verifications"
            subtitle="Only authorised accountant approval credits the student's fee ledger and issues a receipt"
          >
            {submissions.length === 0 ? (
              <EmptyState title="No UPI submissions yet" description="Parent UPI screenshot submissions will appear here for verification." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">UPI Reference</th>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Screenshot</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {submissions.map((sub) => (
                      <tr key={sub.id}>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold">{sub.studentName}</div>
                          <div className="font-mono text-[11px] text-slate-500">{sub.admissionNumber}</div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono font-semibold">{formatInr(sub.amountPaise)}</td>
                        <td className="py-2.5 pr-3 font-mono">{sub.upiReference}</td>
                        <td className="py-2.5 pr-3">{sub.paymentDate}</td>
                        <td className="py-2.5 pr-3">
                          <PrivateFileButton filePath={sub.screenshotPath} label="Inspect Proof" />
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusText status={sub.status} />
                          {sub.rejectionReason && (
                            <div className="mt-0.5 text-[11px] text-red-600">{sub.rejectionReason}</div>
                          )}
                        </td>
                        <td className="py-2.5 text-right space-x-2">
                          {canMutate && sub.status === 'pending_verification' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApproveSubmission(sub.id)}
                                className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectModal(sub)}
                                className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                              >
                                <XCircle className="h-3 w-3" />
                                Reject
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="grid gap-6 lg:grid-cols-12">
            <Card title="Payment Method Breakdown" className="lg:col-span-5">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dash.paymentMethodBreakdown.map((m) => ({
                      method: m.method.toUpperCase(),
                      rupees: Math.round(m.amountPaise / 100),
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="method" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="rupees" name="Collected (INR)" fill="#c6922c" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card title="Recent Settled & Pending Transactions" className="lg:col-span-7">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-2">Date</th>
                      <th className="py-2 pr-2">Student</th>
                      <th className="py-2 pr-2">Method</th>
                      <th className="py-2 pr-2">Reference</th>
                      <th className="py-2 pr-2">Amount</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {dash.recentTransactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2 pr-2 font-mono">{tx.paymentDate}</td>
                        <td className="py-2 pr-2 font-medium">{tx.studentName}</td>
                        <td className="py-2 pr-2 uppercase">{tx.paymentMethod}</td>
                        <td className="py-2 pr-2 font-mono text-[11px]">{tx.transactionReference}</td>
                        <td className="py-2 pr-2 font-mono font-semibold">{formatInr(tx.amountPaise)}</td>
                        <td className="py-2"><StatusText status={tx.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Fee Structures & Assignment */}
      {subtab === 'structures' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            <Card title="Configurable Fee Components" subtitle="Create, edit, or deactivate components" className="lg:col-span-6">
              <div className="space-y-4">
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {components.map((c) => (
                    <div key={c.id} className="flex items-center justify-between py-2.5 text-xs">
                      <div>
                        <div className="font-semibold">
                          <span className="font-mono text-[#c6922c]">{c.code}</span> · {c.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Default: {formatInr(c.defaultAmountPaise)} · {c.frequency}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusText status={c.isActive ? 'active' : 'revoked'} />
                        {canMutate && (
                          <button
                            type="button"
                            onClick={() => handleToggleComponent(c.id)}
                            className="rounded border border-slate-300 px-2 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700"
                          >
                            {c.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {canMutate && (
                  <form onSubmit={handleCreateComponent} className="space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
                    <div className="text-xs font-semibold">Add Fee Component</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input required value={compForm.code} onChange={(e) => setCompForm({ ...compForm, code: e.target.value })} placeholder="Code (e.g. LAB)" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                      <input required value={compForm.name} onChange={(e) => setCompForm({ ...compForm, name: e.target.value })} placeholder="Component Name" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                      <input required type="number" min="1" value={compForm.amountRupees} onChange={(e) => setCompForm({ ...compForm, amountRupees: e.target.value })} placeholder="Amount (INR)" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                      <select value={compForm.frequency} onChange={(e) => setCompForm({ ...compForm, frequency: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                        <option value="monthly">Monthly</option>
                        <option value="quarterly">Quarterly</option>
                        <option value="half_yearly">Half-Yearly</option>
                        <option value="annual">Annual</option>
                        <option value="one_time">One-Time</option>
                      </select>
                    </div>
                    <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#0f2347] px-3.5 py-2 text-xs font-semibold text-white">
                      <Plus className="h-3.5 w-3.5" />
                      Create Component
                    </button>
                  </form>
                )}
              </div>
            </Card>

            <Card title="Assign Individual Fee to Class or Student" subtitle="Supports concessions, sibling discounts & installment due dates" className="lg:col-span-6">
              {!canMutate ? (
                <p className="text-xs text-slate-500">Only Accountants or Super Administrators can assign fees.</p>
              ) : (
                <form onSubmit={handleAssignFee} className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAssignForm({ ...assignForm, targetType: 'class' })}
                      className={`rounded-lg border py-2 text-xs font-semibold ${
                        assignForm.targetType === 'class' ? 'border-[#0f2347] bg-[#0f2347] text-white' : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      Entire Class
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssignForm({ ...assignForm, targetType: 'student' })}
                      className={`rounded-lg border py-2 text-xs font-semibold ${
                        assignForm.targetType === 'student' ? 'border-[#0f2347] bg-[#0f2347] text-white' : 'border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      Single Student
                    </button>
                  </div>

                  {assignForm.targetType === 'class' ? (
                    <div>
                      <label className="block text-xs font-medium">Target Class</label>
                      <select value={assignForm.classId} onChange={(e) => setAssignForm({ ...assignForm, classId: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium">Target Student</label>
                      <select value={assignForm.studentId} onChange={(e) => setAssignForm({ ...assignForm, studentId: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                        {students.map((s) => (
                          <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium">Fee Component</label>
                      <select
                        value={assignForm.feeComponentId}
                        onChange={(e) => {
                          const c = components.find((x) => String(x.id) === e.target.value);
                          setAssignForm({
                            ...assignForm,
                            feeComponentId: e.target.value,
                            title: c ? c.name : assignForm.title,
                            amountRupees: c ? String(c.defaultAmountPaise / 100) : assignForm.amountRupees,
                          });
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        {components.filter((c) => c.isActive).map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium">Due Date</label>
                      <input required type="date" value={assignForm.dueDate} onChange={(e) => setAssignForm({ ...assignForm, dueDate: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium">Installment / Ledger Label</label>
                    <input required value={assignForm.title} onChange={(e) => setAssignForm({ ...assignForm, title: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium">Amount (INR)</label>
                      <input required type="number" min="1" value={assignForm.amountRupees} onChange={(e) => setAssignForm({ ...assignForm, amountRupees: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium">Discount (INR)</label>
                      <input type="number" min="0" value={assignForm.discountRupees} onChange={(e) => setAssignForm({ ...assignForm, discountRupees: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium">Concession Note</label>
                      <input value={assignForm.discountReason} onChange={(e) => setAssignForm({ ...assignForm, discountReason: e.target.value })} placeholder="e.g. Sibling discount" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                    </div>
                  </div>

                  <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2.5 text-xs font-semibold text-white hover:bg-[#1a3668]">
                    Assign Fee to Student Ledger(s)
                  </button>
                </form>
              )}
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <Card title="Academic-Year Fee Structure Templates" subtitle="Bundle components (Tuition + Transport + Annual + Smart Class) and apply in one click" className="lg:col-span-6">
              <div className="space-y-4 text-xs">
                {structures.length > 0 && (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {structures.map((st) => {
                      const items = structureItems.filter((i) => i.feeStructureId === st.id);
                      const totalPaise = items.reduce((sum, i) => sum + i.amountPaise, 0);
                      return (
                        <div key={st.id} className="flex items-center justify-between py-2">
                          <div>
                            <div className="font-semibold">{st.name}</div>
                            <div className="text-[11px] text-slate-500">{items.length} item(s) · Total {formatInr(totalPaise)}</div>
                          </div>
                          <StatusText status={st.isActive ? 'active' : 'revoked'} />
                        </div>
                      );
                    })}
                  </div>
                )}

                {canMutate && structures.length > 0 && (
                  <form onSubmit={handleApplyStructure} className="grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-4 dark:border-slate-800">
                    <select value={applyStructForm.feeStructureId} onChange={(e) => setApplyStructForm({ ...applyStructForm, feeStructureId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                      {structures.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                    </select>
                    <select value={applyStructForm.targetType} onChange={(e) => setApplyStructForm({ ...applyStructForm, targetType: e.target.value as 'class' | 'student' })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                      <option value="class">By Class</option>
                      <option value="student">By Student</option>
                    </select>
                    {applyStructForm.targetType === 'class' ? (
                      <select value={applyStructForm.classId} onChange={(e) => setApplyStructForm({ ...applyStructForm, classId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                        {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    ) : (
                      <select value={applyStructForm.studentId} onChange={(e) => setApplyStructForm({ ...applyStructForm, studentId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                        {students.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                      </select>
                    )}
                    <button type="submit" className="rounded bg-[#c6922c] px-3 py-1.5 font-bold text-[#0f2347]">Apply Structure</button>
                  </form>
                )}

                {canMutate && (
                  <form onSubmit={handleCreateStructure} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <div className="font-semibold">Create Fee Structure Template</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input required value={structForm.name} onChange={(e) => setStructForm({ ...structForm, name: e.target.value })} placeholder="Structure Name (e.g. Grade 1 Term II)" className="rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                      <select value={structForm.classId} onChange={(e) => setStructForm({ ...structForm, classId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                        <option value="">Any Class</option>
                        {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-4">
                      <select value={structForm.feeComponentId} onChange={(e) => {
                        const c = components.find((x) => String(x.id) === e.target.value);
                        setStructForm({ ...structForm, feeComponentId: e.target.value, amountRupees: c ? String(c.defaultAmountPaise / 100) : structForm.amountRupees });
                      }} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                        {components.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      <input type="number" min="1" value={structForm.amountRupees} onChange={(e) => setStructForm({ ...structForm, amountRupees: e.target.value })} placeholder="Amount" className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                      <input type="date" value={structForm.dueDate} onChange={(e) => setStructForm({ ...structForm, dueDate: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                      <button type="button" onClick={handleAddStructItem} className="rounded border border-slate-300 px-2 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700">+ Add Line</button>
                    </div>
                    {structDraftItems.length > 0 && (
                      <div className="rounded bg-slate-50 p-2 text-[11px] dark:bg-slate-800/50">
                        Draft Items: {structDraftItems.map((i, idx) => `${i.componentName} (${formatInr(i.amountRupees * 100)})`).join(', ')}
                      </div>
                    )}
                    <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-1.5 font-semibold text-white">Save Template</button>
                  </form>
                )}
              </div>
            </Card>

            <Card
              title="Student Fee Ledger & Late-Fee / Concession Adjustments"
              className="lg:col-span-6"
              action={
                <select value={ledgerStudentId} onChange={(e) => setLedgerStudentId(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950">
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
                  ))}
                </select>
              }
            >
              {!ledgerData ? (
                <p className="text-xs text-slate-500">Select a student to inspect component balances.</p>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/50">
                    <div>Net: <span className="font-mono font-bold">{formatInr(ledgerData.summary.totalNetPaise)}</span></div>
                    <div>Paid: <span className="font-mono font-bold text-emerald-700">{formatInr(ledgerData.summary.totalPaidPaise)}</span></div>
                    <div>Due: <span className="font-mono font-bold text-amber-700">{formatInr(ledgerData.summary.totalOutstandingPaise)}</span></div>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {ledgerData.assignments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between py-2">
                        <div>
                          <div className="font-semibold">{a.title}</div>
                          <div className="text-[11px] text-slate-500">
                            Due {a.dueDate} · Late {formatInr(a.lateFeePaise)} · Disc {formatInr(a.discountPaise)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-right">
                          <div>
                            <div className="font-mono font-semibold">{formatInr(a.outstandingPaise)} due</div>
                            <StatusText status={a.effectiveStatus} />
                          </div>
                          {canMutate && a.outstandingPaise > 0 && (
                            <button
                              type="button"
                              onClick={() => setAdjustModal({ id: a.id, title: a.title })}
                              className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700"
                            >
                              Adjust
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* Offline Payments & Cheque Clearance */}
      {subtab === 'offline' && dash && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card title="Record Offline Payment (Cash / UPI / Cheque)" className="lg:col-span-5">
            {!canMutate ? (
              <p className="text-xs text-slate-500">Accountant privileges required to record offline payments.</p>
            ) : (
              <form onSubmit={handleOfflinePayment} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium">Student *</label>
                  <select value={offlineForm.studentId} onChange={(e) => setOfflineForm({ ...offlineForm, studentId: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium">Amount (INR) *</label>
                    <input required type="number" min="1" value={offlineForm.amountRupees} onChange={(e) => setOfflineForm({ ...offlineForm, amountRupees: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Payment Method *</label>
                    <select value={offlineForm.paymentMethod} onChange={(e) => setOfflineForm({ ...offlineForm, paymentMethod: e.target.value as 'cash' | 'upi_offline' | 'cheque' | 'card' })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                      <option value="cash">Cash</option>
                      <option value="upi_offline">Desk UPI</option>
                      <option value="cheque">Cheque</option>
                      <option value="card">POS Card</option>
                    </select>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium">Reference / Voucher No. *</label>
                    <input required value={offlineForm.transactionReference} onChange={(e) => setOfflineForm({ ...offlineForm, transactionReference: e.target.value })} placeholder="e.g. CASH-2026-881" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Payment Date *</label>
                    <input required type="date" value={offlineForm.paymentDate} onChange={(e) => setOfflineForm({ ...offlineForm, paymentDate: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  </div>
                </div>

                {offlineForm.paymentMethod === 'cheque' && (
                  <div className="grid gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50 sm:grid-cols-2">
                    <input placeholder="Cheque Number" value={offlineForm.chequeNumber} onChange={(e) => setOfflineForm({ ...offlineForm, chequeNumber: e.target.value })} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                    <input placeholder="Bank Name" value={offlineForm.bankName} onChange={(e) => setOfflineForm({ ...offlineForm, bankName: e.target.value })} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                    <select value={offlineForm.clearanceStatus} onChange={(e) => setOfflineForm({ ...offlineForm, clearanceStatus: e.target.value as 'cleared' | 'pending' })} className="sm:col-span-2 rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                      <option value="pending">Pending Cheque Clearance (Does not settle ledger yet)</option>
                      <option value="cleared">Already Cleared</option>
                    </select>
                  </div>
                )}

                <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2.5 text-xs font-semibold text-white">
                  Record Payment
                </button>
              </form>
            )}
          </Card>

          <Card title="Cheque Clearance & Recent Counter Payments" subtitle="Only cleared cheques settle the fee ledger" className="lg:col-span-7">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2">Student</th>
                    <th className="py-2 pr-2">Method</th>
                    <th className="py-2 pr-2">Ref</th>
                    <th className="py-2 pr-2">Amount</th>
                    <th className="py-2 pr-2">Clearance</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dash.recentTransactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2 pr-2 font-medium">{tx.studentName}</td>
                      <td className="py-2 pr-2 uppercase">{tx.paymentMethod}</td>
                      <td className="py-2 pr-2 font-mono text-[11px]">{tx.transactionReference}</td>
                      <td className="py-2 pr-2 font-mono">{formatInr(tx.amountPaise)}</td>
                      <td className="py-2 pr-2"><StatusText status={tx.clearanceStatus} /></td>
                      <td className="py-2 text-right space-x-1.5">
                        {canMutate && tx.clearanceStatus === 'pending' && (
                          <>
                            <button type="button" onClick={() => handleChequeStatus(tx.id, 'cleared')} className="rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white">Clear</button>
                            <button type="button" onClick={() => handleChequeStatus(tx.id, 'bounced')} className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">Bounce</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Receipts & Refunds */}
      {subtab === 'receipts' && dash && (
        <div className="space-y-6">
          <Card title="Official Fee Receipts" subtitle="Download branded PDF receipts or perform audited cancellations">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Receipt No.</th>
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Paid</th>
                    <th className="py-2 pr-3">Balance Left</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {receipts.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#0f2347] dark:text-[#c6922c]">{r.receiptNumber}</td>
                      <td className="py-2.5 pr-3">{r.studentName} ({r.admissionNumber})</td>
                      <td className="py-2.5 pr-3 font-mono">{formatInr(r.amountPaidPaise)}</td>
                      <td className="py-2.5 pr-3 font-mono">{formatInr(r.remainingBalancePaise)}</td>
                      <td className="py-2.5 pr-3"><StatusText status={r.status} /></td>
                      <td className="py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() =>
                            downloadAuthenticatedBlob(`/api/accounting/receipts/${r.id}/pdf`, `${r.receiptNumber}.pdf`).catch(
                              (e) => pushToast('error', e.message)
                            )
                          }
                          className="inline-flex items-center gap-1 font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                        >
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </button>
                        {canMutate && r.status === 'issued' && (
                          <button
                            type="button"
                            onClick={() => setCancelReceiptModal(r)}
                            className="text-red-600 hover:underline"
                          >
                            Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-12">
            <Card title="Request Fee Refund" className="lg:col-span-5">
              {!canMutate ? (
                <p className="text-xs text-slate-500">Accountant role required to initiate refunds.</p>
              ) : (
                <form onSubmit={handleCreateRefund} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium">Settled Payment *</label>
                    <select required value={refundForm.paymentId} onChange={(e) => setRefundForm({ ...refundForm, paymentId: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                      <option value="">Select settled payment</option>
                      {dash.recentTransactions.filter((t) => t.status === 'settled').map((t) => (
                        <option key={t.id} value={t.id}>
                          #{t.id} · {t.studentName} · {formatInr(t.amountPaise)} ({t.transactionReference})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Refund Amount (INR) *</label>
                    <input required type="number" min="1" value={refundForm.amountRupees} onChange={(e) => setRefundForm({ ...refundForm, amountRupees: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Refund Reason *</label>
                    <input required minLength={5} value={refundForm.reason} onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  </div>
                  <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">
                    Submit Refund Request
                  </button>
                </form>
              )}
            </Card>

            <Card title="Refunds History & Approvals" className="lg:col-span-7">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-2">Student</th>
                      <th className="py-2 pr-2">Amount</th>
                      <th className="py-2 pr-2">Reason</th>
                      <th className="py-2 pr-2">Status</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {refunds.map((rf) => (
                      <tr key={rf.id}>
                        <td className="py-2 pr-2 font-medium">{rf.studentName}</td>
                        <td className="py-2 pr-2 font-mono">{formatInr(rf.amountPaise)}</td>
                        <td className="py-2 pr-2">{rf.reason}</td>
                        <td className="py-2 pr-2"><StatusText status={rf.status} /></td>
                        <td className="py-2 text-right space-x-1.5">
                          {canReviewRefund && rf.status === 'requested' && (
                            <>
                              <button type="button" onClick={() => handleReviewRefund(rf.id, 'approved')} className="rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white">Approve</button>
                              <button type="button" onClick={() => handleReviewRefund(rf.id, 'rejected')} className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">Reject</button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Bank Reconciliation & Financial Reports */}
      {subtab === 'reports' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12 no-print">
            <Card title="Bank Statement CSV Reconciliation" subtitle="Matches UPI references and flags duplicate or mismatched amounts" className="lg:col-span-5">
              <form onSubmit={handleImportCsv} className="space-y-3">
                <textarea
                  rows={5}
                  value={csvContent}
                  onChange={(e) => setCsvContent(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                {canMutate && (
                  <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white">
                    <Upload className="h-3.5 w-3.5" />
                    Import & Reconcile CSV
                  </button>
                )}
              </form>
            </Card>

            <Card title="Reconciliation Audit Results" className="lg:col-span-7">
              <div className="max-h-60 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-2">Batch</th>
                      <th className="py-2 pr-2">UPI Ref</th>
                      <th className="py-2 pr-2">Amount</th>
                      <th className="py-2 pr-2">Status</th>
                      <th className="py-2">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {reconRecords.map((rec) => (
                      <tr key={rec.id}>
                        <td className="py-2 pr-2 font-mono text-[11px]">{rec.batchCode}</td>
                        <td className="py-2 pr-2 font-mono">{rec.upiReference}</td>
                        <td className="py-2 pr-2 font-mono">{formatInr(rec.amountPaise)}</td>
                        <td className="py-2 pr-2"><StatusText status={rec.matchStatus} /></td>
                        <td className="py-2 text-slate-500">{rec.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {reportData && (
            <Card
              title="Comprehensive Accounting & Defaulters Report"
              subtitle="Filter by date range or class, export Excel, or print closing summary"
              action={
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <input type="date" value={reportFilters.from} onChange={(e) => setReportFilters({ ...reportFilters, from: e.target.value })} className="rounded border border-slate-300 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  <input type="date" value={reportFilters.to} onChange={(e) => setReportFilters({ ...reportFilters, to: e.target.value })} className="rounded border border-slate-300 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  <select value={reportFilters.classId} onChange={(e) => setReportFilters({ ...reportFilters, classId: e.target.value })} className="rounded border border-slate-300 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950">
                    <option value="">All Classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      downloadAuthenticatedBlob('/api/accounting/reports/export.xlsx', 'Royal_School_Fee_Report.xlsx').catch(
                        (e) => pushToast('error', e.message)
                      )
                    }
                    className="inline-flex items-center gap-1 rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold dark:border-slate-700"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print
                  </button>
                </div>
              }
            >
              <div className="mb-4 grid gap-3 sm:grid-cols-4 text-xs">
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                  <div className="text-slate-500">Expected Net</div>
                  <div className="font-mono text-sm font-bold">{formatInr(reportData.collectionSummary.totalNetPaise)}</div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                  <div className="text-slate-500">Collected</div>
                  <div className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {formatInr(reportData.collectionSummary.totalPaidPaise)}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                  <div className="text-slate-500">Outstanding</div>
                  <div className="font-mono text-sm font-bold text-amber-700 dark:text-amber-400">
                    {formatInr(reportData.collectionSummary.totalOutstandingPaise)}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                  <div className="text-slate-500">Defaulters Count</div>
                  <div className="font-mono text-sm font-bold">{reportData.defaulters.length} Students</div>
                </div>
              </div>

              <h4 className="mb-2 text-xs font-semibold text-slate-600 uppercase">Pending & Overdue Fee Defaulters</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Adm No.</th>
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3">Class</th>
                      <th className="py-2 pr-3">Total Pending</th>
                      <th className="py-2">Overdue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {reportData.defaulters.map((d) => (
                      <tr key={d.studentId}>
                        <td className="py-2 pr-3 font-mono">{d.admissionNumber}</td>
                        <td className="py-2 pr-3 font-semibold">{d.studentName}</td>
                        <td className="py-2 pr-3">{d.className} - {d.sectionName}</td>
                        <td className="py-2 pr-3 font-mono">{formatInr(d.outstandingPaise)}</td>
                        <td className="py-2 font-mono text-red-600">{formatInr(d.overduePaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Reject UPI Submission Modal */}
      <Modal open={Boolean(rejectModal)} onClose={() => setRejectModal(null)} title="Reject UPI Payment Submission" subtitle={rejectModal ? `${rejectModal.studentName} · Ref ${rejectModal.upiReference}` : ''}>
        <form onSubmit={handleRejectSubmission} className="space-y-3">
          <label className="block text-xs font-medium">Mandatory Rejection Reason *</label>
          <textarea
            required
            minLength={5}
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="e.g. Transaction reference not found in bank statement, or screenshot amount mismatch"
            className="w-full rounded-lg border border-slate-300 p-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectModal(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold">Cancel</button>
            <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white">Confirm Rejection</button>
          </div>
        </form>
      </Modal>

      {/* Cancel Receipt Modal */}
      <Modal open={Boolean(cancelReceiptModal)} onClose={() => setCancelReceiptModal(null)} title="Cancel Official Receipt" subtitle={cancelReceiptModal?.receiptNumber}>
        <form onSubmit={handleCancelReceipt} className="space-y-3">
          <label className="block text-xs font-medium">Audit Reason for Receipt Cancellation *</label>
          <input required minLength={5} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          <div className="flex justify-end gap-2">
            <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white">Cancel Receipt</button>
          </div>
        </form>
      </Modal>

      {/* Late Fee / Concession Adjustment Modal */}
      <Modal open={Boolean(adjustModal)} onClose={() => setAdjustModal(null)} title="Apply Late Fee or Concession" subtitle={adjustModal?.title}>
        <form onSubmit={handleAdjustAssignment} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-medium">Add Late Fee (INR)</label>
              <input type="number" min="0" value={adjustForm.lateFeeRupees} onChange={(e) => setAdjustForm({ ...adjustForm, lateFeeRupees: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
            </div>
            <div>
              <label className="block font-medium">Add Discount (INR)</label>
              <input type="number" min="0" value={adjustForm.discountRupees} onChange={(e) => setAdjustForm({ ...adjustForm, discountRupees: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
            </div>
          </div>
          <div>
            <label className="block font-medium">Audit Reason *</label>
            <input required minLength={3} value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} placeholder="e.g. Overdue fine / sibling concession" className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 font-semibold text-white">Save Fee Adjustment</button>
        </form>
      </Modal>
    </div>
  );
}
