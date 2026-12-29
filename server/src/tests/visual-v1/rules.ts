import { checkUnique } from './issues';
import type { VisualIssue } from './issues';
import { baseBounds, checkQuestions } from './questions';
import type { Condition, RetiredKeys, VisualV1 } from './schema';

function checkConditions(method: VisualV1, issues: VisualIssue[]) {
  const questions = new Map(method.questions.map((q) => [q.id, q]));
  const bounds = new Map<string, ReturnType<typeof baseBounds>>();
  let nodes = 0;
  function check(c: Condition, path: string, depth = 0) {
    if (++nodes > 2048) {
      if (nodes === 2049) issues.push({ path, reason: 'Разрешено не больше 2048 узлов условий' });
      return;
    }
    if ('all' in c || 'any' in c) {
      if (depth >= 8) {
        issues.push({ path, reason: 'Допустимо не больше 8 вложенных групп' });
        return;
      }
      const entries = 'all' in c ? c.all : c.any;
      const group = 'all' in c ? '.all' : '.any';
      entries.forEach((item, i) => check(item, path + group + '[' + i + ']', depth + 1));
      return;
    }
    if ('base' in c) {
      if (!Object.hasOwn(method.scales, c.base)) {
        issues.push({ path: path + '.base', reason: 'В версии нет такой шкалы' });
        return;
      }
      if (!bounds.has(c.base)) bounds.set(c.base, baseBounds(method, c.base));
      const range = bounds.get(c.base)!;
      if (
        c.value < range.min ||
        c.value > range.max ||
        (c.op === 'gt' && c.value === range.max) ||
        (c.op === 'lt' && c.value === range.min)
      )
        issues.push({
          path: path + '.value',
          reason: 'Условие вне достижимых границ базовой суммы',
        });
      return;
    }
    const q = questions.get(c.answer);
    if (!q) issues.push({ path: path + '.answer', reason: 'В версии нет такого вопроса' });
    else if (c.op === 'selected') {
      if (q.type === 'SLIDER')
        issues.push({ path: path + '.answer', reason: 'Нужен вопрос с вариантами' });
      else if (!q.options.some((o) => o.id === c.option))
        issues.push({ path: path + '.option', reason: 'У вопроса нет такого варианта' });
    } else if (q.type !== 'SLIDER')
      issues.push({ path: path + '.answer', reason: 'Числовое сравнение требует слайдера' });
    else if (
      c.value < q.min ||
      c.value > q.max ||
      (c.op === 'eq' && (c.value - q.min) % q.step !== 0) ||
      (c.op === 'gt' && c.value === q.max) ||
      (c.op === 'lt' && c.value === q.min)
    )
      issues.push({ path: path + '.value', reason: 'Условие недостижимо на слайдере' });
  }
  const chains = new Set<string>();
  checkUnique(
    method.bonuses.map((rule) => rule.id),
    'bonuses',
    issues,
    [],
    '.id',
  );
  method.bonuses.forEach((rule, index) => {
    const path = 'bonuses[' + index + ']';
    if (!Object.hasOwn(method.scales, rule.then.scale))
      issues.push({ path: path + '.then.scale', reason: 'В версии нет такой шкалы' });
    if (rule.chain) {
      const previous = method.bonuses[index - 1];
      const next = method.bonuses[index + 1];
      if (previous?.chain !== rule.chain && chains.has(rule.chain))
        issues.push({ path: path + '.chain', reason: 'Ветви цепочки должны идти подряд' });
      if ('otherwise' in rule && (previous?.chain !== rule.chain || next?.chain === rule.chain))
        issues.push({
          path: path + '.otherwise',
          reason: '«Иначе» завершает цепочку после условия',
        });
      chains.add(rule.chain);
    }
    if ('when' in rule) check(rule.when, path + '.when');
  });
}

export function validateReferences(method: VisualV1, retired: RetiredKeys): VisualIssue[] {
  const issues: VisualIssue[] = [];
  const checkScale = (key: string, path: string) => {
    if (!Object.hasOwn(method.scales, key))
      issues.push({ path, reason: 'В версии нет такой шкалы' });
  };
  const checkWhen = (when: { total: string; otherTotal: string }, path: string) => {
    checkScale(when.total, path + '.total');
    checkScale(when.otherTotal, path + '.otherTotal');
    if (when.total === when.otherTotal)
      issues.push({ path: path + '.otherTotal', reason: 'Нужно сравнить разные шкалы' });
  };
  for (const key of retired.scales ?? []) {
    if (Object.hasOwn(method.scales, key))
      issues.push({ path: 'scales.' + key, reason: 'Удалённый код нельзя использовать повторно' });
  }
  checkQuestions(method, retired, issues);
  checkConditions(method, issues);
  checkUnique(method.studentScales ?? [], 'studentScales', issues);
  method.studentScales?.forEach((id, i) => checkScale(id, 'studentScales[' + i + ']'));
  checkUnique(
    method.profiles.map((p) => p.id),
    'profiles',
    issues,
    [],
    '.id',
  );
  if (!('fallback' in method.profiles.at(-1)!))
    issues.push({ path: 'profiles', reason: 'Последняя карточка должна быть запасной' });
  method.profiles.forEach((profile, index) => {
    const path = 'profiles[' + index + ']';
    if ('when' in profile) checkWhen(profile.when, path + '.when');
    else if (index !== method.profiles.length - 1)
      issues.push({
        path: path + '.fallback',
        reason: 'Запасная карточка допускается только в конце',
      });
    profile.blocks?.forEach((block, i) => {
      const field = path + '.blocks[' + i + ']';
      if (block.when) checkWhen(block.when, field + '.when');
      if (block.type !== 'chart') return;
      checkUnique(block.scales, field + '.scales', issues);
      block.scales.forEach((id, j) => {
        const item = field + '.scales[' + j + ']';
        checkScale(id, item);
        if (block.audience === 'student' && !method.studentScales?.includes(id))
          issues.push({ path: item, reason: 'Шкала недоступна ученику' });
      });
    });
  });
  return issues;
}
