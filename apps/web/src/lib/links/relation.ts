/** What a link's relation says on a Linked panel row, seen from one end; null: the kind of the other end says it. */
export function relationLabel(relation: string, fromSelf: boolean): string | null {
	if (relation === "started_from") return fromSelf ? "Started from" : "Started here";
	return null;
}
