export function diffById(previousRows = [], nextRows = []) {
  const previous = new Map(previousRows.map(row => [row.id, row]));
  const next = new Map(nextRows.map(row => [row.id, row]));
  const upserts = nextRows.filter(row => {
    const old = previous.get(row.id);
    return !old || JSON.stringify(old) !== JSON.stringify(row);
  });
  const deletes = previousRows.filter(row => !next.has(row.id)).map(row => row.id);
  return { upserts, deletes };
}
