import type { CanvasHost } from "#lib/canvas/host.ts";

/**
 * A tab of a board as something to pick blocks from (the context picker): the live document, read only, and quiet. It shows no presence, does not change the session's selection and starts nothing.
 */
export function pickerHost(base: CanvasHost, docId?: string): CanvasHost {
	const overrides: Partial<Record<keyof CanvasHost, unknown>> = {
		// Another tab than the one on screen: its own document, read from the runner (no snapshot of it is at hand).
		...(docId ? { docId, snapshot: null } : {}),
		readOnly: true,
		sendPresence: () => {},
		selectionChanged: () => {},
		createSpec: () => {},
		askAbout: () => {},
		openContainer: () => {},
		attach: undefined,
		linkPreview: undefined,
		dropFile: undefined,
		openFile: undefined,
		linkToContainer: undefined,
		unlinkFromContainer: undefined,
	};
	return new Proxy(base, {
		get(target, key, receiver) {
			if (typeof key === "string" && key in overrides) return overrides[key as keyof CanvasHost];
			return Reflect.get(target, key, receiver);
		},
	});
}
