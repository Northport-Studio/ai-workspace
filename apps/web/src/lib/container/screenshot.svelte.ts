import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";

export const VIEWPORTS = [
	{ value: "desktop", label: "Desktop · 1440 × 900", width: 1440, height: 900 },
	{ value: "phone", label: "Phone · 390 × 844", width: 390, height: 844 },
] as const;
export type ViewportId = (typeof VIEWPORTS)[number]["value"];

const KEY = (workspaceId: string, container: string | null) => `horus.shot.${workspaceId}.${container ?? ""}`;

/** Takes screenshots inside a workspace's or container's box and puts them on its canvas. */
export class ScreenshotState {
	url = $state("http://localhost:3000");
	viewport = $state<ViewportId>("desktop");
	fullPage = $state(false);
	busy = $state<"url" | "screen" | null>(null);
	error = $state<string | null>(null);
	/** What the last capture noticed: a blank page, overflow, console errors. */
	warnings = $state<string[]>([]);

	constructor(
		private readonly workspaceId: string,
		private readonly container: string | null,
	) {
		try {
			const saved = JSON.parse(localStorage.getItem(KEY(workspaceId, container)) ?? "null") as { url?: string; viewport?: ViewportId } | null;
			if (saved?.url) this.url = saved.url;
			if (saved?.viewport && VIEWPORTS.some((v) => v.value === saved.viewport)) this.viewport = saved.viewport;
		} catch {
			// Nothing remembered.
		}
	}

	/** Captures and adds the picture to the canvas. Resolves to true when it worked. */
	async capture(mode: "url" | "screen"): Promise<boolean> {
		if (this.busy) return false;
		this.busy = mode;
		this.error = null;
		this.warnings = [];
		const size = VIEWPORTS.find((v) => v.value === this.viewport)!;
		try {
			const shot = await unwrap(
				api.POST("/v1/workspaces/{ws}/screenshots", {
					params: { path: { ws: this.workspaceId } },
					body: { container: this.container ?? undefined, mode, url: mode === "url" ? this.url.trim() : undefined, width: size.width, height: size.height, fullPage: this.fullPage, addToCanvas: true },
				}),
			);
			this.warnings = shot.warnings;
			if (mode === "url") localStorage.setItem(KEY(this.workspaceId, this.container), JSON.stringify({ url: this.url.trim(), viewport: this.viewport }));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}
