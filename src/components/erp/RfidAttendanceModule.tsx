import React, { useCallback, useEffect, useState } from 'react';
import { Download, KeyRound, Plus, Radio, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../lib/firebase';
import { formatDateShort, type ClassItem } from '../../types/erp';
import { Card, downloadAuthenticatedBlob, EmptyState, LoadingRows, Modal, StatusText } from '../ui/Primitives';

interface RfidDevice {
  id: number;
  deviceCode: string;
  name: string;
  location: string;
  directionMode: string;
  apiKeyPrefix: string;
  firmwareVersion: string;
  status: string;
  onlineStatus: string;
  lastHeartbeatAt: string | null;
  lastScanAt: string | null;
  lastSyncCount: number;
}

interface RfidEventRow {
  id: number;
  eventUuid: string;
  deviceCode: string;
  deviceName: string;
  cardUid: string;
  studentName: string | null;
  admissionNumber: string | null;
  eventType: string;
  eventTimestamp: string;
  syncStatus: string;
  errorMessage: string;
}

interface RfidCardRow {
  id: number;
  cardUid: string;
  studentId: number | null;
  studentName: string | null;
  admissionNumber: string | null;
  className: string | null;
  sectionName: string | null;
  status: string;
  assignedAt: string | null;
  notes: string;
}

interface AttendanceLogRow {
  id: number;
  studentId: number;
  studentName: string;
  admissionNumber: string;
  className: string;
  sectionName: string;
  attendanceDate: string;
  status: string;
  source: string;
  entryTime: string | null;
  exitTime: string | null;
  correctionReason: string;
}

export function RfidAttendanceModule() {
  const { user, school, pushToast } = useAuth();
  const isAdmin = user?.roleKey === 'super_admin' || user?.roleKey === 'school_admin';

  const [subtab, setSubtab] = useState<'devices' | 'cards' | 'logs'>('devices');
  const [loading, setLoading] = useState(true);

  const [devices, setDevices] = useState<RfidDevice[]>([]);
  const [recentEvents, setRecentEvents] = useState<RfidEventRow[]>([]);
  const [cards, setCards] = useState<RfidCardRow[]>([]);
  const [cardHistory, setCardHistory] = useState<
    Array<{ id: number; cardId: number; studentName: string; action: string; reason: string; createdAt: string }>
  >([]);
  const [logs, setLogs] = useState<AttendanceLogRow[]>([]);
  const [students, setStudents] = useState<Array<{ id: number; fullName: string; admissionNumber: string }>>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);

  const [logDate, setLogDate] = useState(new Date().toISOString().slice(0, 10));
  const [logClassId, setLogClassId] = useState('');

  // Device registration & one-time API key display
  const [devModalOpen, setDevModalOpen] = useState(false);
  const [devForm, setDevForm] = useState({ deviceCode: '', name: '', location: '', directionMode: 'auto' });
  const [revealedKey, setRevealedKey] = useState<{ code: string; key: string } | null>(null);

  // Simulator
  const [simForm, setSimForm] = useState({ deviceCode: '', cardUid: '', eventType: 'entry' as 'entry' | 'exit' });

  // Card registration, lost replacement & reassignment
  const [cardForm, setCardForm] = useState({ cardUid: '', studentId: '', notes: '' });
  const [replaceCardModal, setReplaceCardModal] = useState<RfidCardRow | null>(null);
  const [replaceForm, setReplaceForm] = useState({ newCardUid: '', reason: 'Lost card replaced' });
  const [reassignCardModal, setReassignCardModal] = useState<RfidCardRow | null>(null);
  const [reassignForm, setReassignForm] = useState({ studentId: '', reason: 'Card reassigned' });

  // Manual attendance correction
  const [correctModal, setCorrectModal] = useState<AttendanceLogRow | null>(null);
  const [correctForm, setCorrectForm] = useState({ status: 'present', reason: '' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [devRes, logRes, metaRes] = await Promise.all([
        authFetch('/api/rfid/devices/status'),
        authFetch(`/api/rfid/attendance-logs?date=${logDate}&classId=${logClassId}`),
        authFetch('/api/admin/academics/meta'),
      ]);
      const devJson = await devRes.json();
      const logJson = await logRes.json();
      const metaJson = await metaRes.json();

      setDevices(devJson.devices || []);
      setRecentEvents(devJson.recentEvents || []);
      setLogs(logJson.records || []);
      setClasses(metaJson.classes || []);

      if (devJson.devices?.length && !simForm.deviceCode) {
        setSimForm((p) => ({ ...p, deviceCode: devJson.devices[0].deviceCode }));
      }

      if (['super_admin', 'school_admin', 'principal'].includes(user?.roleKey || '')) {
        const [cardRes, stRes] = await Promise.all([authFetch('/api/rfid/cards'), authFetch('/api/admin/students')]);
        const cardJson = await cardRes.json();
        const stJson = await stRes.json();
        setCards(cardJson.cards || []);
        setCardHistory(cardJson.history || []);
        setStudents(stJson.students || []);
        if (cardJson.cards?.length && !simForm.cardUid) {
          const activeCard = cardJson.cards.find((c: RfidCardRow) => c.status === 'active');
          if (activeCard) setSimForm((p) => ({ ...p, cardUid: activeCard.cardUid }));
        }
      }
    } catch {
      pushToast('error', 'Failed to load RFID attendance data.');
    } finally {
      setLoading(false);
    }
  }, [logClassId, logDate, pushToast, simForm.cardUid, simForm.deviceCode, user?.roleKey]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/rfid/devices/register', {
        method: 'POST',
        body: JSON.stringify(devForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setDevModalOpen(false);
      setDevForm({ deviceCode: '', name: '', location: '', directionMode: 'auto' });
      setRevealedKey({ code: json.device.deviceCode, key: json.deviceApiKey });
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Device registration failed.');
    }
  };

  const handleRotateKey = async (device: RfidDevice) => {
    const res = await authFetch(`/api/rfid/devices/${device.id}/rotate-key`, { method: 'POST' });
    const json = await res.json();
    if (res.ok) {
      setRevealedKey({ code: device.deviceCode, key: json.deviceApiKey });
      loadAll();
    }
  };

  const handleToggleDevice = async (device: RfidDevice) => {
    const nextStatus = device.status === 'active' ? 'revoked' : 'active';
    const res = await authFetch(`/api/rfid/devices/${device.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    if (res.ok) {
      pushToast('info', `Device ${device.deviceCode} marked ${nextStatus}.`);
      loadAll();
    }
  };

  const handleSimulateTap = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/rfid/simulator/tap', {
        method: 'POST',
        body: JSON.stringify(simForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `${json.status}: ${json.message}`);
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Simulation failed.');
    }
  };

  const handleRegisterCard = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await authFetch('/api/rfid/cards', {
        method: 'POST',
        body: JSON.stringify({
          cardUid: cardForm.cardUid,
          studentId: cardForm.studentId || undefined,
          notes: cardForm.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `RFID Card ${json.card.cardUid} registered.`);
      setCardForm({ cardUid: '', studentId: '', notes: '' });
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Card registration failed.');
    }
  };

  const handleReplaceLostCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceCardModal) return;
    try {
      const res = await authFetch(`/api/rfid/cards/${replaceCardModal.id}/replace-lost`, {
        method: 'POST',
        body: JSON.stringify(replaceForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', `Replaced lost card with ${json.card.cardUid}.`);
      setReplaceCardModal(null);
      setReplaceForm({ newCardUid: '', reason: 'Lost card replaced' });
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Card replacement failed.');
    }
  };

  const handleToggleCardStatus = async (card: RfidCardRow) => {
    const nextStatus = card.status === 'active' ? 'inactive' : 'active';
    const res = await authFetch(`/api/rfid/cards/${card.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus, reason: `Marked ${nextStatus} by administrator` }),
    });
    if (res.ok) {
      pushToast('info', `Card ${card.cardUid} marked ${nextStatus}.`);
      loadAll();
    } else {
      pushToast('error', 'Failed to update card status.');
    }
  };

  const handleReassignCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignCardModal) return;
    const res = await authFetch(`/api/rfid/cards/${reassignCardModal.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'active',
        studentId: reassignForm.studentId ? Number(reassignForm.studentId) : null,
        reason: reassignForm.reason,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      pushToast('success', `Card ${json.card.cardUid} assignment updated.`);
      setReassignCardModal(null);
      loadAll();
    } else {
      pushToast('error', json.error || 'Card reassignment failed.');
    }
  };

  const handleManualCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctModal) return;
    try {
      const res = await authFetch('/api/rfid/attendance/manual-correct', {
        method: 'POST',
        body: JSON.stringify({
          studentId: correctModal.studentId,
          attendanceDate: correctModal.attendanceDate,
          status: correctForm.status,
          reason: correctForm.reason,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', 'Attendance corrected with audit log.');
      setCorrectModal(null);
      setCorrectForm({ status: 'present', reason: '' });
      loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Correction failed.');
    }
  };

  if (loading && devices.length === 0) return <LoadingRows rows={6} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
          {(
            [
              ['devices', `Hardware & Gate Scans (${devices.length})`],
              ['cards', `RFID Cards (${cards.length})`],
              ['logs', `Daily Attendance (${logs.length})`],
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

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedBlob('/api/rfid/esp32-firmware', 'ris_esp32_rfid_reader.ino').catch((e) =>
                    pushToast('error', e.message)
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
              >
                <Download className="h-3.5 w-3.5" />
                ESP32 Firmware (.ino)
              </button>
              <button
                type="button"
                onClick={() => setDevModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2347] px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Register Reader
              </button>
            </>
          )}
          <button
            type="button"
            onClick={loadAll}
            className="rounded-lg border border-slate-300 bg-white p-1.5 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
            aria-label="Refresh RFID data"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {subtab === 'devices' && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            {devices.map((d) => (
              <Card
                key={d.id}
                title={`${d.name} (${d.deviceCode})`}
                subtitle={`${d.location} · Mode: ${d.directionMode} · Firmware v${d.firmwareVersion}`}
                action={<StatusText status={d.status === 'active' ? d.onlineStatus : 'revoked'} />}
              >
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-2 text-slate-600 dark:text-slate-300">
                    <div>Key Prefix: <span className="font-mono font-semibold">{d.apiKeyPrefix}...</span></div>
                    <div>Last Batch Sync: <span className="font-mono">{d.lastSyncCount} events</span></div>
                    <div>Last Heartbeat: {d.lastHeartbeatAt ? new Date(d.lastHeartbeatAt).toLocaleString() : 'Never'}</div>
                    <div>Last Tap: {d.lastScanAt ? new Date(d.lastScanAt).toLocaleString() : 'Never'}</div>
                  </div>
                  {isAdmin && (
                    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleRotateKey(d)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700"
                      >
                        <KeyRound className="h-3 w-3" />
                        Rotate API Key
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleDevice(d)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700"
                      >
                        <ShieldAlert className="h-3 w-3" />
                        {d.status === 'active' ? 'Revoke Device' : 'Reactivate'}
                      </button>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>

          {isAdmin && school?.demoMode && (
            <Card
              title="Development RFID Tap Simulator (Demo Mode Only)"
              subtitle="Tests 120s duplicate-tap cooldown, entry/exit pairing, late-arrival rules, and parent notifications"
            >
              <form onSubmit={handleSimulateTap} className="grid gap-3 sm:grid-cols-4">
                <select
                  value={simForm.deviceCode}
                  onChange={(e) => setSimForm({ ...simForm, deviceCode: e.target.value })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {devices.filter((d) => d.status === 'active').map((d) => (
                    <option key={d.id} value={d.deviceCode}>{d.deviceCode} ({d.location})</option>
                  ))}
                </select>
                <input
                  required
                  value={simForm.cardUid}
                  onChange={(e) => setSimForm({ ...simForm, cardUid: e.target.value })}
                  placeholder="Card UID (e.g. A1B2C3D4)"
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  value={simForm.eventType}
                  onChange={(e) => setSimForm({ ...simForm, eventType: e.target.value as 'entry' | 'exit' })}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="entry">Gate Entry</option>
                  <option value="exit">Gate Exit</option>
                </select>
                <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#c6922c] px-4 py-2 text-xs font-bold text-[#0f2347] hover:brightness-95">
                  <Radio className="h-3.5 w-3.5" />
                  Simulate Card Tap
                </button>
              </form>
            </Card>
          )}

          <Card title="Recent Gate RFID Scan Events">
            {recentEvents.length === 0 ? (
              <EmptyState title="No RFID scan events recorded yet" description="Hardware taps or simulated scans will appear here in real time." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Time</th>
                      <th className="py-2 pr-3">Device</th>
                      <th className="py-2 pr-3">Card UID</th>
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3">Event</th>
                      <th className="py-2">Sync Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {recentEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="py-2 pr-3 font-mono text-[11px]">{new Date(ev.eventTimestamp).toLocaleString()}</td>
                        <td className="py-2 pr-3">{ev.deviceCode}</td>
                        <td className="py-2 pr-3 font-mono">{ev.cardUid}</td>
                        <td className="py-2 pr-3">{ev.studentName ? `${ev.studentName} (${ev.admissionNumber})` : 'Unlinked'}</td>
                        <td className="py-2 pr-3 uppercase">{ev.eventType}</td>
                        <td className="py-2">
                          <StatusText status={ev.syncStatus} />
                          {ev.errorMessage && <span className="ml-2 text-[11px] text-red-600">{ev.errorMessage}</span>}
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

      {subtab === 'cards' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card title="Enrol & Assign RFID Card" className="lg:col-span-4">
            {!isAdmin ? (
              <p className="text-xs text-slate-500">Administrator access required to assign cards.</p>
            ) : (
              <form onSubmit={handleRegisterCard} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium">Card UID (Hex) *</label>
                  <input required value={cardForm.cardUid} onChange={(e) => setCardForm({ ...cardForm, cardUid: e.target.value })} placeholder="e.g. F4A9C102" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950" />
                </div>
                <div>
                  <label className="block text-xs font-medium">Assign to Student</label>
                  <select value={cardForm.studentId} onChange={(e) => setCardForm({ ...cardForm, studentId: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
                    <option value="">Unassigned Inventory</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium">Notes</label>
                  <input value={cardForm.notes} onChange={(e) => setCardForm({ ...cardForm, notes: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
                </div>
                <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">
                  Save RFID Card
                </button>
              </form>
            )}
          </Card>

          <Card title="Registered RFID Cards & Lost Replacement History" className="lg:col-span-8">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Card UID</th>
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Class</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cards.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 pr-3 font-mono font-semibold">{c.cardUid}</td>
                      <td className="py-2 pr-3">{c.studentName ? `${c.studentName} (${c.admissionNumber})` : 'Inventory'}</td>
                      <td className="py-2 pr-3">{c.className ? `${c.className}-${c.sectionName}` : '—'}</td>
                      <td className="py-2 pr-3"><StatusText status={c.status} /></td>
                      <td className="py-2 text-right space-x-2">
                        {isAdmin && (c.status === 'active' || c.status === 'inactive') && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleCardStatus(c)}
                              className="text-xs font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                            >
                              {c.status === 'active' ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReassignCardModal(c);
                                setReassignForm({ studentId: c.studentId ? String(c.studentId) : '', reason: 'Card reassigned' });
                              }}
                              className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-300"
                            >
                              Reassign
                            </button>
                          </>
                        )}
                        {isAdmin && c.status === 'active' && c.studentId && (
                          <button
                            type="button"
                            onClick={() => setReplaceCardModal(c)}
                            className="text-xs font-medium text-amber-700 hover:underline dark:text-amber-400"
                          >
                            Replace Lost
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {cardHistory.length > 0 && (
              <div className="mt-5 border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-500 uppercase">Assignment Audit History</div>
                <div className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {cardHistory.slice(0, 6).map((h) => (
                    <div key={h.id}>
                      <span className="font-mono">{formatDateShort(h.createdAt)}</span> · <strong className="uppercase">{h.action}</strong> · {h.studentName || 'Inventory'} — {h.reason}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {subtab === 'logs' && (
        <Card
          title="Daily Attendance Register"
          subtitle="RFID gate entries paired with teacher manual records and audited corrections"
          action={
            <div className="flex flex-wrap gap-2">
              <input type="date" value={logDate} onChange={(e) => setLogDate(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950" />
              <select value={logClassId} onChange={(e) => setLogClassId(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950">
                <option value="">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          }
        >
          {logs.length === 0 ? (
            <EmptyState title="No attendance records for selected date" description="Run an RFID tap or mark class attendance from the Teacher Portal." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Adm No.</th>
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Class</th>
                    <th className="py-2 pr-3">Source</th>
                    <th className="py-2 pr-3">Entry / Exit</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Correction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logs.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-mono">{r.admissionNumber}</td>
                      <td className="py-2 pr-3 font-semibold">{r.studentName}</td>
                      <td className="py-2 pr-3">{r.className} - {r.sectionName}</td>
                      <td className="py-2 pr-3 uppercase">{r.source}</td>
                      <td className="py-2 pr-3 font-mono">{r.entryTime || '—'} / {r.exitTime || '—'}</td>
                      <td className="py-2 pr-3">
                        <StatusText status={r.status} />
                        {r.correctionReason && <div className="text-[11px] text-slate-500">{r.correctionReason}</div>}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setCorrectModal(r);
                            setCorrectForm({ status: r.status, reason: '' });
                          }}
                          className="text-xs font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                        >
                          Correct
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Register Device Modal */}
      <Modal open={devModalOpen} onClose={() => setDevModalOpen(false)} title="Register ESP32 RFID Reader/Writer">
        <form onSubmit={handleRegisterDevice} className="space-y-3">
          <input required value={devForm.deviceCode} onChange={(e) => setDevForm({ ...devForm, deviceCode: e.target.value })} placeholder="Device Code (e.g. RIS-GATE-03)" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950" />
          <input required value={devForm.name} onChange={(e) => setDevForm({ ...devForm, name: e.target.value })} placeholder="Device Name" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
          <input required value={devForm.location} onChange={(e) => setDevForm({ ...devForm, location: e.target.value })} placeholder="Campus Gate / Desk Location" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
          <select value={devForm.directionMode} onChange={(e) => setDevForm({ ...devForm, directionMode: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
            <option value="auto">Auto Entry/Exit</option>
            <option value="entry">Entry Gate Only</option>
            <option value="exit">Exit Gate Only</option>
          </select>
          <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">Generate Key & Register</button>
        </form>
      </Modal>

      {/* One-Time Device Key Modal */}
      <Modal open={Boolean(revealedKey)} onClose={() => setRevealedKey(null)} title="Device API Key Provisioned" subtitle={revealedKey?.code}>
        {revealedKey && (
          <div className="space-y-3 text-xs">
            <p className="text-amber-800 dark:text-amber-300">
              Copy this key into your ESP32 firmware configuration now. Only its SHA-256 hash is stored on the server.
            </p>
            <div className="break-all rounded-lg border border-slate-200 bg-slate-100 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950">
              {revealedKey.key}
            </div>
            <button type="button" onClick={() => setRevealedKey(null)} className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">
              I Have Stored This Key
            </button>
          </div>
        )}
      </Modal>

      {/* Replace Lost Card Modal */}
      <Modal open={Boolean(replaceCardModal)} onClose={() => setReplaceCardModal(null)} title="Replace Lost RFID Card" subtitle={replaceCardModal ? `${replaceCardModal.studentName} · Old UID: ${replaceCardModal.cardUid}` : ''}>
        <form onSubmit={handleReplaceLostCard} className="space-y-3">
          <input required value={replaceForm.newCardUid} onChange={(e) => setReplaceForm({ ...replaceForm, newCardUid: e.target.value })} placeholder="New Card UID (Hex)" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950" />
          <input required value={replaceForm.reason} onChange={(e) => setReplaceForm({ ...replaceForm, reason: e.target.value })} placeholder="Reason" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
          <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">Deactivate Old & Assign New Card</button>
        </form>
      </Modal>

      {/* Reassign RFID Card Modal */}
      <Modal open={Boolean(reassignCardModal)} onClose={() => setReassignCardModal(null)} title="Reassign RFID Card" subtitle={reassignCardModal?.cardUid}>
        <form onSubmit={handleReassignCard} className="space-y-3 text-xs">
          <select value={reassignForm.studentId} onChange={(e) => setReassignForm({ ...reassignForm, studentId: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-950">
            <option value="">Return to Unassigned Inventory</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
            ))}
          </select>
          <input required value={reassignForm.reason} onChange={(e) => setReassignForm({ ...reassignForm, reason: e.target.value })} placeholder="Reason" className="w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-700 dark:bg-slate-950" />
          <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 font-semibold text-white">Update Card Assignment</button>
        </form>
      </Modal>

      {/* Manual Attendance Correction Modal */}
      <Modal open={Boolean(correctModal)} onClose={() => setCorrectModal(null)} title="Audited Attendance Correction" subtitle={correctModal ? `${correctModal.studentName} · ${correctModal.attendanceDate}` : ''}>
        <form onSubmit={handleManualCorrection} className="space-y-3">
          <select value={correctForm.status} onChange={(e) => setCorrectForm({ ...correctForm, status: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950">
            <option value="present">Present</option>
            <option value="late">Late</option>
            <option value="absent">Absent</option>
            <option value="excused">Excused</option>
          </select>
          <input required minLength={4} value={correctForm.reason} onChange={(e) => setCorrectForm({ ...correctForm, reason: e.target.value })} placeholder="Correction reason (stored in audit log)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950" />
          <button type="submit" className="w-full rounded-lg bg-[#0f2347] py-2 text-xs font-semibold text-white">Save Correction</button>
        </form>
      </Modal>
    </div>
  );
}
