let reported = new WeakMap<object, number>();

export function isNewOutage(query: { state: { dataUpdateCount: number } }): boolean {
  if (reported.get(query) === query.state.dataUpdateCount) return false;
  reported.set(query, query.state.dataUpdateCount);
  return true;
}

export function reportOutagesAgain(): void {
  reported = new WeakMap();
}
