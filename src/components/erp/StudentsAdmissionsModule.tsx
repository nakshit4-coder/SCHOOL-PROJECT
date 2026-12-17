import React, { useCallback, useEffect, useState } from 'react';
import { FilePlus2, Plus, Search, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../lib/firebase';
import { formatDateShort, type ClassItem, type SectionItem } from '../../types/erp';
import { Card, EmptyState, LoadingRows, Modal, PrivateFileButton, StatusText } from '../ui/Primitives';

interface StudentRow {
  id: number;
  admissionNumber: string;
  fullName: string;
  dob: string;
  gender: string;
  classId: number;
  sectionId: number;
  className: string;
  sectionName: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  emergencyContact: string;
  previousSchool: string;
  address: string;
  status: string;
  rfidCardUid: string | null;
}

interface AdmissionAppRow {
  id: number;
  applicationNumber: string;
  studentName: string;
  dob: string;
  gender: string;
  targetClassId: number;
  targetClassName: string;
  parentName: string;
  parentEmail: string;
  parentPhone: string;
  previousSchool: string;
  address: string;
  documentsJson: Array<{ name: string; path: string; verified: boolean }>;
  status: string;
  reviewNotes: string;
  createdAt: string;
}

interface EnquiryRow {
  id: number;
  studentName: string;
  parentName: string;
  email: string;
  phone: string;
  targetClass: string;
  message: string;
  status: string;
  createdAt: string;
}

interface StudentDoc {
  id: number;
  title: string;
  documentType: string;
  filePath: string;
  createdAt: string;
}

export function StudentsAdmissionsModule({ initialTab = 'students' }: { initialTab?: 'students' | 'admissions' }) {
  const { user, pushToast } = useAuth();
  const canEdit = user?.roleKey === 'super_admin' || user?.roleKey === 'school_admin';

  const [tab, setTab] = useState<'students' | 'admissions'>(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);

  const [loading, setLoading] = useState(true);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [applications, setApplications] = useState<AdmissionAppRow[]>([]);
  const [enquiries, setEnquiries] = useState<EnquiryRow[]>([]);

  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [editStudent, setEditStudent] = useState<StudentRow | null>(null);
  const [docsStudent, setDocsStudent] = useState<StudentRow | null>(null);
  const [studentDocs, setStudentDocs] = useState<StudentDoc[]>([]);
  const [docUploadTitle, setDocUploadTitle] = useState('Birth Certificate');
  const [docUploadFile, setDocUploadFile] = useState<File | null>(null);
  const [reviewModal, setReviewModal] = useState<{ app: AdmissionAppRow; action: 'approve' | 'reject' } | null>(null);
  const [reviewForm, setReviewForm] = useState({ sectionId: '', reviewNotes: '' });

  const [newForm, setNewForm] = useState({
    fullName: '',
    dob: '',
    gender: 'Female',
    classId: '',
    sectionId: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    emergencyContact: '',
    previousSchool: '',
    address: '',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [metaRes, studRes, admRes] = await Promise.all([
        authFetch('/api/admin/academics/meta'),
        authFetch(
          `/api/admin/students?search=${encodeURIComponent(search)}&classId=${classFilter}&status=${statusFilter}`
        ),
        authFetch('/api/admin/admissions'),
      ]);
      const metaJson = await metaRes.json();
      const studJson = await studRes.json();
      const admJson = await admRes.json();

      setClasses(metaJson.classes || []);
      setSections(metaJson.sections || []);
      setStudents(studJson.students || []);
      setApplications(admJson.applications || []);
      setEnquiries(admJson.enquiries || []);

      if (metaJson.classes?.length && !newForm.classId) {
        const firstClassId = String(metaJson.classes[0].id);
        const firstSec = (metaJson.sections || []).find((s: SectionItem) => String(s.classId) === firstClassId);
        setNewForm((prev) => ({
          ...prev,
          classId: firstClassId,
          sectionId: firstSec ? String(firstSec.id) : '',
        }));
      }
    } catch {
      pushToast('error', 'Failed to load student and admission records.');
    } finally {
      setLoading(false);
    }
  }, [classFilter, newForm.classId, pushToast, search, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRegisterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify(newForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Student registered (${json.student.admissionNumber})`);
      setCreateOpen(false);
      setNewForm({
        fullName: '',
        dob: '',
        gender: 'Female',
        classId: classes[0] ? String(classes[0].id) : '',
        sectionId: sections[0] ? String(sections[0].id) : '',
        guardianName: '',
        guardianPhone: '',
        guardianEmail: '',
        emergencyContact: '',
        previousSchool: '',
        address: '',
      });
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Student registration failed.');
    }
  };

  const handleUpdateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudent) return;
    try {
      const res = await authFetch(`/api/admin/students/${editStudent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editStudent.fullName,
          classId: editStudent.classId,
          sectionId: editStudent.sectionId,
          guardianName: editStudent.guardianName,
          guardianPhone: editStudent.guardianPhone,
          address: editStudent.address,
          status: editStudent.status,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Student record updated.');
      setEditStudent(null);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const openStudentDocs = async (st: StudentRow) => {
    setDocsStudent(st);
    const res = await authFetch(`/api/admin/students/${st.id}/documents`);
    const json = await res.json();
    setStudentDocs(json.documents || []);
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docsStudent || !docUploadFile) return;
    try {
      const fd = new FormData();
      fd.append('title', docUploadTitle);
      fd.append('documentType', docUploadTitle.toLowerCase().replace(/\s+/g, '_'));
      fd.append('file', docUploadFile);
      const res = await authFetch(`/api/admin/students/${docsStudent.id}/documents`, {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Document securely stored.');
      setDocUploadFile(null);
      openStudentDocs(docsStudent);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleAdmissionAction = async (
    id: number,
    action: 'verify' | 'approve' | 'reject',
    sectionId?: string,
    reviewNotes = ''
  ) => {
    try {
      const res = await authFetch(`/api/admin/admissions/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          sectionId: sectionId ? Number(sectionId) : undefined,
          reviewNotes: reviewNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast(
        'success',
        action === 'approve'
          ? `Approved & registered student ${json.student?.admissionNumber || ''}`
          : `Application marked ${action}`
      );
      setReviewModal(null);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleEnquiryStatus = async (id: number, status: string) => {
    const res = await authFetch(`/api/admin/enquiries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      pushToast('info', `Enquiry marked ${status}.`);
      loadAll();
    } else {
      pushToast('error', 'Failed to update enquiry status.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setTab('students')}
            className={`rounded-md px-4 py-1.5 text-xs font-semibold ${
              tab === 'students' ? 'bg-[#0f2347] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Students Directory ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('admissions')}
            className={`rounded-md px-4 py-1.5 text-xs font-semibold ${
              tab === 'admissions' ? 'bg-[#0f2347] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Admissions ({applications.length}) & Enquiries ({enquiries.length})
          </button>
        </div>

        {canEdit && tab === 'students' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1a3668]"
          >
            <Plus className="h-4 w-4" />
            Register New Student
          </button>
        )}
      </div>

      {loading ? (
        <LoadingRows rows={6} />
      ) : tab === 'students' ? (
        <Card
          title="Student Records"
          subtitle="Centralized profiles, unique admission numbers, guardian details & RFID assignments"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, Adm No..."
                  className="rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="promoted">Promoted</option>
                <option value="transferred">Transferred</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            </div>
          }
        >
          {students.length === 0 ? (
            <EmptyState title="No students match your filter" description="Clear search filters or register a new student." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2.5 pr-3">Adm No.</th>
                    <th className="py-2.5 pr-3">Student</th>
                    <th className="py-2.5 pr-3">Class / Sec</th>
                    <th className="py-2.5 pr-3">Guardian</th>
                    <th className="py-2.5 pr-3">RFID Card</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {students.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#0f2347] dark:text-[#c6922c]">
                        {st.admissionNumber}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{st.fullName}</div>
                        <div className="text-[11px] text-slate-500">DOB: {st.dob} · {st.gender}</div>
                      </td>
                      <td className="py-2.5 pr-3">{st.className} - {st.sectionName}</td>
                      <td className="py-2.5 pr-3">
                        <div>{st.guardianName}</div>
                        <div className="text-[11px] text-slate-500">{st.guardianPhone}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px]">
                        {st.rfidCardUid || <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className="py-2.5 pr-3"><StatusText status={st.status} /></td>
                      <td className="py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => openStudentDocs(st)}
                          className="text-xs font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                        >
                          Docs
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setEditStudent(st)}
                            className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-300"
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <div className="space-y-6">
          <Card title="Online Admission Applications" subtitle="Verify documents, approve to auto-create Student & Parent records, or reject">
            {applications.length === 0 ? (
              <EmptyState title="No admission applications" description="Applications submitted from the public website appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">App No.</th>
                      <th className="py-2 pr-3">Applicant</th>
                      <th className="py-2 pr-3">Class</th>
                      <th className="py-2 pr-3">Parent</th>
                      <th className="py-2 pr-3">Docs</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {applications.map((app) => (
                      <tr key={app.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold">{app.applicationNumber}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold">{app.studentName}</div>
                          <div className="text-[11px] text-slate-500">DOB: {app.dob}</div>
                        </td>
                        <td className="py-2.5 pr-3">{app.targetClassName}</td>
                        <td className="py-2.5 pr-3">
                          <div>{app.parentName}</div>
                          <div className="text-[11px] text-slate-500">{app.parentEmail} · {app.parentPhone}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          {app.documentsJson?.length > 0 ? (
                            app.documentsJson.map((d, idx) => (
                              <PrivateFileButton key={idx} filePath={d.path} label={d.name} />
                            ))
                          ) : (
                            <span className="text-slate-400">None</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3"><StatusText status={app.status} /></td>
                        <td className="py-2.5 text-right space-x-2">
                          {canEdit && app.status !== 'approved' && app.status !== 'rejected' && (
                            <>
                              {app.status !== 'verified' && (
                                <button
                                  type="button"
                                  onClick={() => handleAdmissionAction(app.id, 'verify')}
                                  className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-100 dark:border-slate-700"
                                >
                                  Verify
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const firstSec = sections.find((s) => s.classId === app.targetClassId);
                                  setReviewForm({ sectionId: firstSec ? String(firstSec.id) : '', reviewNotes: 'Approved and registered' });
                                  setReviewModal({ app, action: 'approve' });
                                }}
                                className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                              >
                                Approve & Enrol
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewForm({ sectionId: '', reviewNotes: 'Application does not meet current intake requirements.' });
                                  setReviewModal({ app, action: 'reject' });
                                }}
                                className="rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                              >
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

          <Card title="Public Admission Enquiries" subtitle="Leads submitted via the public school website enquiry form">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Parent Contact</th>
                    <th className="py-2 pr-3">Target Class</th>
                    <th className="py-2 pr-3">Message</th>
                    <th className="py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {enquiries.map((eq) => (
                    <tr key={eq.id}>
                      <td className="py-2 pr-3 font-mono">{formatDateShort(eq.createdAt)}</td>
                      <td className="py-2 pr-3 font-semibold">{eq.studentName}</td>
                      <td className="py-2 pr-3">
                        {eq.parentName} · {eq.phone} · {eq.email}
                      </td>
                      <td className="py-2 pr-3">{eq.targetClass}</td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{eq.message || '—'}</td>
                      <td className="py-2 text-right">
                        {canEdit || user?.roleKey === 'principal' ? (
                          <select
                            value={eq.status}
                            onChange={(e) => handleEnquiryStatus(eq.id, e.target.value)}
                            className="rounded border border-slate-300 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="new">New</option>
                            <option value="contacted">Contacted</option>
                            <option value="converted">Converted</option>
                            <option value="closed">Closed</option>
                          </select>
                        ) : (
                          <StatusText status={eq.status} />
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

      {/* Register Student Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Register New Student" subtitle="Generates unique admission number and links parent account">
        <form onSubmit={handleRegisterStudent} className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium">Student Full Name *</label>
            <input required value={newForm.fullName} onChange={(e) => setNewForm({ ...newForm, fullName: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium">Date of Birth *</label>
            <input required type="date" value={newForm.dob} onChange={(e) => setNewForm({ ...newForm, dob: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium">Gender *</label>
            <select value={newForm.gender} onChange={(e) => setNewForm({ ...newForm, gender: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
              <option value="Female">Female</option>
              <option value="Male">Male</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium">Class *</label>
              <select
                required
                value={newForm.classId}
                onChange={(e) => {
                  const cid = e.target.value;
                  const firstSec = sections.find((s) => String(s.classId) === cid);
                  setNewForm({ ...newForm, classId: cid, sectionId: firstSec ? String(firstSec.id) : '' });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium">Section *</label>
              <select
                required
                value={newForm.sectionId}
                onChange={(e) => setNewForm({ ...newForm, sectionId: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {sections
                  .filter((s) => String(s.classId) === newForm.classId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium">Guardian Name *</label>
            <input required value={newForm.guardianName} onChange={(e) => setNewForm({ ...newForm, guardianName: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium">Guardian Phone *</label>
            <input required value={newForm.guardianPhone} onChange={(e) => setNewForm({ ...newForm, guardianPhone: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium">Guardian Email *</label>
            <input required type="email" value={newForm.guardianEmail} onChange={(e) => setNewForm({ ...newForm, guardianEmail: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block text-xs font-medium">Emergency Contact</label>
            <input value={newForm.emergencyContact} onChange={(e) => setNewForm({ ...newForm, emergencyContact: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium">Address</label>
            <input value={newForm.address} onChange={(e) => setNewForm({ ...newForm, address: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold">Cancel</button>
            <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white">Register Student</button>
          </div>
        </form>
      </Modal>

      {/* Edit / Transfer / Withdraw Student Modal */}
      <Modal open={Boolean(editStudent)} onClose={() => setEditStudent(null)} title="Update Student Profile" subtitle={editStudent?.admissionNumber}>
        {editStudent && (
          <form onSubmit={handleUpdateStudent} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium">Full Name</label>
              <input required value={editStudent.fullName} onChange={(e) => setEditStudent({ ...editStudent, fullName: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium">Enrollment Status</label>
              <select value={editStudent.status} onChange={(e) => setEditStudent({ ...editStudent, status: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
                <option value="active">Active</option>
                <option value="promoted">Promoted</option>
                <option value="transferred">Transferred</option>
                <option value="withdrawn">Withdrawn</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium">Guardian Name</label>
              <input required value={editStudent.guardianName} onChange={(e) => setEditStudent({ ...editStudent, guardianName: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs font-medium">Guardian Phone</label>
              <input required value={editStudent.guardianPhone} onChange={(e) => setEditStudent({ ...editStudent, guardianPhone: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium">Address</label>
              <input value={editStudent.address} onChange={(e) => setEditStudent({ ...editStudent, address: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
              <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white">Save Changes</button>
            </div>
          </form>
        )}
      </Modal>

      {/* Private Student Documents Modal */}
      <Modal open={Boolean(docsStudent)} onClose={() => setDocsStudent(null)} title="Private Student Documents" subtitle={docsStudent ? `${docsStudent.fullName} · ${docsStudent.admissionNumber}` : ''}>
        <div className="space-y-4">
          {studentDocs.length === 0 ? (
            <p className="text-xs text-slate-500">No private documents uploaded for this student yet.</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {studentDocs.map((d) => (
                <li key={d.id} className="flex items-center justify-between py-2 text-xs">
                  <div>
                    <div className="font-semibold">{d.title}</div>
                    <div className="text-[11px] text-slate-500">{formatDateShort(d.createdAt)}</div>
                  </div>
                  <PrivateFileButton filePath={d.filePath} label="Open Document" />
                </li>
              ))}
            </ul>
          )}

          {canEdit && (
            <form onSubmit={handleUploadDoc} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <FilePlus2 className="h-4 w-4 text-[#c6922c]" />
                Upload Private Student Document
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  required
                  value={docUploadTitle}
                  onChange={(e) => setDocUploadTitle(e.target.value)}
                  placeholder="Document Title"
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  type="file"
                  accept=".pdf,image/*"
                  onChange={(e) => setDocUploadFile(e.target.files?.[0] || null)}
                  className="text-xs"
                />
              </div>
              <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2347] px-3.5 py-2 text-xs font-semibold text-white">
                <Upload className="h-3.5 w-3.5" />
                Upload Document
              </button>
            </form>
          )}
        </div>
      </Modal>

      {/* Admission Approve / Reject Decision Modal */}
      <Modal
        open={Boolean(reviewModal)}
        onClose={() => setReviewModal(null)}
        title={reviewModal?.action === 'approve' ? 'Approve & Enrol Applicant' : 'Reject Admission Application'}
        subtitle={reviewModal ? `${reviewModal.app.applicationNumber} · ${reviewModal.app.studentName}` : ''}
      >
        {reviewModal && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAdmissionAction(reviewModal.app.id, reviewModal.action, reviewForm.sectionId, reviewForm.reviewNotes);
            }}
            className="space-y-3 text-xs"
          >
            {reviewModal.action === 'approve' && (
              <div>
                <label className="block font-medium">Assign Section ({reviewModal.app.targetClassName})</label>
                <select
                  value={reviewForm.sectionId}
                  onChange={(e) => setReviewForm({ ...reviewForm, sectionId: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  {sections
                    .filter((s) => s.classId === reviewModal.app.targetClassId)
                    .map((s) => (
                      <option key={s.id} value={s.id}>Section {s.name}</option>
                    ))}
                </select>
              </div>
            )}
            <div>
              <label className="block font-medium">Admissions Decision Notes</label>
              <textarea
                required={reviewModal.action === 'reject'}
                rows={3}
                value={reviewForm.reviewNotes}
                onChange={(e) => setReviewForm({ ...reviewForm, reviewNotes: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 p-2.5 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReviewModal(null)} className="rounded-lg border border-slate-300 px-4 py-2 font-semibold">Cancel</button>
              <button
                type="submit"
                className={`rounded-lg px-4 py-2 font-semibold text-white ${reviewModal.action === 'approve' ? 'bg-emerald-700' : 'bg-red-600'}`}
              >
                {reviewModal.action === 'approve' ? 'Confirm Enrolment' : 'Confirm Rejection'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
