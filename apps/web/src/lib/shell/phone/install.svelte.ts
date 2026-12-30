/**
 * Add to home screen (O54): the phone shell's own card in place of the browser's bar.
 *
 * - Chromium offers an install (`beforeinstallprompt`): `static/install.js` holds it from the first moment, and the
 *   card's Install opens the browser's dialog.
 * - Safari on an iPhone or iPad has no such offer: the card says how (Share, then Add to Home Screen).
 * - Never when Yard already runs installed, and not again for 30 days once someone says Not now.
 */

/** What the card offers: the browser's dialog, the iPhone's steps, or nothing. */
export type InstallKind = "prompt" | "ios" | null;

/** The browser's held offer (`BeforeInstallPromptEvent`, not in the DOM types). */
export interface InstallPromptEvent {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** When the person last said Not now (ms since the epoch). */
export const INSTALL_DISMISSED_KEY = "yard:install-dismissed";
const QUIET_MS = 30 * 24 * 60 * 60 * 1000;

/** An iPhone, iPod or iPad (an iPad says it is a Mac with a touch screen). */
export function isIos(userAgent: string, maxTouchPoints = 0): boolean {
	return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** Whether a Not now said at `stored` still holds at `now`. */
export function quiet(stored: string | null, now: number): boolean {
	const at = Number(stored);
	return stored !== null && Number.isFinite(at) && now - at < QUIET_MS;
}

/** What to offer: nothing when installed, the held offer when there is one, the steps on iOS (Safari only installs). */
export function installKind(o: { standalone: boolean; prompt: boolean; ios: boolean; inAppBrowser?: boolean }): InstallKind {
	if (o.standalone) return null;
	if (o.prompt) return "prompt";
	if (o.ios && !o.inAppBrowser) return "ios";
	return null;
}

/** Browsers inside another app (and Chrome or Firefox on iOS) cannot add to the home screen. */
const IN_APP = /CriOS|FxiOS|EdgiOS|FBAN|FBAV|Instagram|Line\/|GSA\//;

type InstallWindow = Window & { __yardInstall?: InstallPromptEvent | null; navigator: Navigator & { standalone?: boolean } };

export class InstallOffer {
	/** What the card offers now. */
	kind = $state<InstallKind>(null);
	/** Said Not now (this visit or within 30 days). */
	dismissed = $state(false);
	/** The browser's dialog is open. */
	busy = $state(false);
	#event: InstallPromptEvent | null = null;
	#storage: Pick<Storage, "getItem" | "setItem"> | null = null;

	get visible(): boolean {
		return this.kind !== null && !this.dismissed;
	}

	/** Follows the window's offer; the returned function stops. */
	watch(win: Window = window): () => void {
		const w = win as InstallWindow;
		try {
			this.#storage = w.localStorage;
			this.dismissed = quiet(this.#storage.getItem(INSTALL_DISMISSED_KEY), Date.now());
		} catch {
			this.#storage = null;
		}
		const standalone = () => w.matchMedia?.("(display-mode: standalone)").matches === true || w.navigator.standalone === true;
		const ua = w.navigator.userAgent;
		const pick = () => {
			this.#event = w.__yardInstall ?? null;
			this.kind = installKind({ standalone: standalone(), prompt: !!this.#event, ios: isIos(ua, w.navigator.maxTouchPoints), inAppBrowser: IN_APP.test(ua) });
		};
		const installed = () => {
			this.#event = null;
			this.kind = null;
		};
		pick();
		w.addEventListener("yard:installable", pick);
		w.addEventListener("appinstalled", installed);
		return () => {
			w.removeEventListener("yard:installable", pick);
			w.removeEventListener("appinstalled", installed);
		};
	}

	/** Opens the browser's dialog; a refusal there counts as Not now. */
	async install(): Promise<void> {
		const event = this.#event;
		if (!event || this.busy) return;
		this.busy = true;
		try {
			await event.prompt();
			const { outcome } = await event.userChoice;
			// The offer is spent either way: the browser fires a new one if it may ask again.
			this.#event = null;
			this.kind = null;
			if (outcome === "dismissed") this.dismiss();
		} finally {
			this.busy = false;
		}
	}

	/** Not now: hidden for 30 days. */
	dismiss(): void {
		this.dismissed = true;
		try {
			this.#storage?.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
		} catch {
			// Private mode: hidden for this visit only.
		}
	}

	/** The design system draws the card as each browser shows it. */
	preview(kind: InstallKind): void {
		this.#event = null;
		this.kind = kind;
		this.dismissed = false;
	}
}
