import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  GraduationCap,
  Mail,
  MapPin,
  Moon,
  Phone,
  Search,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { resolveApiUrl } from '../../lib/firebase';
import type {
  AnnouncementItem,
  ClassItem,
  GalleryItem,
  PublicEvent,
  SchoolMeta,
  WebsiteSection,
} from '../../types/erp';
import { formatDateShort } from '../../types/erp';
import { CampusMap } from './CampusMap';

interface PublicOverviewPayload {
  school: SchoolMeta | null;
  sections: WebsiteSection[];
  events: PublicEvent[];
  announcements: AnnouncementItem[];
  gallery: GalleryItem[];
  classes: ClassItem[];
}

export function PublicWebsite({
  onOpenLogin,
  quotaExceeded,
  isAuthenticated = false,
}: {
  onOpenLogin: (initialRoleTab?: string) => void;
  quotaExceeded: boolean;
  isAuthenticated?: boolean;
}) {
  const { darkMode, toggleDarkMode, pushToast } = useAuth();
  const [data, setData] = useState<PublicOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeAdmissionTab, setActiveAdmissionTab] = useState<'enquiry' | 'apply' | 'track'>('enquiry');

  // Enquiry Form State
  const [enqForm, setEnqForm] = useState({
    studentName: '',
    parentName: '',
    email: '',
    phone: '',
    targetClass: 'Grade 1',
    message: '',
  });
  const [enqSubmitting, setEnqSubmitting] = useState(false);

  // Application Form State
  const [appForm, setAppForm] = useState({
    studentName: '',
    dob: '',
    gender: 'Female',
    targetClassId: '',
    parentName: '',
    parentEmail: '',
    parentPhone: '',
    emergencyContact: '',
    previousSchool: '',
    address: '',
  });
  const [appDocument, setAppDocument] = useState<File | null>(null);
  const [appSubmitting, setAppSubmitting] = useState(false);
  const [submittedAppNumber, setSubmittedAppNumber] = useState<string | null>(null);

  // Track Application State
  const [trackQuery, setTrackQuery] = useState({ applicationNumber: '', email: '' });
  const [trackResult, setTrackResult] = useState<{
    applicationNumber: string;
    studentName: string;
    status: string;
    reviewNotes: string;
    createdAt: string;
  } | null>(null);
  const [tracking, setTracking] = useState(false);

  useEffect(() => {
    fetch(resolveApiUrl('/api/public/overview'))
      .then((r) => r.json())
      .then((json: PublicOverviewPayload) => {
        setData(json);
        if (json.classes?.length > 0) {
          setAppForm((prev) => ({
            ...prev,
            targetClassId: prev.targetClassId || String(json.classes[0].id),
          }));
        }
      })
      .catch(() => {
        pushToast('error', 'Unable to load school website data.');
      })
      .finally(() => setLoading(false));
  }, [pushToast]);

  const school = data?.school;
  const schoolName = school?.name || 'Royal International School';

  const handleEnquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnqSubmitting(true);
    try {
      const res = await fetch(resolveApiUrl('/api/public/enquiries'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enqForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Enquiry failed');
      pushToast('success', 'Admission enquiry submitted. Our admissions desk will contact you.');
      setEnqForm({
        studentName: '',
        parentName: '',
        email: '',
        phone: '',
        targetClass: 'Grade 1',
        message: '',
      });
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to submit enquiry.');
    } finally {
      setEnqSubmitting(false);
    }
  };

  const handleApplicationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAppSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries(appForm).forEach(([k, v]) => fd.append(k, v));
      if (appDocument) fd.append('document', appDocument);

      const res = await fetch(resolveApiUrl('/api/public/applications'), {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Application failed');
      setSubmittedAppNumber(json.application.applicationNumber);
      setTrackQuery({
        applicationNumber: json.application.applicationNumber,
        email: appForm.parentEmail,
      });
      pushToast('success', `Application ${json.application.applicationNumber} submitted!`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Application failed.');
    } finally {
      setAppSubmitting(false);
    }
  };

  const handleTrackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTracking(true);
    setTrackResult(null);
    try {
      const url = resolveApiUrl(
        `/api/public/applications/track?applicationNumber=${encodeURIComponent(
          trackQuery.applicationNumber
        )}&email=${encodeURIComponent(trackQuery.email)}`
      );
      const res = await fetch(url);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'No record found');
      setTrackResult(json.application);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Application not found');
    } finally {
      setTracking(false);
    }
  };

  const downloadInfoSheet = (title: string, body: string) => {
    const content = `${schoolName}\n${school?.tagline || ''}\n====================================\n${title}\n\n${body}\n\nContact: ${
      school?.email || 'Configure in Admin Settings'
    }\nAddress: ${school?.address || 'Configure in Admin Settings'}\n`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const cmsAcademics = data?.sections.find(
    (s) => s.sectionKey === 'academic_programmes' || s.sectionKey === 'academics'
  );
  const cmsFacilities = data?.sections.find((s) => s.sectionKey === 'facilities');
  const cmsAdmissions = data?.sections.find((s) => s.sectionKey === 'admissions_info');
  const cmsFaculty = data?.sections.find((s) => s.sectionKey === 'faculty');

  const isSafeImageUrl = (url: string) =>
    url.startsWith('/src/assets/') || /^https?:\/\//i.test(url);

  return (
    <div className="min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Sticky Single-Row 3-Zone Navigation Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a href="#top" className="flex items-center gap-2.5 whitespace-nowrap">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0f2347] text-[#c6922c]">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="font-display text-sm font-bold tracking-tight text-[#0f2347] dark:text-white sm:text-base">
                {schoolName}
              </div>
              <div className="hidden text-[11px] text-slate-500 dark:text-slate-400 sm:block">
                {school?.tagline || 'Excellence in Holistic Education'}
              </div>
            </div>
          </a>

          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-700 dark:text-slate-300 md:flex">
            <a href="#about" className="hover:text-[#0f2347] dark:hover:text-[#c6922c]">About</a>
            <a href="#academics" className="hover:text-[#0f2347] dark:hover:text-[#c6922c]">Academics</a>
            <a href="#campus" className="hover:text-[#0f2347] dark:hover:text-[#c6922c]">Campus</a>
            <a href="#admissions" className="hover:text-[#0f2347] dark:hover:text-[#c6922c]">Admissions</a>
            <a href="#contact" className="hover:text-[#0f2347] dark:hover:text-[#c6922c]">Contact</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle color theme"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => onOpenLogin()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1a3668] sm:text-sm"
            >
              {isAuthenticated ? 'Return to ERP' : 'Portal Login'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="top" className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-20">
          <div className="lg:col-span-6">
            <div className="text-xs font-semibold tracking-wider text-[#c6922c] uppercase">
              {school?.affiliationText || 'Academic Session 2026–2027 · K–10 Digital Campus'}
            </div>
            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-[#0f2347] dark:text-white sm:text-5xl sm:leading-[1.1]">
              Structured Learning, Transparent Governance & Smart Campus Safety
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
              {school?.aboutText ||
                'Royal International School integrates modern classroom instruction, laboratory discovery, RFID smart gate attendance, and real-time parent connectivity.'}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#admissions"
                className="inline-flex items-center gap-2 rounded-lg bg-[#0f2347] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1a3668]"
              >
                Apply for Admission
                <ArrowRight className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={() => onOpenLogin('parent')}
                className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                Parent / Student Portal
              </button>
              <button
                type="button"
                onClick={() => onOpenLogin('teacher')}
                className="px-3 py-3 text-sm font-medium text-[#0f2347] underline underline-offset-4 hover:text-[#c6922c] dark:text-sky-300"
              >
                Staff Login
              </button>
            </div>
            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-slate-200 pt-6 dark:border-slate-800">
              <div>
                <div className="font-display text-xl font-bold text-[#0f2347] dark:text-white">Grades 1–10</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Structured Curriculum</div>
              </div>
              <div>
                <div className="font-display text-xl font-bold text-[#0f2347] dark:text-white">RFID Gates</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Automated Check-In</div>
              </div>
              <div>
                <div className="font-display text-xl font-bold text-[#0f2347] dark:text-white">8 Portals</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Unified School ERP</div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <img
                src="/src/assets/images/hero_school_campus_1797467127964.jpg"
                alt="Royal International School Campus"
                className="aspect-[16/10] w-full object-cover"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-[#0f2347] dark:text-white">Main Academic Campus</span>
                <span>{school?.city || 'Campus Address Configurable in Admin Settings'}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Announcements Strip */}
      {data && data.announcements.length > 0 && (
        <section className="border-b border-slate-200 bg-[#0f2347] text-white dark:border-slate-800">
          <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#c6922c] uppercase">
              <Calendar className="h-4 w-4" />
              Latest Notices
            </div>
            <div className="flex flex-1 flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-100">
              {data.announcements.slice(0, 3).map((a) => (
                <span key={a.id}>
                  <strong className="font-semibold text-white">{a.title}</strong> · {formatDateShort(a.createdAt)}
                </span>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* About, Vision, Mission & Principal's Message */}
      <section id="about" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div>
              <div className="text-xs font-semibold tracking-wider text-[#c6922c] uppercase">About Our Institution</div>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#0f2347] dark:text-white sm:text-3xl">
                Vision, Mission & Academic Ethos
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {school?.aboutText ||
                  'Founded on academic discipline and character development, Royal International School blends foundational scholarship with laboratory research, athletics, and parent partnership.'}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0f2347] dark:text-white">
                  <Award className="h-4 w-4 text-[#c6922c]" />
                  School Vision
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {school?.visionText ||
                    'To nurture analytical thinkers, ethical leaders, and lifelong learners equipped for an evolving global society.'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0f2347] dark:text-white">
                  <ShieldCheck className="h-4 w-4 text-[#c6922c]" />
                  School Mission
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {school?.missionText ||
                    'Deliver rigorous, student-centered teaching supported by modern labs, co-curricular breadth, and transparent school-home communication.'}
                </p>
              </div>
            </div>

            {cmsFaculty && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-xs font-semibold tracking-wider text-[#c6922c] uppercase">
                  {cmsFaculty.subtitle || 'Management & Teaching Specialists'}
                </div>
                <h3 className="mt-1 text-base font-bold text-[#0f2347] dark:text-white">
                  {cmsFaculty.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {cmsFaculty.body}
                </p>
              </div>
            )}
          </div>

          {/* Principal's Message */}
          <div className="lg:col-span-5">
            <div className="h-full rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-4">
                <img
                  src="/src/assets/images/principal_portrait_avatar_1797467125873.jpg"
                  alt={school?.principalName || 'Principal'}
                  className="h-16 w-16 rounded-full border border-slate-200 object-cover dark:border-slate-700"
                />
                <div>
                  <div className="text-xs font-semibold text-[#c6922c] uppercase">Principal&apos;s Message</div>
                  <div className="mt-0.5 font-display text-base font-bold text-[#0f2347] dark:text-white">
                    {school?.principalName || 'Dr. Meera Deshmukh'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Management & Academic Leadership</div>
                </div>
              </div>
              <blockquote className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                &ldquo;
                {school?.principalMessage ||
                  'Every child enters our gates with unique curiosity and potential. Through disciplined mentoring, hands-on STEM inquiry, and seamless digital collaboration with families, we ensure no student goes unnoticed.'}
                &rdquo;
              </blockquote>
            </div>
          </div>
        </div>
      </section>

      {/* Academic Programmes & Classes */}
      <section id="academics" className="border-y border-slate-200 bg-slate-50 py-16 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold tracking-wider text-[#c6922c] uppercase">Academic Programmes</div>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#0f2347] dark:text-white sm:text-3xl">
              {cmsAcademics?.title || 'Classes, Curriculum & Faculty'}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {cmsAcademics?.body ||
                'Structured across Primary (Grades 1–5), Middle (Grades 6–8), and Secondary (Grades 9–10) stages with dedicated subject specialists, continuous evaluation, and published academic calendars.'}
            </p>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold text-[#c6922c]">GRADES 1 – 5</div>
              <h3 className="mt-1 text-base font-bold text-[#0f2347] dark:text-white">Foundational & Primary Wing</h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Literacy, numeracy, environmental science, foundational coding, visual arts, and guided library reading periods.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold text-[#c6922c]">GRADES 6 – 8</div>
              <h3 className="mt-1 text-base font-bold text-[#0f2347] dark:text-white">Middle School Inquiry</h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Integrated physics, chemistry, biology, algebra, humanities, robotics club, and structured formative assessments.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold text-[#c6922c]">GRADES 9 – 10</div>
              <h3 className="mt-1 text-base font-bold text-[#0f2347] dark:text-white">Secondary Board Preparation</h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Subject specialist mentoring, laboratory practicals, mock board examinations, and individualized performance tracking.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Infrastructure, Laboratories, Library, Sports & Gallery */}
      <section id="campus" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold tracking-wider text-[#c6922c] uppercase">
              Infrastructure & Campus Life
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#0f2347] dark:text-white sm:text-3xl">
              {cmsFacilities?.title || 'Laboratories, Library & Athletics'}
            </h2>
          </div>
          <p className="max-w-md text-xs text-slate-600 dark:text-slate-400">
            {cmsFacilities?.body ||
              'Purpose-built academic wings equipped with science laboratories, digital classrooms, reading halls, and multi-sport courts.'}
          </p>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          <article className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <img
              src="/src/assets/images/campus_science_lab_1797467128282.jpg"
              alt="Science and Robotics Laboratories"
              className="aspect-[4/3] w-full object-cover"
            />
            <div className="p-4">
              <h3 className="text-sm font-bold text-[#0f2347] dark:text-white">Science & Computer Laboratories</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Dedicated physics, chemistry, biology, and computer science labs with supervised practical workstations.
              </p>
            </div>
          </article>

          <article className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <img
              src="/src/assets/images/campus_library_hall_1797467129012.jpg"
              alt="Central Library and Reading Room"
              className="aspect-[4/3] w-full object-cover"
            />
            <div className="p-4">
              <h3 className="text-sm font-bold text-[#0f2347] dark:text-white">Central Library & Resource Hall</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Curated print volumes, reference encyclopedias, periodicals, and quiet study carrels for research.
              </p>
            </div>
          </article>

          <article className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <img
              src="/src/assets/images/campus_sports_complex_1797467126375.jpg"
              alt="Sports and Extracurricular Complex"
              className="aspect-[4/3] w-full object-cover"
            />
            <div className="p-4">
              <h3 className="text-sm font-bold text-[#0f2347] dark:text-white">Sports & Extracurricular Complex</h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Track, team courts, indoor athletics, music, debate, and annual inter-house championships.
              </p>
            </div>
          </article>
        </div>

        {/* School Photo Gallery */}
        {data && data.gallery && data.gallery.length > 0 && (
          <div className="mt-10">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#0f2347] dark:text-white">
                School Gallery
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">Campus moments & student activities</span>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {data.gallery.filter((g) => isSafeImageUrl(g.imageUrl)).map((item) => (
                <figure
                  key={item.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                >
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    className="aspect-[4/3] w-full object-cover"
                  />
                  <figcaption className="p-3">
                    <div className="text-[11px] font-semibold text-[#c6922c] uppercase">{item.category}</div>
                    <div className="text-xs font-bold text-[#0f2347] dark:text-white">{item.title}</div>
                    {item.caption && (
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">{item.caption}</p>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}

        {/* Events & Announcements Grid */}
        <div className="mt-12 grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="flex items-center gap-2 text-base font-bold text-[#0f2347] dark:text-white">
              <Calendar className="h-4 w-4 text-[#c6922c]" />
              Events & Celebrations
            </h3>
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <p className="py-4 text-xs text-slate-500">Loading events...</p>
              ) : (data?.events || []).length === 0 ? (
                <p className="py-4 text-xs text-slate-500">No upcoming public events scheduled.</p>
              ) : (
                data!.events.map((ev) => (
                  <div key={ev.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{ev.title}</span>
                      <span className="font-mono text-xs text-[#c6922c]">{ev.eventDate}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {ev.category} · {ev.location}
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{ev.description}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="flex items-center gap-2 text-base font-bold text-[#0f2347] dark:text-white">
              <BookOpen className="h-4 w-4 text-[#c6922c]" />
              Announcements & Important Downloads
            </h3>
            <div className="mt-4 space-y-3">
              {(data?.announcements || []).map((ann) => (
                <div key={ann.id} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{ann.title}</span>
                    <span className="font-mono text-[11px] text-slate-500">{formatDateShort(ann.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{ann.body}</p>
                </div>
              ))}
            </div>
            <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-500 uppercase">Important Downloads</div>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {[
                  {
                    title: 'Admission Prospectus & Checklist',
                    body: 'Required documents: Birth Certificate, Previous Academic Report Card, Transfer Certificate (if applicable), and Guardian ID.',
                  },
                  {
                    title: 'Academic Calendar 2026-2027',
                    body: 'Term I: April–September · Mid-Term Exams: September · Term II: October–March · Annual Exams: February–March.',
                  },
                ].map((doc) => (
                  <button
                    key={doc.title}
                    type="button"
                    onClick={() => downloadInfoSheet(doc.title, doc.body)}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <span className="flex items-center gap-2">
                      <FileText className="h-3.5 w-3.5 text-[#c6922c]" />
                      {doc.title}
                    </span>
                    <Download className="h-3.5 w-3.5 text-slate-400" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Admissions: Enquiry, Online Application & Status Tracker */}
      <section id="admissions" className="border-y border-slate-200 bg-slate-50 py-16 dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-xs font-semibold tracking-wider text-[#c6922c] uppercase">Admissions Desk</div>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#0f2347] dark:text-white sm:text-3xl">
                {cmsAdmissions?.title || 'Online Enquiry, Application & Status Tracker'}
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-600 dark:text-slate-300">
                {cmsAdmissions?.body ||
                  'Submit an enquiry, complete an online admission application with supporting documents, or track an existing application number.'}
              </p>
            </div>
            <div className="flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
              {(
                [
                  ['enquiry', 'Admission Enquiry'],
                  ['apply', 'Online Application'],
                  ['track', 'Track Application'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveAdmissionTab(key)}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                    activeAdmissionTab === key
                      ? 'bg-[#0f2347] text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            {activeAdmissionTab === 'enquiry' && (
              <form onSubmit={handleEnquirySubmit} className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Student Name *</label>
                  <input
                    required
                    value={enqForm.studentName}
                    onChange={(e) => setEnqForm({ ...enqForm, studentName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    placeholder="Full name of applicant"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Parent / Guardian Name *</label>
                  <input
                    required
                    value={enqForm.parentName}
                    onChange={(e) => setEnqForm({ ...enqForm, parentName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    placeholder="Parent or guardian name"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Email Address *</label>
                  <input
                    required
                    type="email"
                    value={enqForm.email}
                    onChange={(e) => setEnqForm({ ...enqForm, email: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Phone Number *</label>
                  <input
                    required
                    value={enqForm.phone}
                    onChange={(e) => setEnqForm({ ...enqForm, phone: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Target Class *</label>
                  <select
                    value={enqForm.targetClass}
                    onChange={(e) => setEnqForm({ ...enqForm, targetClass: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    {(data?.classes || []).map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                    {(!data?.classes || data.classes.length === 0) && <option value="Grade 1">Grade 1</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Questions / Notes</label>
                  <input
                    value={enqForm.message}
                    onChange={(e) => setEnqForm({ ...enqForm, message: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    placeholder="Transport, fee schedule, or campus tour request"
                  />
                </div>
                <div className="sm:col-span-2 flex justify-end">
                  <button
                    type="submit"
                    disabled={enqSubmitting}
                    className="rounded-lg bg-[#0f2347] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1a3668] disabled:opacity-50"
                  >
                    {enqSubmitting ? 'Submitting...' : 'Submit Admission Enquiry'}
                  </button>
                </div>
              </form>
            )}

            {activeAdmissionTab === 'apply' && (
              <div className="space-y-4">
                {submittedAppNumber && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <span className="flex items-center gap-2 font-medium">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      Application submitted! Reference Number: <strong className="font-mono">{submittedAppNumber}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveAdmissionTab('track')}
                      className="font-semibold underline"
                    >
                      Track Status
                    </button>
                  </div>
                )}

                <form onSubmit={handleApplicationSubmit} className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium">Student Full Name *</label>
                    <input
                      required
                      value={appForm.studentName}
                      onChange={(e) => setAppForm({ ...appForm, studentName: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Date of Birth *</label>
                    <input
                      required
                      type="date"
                      value={appForm.dob}
                      onChange={(e) => setAppForm({ ...appForm, dob: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Gender *</label>
                    <select
                      value={appForm.gender}
                      onChange={(e) => setAppForm({ ...appForm, gender: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Applying For Class *</label>
                    <select
                      required
                      value={appForm.targetClassId}
                      onChange={(e) => setAppForm({ ...appForm, targetClassId: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      {(data?.classes || []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Parent / Guardian Name *</label>
                    <input
                      required
                      value={appForm.parentName}
                      onChange={(e) => setAppForm({ ...appForm, parentName: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Parent Email *</label>
                    <input
                      required
                      type="email"
                      value={appForm.parentEmail}
                      onChange={(e) => setAppForm({ ...appForm, parentEmail: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Parent Phone *</label>
                    <input
                      required
                      value={appForm.parentPhone}
                      onChange={(e) => setAppForm({ ...appForm, parentPhone: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Previous School</label>
                    <input
                      value={appForm.previousSchool}
                      onChange={(e) => setAppForm({ ...appForm, previousSchool: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Birth Certificate / Doc (PDF/Image)</label>
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      onChange={(e) => setAppDocument(e.target.files?.[0] || null)}
                      className="mt-1 w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium dark:text-slate-300 dark:file:bg-slate-800"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium">Residential Address</label>
                    <input
                      value={appForm.address}
                      onChange={(e) => setAppForm({ ...appForm, address: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="sm:col-span-3 flex justify-end">
                    <button
                      type="submit"
                      disabled={appSubmitting}
                      className="rounded-lg bg-[#0f2347] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1a3668] disabled:opacity-50"
                    >
                      {appSubmitting ? 'Uploading & Submitting...' : 'Submit Admission Application'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {activeAdmissionTab === 'track' && (
              <div className="space-y-4">
                <form onSubmit={handleTrackSubmit} className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium">Application Number *</label>
                    <input
                      required
                      value={trackQuery.applicationNumber}
                      onChange={(e) => setTrackQuery({ ...trackQuery, applicationNumber: e.target.value })}
                      placeholder="e.g. APP-2026-1042"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium">Registered Parent Email *</label>
                    <input
                      required
                      type="email"
                      value={trackQuery.email}
                      onChange={(e) => setTrackQuery({ ...trackQuery, email: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={tracking}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0f2347] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1a3668]"
                    >
                      <Search className="h-4 w-4" />
                      {tracking ? 'Checking...' : 'Check Status'}
                    </button>
                  </div>
                </form>

                {trackResult && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm dark:border-slate-700 dark:bg-slate-950">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs text-slate-500">{trackResult.applicationNumber}</span>
                        <div className="font-semibold text-slate-900 dark:text-white">{trackResult.studentName}</div>
                      </div>
                      <div className="text-xs font-bold uppercase text-[#0f2347] dark:text-[#c6922c]">
                        Status: {trackResult.status.replace(/_/g, ' ')}
                      </div>
                    </div>
                    {trackResult.reviewNotes && (
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                        Admissions Note: {trackResult.reviewNotes}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Contact & Interactive Google Maps Campus Integration */}
      <section id="contact" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div className="text-xs font-semibold tracking-wider text-[#c6922c] uppercase">Campus Location</div>
            <h2 className="font-display text-2xl font-bold text-[#0f2347] dark:text-white">
              Visit {schoolName}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Contact details and campus coordinates are managed directly in School Administration Settings.
            </p>
            <div className="space-y-3 pt-2 text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#c6922c]" />
                <span>{school?.address || 'Configure official campus address in Admin Settings'}</span>
              </div>
              <div className="flex items-center gap-3">
                <Phone className="h-4 w-4 shrink-0 text-[#c6922c]" />
                <span>{school?.phone || 'Configure school phone in Admin Settings'}</span>
              </div>
              <div className="flex items-center gap-3">
                <Mail className="h-4 w-4 shrink-0 text-[#c6922c]" />
                <span>{school?.email || 'Configure school email in Admin Settings'}</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <CampusMap
              schoolName={schoolName}
              address={school?.address || 'Royal International School Campus'}
              lat={Number(school?.mapLat) || 28.6139}
              lng={Number(school?.mapLng) || 77.209}
              quotaExceeded={quotaExceeded}
            />
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-slate-50 py-8 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6 lg:px-8">
          <div>
            <span className="font-semibold text-[#0f2347] dark:text-white">{schoolName}</span> · Digital School ERP & RFID Attendance Platform
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => onOpenLogin('parent')} className="hover:underline">Parent Login</button>
            <button type="button" onClick={() => onOpenLogin('student')} className="hover:underline">Student Login</button>
            <button type="button" onClick={() => onOpenLogin('teacher')} className="hover:underline">Staff & Admin Login</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
