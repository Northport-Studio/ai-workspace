// layout: Pane layout sheets (F plan F22), on the .p-* classes of @yard/pane.
// Card stays in resource.ts (the same `.p-card` surface, its export name is older than this file).
export { default as Resize } from "./layout/Resize.svelte";
export { default as SplitView } from "./layout/SplitView.svelte";
export { default as BottomPanel, type BottomPanelTab } from "./layout/BottomPanel.svelte";
export { default as RightPanel, type RightPanelTab } from "./layout/RightPanel.svelte";
export { default as Inspector, type InspectorSection } from "./layout/Inspector.svelte";
export { default as KeyValue, type KeyValueRow } from "./layout/KeyValue.svelte";
export { default as PhoneShell, type PhoneTab } from "./layout/PhoneShell.svelte";
export { default as BottomSheet } from "./layout/BottomSheet.svelte";
export { default as PageShell } from "./layout/PageShell.svelte";
export { default as AppShell } from "./layout/AppShell.svelte";
export { resizeKey, cyclePane, splitSizes, type ResizeOrientation, type ResizeRange, type ResizeAction } from "./layout/keys.ts";
