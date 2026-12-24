# Reloop inbound Worker

Receives your domains' mail on Cloudflare and hands it to your own
[Reloop](https://github.com/mounirb-dev/reloop) over HTTPS. Your server never
opens port 25.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/mounirb-dev/reloop-worker)

```
sender ──> Cloudflare Email Routing ──> this Worker ──> Reloop
```

## Setup

1. Make a secret (`openssl rand -hex 32`) and set it on your Reloop as
   `CLOUDFLARE_INBOUND_SECRET`.
2. Press the button above, in the Cloudflare account that holds your domains,
   and fill in:

   | Name | Value |
   |---|---|
   | `RELOOP_URL` | Address of your Reloop, e.g. `https://mail.example.com` |
   | `RELOOP_INBOUND_SECRET` | The secret from step 1 |

3. Add the domain and a mailbox in Reloop.
4. In Cloudflare, turn on **Email Routing** for the domain and send its
   **catch-all** address to the `reloop-inbound` Worker.

One Worker serves every domain in the account: repeat steps 3 and 4 for each.
A domain can only receive in one place, so Email Routing replaces the MX records
it had.

## What it does

- Streams each message (up to Cloudflare's 25 MiB) without storing it.
- Bounces mail for mailboxes that do not exist, spam and oversized messages.
- Fails on anything else, so senders retry while your server is away.

Cloudflare sees each message before Reloop encrypts it at rest. Only messages
that already arrive PGP-encrypted are unreadable to it.

## Development

```bash
bun install
bun test           # runs the Worker in Cloudflare's runtime, locally
bun run typecheck
bun run deploy
```
