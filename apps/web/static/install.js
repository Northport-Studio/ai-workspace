// The browser's offer to install Yard (`beforeinstallprompt`, Chromium) comes once, early, often before the app has
// drawn anything. It is held here so the phone shell's own Add to home screen card (lib/shell/phone/install.svelte.ts)
// can show it later, in place of the browser's bar. A file of its own: the page's CSP allows only the app's scripts.
window.addEventListener("beforeinstallprompt", function (event) {
	event.preventDefault();
	window.__yardInstall = event;
	window.dispatchEvent(new Event("yard:installable"));
});
window.addEventListener("appinstalled", function () {
	window.__yardInstall = null;
});
