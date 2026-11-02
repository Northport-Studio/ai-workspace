/** What a page under the workspace's layout asks of its one drag system. */
import { getContext, setContext } from "svelte";
import type { DragSystem } from "./drag.svelte.ts";

export type DragOffers = Pick<DragSystem, "offer" | "closeSelection">;

const KEY = Symbol("drag");
export const provideDrag = (drag: DragOffers): DragOffers => setContext(KEY, drag);
export const useDrag = (): DragOffers => getContext<DragOffers>(KEY);
