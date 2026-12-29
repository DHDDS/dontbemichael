# The relay

A very small program on the internet that lets someone work from outside the office. It passes sealed bytes between the
employee's app and the office computer. It can't read them and keeps nothing.

**Not online yet.** Until it is, nobody can join from outside, and the app doesn't show the choice.

## Putting it online

1. Sign in to the Cloudflare account that will run it. The paid Workers plan is $5 a month; the free plan is enough to test.
2. In this folder, run `npx wrangler deploy`. It prints the address.
3. Put that address in `RELAY_URL` in `src/shared/buildFeatures.ts`.
4. In the Cloudflare dashboard, turn on a notification for unusual usage or cost.
5. Ask Cloudflare whether this use is fine under section 2.2.1(j) of its agreement, which rules out VPN and similar proxy
   services. This only joins two copies of our own app.

## What it can and can't do

- It sees the internet addresses of both computers, when they connect and how much they send.
- It can't read or change anything, or pose as either side: each computer checks the other's key itself.
- If it is down or lies, people outside the office can't connect. Everyone on the office's own network still can.

The tests run this same file against a stand in for Cloudflare: `test/office-relay.test.cjs`.
