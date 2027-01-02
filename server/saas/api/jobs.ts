import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { Job, PrismaClient } from '../.prisma/client/client';
import { id } from '../membership/store';
import type { ActiveContext } from './context';
import { authorized, record, requester, workerScope } from './job-scope';
import type { PermitProcessing, Resource, Tx } from './job-scope';

const operationId = z.string().trim().min(1).max(128);
const analysis = z.strictObject({
  kind: z.enum(['STUDENT_ANALYSIS', 'PROF_ORIENTATION_ENRICHMENT']),
  operationId,
  attemptId: id,
});
const task = z.union([
  analysis,
  z.strictObject({ kind: z.literal('ATTEMPT_PDF'), operationId, attemptId: id }),
  z.strictObject({
    kind: z.literal('LINK_XLSX'),
    operationId,
    linkId: id,
    summaryOnly: z.boolean().optional(),
  }),
  z.strictObject({ kind: z.literal('TEST_GENERATION'), operationId, topicId: id }),
]);
const reference = z.strictObject({ tenantId: id, jobId: id, operationId });
type Ref = z.infer<typeof reference>;
type Handler<Input, Output> = {
  kind: Job['kind'];
  prepare: (tx: Tx, job: Readonly<Job>) => Promise<Input>;
  execute: (input: Input, operation: Readonly<Ref>) => Promise<Output>;
  save?: (tx: Tx, job: Readonly<Job>, output: Output) => Promise<void>;
};

function ref(job: Job): Ref {
  return { tenantId: job.tenantId, jobId: job.id, operationId: job.operationId };
}

async function locate(tx: Tx, { tenantId, jobId: id, operationId }: Ref) {
  const job = await tx.job.findUnique({
    where: { tenantId_id_operationId: { tenantId, id, operationId } },
  });
  if (!job) throw new NotFoundException();
  return job;
}

async function persist<Output>(
  tx: Tx,
  job: Job,
  output: Output,
  save?: Handler<unknown, Output>['save'],
) {
  if (job.kind === 'ATTEMPT_PDF' || job.kind === 'LINK_XLSX') {
    if (!(output instanceof Uint8Array) || !output.byteLength)
      throw new TypeError('Expected an export');
    await tx.tenantFile.create({
      data: {
        tenantId: job.tenantId,
        jobId: job.id,
        storageKey: randomUUID(),
        kind: job.kind === 'ATTEMPT_PDF' ? 'PDF' : 'XLSX',
        content: Buffer.from(output),
        expiresAt: new Date(Date.now() + 24 * 3600000),
      },
    });
  } else {
    if (!save) throw new TypeError('Missing persistence handler');
    await save(tx, job, output);
  }
}

// Internal server boundary. Queue messages are references only and carry no authority.
export class Jobs {
  constructor(
    private readonly db: PrismaClient,
    private readonly permit: PermitProcessing = async () => false,
  ) {}

  private transaction<T>(tenantId: number, apply: (tx: Tx) => Promise<T>) {
    return this.db.$transaction(
      async (tx) => {
        await workerScope(tx, id.parse(tenantId));
        return apply(tx);
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  enqueue(ctx: ActiveContext, input: z.input<typeof task>) {
    return this.create(ctx.tx, ctx.tenantId, ctx.member.id, task.parse(input));
  }

  automatic(tenantId: number, input: z.input<typeof analysis>) {
    return this.transaction(tenantId, (tx) =>
      this.create(tx, tenantId, null, analysis.parse(input)),
    );
  }

  private async create(
    tx: Tx,
    tenantId: number,
    requestedByMembershipId: number | null,
    input: z.infer<typeof task>,
  ) {
    const data: Resource = {
      tenantId,
      requestedByMembershipId,
      summaryOnly: false,
      attemptId: null,
      topicId: null,
      linkId: null,
      ...input,
    };
    if (!(await authorized(tx, data, await requester(tx, data), this.permit)))
      throw new ForbiddenException();
    const existing = await tx.job.findUnique({
      where: { tenantId_operationId: { tenantId, operationId: input.operationId } },
    });
    if (existing) {
      if (
        Object.keys(data).some(
          (key) => existing[key as keyof Resource] !== data[key as keyof Resource],
        )
      )
        throw new ConflictException();
      return ref(existing);
    }
    const job = await tx.job.create({ data });
    await record(tx, job, 'QUEUED');
    return ref(job);
  }

  // Trusted dispatcher only. A running claim requires reconciliation, never automatic replay.
  pending(tenantId: number, afterId = 0) {
    return this.transaction(tenantId, async (tx) => {
      const jobs = await tx.job.findMany({
        where: { tenantId, id: { gt: afterId }, status: { in: ['QUEUED', 'RUNNING', 'FAILED'] } },
        orderBy: { id: 'asc' },
        take: 100,
      });
      return jobs.map((job) => ({
        ref: ref(job),
        kind: job.kind,
        status: job.status,
        claimedBy: job.claimedBy,
      }));
    });
  }

  // Resolve an interrupted run explicitly only after reconciling its external outcome.
  async retry(input: Ref, interruptedClaim?: string) {
    const key = reference.parse(input);
    return this.transaction(key.tenantId, async (tx) => {
      const job = await locate(tx, key);
      if (
        interruptedClaim === undefined
          ? job.status !== 'FAILED'
          : job.status !== 'RUNNING' || job.claimedBy !== interruptedClaim
      )
        throw new ConflictException();
      if (!(await authorized(tx, job, await requester(tx, job), this.permit)))
        throw new ForbiddenException();
      await tx.job.update({
        where: { tenantId_id: { tenantId: job.tenantId, id: job.id } },
        data: { status: 'QUEUED', claimedBy: null },
      });
      await record(tx, job, 'RETRIED');
    });
  }

  async run<Input, Output>(input: Ref, handler: Handler<Input, Output>) {
    const key = Object.freeze(reference.parse(input));
    const { tenantId, jobId: id } = key;
    const where = { tenantId_id: { tenantId, id } };
    const claimedBy = randomUUID();
    const claim = await this.transaction(tenantId, async (tx) => {
      const job = await locate(tx, key);
      if (handler.kind !== job.kind) throw new ConflictException();
      if (job.status !== 'QUEUED') return 'SKIPPED' as const;
      if (!(await authorized(tx, job, await requester(tx, job), this.permit))) {
        await tx.job.update({ where, data: { status: 'CANCELLED' } });
        await record(tx, job, 'CANCELLED');
        return 'CANCELLED' as const;
      }
      const current = await tx.job.update({ where, data: { status: 'RUNNING', claimedBy } });
      await record(tx, current, 'RUNNING');
      return { job: current, payload: await handler.prepare(tx, Object.freeze(current)) };
    });
    if (typeof claim === 'string') return claim;
    // No connection or transaction is held across rendering or provider I/O.
    const finish = (status: 'COMPLETED' | 'FAILED', output?: Output) =>
      this.transaction(tenantId, async (tx) => {
        const job = await locate(tx, key);
        if (job.status !== 'RUNNING' || job.claimedBy !== claimedBy) return 'SKIPPED';
        const same =
          job.kind === claim.job.kind &&
          job.attemptId === claim.job.attemptId &&
          job.topicId === claim.job.topicId &&
          job.linkId === claim.job.linkId &&
          job.summaryOnly === claim.job.summaryOnly &&
          job.requestedByMembershipId === claim.job.requestedByMembershipId;
        const result =
          same && (await authorized(tx, job, await requester(tx, job), this.permit))
            ? status
            : 'CANCELLED';
        if (result === 'COMPLETED') await persist(tx, job, output as Output, handler.save);
        await tx.job.update({ where, data: { status: result, claimedBy: null } });
        await record(tx, job, result);
        return result;
      });
    try {
      const output = await handler.execute(claim.payload, key);
      return await finish('COMPLETED', output);
    } catch {
      // Never include provider messages, payloads, or tokens in the audit log.
      return finish('FAILED');
    }
  }
}
