/**
 * When a settings section that is mounted out of sight may take the place of the one on screen: once nothing in it is
 * still loading (`aria-busy`, a skeleton), or after `LONGEST` ms, so a slow answer shows its skeletons instead of
 * leaving the old section there under the new name.
 */
const BUSY = '[aria-busy="true"], .p-skel';
export const LONGEST = 1200;

/** Calls `done` once, when `node` is settled. Returns the cancel. */
export function whenSettled(node: HTMLElement, done: () => void): () => void {
	let over = false;
	const stop = () => {
		over = true;
		observer.disconnect();
		clearTimeout(timer);
	};
	const check = () => {
		if (over || node.querySelector(BUSY)) return;
		stop();
		done();
	};
	const observer = new MutationObserver(check);
	const timer = setTimeout(() => {
		if (over) return;
		stop();
		done();
	}, LONGEST);
	observer.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-busy", "class"] });
	check();
	return stop;
}
