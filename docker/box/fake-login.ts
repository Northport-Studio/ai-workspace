#!/usr/bin/env bun
/**
 * Imitates an agent CLI's interactive sign-in for tests: prints an
 * authorisation URL the way Claude Code does, waits for the pasted code, and
 * writes a credentials file. The code `letmein` succeeds as fake@example.com,
 * `letmein as <name>` as <name>@example.com (another provider account); anything
 * else is refused once and can be retried.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.FAKE_AGENT_CREDS ?? join(process.env.HOME ?? ".", ".fake-agent");
process.stdout.write("\x1b[2J\x1b[H Welcome to Fake Agent\r\n\r\n Choose the text style that looks best with your terminal (theme)\r\n");
await new Promise((r) => setTimeout(r, 80));
process.stdout.write("\r\n Browser didn't open? Use the url below to sign in:\r\n\r\n https://claude.ai/oauth/authorize?code=true&client_id=fake&state=xyz\r\n\r\n Paste code here if prompted > ");

const decoder = new TextDecoder();
let buffer = "";
for await (const chunk of Bun.stdin.stream()) {
	buffer += decoder.decode(chunk);
	// A terminal sends Enter as \r.
	const end = buffer.search(/[\r\n]/);
	if (end === -1) continue;
	const line = buffer.slice(0, end).trim();
	buffer = buffer.slice(end + 1);
	if (!line) continue;
	const as = /^letmein(?: as ([a-z0-9-]{1,40}))?$/.exec(line);
	if (as) {
		const name = as[1] ?? "fake";
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "credentials.json"), JSON.stringify({ account: `${name}@example.com`, token: "fake-oauth-token", issuedAt: Date.now() }));
		// Where Claude Code says who signed in: the runner reads it the same way.
		writeFileSync(join(dir, ".claude.json"), JSON.stringify({ oauthAccount: { accountUuid: `fake-${name}`, emailAddress: `${name}@example.com` } }));
		process.stdout.write("\r\n Login successful. Press Enter to continue…\r\n");
		process.exit(0);
	}
	process.stdout.write("\r\n Invalid code. Paste code here if prompted > ");
}
