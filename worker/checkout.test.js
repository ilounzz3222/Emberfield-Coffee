import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./index.js";

const origin = "https://emberfield.example";
const attemptId = "4d1e4dc0-ea5f-43c8-8b72-c4f81d6c303d";
const sessionId = "cs_live_LocalCheckoutFixture001";
const env = { STRIPE_SECRET_KEY: "sk_live_UnitTestFixture", CHECKOUT_ORIGIN: origin, CHECKOUT_SHIPPING_COUNTRIES: "US" };
const checkout = (items, caller = origin) => new Request(`${origin}/api/checkout`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: caller },
  body: JSON.stringify({ attemptId, items }),
});
const item = { id: "daybreak", size: "small", grind: "whole", quantity: 1 };

test("only a configured live account enables checkout", async () => {
  const availability = new Request(`${origin}/api/checkout/availability`);
  assert.deepEqual(await (await worker.fetch(availability, {})).json(), { available: false });
  assert.deepEqual(await (await worker.fetch(availability, { ...env, STRIPE_SECRET_KEY: "sk_test_UnitTestFixture" })).json(), { available: false });
  assert.deepEqual(await (await worker.fetch(availability, env)).json(), { available: true });
  assert.equal((await worker.fetch(checkout([item]), {})).status, 503);
});

test("rejects foreign origins, invalid variants, and excessive merged quantities", async () => {
  assert.equal((await worker.fetch(checkout([item], "https://other.example"), env)).status, 403);
  assert.equal((await worker.fetch(checkout([{ ...item, size: "unknown" }]), env)).status, 400);
  assert.equal((await worker.fetch(checkout([{ ...item, quantity: 50 }, { ...item, quantity: 50 }]), env)).status, 400);
});

test("uses catalog pricing, an idempotency key, and a browser-bound confirmation", async (t) => {
  const stripe = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).origin, "https://api.stripe.com");
    if (options.method === "POST") {
      assert.equal(options.body.get("line_items[0][price_data][unit_amount]"), "1800");
      assert.equal(options.body.get("line_items[0][quantity]"), "2");
      assert.equal(options.body.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"), "500");
      assert.equal(options.body.get("shipping_address_collection[allowed_countries][]"), "US");
      assert.equal(options.body.get("success_url"), `${origin}/?checkout=return&session_id={CHECKOUT_SESSION_ID}`);
      return Response.json({ id: sessionId, mode: "payment", status: "open", livemode: true, url: `https://checkout.stripe.com/c/pay/${sessionId}` });
    }
    return Response.json({ id: sessionId, mode: "payment", status: "complete", livemode: true, currency: "usd", payment_status: "paid", amount_total: 4100, client_reference_id: attemptId, metadata: { store: "emberfield-coffee", order_reference: "EF-4D1E4DC0EA5F43C8" } });
  });

  const request = () => checkout([{ ...item, quantity: 2, unitAmount: 1 }]);
  const created = await worker.fetch(request(), env);
  const repeated = await worker.fetch(request(), env);
  assert.equal(created.status, 201);
  assert.equal(repeated.status, 201);
  assert.ok(stripe.mock.calls[0].arguments[1].headers.get("Idempotency-Key"));
  assert.equal(stripe.mock.calls[0].arguments[1].headers.get("Idempotency-Key"), stripe.mock.calls[1].arguments[1].headers.get("Idempotency-Key"));
  assert.equal((await created.json()).sessionId, sessionId);

  const status = `${origin}/api/checkout/status?session_id=${sessionId}`;
  assert.equal((await worker.fetch(new Request(status), env)).status, 404);
  const cookie = created.headers.get("Set-Cookie");
  assert.match(cookie, /Secure; HttpOnly; SameSite=Lax/);
  const paid = await worker.fetch(new Request(status, { headers: { Cookie: cookie.split(";", 1)[0] } }), env);
  assert.deepEqual(await paid.json(), { status: "paid", reference: "EF-4D1E4DC0EA5F43C8", amount: 4100 });
});

test("a provider's unpaid session never returns an order confirmation", async (t) => {
  t.mock.method(globalThis, "fetch", async (_, options) => options.method === "POST"
    ? Response.json({ id: sessionId, mode: "payment", status: "open", livemode: true, url: `https://checkout.stripe.com/c/pay/${sessionId}` })
    : Response.json({ id: sessionId, livemode: true, mode: "payment", status: "complete", payment_status: "unpaid", currency: "usd", client_reference_id: attemptId, metadata: { store: "emberfield-coffee" } }));
  const created = await worker.fetch(checkout([item]), env);
  const headers = { Cookie: created.headers.get("Set-Cookie").split(";", 1)[0] };
  const status = await worker.fetch(new Request(`${origin}/api/checkout/status?session_id=${sessionId}`, { headers }), env);
  assert.deepEqual(await status.json(), { status: "pending" });
});
