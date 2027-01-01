/** `container.needs` → `item.needs`: what the work needs from a machine (`Need`, `yard needs set`). */
import { Need } from "../needs.ts";
import { parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "needs";

export type ItemNeedsV1 = V1<Need>;

/** Null stays null: nothing declared. Missing `desktop`/`why` take `Need`'s defaults. */
export function normalizeNeeds(x: unknown): ItemNeedsV1 | null {
	const { body } = unwrap(SHAPE, x);
	if (body === null || body === undefined) return null;
	return { v: 1, ...parseWith(SHAPE, Need, body) };
}
