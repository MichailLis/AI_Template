import type { Job } from '../.prisma/client/client';
import { allows } from '../membership/access';
import type { Member } from '../membership/types';

export function mayRun(
  member: Member,
  job: Pick<Job, 'kind' | 'topicId' | 'linkId' | 'summaryOnly'>,
  attemptLinkId?: number,
): boolean {
  switch (job.kind) {
    case 'ATTEMPT_PDF':
      return attemptLinkId != null && allows(member, 'EXPORT_RESULTS', { linkId: attemptLinkId });
    case 'LINK_XLSX':
      return (
        job.linkId != null &&
        allows(member, job.summaryOnly ? 'EXPORT_SUMMARY' : 'EXPORT_RESULTS', {
          linkId: job.linkId,
        })
      );
    case 'STUDENT_ANALYSIS':
    case 'PROF_ORIENTATION_ENRICHMENT':
      return attemptLinkId != null && allows(member, 'RETRY_ANALYSIS', { linkId: attemptLinkId });
    case 'TEST_GENERATION':
      return job.topicId != null && allows(member, 'EDIT_TESTS', { topicId: job.topicId });
    default:
      return false;
  }
}
