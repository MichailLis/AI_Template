import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Job, Prisma } from '../.prisma/client/client';
import type { Member } from '../membership/types';
import { snapshot } from '../membership/store';
import { mayRun } from './job-access';

export type Tx = Prisma.TransactionClient;
export type Resource = Pick<
  Job,
  | 'tenantId'
  | 'kind'
  | 'attemptId'
  | 'topicId'
  | 'linkId'
  | 'requestedByMembershipId'
  | 'summaryOnly'
  | 'operationId'
>;
export type PermitProcessing = (tx: Tx, job: Readonly<Resource>) => Promise<boolean>;

export async function workerScope(tx: Tx, tenantId: number) {
  const [row] = await tx.$queryRaw<{ role: string }[]>`SELECT current_user::text AS role,
 set_config('app.tenant_id',${String(tenantId)},true),set_config('app.user_id','',true)`;
  if (row.role !== 'saas_app') throw new ForbiddenException();
  // Same lock order as membership changes. Automatic jobs have no user identity.
  await tx.$queryRaw`SELECT * FROM public.membership_actor(true)`;
}

export async function requester(tx: Tx, job: Resource): Promise<Member | null> {
  const { tenantId, requestedByMembershipId: id } = job;
  if (id === null) return null;
  const row = await tx.tenantMembership.findUnique({ where: { tenantId_id: { tenantId, id } } });
  if (!row || row.revokedAt) return null;
  const [enabled] = await tx.$queryRaw<
    { active: boolean }[]
  >`SELECT public.enabled_member(${id}::integer) AS active`;
  return enabled.active ? snapshot(tx, tenantId, row) : null;
}

export async function authorized(
  tx: Tx,
  job: Resource,
  member: Member | null,
  permit: PermitProcessing,
) {
  const { tenantId, kind, attemptId, topicId, linkId } = job;
  if (
    !(await tx.tenant.findFirst({
      where: { id: tenantId, status: 'ACTIVE' },
      select: { id: true },
    }))
  )
    return false;
  let attemptLink: number | undefined;
  if (attemptId !== null) {
    const attempt = await tx.testStudentAttempt.findUnique({
      where: { tenantId_id: { tenantId, id: attemptId } },
      select: { linkId: true, status: true, anonymizedAt: true },
    });
    if (!attempt) throw new NotFoundException();
    if (attempt.status !== 'COMPLETED' || attempt.anonymizedAt) return false;
    attemptLink = attempt.linkId;
  } else if (topicId !== null) {
    const topic = await tx.testTopic.findUnique({
      where: { tenantId_id: { tenantId, id: topicId } },
      select: { archivedAt: true },
    });
    if (!topic) throw new NotFoundException();
    if (topic.archivedAt) return false;
  } else if (linkId !== null) {
    if (
      !(await tx.testPublicLink.findUnique({
        where: { tenantId_id: { tenantId, id: linkId } },
        select: { id: true },
      }))
    )
      throw new NotFoundException();
  } else throw new NotFoundException();

  if (job.requestedByMembershipId === null) {
    if (!attemptLink || (kind !== 'STUDENT_ANALYSIS' && kind !== 'PROF_ORIENTATION_ENRICHMENT'))
      return false;
  } else if (
    !member ||
    member.id !== job.requestedByMembershipId ||
    !mayRun(member, job, attemptLink)
  )
    return false;
  return kind === 'ATTEMPT_PDF' || kind === 'LINK_XLSX' || permit(tx, job);
}

export async function record(
  tx: Tx,
  job: Job,
  action:
    | 'QUEUED'
    | 'RUNNING'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'FAILED'
    | 'RETRIED'
    | 'DOWNLOADED'
    | 'DENIED',
) {
  const { tenantId, requestedByMembershipId: actorMembershipId } = job;
  await tx.tenantAuditEvent.create({
    data: {
      tenantId,
      actorMembershipId,
      action: 'JOB_' + action,
      entityType: 'job',
      entityId: String(job.id),
      changes: {
        kind: job.kind,
        summaryOnly: job.summaryOnly,
        resourceId: job.attemptId ?? job.topicId ?? job.linkId,
      },
    },
  });
}
