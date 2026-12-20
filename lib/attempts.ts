/** Ordered draws without replacement from five published attempts per task. */
export const TASKS = 66;
export const TRIES = 5;
export const TRIALS = TASKS * TRIES;

export type TaskCounts = Readonly<{
  passes: readonly number[];
  errors: readonly number[];
}>;

export function validateCounts(row: TaskCounts) {
  if (row.passes.length !== TASKS || row.errors.length !== TASKS) throw new Error("Incomplete task grid");
  for (let i = 0; i < TASKS; i++) {
    const x = row.passes[i]!;
    const e = row.errors[i]!;
    if (!Number.isInteger(x) || !Number.isInteger(e) || x < 0 || e < 0 || x + e > TRIES) {
      throw new Error(`Invalid task counts at ${i + 1}`);
    }
  }
}

/** Expected fraction with at least one pass. This does not identify the passing answer. */
export function passAt(row: TaskCounts, k: number): number {
  if (!Number.isInteger(k) || k < 1 || k > TRIES) throw new RangeError("Use one to five attempts");
  const sum = row.passes.reduce((total, x) => {
    let miss = 1;
    for (let j = 0; j < k; j++) miss *= Math.max(0, TRIES - x - j) / (TRIES - j);
    return total + 1 - miss;
  }, 0);
  return sum / row.passes.length;
}

export function overlap(a: TaskCounts, b: TaskCounts) {
  const tally = { both: 0, firstOnly: 0, otherOnly: 0, neither: 0 };
  a.passes.forEach((x, i) => {
    if (x && b.passes[i]) tally.both++;
    else if (x) tally.firstOnly++;
    else if (b.passes[i]) tally.otherOnly++;
    else tally.neither++;
  });
  return tally;
}

/** Each observed miss gets one vote. We cannot draw that attempt again.
 * Excluding errors changes denominators by task. Only retain misses where
 * both alternatives have at least one usable draw. */
export function afterMiss(a: TaskCounts, b: TaskCounts, omit = -1, dropErrors = false) {
  // With five draws, every usable denominator divides 60. Keep the
  // weighted sums in integer units so equal rates always have a zero gap.
  const units = 60;
  let misses = 0;
  let repeat = 0;
  let change = 0;
  for (let i = 0; i < a.passes.length; i++) {
    if (i === omit) continue;
    const x = a.passes[i]!;
    const y = b.passes[i]!;
    const na = TRIES - (dropErrors ? a.errors[i]! : 0);
    const nb = TRIES - (dropErrors ? b.errors[i]! : 0);
    if (na <= 1 || nb === 0 || na === x) continue;
    const weight = na - x;
    misses += weight;
    repeat += weight * x * (units / (na - 1));
    change += weight * y * (units / nb);
  }
  if (!misses) return null;
  const total = units * misses;
  return { misses, repeat: repeat / total, change: change / total, gap: (change - repeat) / total };
}

export function sensitivity(a: TaskCounts, b: TaskCounts) {
  const omission = a.passes.flatMap((_, i) => {
    const result = afterMiss(a, b, i);
    return result ? [result.gap] : [];
  });
  return {
    minimum: omission.length === a.passes.length ? Math.min(...omission) : null,
    maximum: omission.length === a.passes.length ? Math.max(...omission) : null,
    withoutErrors: afterMiss(a, b, -1, true),
  };
}

/** A full allocation, including one check for every output. No early stopping. */
export function allocation(mean: number | null, k: number, check: number) {
  return mean !== null && mean > 0 && Number.isFinite(mean) && Number.isInteger(k) &&
    k >= 1 && k <= TRIES && Number.isFinite(check) && check >= 0 ? (mean + check) * k : null;
}
