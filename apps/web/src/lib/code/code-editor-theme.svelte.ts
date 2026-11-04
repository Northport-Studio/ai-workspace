/** How an open code editor follows the page's appearance. Call while the component starts: the effect lives as long as it. */
import { appearance } from "#lib/state/appearance.svelte.ts";
import type { MonacoTheme } from "./monaco.ts";

type Api = typeof import("./monaco.ts");

/** Light or dark changed: the theme is rebuilt from the new variables. */
export function followAppearance(api: () => Api | null, editor: () => unknown, theme: () => MonacoTheme): void {
	$effect(() => {
		const loaded = api();
		if (!editor() || !loaded) return;
		return appearance.subscribe(() => {
			loaded.defineThemes();
			loaded.monaco.editor.setTheme(loaded.themeName(theme()));
		});
	});
}
