export interface TimetableRequirement {
  classId: number;
  sectionId: number;
  subjectId: number;
  subjectName: string;
  teacherEmployeeId: number;
  teacherName: string;
  periodsPerWeek: number;
  preferredRoomId?: number;
}

export interface TimetableSlot {
  dayOfWeek: string;
  periodId: number;
  isBreak: boolean;
}

export interface RoomCandidate {
  id: number;
  name: string;
  roomType: string;
}

export interface PlacedLesson {
  classId: number;
  sectionId: number;
  dayOfWeek: string;
  periodId: number;
  subjectId: number;
  teacherEmployeeId: number;
  roomId: number;
}

export interface TimetableSolverResult {
  success: boolean;
  schedule: PlacedLesson[];
  conflicts: string[];
}

export function detectTimetableConflicts(lessons: PlacedLesson[]): string[] {
  const conflicts: string[] = [];
  const teacherSlots = new Set<string>();
  const classSlots = new Set<string>();
  const roomSlots = new Set<string>();

  for (const lesson of lessons) {
    const tKey = `${lesson.teacherEmployeeId}:${lesson.dayOfWeek}:${lesson.periodId}`;
    if (teacherSlots.has(tKey)) {
      conflicts.push(`Teacher #${lesson.teacherEmployeeId} double-booked on ${lesson.dayOfWeek} period ${lesson.periodId}`);
    }
    teacherSlots.add(tKey);

    const cKey = `${lesson.classId}:${lesson.sectionId}:${lesson.dayOfWeek}:${lesson.periodId}`;
    if (classSlots.has(cKey)) {
      conflicts.push(`Class ${lesson.classId}-${lesson.sectionId} double-booked on ${lesson.dayOfWeek} period ${lesson.periodId}`);
    }
    classSlots.add(cKey);

    const rKey = `${lesson.roomId}:${lesson.dayOfWeek}:${lesson.periodId}`;
    if (roomSlots.has(rKey)) {
      conflicts.push(`Room #${lesson.roomId} double-booked on ${lesson.dayOfWeek} period ${lesson.periodId}`);
    }
    roomSlots.add(rKey);
  }

  return conflicts;
}

export function solveTimetable(params: {
  requirements: TimetableRequirement[];
  slots: TimetableSlot[];
  rooms: RoomCandidate[];
  teacherAvailability?: Record<number, Record<string, number[]>>;
}): TimetableSolverResult {
  const activeSlots = params.slots.filter((s) => !s.isBreak);
  const conflicts: string[] = [];

  if (activeSlots.length === 0) {
    return { success: false, schedule: [], conflicts: ['No non-break teaching periods are configured.'] };
  }
  if (params.rooms.length === 0) {
    return { success: false, schedule: [], conflicts: ['No classrooms or laboratories are configured.'] };
  }

  // Pre-validate total weekly periods per class-section and per teacher against available slots
  const classTotalPeriods: Record<string, number> = {};
  const teacherTotalPeriods: Record<number, { name: string; count: number }> = {};

  for (const req of params.requirements) {
    const cKey = `${req.classId}:${req.sectionId}`;
    classTotalPeriods[cKey] = (classTotalPeriods[cKey] || 0) + req.periodsPerWeek;
    if (!teacherTotalPeriods[req.teacherEmployeeId]) {
      teacherTotalPeriods[req.teacherEmployeeId] = { name: req.teacherName, count: 0 };
    }
    teacherTotalPeriods[req.teacherEmployeeId].count += req.periodsPerWeek;
  }

  for (const [cKey, total] of Object.entries(classTotalPeriods)) {
    if (total > activeSlots.length) {
      conflicts.push(
        `Class-Section ${cKey} requires ${total} periods/week, exceeding ${activeSlots.length} available teaching slots.`
      );
    }
  }

  for (const [teacherIdStr, info] of Object.entries(teacherTotalPeriods)) {
    const teacherId = Number(teacherIdStr);
    const avail = params.teacherAvailability?.[teacherId];
    let maxAvailSlots = activeSlots.length;
    if (avail && Object.keys(avail).length > 0) {
      maxAvailSlots = activeSlots.filter((s) => {
        const dayAvail = avail[s.dayOfWeek];
        return !dayAvail || dayAvail.includes(s.periodId);
      }).length;
    }
    if (info.count > maxAvailSlots) {
      conflicts.push(
        `Teacher ${info.name} is assigned ${info.count} periods/week, exceeding ${maxAvailSlots} available slots.`
      );
    }
  }

  if (conflicts.length > 0) {
    return { success: false, schedule: [], conflicts };
  }

  // Expand requirements into individual lesson units, sorted most-constrained first
  const units: TimetableRequirement[] = [];
  for (const req of params.requirements) {
    for (let i = 0; i < req.periodsPerWeek; i++) {
      units.push(req);
    }
  }
  units.sort((a, b) => b.periodsPerWeek - a.periodsPerWeek);

  const schedule: PlacedLesson[] = [];
  const usedTeacher = new Set<string>();
  const usedClass = new Set<string>();
  const usedRoom = new Set<string>();
  const subjectOnDay = new Map<string, number>();

  const isTeacherAvailable = (teacherId: number, day: string, periodId: number) => {
    const avail = params.teacherAvailability?.[teacherId];
    if (!avail || Object.keys(avail).length === 0) return true;
    const allowed = avail[day];
    if (!allowed) return true;
    return allowed.includes(periodId);
  };

  let iterations = 0;
  const MAX_ITERATIONS = 50000;

  function backtrack(idx: number): boolean {
    if (idx === units.length) return true;
    if (++iterations > MAX_ITERATIONS) return false;

    const unit = units[idx];
    // Order slots to spread subjects across different days first
    const orderedSlots = [...activeSlots].sort((a, b) => {
      const aDayCount = subjectOnDay.get(`${unit.classId}:${unit.sectionId}:${unit.subjectId}:${a.dayOfWeek}`) || 0;
      const bDayCount = subjectOnDay.get(`${unit.classId}:${unit.sectionId}:${unit.subjectId}:${b.dayOfWeek}`) || 0;
      return aDayCount - bDayCount;
    });

    for (const slot of orderedSlots) {
      if (!isTeacherAvailable(unit.teacherEmployeeId, slot.dayOfWeek, slot.periodId)) continue;
      const tKey = `${unit.teacherEmployeeId}:${slot.dayOfWeek}:${slot.periodId}`;
      const cKey = `${unit.classId}:${unit.sectionId}:${slot.dayOfWeek}:${slot.periodId}`;
      if (usedTeacher.has(tKey) || usedClass.has(cKey)) continue;

      const candidateRooms = unit.preferredRoomId
        ? [
            ...params.rooms.filter((r) => r.id === unit.preferredRoomId),
            ...params.rooms.filter((r) => r.id !== unit.preferredRoomId),
          ]
        : params.rooms;

      for (const room of candidateRooms) {
        const rKey = `${room.id}:${slot.dayOfWeek}:${slot.periodId}`;
        if (usedRoom.has(rKey)) continue;

        usedTeacher.add(tKey);
        usedClass.add(cKey);
        usedRoom.add(rKey);
        const sdKey = `${unit.classId}:${unit.sectionId}:${unit.subjectId}:${slot.dayOfWeek}`;
        subjectOnDay.set(sdKey, (subjectOnDay.get(sdKey) || 0) + 1);

        schedule.push({
          classId: unit.classId,
          sectionId: unit.sectionId,
          dayOfWeek: slot.dayOfWeek,
          periodId: slot.periodId,
          subjectId: unit.subjectId,
          teacherEmployeeId: unit.teacherEmployeeId,
          roomId: room.id,
        });

        if (backtrack(idx + 1)) return true;

        schedule.pop();
        usedTeacher.delete(tKey);
        usedClass.delete(cKey);
        usedRoom.delete(rKey);
        subjectOnDay.set(sdKey, (subjectOnDay.get(sdKey) || 1) - 1);
      }
    }

    return false;
  }

  const solved = backtrack(0);
  if (!solved) {
    return {
      success: false,
      schedule: [],
      conflicts: [
        'Constraint solver could not find a conflict-free timetable with current teacher availability, room count, and subject period assignments. Reduce concurrent subject loads or add rooms/slots.',
      ],
    };
  }

  return { success: true, schedule, conflicts: [] };
}
