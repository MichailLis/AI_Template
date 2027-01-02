import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { digest } from '../context';
import { answer } from './dto';
import type { StartStudentDto, FinishStudentDto, SaveStudentDto } from './dto';
import { attemptWhere } from './context';
import type { StudentContext } from './context';
import { answerRows, presentQuestion, questionSelection } from './questions';

async function consentSnapshot({ tenantId, tx, link }: StudentContext) {
  // C2 creates only EDUCATION links. Other profile contracts need their own consent.
  if (link.entryProfileMode !== 'EDUCATION') throw new ConflictException();
  const operator = await tx.educationOrganization.findUniqueOrThrow({
    where: { tenantId },
    select: {
      name: true,
      fullName: true,
      inn: true,
      ogrn: true,
      legalAddress: true,
      email: true,
      phone: true,
      privacyPolicyUrl: true,
      consentDocumentUrl: true,
      groupValidationMode: true,
    },
  });
  const { groupValidationMode, ...operatorSnapshot } = operator;
  if (groupValidationMode === 'STRICT') throw new ConflictException();
  const consentText = [
    `Согласен на обработку моих данных организацией «${operator.fullName ?? operator.name}» для проведения теста «${link.currentVersion.title}».`,
    'Организация сохранит имя, первую букву фамилии, группу или класс и ответы.',
    operator.privacyPolicyUrl,
    operator.consentDocumentUrl,
  ]
    .filter(Boolean)
    .join('\n');
  const consentVersion = digest(
    JSON.stringify([link.id, link.currentVersionId, operatorSnapshot, consentText]),
  );
  return { operatorSnapshot, consentText, consentVersion };
}

export async function consent(ctx: StudentContext) {
  const { consentText, consentVersion } = await consentSnapshot(ctx);
  return { ...ctx.link.currentVersion, consentText, consentVersion };
}

export async function start(ctx: StudentContext, input: StartStudentDto) {
  const { tenantId, tx, link, now } = ctx;
  const { operatorSnapshot, consentText, consentVersion } = await consentSnapshot(ctx);
  if (input.consentVersion !== consentVersion) throw new ConflictException();
  const { studentName, studentLastInitial, groupOrClass } = input;
  const identity = [studentName, studentLastInitial, groupOrClass].map((s) =>
    s.normalize().toLowerCase(),
  );
  const studentKeyHash = digest(JSON.stringify([tenantId, link.id, ...identity]));
  const scope = { tenantId, linkId: link.id, studentKeyHash };
  const { _max } = await tx.testStudentAttempt.aggregate({
    where: scope,
    _max: { attemptNumber: true },
  });
  const attemptNumber = (_max.attemptNumber ?? 0) + 1;
  if (attemptNumber > link.maxAttemptsPerStudent) throw new ConflictException();

  const token = randomBytes(32).toString('hex');
  await tx.testStudentAttempt.create({
    data: {
      ...scope,
      attemptNumber,
      topicId: link.topicId,
      versionId: link.currentVersionId,
      resumeToken: token,
      studentName,
      studentLastInitial,
      groupOrClass,
      operatorSnapshot,
      consentAcceptedAt: now,
      consentVersion,
      consentTextSnapshot: consentText,
      startedAt: now,
      expiresAt:
        link.timeLimitMinutes === null
          ? null
          : new Date(now.getTime() + link.timeLimitMinutes * 60000),
    },
    select: { id: true },
  });
  return { token, ...(await readSession(ctx, token)) };
}

async function readSession(ctx: StudentContext, token: string) {
  const row = await ctx.tx.testStudentAttempt.findFirstOrThrow({
    where: attemptWhere(ctx, token),
    select: {
      revision: true,
      consentVersion: true,
      status: true,
      version: { select: { title: true, versionNumber: true, questions: questionSelection } },
      answers: { orderBy: { question: { order: 'asc' } }, select: { answerPayload: true } },
    },
  });
  const { revision, consentVersion, status, version, answers } = row;
  return {
    revision,
    consentVersion,
    status,
    title: version.title,
    versionNumber: version.versionNumber,
    questions: version.questions.map(presentQuestion),
    answers: answers.map((a) => answer.parse(a.answerPayload)),
  };
}

export async function resume(ctx: StudentContext, token: string) {
  if (!ctx.link.allowResume) throw new NotFoundException();
  return readSession(ctx, token);
}

export async function save(ctx: StudentContext, input: SaveStudentDto | FinishStudentDto) {
  const { tx, tenantId, now } = ctx;
  const { token, revision } = input;
  const where = attemptWhere(ctx, token);
  const attempt = await tx.testStudentAttempt.findFirstOrThrow({
    where,
    select: {
      id: true,
      status: true,
      revision: true,
      versionId: true,
      version: { select: { title: true, versionNumber: true, questions: questionSelection } },
    },
  });
  if (attempt.revision !== revision || attempt.status !== 'IN_PROGRESS')
    throw new ConflictException();
  const { id: attemptId, versionId, version } = attempt;
  const finishing = !('answers' in input);
  const { count } = await tx.testStudentAttempt.updateMany({
    where: { ...where, id: attemptId, revision, status: 'IN_PROGRESS' },
    data: {
      revision: { increment: 1 },
      ...(finishing && { status: 'COMPLETED', finishedAt: now }),
    },
  });
  if (count !== 1) throw new ConflictException();
  if (finishing) {
    const rows = await tx.testStudentAnswer.findMany({
      where: { tenantId, versionId, attemptId },
      select: { questionId: true },
    });
    const answered = new Set(rows.map((r) => r.questionId));
    if (version.questions.some((q) => q.required && !answered.has(q.id)))
      throw new BadRequestException();
  } else {
    for (const row of answerRows(version.questions, input.answers)) {
      if (!row.answerPayload) {
        await tx.testStudentAnswer.deleteMany({
          where: { tenantId, attemptId, versionId, questionId: row.questionId },
        });
        continue;
      }
      await tx.testStudentAnswer.upsert({
        where: {
          tenantId_attemptId_questionId: { tenantId, attemptId, questionId: row.questionId },
        },
        create: { tenantId, attemptId, versionId, ...row, answerPayload: row.answerPayload },
        update: { answerPayload: row.answerPayload },
      });
    }
  }
  return {
    title: version.title,
    versionNumber: version.versionNumber,
    status: finishing ? 'COMPLETED' : 'IN_PROGRESS',
    revision: revision + 1,
  };
}
