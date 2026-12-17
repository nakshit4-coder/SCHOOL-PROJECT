import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileBadge2,
  Plus,
  Shield,
  Upload,
  UserCheck,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../lib/firebase';
import { formatDateShort, formatInr } from '../../types/erp';
import { Card, downloadAuthenticatedBlob, EmptyState, KpiMetric, LoadingRows, StatusText } from '../ui/Primitives';

// ==================== 1. HR & EMPLOYEE PORTAL ====================
export function HrModule() {
  const { user, pushToast } = useAuth();
  const isManager = ['super_admin', 'school_admin', 'principal'].includes(user?.roleKey || '');
  const isAdmin = ['super_admin', 'school_admin'].includes(user?.roleKey || '');

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    selfEmployee: { id: number; fullName: string; employeeCode: string; designation: string; leaveBalance: number } | null;
    departments: Array<{ id: number; name: string }>;
    employees: Array<{ id: number; employeeCode: string; fullName: string; departmentName: string; designation: string; leaveBalance: number; status: string }>;
    leaves: Array<{ id: number; employeeName: string; leaveType: string; startDate: string; endDate: string; daysCount: number; reason: string; status: string }>;
    tasks: Array<{ id: number; departmentName: string; assignedToName: string; title: string; dueDate: string; status: string }>;
    attendance: Array<{ id: number; employeeName: string; attendanceDate: string; status: string; checkInTime: string; checkOutTime: string | null }>;
  } | null>(null);

  const [leaveForm, setLeaveForm] = useState({ leaveType: 'casual', startDate: '', endDate: '', daysCount: '1', reason: '' });
  const [taskForm, setTaskForm] = useState({ departmentId: '', assignedToEmployeeId: '', title: '', description: '', dueDate: '' });
  const [empForm, setEmpForm] = useState({ fullName: '', email: '', phone: '', departmentId: '', designation: '', isTeacher: false, joiningDate: new Date().toISOString().slice(0, 10) });

  const loadHr = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/operations/hr/overview');
      const json = await res.json();
      setData(json);
      if (json.departments?.length && !taskForm.departmentId) {
        setTaskForm((t) => ({
          ...t,
          departmentId: String(json.departments[0].id),
          assignedToEmployeeId: json.employees?.[0] ? String(json.employees[0].id) : '',
        }));
        setEmpForm((e) => ({ ...e, departmentId: String(json.departments[0].id) }));
      }
    } catch {
      pushToast('error', 'Failed to load HR portal.');
    } finally {
      setLoading(false);
    }
  }, [pushToast, taskForm.departmentId]);

  useEffect(() => {
    loadHr();
  }, [loadHr]);

  const handleCheckIn = async () => {
    const res = await authFetch('/api/operations/hr/attendance/check-in', { method: 'POST' });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', `Staff attendance recorded (${json.record.checkInTime}).`);
      loadHr();
    } else {
      pushToast('error', json.error);
    }
  };

  const handleApplyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/operations/hr/leaves', { method: 'POST', body: JSON.stringify(leaveForm) });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', 'Leave request submitted.');
      setLeaveForm({ leaveType: 'casual', startDate: '', endDate: '', daysCount: '1', reason: '' });
      loadHr();
    } else {
      pushToast('error', json.error);
    }
  };

  const handleReviewLeave = async (id: number, decision: 'approved' | 'rejected') => {
    const res = await authFetch(`/api/operations/hr/leaves/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    if (res.ok) {
      pushToast('success', `Leave ${decision}.`);
      loadHr();
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/operations/hr/tasks', { method: 'POST', body: JSON.stringify(taskForm) });
    if (res.ok) {
      pushToast('success', 'Department task assigned.');
      setTaskForm((t) => ({ ...t, title: '', description: '' }));
      loadHr();
    }
  };

  const handleTaskStatus = async (id: number, status: 'in_progress' | 'completed') => {
    const res = await authFetch(`/api/operations/hr/tasks/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      pushToast('info', `Task updated to ${status.replace('_', ' ')}.`);
      loadHr();
    }
  };

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/operations/hr/employees', { method: 'POST', body: JSON.stringify(empForm) });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', `Employee ${json.employee.employeeCode} registered.`);
      setEmpForm((f) => ({ ...f, fullName: '', email: '', phone: '', designation: '' }));
      loadHr();
    } else {
      pushToast('error', json.error);
    }
  };

  if (loading || !data) return <LoadingRows rows={6} />;

  return (
    <div className="space-y-6">
      {data.selfEmployee && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="text-xs font-semibold text-[#c6922c]">{data.selfEmployee.employeeCode} · {data.selfEmployee.designation}</div>
            <div className="text-sm font-bold">{data.selfEmployee.fullName} · Leave Balance: {data.selfEmployee.leaveBalance} days</div>
          </div>
          <button type="button" onClick={handleCheckIn} className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2347] px-4 py-2 text-xs font-semibold text-white">
            <UserCheck className="h-4 w-4" />
            Record Daily Check-In / Out
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card title="Leave Requests & Balances" className="lg:col-span-6">
          <div className="space-y-4">
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {data.leaves.map((l) => (
                <div key={l.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="font-semibold">{l.employeeName} · {l.leaveType.toUpperCase()} ({l.daysCount}d)</div>
                    <div className="text-[11px] text-slate-500">{l.startDate} → {l.endDate} · {l.reason}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusText status={l.status} />
                    {isManager && l.status === 'pending' && (
                      <>
                        <button type="button" onClick={() => handleReviewLeave(l.id, 'approved')} className="rounded bg-emerald-700 px-2 py-0.5 text-[11px] text-white">Approve</button>
                        <button type="button" onClick={() => handleReviewLeave(l.id, 'rejected')} className="rounded bg-red-600 px-2 py-0.5 text-[11px] text-white">Reject</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {data.selfEmployee && (
              <form onSubmit={handleApplyLeave} className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold">Apply for Leave</div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={leaveForm.leaveType} onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                    <option value="casual">Casual Leave</option>
                    <option value="sick">Sick Leave</option>
                    <option value="earned">Earned Leave</option>
                  </select>
                  <input required type="number" min="1" value={leaveForm.daysCount} onChange={(e) => setLeaveForm({ ...leaveForm, daysCount: e.target.value })} placeholder="Days" className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  <input required type="date" value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  <input required type="date" value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                </div>
                <input required minLength={4} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} placeholder="Reason" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-1.5 text-xs font-semibold text-white">Submit Leave Application</button>
              </form>
            )}
          </div>
        </Card>

        <Card title="Employee Task Management" className="lg:col-span-6">
          <div className="space-y-4">
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {data.tasks.map((t) => (
                <div key={t.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="font-semibold">{t.title}</div>
                    <div className="text-[11px] text-slate-500">{t.departmentName} · {t.assignedToName} · Due {t.dueDate}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusText status={t.status} />
                    {t.status !== 'completed' && (
                      <button type="button" onClick={() => handleTaskStatus(t.id, 'completed')} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-0.5 text-[11px] font-semibold dark:border-slate-700">
                        <CheckCircle2 className="h-3 w-3" />
                        Done
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {isManager && (
              <form onSubmit={handleCreateTask} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold">Assign Department Task</div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={taskForm.departmentId} onChange={(e) => setTaskForm({ ...taskForm, departmentId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                    {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                  <select value={taskForm.assignedToEmployeeId} onChange={(e) => setTaskForm({ ...taskForm, assignedToEmployeeId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                    {data.employees.map((em) => <option key={em.id} value={em.id}>{em.fullName}</option>)}
                  </select>
                </div>
                <input required value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} placeholder="Task title" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                <div className="grid grid-cols-2 gap-2">
                  <input required value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} placeholder="Task details" className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                  <input required type="date" value={taskForm.dueDate} onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
                </div>
                <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-1.5 text-xs font-semibold text-white">Assign Task</button>
              </form>
            )}
          </div>
        </Card>
      </div>

      {isAdmin && (
        <Card title="Staff Directory & Onboarding">
          <form onSubmit={handleAddEmployee} className="mb-4 grid gap-2 sm:grid-cols-6">
            <input required value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} placeholder="Staff Name" className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
            <input required type="email" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} placeholder="Email" className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
            <input required value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} placeholder="Phone" className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
            <select value={empForm.departmentId} onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
              {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <input required value={empForm.designation} onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })} placeholder="Designation" className="rounded border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
            <button type="submit" className="rounded bg-[#0f2347] px-3 py-1.5 text-xs font-semibold text-white">Add Staff</button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Department</th>
                  <th className="py-2 pr-3">Designation</th>
                  <th className="py-2">Leave Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.employees.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-3 font-mono">{e.employeeCode}</td>
                    <td className="py-2 pr-3 font-semibold">{e.fullName}</td>
                    <td className="py-2 pr-3">{e.departmentName}</td>
                    <td className="py-2 pr-3">{e.designation}</td>
                    <td className="py-2 font-mono">{e.leaveBalance} days</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

// ==================== 2. TRANSPORT MANAGEMENT ====================
export function TransportModule() {
  const { user, pushToast } = useAuth();
  const isAdmin = ['super_admin', 'school_admin'].includes(user?.roleKey || '');
  const [data, setData] = useState<{
    vehicles: Array<{ id: number; registrationNumber: string; vehicleType: string; capacity: number; driverName: string; driverPhone: string; insuranceExpiry: string; fitnessExpiry: string; status: string }>;
    drivers: Array<{ id: number; fullName: string; phone: string }>;
    routes: Array<{ id: number; name: string; vehicleReg: string; monthlyFeePaise: number }>;
    stops: Array<{ id: number; routeId: number; stopName: string; pickupTime: string; dropTime: string }>;
    assignments: Array<{ id: number; studentName: string; admissionNumber: string; routeName: string; stopName: string; pickupTime: string }>;
    gpsIntegration: { configured: boolean; status: string };
  } | null>(null);
  const [students, setStudents] = useState<Array<{ id: number; fullName: string; admissionNumber: string }>>([]);
  const [assignForm, setAssignForm] = useState({ studentId: '', routeId: '', stopId: '' });
  const [vehForm, setVehForm] = useState({ registrationNumber: '', vehicleType: 'School Bus', capacity: '40', driverId: '', insuranceExpiry: '', fitnessExpiry: '' });
  const [routeForm, setRouteForm] = useState({ name: '', vehicleId: '', monthlyFeeRupees: '1200', stopName: '', pickupTime: '07:30', dropTime: '14:30' });

  const loadTransport = useCallback(async () => {
    const [trRes, stRes] = await Promise.all([authFetch('/api/operations/transport/overview'), authFetch('/api/admin/students')]);
    const trJson = await trRes.json();
    const stJson = await stRes.json();
    setData(trJson);
    setStudents(stJson.students || []);
    if (trJson.routes?.length && !assignForm.routeId) {
      const r0 = trJson.routes[0];
      const stop0 = (trJson.stops || []).find((s: { routeId: number }) => s.routeId === r0.id);
      setAssignForm({
        studentId: stJson.students?.[0] ? String(stJson.students[0].id) : '',
        routeId: String(r0.id),
        stopId: stop0 ? String(stop0.id) : '',
      });
    }
    if (trJson.vehicles?.length && !routeForm.vehicleId) {
      setRouteForm((rf) => ({ ...rf, vehicleId: String(trJson.vehicles[0].id) }));
    }
    if (trJson.drivers?.length && !vehForm.driverId) {
      setVehForm((vf) => ({ ...vf, driverId: String(trJson.drivers[0].id) }));
    }
  }, [assignForm.routeId, routeForm.vehicleId, vehForm.driverId]);

  useEffect(() => {
    loadTransport();
  }, [loadTransport]);

  const handleAssignRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/operations/transport/assign-student', {
      method: 'POST',
      body: JSON.stringify(assignForm),
    });
    if (res.ok) {
      pushToast('success', 'Student transport route updated.');
      loadTransport();
    }
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/operations/transport/vehicles', {
      method: 'POST',
      body: JSON.stringify({
        registrationNumber: vehForm.registrationNumber,
        vehicleType: vehForm.vehicleType,
        capacity: Number(vehForm.capacity),
        driverId: vehForm.driverId ? Number(vehForm.driverId) : undefined,
        insuranceExpiry: vehForm.insuranceExpiry,
        fitnessExpiry: vehForm.fitnessExpiry,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', `Vehicle ${json.vehicle.registrationNumber} registered.`);
      setVehForm((v) => ({ ...v, registrationNumber: '', insuranceExpiry: '', fitnessExpiry: '' }));
      loadTransport();
    } else {
      pushToast('error', json.error || 'Failed to add vehicle.');
    }
  };

  const handleAddRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/operations/transport/routes', {
      method: 'POST',
      body: JSON.stringify({
        name: routeForm.name,
        vehicleId: routeForm.vehicleId ? Number(routeForm.vehicleId) : undefined,
        monthlyFeeRupees: Number(routeForm.monthlyFeeRupees),
        stops: [{ stopName: routeForm.stopName, pickupTime: routeForm.pickupTime, dropTime: routeForm.dropTime }],
      }),
    });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', `Route "${json.route.name}" created.`);
      setRouteForm((rf) => ({ ...rf, name: '', stopName: '' }));
      loadTransport();
    } else {
      pushToast('error', json.error || 'Failed to create route.');
    }
  };

  if (!data) return <LoadingRows rows={5} />;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiMetric label="Fleet Vehicles" value={data.vehicles.length} subtext="Registered school buses" />
        <KpiMetric label="Active Routes" value={data.routes.length} subtext={`${data.assignments.length} Assigned Students`} />
        <KpiMetric label="Live GPS Interface" value={data.gpsIntegration.configured ? 'Connected' : 'Not Configured'} subtext={data.gpsIntegration.status} tone={data.gpsIntegration.configured ? 'success' : 'warning'} />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card title="Vehicles, Drivers & Compliance" className="lg:col-span-6">
          <div className="space-y-3 text-xs">
            {data.vehicles.map((v) => (
              <div key={v.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex justify-between font-semibold">
                  <span>{v.registrationNumber} · {v.vehicleType} ({v.capacity} seats)</span>
                  <StatusText status={v.status} />
                </div>
                <div className="mt-1 text-slate-500">Driver: {v.driverName || 'Unassigned'} {v.driverPhone ? `(${v.driverPhone})` : ''}</div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-400">Insurance: {v.insuranceExpiry || '—'} · Fitness: {v.fitnessExpiry || '—'}</div>
              </div>
            ))}

            {isAdmin && (
              <form onSubmit={handleAddVehicle} className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="font-semibold">Register Fleet Vehicle</div>
                <div className="grid grid-cols-2 gap-2">
                  <input required value={vehForm.registrationNumber} onChange={(e) => setVehForm({ ...vehForm, registrationNumber: e.target.value })} placeholder="Reg No (e.g. DL-01-PC-4410)" className="rounded border border-slate-300 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950" />
                  <input required value={vehForm.vehicleType} onChange={(e) => setVehForm({ ...vehForm, vehicleType: e.target.value })} placeholder="Vehicle Type" className="rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                  <input required type="number" min="4" value={vehForm.capacity} onChange={(e) => setVehForm({ ...vehForm, capacity: e.target.value })} placeholder="Capacity" className="rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                  <select value={vehForm.driverId} onChange={(e) => setVehForm({ ...vehForm, driverId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                    <option value="">No Driver Linked</option>
                    {(data.drivers || []).map((dr) => <option key={dr.id} value={dr.id}>{dr.fullName}</option>)}
                  </select>
                </div>
                <button type="submit" className="rounded-lg bg-[#0f2347] px-3.5 py-1.5 font-semibold text-white">Add Vehicle</button>
              </form>
            )}
          </div>
        </Card>

        <Card title="Routes & Student Allocation" className="lg:col-span-6">
          {isAdmin && (
            <form onSubmit={handleAssignRoute} className="mb-4 grid gap-2 sm:grid-cols-4">
              <select value={assignForm.studentId} onChange={(e) => setAssignForm({ ...assignForm, studentId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                {students.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
              </select>
              <select value={assignForm.routeId} onChange={(e) => {
                const firstStop = data.stops.find((st) => String(st.routeId) === e.target.value);
                setAssignForm({ ...assignForm, routeId: e.target.value, stopId: firstStop ? String(firstStop.id) : '' });
              }} className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                {data.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <select value={assignForm.stopId} onChange={(e) => setAssignForm({ ...assignForm, stopId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                {data.stops.filter((s) => String(s.routeId) === assignForm.routeId).map((s) => <option key={s.id} value={s.id}>{s.stopName} ({s.pickupTime})</option>)}
              </select>
              <button type="submit" className="rounded bg-[#0f2347] px-3 py-1.5 text-xs font-semibold text-white">Assign</button>
            </form>
          )}
          <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {data.assignments.map((a) => (
              <div key={a.id} className="flex justify-between py-2">
                <span className="font-semibold">{a.studentName} ({a.admissionNumber})</span>
                <span>{a.routeName} · {a.stopName} ({a.pickupTime})</span>
              </div>
            ))}
          </div>

          {isAdmin && (
            <form onSubmit={handleAddRoute} className="mt-4 space-y-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
              <div className="font-semibold">Create Route & Stop</div>
              <div className="grid grid-cols-3 gap-2">
                <input required value={routeForm.name} onChange={(e) => setRouteForm({ ...routeForm, name: e.target.value })} placeholder="Route Name" className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                <select value={routeForm.vehicleId} onChange={(e) => setRouteForm({ ...routeForm, vehicleId: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
                  {data.vehicles.map((v) => <option key={v.id} value={v.id}>{v.registrationNumber}</option>)}
                </select>
                <input required type="number" min="1" value={routeForm.monthlyFeeRupees} onChange={(e) => setRouteForm({ ...routeForm, monthlyFeeRupees: e.target.value })} placeholder="Fee INR" className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
              </div>
              <div className="grid grid-cols-4 gap-2">
                <input required value={routeForm.stopName} onChange={(e) => setRouteForm({ ...routeForm, stopName: e.target.value })} placeholder="First Stop" className="col-span-2 rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                <input required value={routeForm.pickupTime} onChange={(e) => setRouteForm({ ...routeForm, pickupTime: e.target.value })} placeholder="07:30" className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
                <button type="submit" className="rounded bg-[#0f2347] px-3 py-1.5 font-semibold text-white">Add Route</button>
              </div>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}

// ==================== 3. DOCUMENT & CERTIFICATE MANAGEMENT ====================
export function CertificatesModule() {
  const { pushToast } = useAuth();
  const [templates, setTemplates] = useState<Array<{ id: number; templateKey: string; name: string }>>([]);
  const [documents, setDocuments] = useState<Array<{ id: number; documentNumber: string; title: string; studentName: string; admissionNumber: string; createdAt: string }>>([]);
  const [students, setStudents] = useState<Array<{ id: number; fullName: string; admissionNumber: string }>>([]);
  const [form, setForm] = useState({ templateKey: '', studentId: '' });

  const loadDocs = useCallback(async () => {
    const [dRes, sRes] = await Promise.all([authFetch('/api/operations/documents/overview'), authFetch('/api/admin/students')]);
    const dJson = await dRes.json();
    const sJson = await sRes.json();
    setTemplates(dJson.templates || []);
    setDocuments(dJson.documents || []);
    setStudents(sJson.students || []);
    if (dJson.templates?.length && !form.templateKey) {
      setForm({
        templateKey: dJson.templates[0].templateKey,
        studentId: sJson.students?.[0] ? String(sJson.students[0].id) : '',
      });
    }
  }, [form.templateKey]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/operations/documents/generate', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', `Issued ${json.document.documentNumber}`);
      loadDocs();
    } else {
      pushToast('error', json.error);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card title="Issue Official School Certificate" subtitle="Auto-populates student profile into numbered PDF templates" className="lg:col-span-5">
        <form onSubmit={handleGenerate} className="space-y-3">
          <div>
            <label className="block text-xs font-medium">Certificate Template</label>
            <select value={form.templateKey} onChange={(e) => setForm({ ...form, templateKey: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {templates.map((t) => <option key={t.id} value={t.templateKey}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium">Student</label>
            <select value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
              {students.map((s) => <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>)}
            </select>
          </div>
          <button type="submit" className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">
            <FileBadge2 className="h-4 w-4" />
            Generate & Archive Certificate
          </button>
        </form>
      </Card>

      <Card title="Issued Certificates Archive" className="lg:col-span-7">
        {documents.length === 0 ? (
          <EmptyState title="No certificates issued yet" description="Select a template and student to issue a Bonafide, Transfer, or Character Certificate." />
        ) : (
          <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {documents.map((d) => (
              <div key={d.id} className="flex items-center justify-between py-2.5">
                <div>
                  <div className="font-mono font-semibold text-[#0f2347] dark:text-[#c6922c]">{d.documentNumber}</div>
                  <div>{d.title} · {d.studentName} ({d.admissionNumber})</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthenticatedBlob(`/api/operations/documents/${d.id}/pdf`, `${d.documentNumber}.pdf`).catch(
                      (e) => pushToast('error', e.message)
                    )
                  }
                  className="inline-flex items-center gap-1 font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  PDF
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

// ==================== 4. WEBSITE CMS & SCHOOL SETTINGS ====================
export function CmsSettingsModule() {
  const { pushToast, refreshProfile } = useAuth();
  const [settings, setSettings] = useState<Record<string, string | boolean | number>>({});
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [eventForm, setEventForm] = useState({ title: '', eventDate: '', location: '', description: '', category: 'Academic' });
  const [annForm, setAnnForm] = useState({ title: '', body: '', audience: 'all' });
  const [cmsSections, setCmsSections] = useState<Array<{ id: number; sectionKey: string; title: string; subtitle: string; body: string }>>([]);
  const [cmsEvents, setCmsEvents] = useState<Array<{ id: number; title: string; eventDate: string; location: string }>>([]);
  const [cmsAnnouncements, setCmsAnnouncements] = useState<Array<{ id: number; title: string; audience: string }>>([]);
  const [cmsGallery, setCmsGallery] = useState<Array<{ id: number; title: string; category: string; imageUrl: string }>>([]);
  const [sectionForm, setSectionForm] = useState({ sectionKey: 'academic_programmes', title: '', subtitle: '', body: '' });
  const [galleryForm, setGalleryForm] = useState({
    title: '',
    category: 'Campus',
    imageUrl: '/src/assets/images/campus_science_lab_1797467128282.jpg',
    caption: '',
  });

  const loadCms = useCallback(async () => {
    const [setRes, cmsRes] = await Promise.all([authFetch('/api/admin/settings'), authFetch('/api/admin/cms')]);
    if (setRes.ok) {
      const json = await setRes.json();
      setSettings(json.school || {});
    }
    if (cmsRes.ok) {
      const cJson = await cmsRes.json();
      setCmsSections(cJson.sections || []);
      setCmsEvents(cJson.events || []);
      setCmsAnnouncements(cJson.announcements || []);
      setCmsGallery(cJson.gallery || []);
      if (cJson.sections?.length) {
        const first = cJson.sections[0];
        setSectionForm((prev) =>
          prev.title ? prev : { sectionKey: first.sectionKey, title: first.title, subtitle: first.subtitle || '', body: first.body }
        );
      }
    }
  }, []);

  useEffect(() => {
    loadCms();
  }, [loadCms]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        name: settings.name,
        tagline: settings.tagline,
        address: settings.address,
        city: settings.city,
        phone: settings.phone,
        email: settings.email,
        affiliationText: settings.affiliationText,
        principalName: settings.principalName,
        principalMessage: settings.principalMessage,
        mapLat: String(settings.mapLat || '28.6139'),
        mapLng: String(settings.mapLng || '77.2090'),
        upiId: settings.upiId,
        upiPaymentLink: settings.upiPaymentLink,
        lateArrivalCutoff: settings.lateArrivalCutoff,
        demoMode: Boolean(settings.demoMode),
      }),
    });
    const json = await res.json();
    if (res.ok) {
      await refreshProfile();
      pushToast('success', 'School configuration & public CMS settings saved.');
    } else {
      pushToast('error', json.error || 'Failed to save configuration.');
    }
  };

  const handleUploadQr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qrFile) return;
    const fd = new FormData();
    fd.append('qr', qrFile);
    const res = await authFetch('/api/admin/settings/upi-qr', { method: 'POST', body: fd });
    if (res.ok) {
      pushToast('success', 'Official school UPI QR code updated.');
      setQrFile(null);
    }
  };

  const handleSaveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/admin/cms/sections', { method: 'POST', body: JSON.stringify(sectionForm) });
    if (res.ok) {
      pushToast('success', `Website section "${sectionForm.sectionKey}" updated.`);
      loadCms();
    } else {
      pushToast('error', 'Failed to update CMS section.');
    }
  };

  const handleAddGallery = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/admin/cms/gallery', { method: 'POST', body: JSON.stringify(galleryForm) });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', 'Photo added to school gallery.');
      setGalleryForm((g) => ({ ...g, title: '', caption: '' }));
      loadCms();
    } else {
      pushToast('error', json.error || 'Failed to add gallery item.');
    }
  };

  const handlePublishEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/admin/cms/events', { method: 'POST', body: JSON.stringify(eventForm) });
    if (res.ok) {
      pushToast('success', 'Public event published.');
      setEventForm({ title: '', eventDate: '', location: '', description: '', category: 'Academic' });
      loadCms();
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/admin/cms/announcements', { method: 'POST', body: JSON.stringify(annForm) });
    if (res.ok) {
      pushToast('success', 'Announcement published.');
      setAnnForm({ title: '', body: '', audience: 'all' });
      loadCms();
    }
  };

  const handleDeleteCms = async (kind: 'events' | 'announcements' | 'gallery', id: number) => {
    const res = await authFetch(`/api/admin/cms/${kind}/${id}`, { method: 'DELETE' });
    if (res.ok) {
      pushToast('info', 'Item removed.');
      loadCms();
    }
  };

  return (
    <div className="space-y-6">
      <Card title="School Identity, Contact, UPI & Demo Mode Settings" subtitle="Changes immediately reflect across the Public Website, PDF Receipts, and RFID Gate Rules">
        <form onSubmit={handleSaveSettings} className="grid gap-3 sm:grid-cols-3 text-xs">
          <div>
            <label className="block font-medium">School Name</label>
            <input value={String(settings.name || '')} onChange={(e) => setSettings({ ...settings, name: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">Tagline</label>
            <input value={String(settings.tagline || '')} onChange={(e) => setSettings({ ...settings, tagline: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">Affiliation Text</label>
            <input value={String(settings.affiliationText || '')} onChange={(e) => setSettings({ ...settings, affiliationText: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-medium">Official Campus Address</label>
            <input value={String(settings.address || '')} onChange={(e) => setSettings({ ...settings, address: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">City</label>
            <input value={String(settings.city || '')} onChange={(e) => setSettings({ ...settings, city: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">Phone</label>
            <input value={String(settings.phone || '')} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">Contact Email</label>
            <input value={String(settings.email || '')} onChange={(e) => setSettings({ ...settings, email: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">Principal Name</label>
            <input value={String(settings.principalName || '')} onChange={(e) => setSettings({ ...settings, principalName: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">Official UPI ID</label>
            <input value={String(settings.upiId || '')} onChange={(e) => setSettings({ ...settings, upiId: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">UPI Payment Deep Link</label>
            <input value={String(settings.upiPaymentLink || '')} onChange={(e) => setSettings({ ...settings, upiPaymentLink: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <div>
            <label className="block font-medium">RFID Late Cutoff (HH:MM)</label>
            <input value={String(settings.lateArrivalCutoff || '08:30')} onChange={(e) => setSettings({ ...settings, lateArrivalCutoff: e.target.value })} className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950" />
          </div>
          <label className="sm:col-span-3 flex items-center gap-2 font-medium">
            <input type="checkbox" checked={Boolean(settings.demoMode)} onChange={(e) => setSettings({ ...settings, demoMode: e.target.checked })} />
            Enable Demo Mode (Displays quick role sign-in sandbox & RFID tap simulator)
          </label>
          <div className="sm:col-span-3 flex justify-end">
            <button type="submit" className="rounded-lg bg-[#0f2347] px-5 py-2 text-xs font-semibold text-white">Save Configuration</button>
          </div>
        </form>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Public Website Section Editor" subtitle="Edit Academic Programmes, Facilities, Admissions Info & Faculty content">
          <form onSubmit={handleSaveSection} className="space-y-2.5 text-xs">
            <select
              value={sectionForm.sectionKey}
              onChange={(e) => {
                const match = cmsSections.find((s) => s.sectionKey === e.target.value);
                setSectionForm({
                  sectionKey: e.target.value,
                  title: match?.title || '',
                  subtitle: match?.subtitle || '',
                  body: match?.body || '',
                });
              }}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="academic_programmes">Academic Programmes</option>
              <option value="facilities">Facilities & Infrastructure</option>
              <option value="admissions_info">Admissions Information</option>
              <option value="faculty">Management & Faculty</option>
            </select>
            <input required value={sectionForm.title} onChange={(e) => setSectionForm({ ...sectionForm, title: e.target.value })} placeholder="Section Title" className="w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
            <input value={sectionForm.subtitle} onChange={(e) => setSectionForm({ ...sectionForm, subtitle: e.target.value })} placeholder="Subtitle" className="w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
            <textarea required rows={3} value={sectionForm.body} onChange={(e) => setSectionForm({ ...sectionForm, body: e.target.value })} placeholder="Section Body Content" className="w-full rounded border border-slate-300 p-2 dark:border-slate-700 dark:bg-slate-950" />
            <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-1.5 font-semibold text-white">Save Section Content</button>
          </form>
        </Card>

        <Card title="School Gallery Manager" subtitle="Publish campus photos displayed on the public website">
          <div className="space-y-3 text-xs">
            <form onSubmit={handleAddGallery} className="grid gap-2 sm:grid-cols-2">
              <input required value={galleryForm.title} onChange={(e) => setGalleryForm({ ...galleryForm, title: e.target.value })} placeholder="Photo Title" className="rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
              <input required value={galleryForm.category} onChange={(e) => setGalleryForm({ ...galleryForm, category: e.target.value })} placeholder="Category (e.g. Science)" className="rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
              <input required value={galleryForm.imageUrl} onChange={(e) => setGalleryForm({ ...galleryForm, imageUrl: e.target.value })} placeholder="Image URL (https:// or /src/assets/...)" className="sm:col-span-2 rounded border border-slate-300 px-2.5 py-1.5 font-mono dark:border-slate-700 dark:bg-slate-950" />
              <input value={galleryForm.caption} onChange={(e) => setGalleryForm({ ...galleryForm, caption: e.target.value })} placeholder="Caption (optional)" className="rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
              <button type="submit" className="rounded bg-[#0f2347] px-3 py-1.5 font-semibold text-white">Add Gallery Photo</button>
            </form>
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {cmsGallery.map((g) => (
                <div key={g.id} className="flex items-center justify-between py-1.5">
                  <span><strong>{g.title}</strong> ({g.category})</span>
                  <button type="button" onClick={() => handleDeleteCms('gallery', g.id)} className="text-red-600 hover:underline">Remove</button>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Upload Official UPI QR Code">
          <form onSubmit={handleUploadQr} className="space-y-3 text-xs">
            <input required type="file" accept="image/*" onChange={(e) => setQrFile(e.target.files?.[0] || null)} className="w-full" />
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2347] px-4 py-2 font-semibold text-white">
              <Upload className="h-3.5 w-3.5" />
              Upload QR Image
            </button>
          </form>
        </Card>

        <Card title="Publish & Manage Public Events">
          <form onSubmit={handlePublishEvent} className="space-y-2 text-xs">
            <input required value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} placeholder="Event Title" className="w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
            <div className="grid grid-cols-2 gap-2">
              <input required type="date" value={eventForm.eventDate} onChange={(e) => setEventForm({ ...eventForm, eventDate: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
              <input required value={eventForm.location} onChange={(e) => setEventForm({ ...eventForm, location: e.target.value })} placeholder="Location" className="rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
            </div>
            <input required value={eventForm.description} onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })} placeholder="Event details" className="w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
            <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#0f2347] px-4 py-1.5 font-semibold text-white">
              <Plus className="h-3.5 w-3.5" />
              Publish Event
            </button>
          </form>
          {cmsEvents.length > 0 && (
            <div className="mt-3 max-h-28 overflow-y-auto divide-y divide-slate-100 border-t border-slate-200 pt-2 text-[11px] dark:divide-slate-800 dark:border-slate-800">
              {cmsEvents.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between py-1">
                  <span>{ev.title} ({ev.eventDate})</span>
                  <button type="button" onClick={() => handleDeleteCms('events', ev.id)} className="text-red-600 hover:underline">Delete</button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Publish & Manage Announcements">
          <form onSubmit={handlePublishAnnouncement} className="space-y-2 text-xs">
            <input required value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} placeholder="Notice Heading" className="w-full rounded border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950" />
            <select value={annForm.audience} onChange={(e) => setAnnForm({ ...annForm, audience: e.target.value })} className="w-full rounded border border-slate-300 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950">
              <option value="all">All Portals & Public Website</option>
              <option value="parents">Parents Only</option>
              <option value="teachers">Teachers Only</option>
              <option value="students">Students Only</option>
            </select>
            <textarea required rows={2} value={annForm.body} onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })} placeholder="Notice text" className="w-full rounded border border-slate-300 p-2 dark:border-slate-700 dark:bg-slate-950" />
            <button type="submit" className="rounded-lg bg-[#0f2347] px-4 py-1.5 font-semibold text-white">Broadcast Notice</button>
          </form>
          {cmsAnnouncements.length > 0 && (
            <div className="mt-3 max-h-28 overflow-y-auto divide-y divide-slate-100 border-t border-slate-200 pt-2 text-[11px] dark:divide-slate-800 dark:border-slate-800">
              {cmsAnnouncements.map((an) => (
                <div key={an.id} className="flex items-center justify-between py-1">
                  <span>{an.title} [{an.audience}]</span>
                  <button type="button" onClick={() => handleDeleteCms('announcements', an.id)} className="text-red-600 hover:underline">Delete</button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

// ==================== 5. SECURITY, USERS, ROLES & AUDIT LOGS ====================
export function SecurityRbacModule() {
  const { user, pushToast } = useAuth();
  const canEditUsers = ['super_admin', 'school_admin'].includes(user?.roleKey || '');
  const [users, setUsers] = useState<Array<{ id: number; email: string; fullName: string; roleKey: string; isActive: boolean; lastLoginAt: string | null }>>([]);
  const [roles, setRoles] = useState<Array<{ key: string; name: string; permissionsJson: string[] }>>([]);
  const [logs, setLogs] = useState<Array<{ id: number; actorEmail: string; actorRole: string; action: string; entityType: string; createdAt: string }>>([]);
  const [newUser, setNewUser] = useState({ email: '', fullName: '', phone: '', roleKey: 'teacher', password: '' });
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [rolePermText, setRolePermText] = useState('');

  const loadSec = useCallback(async () => {
    const [logsRes, usersRes] = await Promise.all([
      authFetch('/api/admin/audit-logs'),
      canEditUsers ? authFetch('/api/admin/users') : Promise.resolve(null),
    ]);
    const logsJson = await logsRes.json();
    setLogs(logsJson.logs || []);
    if (usersRes && usersRes.ok) {
      const uJson = await usersRes.json();
      setUsers(uJson.users || []);
      setRoles(uJson.roles || []);
    }
  }, [canEditUsers]);

  useEffect(() => {
    loadSec();
  }, [loadSec]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/admin/users', { method: 'POST', body: JSON.stringify(newUser) });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', `Created account ${json.user.email}`);
      setNewUser({ email: '', fullName: '', phone: '', roleKey: 'teacher', password: '' });
      loadSec();
    } else {
      pushToast('error', json.error);
    }
  };

  const handleToggleUser = async (id: number, isActive: boolean) => {
    const res = await authFetch(`/api/admin/users/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
    const json = await res.json();
    if (res.ok) {
      pushToast('info', isActive ? 'Account activated.' : 'Account deactivated.');
      loadSec();
    } else {
      pushToast('error', json.error);
    }
  };

  const handleSaveRolePerms = async (roleKey: string) => {
    const permissionsJson = rolePermText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await authFetch(`/api/admin/roles/${roleKey}`, {
      method: 'PATCH',
      body: JSON.stringify({ permissionsJson }),
    });
    if (res.ok) {
      pushToast('success', `Permissions updated for ${roleKey}.`);
      setEditingRole(null);
      loadSec();
    } else {
      pushToast('error', 'Failed to update permissions.');
    }
  };

  return (
    <div className="space-y-6">
      {canEditUsers && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card title="User Accounts & Activation Control" className="lg:col-span-7">
            <form onSubmit={handleCreateUser} className="mb-4 grid gap-2 sm:grid-cols-5">
              <input required value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} placeholder="Full Name" className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
              <input required type="email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} placeholder="Email" className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
              <select value={newUser.roleKey} onChange={(e) => setNewUser({ ...newUser, roleKey: e.target.value })} className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950">
                <option value="school_admin">School Admin</option>
                <option value="principal">Principal</option>
                <option value="accountant">Accountant</option>
                <option value="teacher">Teacher</option>
                <option value="parent">Parent</option>
                <option value="student">Student</option>
                <option value="employee">Employee</option>
              </select>
              <input required minLength={8} type="password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} placeholder="Password (8+)" className="rounded border border-slate-300 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950" />
              <button type="submit" className="rounded bg-[#0f2347] px-3 py-1.5 text-xs font-semibold text-white">Create User</button>
            </form>

            <div className="max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2">User</th>
                    <th className="py-2 pr-2">Role</th>
                    <th className="py-2 pr-2">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2 pr-2">
                        <div className="font-semibold">{u.fullName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-2 pr-2 uppercase">{u.roleKey}</td>
                      <td className="py-2 pr-2"><StatusText status={u.isActive ? 'active' : 'revoked'} /></td>
                      <td className="py-2 text-right">
                        <button type="button" onClick={() => handleToggleUser(u.id, !u.isActive)} className="text-xs font-medium text-[#0f2347] hover:underline dark:text-sky-400">
                          {u.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="8-Role RBAC Permissions Matrix" className="lg:col-span-5">
            <div className="space-y-2.5 text-xs">
              {roles.map((r) => (
                <div key={r.key} className="rounded-lg border border-slate-200 p-2.5 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Shield className="h-3.5 w-3.5 text-[#c6922c]" />
                      {r.name}
                    </div>
                    {user?.roleKey === 'super_admin' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (editingRole === r.key) {
                            setEditingRole(null);
                          } else {
                            setEditingRole(r.key);
                            setRolePermText((r.permissionsJson || []).join(', '));
                          }
                        }}
                        className="text-[11px] font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                      >
                        {editingRole === r.key ? 'Close' : 'Edit'}
                      </button>
                    )}
                  </div>
                  {editingRole === r.key ? (
                    <div className="mt-2 flex gap-2">
                      <input
                        value={rolePermText}
                        onChange={(e) => setRolePermText(e.target.value)}
                        className="flex-1 rounded border border-slate-300 px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveRolePerms(r.key)}
                        className="rounded bg-[#0f2347] px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      {(r.permissionsJson || []).join(' · ') || 'Scoped self-access'}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      <Card title="Immutable Security & Financial Audit Log">
        <div className="max-h-72 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3 font-mono text-[11px]">{formatDateShort(l.createdAt)}</td>
                  <td className="py-2 pr-3">{l.actorEmail}</td>
                  <td className="py-2 pr-3 uppercase">{l.actorRole}</td>
                  <td className="py-2 pr-3 font-semibold">{l.action}</td>
                  <td className="py-2 font-mono">{l.entityType}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ==================== 6. ANALYTICS & NOTIFICATION CHANNELS ====================
export function AnalyticsChannelsModule() {
  const { user } = useAuth();
  const isAdmin = ['super_admin', 'school_admin'].includes(user?.roleKey || '');
  const [analytics, setAnalytics] = useState<{
    studentStrength: { active: number; transferred: number; withdrawn: number; byClass: Array<{ className: string; count: number }> };
    attendanceBreakdown: Array<{ status: string; count: number }>;
    financialSummary: { totalNetPaise: number; totalPaidPaise: number; totalOutstandingPaise: number };
    hrSummary: { totalEmployees: number; teachers: number; tasksCompleted: number; tasksPending: number };
  } | null>(null);
  const [channels, setChannels] = useState<Array<{ id: string; name: string; configured: boolean; status: string }>>([]);

  useEffect(() => {
    authFetch('/api/operations/analytics')
      .then((r) => r.json())
      .then(setAnalytics)
      .catch(() => {});

    if (isAdmin) {
      authFetch('/api/operations/channels')
        .then((r) => r.json())
        .then((json) => setChannels(json.channels || []))
        .catch(() => {});
    }
  }, [isAdmin]);

  if (!analytics) return <LoadingRows rows={6} />;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiMetric label="Active Strength" value={analytics.studentStrength.active} subtext={`${analytics.studentStrength.transferred} Transferred · ${analytics.studentStrength.withdrawn} Withdrawn`} />
        <KpiMetric label="Staff & Faculty" value={analytics.hrSummary.totalEmployees} subtext={`${analytics.hrSummary.teachers} Teaching Faculty`} />
        <KpiMetric label="Task Completion" value={`${analytics.hrSummary.tasksCompleted} Done`} subtext={`${analytics.hrSummary.tasksPending} Pending`} />
        <KpiMetric label="Fee Recovery" value={formatInr(analytics.financialSummary.totalPaidPaise)} subtext={`Outstanding: ${formatInr(analytics.financialSummary.totalOutstandingPaise)}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card title="Attendance Status Distribution" className="lg:col-span-6">
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.attendanceBreakdown}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Records" fill="#0f2347" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {isAdmin && (
          <Card title="Communication & Notification Channel Status" subtitle="In-app alerts active; external gateways require provider credentials" className="lg:col-span-6">
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {channels.map((ch) => (
                <div key={ch.id} className="flex items-center justify-between py-3">
                  <div>
                    <div className="font-semibold">{ch.name}</div>
                    <div className="text-[11px] text-slate-500">{ch.status}</div>
                  </div>
                  <StatusText status={ch.configured ? 'active' : 'pending'} />
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
