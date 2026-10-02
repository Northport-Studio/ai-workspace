/** Lowercase, non-alphanumerics to `-`, trimmed. Matches the design prototype. */
export function slugify(text: string, max = 28): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, max)
		.replace(/-$/, "");
}

/** Directory names a container may not take inside a workspace home. */
export const RESERVED_CONTAINER_SLUGS = new Set(["canvas", "uploads", "contexts", "repos", "workspace"]);

export function isValidContainerSlug(slug: string): boolean {
	return /^[a-z0-9][a-z0-9-]{0,27}$/.test(slug) && !RESERVED_CONTAINER_SLUGS.has(slug);
}

/** Container title: first sentence of the instructions, at most 42 characters. */
export function titleFromInstructions(instructions: string): string {
	const first = instructions.trim().split(/[.\n]/)[0]?.trim() ?? "";
	return (first || "New task").slice(0, 42);
}

export const containerBranch = (slug: string): string => `ctr/${slug}`;
