import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { TestQuestionType, TestStudentAttemptStatus } from '../../.prisma/client/enums';
import { id } from '../../membership/store';

const title = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .regex(/^[^\0]+$/);
const date = z.iso.datetime().nullable();
const question = z.strictObject({
  key: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[^\0]+$/),
  title,
  type: z.enum(TestQuestionType),
  required: z.boolean(),
});
const positiveId = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .pipe(z.coerce.number<string>().pipe(id));
export const resourceId = { transform: (raw: string) => positiveId.parse(raw) };

export class CreateTopicDto extends createZodDto(
  z.strictObject({
    slug: z
      .string()
      .max(100)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title,
  }),
) {}
export class RenameTopicDto extends createZodDto(z.strictObject({ revision: id, title })) {}
export class RevisionDto extends createZodDto(z.strictObject({ revision: id })) {}
export class CreateQuestionDto extends createZodDto(
  question.extend({ revision: id, required: z.boolean().optional() }),
) {}
export class UpdateQuestionDto extends createZodDto(
  z.strictObject({ revision: id, title, required: z.boolean().optional() }),
) {}
export class CreateLinkDto extends createZodDto(z.strictObject({ topicId: id })) {}
export class UpdateLinkDto extends createZodDto(z.strictObject({ isActive: z.boolean() })) {}
export class AttemptsQueryDto extends createZodDto(
  z.strictObject({ linkId: positiveId.optional() }),
) {}

export class RemovedDto extends createZodDto(z.strictObject({ id })) {}
export class TopicDto extends createZodDto(
  z.strictObject({
    id,
    slug: z.string(),
    title: z.string(),
    draftVersionId: z.int32().min(1).nullable(),
    publishedVersionId: z.int32().min(1).nullable(),
    archivedAt: date,
  }),
) {}
export class QuestionsDto extends createZodDto(
  z.strictObject({ revision: id, questions: z.array(question.extend({ id })) }),
) {}
export class LinkDto extends createZodDto(
  z.strictObject({
    id,
    topicId: id,
    currentVersionId: id,
    shortCode: z.string(),
    isActive: z.boolean(),
    archivedAt: date,
  }),
) {}
export class AttemptDto extends createZodDto(
  z.strictObject({
    id,
    topicId: id,
    linkId: id,
    versionId: id,
    attemptNumber: id,
    status: z.enum(TestStudentAttemptStatus),
    startedAt: z.iso.datetime(),
    finishedAt: date,
  }),
) {}
