declare global {
	namespace App {}

	interface ImportMetaEnv {
		readonly VITE_PUBLIC_API_URL?: string;
		/** The build's version, when the build sets it; feedback says which version it came from. */
		readonly VITE_APP_VERSION?: string;
	}
}

export {};
