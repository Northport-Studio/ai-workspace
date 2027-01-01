declare global {
	namespace App {}

	interface ImportMetaEnv {
		readonly VITE_PUBLIC_API_URL?: string;
		/** The build's version, when the build sets it; feedback says which version it came from. */
		readonly VITE_APP_VERSION?: string;
		/** "on" shows the pricing page's paid buttons (trial, start); off (the default) they read "Free during beta". */
		readonly VITE_PUBLIC_BILLING?: string;
		/** The slug of Yard's own public status page, read for the site's status line ("yard" unless set). */
		readonly VITE_PUBLIC_STATUS_SLUG?: string;
	}
}

export {};
