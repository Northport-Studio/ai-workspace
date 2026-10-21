import { describe, expect, test } from "bun:test";
import { loadEnv } from "./env.ts";

describe("loadEnv hosted by Yard", () => {
	test("takes the web's address from Yard: the browser calls the api through the web's /api", () => {
		const env = loadEnv({ YARD_APP_WEB_URL: "https://web-ws.example.com/", PUBLIC_URL: "https://api-ws.example.com" });
		expect(env.PUBLIC_WEB_URL).toBe("https://web-ws.example.com");
		expect(env.WEB_ORIGINS).toEqual(["https://web-ws.example.com"]);
		expect(env.PUBLIC_API_URL).toBe("https://web-ws.example.com/api");
	});

	test("what is set explicitly wins", () => {
		const env = loadEnv({ YARD_APP_WEB_URL: "https://web-ws.example.com", PUBLIC_API_URL: "https://api.example.com", PUBLIC_WEB_URL: "https://app.example.com", WEB_ORIGINS: "https://app.example.com,https://other.example.com" });
		expect(env.PUBLIC_API_URL).toBe("https://api.example.com");
		expect(env.PUBLIC_WEB_URL).toBe("https://app.example.com");
		expect(env.WEB_ORIGINS).toEqual(["https://app.example.com", "https://other.example.com"]);
	});

	test("not hosted: the local defaults", () => {
		const env = loadEnv({});
		expect(env.PUBLIC_API_URL).toBe("http://localhost:8787");
		expect(env.WEB_ORIGINS).toEqual(["http://localhost:5173"]);
	});
});
