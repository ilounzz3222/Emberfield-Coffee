# Emberfield Coffee

Emberfield is an English storefront with a shared product catalog, a persistent bag, and server-created Stripe Checkout Sessions. Prices and shipping amounts are calculated from the catalog on the Worker. The buyer gets a confirmation after the Worker verifies a paid session with Stripe. Paid orders and delivery details are available in the Stripe Dashboard for manual fulfillment.

## Deploy from GitHub

1. Create a GitHub repository and upload the contents of the deployment package at the repository root. Keep `public/`, `worker/`, and `wrangler.jsonc` in place.
2. In Cloudflare, open **Workers & Pages**, select **Create application**, connect GitHub, and choose the repository. Set the Worker name to `emberfield-coffee` or set the same name in `wrangler.jsonc` and in Cloudflare.
3. Leave the build command blank and use `npx wrangler deploy` as the deploy command. Copy the resulting HTTPS storefront origin, such as `https://emberfield-coffee.example.workers.dev`.
4. Open the Worker's **Settings → Variables and Secrets** and configure the runtime entries below. Deploy the changes. Review the prices, shipping fees, and countries where the business can fulfill orders before activating payment.

| Runtime entry | Type | Value |
| --- | --- | --- |
| `STRIPE_SECRET_KEY` | Secret | A live Stripe server key authorized to create and retrieve Checkout Sessions. Use a restricted key whose permissions cover your Checkout integration when available. |
| `CHECKOUT_ORIGIN` | Variable | The exact HTTPS origin of your deployed storefront. |
| `CHECKOUT_SHIPPING_COUNTRIES` | Variable | Comma-separated shipping country codes for your business, for example `US,CA`. |
| `STRIPE_AUTOMATIC_TAX` | Variable | Set to `true` if Stripe Tax is configured and you want Stripe to calculate tax at checkout. It defaults to `false`. |

Add the Stripe key as an encrypted runtime secret. Storefront checkout becomes available after the live key, origin, and shipping destinations are configured. The purchase currency and bag prices are defined in `public/catalog.js`. Review paid orders and delivery addresses in the Stripe Dashboard before fulfilling them.

- [Cloudflare Workers Git integration](https://developers.cloudflare.com/workers/ci-cd/builds/)
- [Cloudflare runtime secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Stripe API keys](https://docs.stripe.com/keys)
- [Stripe Checkout order fulfillment](https://docs.stripe.com/checkout/fulfillment?ui=full-page)

## Verify the integration

Run `npm test` for the checkout contract tests. They verify server-side pricing, idempotent session creation, the live configuration check, and verified paid versus unpaid confirmations with local Stripe response fixtures.
