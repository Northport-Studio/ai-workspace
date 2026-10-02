declare global {
	namespace App {}

	interface ImportMetaEnv {
		readonly VITE_PUBLIC_API_URL?: string;
	}
}

export {};
