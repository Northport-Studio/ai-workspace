import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal as Xterm } from "@xterm/xterm";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { WS_URL } from "#lib/env.ts";
import { directFailed, directTicket } from "#lib/realtime/direct.ts";
import { errorText } from "#lib/format/nav.ts";
import { appearance, themeVar } from "#lib/state/appearance.svelte.ts";
import { TerminalClient } from "./client.ts";

/** The terminal's colours from the theme variables, light or dark, whichever is shown. */
function terminalTheme() {
	const background = themeVar("--surface", "#ffffff");
	return {
		background,
		foreground: themeVar("--text", "#1b211e"),
		cursor: themeVar("--accent-text", "#4f630c"),
		cursorAccent: background,
		selectionBackground: themeVar("--surface-active", "#dfe3dc"),
		selectionForeground: themeVar("--text", "#1b211e"),
		black: themeVar("--gray-12"),
		red: themeVar("--danger-text"),
		green: themeVar("--ok-text"),
		yellow: themeVar("--warn-text"),
		blue: themeVar("--info-text"),
		magenta: themeVar("--code-tag"),
		cyan: themeVar("--info-text"),
		white: themeVar("--gray-11"),
		brightBlack: themeVar("--gray-11"),
		brightRed: themeVar("--danger-text"),
		brightGreen: themeVar("--ok-text"),
		brightYellow: themeVar("--warn-text"),
		brightBlue: themeVar("--info-text"),
		brightMagenta: themeVar("--code-tag"),
		brightCyan: themeVar("--info-text"),
		brightWhite: themeVar("--gray-12"),
	};
}

/** Yard's own fallback for the boxes, blocks and symbols agent TUIs draw (`terminal-symbols.css`). */
const SYMBOLS = "Yard Terminal Symbols";

/**
 * Loads the symbol fallback before the terminal measures and draws: a face that arrives later leaves what was drawn
 * with whatever stood in for it. Never waits long, and a failure only leaves the other fallbacks.
 */
async function loadSymbols(): Promise<void> {
	await Promise.race([document.fonts?.load(`14px "${SYMBOLS}"`, "╭▛⏺⎿").catch(() => []), new Promise((resolve) => setTimeout(resolve, 1_500))]);
}

/**
 * The terminal's font: the theme's monospace face, then Yard's symbol fallback and faces that have the symbols agent
 * TUIs draw with (⏺ ⎿ ✻ ✳ ▐▛), which the theme's face lacks, before the generic one. Without them each symbol comes
 * from whatever font the browser finds, at another width, and the text after it shifts.
 */
function terminalFont(): string {
	const theme = themeVar("--font-mono", "monospace").split(",").map((face) => face.trim()).filter((face) => face && face !== "monospace");
	return [...theme, `"${SYMBOLS}"`, '"DejaVu Sans Mono"', '"Cascadia Mono"', "Consolas", '"Noto Sans Mono"', '"Noto Sans Symbols 2"', '"Apple Symbols"', '"Segoe UI Symbol"', "monospace"].join(", ");
}

/** On a Mac the clipboard keys are ⌘C / ⌘V, and Ctrl+C / Ctrl+V stay the shell's. */
export const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Puts text on the clipboard; where the browser refuses the async clipboard, the old copy command does it. */
async function writeClipboard(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const area = document.createElement("textarea");
		area.value = text;
		area.setAttribute("readonly", "");
		area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
		document.body.appendChild(area);
		const focused = document.activeElement as HTMLElement | null;
		area.select();
		let ok = false;
		try {
			ok = document.execCommand("copy");
		} catch {
			ok = false;
		}
		area.remove();
		focused?.focus();
		return ok;
	}
}

/**
 * One terminal on screen: the xterm instance, the shell it is attached to on
 * the runner and the status line shown over it. Everyone with edit access
 * shares the same shells per workspace (and per container).
 */
export class TerminalSession {
	/** Status line shown over the terminal; null while the shell is attached. */
	message = $state<string | null>("Starting shell…");
	/** The status line offers Reconnect. */
	canReconnect = $state(false);
	/** A short confirmation shown over the terminal for a moment: "Copied". */
	notice = $state<string | null>(null);
	/** Text is selected in the terminal (Copy has something to copy). */
	hasSelection = $state(false);
	/** Attached straight to the runner's own address rather than through the API. */
	direct = $state(false);
	#directNow = false;

	#term: Xterm | null = null;
	#fit: FitAddon | null = null;
	#client: TerminalClient | null = null;
	#observer: ResizeObserver | null = null;
	#host: HTMLElement | null = null;
	#disposed = false;
	#unsubscribeTheme: (() => void) | null = null;
	#noticeTimer: ReturnType<typeof setTimeout> | null = null;
	/** The browser lets this page read the clipboard without asking. Otherwise the paste keys are left to the browser's own paste. */
	#mayRead = false;

	constructor(
		private readonly workspaceId: string,
		private readonly container: string | null,
		/** Which of the place's terminals to attach to; without it, the first one. */
		private readonly terminalId?: () => Promise<string>,
		/** Always through the API, never straight to the runner (a sign-in's terminal: it is in no workspace). */
		private readonly relayOnly = false,
		/** An agent's TUI: rows close up (line height 1) so the box and block characters it draws with the font join. */
		private readonly agent = false,
	) {}

	/** Loads xterm, mounts it in `host` and attaches to the shell. */
	async mount(host: HTMLElement): Promise<void> {
		this.#host = host;
		try {
			const [{ Terminal }, { FitAddon }, { Unicode11Addon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit"), import("@xterm/addon-unicode11"), import("@xterm/xterm/css/xterm.css"), import("./terminal-symbols.css").then(loadSymbols)]);
			if (this.#disposed) return;
			const term = new Terminal({
				fontFamily: terminalFont(),
				fontSize: 14,
				// The DOM renderer draws box and block characters with the font: they join across rows only at line height 1,
				// which an agent's TUI (boxes, logos) needs. A shell gets a little air.
				lineHeight: this.agent ? 1 : 1.2,
				cursorBlink: !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
				scrollback: 10_000,
				// The Unicode 11 widths (`term.unicode`) are a proposed API.
				allowProposedApi: true,
				theme: terminalTheme(),
			});
			this.#unsubscribeTheme = appearance.subscribe(() => {
				term.options.theme = terminalTheme();
			});
			const fit = new FitAddon();
			term.loadAddon(fit);
			// Character widths as the agent CLIs' TUIs count them (Unicode 11): with the default (6) every emoji and symbol
			// they print is one cell short, and what follows lands on top of it.
			term.loadAddon(new Unicode11Addon());
			term.unicode.activeVersion = "11";
			term.open(host);
			this.#term = term;
			this.#fit = fit;
			this.#measure();

			const client = new TerminalClient({
				resolveUrl: (size) => this.#resolve(size),
				onOutput: (bytes) => term.write(bytes),
				onSystem: (message) => term.writeln(`\r\n\x1b[2m${message}\x1b[0m`),
				onState: (state, detail) => this.#state(state, detail),
				onDirectFailed: () => directFailed(this.workspaceId),
			});
			this.#client = client;
			term.onData((data) => client.write(data));
			term.onSelectionChange(() => (this.hasSelection = term.hasSelection()));
			term.attachCustomKeyEventHandler((event) => this.#key(event));
			this.#watchClipboardPermission();
			term.onResize(({ cols, rows }) => client.resize(cols, rows));
			client.connect(term.cols, term.rows);

			this.#observer = new ResizeObserver(() => this.#measure());
			this.#observer.observe(host);
		} catch (err) {
			if (this.#disposed) return;
			this.message = `The terminal could not be loaded. ${errorText(err)}`;
			this.canReconnect = false;
		}
	}

	/** Asks the API for this workspace's (or container's) terminal; it answers with the open one when there is one. */
	async #resolve(size: { cols: number; rows: number }): Promise<string | { url: string; protocols: string[]; direct: true }> {
		try {
			const terminal = this.terminalId ? { id: await this.terminalId() } : await unwrap(api.POST("/v1/workspaces/{ws}/terminals", { params: { path: { ws: this.workspaceId } }, body: this.container ? { container: this.container } : {} }));
			// Straight to the runner when it has an address of its own; the ticket rides in the subprotocol, never in the URL.
			const direct = this.relayOnly ? null : await directTicket(this.workspaceId, { purpose: "terminal", terminalId: terminal.id, ...(this.container ? { container: this.container } : {}) });
			this.#directNow = !!direct;
			if (direct) return { url: `${direct.url.replace(/^http/, "ws")}/terminals/${terminal.id}`, protocols: [`yard-ticket.${direct.ticket}`], direct: true };
			return `${WS_URL}/ws/terminals/${terminal.id}?cols=${size.cols}&rows=${size.rows}`;
		} catch (err) {
			const failure = err as ApiRequestError;
			// Offline runners come back; a refusal (viewer, no access) does not change by waiting.
			const fatal = failure instanceof ApiRequestError && (failure.status === 403 || failure.status === 404);
			throw { fatal, message: failure?.code === "runner_offline" ? "runner_offline" : errorText(err) };
		}
	}

	#state(state: "connecting" | "open" | "waiting" | "ended", detail?: string): void {
		if (this.#disposed) return;
		if (state === "open") {
			// Every attach replays the shell's recent output, and after a runner restart it is a new shell: start from a
			// blank screen, or each reconnect stacks the replay (a prompt per restart) on what is already there. Written
			// in the stream (RIS) rather than `reset()`, so output still queued from the old socket cannot land after it.
			this.#term?.write("\x1bc");
			this.direct = this.#directNow;
			this.message = null;
			this.canReconnect = false;
		} else if (state === "connecting") {
			// A reconnect keeps what is on screen visible unless a message is already up.
			if (this.message !== null) this.message = this.message === "The shell exited." ? "Starting shell…" : this.message;
		} else if (state === "waiting") {
			this.message = detail === "runner_offline" ? "Computer offline. The terminal comes back when it reconnects." : "Connection lost. Trying again…";
			this.canReconnect = true;
		} else {
			this.message = detail ?? "The shell exited.";
			this.canReconnect = true;
		}
	}

	// ── Clipboard ───────────────────────────────────────────────────────

	#watchClipboardPermission(): void {
		// Not every browser knows the permission by name; those keep to their own paste.
		void navigator.permissions
			?.query({ name: "clipboard-read" as PermissionName })
			.then((status) => {
				this.#mayRead = status.state === "granted";
				status.onchange = () => (this.#mayRead = status.state === "granted");
			})
			.catch(() => {});
	}

	/**
	 * Clipboard keys, before xterm turns them into input. Returning false keeps the key from the shell.
	 * Copy: Ctrl+Shift+C always; Ctrl+C (⌘C on a Mac) when text is selected, so without a selection Ctrl+C is still the interrupt.
	 * Paste: Ctrl+V (⌘V on a Mac) and Ctrl+Shift+V.
	 */
	#key(event: KeyboardEvent): boolean {
		const key = event.key.toLowerCase();
		if (event.altKey || (key !== "c" && key !== "v")) return true;
		const plain = (MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.shiftKey;
		const shifted = event.ctrlKey && event.shiftKey && !event.metaKey;
		if (!plain && !shifted) return true;
		if (key === "c") {
			if (plain && !this.#term?.hasSelection()) return true;
			// Swallowed on keyup too, and the browser's own shortcut (Ctrl+Shift+C opens the inspector) does not run.
			event.preventDefault();
			if (event.type === "keydown") void this.copy({ clear: plain });
			return false;
		}
		if (this.#mayRead) {
			event.preventDefault();
			if (event.type === "keydown") void this.paste();
		}
		// Otherwise the key goes on to the browser, whose paste event xterm takes (no permission needed for that).
		return false;
	}

	#say(text: string): void {
		this.notice = text;
		if (this.#noticeTimer) clearTimeout(this.#noticeTimer);
		this.#noticeTimer = setTimeout(() => (this.notice = null), 1400);
	}

	/** Copies the selection. `clear` drops the selection afterwards, so the next Ctrl+C is the interrupt again. */
	async copy(options: { clear?: boolean } = {}): Promise<boolean> {
		const term = this.#term;
		const text = term?.getSelection() ?? "";
		if (!term || !text) return false;
		const ok = await writeClipboard(text);
		if (this.#disposed) return ok;
		if (ok && options.clear) term.clearSelection();
		this.#say(ok ? "Copied" : "The browser did not allow copying");
		return ok;
	}

	/** Pastes the clipboard into the shell (as a bracketed paste when the program asked for that). False when the browser will not hand the clipboard over. */
	async paste(): Promise<boolean> {
		const term = this.#term;
		if (!term) return false;
		try {
			const text = await navigator.clipboard.readText();
			if (this.#disposed) return false;
			if (text) term.paste(text);
			term.focus();
			return true;
		} catch {
			if (!this.#disposed) this.#say(`Press ${MAC ? "⌘V" : "Ctrl+V"} to paste`);
			return false;
		}
	}

	selectAll(): void {
		this.#term?.selectAll();
	}

	/** Clears the screen and the scrollback; the line being typed stays. */
	clear(): void {
		this.#term?.clear();
	}

	focus(): void {
		this.#term?.focus();
	}

	/** Fits the terminal to its box. Skipped while it is hidden (a 0×0 box would shrink the shell to nothing). */
	#measure(): void {
		const host = this.#host;
		if (!host || !this.#fit || host.clientWidth < 20 || host.clientHeight < 10) return;
		try {
			this.#fit.fit();
		} catch {
			// The renderer is not ready on the first frame; the observer calls again.
		}
	}

	/** The panel was shown or resized. */
	activate(focus = true): void {
		this.#measure();
		if (focus) this.#term?.focus();
	}

	reconnect(): void {
		this.message = "Starting shell…";
		this.canReconnect = false;
		this.#client?.retry();
	}

	dispose(): void {
		this.#disposed = true;
		this.#unsubscribeTheme?.();
		if (this.#noticeTimer) clearTimeout(this.#noticeTimer);
		this.#observer?.disconnect();
		this.#client?.dispose();
		this.#term?.dispose();
		this.#term = null;
	}
}
