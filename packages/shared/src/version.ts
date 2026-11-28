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

/** The first Windows build that knows it is a build: earlier ones take themselves for a checkout and refuse `yard update`. */
export const WINDOWS_SELF_UPDATE_VERSION = "0.50.2";

/**
 * How a runner that cannot update itself is updated by hand, or null when `yard update` (or the app's Update) works:
 * - `windows-reinstall`: a Windows build before 0.50.2, which takes itself for a checkout. Running the PowerShell
 *   installer again replaces `yard.exe` and restarts the runner.
 * - `checkout`: a runner run with `bun` from a checkout of the repository: git pull and bun install in its folder.
 */
export function manualRunnerUpdate(
	runner: { version: string | null | undefined; capabilities?: { os?: string; install?: "build" | "checkout"; checkoutRoot?: string | null } | null },
	apiUrl: string,
): { kind: "windows-reinstall" | "checkout"; command: string; text: string } | null {
	const caps = runner.capabilities ?? null;
	if (caps?.install === "checkout") {
		const root = caps.checkoutRoot ?? "<the runner's checkout>";
		return { kind: "checkout", command: `cd "${root}" && git pull --ff-only && bun install`, text: "This runner runs from a checkout of the repository. Update it on its machine with this command (or yard update --pull), then restart the runner." };
	}
	const version = runner.version ?? null;
	if (caps?.os === "win32" && version && VERSION_RE.test(version) && compareVersions(version, WINDOWS_SELF_UPDATE_VERSION) < 0) {
		return {
			kind: "windows-reinstall",
			command: `irm ${apiUrl.replace(/\/$/, "")}/install.ps1 | iex`,
			text: `This Windows runner (${version}) takes itself for a checkout and cannot update itself. Run this in PowerShell on its machine: it replaces yard.exe and restarts the runner. After that it updates from here.`,
		};
	}
	return null;
}
