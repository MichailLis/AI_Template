import { useMutation } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { publicFinish, publicSave, publicSession } from '@/shared/api/saas-student';

import type { StudentStartedDto, StudentProgressDto } from '@/shared/api/saas-student';

export type Question = StudentStartedDto['questions'][number];
export type Answer = StudentStartedDto['answers'][number];
export type AttemptProps = {
  code: string;
  session: StudentStartedDto;
  onComplete: (result: StudentProgressDto) => void;
};

function answerMap(answers: Answer[]) {
  return new Map(answers.map((answer) => [answer.questionKey, answer]));
}

function answered(answer: Answer) {
  return Boolean(answer.text?.trim() || answer.choices?.length || answer.number !== undefined);
}

function sameAnswer(current?: Answer, previous?: Answer) {
  if (current === previous) return true;
  if (!current || !previous) return false;
  return (
    current.text?.trim() === previous.text?.trim() &&
    current.number === previous.number &&
    current.choices?.length === previous.choices?.length &&
    (current.choices ?? []).every((key, index) => previous.choices?.[index] === key)
  );
}

const options = { gcTime: 0, retry: false, networkMode: 'always' } as const;

export function useAttempt({ code, session, onComplete }: AttemptProps) {
  const { token, questions } = session;
  const [saved, setSaved] = useState(() => ({
    revision: session.revision,
    answers: answerMap(session.answers),
  }));
  const [draft, setDraft] = useState(saved.answers);
  const pending = useMemo(() => {
    const changes: Answer[] = [];
    for (const { key } of questions) {
      const current = draft.get(key);
      const previous = saved.answers.get(key);
      if (sameAnswer(current, previous)) continue;
      if (current && answered(current)) changes.push(current);
      else if (previous) changes.push({ questionKey: key });
    }
    return changes;
  }, [draft, questions, saved]);

  const {
    mutate,
    isPending: saving,
    isError: saveFailed,
    reset: resetSave,
  } = useMutation({
    ...options,
    mutationFn: (answers: Answer[]) =>
      publicSave(code, { token, revision: saved.revision, answers }),
    onSuccess: ({ revision }, answers) => {
      const confirmed = new Map(saved.answers);
      for (const answer of answers) {
        if (answered(answer)) confirmed.set(answer.questionKey, answer);
        else confirmed.delete(answer.questionKey);
      }
      setSaved({ revision, answers: confirmed });
    },
  });
  const finish = useMutation({
    ...options,
    mutationFn: () => publicFinish(code, { token, revision: saved.revision }),
    onSuccess: (result) => {
      if (result.status === 'COMPLETED') onComplete(result);
    },
  });

  // A response may be lost after a successful write. Re-read the same attempt before retrying.
  const recover = useMutation({
    ...options,
    mutationFn: () => publicSession(code, { token }),
    onSuccess: (latest) => {
      if (latest.status === 'COMPLETED') {
        const { status, title, versionNumber, revision } = latest;
        onComplete({ status, title, versionNumber, revision });
        return;
      }
      setSaved({ revision: latest.revision, answers: answerMap(latest.answers) });
      resetSave();
      finish.reset();
    },
  });

  const failed = saveFailed || finish.isError;
  const busy = saving || finish.isPending || recover.isPending;
  useEffect(() => {
    if (!pending.length || busy || failed) return;
    const timer = window.setTimeout(() => mutate(pending), 350);
    return () => window.clearTimeout(timer);
  }, [busy, failed, mutate, pending]);

  const complete = new Set([...draft.values()].filter(answered).map((a) => a.questionKey));
  const missing = questions.some((question) => question.required && !complete.has(question.key));
  const cleared = questions.some(
    (question) =>
      question.required && saved.answers.has(question.key) && !complete.has(question.key),
  );
  function change(answer: Answer) {
    setDraft((current) => new Map(current).set(answer.questionKey, answer));
  }

  return {
    draft,
    change,
    count: complete.size,
    complete,
    missing,
    cleared,
    saving: saving || pending.length > 0,
    disabled: finish.isPending || finish.isError || recover.isPending,
    checking: recover.isPending,
    failed,
    recover: recover.mutate,
    canFinish: !missing && !busy && !failed && pending.length === 0,
    finish: finish.mutate,
  };
}
