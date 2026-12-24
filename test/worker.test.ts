import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

// Runs the Worker in Cloudflare's own runtime against a stand-in Reloop.
const SECRET = "s".repeat(32);
const received: Array<{ path: string; headers: Headers; body: string }> = [];
let status = 200;

const reloop = Bun.serve({
	port: 0,
	async fetch(request) {
		received.push({
			path: new URL(request.url).pathname,
			headers: request.headers,
			body: await request.text(),
		});
		return new Response(null, {
			status,
			headers: status === 302 ? { location: "/elsewhere" } : {},
		});
	},
});
const port = 20_000 + Math.floor(Math.random() * 20_000);
const worker = Bun.spawn(
	[
		"bunx",
		"wrangler",
		"dev",
		`--port=${port}`,
		`--var=RELOOP_URL:http://127.0.0.1:${reloop.port}`,
		`--var=RELOOP_INBOUND_SECRET:${SECRET}`,
	],
	{ stdout: "ignore", stderr: "ignore", stdin: "ignore" },
);

const deliver = (body: string) => {
	const to = encodeURIComponent("me@example.com");
	return fetch(
		`http://127.0.0.1:${port}/cdn-cgi/handler/email?from=a@example.net&to=${to}`,
		{ method: "POST", body },
	);
};
const mail = (text: string) =>
	[
		"From: a@example.net",
		"To: list@example.com",
		"Subject: ñandú",
		"Message-ID: <1@example.net>",
		"",
		text,
	].join("\r\n");

beforeAll(async () => {
	for (let i = 0; i < 100; i++) {
		if (await fetch(`http://127.0.0.1:${port}`).catch(() => null)) return;
		await Bun.sleep(300);
	}
	throw new Error("wrangler dev did not start");
}, 40_000);
beforeEach(() => {
	received.length = 0;
	status = 200;
});
afterAll(() => {
	worker.kill();
	reloop.stop(true);
});

test("hands over the message untouched, to the envelope recipient", async () => {
	expect((await deliver(mail("Hola"))).ok).toBe(true);
	expect(received).toHaveLength(1);
	const [request] = received;
	expect(request?.path).toBe("/api/inbox/v1/inbound/cloudflare");
	expect(request?.headers.get("x-inbound-secret")).toBe(SECRET);
	expect(request?.headers.get("x-envelope-to")).toBe("me@example.com");
	expect(request?.body).toBe(mail("Hola"));
});

test("carries large attachments", async () => {
	const big = mail("x".repeat(20 * 1024 * 1024));
	expect((await deliver(big)).ok).toBe(true);
	expect(received[0]?.body.length).toBe(big.length);
	expect(Number(received[0]?.headers.get("content-length"))).toBe(
		Buffer.byteLength(big),
	);
});

test("bounces what will never be accepted", async () => {
	for (const [code, reason] of [
		[404, "No such mailbox"],
		[403, "Message rejected as spam"],
		[413, "Message too large"],
	] as const) {
		status = code;
		const answer = await deliver(mail("Hola"));
		expect(await answer.text()).toContain(reason);
	}
});

test("fails, so the sender retries, when Reloop is not well", async () => {
	for (const code of [401, 500, 502, 302]) {
		status = code;
		expect((await deliver(mail("Hola"))).status).toBe(500);
	}
	expect(received.every((r) => r.path.endsWith("/cloudflare"))).toBe(true);
});
