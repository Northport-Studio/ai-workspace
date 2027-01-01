// menus: Pane menus components (F plan section 5.3), on the .p-* classes of @yard/pane.
// Menu, MenuItem, MenuDivider and Popover stay in controls.ts (their export names are older than this file).
export { default as ContextMenu, type ContextMenuItem } from "./menus/ContextMenu.svelte";
// F23: command palette, file finder (the palette in finder mode) and the desktop menu bar.
export { default as Palette, type PaletteItem, type PaletteScope } from "./menus/Palette.svelte";
export { default as FileFinder, type FileFinderGroup, type FileFinderHit } from "./menus/FileFinder.svelte";
export { default as MenuBar, type MenuBarMenu } from "./menus/MenuBar.svelte";
export { paletteKey, matchRuns, menuBarKey, focusesMenuBar, type PaletteAction, type MenuBarAction } from "./menus/palette-keys.ts";