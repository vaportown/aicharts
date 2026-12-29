type Named = Readonly<{ slug: string }>;

/**
 * The comparison pages, as positions in a model list: position j under i means
 * /compare/<i>-vs-<j> exists. The picker on every comparison page needs all of
 * them, so they carry no slugs or paths.
 */
export type PairIndex = readonly (readonly number[])[];

export function indexPairs(
  models: readonly Named[],
  pairs: readonly Readonly<{ first: Named; second: Named }>[],
): PairIndex {
  const position = new Map(models.map((model, i) => [model.slug, i]));
  const index: number[][] = models.map(() => []);
  for (const { first, second } of pairs) {
    const [i, j] = [position.get(first.slug), position.get(second.slug)];
    if (i === undefined || j === undefined) {
      throw new Error(`${first.slug} vs ${second.slug} has a model outside the list`);
    }
    index[i]!.push(j);
  }
  return index;
}

/** The comparison pages that include one model, by the other model's slug. */
export function pathsFor(slug: string, models: readonly Named[], index: PairIndex): Map<string, string> {
  const paths = new Map<string, string>();
  index.forEach((others, i) => {
    for (const j of others) {
      const [first, second] = [models[i]!.slug, models[j]!.slug];
      if (first !== slug && second !== slug) continue;
      paths.set(first === slug ? second : first, `/compare/${first}-vs-${second}`);
    }
  });
  return paths;
}
