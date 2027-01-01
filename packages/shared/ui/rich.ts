// rich: Pane rich components (F plan F29): editor chrome, the canvas ground and the media viewers.
export { default as EditorToolbar, type EditorMark, BLOCK_TYPES } from "./rich/EditorToolbar.svelte";
export { default as BubbleMenu } from "./rich/BubbleMenu.svelte";
export { default as SlashMenu, type SlashItem, filterSlash } from "./rich/SlashMenu.svelte";
export { default as BlockHandle } from "./rich/BlockHandle.svelte";
export { default as TableControls, type TableInsert, type TableDelete } from "./rich/TableControls.svelte";
// canvas.ts already exports a `CanvasRect` (a block's rect); the ground's marquee rect gets its own name.
export { default as CanvasGround, type CanvasRect as CanvasGroundRect } from "./rich/CanvasGround.svelte";
export { default as ImageViewer, type ViewerImage, type ViewerFit } from "./rich/ImageViewer.svelte";
export { default as MediaPlayer, type MediaChapter, type MediaMarker } from "./rich/MediaPlayer.svelte";
export {
	toolbarMove,
	zoomStep,
	zoomLabel,
	canvasKey,
	viewerKey,
	mediaKey,
	clock,
	type CanvasAction,
	type ViewerAction,
	type MediaAction,
} from "./rich/keys.ts";
