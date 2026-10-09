import type { CanvasHost } from "#lib/canvas/host.ts";

/**
 * The workspace canvas as something to pick blocks from (a project's "Add from workspace"): the live document, read
 * only, and quiet. It shows no presence, does not change the session's selection and starts nothing.
 */
export function pickerHost(base: CanvasHost): CanvasHost {
	const overrides: Partial<Record<keyof CanvasHost, unknown>> = {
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
