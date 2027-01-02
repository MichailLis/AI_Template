import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { TestQuestionType, TestStudentAttemptStatus } from '../../.prisma/client/enums';
import { id } from '../../membership/store';

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\0]+$/);
const access = z.strictObject({ token: text(512) });
const write = access.extend({ revision: id });
export const answer = z.strictObject({
  questionKey: text(100),
  text: text(10000).optional(),
  choices: z.array(text(100)).min(1).optional(),
  number: z.int32().optional(),
});
export type Answer = z.infer<typeof answer>;

export class StudentAccessDto extends createZodDto(access) {}
export class StartStudentDto extends createZodDto(
  z.strictObject({
    consentAccepted: z.literal(true),
    consentVersion: text(100),
    studentName: text(200),
    studentLastInitial: z
      .string()
      .trim()
      .length(1)
      .regex(/^\p{L}$/u),
    groupOrClass: text(120),
  }),
) {}
export class SaveStudentDto extends createZodDto(
  write.extend({ answers: z.array(answer).min(1) }),
) {}
export class FinishStudentDto extends createZodDto(write) {}

const entry = z.strictObject({ title: z.string(), versionNumber: id });
export class StudentConsentDto extends createZodDto(
  entry.extend({
    consentVersion: z.string(),
    consentText: z.string(),
  }),
) {}
const progress = entry.extend({ status: z.enum(TestStudentAttemptStatus), revision: id });
const question = z.strictObject({
  key: z.string(),
  type: z.enum(TestQuestionType),
  title: z.string(),
  required: z.boolean(),
  options: z.array(z.strictObject({ key: z.string(), label: z.string() })),
  min: z.int32().optional(),
  max: z.int32().optional(),
  step: id.optional(),
  maxChoices: id.optional(),
});
const session = progress.extend({
  consentVersion: z.string(),
  questions: z.array(question),
  answers: z.array(answer),
});
export class StudentProgressDto extends createZodDto(progress) {}
export class StudentSessionDto extends createZodDto(session) {}
export class StudentStartedDto extends createZodDto(session.extend({ token: z.string() })) {}
