import { describe, expect, test } from "bun:test";
import {
  classifyAddress,
  checkUrlShape,
  pinnedLookup,
  secureFetch,
  type AddressClass,
  type PinnedRequest,
} from "./ssrf";

describe("classifyAddress", () => {
  test.each<[string, AddressClass]>([
    ["127.0.0.1", "loopback"],
    ["127.255.255.254", "loopback"],
    ["0.0.0.0", "unspecified"],
    ["10.0.0.1", "private"],
    ["172.15.255.255", "public"],
    ["172.16.0.1", "private"],
    ["172.31.255.255", "private"],
    ["172.32.0.1", "public"],
    ["192.168.1.1", "private"],
    ["100.64.0.1", "private"],
    ["169.254.1.1", "link_local"],
    ["169.254.169.254", "metadata"],
    ["8.8.8.8", "public"],
    ["::1", "loopback"],
    ["::", "unspecified"],
    ["fd00::1", "private"],
    ["fe80::1", "link_local"],
    ["fd00:ec2::254", "metadata"],
    ["::ffff:127.0.0.1", "loopback"],
    ["::ffff:7f00:1", "loopback"],
    ["::ffff:8.8.8.8", "public"],
    ["2606:4700::1111", "public"],
  ])("classifies %s as %s", (ip, expected) => {
    expect(classifyAddress(ip)).toBe(expected);
  });
});

describe("secureFetch", () => {
  const publicAnswer = [{ address: "93.184.216.34", family: 4 }];

  test("pins the first approved answer and resolves only once per hop", async () => {
    let lookups = 0;
    const sent: PinnedRequest[] = [];
    const response = await secureFetch("https://example.com/path", {}, { allowPrivate: false }, {
      resolve: async () => {
        lookups++;
        return lookups === 1 ? publicAnswer : [{ address: "127.0.0.1", family: 4 }];
      },
      send: async (request) => {
        sent.push(request);
        return new Response("ok");
      },
    });
    expect(await response.text()).toBe("ok");
    expect(lookups).toBe(1);
    expect(sent[0]!.address).toBe("93.184.216.34");
    expect(sent[0]!.url.hostname).toBe("example.com");
  });

  test("rejects a DNS set containing any private answer", async () => {
    await expect(secureFetch("https://example.com", {}, { allowPrivate: false }, {
      resolve: async () => [...publicAnswer, { address: "10.0.0.1", family: 4 }],
      send: async () => new Response("unreachable"),
    })).rejects.toThrow("private address 10.0.0.1");
  });

  test.each(["127.0.0.1", "10.1.2.3", "169.254.1.1", "169.254.169.254", "::ffff:7f00:1"])(
    "rejects redirects to %s",
    async (target) => {
      await expect(secureFetch("https://example.com", {}, { allowPrivate: false }, {
        resolve: async (hostname) => hostname === "example.com" ? publicAnswer : [{ address: target, family: target.includes(":") ? 6 : 4 }],
        send: async () => new Response(null, { status: 302, headers: { location: `http://${target.includes(":") ? `[${target}]` : target}/secret` } }),
      })).rejects.toThrow("Blocked request");
    },
  );

  test("bounds redirect loops", async () => {
    await expect(secureFetch("https://example.com", {}, { allowPrivate: false }, {
      resolve: async () => publicAnswer,
      send: async () => new Response(null, { status: 302, headers: { location: "/again" } }),
      maxRedirects: 2,
    })).rejects.toThrow("redirect limit of 2 exceeded");
  });

  test("permits private destinations for self-hosted policy", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("internal")) as unknown as typeof fetch;
    try {
      const response = await secureFetch("http://10.0.0.1", {}, { allowPrivate: true });
      expect(await response.text()).toBe("internal");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("pinnedLookup", () => {
  test("answers { all: true } with an array so Happy Eyeballs can sort it", () => {
    let result: unknown;
    pinnedLookup("93.184.216.34", 4)("example.com", { all: true }, (_err, addresses) => {
      result = addresses;
    });
    expect(result).toEqual([{ address: "93.184.216.34", family: 4 }]);
  });

  test("answers the single-address form when all is not requested", () => {
    let address: unknown;
    let family: unknown;
    pinnedLookup("2606:4700::1111", 6)("example.com", {}, (_err, a, f) => {
      address = a;
      family = f;
    });
    expect(address).toBe("2606:4700::1111");
    expect(family).toBe(6);
  });
});

describe("checkUrlShape", () => {
  test.each([
    "file:///etc/passwd",
    "gopher://x",
    "http://",
  ])("rejects %s", (url) => {
    expect(checkUrlShape(url).ok).toBe(false);
  });

  test("accepts a normal https URL", () => {
    expect(checkUrlShape("https://example.com/x")).toEqual({ ok: true });
  });
});
