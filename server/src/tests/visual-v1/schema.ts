import { z } from 'zod';

const key = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_-]{0,63}$/,
    'Нужен постоянный код из латинских букв, цифр, «-» и «_», начинающийся с буквы',
  )
  .refine((id) => !Object.hasOwn(Object.prototype, id), 'Зарезервированный код');
const text = z.string().max(4096).regex(/\S/, 'Текст не может быть пустым');
const weight = z.int().min(-10000).max(10000);
const weights = z.record(key, weight);
const sliderNumber = z.int().min(-1000000).max(1000000);
const question = { id: key, title: text, required: z.boolean() };
const visualQuestionOptions = z
  .array(z.strictObject({ id: key, label: text, weights }))
  .min(2)
  .max(64);
const questionSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...question, type: z.literal('SINGLE_CHOICE'), options: visualQuestionOptions }),
  z.strictObject({
    ...question,
    type: z.literal('MULTI_CHOICE'),
    options: visualQuestionOptions,
    maxChoices: z.int().positive(),
  }),
  z.strictObject({
    ...question,
    type: z.literal('SLIDER'),
    min: sliderNumber,
    max: sliderNumber,
    step: z.int().positive().max(2000000),
    bands: z
      .array(z.strictObject({ min: sliderNumber, max: sliderNumber, weights }))
      .max(64)
      .optional(),
  }),
]);

const comparison = z.enum(['gt', 'gte', 'eq', 'lt', 'lte']);
const conditionLeaf = z.union([
  z.strictObject({ base: key, op: comparison, value: z.int() }),
  z.strictObject({ answer: key, op: comparison, value: sliderNumber }),
  z.strictObject({ answer: key, op: z.literal('selected'), option: key }),
]);
export type Condition = z.infer<typeof conditionLeaf> | { all: Condition[] } | { any: Condition[] };
const condition: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.strictObject({ all: z.array(condition).min(1).max(32) }),
    z.strictObject({ any: z.array(condition).min(1).max(32) }),
    ...conditionLeaf.options,
  ]),
);
const effect = { id: key, then: z.strictObject({ add: weight, scale: key }) };
const bonus = z.union([
  z.strictObject({ ...effect, chain: key.optional(), when: condition }),
  z.strictObject({ ...effect, chain: key, otherwise: z.literal(true) }),
]);

// Нестрогие сравнения здесь захватили бы ничью без явного правила eq.
const profileCondition = z.strictObject({
  total: key,
  op: z.enum(['gt', 'eq', 'lt']),
  otherTotal: key,
});
const audience = z.enum(['student', 'staff', 'summary']);
const individual = z.enum(['student', 'staff']);
const display = { when: profileCondition.optional() };
const scales = z.array(key).max(32);
const block = z.discriminatedUnion('type', [
  z.strictObject({ ...display, type: z.literal(['title', 'text']), audience, text }),
  z.strictObject({ ...display, type: z.literal('recommendation'), audience: individual, text }),
  z.strictObject({ ...display, type: z.literal('chart'), audience, scales: scales.min(1) }),
  z.strictObject({
    ...display,
    type: z.literal('link'),
    audience: individual,
    text,
    url: z
      .url({ protocol: /^https$/, hostname: z.regexes.domain })
      .max(2048)
      .refine((raw) => {
        const url = URL.parse(raw);
        return url !== null && !url.username && !url.password;
      }, 'Укажите корректную ссылку HTTPS без логина и пароля'),
  }),
]);
const card = {
  id: key,
  title: text,
  recommendation: text,
  blocks: z.array(block).max(32).optional(),
};
const profile = z.union([
  z.strictObject({ ...card, when: profileCondition }),
  z.strictObject({ ...card, fallback: z.literal(true) }),
]);

const scores = z.record(key, z.int());
const answerError = z.strictObject({
  error: z.enum([
    'REQUIRED',
    'INVALID_TYPE',
    'UNKNOWN_OPTION',
    'DUPLICATE_OPTION',
    'TOO_MANY_CHOICES',
    'OUT_OF_RANGE',
    'STEP_MISMATCH',
  ]),
  field: key,
});
export type AnswerError =
  z.infer<typeof answerError> | { field: string; error: 'UNKNOWN_QUESTION' };
const example = z.strictObject({
  id: key,
  answers: z.record(key, z.unknown()),
  expected: z.union([
    answerError,
    z.strictObject({ base: scores, applied: z.array(key).max(256), scores, profile: key }),
  ]),
});

// Вход — объединённый снимок версии. Вопросы не дублируются в scoringConfig.
export const visualV1Schema = z.strictObject({
  formatVersion: z.literal(1),
  engineVersion: z.literal('visual-v1'),
  title: text,
  scales: z
    .record(key, text)
    .refine(
      (value) => Object.keys(value).length >= 1 && Object.keys(value).length <= 32,
      'Нужно от 1 до 32 шкал',
    ),
  studentScales: scales.optional(),
  questions: z.array(questionSchema).min(1).max(256),
  bonuses: z.array(bonus).max(256),
  profiles: z.array(profile).min(1).max(128),
  examples: z.array(example).max(128),
  profileExample: z.strictObject({ input: scores, expected: key }).optional(),
});

export type VisualV1 = z.infer<typeof visualV1Schema>;
export type Question = VisualV1['questions'][number];
export type RetiredKeys = {
  questions?: readonly string[];
  options?: Readonly<Record<string, readonly string[]>>;
  scales?: readonly string[];
};
