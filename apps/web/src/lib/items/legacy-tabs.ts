/**
 * The tab ids of the old project page (`lib/workspace/view-tabs.ts` `ProjectViewId`, and the names from before
 * those) as the item page's tabs (`./tabs.ts`), plan W26. The table is `@yard/shared/redirects` `ITEM_TABS`, which
 * the old `/w/<ws>/c/<slug>/<tab>` addresses go through; this reads it as a `TabChoice`.
 */
import { itemTab } from "@yard/shared/redirects";
import { ITEM_TABS as TABS, MORE_TABS, tabOf, tabValue, type TabChoice } from "./tabs.ts";

/** The item tab an old project tab is now; null when `old` was never a tab (the item opens on Conversation). */
export function legacyTab(old: string | null | undefined): TabChoice | null {
	if (!old) return null;
	const value = itemTab(old);
	return value === undefined ? null : tabOf(value);
}

/**
 * The `?tab=` the item page should show for what the address says: a tab of today as it is (`canvas` is the item's
 * Canvas tab now, not the old page's), an old one as the tab it became, anything else as Conversation (null).
 */
export function itemTabParam(value: string | null | undefined): string | null {
	if (!value) return null;
	if ((value.startsWith("mod:") && value.length > 4) || (TABS as readonly string[]).includes(value) || (MORE_TABS as readonly string[]).includes(value)) return value;
	const old = legacyTab(value);
	return old ? tabValue(old) : null;
}
