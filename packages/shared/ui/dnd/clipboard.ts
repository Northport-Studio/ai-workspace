/**
 * Copy and paste of the workspace's things. What is copied is the thing itself: the same items a drag carries
 * (`ITEM_DRAG_TYPE`), so a paste goes through what a drop does (`readDrop`, `refsOfDrop`), plus the thing's address as
 * `text/plain` and `text/uri-list`, so pasting it outside the app gives the link.
 */
import { ITEM_DRAG_TYPE, setItemDrag, type DragItem } from "./item.ts";

/** The absolute address of an item (`data.href`, or a url item's `data.url`), when it has one. */
export function linkOfItem(item: DragItem): string | null {
	const href = item.data?.href ?? item.data?.url;
	return typeof href === "string" && /^https?:\/\//i.test(href) ? href : null;
}

/**
 * Puts items on a clipboard (a `copy` event's `clipboardData`): the app's payload for a paste in the app, their links
 * as text for anywhere else (their names when they have none). Whether anything was written.
 */
export function setItemCopy(data: DataTransfer | null | undefined, items: DragItem | readonly DragItem[]): boolean {
	const list = (Array.isArray(items) ? items : [items]) as readonly DragItem[];
	if (!data || !list.length) return false;
	setItemDrag(data, list);
	const links = list.map(linkOfItem);
	data.setData("text/plain", list.map((item, at) => links[at] ?? item.label).join("\n"));
	const uris = links.filter((link): link is string => !!link);
	if (uris.length) data.setData("text/uri-list", uris.join("\r\n"));
	return true;
}

/** Whether a paste (or a drop) carries the app's own things, which a target then takes as it takes their drop. */
export const carriesItems = (data: DataTransfer | null | undefined): boolean => !!data && [...(data.types ?? [])].includes(ITEM_DRAG_TYPE);

/**
 * Copies items from a command (a menu's "Copy", a sheet's), outside a `copy` event: the browser's own copy runs with a
 * listener that writes them. Must run in the click that asked for it. Falls back to the links as text where the
 * browser refuses (`navigator.clipboard`). Whether it was copied.
 */
export async function copyItems(items: readonly DragItem[], doc: Document = document): Promise<boolean> {
	if (!items.length) return false;
	let written = false;
	const listener = (event: ClipboardEvent) => {
		written = setItemCopy(event.clipboardData, items);
		if (written) event.preventDefault();
		event.stopImmediatePropagation();
	};
	doc.addEventListener("copy", listener, true);
	try {
		doc.execCommand("copy");
	} catch {
		// Refused: the fallback below.
	} finally {
		doc.removeEventListener("copy", listener, true);
	}
	if (written) return true;
	return copyText(items.map((item) => linkOfItem(item) ?? item.label).join("\n"));
}

/** Copies text to the clipboard; false when the browser refuses (no permission, insecure context, no clipboard). */
export async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}

/** `copyText` for a caller that takes a refusal as a failure: rejects when the browser will not copy. */
export async function writeText(text: string): Promise<void> {
	if (!(await copyText(text))) throw new Error("The browser would not copy to the clipboard");
}
