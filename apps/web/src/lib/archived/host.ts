import type { CanvasHost } from "#lib/canvas/host.ts";

/** What every action that would change an archived workspace answers. */
const ARCHIVED = "This workspace is archived. Recover it to change anything.";

/**
 * The workspace canvas host, for an archived workspace: the stored copy only, read-only, and nothing that would reach
 * a runner (there is none) or a project (they are gone). Reads go through to the session, so the view follows it.
 */
export function archivedHost(base: CanvasHost): CanvasHost {
	const overrides: Partial<Record<keyof CanvasHost, unknown>> = {
		readOnly: true,
		lagging: false,
		// No runner is meant to hold it: the canvas must not say "until the runner is back".
		runnerOffline: false,
		projects: [],
		createSpec: () => base.toast(ARCHIVED),
		askAbout: () => base.toast(ARCHIVED),
		openContainer: () => base.toast(ARCHIVED),
		sendPresence: () => {},
		linkPreview: async () => null,
		loadBranches: undefined,
		setBranch: undefined,
		createRepo: undefined,
		linkToContainer: undefined,
		unlinkFromContainer: undefined,
		dropFile: undefined,
		openFile: undefined,
		attach: undefined,
		chatLog: () => null,
	};
	return new Proxy(base, {
		get(target, key, receiver) {
			if (typeof key === "string" && key in overrides) return overrides[key as keyof CanvasHost];
			return Reflect.get(target, key, receiver);
		},
	});
}
