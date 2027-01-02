import { useMutation, useQuery } from '@tanstack/react-query';

import { publicConsent, publicStart } from '@/shared/api/saas-student';

import type { StartStudentDto, StudentStartedDto } from '@/shared/api/saas-student';
import type { FormEvent } from 'react';

export function useRegistration(code: string, onStart: (attempt: StudentStartedDto) => void) {
  const consent = useQuery({
    queryKey: ['student-consent', code],
    queryFn: ({ signal }) => publicConsent(code, { signal }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    networkMode: 'always',
  });
  const start = useMutation({
    mutationFn: (data: StartStudentDto) => publicStart(code, data),
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    onSuccess: onStart,
    onError: (error) => {
      if ('status' in error && error.status === 409) void consent.refetch();
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!data.has('consentAccepted') || !consent.data || start.isPending || consent.isFetching)
      return;
    start.mutate({
      studentName: String(data.get('studentName')).trim(),
      studentLastInitial: String(data.get('studentLastInitial')).trim(),
      groupOrClass: String(data.get('groupOrClass')).trim(),
      consentAccepted: true,
      consentVersion: consent.data.consentVersion,
    });
  }

  return {
    consent: consent.data,
    failed: consent.isError,
    refresh: () => void consent.refetch(),
    submit,
    pending: start.isPending || consent.isFetching,
    rejected: start.isError,
    changed: start.variables && start.variables.consentVersion !== consent.data?.consentVersion,
  };
}
