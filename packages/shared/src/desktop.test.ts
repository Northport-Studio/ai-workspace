import { describe, expect, test } from "bun:test";
import { OFFICIAL_UPDATE_FEED, updateFeed } from "./desktop.ts";

describe("updateFeed: the desktop app's updates follow the server in use", () => {
	test("Yard online, This computer and no server yet use the official feed", () => {
		expect(updateFeed(null)).toBeNull();
		expect(updateFeed({ kind: "official", apiUrl: "https://api.useyard.app" })).toBe(OFFICIAL_UPDATE_FEED);
		// A local server publishes no desktop builds: it never becomes the feed, whatever its address.
		expect(updateFeed({ kind: "local", apiUrl: "http://127.0.0.1:8787" })).toBeNull();
		expect(updateFeed({ kind: "local", apiUrl: "http://127.0.0.1:8787" }, true)).toBe(OFFICIAL_UPDATE_FEED);
	});

	test("your own server over https is asked for its manifest", () => {
		expect(updateFeed({ kind: "custom", apiUrl: "https://api.yard.example.com" })).toBe("https://api.yard.example.com/v1/desktop/latest/latest.json");
		expect(updateFeed({ kind: "custom", apiUrl: "https://yard.example.com/api/" })).toBe("https://yard.example.com/api/v1/desktop/latest/latest.json");
		expect(updateFeed({ kind: "custom", apiUrl: "https://yard.example.com:8443/v1" })).toBe("https://yard.example.com:8443/v1/desktop/latest/latest.json");
		// Query and fragment are not carried into the feed.
		expect(updateFeed({ kind: "custom", apiUrl: "https://api.yard.example.com/?x=1#y" })).toBe("https://api.yard.example.com/v1/desktop/latest/latest.json");
	});

	test("an address the updater would refuse falls back to the official feed", () => {
		for (const apiUrl of ["http://yard.lan:8787", "https://user:pw@yard.example.com", "not a url", ""]) expect(updateFeed({ kind: "custom", apiUrl })).toBeNull();
	});
});
