/** Dragging Files rows onto a folder to move them (A8): the paths ride in the drag under Yard's own type. */
export const FILES_DRAG = "application/x-yard-files";

/** The paths a drop carries; none when it is not a Files drag. */
export function dragPaths(data: DataTransfer | null | undefined): string[] {
	const raw = data?.getData(FILES_DRAG);
	if (!raw) return [];
	try {
		const paths = JSON.parse(raw) as unknown;
		return Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string") : [];
	} catch {
		return [];
	}
}
