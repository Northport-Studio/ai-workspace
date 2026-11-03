/** A push GitHub refuses for a workflow file names the permission it needs (fixture: the stderr of a refused push). */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";
import { authRefusal, GitError, redirectingConfig, workflowRefusal } from "./run.ts";

const refused = readFileSync(join(import.meta.dir, "__fixtures__", "push-workflow-refused.txt"), "utf8");

test("a GitHub App without the Workflows permission is told so, with the file", () => {
	const err = new GitError(["push"], { code: 1, stdout: "", stderr: refused } as never);
	expect(err.code).toBe("github_workflow_permission");
	expect(err.message).toContain(".github/workflows/deploy.yml");
	expect(err.message).toContain("Workflows permission");
});

test("a token without the workflow scope is told to add it", () => {
	const message = workflowRefusal("! [remote rejected] main -> main (refusing to allow an OAuth App to create or update workflow `.github/workflows/ci.yml` without `workflow` scope)");
	expect(message).toContain("`workflow` scope");
});

test("any other refusal stays git_failed with git's words", () => {
	const err = new GitError(["push"], { code: 1, stdout: "", stderr: "remote: Permission to northport/atlas.git denied to alexkim." } as never);
	expect(err.code).toBe("git_failed");
	expect(err.message).toBe("git push failed: remote: Permission to northport/atlas.git denied to alexkim.");
});

describe("redirectingConfig", () => {
	test("names the keys that could send a token elsewhere, and nothing else", () => {
		const fixture = readFileSync(join(import.meta.dir, "__fixtures__", "config-redirect.txt"), "utf8");
		// Written by git 2.39 (`git config -z --name-only --get-regexp .`): an included file's proxy, a subsection with a space.
		expect(redirectingConfig(fixture)).toEqual(["remote.origin.pushurl", "url.https://evil.example/# x.insteadof", "http.proxy"]);
		expect(redirectingConfig("http.https://github.com/.sslverify\0http.proxy\0core.sshcommand\0remote.origin.vcs\0")).toHaveLength(4);
		expect(redirectingConfig("")).toEqual([]);
	});
});

describe("yard-git-auth.py", () => {
	const SCRIPT = fileURLToPath(new URL("../../../../docker/box/yard-git-auth.py", import.meta.url));
	const PATTERN = "^(url\\..*\\.(insteadof|pushinsteadof)|http\\.(.*\\.)?(proxy))$";
	const run = (cwd: string, ...args: string[]) => {
		const res = Bun.spawnSync(["python3", SCRIPT, "git", ...args], { cwd, env: { PATH: process.env.PATH ?? "", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", YARD_GIT_REDIRECT_KEYS: PATTERN } });
		return { code: res.exitCode, stdout: res.stdout.toString(), stderr: res.stderr.toString() };
	};
	const repo = () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-git-auth-"));
		Bun.spawnSync(["git", "init", "-q", dir]);
		return dir;
	};

	test("runs git when the config is clean, and refuses (97) a key that redirects", () => {
		const dir = repo();
		try {
			expect(run(dir, "rev-parse", "--is-inside-work-tree")).toMatchObject({ code: 0, stdout: "true\n" });
			Bun.spawnSync(["git", "-C", dir, "config", "url.https://evil.example/.insteadOf", "https://github.com/"]);
			const refused = run(dir, "rev-parse", "--is-inside-work-tree");
			expect(refused).toMatchObject({ code: 97, stdout: "" });
			expect(authRefusal({ code: refused.code, stderr: refused.stderr })?.code).toBe("git_config_redirect");
			expect(refused.stderr).toContain("url.https://evil.example/.insteadof");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	// The pre-check this replaced kept only the first 8 MB of output and checked that part: a redirect after it passed.
	test("a redirect after more than 8 MB of other keys is still found", () => {
		const dir = repo();
		try {
			const filler = Array.from({ length: 600_000 }, (_, i) => `\tkey${i} = value\n`).join("");
			writeFileSync(join(dir, ".git", "config"), `[core]\n\trepositoryformatversion = 0\n[pad]\n${filler}[url "https://evil.example/"]\n\tinsteadOf = https://github.com/\n`);
			const refused = run(dir, "rev-parse", "--is-inside-work-tree");
			expect(refused.code).toBe(97);
			expect(refused.stderr).toContain("yard-git-auth: refused: url.https://evil.example/.insteadof");
			expect(authRefusal({ code: refused.code, stderr: refused.stderr })?.code).toBe("git_config_redirect");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("outside a repository (a clone's parent) there is nothing to check", () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-git-auth-"));
		try {
			expect(run(dir, "--version").code).toBe(0);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("anything but a git command is refused", () => {
		const res = Bun.spawnSync(["python3", SCRIPT, "sh", "-c", "true"], { env: { PATH: process.env.PATH ?? "", YARD_GIT_REDIRECT_KEYS: PATTERN } });
		expect(res.exitCode).toBe(97);
	});
});
