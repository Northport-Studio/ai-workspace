// Theme, scale and font before the first paint, so a reload never flashes the other theme or size
// (lib/state/appearance.svelte.ts `readStored` is the same rule and keeps them in step afterwards).
// A file of its own, not an inline script in app.html: the page's CSP allows only the app's own scripts
// ("script-src 'self'"), and SvelteKit hashes only the inline scripts it writes itself. app.html loads it
// without async or defer, so it still runs before the body is drawn.
try {
	var root = document.documentElement;
	var theme = localStorage.getItem("yard:theme");
	var font = localStorage.getItem("yard:font");
	var scale = localStorage.getItem("yard:scale");
	// No scale yet: Comfortable (14px) for a browser that used Yard before Pane, Compact for a new one.
	if (scale !== "compact" && scale !== "comfortable")
		scale = localStorage.getItem("yard:text-size") !== null || localStorage.getItem("yard:preferences") !== null || theme !== null || font !== null ? "comfortable" : "compact";
	if (scale === "comfortable") root.dataset.scale = "comfortable";
	if (font === "dyslexic") font = "opendyslexic";
	if (font === "atkinson" || font === "opendyslexic") root.dataset.font = font;
	if (localStorage.getItem("yard:motion") === "reduce") root.dataset.motion = "reduce";
	// A stored theme that no longer exists shows the light or dark it was based on, with no flash
	// (appearance.svelte.ts holds the same table and rewrites the stored choice; a test keeps them in step).
	var RETIRED_THEMES = { win98: "light", aislop: "light", minimal: "light", saas: "light", web90s: "light", web2000s: "light", web2010s: "light", terminal: "dark", aqua: "light", enterprise: "light", xmin: "light" };
	if (Object.prototype.hasOwnProperty.call(RETIRED_THEMES, theme)) theme = RETIRED_THEMES[theme];
	if (theme === "light" || theme === "dark") {
		root.dataset.theme = theme;
		document.querySelector('meta[name="color-scheme"]').content = theme;
		// The bar colour follows the chosen theme, not the system's (Pane's --panel; app.html has both).
		document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
			m.content = theme === "dark" ? "#1b1b1a" : "#f3f2ef";
		});
	}
} catch (e) {}
