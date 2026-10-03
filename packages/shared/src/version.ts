/** `1.2.3` or `1.2.3-rc.1`. */
export const VERSION_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Numeric, then pre-release ordering good enough for picking the newest build. Negative when `a` is older. */
export function compareVersions(a: string, b: string): number {
	const [am, ap = ""] = a.split("-", 2) as [string, string?];
	const [bm, bp = ""] = b.split("-", 2) as [string, string?];
	const an = am.split(".").map(Number);
	const bn = bm.split(".").map(Number);
	for (let i = 0; i < 3; i++) if ((an[i] ?? 0) !== (bn[i] ?? 0)) return (an[i] ?? 0) - (bn[i] ?? 0);
	if (ap === bp) return 0;
	if (!ap) return 1;
	if (!bp) return -1;
	return ap < bp ? -1 : 1;
}

export type UpdateKind = "major" | "minor" | "patch";

/** How far `latest` is ahead of `current`, or null when it is not ahead (or either is not a version). */
export function updateKind(current: string | null | undefined, latest: string | null | undefined): UpdateKind | null {
	if (!current || !latest || !VERSION_RE.test(current) || !VERSION_RE.test(latest) || compareVersions(current, latest) >= 0) return null;
	const c = current.split("-")[0]!.split(".").map(Number);
	const l = latest.split("-")[0]!.split(".").map(Number);
	if (l[0] !== c[0]) return "major";
	if (l[1] !== c[1]) return "minor";
	return "patch";
}
