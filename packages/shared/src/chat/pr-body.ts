/**
 * The description of a project's pull request. The API writes it for an ordinary workspace; a private runner writes it
 * from its own files (`git.prBody` on the direct session, docs/security.md → Private mode) and the browser hands it to
 * the API once, to open the pull request with. Both use this, so a pull request reads the same either way.
 */

/** The agent's last report is cut to this many characters. */
const REPORT_CHARS = 6_000;
const SPEC_CHARS = 12_000;
const REQUEST_CHARS = 4_000;

/** What the agent said when it last finished work, as a reviewer reads it: without the buttons its reply ends with. */
export function prReport(text: string): string {
	const clean = text.replace(/```json chat-(?:questions|actions)[\s\S]*?```/g, "").trim();
	return clean.length > REPORT_CHARS ? `${clean.slice(0, REPORT_CHARS)}…` : clean;
}

export interface PrBodyInput {
	/** Where the pull request comes from: the project, its workspace, and who opened it. */
	header: string;
	/** The agent's report (`prReport`), or "". */
	report: string;
	branch: string;
	base: string;
	stats: { commits: number; additions: number; deletions: number };
	/** Commit subjects, newest first. */
	commits: string[];
	/** The spec as Markdown, or "". */
	spec: string;
	/** The project's request, shown when it has no spec. */
	instructions: string;
}

export function prBody(input: PrBodyInput): string {
	const { stats } = input;
	const spec = input.spec.trim();
	const request = input.instructions.trim();
	return [
		input.header,
		input.report ? `## Summary\n\n${input.report}` : "",
		input.commits.length ? `## Commits\n\n${stats.commits} ${stats.commits === 1 ? "commit" : "commits"} on \`${input.branch}\` against \`${input.base}\`, +${stats.additions} −${stats.deletions}.\n\n${input.commits.map((c) => `- ${c.split("\n")[0]}`).join("\n")}` : "",
		spec ? `<details>\n<summary>Spec</summary>\n\n${spec.slice(0, SPEC_CHARS)}\n\n</details>` : request ? `<details>\n<summary>Request</summary>\n\n${request.slice(0, REQUEST_CHARS)}\n\n</details>` : "",
	]
		.filter(Boolean)
		.join("\n\n");
}
