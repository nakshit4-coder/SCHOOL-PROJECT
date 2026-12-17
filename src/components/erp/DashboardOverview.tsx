import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../lib/firebase';
import { formatDateShort, formatInr } from '../../types/erp';
import { Card, KpiMetric, LoadingRows } from '../ui/Primitives';
import type { ErpModuleId } from './ErpShell';

interface AdminDashboardData {
  kpis: {
    totalStudents: number;
    totalTeachers: number;
    totalEmployees: number;
    presentToday: number;
    lateToday: number;
    absentToday: number;
    pendingAdmissions: number;
    newEnquiries: number;
    pendingVerifications: number;
    totalFeesCollectedPaise: number;
    totalOutstandingPaise: number;
  };
  classDistribution: Array<{ classId: number; className: string; studentCount: number }>;
  upcomingEvents: Array<{ id: number; title: string; eventDate: string; location: string; category: string }>;
  recentActivity: Array<{ id: number; actorEmail: string; action: string; entityType: string; createdAt: string }>;
}

export function DashboardOverview({ onNavigate }: { onNavigate: (mod: ErpModuleId) => void }) {
  const { pushToast } = useAuth();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authFetch('/api/admin/dashboard')
      .then((r) => r.json())
      .then((json) => {
        if (json.error) throw new Error(json.error);
        setData(json);
      })
      .catch((err) => {
        pushToast('error', err instanceof Error ? err.message : 'Unable to load dashboard.');
      })
      .finally(() => setLoading(false));
  }, [pushToast]);

  if (loading) return <LoadingRows rows={6} />;
  if (!data) return null;

  const { kpis } = data;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiMetric
          label="Active Students"
          value={kpis.totalStudents}
          subtext={`${kpis.totalTeachers} Teachers · ${kpis.totalEmployees} Total Staff`}
        />
        <KpiMetric
          label="Today Attendance"
          value={`${kpis.presentToday} Present`}
          subtext={`${kpis.lateToday} Late · ${kpis.absentToday} Absent`}
          tone="success"
        />
        <KpiMetric
          label="Fees Collected"
          value={formatInr(kpis.totalFeesCollectedPaise)}
          subtext={`Outstanding: ${formatInr(kpis.totalOutstandingPaise)}`}
          tone="default"
        />
        <KpiMetric
          label="Action Queue"
          value={`${kpis.pendingVerifications} UPI · ${kpis.pendingAdmissions} Adm`}
          subtext={`${kpis.newEnquiries} New Admission Enquiries`}
          tone={kpis.pendingVerifications > 0 || kpis.pendingAdmissions > 0 ? 'warning' : 'default'}
        />
      </div>

      {/* Quick Action Bar */}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => onNavigate('students')}
          className="rounded-lg bg-[#0f2347] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1a3668]"
        >
          Manage Students
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admissions')}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
        >
          Review Admissions ({kpis.pendingAdmissions})
        </button>
        <button
          type="button"
          onClick={() => onNavigate('accounting')}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
        >
          Verify UPI Queue ({kpis.pendingVerifications})
        </button>
        <button
          type="button"
          onClick={() => onNavigate('rfid')}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
        >
          RFID Gate Monitor
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card
          title="Class-Wise Active Enrolment"
          subtitle="Live student distribution across academic grades"
          className="lg:col-span-7"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.classDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="className" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="studentCount" name="Students" fill="#0f2347" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title="Upcoming Events & Recent Audit Activity"
          subtitle="School calendar and system governance trail"
          className="lg:col-span-5"
        >
          <div className="space-y-4">
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase">Upcoming Events</div>
              <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                {data.upcomingEvents.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between py-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100">{ev.title}</div>
                      <div className="text-[11px] text-slate-500">{ev.location}</div>
                    </div>
                    <span className="font-mono text-[11px] text-[#c6922c]">{ev.eventDate}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-500 uppercase">Recent Activity</div>
              <div className="mt-2 space-y-1.5">
                {data.recentActivity.slice(0, 5).map((log) => (
                  <div key={log.id} className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="truncate">
                      <strong className="font-medium">{log.action}</strong> · {log.actorEmail}
                    </span>
                    <span className="shrink-0 font-mono text-slate-400">{formatDateShort(log.createdAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
