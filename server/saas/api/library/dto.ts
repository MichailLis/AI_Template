import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { TestQuestionType } from '../../.prisma/client/enums';
import { id } from '../../membership/store';
import { CreateTopicDto, TopicDto } from '../resources/dto';

const key = z.string().min(1).max(100);
const text = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^(?=[^\0]*\S)[^\0]+$/);
const option = z.strictObject({ key, label: text });
const question = z.strictObject({
  key,
  type: z.enum(TestQuestionType),
  title: text,
  required: z.boolean(),
  options: z.array(option).max(64),
});
export class TemplateDto extends createZodDto(
  z.strictObject({ id, title: text, versionNumber: id }),
) {}
export class CopyTemplateDto extends createZodDto(
  CreateTopicDto.schema.pick({ slug: true }).extend({ templateVersionId: id }),
) {}
export class MoveLinkDto extends createZodDto(z.strictObject({ versionId: id })) {}
export class LibraryTopicDto extends createZodDto(
  TopicDto.schema.extend({
    draftRevision: z.int32().min(1).nullable(),
    publishedVersionNumber: z.int32().min(1).nullable(),
  }),
) {}
export class SaveDraftDto extends createZodDto(
  z.strictObject({
    revision: id,
    title: CreateTopicDto.schema.shape.title,
    questions: z
      .array(
        question.extend({
          key: key.optional(),
          options: z.array(option.partial({ key: true })).max(64),
        }),
      )
      .max(256),
  }),
) {}
export class DraftDto extends createZodDto(
  z.strictObject({
    topicId: id,
    versionId: id,
    versionNumber: id,
    revision: id,
    title: text,
    visual: z.boolean(),
    sourceTemplateVersionId: z.int32().min(1).nullable(),
    publishedVersionId: z.int32().min(1).nullable(),
    questions: z.array(question),
    issues: z.array(z.strictObject({ path: z.string(), reason: z.string() })),
  }),
) {}
