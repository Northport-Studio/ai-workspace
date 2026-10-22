/**
 * A chat or work composer outside the canvas that takes blocks dragged off it. Those are the canvas's own pointer
 * drags, not the browser's: the canvas tells the element under the pointer `workrefover` (detail: whether blocks
 * hover it) and `workrefdrop` (detail: the blocks as `WorkRef`s, each with its tab), see the canvas's `gestures.ts`.
 *
 *   <div use:canvasDrop={{ onover: (on) => (over = on), ondrop: (refs) => add(refs) }}>
 */
import type { WorkRef } from "../app/composer/work.ts";
import type { ActionReturn } from "svelte/action";

export interface CanvasDropOptions {
	onover: (over: boolean) => void;
	ondrop: (refs: WorkRef[]) => void;
}

export function canvasDrop(node: HTMLElement, options: CanvasDropOptions): ActionReturn<CanvasDropOptions> {
	let current = options;
	const over = (event: Event) => current.onover((event as CustomEvent<boolean>).detail);
	const drop = (event: Event) => {
		current.onover(false);
		current.ondrop((event as CustomEvent<WorkRef[]>).detail);
	};
	node.addEventListener("workrefover", over);
	node.addEventListener("workrefdrop", drop);
	return {
		update: (next) => (current = next),
		destroy: () => {
			node.removeEventListener("workrefover", over);
			node.removeEventListener("workrefdrop", drop);
		},
	};
}
