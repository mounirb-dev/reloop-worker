export interface Env {
	/** Address of your Reloop, e.g. https://mail.example.com */
	RELOOP_URL: string;
	/** Same value as CLOUDFLARE_INBOUND_SECRET on the server. */
	RELOOP_INBOUND_SECRET: string;
}

/** Answers that will not change on a retry: the sender gets a bounce. */
const REJECTIONS: Record<number, string> = {
	403: "Message rejected as spam",
	404: "No such mailbox",
	413: "Message too large",
};

export default {
	async email(message, env) {
		// Streamed, never held in memory: large attachments start arriving at once.
		const { readable, writable } = new FixedLengthStream(message.rawSize);
		const copying = message.raw.pipeTo(writable);

		const [response] = await Promise.all([
			fetch(new URL("/api/inbox/v1/inbound/cloudflare", env.RELOOP_URL), {
				method: "POST",
				// A redirect would hand the secret to another address.
				redirect: "manual",
				headers: {
					"content-type": "message/rfc822",
					"user-agent": "reloop-worker",
					"x-inbound-secret": env.RELOOP_INBOUND_SECRET,
					"x-envelope-to": message.to,
				},
				body: readable,
			}),
			// The server may answer before reading everything; its answer decides.
			copying.catch(() => {}),
		]);
		if (response.ok) return;

		const reason = REJECTIONS[response.status];
		if (reason) return message.setReject(reason);
		// Anything else is temporary: failing makes the sender try again later.
		throw new Error(`Reloop answered ${response.status}`);
	},
} satisfies ExportedHandler<Env>;
