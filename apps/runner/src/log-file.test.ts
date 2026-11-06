/** A runner in a terminal keeps its log in a file too, started again past 10 MB; `setDebug` turns on what `--debug` names. */
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { debugging, log, logToFile, redact, setDebug } from "./log.ts";

const dir = mkdtempSync(join(tmpdir(), "yard-log-"));
afterAll(() => logToFile(join(dir, "off", "unused.log")));

test("every line also goes to the file, redacted", () => {
	const file = join(dir, "logs", "runner.log");
	logToFile(file);
	redact("supersecret-token-123");
	log.error("container_setup_failed", { slug: "p", output: "fatal: https://x:supersecret-token-123@github.com/a/b.git" });
	const text = readFileSync(file, "utf8");
	expect(text).toContain('"tag":"container_setup_failed"');
	expect(text).not.toContain("supersecret-token-123");
});

test("a file past 10 MB starts again, the old one kept as .1", () => {
	const file = join(dir, "big.log");
	writeFileSync(file, "x".repeat(10 * 1024 * 1024));
	logToFile(file);
	log.info("after_rotation");
	expect(statSync(`${file}.1`).size).toBe(10 * 1024 * 1024);
	expect(readFileSync(file, "utf8")).toContain("after_rotation");
});

test("setDebug: git, true and off", () => {
	setDebug("git");
	expect(debugging("git")).toBe(true);
	setDebug("off");
	expect(debugging("git")).toBe(false);
	setDebug("1");
	expect(debugging("git")).toBe(true);
	setDebug(undefined);
	expect(debugging("git")).toBe(false);
});
