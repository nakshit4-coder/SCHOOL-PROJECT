import { describe, expect, it } from 'vitest';
import { detectTimetableConflicts, solveTimetable } from '../src/server/domain/timetable.ts';

describe('Timetable Conflict Detection & Constraint Solver', () => {
  it('flags teacher, class, and room double-bookings accurately', () => {
    const conflicts = detectTimetableConflicts([
      {
        classId: 1,
        sectionId: 1,
        dayOfWeek: 'Mon',
        periodId: 1,
        subjectId: 10,
        teacherEmployeeId: 100,
        roomId: 5,
      },
      {
        classId: 2,
        sectionId: 2,
        dayOfWeek: 'Mon',
        periodId: 1,
        subjectId: 11,
        teacherEmployeeId: 100, // Teacher clash
        roomId: 5, // Room clash
      },
    ]);
    expect(conflicts).toHaveLength(2);
    expect(conflicts[0]).toContain('Teacher #100');
    expect(conflicts[1]).toContain('Room #5');
  });

  it('solves multi-class schedule respecting breaks and teacher availability with zero conflicts', () => {
    const result = solveTimetable({
      requirements: [
        { classId: 1, sectionId: 1, subjectId: 1, subjectName: 'Math', teacherEmployeeId: 10, teacherName: 'Ms. Rao', periodsPerWeek: 3 },
        { classId: 1, sectionId: 1, subjectId: 2, subjectName: 'Science', teacherEmployeeId: 11, teacherName: 'Mr. Sen', periodsPerWeek: 2 },
        { classId: 2, sectionId: 2, subjectId: 1, subjectName: 'Math', teacherEmployeeId: 10, teacherName: 'Ms. Rao', periodsPerWeek: 3 },
      ],
      slots: [
        { dayOfWeek: 'Mon', periodId: 1, isBreak: false },
        { dayOfWeek: 'Mon', periodId: 2, isBreak: true },
        { dayOfWeek: 'Mon', periodId: 3, isBreak: false },
        { dayOfWeek: 'Tue', periodId: 1, isBreak: false },
        { dayOfWeek: 'Tue', periodId: 3, isBreak: false },
        { dayOfWeek: 'Wed', periodId: 1, isBreak: false },
        { dayOfWeek: 'Wed', periodId: 3, isBreak: false },
      ],
      rooms: [
        { id: 1, name: 'Room 101', roomType: 'classroom' },
        { id: 2, name: 'Room 102', roomType: 'classroom' },
      ],
      teacherAvailability: {
        10: { Mon: [1, 3], Tue: [1, 3], Wed: [1, 3] },
      },
    });

    expect(result.success).toBe(true);
    expect(result.schedule).toHaveLength(8);
    expect(result.schedule.some((l) => l.periodId === 2)).toBe(false); // Never schedules during break
    expect(detectTimetableConflicts(result.schedule)).toHaveLength(0);
  });

  it('rejects impossible schedules with clear conflict diagnostics', () => {
    const result = solveTimetable({
      requirements: [
        { classId: 1, sectionId: 1, subjectId: 1, subjectName: 'Math', teacherEmployeeId: 10, teacherName: 'Ms. Rao', periodsPerWeek: 5 },
      ],
      slots: [
        { dayOfWeek: 'Mon', periodId: 1, isBreak: false },
        { dayOfWeek: 'Tue', periodId: 1, isBreak: false },
      ],
      rooms: [{ id: 1, name: 'Room 101', roomType: 'classroom' }],
    });

    expect(result.success).toBe(false);
    expect(result.conflicts.length).toBeGreaterThan(0);
  });
});
