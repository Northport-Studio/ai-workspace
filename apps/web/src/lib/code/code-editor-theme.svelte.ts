/** How an open code editor follows the page's appearance. Call while the component starts: the effect lives as long as it. */
import type { ShownTheme } from "@yard/shared/ui/editor-themes.ts";
import { appearance } from "#lib/state/appearance.svelte.ts";

type Api = typeof import("./monaco.ts");

/** The light or dark the page shows now, for the editor's first theme. */
export const shownTheme = (): ShownTheme => appearance.resolved;

/** Light or dark changed: the editor switches to Pane's other theme (both are defined once, when Monaco loads). */
export function followAppearance(api: () => Api | null, editor: () => unknown): void {
	$effect(() => {
		const loaded = api();
		if (!editor() || !loaded) return;
		// `resolved` is reactive: the effect runs again when the shown theme changes.
		loaded.monaco.editor.setTheme(loaded.themeName(appearance.resolved));
	});
}
