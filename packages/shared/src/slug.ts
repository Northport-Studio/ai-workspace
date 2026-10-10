/** Lowercase, non-alphanumerics to `-`, trimmed. Matches the design prototype. */
export function slugify(text: string, max = 28): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, max)
		.replace(/-$/, "");
}

/** A runner's name, as `CreateRunnerBody` accepts it: 3 to 40 lowercase letters, numbers and dashes, with a letter or number at each end. */
export const RUNNER_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

/** What the register dialog makes of typed text: `Müller's PC_01` → `mullers-pc-01`. Accents are dropped, apostrophes too. */
export function runnerName(text: string): string {
	return slugify(
		text
			.normalize("NFKD")
			.replace(/[\u0300-\u036f]/g, "")
			.replace(/['’]/g, ""),
		40,
	);
}

/** Directory names a container may not take inside a workspace home. */
export const RESERVED_CONTAINER_SLUGS = new Set(["canvas", "uploads", "contexts", "repos", "workspace", "sheets", "prototypes"]);

export function isValidContainerSlug(slug: string): boolean {
	return /^[a-z0-9][a-z0-9-]{0,27}$/.test(slug) && !RESERVED_CONTAINER_SLUGS.has(slug);
}

/** Container title: first sentence of the instructions, at most 42 characters. */
export function titleFromInstructions(instructions: string): string {
	const first = instructions.trim().split(/[.\n]/)[0]?.trim() ?? "";
	return (first || "New project").slice(0, 42);
}

export const containerBranch = (slug: string): string => `ctr/${slug}`;
