import { posix } from "node:path";
import type { BoxDriver } from "../box/driver.ts";
import { redact } from "../log.ts";

/**
 * GitHub access for one process in a box: an agent's turn, or a terminal's shell. `gh` reads `GH_TOKEN`, other
 * tools `GITHUB_TOKEN`, and git asks `askpass.sh`, which answers with `YARD_GIT_TOKEN`. All of it is the
 * environment of that process and its children: nothing is written to the workspace home, to git's config or to
 * a log (the token is added to what the log scrubs).
 */
export function gitToolingEnv(driver: BoxDriver, github: { token: string; host?: string } | undefined, opts: { gh?: boolean } = {}): Record<string, string> {
	if (!github?.token) return {};
	redact(github.token);
	// An agent's turn gets git only (`gh: false`): pull requests are managed in Yard, never with `gh`. Its `gh` has
	// no token and an empty config directory, so it cannot sign in from a stray `hosts.yml` either.
	const gh = opts.gh ?? true;
	return {
		...(gh ? { GH_TOKEN: github.token, GITHUB_TOKEN: github.token } : {}),
		YARD_GIT_TOKEN: github.token,
		// `askpass.sh` answers only a prompt for this host: a remote rewritten to another one gets no token.
		YARD_GIT_HOST: github.host ?? "",
		GIT_ASKPASS: posix.join(driver.toolsDir, "askpass.sh"),
		// A token that does not reach a repository fails the command; it never waits at a prompt nobody sees.
		GIT_TERMINAL_PROMPT: "0",
		GH_PROMPT_DISABLED: "1",
	};
}
