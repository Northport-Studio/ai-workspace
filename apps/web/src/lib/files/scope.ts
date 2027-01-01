/**
 * The `[scope]` of `/[org]/[scope]/…`: a project's key, or `all` for every project of the org. Files and Apps read it
 * the same way, so a project is found by its key (any case) or, before it has one, by its slug.
 */
import type { Project } from "@yard/shared/contract";

export const ALL_SCOPE = "all";

/** The project a scope names; null for `all`, undefined for a scope no project has (the page says so). */
export function projectOfScope(projects: readonly Project[], scope: string): Project | null | undefined {
	if (scope.toLowerCase() === ALL_SCOPE) return null;
	const want = scope.toLowerCase();
	return projects.find((p) => p.key?.toLowerCase() === want) ?? projects.find((p) => p.slug === scope);
}

/** The scope a project's links use: its key, else its slug. */
export const scopeOf = (project: Pick<Project, "key" | "slug">): string => project.key ?? project.slug;
