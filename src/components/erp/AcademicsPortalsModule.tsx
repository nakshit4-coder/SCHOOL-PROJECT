import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  Send,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../lib/firebase';
import { formatDateShort, formatInr, type ClassItem, type SectionItem, type SubjectItem } from '../../types/erp';
import {
  Card,
  downloadAuthenticatedBlob,
  EmptyState,
  KpiMetric,
  LoadingRows,
  Modal,
  StatusText,
} from '../ui/Primitives';

function isSafePaymentUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return ['http:', 'https:', 'upi:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

// ==================== 1. TEACHER PORTAL ====================
export function TeacherPortalModule() {
  const { pushToast } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    assignments: Array<{
      id: number;
      classId: number;
      className: string;
      sectionId: number;
      sectionName: string;
      subjectId: number;
      subjectName: string;
      isClassTeacher: boolean;
    }>;
    students: Array<{ id: number; admissionNumber: string; fullName: string; classId: number; sectionId: number; className: string; sectionName: string }>;
    homework: Array<{ id: number; className: string; sectionName: string; subjectName: string; kind: string; title: string; description: string; dueDate: string }>;
    materials: Array<{ id: number; className: string; subjectName: string; title: string; description: string; createdAt: string }>;
    timetable: Array<{ id: number; dayOfWeek: string; periodLabel: string; startTime: string; endTime: string; className: string; sectionName: string; subjectName: string; roomName: string }>;
    submissions: Array<{ id: number; homeworkId: number; studentName: string; content: string; status: string; feedback: string; score: string }>;
    exams: Array<{ id: number; name: string }>;
  } | null>(null);

  const [subtab, setSubtab] = useState<'overview' | 'attendance' | 'homework' | 'marks'>('overview');
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attMap, setAttMap] = useState<Record<number, 'present' | 'absent' | 'late' | 'excused'>>({});

  const [hwForm, setHwForm] = useState({
    assignmentIdx: '0',
    kind: 'homework' as 'homework' | 'assignment',
    title: '',
    description: '',
    dueDate: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10),
  });
  const [matForm, setMatForm] = useState({ assignmentIdx: '0', title: '', description: '' });
  const [feedbackModal, setFeedbackModal] = useState<{ id: number; studentName: string } | null>(null);
  const [feedbackForm, setFeedbackForm] = useState({ feedback: '', score: '' });
  const [markForm, setMarkForm] = useState({ examId: '', studentId: '', subjectId: '', obtainedMarks: '', maxMarks: '100', remarks: '' });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/academics/teacher/overview');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
      const initAtt: Record<number, 'present'> = {};
      for (const s of json.students || []) initAtt[s.id] = 'present';
      setAttMap((prev) => (Object.keys(prev).length ? prev : initAtt));
      if (json.exams?.length && !markForm.examId) {
        setMarkForm((m) => ({
          ...m,
          examId: String(json.exams[0].id),
          studentId: json.students?.[0] ? String(json.students[0].id) : '',
          subjectId: json.assignments?.[0] ? String(json.assignments[0].subjectId) : '',
        }));
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to load Teacher Portal.');
    } finally {
      setLoading(false);
    }
  }, [markForm.examId, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveAttendance = async () => {
    if (!data) return;
    try {
      const records = data.students.map((s) => ({
        studentId: s.id,
        status: attMap[s.id] || 'present',
      }));
      const res = await authFetch('/api/academics/teacher/attendance', {
        method: 'POST',
        body: JSON.stringify({ attendanceDate: attDate, records }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Saved attendance for ${json.saved} student(s).`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to save attendance.');
    }
  };

  const handleCreateHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data?.assignments.length) return;
    const target = data.assignments[Number(hwForm.assignmentIdx)] || data.assignments[0];
    try {
      const res = await authFetch('/api/academics/teacher/homework', {
        method: 'POST',
        body: JSON.stringify({
          classId: target.classId,
          sectionId: target.sectionId,
          subjectId: target.subjectId,
          kind: hwForm.kind,
          title: hwForm.title,
          description: hwForm.description,
          dueDate: hwForm.dueDate,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Homework assigned to class.');
      setHwForm((f) => ({ ...f, title: '', description: '' }));
      loadData();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to create homework.');
    }
  };

  const handleCreateMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data?.assignments.length) return;
    const target = data.assignments[Number(matForm.assignmentIdx)] || data.assignments[0];
    try {
      const res = await authFetch('/api/academics/teacher/materials', {
        method: 'POST',
        body: JSON.stringify({
          classId: target.classId,
          subjectId: target.subjectId,
          title: matForm.title,
          description: matForm.description,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Study material published.');
      setMatForm((f) => ({ ...f, title: '', description: '' }));
      loadData();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to publish material.');
    }
  };

  const handleSaveFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackModal) return;
    try {
      const res = await authFetch(`/api/academics/teacher/submissions/${feedbackModal.id}/feedback`, {
        method: 'PATCH',
        body: JSON.stringify(feedbackForm),
      });
      if (!res.ok) throw new Error('Feedback save failed');
      pushToast('success', 'Submission graded with feedback.');
      setFeedbackModal(null);
      setFeedbackForm({ feedback: '', score: '' });
      loadData();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Feedback error');
    }
  };

  const handleSaveMark = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch(`/api/academics/exams/${markForm.examId}/marks`, {
        method: 'POST',
        body: JSON.stringify({
          studentId: markForm.studentId,
          subjectId: markForm.subjectId,
          obtainedMarks: markForm.obtainedMarks,
          maxMarks: markForm.maxMarks,
          remarks: markForm.remarks,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Marks saved (Grade ${json.mark.grade}).`);
      setMarkForm((f) => ({ ...f, obtainedMarks: '', remarks: '' }));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Marks save failed.');
    }
  };

  if (loading || !data) return <LoadingRows rows={6} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
        {(
          [
            ['overview', 'Classes & Timetable'],
            ['attendance', 'Class Attendance'],
            ['homework', 'Homework & Materials'],
            ['marks', 'Enter Exam Marks'],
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

      {subtab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card title="Assigned Classes & Subjects" className="lg:col-span-5">
            {data.assignments.length === 0 ? (
              <EmptyState title="No class allocations" description="Contact School Admin to map subjects and sections." />
            ) : (
              <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {data.assignments.map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-semibold">{a.className} - {a.sectionName}</div>
                      <div className="text-slate-500">{a.subjectName}</div>
                    </div>
                    {a.isClassTeacher && <span className="font-semibold text-[#c6922c]">Class Teacher</span>}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card title="Teaching Timetable" className="lg:col-span-7">
            {data.timetable.length === 0 ? (
              <EmptyState title="No periods scheduled" description="Run the timetable scheduler in Academics to populate periods." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Day</th>
                      <th className="py-2 pr-3">Period</th>
                      <th className="py-2 pr-3">Class</th>
                      <th className="py-2 pr-3">Subject</th>
                      <th className="py-2">Room</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.timetable.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 pr-3 font-semibold">{t.dayOfWeek}</td>
                        <td className="py-2 pr-3 font-mono">{t.periodLabel} ({t.startTime})</td>
                        <td className="py-2 pr-3">{t.className} - {t.sectionName}</td>
                        <td className="py-2 pr-3">{t.subjectName}</td>
                        <td className="py-2">{t.roomName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {subtab === 'attendance' && (
        <Card
          title="Mark Class Attendance"
          subtitle="Scoped to your assigned classes; RFID gate taps synchronize automatically"
          action={
            <div className="flex items-center gap-2">
              <input type="date" value={attDate} onChange={(e) => setAttDate(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
              <button type="button" onClick={handleSaveAttendance} className="rounded-lg bg-[#0f2347] px-3.5 py-1.5 text-xs font-semibold text-white">
                Save Attendance
              </button>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Adm No.</th>
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Class</th>
                  <th className="py-2">Attendance Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.students.map((st) => (
                  <tr key={st.id}>
                    <td className="py-2 pr-3 font-mono">{st.admissionNumber}</td>
                    <td className="py-2 pr-3 font-semibold">{st.fullName}</td>
                    <td className="py-2 pr-3">{st.className} - {st.sectionName}</td>
                    <td className="py-2 flex gap-2">
                      {(['present', 'late', 'absent', 'excused'] as const).map((status) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => setAttMap((m) => ({ ...m, [st.id]: status }))}
                          className={`rounded px-2.5 py-1 text-[11px] font-semibold capitalize ${
                            attMap[st.id] === status
                              ? status === 'absent'
                                ? 'bg-red-600 text-white'
                                : status === 'late'
                                ? 'bg-amber-600 text-white'
                                : 'bg-emerald-700 text-white'
                              : 'border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {status}
                        </button>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {subtab === 'homework' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Assign Homework / Assignment">
              <form onSubmit={handleCreateHomework} className="space-y-3">
                <div className="grid gap-2 sm:grid-cols-2">
                  <select value={hwForm.assignmentIdx} onChange={(e) => setHwForm({ ...hwForm, assignmentIdx: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                    {data.assignments.map((a, idx) => (
                      <option key={a.id} value={idx}>{a.className}-{a.sectionName} · {a.subjectName}</option>
                    ))}
                  </select>
                  <select value={hwForm.kind} onChange={(e) => setHwForm({ ...hwForm, kind: e.target.value as 'homework' | 'assignment' })} className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                    <option value="homework">Homework</option>
                    <option value="assignment">Graded Assignment</option>
                  </select>
                </div>
                <input required value={hwForm.title} onChange={(e) => setHwForm({ ...hwForm, title: e.target.value })} placeholder="Title" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                <textarea required rows={3} value={hwForm.description} onChange={(e) => setHwForm({ ...hwForm, description: e.target.value })} placeholder="Instructions & chapters" className="w-full rounded-lg border border-slate-300 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                <div className="flex items-center justify-between gap-3">
                  <input required type="date" value={hwForm.dueDate} onChange={(e) => setHwForm({ ...hwForm, dueDate: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white">Assign</button>
                </div>
              </form>
            </Card>

            <Card title="Share Study Material / Notes">
              <form onSubmit={handleCreateMaterial} className="space-y-3">
                <select value={matForm.assignmentIdx} onChange={(e) => setMatForm({ ...matForm, assignmentIdx: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                  {data.assignments.map((a, idx) => (
                    <option key={a.id} value={idx}>{a.className} · {a.subjectName}</option>
                  ))}
                </select>
                <input required value={matForm.title} onChange={(e) => setMatForm({ ...matForm, title: e.target.value })} placeholder="Material Title (e.g. Chapter 4 Revision Notes)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                <textarea rows={3} value={matForm.description} onChange={(e) => setMatForm({ ...matForm, description: e.target.value })} placeholder="Summary & reading points" className="w-full rounded-lg border border-slate-300 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white">Publish Study Material</button>
              </form>
            </Card>
          </div>

          <Card title="Student Homework Submissions & Feedback">
            {data.submissions.length === 0 ? (
              <EmptyState title="No submissions yet" description="Student homework submissions will appear here for grading and feedback." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3">Submission</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Feedback / Score</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.submissions.map((sub) => (
                      <tr key={sub.id}>
                        <td className="py-2 pr-3 font-semibold">{sub.studentName}</td>
                        <td className="py-2 pr-3 max-w-md">{sub.content}</td>
                        <td className="py-2 pr-3"><StatusText status={sub.status} /></td>
                        <td className="py-2 pr-3">{sub.feedback || '—'} {sub.score && `(${sub.score})`}</td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setFeedbackModal({ id: sub.id, studentName: sub.studentName });
                              setFeedbackForm({ feedback: sub.feedback || '', score: sub.score || '' });
                            }}
                            className="text-xs font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                          >
                            Grade
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {subtab === 'marks' && (
        <Card title="Subject-Wise Examination Marks Entry" subtitle="Auto-calculates percentage and academic grade on save">
          <form onSubmit={handleSaveMark} className="grid gap-3 sm:grid-cols-3">
            <select required value={markForm.examId} onChange={(e) => setMarkForm({ ...markForm, examId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {data.exams.map((ex) => (
                <option key={ex.id} value={ex.id}>{ex.name}</option>
              ))}
            </select>
            <select required value={markForm.studentId} onChange={(e) => setMarkForm({ ...markForm, studentId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {data.students.map((st) => (
                <option key={st.id} value={st.id}>{st.fullName} ({st.admissionNumber})</option>
              ))}
            </select>
            <select required value={markForm.subjectId} onChange={(e) => setMarkForm({ ...markForm, subjectId: e.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {data.assignments.map((a) => (
                <option key={a.id} value={a.subjectId}>{a.subjectName}</option>
              ))}
            </select>
            <input required type="number" min="0" value={markForm.obtainedMarks} onChange={(e) => setMarkForm({ ...markForm, obtainedMarks: e.target.value })} placeholder="Obtained Marks" className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
            <input required type="number" min="1" value={markForm.maxMarks} onChange={(e) => setMarkForm({ ...markForm, maxMarks: e.target.value })} placeholder="Max Marks" className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
            <input value={markForm.remarks} onChange={(e) => setMarkForm({ ...markForm, remarks: e.target.value })} placeholder="Remarks" className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
            <div className="sm:col-span-3 flex justify-end">
              <button type="submit" className="rounded-lg bg-[#0f2347] px-5 py-2 text-xs font-semibold text-white">Save Student Marks</button>
            </div>
          </form>
        </Card>
      )}

      <Modal open={Boolean(feedbackModal)} onClose={() => setFeedbackModal(null)} title="Grade Submission" subtitle={feedbackModal?.studentName}>
        <form onSubmit={handleSaveFeedback} className="space-y-3">
          <input required value={feedbackForm.feedback} onChange={(e) => setFeedbackForm({ ...feedbackForm, feedback: e.target.value })} placeholder="Teacher feedback" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
          <input value={feedbackForm.score} onChange={(e) => setFeedbackForm({ ...feedbackForm, score: e.target.value })} placeholder="Score / Grade (e.g. 9/10)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
          <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">Submit Feedback</button>
        </form>
      </Modal>
    </div>
  );
}

// ==================== 2. PARENT PORTAL (Mobile-First, Multi-Child) ====================
export function ParentPortalModule() {
  const { pushToast } = useAuth();
  const [loading, setLoading] = useState(true);
  const [children, setChildren] = useState<
    Array<{
      profile: { id: number; admissionNumber: string; fullName: string; className: string; sectionName: string };
      attendance: Array<{ id: number; attendanceDate: string; status: string; source: string; entryTime: string | null; exitTime: string | null }>;
      rfidEvents: Array<{ id: number; eventType: string; eventTimestamp: string }>;
      feeSummary: { totalNetPaise: number; totalPaidPaise: number; totalOutstandingPaise: number };
      feeAssignments: Array<{ id: number; title: string; dueDate: string; amountPaise: number; paidPaise: number; outstandingPaise: number; status: string }>;
      paymentSubmissions?: Array<{ id: number; amountPaise: number; upiReference: string; paymentDate: string; status: string; rejectionReason: string; createdAt: string }>;
      installments?: Array<{ id: number; installmentNumber: number; title: string; amountPaise: number; paidPaise: number; dueDate: string; status: string }>;
      receipts: Array<{ id: number; receiptNumber: string; amountPaidPaise: number; status: string; createdAt: string }>;
      homework: Array<{ id: number; subjectName: string; title: string; description: string; dueDate: string }>;
      results: Array<{ examinationId: number; examName: string; subjectName: string; obtainedMarks: number; maxMarks: number; grade: string }>;
      timetable: Array<{ dayOfWeek: string; periodLabel: string; startTime: string; subjectName: string }>;
      todayAttendance: { status: string; entryTime: string | null; exitTime: string | null } | null;
    }>
  >([]);
  const [announcements, setAnnouncements] = useState<Array<{ id: number; title: string; body: string; createdAt: string }>>([]);
  const [schoolUpi, setSchoolUpi] = useState<{ upiId: string; upiPaymentLink: string; hasQrImage: boolean } | null>(null);
  const [qrBlobUrl, setQrBlobUrl] = useState<string | null>(null);

  const [selectedIdx, setSelectedIdx] = useState(0);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payForm, setPayForm] = useState({ amountRupees: '', upiReference: '', paymentDate: new Date().toISOString().slice(0, 10), notes: '' });
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [submittingPay, setSubmittingPay] = useState(false);

  const loadParent = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/academics/parent/overview');
      const json = await res.json();
      setChildren(json.children || []);
      setAnnouncements(json.announcements || []);
      setSchoolUpi(json.schoolUpi || null);
      if (json.schoolUpi?.hasQrImage) {
        const qrRes = await authFetch('/api/admin/upi-qr-image');
        if (qrRes.ok) {
          const blob = await qrRes.blob();
          setQrBlobUrl(URL.createObjectURL(blob));
        }
      }
    } catch {
      pushToast('error', 'Failed to load Parent Portal.');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadParent();
  }, [loadParent]);

  const activeChild = children[selectedIdx];

  const handleSubmitUpiProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChild || !proofFile) return;
    setSubmittingPay(true);
    try {
      const fd = new FormData();
      fd.append('studentId', String(activeChild.profile.id));
      fd.append('amountRupees', payForm.amountRupees);
      fd.append('upiReference', payForm.upiReference);
      fd.append('paymentDate', payForm.paymentDate);
      fd.append('notes', payForm.notes);
      fd.append('screenshot', proofFile);

      const res = await authFetch('/api/accounting/submissions', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Payment proof submitted! Pending Accountant verification.');
      setPayModalOpen(false);
      setPayForm({ amountRupees: '', upiReference: '', paymentDate: new Date().toISOString().slice(0, 10), notes: '' });
      setProofFile(null);
      loadParent();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setSubmittingPay(false);
    }
  };

  if (loading) return <LoadingRows rows={6} />;
  if (children.length === 0) {
    return (
      <EmptyState
        title="No Children Linked Yet"
        description="Once the school administration registers or approves your child's admission with your email, their live attendance, fees, and academics will appear here."
      />
    );
  }

  const uniqueExams = Array.from(new Set(activeChild.results.map((r) => `${r.examinationId}::${r.examName}`)));

  return (
    <div className="space-y-5">
      {/* Multi-child selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {children.map((ch, idx) => (
            <button
              key={ch.profile.id}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`rounded-xl border px-4 py-2 text-left text-xs transition ${
                selectedIdx === idx
                  ? 'border-[#0f2347] bg-[#0f2347] text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <div className="font-bold">{ch.profile.fullName}</div>
              <div className="text-[11px] opacity-80">
                {ch.profile.className} - {ch.profile.sectionName} · {ch.profile.admissionNumber}
              </div>
            </button>
          ))}
        </div>

        {activeChild.feeSummary.totalOutstandingPaise > 0 && (
          <button
            type="button"
            onClick={() => {
              setPayForm((p) => ({ ...p, amountRupees: String(activeChild.feeSummary.totalOutstandingPaise / 100) }));
              setPayModalOpen(true);
            }}
            className="rounded-lg bg-[#c6922c] px-4 py-2 text-xs font-bold text-[#0f2347] hover:brightness-95"
          >
            Pay Fees via UPI ({formatInr(activeChild.feeSummary.totalOutstandingPaise)})
          </button>
        )}
      </div>

      {/* Child Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiMetric
          label="Today's Gate / Class Status"
          value={activeChild.todayAttendance ? activeChild.todayAttendance.status.toUpperCase() : 'NO SCAN YET'}
          subtext={
            activeChild.todayAttendance?.entryTime
              ? `Entry: ${activeChild.todayAttendance.entryTime}${activeChild.todayAttendance.exitTime ? ` · Exit: ${activeChild.todayAttendance.exitTime}` : ''}`
              : 'RFID & teacher attendance synced'
          }
          tone={activeChild.todayAttendance?.status === 'absent' ? 'danger' : 'success'}
        />
        <KpiMetric
          label="Fee Balance Due"
          value={formatInr(activeChild.feeSummary.totalOutstandingPaise)}
          subtext={`Paid: ${formatInr(activeChild.feeSummary.totalPaidPaise)}`}
          tone={activeChild.feeSummary.totalOutstandingPaise > 0 ? 'warning' : 'success'}
        />
        <KpiMetric
          label="Pending Homework"
          value={activeChild.homework.length}
          subtext={`${activeChild.profile.className} - ${activeChild.profile.sectionName}`}
        />
        <KpiMetric
          label="Published Results"
          value={`${uniqueExams.length} Exam(s)`}
          subtext="Verified academic report cards"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Fee Ledger & Receipts */}
        <Card title="Fee Components & Verified Receipts" className="lg:col-span-6">
          <div className="space-y-4">
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {activeChild.feeAssignments.map((fa) => (
                <div key={fa.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="font-semibold">{fa.title}</div>
                    <div className="text-[11px] text-slate-500">Due: {fa.dueDate}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-semibold">{formatInr(fa.outstandingPaise)} due</div>
                    <StatusText status={fa.status} />
                  </div>
                </div>
              ))}
            </div>

            {activeChild.installments && activeChild.installments.length > 0 && (
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-500 uppercase">Installment Schedule</div>
                <div className="mt-2 space-y-1.5 text-xs">
                  {activeChild.installments.map((inst) => (
                    <div key={inst.id} className="flex items-center justify-between">
                      <span>#{inst.installmentNumber} · {inst.title} (Due {inst.dueDate})</span>
                      <span className="font-mono">{formatInr(inst.paidPaise)} / {formatInr(inst.amountPaise)} · <StatusText status={inst.status} /></span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeChild.paymentSubmissions && activeChild.paymentSubmissions.length > 0 && (
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-500 uppercase">UPI Verification Tracker</div>
                <div className="mt-2 space-y-2 text-xs">
                  {activeChild.paymentSubmissions.map((sub) => (
                    <div key={sub.id} className="rounded border border-slate-200 p-2 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold">{sub.upiReference} · {formatInr(sub.amountPaise)}</span>
                        <StatusText status={sub.status} />
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">Paid on {sub.paymentDate}</div>
                      {sub.rejectionReason && (
                        <div className="mt-1 text-[11px] text-red-600">Reason: {sub.rejectionReason}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeChild.receipts.length > 0 && (
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-500 uppercase">Receipt Downloads</div>
                <div className="mt-2 space-y-1.5">
                  {activeChild.receipts.map((r) => (
                    <div key={r.id} className="flex items-center justify-between text-xs">
                      <span className="font-mono">{r.receiptNumber} · {formatInr(r.amountPaidPaise)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadAuthenticatedBlob(`/api/accounting/receipts/${r.id}/pdf`, `${r.receiptNumber}.pdf`).catch(
                            (e) => pushToast('error', e.message)
                          )
                        }
                        className="inline-flex items-center gap-1 font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                      >
                        <Download className="h-3 w-3" />
                        PDF
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* RFID & Daily Attendance */}
        <Card title="RFID Entry/Exit & Monthly Attendance" className="lg:col-span-6">
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-2">Date</th>
                  <th className="py-2 pr-2">Source</th>
                  <th className="py-2 pr-2">Entry / Exit</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {activeChild.attendance.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 pr-2 font-mono">{a.attendanceDate}</td>
                    <td className="py-2 pr-2 uppercase">{a.source}</td>
                    <td className="py-2 pr-2 font-mono">{a.entryTime || '—'} / {a.exitTime || '—'}</td>
                    <td className="py-2"><StatusText status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card title="Published Examination Results & Report Cards" className="lg:col-span-6">
          {activeChild.results.length === 0 ? (
            <EmptyState title="No published exam results" description="Unpublished marks remain hidden until released by the Principal." />
          ) : (
            <div className="space-y-3">
              {uniqueExams.map((pair) => {
                const [exId, exName] = pair.split('::');
                return (
                  <div key={exId} className="flex items-center justify-between rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800/50">
                    <span className="font-semibold">{exName}</span>
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedBlob(
                          `/api/academics/exams/${exId}/report-card/${activeChild.profile.id}/pdf`,
                          `ReportCard_${activeChild.profile.admissionNumber}.pdf`
                        ).catch((e) => pushToast('error', e.message))
                      }
                      className="inline-flex items-center gap-1 font-semibold text-[#0f2347] hover:underline dark:text-[#c6922c]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Report Card PDF
                    </button>
                  </div>
                );
              })}
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-1.5 pr-2">Subject</th>
                    <th className="py-1.5 pr-2">Marks</th>
                    <th className="py-1.5">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeChild.results.map((r, i) => (
                    <tr key={i}>
                      <td className="py-1.5 pr-2">{r.subjectName}</td>
                      <td className="py-1.5 pr-2 font-mono">{r.obtainedMarks}/{r.maxMarks}</td>
                      <td className="py-1.5 font-bold">{r.grade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Homework, Class Timetable & School Notices" className="lg:col-span-6">
          <div className="space-y-3 text-xs">
            {activeChild.homework.map((h) => (
              <div key={h.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex justify-between font-semibold">
                  <span>{h.subjectName} · {h.title}</span>
                  <span className="font-mono text-[#c6922c]">Due {h.dueDate}</span>
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{h.description}</p>
              </div>
            ))}
            {activeChild.timetable && activeChild.timetable.length > 0 && (
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="mb-1.5 text-[11px] font-semibold text-slate-500 uppercase">Class Timetable</div>
                {activeChild.timetable.slice(0, 6).map((t, idx) => (
                  <div key={idx} className="flex justify-between border-b border-slate-100 py-1 dark:border-slate-800">
                    <span className="font-semibold">{t.dayOfWeek} · {t.periodLabel} ({t.startTime})</span>
                    <span>{t.subjectName}</span>
                  </div>
                ))}
              </div>
            )}
            {announcements.slice(0, 3).map((a) => (
              <div key={a.id} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/40">
                <div className="font-semibold">{a.title}</div>
                <p className="mt-0.5 text-slate-600 dark:text-slate-300">{a.body}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* UPI Payment Submission Modal */}
      <Modal
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Submit UPI Fee Payment & Verification Proof"
        subtitle={`${activeChild.profile.fullName} · Outstanding ${formatInr(activeChild.feeSummary.totalOutstandingPaise)}`}
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-700 dark:bg-slate-950">
            <div className="font-semibold text-[#0f2347] dark:text-white">Official School UPI Details</div>
            <div className="mt-1 font-mono">UPI ID: {schoolUpi?.upiId || 'Configure in Admin Settings'}</div>
            {isSafePaymentUrl(schoolUpi?.upiPaymentLink) && (
              <a
                href={schoolUpi!.upiPaymentLink}
                rel="noopener noreferrer"
                className="mt-2 inline-block font-semibold text-[#0f2347] underline dark:text-[#c6922c]"
              >
                Open UPI Payment Link →
              </a>
            )}
            {qrBlobUrl && (
              <img src={qrBlobUrl} alt="School Official UPI QR" className="mt-3 h-36 w-36 rounded border border-slate-200 object-contain bg-white p-1" />
            )}
          </div>

          <form onSubmit={handleSubmitUpiProof} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium">Amount Paid (INR) *</label>
                <input required type="number" min="1" step="0.01" value={payForm.amountRupees} onChange={(e) => setPayForm({ ...payForm, amountRupees: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium">UPI Reference / UTR Number *</label>
                <input required minLength={6} value={payForm.upiReference} onChange={(e) => setPayForm({ ...payForm, upiReference: e.target.value })} placeholder="12-digit UTR / Ref" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium">Payment Date *</label>
              <input required type="date" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium">Upload Payment Screenshot / Receipt *</label>
              <input required type="file" accept="image/*,.pdf" onChange={(e) => setProofFile(e.target.files?.[0] || null)} className="mt-1 w-full text-xs" />
            </div>
            <div>
              <label className="block text-xs font-medium">Notes (Optional)</label>
              <input value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })} placeholder="Partial or full installment note" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
            </div>
            <button type="submit" disabled={submittingPay} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0f2347] py-2.5 text-xs font-semibold text-white">
              <Upload className="h-3.5 w-3.5" />
              {submittingPay ? 'Uploading Proof...' : 'Submit for Accountant Verification'}
            </button>
          </form>
        </div>
      </Modal>
    </div>
  );
}

// ==================== 3. STUDENT PORTAL ====================
export function StudentPortalModule() {
  const { pushToast } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    profile: { id: number; admissionNumber: string; fullName: string; className: string; sectionName: string };
    timetable: Array<{ dayOfWeek: string; periodLabel: string; startTime: string; subjectName: string; roomName: string }>;
    homework: Array<{ id: number; subjectName: string; title: string; description: string; dueDate: string; submission: { content: string; status: string; feedback: string } | null }>;
    materials: Array<{ id: number; subjectName: string; title: string; description: string; createdAt: string }>;
    examSchedules: Array<{ examName: string; subjectName: string; examDate: string; startTime: string; maxMarks: number }>;
    results: Array<{ examinationId: number; examName: string; subjectName: string; obtainedMarks: number; maxMarks: number; grade: string }>;
    attendance: Array<{ id: number; attendanceDate: string; status: string; entryTime: string | null }>;
  } | null>(null);

  const [submitModal, setSubmitModal] = useState<{ homeworkId: number; title: string } | null>(null);
  const [answerText, setAnswerText] = useState('');

  const loadStudent = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/academics/student/overview');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setData(json);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to load student portal.');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadStudent();
  }, [loadStudent]);

  const handleSubmitHw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitModal) return;
    try {
      const res = await authFetch(`/api/academics/student/homework/${submitModal.homeworkId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ content: answerText }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Homework submitted to teacher.');
      setSubmitModal(null);
      setAnswerText('');
      loadStudent();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Submission failed.');
    }
  };

  if (loading || !data) return <LoadingRows rows={6} />;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiMetric label="Student Profile" value={data.profile.fullName} subtext={`${data.profile.admissionNumber} · ${data.profile.className}-${data.profile.sectionName}`} />
        <KpiMetric label="Homework Tasks" value={data.homework.length} subtext={`${data.materials.length} Study Materials Available`} />
        <KpiMetric label="Attendance Logs" value={data.attendance.length} subtext="Recent synced school days" />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card title="Homework & Online Submissions" className="lg:col-span-6">
          <div className="space-y-3 text-xs">
            {data.homework.map((h) => (
              <div key={h.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex items-center justify-between font-semibold">
                  <span>{h.subjectName} · {h.title}</span>
                  <span className="font-mono text-[#c6922c]">Due {h.dueDate}</span>
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{h.description}</p>
                <div className="mt-2 flex items-center justify-between">
                  {h.submission ? (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" />
                      {h.submission.status.toUpperCase()} {h.submission.feedback ? `· ${h.submission.feedback}` : ''}
                    </span>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-400">Not submitted</span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitModal({ homeworkId: h.id, title: h.title });
                      setAnswerText(h.submission?.content || '');
                    }}
                    className="inline-flex items-center gap-1 rounded bg-[#0f2347] px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    <Send className="h-3 w-3" />
                    {h.submission ? 'Update' : 'Submit'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Study Materials & Class Timetable" className="lg:col-span-6">
          <div className="space-y-4 text-xs">
            {data.materials.map((m) => (
              <div key={m.id} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                <div className="flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1.5"><BookOpen className="h-3.5 w-3.5 text-[#c6922c]" />{m.title}</span>
                  <span className="text-slate-500">{m.subjectName}</span>
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{m.description}</p>
              </div>
            ))}
            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <div className="mb-2 font-semibold text-slate-500 uppercase">Class Timetable</div>
              {data.timetable.slice(0, 6).map((t, idx) => (
                <div key={idx} className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="font-semibold">{t.dayOfWeek} · {t.periodLabel}</span>
                  <span>{t.subjectName} ({t.roomName})</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card title="Upcoming Examination Schedules" className="lg:col-span-4">
          {data.examSchedules.length === 0 ? (
            <EmptyState title="No exam dates scheduled" description="Upcoming examination dates for your class will appear here." />
          ) : (
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {data.examSchedules.map((sch, idx) => (
                <div key={idx} className="py-2">
                  <div className="flex justify-between font-semibold">
                    <span>{sch.subjectName}</span>
                    <span className="font-mono text-[#c6922c]">{sch.examDate}</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {sch.examName} · {sch.startTime} · Max {sch.maxMarks} marks
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Published Examination Results & Report Cards" className="lg:col-span-4">
          {data.results.length === 0 ? (
            <EmptyState title="No published results yet" description="Results appear after Principal publication." />
          ) : (
            <div className="space-y-3 text-xs">
              {Array.from(new Set(data.results.map((r) => `${r.examinationId}::${r.examName}`))).map((pair) => {
                const [exId, exName] = pair.split('::');
                return (
                  <div key={exId} className="flex items-center justify-between rounded bg-slate-50 p-2.5 dark:bg-slate-800/50">
                    <span className="font-semibold">{exName}</span>
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedBlob(
                          `/api/academics/exams/${exId}/report-card/${data.profile.id}/pdf`,
                          `ReportCard_${data.profile.admissionNumber}.pdf`
                        ).catch((e) => pushToast('error', e.message))
                      }
                      className="inline-flex items-center gap-1 font-semibold text-[#0f2347] hover:underline dark:text-[#c6922c]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </button>
                  </div>
                );
              })}
              <table className="w-full text-left">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-1.5 pr-2">Subject</th>
                    <th className="py-1.5 pr-2">Marks</th>
                    <th className="py-1.5">Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.results.map((r, i) => (
                    <tr key={i}>
                      <td className="py-1.5 pr-2">{r.subjectName}</td>
                      <td className="py-1.5 pr-2 font-mono">{r.obtainedMarks}/{r.maxMarks}</td>
                      <td className="py-1.5 font-bold">{r.grade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Recent Attendance History" className="lg:col-span-4">
          {data.attendance.length === 0 ? (
            <EmptyState title="No attendance logged yet" description="Gate RFID scans and teacher roll calls appear here." />
          ) : (
            <div className="max-h-60 overflow-y-auto text-xs">
              <table className="w-full text-left">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-1.5 pr-2">Date</th>
                    <th className="py-1.5 pr-2">Entry</th>
                    <th className="py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.attendance.map((att) => (
                    <tr key={att.id}>
                      <td className="py-1.5 pr-2 font-mono">{att.attendanceDate}</td>
                      <td className="py-1.5 pr-2 font-mono">{att.entryTime || '—'}</td>
                      <td className="py-1.5"><StatusText status={att.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Modal open={Boolean(submitModal)} onClose={() => setSubmitModal(null)} title="Submit Homework" subtitle={submitModal?.title}>
        <form onSubmit={handleSubmitHw} className="space-y-3">
          <textarea required minLength={4} rows={4} value={answerText} onChange={(e) => setAnswerText(e.target.value)} placeholder="Write your solution or submission summary..." className="w-full rounded-lg border border-slate-300 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
          <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">Submit Assignment</button>
        </form>
      </Modal>
    </div>
  );
}

// ==================== 4. EXAMS & REPORT CARDS ====================
export function ExamsModule() {
  const { user, pushToast } = useAuth();
  const canManage = ['super_admin', 'school_admin', 'principal'].includes(user?.roleKey || '');

  const [exams, setExams] = useState<Array<{ id: number; name: string; startDate: string; endDate: string; isPublished: boolean }>>([]);
  const [schedules, setSchedules] = useState<Array<{ id: number; examinationId: number; className: string; subjectName: string; examDate: string; startTime: string; maxMarks: number }>>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);
  const [marksList, setMarksList] = useState<
    Array<{ id: number; studentId: number; studentName: string; admissionNumber: string; subjectName: string; obtainedMarks: number; maxMarks: number; grade: string }>
  >([]);
  const [examForm, setExamForm] = useState({ name: '', startDate: '', endDate: '' });
  const [schedForm, setSchedForm] = useState({ classId: '', subjectId: '', examDate: '', startTime: '09:30', maxMarks: '100', passingMarks: '35' });

  const loadExams = useCallback(async () => {
    const [exRes, metaRes] = await Promise.all([authFetch('/api/academics/exams'), authFetch('/api/admin/academics/meta')]);
    const json = await exRes.json();
    const meta = await metaRes.json();
    setExams(json.exams || []);
    setSchedules(json.schedules || []);
    setClasses(meta.classes || []);
    setSubjects(meta.subjects || []);
    if (json.exams?.length && !selectedExamId) {
      setSelectedExamId(json.exams[0].id);
    }
    if (meta.classes?.length && !schedForm.classId) {
      setSchedForm((s) => ({
        ...s,
        classId: String(meta.classes[0].id),
        subjectId: meta.subjects?.[0] ? String(meta.subjects[0].id) : '',
      }));
    }
  }, [schedForm.classId, selectedExamId]);

  useEffect(() => {
    loadExams();
  }, [loadExams]);

  useEffect(() => {
    if (!selectedExamId) return;
    authFetch(`/api/academics/exams/${selectedExamId}/marks`)
      .then((r) => r.json())
      .then((json) => setMarksList(json.marks || []))
      .catch(() => {});
  }, [selectedExamId]);

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/academics/exams', { method: 'POST', body: JSON.stringify(examForm) });
    if (res.ok) {
      pushToast('success', 'Examination created.');
      setExamForm({ name: '', startDate: '', endDate: '' });
      loadExams();
    }
  };

  const handleAddSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId) return;
    const res = await authFetch(`/api/academics/exams/${selectedExamId}/schedules`, {
      method: 'POST',
      body: JSON.stringify(schedForm),
    });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', 'Exam subject schedule saved.');
      loadExams();
    } else {
      pushToast('error', json.error || 'Failed to schedule subject.');
    }
  };

  const togglePublish = async (examId: number, next: boolean) => {
    const res = await authFetch(`/api/academics/exams/${examId}/publish`, {
      method: 'PATCH',
      body: JSON.stringify({ isPublished: next }),
    });
    if (res.ok) {
      pushToast('success', next ? 'Results published to parents and students.' : 'Results unpublished.');
      loadExams();
    }
  };

  const examSchedules = schedules.filter((s) => s.examinationId === selectedExamId);

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        <Card title="Examinations & Publication Control" className="lg:col-span-5">
          <div className="space-y-3">
            {exams.map((ex) => (
              <div
                key={ex.id}
                onClick={() => setSelectedExamId(ex.id)}
                className={`cursor-pointer rounded-lg border p-3 text-xs ${
                  selectedExamId === ex.id ? 'border-[#0f2347] bg-slate-50 dark:border-[#c6922c] dark:bg-slate-800/50' : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{ex.name}</span>
                  <StatusText status={ex.isPublished ? 'published' : 'pending'} />
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">{ex.startDate} → {ex.endDate}</div>
                {canManage && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePublish(ex.id, !ex.isPublished);
                    }}
                    className="mt-2 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold hover:bg-white dark:border-slate-700"
                  >
                    {ex.isPublished ? 'Unpublish Results' : 'Publish Results'}
                  </button>
                )}
              </div>
            ))}

            {canManage && (
              <form onSubmit={handleCreateExam} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold">Create New Examination</div>
                <input required value={examForm.name} onChange={(e) => setExamForm({ ...examForm, name: e.target.value })} placeholder="Exam Title (e.g. Annual Term 2027)" className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                <div className="grid grid-cols-2 gap-2">
                  <input required type="date" value={examForm.startDate} onChange={(e) => setExamForm({ ...examForm, startDate: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  <input required type="date" value={examForm.endDate} onChange={(e) => setExamForm({ ...examForm, endDate: e.target.value })} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                </div>
                <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">Create Exam</button>
              </form>
            )}
          </div>
        </Card>

        <div className="space-y-6 lg:col-span-7">
          <Card title="Class-Wise Examination Schedule">
            {examSchedules.length === 0 ? (
              <p className="text-xs text-slate-500">No subject dates scheduled for this exam yet.</p>
            ) : (
              <div className="mb-3 divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {examSchedules.map((sch) => (
                  <div key={sch.id} className="flex justify-between py-1.5">
                    <span className="font-semibold">{sch.className} · {sch.subjectName}</span>
                    <span className="font-mono">{sch.examDate} at {sch.startTime} (Max {sch.maxMarks})</span>
                  </div>
                ))}
              </div>
            )}
            {canManage && selectedExamId && (
              <form onSubmit={handleAddSchedule} className="mt-3 grid gap-2 border-t border-slate-200 pt-3 text-xs sm:grid-cols-6 dark:border-slate-800">
                <select value={schedForm.classId} onChange={(e) => setSchedForm({ ...schedForm, classId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={schedForm.subjectId} onChange={(e) => setSchedForm({ ...schedForm, subjectId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <input required type="date" value={schedForm.examDate} onChange={(e) => setSchedForm({ ...schedForm, examDate: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                <input required value={schedForm.startTime} onChange={(e) => setSchedForm({ ...schedForm, startTime: e.target.value })} placeholder="09:30" className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                <input required type="number" min="10" value={schedForm.maxMarks} onChange={(e) => setSchedForm({ ...schedForm, maxMarks: e.target.value })} placeholder="Max" className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                <button type="submit" className="rounded bg-[#0f2347] px-3 py-1.5 font-semibold text-white">Add Date</button>
              </form>
            )}
          </Card>

          <Card title="Recorded Marks & Report Card PDFs">
            {marksList.length === 0 ? (
              <EmptyState title="No marks entered for this exam" description="Teachers can enter subject marks from the Teacher Portal." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-2">Student</th>
                      <th className="py-2 pr-2">Subject</th>
                      <th className="py-2 pr-2">Marks</th>
                      <th className="py-2 pr-2">Grade</th>
                      <th className="py-2 text-right">Report Card</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {marksList.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 pr-2 font-medium">{m.studentName} ({m.admissionNumber})</td>
                        <td className="py-2 pr-2">{m.subjectName}</td>
                        <td className="py-2 pr-2 font-mono">{m.obtainedMarks}/{m.maxMarks}</td>
                        <td className="py-2 pr-2 font-bold">{m.grade}</td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthenticatedBlob(
                                `/api/academics/exams/${selectedExamId}/report-card/${m.studentId}/pdf`,
                                `ReportCard_${m.admissionNumber}.pdf`
                              ).catch((e) => pushToast('error', e.message))
                            }
                            className="inline-flex items-center gap-1 font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

// ==================== 5. TIMETABLE & CONSTRAINT SOLVER ====================
export function TimetableModule() {
  const { user, pushToast } = useAuth();
  const isAdmin = ['super_admin', 'school_admin'].includes(user?.roleKey || '');

  const [entries, setEntries] = useState<
    Array<{ id: number; classId: number; className: string; sectionName: string; dayOfWeek: string; periodLabel: string; startTime: string; subjectName: string; teacherName: string; roomName: string }>
  >([]);
  const [rooms, setRooms] = useState<Array<{ id: number; name: string }>>([]);
  const [periods, setPeriods] = useState<Array<{ id: number; label: string; isBreak: boolean }>>([]);
  const [teachers, setTeachers] = useState<Array<{ id: number; fullName: string }>>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [filterClassId, setFilterClassId] = useState('');
  const [solverResult, setSolverResult] = useState<string | null>(null);

  const [manualForm, setManualForm] = useState({
    classId: '',
    sectionId: '',
    dayOfWeek: 'Mon',
    periodId: '',
    subjectId: '',
    teacherEmployeeId: '',
    roomId: '',
  });

  const loadTimetable = useCallback(async () => {
    const [ttRes, metaRes] = await Promise.all([authFetch('/api/academics/timetable'), authFetch('/api/admin/academics/meta')]);
    const ttJson = await ttRes.json();
    const metaJson = await metaRes.json();
    setEntries(ttJson.entries || []);
    setRooms(ttJson.rooms || []);
    setPeriods(ttJson.periods || []);
    setTeachers(ttJson.teachers || []);
    setClasses(metaJson.classes || []);
    setSections(metaJson.sections || []);
    setSubjects(metaJson.subjects || []);

    if (metaJson.classes?.length && !manualForm.classId) {
      const c0 = metaJson.classes[0];
      const s0 = (metaJson.sections || []).find((s: SectionItem) => s.classId === c0.id);
      const p0 = (ttJson.periods || []).find((p: { isBreak: boolean }) => !p.isBreak);
      setManualForm((f) => ({
        ...f,
        classId: String(c0.id),
        sectionId: s0 ? String(s0.id) : '',
        periodId: p0 ? String(p0.id) : '',
        subjectId: metaJson.subjects?.[0] ? String(metaJson.subjects[0].id) : '',
        teacherEmployeeId: ttJson.teachers?.[0] ? String(ttJson.teachers[0].id) : '',
        roomId: ttJson.rooms?.[0] ? String(ttJson.rooms[0].id) : '',
      }));
    }
  }, [manualForm.classId]);

  useEffect(() => {
    loadTimetable();
  }, [loadTimetable]);

  const handleAutoGenerate = async () => {
    setSolverResult(null);
    try {
      const res = await authFetch('/api/academics/timetable/auto-generate', {
        method: 'POST',
        body: JSON.stringify({ replaceExisting: true }),
      });
      const json = await res.json();
      if (!res.ok) {
        setSolverResult((json.conflicts || [json.error]).join(' | '));
        pushToast('error', json.error || 'Timetable solver found conflicts.');
        return;
      }
      pushToast('success', `Generated ${json.generatedCount} conflict-free lesson slots.`);
      loadTimetable();
    } catch {
      pushToast('error', 'Auto-generator failed.');
    }
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/academics/timetable/manual', {
        method: 'POST',
        body: JSON.stringify(manualForm),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.conflicts?.join('; ') || json.error);
      }
      pushToast('success', 'Timetable slot added.');
      loadTimetable();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Slot conflict detected.');
    }
  };

  const visible = filterClassId ? entries.filter((e) => String(e.classId) === filterClassId) : entries;

  return (
    <div className="space-y-6">
      <Card
        title="Master Timetable & Constraint-Based Auto Scheduler"
        subtitle="Prevents teacher, class-section, and room double-booking while respecting break slots"
        action={
          <div className="flex flex-wrap items-center gap-2 no-print">
            <select value={filterClassId} onChange={(e) => setFilterClassId(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {isAdmin && (
              <button type="button" onClick={handleAutoGenerate} className="inline-flex items-center gap-1.5 rounded-lg bg-[#c6922c] px-3.5 py-1.5 text-xs font-bold text-[#0f2347]">
                <Sparkles className="h-3.5 w-3.5" />
                Auto-Generate Timetable
              </button>
            )}
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold dark:border-slate-700">
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
          </div>
        }
      >
        {solverResult && (
          <div className="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
            Solver Conflict Diagnostics: {solverResult}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Day</th>
                <th className="py-2 pr-3">Period</th>
                <th className="py-2 pr-3">Class</th>
                <th className="py-2 pr-3">Subject</th>
                <th className="py-2 pr-3">Teacher</th>
                <th className="py-2">Room</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.map((e) => (
                <tr key={e.id}>
                  <td className="py-2 pr-3 font-semibold">{e.dayOfWeek}</td>
                  <td className="py-2 pr-3 font-mono">{e.periodLabel} ({e.startTime})</td>
                  <td className="py-2 pr-3">{e.className} - {e.sectionName}</td>
                  <td className="py-2 pr-3">{e.subjectName}</td>
                  <td className="py-2 pr-3">{e.teacherName}</td>
                  <td className="py-2">{e.roomName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {isAdmin && (
        <Card title="Manual Slot Assignment (Conflict Checked)" className="no-print">
          <form onSubmit={handleManualAdd} className="grid gap-3 sm:grid-cols-4">
            <select value={manualForm.classId} onChange={(e) => setManualForm({ ...manualForm, classId: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={manualForm.sectionId} onChange={(e) => setManualForm({ ...manualForm, sectionId: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {sections.filter((s) => String(s.classId) === manualForm.classId).map((s) => <option key={s.id} value={s.id}>Section {s.name}</option>)}
            </select>
            <select value={manualForm.dayOfWeek} onChange={(e) => setManualForm({ ...manualForm, dayOfWeek: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={manualForm.periodId} onChange={(e) => setManualForm({ ...manualForm, periodId: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {periods.filter((p) => !p.isBreak).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <select value={manualForm.subjectId} onChange={(e) => setManualForm({ ...manualForm, subjectId: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select value={manualForm.teacherEmployeeId} onChange={(e) => setManualForm({ ...manualForm, teacherEmployeeId: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {teachers.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}
            </select>
            <select value={manualForm.roomId} onChange={(e) => setManualForm({ ...manualForm, roomId: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <button type="submit" className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#0f2347] px-3 py-2 text-xs font-semibold text-white">
              <CalendarClock className="h-3.5 w-3.5" />
              Add Period
            </button>
          </form>
        </Card>
      )}
    </div>
  );
}
