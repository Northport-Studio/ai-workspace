/**
 * Calls `onvisible` once, when the element comes within 300px of the viewport (at once where IntersectionObserver is
 * missing). The home page mounts its demos with it, so the prerendered page stays light.
 */
export function inView(node: HTMLElement, onvisible: () => void) {
	if (typeof IntersectionObserver === "undefined") {
		onvisible();
		return {};
	}
	const observer = new IntersectionObserver(
		(entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			observer.disconnect();
			onvisible();
		},
		{ rootMargin: "300px 0px" },
	);
	observer.observe(node);
	return { destroy: () => observer.disconnect() };
}
