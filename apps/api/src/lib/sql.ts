/** Escapes user input for a SQL LIKE/ILIKE pattern so `%` and `_` stay literal. */
export function escapeLikePattern(query: string): string {
  return query.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}
