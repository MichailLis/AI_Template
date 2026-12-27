import { studentEducationLevelLabels, studentGenderLabels } from '@/shared/lib/public-test-labels';

import type { AdminPublicAttemptsListResponseDtoAttemptsItem } from '@/shared/api/model';

export type AttemptProfile = Pick<
  AdminPublicAttemptsListResponseDtoAttemptsItem,
  | 'entryProfileMode'
  | 'studentName'
  | 'studentLastInitial'
  | 'studentMiddleInitial'
  | 'educationOrganization'
  | 'groupOrClass'
  | 'studentGender'
  | 'studentAge'
  | 'studentResidence'
  | 'studentEducationLevel'
>;

export const getAttemptDescriptionName = (attempt: AttemptProfile) => {
  if (attempt.entryProfileMode === 'DEMOGRAPHIC') {
    return 'Демографическая анкета';
  }

  if (attempt.entryProfileMode === 'EDUCATION_DEMOGRAPHIC') {
    return attempt.studentName ?? 'Учебные данные + демографическая анкета';
  }

  return attempt.studentName ?? 'Анкета по учебным данным';
};

const joinParts = (parts: (string | null)[], separator = ' • ') =>
  parts.filter(Boolean).join(separator);

const getProfileParts = (attempt: AttemptProfile) => ({
  name: attempt.studentName,
  age: attempt.studentAge ? `${attempt.studentAge} лет` : null,
  gender: attempt.studentGender ? studentGenderLabels[attempt.studentGender] : null,
  residence: attempt.studentResidence,
  level: attempt.studentEducationLevel
    ? studentEducationLevelLabels[attempt.studentEducationLevel]
    : null,
  education: [
    attempt.studentLastInitial && attempt.studentMiddleInitial
      ? `${attempt.studentLastInitial}.${attempt.studentMiddleInitial}.`
      : null,
    attempt.educationOrganization,
    attempt.groupOrClass,
  ],
});

export const getAttemptProfileText = (attempt: AttemptProfile) => {
  const { name, age, gender, residence, level, education } = getProfileParts(attempt);
  const demographics = [gender, age, residence, level];
  if (attempt.entryProfileMode === 'DEMOGRAPHIC') return joinParts(demographics);
  if (attempt.entryProfileMode === 'EDUCATION_DEMOGRAPHIC') {
    return joinParts([name, ...education, ...demographics]);
  }
  return joinParts([name, ...education]);
};

export const getAttemptProfileLines = (attempt: AttemptProfile) => {
  const { name, age, gender, residence, level, education } = getProfileParts(attempt);
  if (attempt.entryProfileMode === 'DEMOGRAPHIC') {
    return { primary: joinParts([gender, age], ', '), secondary: joinParts([residence, level]) };
  }
  if (attempt.entryProfileMode === 'EDUCATION_DEMOGRAPHIC') {
    return {
      primary: joinParts([name, age], ', '),
      secondary: joinParts([...education, gender, residence, level]),
    };
  }
  return { primary: name, secondary: joinParts(education) };
};
