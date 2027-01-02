/**
 * Playwright on Windows. Its browser driver hangs in Bun there, so the driver runs in a Node process of its own and
 * this process only holds the client, over pipes (Playwright's own out-of-process mode). Node is `E2E_NODE`, else
 * `node` on the PATH. Linux and macOS start the browser in this process as before.
 */
import { createRequire } from "node:module";
import type { BrowserType } from "@playwright/test";

interface Driver {
	playwright: { chromium: BrowserType };
	stop(): Promise<void>;
}

/** Chromium through a Node process; `stop` ends that process. */
export async function nodeChromium(): Promise<{ chromium: BrowserType; stop(): Promise<void> }> {
	const node = process.env.E2E_NODE || Bun.which("node");
	if (!node) throw new Error("the browser tests need Node on Windows: install it, or set E2E_NODE to a node.exe");
	// playwright-core is Playwright's dependency, not ours: found from there.
	const fromPlaywright = createRequire(createRequire(import.meta.path).resolve("@playwright/test"));
	const { oop } = fromPlaywright("playwright-core/lib/coreBundle") as { oop: { start(env?: Record<string, string>): Promise<Driver> } };
	// The driver is started with this process's program (`fork`): Node for that one call.
	const own = process.execPath;
	process.execPath = node;
	try {
		const starting = oop.start({});
		process.execPath = own;
		const { playwright, stop } = await starting;
		return { chromium: playwright.chromium, stop };
	} finally {
		process.execPath = own;
	}
}
