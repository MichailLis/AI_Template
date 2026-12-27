import { describe, expect, it } from 'vitest';

import { getAttemptProfileLines, getAttemptProfileText } from './attempt-profile';

import type { AttemptProfile } from './attempt-profile';

const profile: AttemptProfile = {
  entryProfileMode: 'EDUCATION_DEMOGRAPHIC',
  studentName: 'Ирина',
  studentLastInitial: 'Б',
  studentMiddleInitial: 'А',
  educationOrganization: 'Лицей',
  groupOrClass: '10Б',
  studentAge: 16,
  studentGender: 'FEMALE',
  studentResidence: 'Томск',
  studentEducationLevel: 'SECONDARY_GENERAL',
};

describe('attempt profile in the table and the detail dialog', () => {
  it('keeps the age next to the name only in the compact row', () => {
    expect(getAttemptProfileLines(profile)).toEqual({
      primary: 'Ирина, 16 лет',
      secondary: 'Б.А. • Лицей • 10Б • Женский • Томск • Среднее общее',
    });
    expect(getAttemptProfileText(profile)).toBe(
      'Ирина • Б.А. • Лицей • 10Б • Женский • 16 лет • Томск • Среднее общее',
    );
  });

  it('omits education details in demographic mode', () => {
    const attempt = { ...profile, entryProfileMode: 'DEMOGRAPHIC' as const };
    expect(getAttemptProfileLines(attempt)).toEqual({
      primary: 'Женский, 16 лет',
      secondary: 'Томск • Среднее общее',
    });
    expect(getAttemptProfileText(attempt)).toBe('Женский • 16 лет • Томск • Среднее общее');
  });

  it('omits incomplete initials and demographics in education mode', () => {
    const attempt = {
      ...profile,
      entryProfileMode: 'EDUCATION' as const,
      studentLastInitial: null,
    };
    expect(getAttemptProfileLines(attempt)).toEqual({ primary: 'Ирина', secondary: 'Лицей • 10Б' });
    expect(getAttemptProfileText(attempt)).toBe('Ирина • Лицей • 10Б');
  });

  it('keeps the anonymous identifier without adding demographic information', () => {
    const attempt = {
      ...profile,
      entryProfileMode: 'ANONYMOUS' as const,
      studentName: 'user abcd1234',
      studentLastInitial: null,
      studentMiddleInitial: null,
      educationOrganization: null,
      groupOrClass: null,
    };
    expect(getAttemptProfileLines(attempt)).toEqual({ primary: 'user abcd1234', secondary: '' });
    expect(getAttemptProfileText(attempt)).toBe('user abcd1234');
  });
});
