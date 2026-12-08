import { type AnyColumn, type SQL, sql } from "drizzle-orm";

/** `case id when <ids[0]> then 0 when <ids[1]> then 1 … end`: every row's new position in one UPDATE of a reorder. */
export function positionsOf(idColumn: AnyColumn, ids: readonly string[]): SQL<number> {
	return sql<number>`(case ${idColumn} ${sql.join(
		ids.map((id, i) => sql`when ${id} then ${i}`),
		sql` `,
	)} end)::int`;
}
