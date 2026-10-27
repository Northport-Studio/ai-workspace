/** What a round did to a screen, as the block and the review mark it. */
export type ScreenChangeKind = "changed" | "new" | "unchanged";

export const CHANGE_LABEL: Record<ScreenChangeKind, string> = { changed: "Changed", new: "New", unchanged: "Unchanged" };

/** The filled tag ("Changed" on the block's storyboard). */
export const CHANGE_TAG: Record<ScreenChangeKind, string> = { changed: "bg-warn-bg text-warn-text", new: "bg-info-bg text-info-text", unchanged: "bg-surface-active text-fg-muted" };

/** The word alone, coloured (the review's list of screens). */
export const CHANGE_TEXT: Record<ScreenChangeKind, string> = { changed: "text-warn-text", new: "text-info-text", unchanged: "text-fg-muted" };

export const TAG = "inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-full px-2 text-small font-medium";
