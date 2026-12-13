import type { ComposerCommand } from "@yard/shared/ui/app/composer-assist.ts";

/**
 * What `/` offers in an answer box: `/screenshot` where the screen can be captured, and, on a thread that has
 * comments, `/resolve` or `/reopen`. The chat composer's tool row, in a comment.
 */
export function commentCommands(opts: { screenshot?: () => void; resolved?: boolean; onresolve?: (resolved: boolean) => void }): ComposerCommand[] {
	const commands: ComposerCommand[] = [];
	if (opts.screenshot) commands.push({ name: "screenshot", summary: "Attach a picture of a screen, window or tab", run: opts.screenshot });
	if (opts.onresolve) {
		const resolve = opts.onresolve;
		commands.push(opts.resolved ? { name: "reopen", summary: "Open this thread again", run: () => resolve(false) } : { name: "resolve", summary: "Mark this thread resolved", run: () => resolve(true) });
	}
	return commands;
}
