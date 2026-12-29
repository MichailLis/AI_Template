import type { z } from 'zod';

export type VisualIssue = { path: string; reason: string };

function child(path: string, key: PropertyKey): string {
  if (typeof key === 'number') return path + '[' + key + ']';
  const name = String(key);
  return /^[A-Za-z][A-Za-z0-9_-]*$/.test(name)
    ? (path ? path + '.' : '') + name
    : path + '[' + JSON.stringify(name) + ']';
}

// Вложенные union в Zod сообщают относительные пути по всем альтернативам.
// Сначала показываем ветвь, распознавшую больше полей.
export function describeIssues(issues: z.core.$ZodIssue[], parent = ''): VisualIssue[] {
  return issues.flatMap((issue): VisualIssue[] => {
    const path = issue.path.reduce<string>(child, parent);
    if (issue.code === 'invalid_union' && issue.errors.length) {
      const cost = (errors: z.core.$ZodIssue[]) =>
        errors.reduce((n, e) => n + (e.code === 'unrecognized_keys' ? e.keys.length * 5 : 1), 0);
      const nearest = issue.errors.reduce((a, b) => (cost(a) <= cost(b) ? a : b));
      return describeIssues(nearest, path);
    }
    if (issue.code === 'unrecognized_keys')
      return issue.keys.map((key) => ({
        path: child(path, key),
        reason: 'Поле или операция не разрешены',
      }));
    return [{ path: path || '$', reason: issue.message }];
  });
}

// Ограничиваем обход до рекурсивной схемы и сериализации. Входом служит декодированный JSON.
export function checkDocument(input: unknown): VisualIssue | undefined {
  let remaining = 100000;
  function visit(value: unknown, path: string, depth: number): VisualIssue | undefined {
    if (depth > 32) return { path, reason: 'Глубина документа превышает 32 уровня' };
    if (--remaining < 0) return { path, reason: 'Документ содержит больше 100000 значений' };
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      Number.isFinite(value)
    )
      return;
    if (
      typeof value !== 'object' ||
      (!Array.isArray(value) &&
        Object.getPrototypeOf(value) !== Object.prototype &&
        Object.getPrototypeOf(value) !== null)
    )
      return { path: path || '$', reason: 'Ожидается значение JSON' };
    for (const name of Object.keys(value)) {
      const field = child(path, Array.isArray(value) ? Number(name) : name);
      if (name === '__proto__') return { path: field, reason: 'Зарезервированный код' };
      const error = visit((value as Record<string, unknown>)[name], field, depth + 1);
      if (error) return error;
    }
  }
  const error = visit(input, '', 0);
  if (error) return error;
  if (Buffer.byteLength(JSON.stringify(input)) > 1048576)
    return { path: '$', reason: 'Размер документа превышает 1 МиБ' };
}

export function checkUnique(
  ids: readonly string[],
  path: string,
  issues: VisualIssue[],
  retired: readonly string[] = [],
  suffix = '',
) {
  const seen = new Set<string>();
  const removed = new Set(retired);
  ids.forEach((id, index) => {
    const field = path + '[' + index + ']' + suffix;
    if (seen.has(id)) issues.push({ path: field, reason: 'Код уже используется' });
    if (removed.has(id))
      issues.push({ path: field, reason: 'Удалённый код нельзя использовать повторно' });
    seen.add(id);
  });
}
