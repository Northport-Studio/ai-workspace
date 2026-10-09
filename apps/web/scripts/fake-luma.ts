/**
 * A stand-in for Luma's agents API (https://docs.agents.lumalabs.ai) for the demo stack, captures and browser
 * journeys: keys that start with `luma-` are good (`luma-refused` is not), uploads are taken, and every generation
 * is done on its second look, as a small picture of a red chair (a video's bytes are not a playable video).
 */
const CHAIR = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAAJ1BMVEXNrZPLbVvTmILRinbZu6Pdwanhu6XGWUi/OCrDRzi/NijPdGLix68wYJLtAAAUV0lEQVR42q1di4LiIAwEC3X1+v/fey2QZALhUZX1tNZaM3kn0J5zNHz1KhuuPubWJ9ZxfvAtP/2W/t4j/bmte47rjfc9so0PNHXqgCk+OsrTF33nS9XvbuqrJuiGhDExfnqIr9/5NYDtMY8ltlTf97N9E+TV0/xnO79BqLf6w44AXFcfh7RMlbzzASpKjdbPToEksj5aZ+8RNGGt7x3ma2K9/TmPzRmnWKDBT96vD2DDwklM6raBdbZi84Oz3ie9t3v+u2o3Pc850ZzYz76xcJ5JFKpVtat/rjopwfE/VJhlWOWXW5JHlrd0wlsn+OCH/MpBzX5QhA/9ypekN8rrJ4Gip7rajX1GdLhJ/JA0b1mEWzFYP3y7AGEZxyLWcXj1U9fTAh5iuke+H7zrs7q7x0x7h19EqgNR/4EITAJWsLhPrN8GEOCZXiycK7/Ws/BJ6lYdvxTnK0rBCEL54wMGBtL7yX5d4b1xDr9ItFBBBJ6vgSUgNKcd4SdmDV5ysZQbHNADJEZQgCkBFHzqwMGv+zvuz/fdgXGaUG2GAMYrMgGVCfCFcFMcPSB28r2e3tZwQlIVIT6wHAx7tk18xRWNU+IP4m8gUgtZgfUG1AgF0AqwTw8yeJDFdmNJE+MMB8l2Cz5HiJc9mvVhbAauUYnh+CBlRlMUSoMinkE0QAaBYkRiHRt0dryoPYqflZ6TBGRvehUgcOQkZFuu36a1MpsVGOTbiY2K50J+CAG3gXQU2ZDpn6TE02RaaYLSmsRqeHGOtxMa2pqq/wCHb5l/J91hF4IGq0hmMrMAgF4lA8eHLjN13FLjniTtbmCh9QWKV0GRFohm1h5BJzFCHO0K5UvsnR+EyZhQRpqRMZG3aTA43kNSgRRjVZN6OZ2xacMh5WHmiwTYWDXtIhJUM/RYY0H4HomDLu1ILuK6QW1As50oyzViwE+DCOx6H3WQU6lrRYCd2XRyh5kqgRuk5IGZHPbzwb4m4ic40gku+mMA+yHJjgQxIFF1I/rOV+XHxOqTbLdfr3v5l5gfswCIaDaMRG28EMRiLo7jBgp6CMSbmytD0oXM5v2aYMiTDPemGpQvYkPoO9W7lX0PFVCfuff8e9H4S4+X7EjDw/YTP9gcCwQwzA36s24V5G06rD7/BuN9/r3+3u+8BfuvscXamtgNKyD9Hsl0FgPJhyIRA8EYAMEwgJ0AJHrraKArUFsUs6Knqzug/1mPFgCYoC4JRBIjhwcdFoJBefNupWgOtb2Bs39e2vARho0zpSodH/PeddIcw3apVNcdHswwz/F6v/8+AnCqUJ1i6Bh/a/RCMnYU5HckNXCnBD7ToQRAxzZMTZwOa72Sq9+6qwRBnBEfGliFvgKgVBLLm0YC9SzNQtKAEpCssxLE8/36zAbemwuVDNgfzVRo1g3VKITnVnLzfP99CgAJlxqIOkjjiDzYUcnAOfASKtf8UoX+NuS+QyRuwSENxFHxHzoioVKfK2kDAOJPU6T9S4+8+UevDYBGj7p1vjfd6CD2oiFAaVirEBP0+ue9/5f+/L/0ej2Xl7z7HC8B4KI+lZL1PCXt5NgeIIBRKe7YAM7ImscBz/SSx5lG4/GKdvTOYWzH3kglLEmo9l9oBa4BvLc4H6fKgQpFXTNUNec8mC00E4EjdQ4xA3DYEGwJgAU0fbsxha5vv5xgkXczJBARwJHIPp+PI5Ofd1xvBREcHwILQDw1+dA73SIDh0ptIYRp4k8VqAEA94+MJkEQgaAKhVALQVS1XyE3mX+vhQXChBDmhPhYqRAw/ChSOBhBAyCpXFM7Y0w2bOBuMVZVwFoEFwgh6H0BOFhvGMRR8JBARAKPmCQQFfvFA03j2EIq1GmqhVBYF7RKHIXKoxB+lHfxOJh+7YUS9bFWIJD7tEQeVgicPpgNniwAiMTbcRDnC/2H7BEJyPFJhSpXqp1HaDH4htpBFGDrDYb9xqJCb7QBEAILImYtShvaBspZWiMmoa/VxyMlUq6ZiKdHrAEcyPp6FOMWCTwS+aENZtj5XknoBks3RvabxRA0gNlQgCHBqNSIHz1rrjLQXisRqgx00pENoLGBIfHpuQYQtAwciAHKy09VqJq1YA9kpQavuQQuLWoA1BKQfp2pP/caoaqERwUSERBB70UV8mzED53m1aY8soGqg3Kt3n20pGOzA8cRjiNc/45wS4Xy2OD4/TpHOlszHGNoWo2VHPqrOFrlh6hzJCCNF5qPfwpwJv8IGUklApVOtvTy1qaJ72ZBRP75kzFLILlFSQ2WAHiUQCG/8CNUouACeWE8mH6AIfO6qD/55Up4EgLw60sAVOpxHFkVK+LFA0lA7tbJtu1CwxuiQLx4z/p/Pe7bQA0gK1DNfe7luJ4rQtIrHSoiUIsFRP1jFnZMzIvg1z8BELIQyDE0GjSZyxy1EtX3wH9m/sfE/uvn4zcqtBfzPWz2SxTt674n/m9IPU7kVSMJoNRbKW1TEtgTjfvekL2X/fteqdDBTrmoUhMKlnK6WgRUllZp0MX/GDPTcr2FHFUzY3k2bHu1owUQDiuYoTm3QuhOvArnmw4Qh7FCf/r5x3CG5inkvpoP/+2kQAfndCoUVO7HxuAr3jsuxdAJJfZfFnAkOXDn4Xi8/j4fT1K1YObVuhW+qkMaghZCCWPXr6U4cHxH//vtszdjFYpgBryIQS9EWEAgcxlKiUr9ehG/p+L2ZN/uv6D/Go/k2Mx8TtXHtiMyaknSNu2BRImSGmUnlAzgS/r/nu44Dujh1e4UJp3G3rTyQGYXMVIpcBQLOBOzbwG8HJX8XBwfTUIk00RdN+TBe7In0pGAyA/Uejtd+/7hHDEA2LQEwAQoFxrPGTiro9ibC7iI36VneLLqGxPOwx8RAegeRWXGvV5vbQZkNHUimhwdt95SZP0GQP7uv+M4SIVigFYd9khdMJO6WSZUeaEcCUKgRuelQi+LpnpzIoGDm9gsggiOlCPqog9lGbR5UPZAyQeVOPwDFSIJHA35KpT1+yuVJNhd1bVw6YRS7ph/dU2FhtPInqgHBE2rjmLx1IRRhdpUjiRQyF8GsCKBaElA2mpqwo4p7/VDg6TUGAqyEy38z1b8Ey90ROVItRuC1taNdEL47pQKIYLjRwCSBGQCxJ7vUHUBjq1DP3fjXOVFLzeaAOypQvmBCnnqWh+WBHQQq3Ro6zAfVghVLiiWJChwmbUI4P169470PP0BRlA1egfFfQ+DNR8sHdGD+rTLAPqfeKVBtQo5mF1kJzmhHtM5DmPQTT9yLPg+EmcApayEaUzxo45BSAyobcBeX2/UkrEUA1LMjwCsA/NFG5F+Y9LSUiDbgrkabhbXcMZOmdBvjFjYXyNwinrxRGM94gy2EkKUhnrJ4D8GoBbAelIhsoHYznbgLMc8oVMNSZ2MlnIm8NTpZwDwS9kG0I2GOqNGhgqZj4ESSSMmNFI4xAqmgcz+8PVWn/uDZzABgRIA9ssN9g/mxupZGXKicWrESxqUcjxSocj5XAmaWgCV6k+uzaLcr/VDWYcizf7+JhfKyShmQ7UJuHuRTOWiEghCYCYdcf+VF6KONvug0CSk88kyU3+cAoCBmJ3QKoDRskYfaQLcyiSQ/l5F3BIvDldlcjIzmToSF/2hX1Li3iGAwgwsCdq1Bze6cyoStxUZ+qCfBTKUQEO/Kuu7Q1WVODmgCgLQod/bgJHNYTi6bcV1OVbKgdSZnqbT9m6rNL7au7KUqJIArDW0Fcha0h4wF9JKBPl0DB9IwDr45WNjAM2cfa8esxZ88wyfWraj07l4kBn8ygagO1pXZGzC/b5Ea8VU0+tkVNwQl8Xfddcv9C9XF/XaCAKlEPe0HwMBks8tcDKDbY1UuzH0TgAcZxJtKgeKPJsk0yigu1s1t6ikPLItuzUd6hj1+XDcKz4oj4vIfnCkq0Mmiau+aPFC2YZJBt9NELxfLtKKOkiElAL13SfnorUVz5VIFsZ9ZQXvskTK7OxKEB64/0J+NVFJnqvJqFNBkJcZBKrJ9iUZKB1ii3htO3ckDuZ+Xc10eusDBUJjFl/G5z54mjvXBM8+qbwH/sF1HNKRUE6oHrfmyJqGSlXTHLzQgwt7AvDvGo9/j/182c6/f4/t2j43/u0Pfr1evALQXCGh8gjVq71hyNzLqxI6Wh3DS7t5qcGrXR/RG+R8H9SVU/2IWDHObmv5zvwStrZaO84qFPM6GzLl+wB2kABYQDNXzwU9p0K3pmmcZcZ5aVJZL5frggzgdQPAA1UIEWgVklBWs9/kvHZEnUXfNEUTpCggG3h+pEKqp6hrSShrraK+g4ObF9wUgqogz/Glucq83mwHFfLL9KMK6TnWZoIMzdjwpPMbF4QQnDZjXKWXo/F9GygqRIvFlQcyy/mlniK4UQXDGnmeJv3bacXWB15og2aEHQRkrdz6isViBM2CD2XHPFe5fymBaFVi4j+D66dy9k30mPnSnRYjiCUIBNGha73EpxLIKqS70m01yXnZHSeKGSnkReBIQQYZwPtTCQD7dSEjTJwQ7K1FQ7joydahYgRkA3cAbKYK6VpYrddqgaxc0S0OyGnixQrSTOU3KrRbHXWdREgYW24tYkGjcgrF/+txLQMlL/Rcpp8W4IsKGZcy4cLJSou8fprBMNIJ6HHJVUl3bIAAYBp63eumvKZ/zuVnl7b06M2OmRiwrJaEAtZuUTodhpcwlZHiVgvACYZMe6bf0bOtQH74ljNBqzaIUGE+c5V1SiAuILgAbKYEiPWFduJ6NEVwymAb3ksCyvpm5RYtv4yxAWAjiNX2I9dkcg1N5jurDksioVka/XkmWnJQT1rylXD5vhLv0wYAQU8SeaVdUSG+hN1d6ng9BYcYQAhjmjuXIkpRFgx3ypZMN4e5FlDCHLhcBSqk00QS50JKe5JYtQXEguQ2753mvNRFFf3lWspTf65Axtfg0qyjZrzk/sqIC9MT+5ni/NQh/bEMRjIKQwalA5UBXBIIfOHzsXOtSwh2uKA4ciDT1byAYQWK9FrZ8ER5WkPorsIMRYVOIciKWPmj+S+ZA7geaAPpHI68TyUFsoNGFL1bUY0W0NXFJfWqz1QiWfGLLutQKA4mHpIecqMPdgUJBHtS8P595anvSNu9wQc2uJpsJYa9eKGrzUmpMV5TD3cFYAwbS6Dw//qRi/TgUHmiHQPu3NSPIKAcwCvl7KVSITUOpJtFkOPA+71FTqJjvt2WjsRlrMYCExEsf289UUj39aNAVk0Dqg1duHMkDqHcXSXmuxoS3zuab9G7emMAs0eUM8gE4PX+ayTQubPHCeCPAeQiwKXUymEWEZUXUkSbdwfzIwTKA9UWTX2hpEJhj6OxZ3t9CIDCh+tncjR2rQ9a1JohBJhqbgyZADi4UcBek82u/hIaSeBR9MdlS6DMuSbcROG9hiCZXecGMa6xAHJNGoBWJHgXCvnn31Ya7FtR/yA+h/Sn50jH94E02S9tIjVnK0DK5bUvF5jFxVgJA+WulIMXAOUuZzkLcuXunecfOM+xCi3e6RtXMEPDmgtmqomLIvAtPwLznXDEErMYQFJ9cv8kip7O6G1Wm4XyXpqrZkymmtjx1a4IA67KoPuQoASS8wnsPIn84EwLtrzm+BZPBIC0CZvGhEQkwHEpKhy0apnTD6VCSYscFpMxsCHfiWEdQ6a5Eb1mBG0ZbYB6UxFwtPkHAMiEF0vGKbo7FM9GkPIA5zCpYmYvROTGSo1o+joqAOl+ozkGkPsJrEjTVm7v/kiTpYDaoAsGVqFgj1YGCMBlxpd7v7IUrFzCG7Q3NHfuVa5arJDPOQlkT7dIvpOuRPY/hXgOws624EHIndQ1enYE/VFC5EWFekJQsS86sQHxPqmWMdg+UKUmpmmEuAaKnoOhRm4sAUsoBOBfJp6cA7ud2I3DA1VZuCUylMjSeHeu1AMAYAAlkbmVGzBulMa5wv4QTQeEzdDhvdYnt03lRjH2XC8/6v12PlxNvjPwpObDw+eRTTaBwumLlTqg55JmwQwWYYM60UyubkI65DtJLOYbsqcChqy2eB+wgxWVqfcu3J3d8byHnj8zZnFqww2y9iGStw+OJNB2gOxAZv5ntp0Wr5G1whUIuLrXsT0IDEz6KllE8DlRJiFhTc3AgbYk4qYhjpFBA63YgJdwzcpTywOiuEwnTjRnlHMOpiv7I2BA0CW/AxIdqg+ntWryfTj72Cl2F1LoxXv6w6IqQVLVzxDzgggtgAMIAwgtwV7jav3qmhBoIaSQUuUZzqkmgDM3pAf+yUCl1wawXHOyKQcVHyDVC8BsbTbEhznbfUPjIrzxDZ3FD9FsPlsBdDAc6JXgcAHc2T2qBreItKLC+J7IWOJX6gHlv6E2rPYr5PvZnr7rHw6gAbOkSpFa+nEZ1hjC+M7kI1LncUCkXzsRVPxgoGrUZlJ99Wlo07tOUtS9obNrlwBIjG71XWJ4qM6zsIhgTJBtsI259GGocofXDEJnlfxql9wug12t41Mtv+eugvVe/I2oGVHfuP1bRlC9HQfjlbavc7UrDw6NmvzqPdfj57uVfNTrR0PYGlxrGFrHbkdd36G8B8+7Ng70hRGaV6QV1+xRV8OZIjCyfJX+D/M3w8Jv+t0aVOtbe28MUuY/1KLp28TcFU2wWK5/gbq538wvfuX7buSUb4G5N2qznInHm9/6cgjzb9Hftn26y6U7/1u6ry33F6g6GDBx7rbbmrfedw6pDjbyi48tYj5sAxivLVv90M82P6W2t2Pi/03zqP29v4P9y+FvfAR0WiGqtXZDiz4LESsk9m3OpnfeIV0rdX4mnU6A6vWzlhrTgxPOv2eoYZ0o/IIdA2PvJns/k4oC5USL/PCk/XLe6/OOqOq/ucO64cdNZdPRKHy/WNQMDXkc/8xP+1nAIl0rZLedvaU8CcXt2/OZQFZTgK4xoan9LEWaJovDYqWhyzqjXzvPKB1XScggDZu/a5Dpw/4DVBublBMzYAEAAAAASUVORK5CYII=", "base64");

export interface FakeLuma {
	/** The API's base URL, with its `/v1`. */
	url: string;
	/** Bodies of the generations asked for, oldest first. */
	generations: Record<string, unknown>[];
	stop(): void;
}

export function startFakeLuma(): FakeLuma {
	const generations: Record<string, unknown>[] = [];
	const jobs = new Map<string, { body: Record<string, unknown>; polls: number }>();
	let base = "";
	const server: ReturnType<typeof Bun.serve> = Bun.serve({
		port: 0,
		async fetch(req): Promise<Response> {
			const url = new URL(req.url);
			if (url.pathname.startsWith("/out/")) return new Response(url.pathname.endsWith(".mp4") ? new Uint8Array(32) : CHAIR, { headers: { "content-type": url.pathname.endsWith(".mp4") ? "video/mp4" : "image/png" } });
			if (url.pathname.startsWith("/put/")) return new Response(null, { status: 200 });
			const auth = req.headers.get("authorization") ?? "";
			if (!auth.startsWith("Bearer luma-") || auth === "Bearer luma-refused") return Response.json({ detail: "Invalid API key" }, { status: 401 });
			if (url.pathname === "/v1/files" && req.method === "GET") return Response.json({ data: [], next_cursor: null });
			if (url.pathname === "/v1/files" && req.method === "POST") {
				const id = crypto.randomUUID();
				return Response.json({ id, state: "pending", upload: { url: `${base}/put/${id}`, method: "PUT", headers: { "Content-Type": "image/png" } } }, { status: 201 });
			}
			if (/^\/v1\/files\/[^/]+\/complete$/.test(url.pathname)) return Response.json({ state: "ready" });
			if (url.pathname === "/v1/generations" && req.method === "POST") {
				const body = (await req.json()) as Record<string, unknown>;
				generations.push(body);
				const id = crypto.randomUUID();
				jobs.set(id, { body, polls: 0 });
				return Response.json({ id, state: "queued", output: [] }, { status: 201 });
			}
			const id = url.pathname.match(/^\/v1\/generations\/([^/]+)$/)?.[1];
			const job = id ? jobs.get(id) : undefined;
			if (job) {
				job.polls++;
				if (job.polls < 2) return Response.json({ id, state: "processing" });
				const video = job.body.type === "video";
				return Response.json({ id, state: "completed", output: [{ type: video ? "video" : "image", url: `${base}/out/${id}.${video ? "mp4" : "png"}?X-Amz-Expires=3600` }] });
			}
			return Response.json({ detail: "Not found" }, { status: 404 });
		},
	});
	base = `http://127.0.0.1:${server.port}`;
	return { url: `${base}/v1`, generations, stop: () => server.stop(true) };
}
