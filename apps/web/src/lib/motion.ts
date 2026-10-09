/** `smooth`, unless the person asked for less motion (`prefers-reduced-motion`): then the jump is instant. */
export function scrollBehavior(): ScrollBehavior {
	return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
