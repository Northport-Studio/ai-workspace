#!/usr/bin/env bun
/**
 * Imitates an agent CLI's interactive sign-in for tests: prints an
 * authorisation URL the way Claude Code does, waits for the pasted code, and
 * writes a credentials file. The code `letmein` succeeds as fake@example.com,
 * `letmein as <name>` as <name>@example.com (another provider account); anything
 * else is refused once and can be retried.
 *
 * Like the real CLI it reads keys one at a time on its terminal and draws
 * what is typed itself (Backspace works, Ctrl+C quits), so a person can type
 * the code in the sign-in's terminal instead of pasting it into Yard.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.FAKE_AGENT_CREDS ?? join(process.env.HOME ?? ".", ".fake-agent");
process.stdout.write("\x1b[2J\x1b[H Welcome to Fake Agent\r\n\r\n Choose the text style that looks best with your terminal (theme)\r\n");
await new Promise((r) => setTimeout(r, 80));
process.stdout.write("\r\n Browser didn't open? Use the url below to sign in:\r\n\r\n https://claude.ai/oauth/authorize?code=true&client_id=fake&state=xyz\r\n\r\n Paste code here if prompted > ");

const tty = !!process.stdin.isTTY;
if (tty) process.stdin.setRawMode(true);

/** Typed keys in, whole lines out: the program draws what is typed, as a TUI in raw mode does. */
async function* lines(): AsyncGenerator<string> {
	const decoder = new TextDecoder();
	let line = "";
	for await (const chunk of Bun.stdin.stream()) {
		for (const key of decoder.decode(chunk)) {
			// A terminal sends Enter as \r.
			if (key === "\r" || key === "\n") {
				yield line.trim();
				line = "";
			} else if (key === "\x7f" || key === "\b") {
				if (line && tty) process.stdout.write("\b \b");
				line = line.slice(0, -1);
			} else if (key === "\x03") {
				process.stdout.write("\r\n Cancelled.\r\n");
				process.exit(130);
			} else if (key >= " ") {
				line += key;
				if (tty) process.stdout.write(key);
			}
		}
	}
}

for await (const line of lines()) {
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
