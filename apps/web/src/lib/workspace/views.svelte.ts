import { goto } from "$app/navigation";
import type { ViewTab } from "@yard/shared/ui";
import { hotkeys, KEYS } from "#lib/hotkeys.svelte.ts";

export { criteriaNarrowed, placeTabs, projectCriteriaHref, projectPageHref, projectRedirect, projectSectionOf, projectTabs, projectViewHref, projectViewOf, sectionTab, PROJECT_SECTIONS, PROJECT_VIEWS, PROJECT_VIEW_LABEL, type ProjectSectionId, type ProjectViewId } from "./view-tabs.ts";

/**
 * The tabs of the page on screen, for the keys 1–4. The workspace frame sets
 * them from the address; `show(index)` is what a key press (or anything else)
 * calls to switch.
 */
class ViewSwitch {
	tabs = $state.raw<ViewTab[]>([]);

	/** Goes to the `index`th tab (0-based). False when there is none. */
	show(index: number): boolean {
		const tab = this.tabs[index];
		if (!tab?.href) return false;
		void goto(tab.href);
		return true;
	}

	/**
	 * Binds the keys 1–4 to the tabs while the frame is up (on every view, not only the canvas); the returned
	 * function unbinds them. The canvas lists the keys on its shortcut sheet, so these rows stay off it.
	 */
	bindKeys(): () => void {
		const unswitch = hotkeys.setViewSwitcher((index) => viewSwitch.show(index));
		const unregister = hotkeys.register(
			KEYS.views.map((keys, index) => ({
				keys,
				label: `View ${keys}`,
				hidden: true,
				when: () => !!viewSwitch.tabs[index],
				run: () => hotkeys.switchView(index),
			})),
		);
		return () => {
			unregister();
			unswitch();
		};
	}
}

export const viewSwitch = new ViewSwitch();
