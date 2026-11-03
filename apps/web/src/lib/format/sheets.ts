import type { SheetDto } from "#lib/state/sheets.svelte.ts";

/** What the workspace's first canvas is called while it still has the name it was made with. */
export const FIRST_TAB_NAME = "Main";

/** A tab's name as it is shown: the workspace canvas reads "Main" until it is named otherwise. */
export const tabName = (sheet: Pick<SheetDto, "id" | "name">): string => (sheet.id === null && (sheet.name === "Canvas" || !sheet.name) ? FIRST_TAB_NAME : sheet.name);

/** Where something is, as a line says it: "the docs" (the workspace's own document), "the canvas Plans", or a restricted document of docs by its name. */
export const placeName = (sheet: Pick<SheetDto, "id" | "kind" | "name">): string => (sheet.id === null ? "the docs" : sheet.kind === "canvas" ? `the canvas ${sheet.name}` : sheet.name);
