/** What the design-system viewer tells the legacy `<Demo>` blocks: which one to show, and in which theme. */
export const VIEW_KEY = "yard:catalog-view";

export type ThemeMode = "light" | "dark" | "both";

export interface CatalogView {
	/** Show only the `<Demo>` with this name; null shows all of them. */
	focus: string | null;
	theme: ThemeMode;
}
