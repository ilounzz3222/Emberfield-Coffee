import { coffees, sizes, grinds, shop } from "../public/catalog.js";

const embeddedAssets = null;
const stripeSessions = "https://api.stripe.com/v1/checkout/sessions";
const orderSource = "emberfield-coffee";
const coffeeById = new Map(coffees.map((coffee) => [coffee.id, coffee]));
const attemptPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const sessionPattern = /^cs_live_[a-zA-Z0-9]{10,160}$/;
const maxCheckoutBody = 16_384;

function json(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function liveKey(env) {
  const key = env.STRIPE_SECRET_KEY?.trim();
  return key && /^(sk|rk)_live_\S+$/.test(key) ? key : null;
}

function checkoutSettings(env) {
  const key = liveKey(env);
  const origin = env.CHECKOUT_ORIGIN?.trim();
  const countries = [...new Set((env.CHECKOUT_SHIPPING_COUNTRIES ?? "").split(",").map((country) => country.trim().toUpperCase()).filter(Boolean))];
  if (!key || !origin || !countries.length || countries.some((country) => !/^[A-Z]{2}$/.test(country))) return null;

  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.href !== `${url.origin}/`) return null;
    return { key, origin: url.origin, countries, automaticTax: env.STRIPE_AUTOMATIC_TAX === "true" };
  } catch {
    return null;
  }
}

async function readCheckoutBody(request) {
  if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json" || !request.body) return null;

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let content = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxCheckoutBody) {
        await reader.cancel();
        return null;
      }
      content += decoder.decode(value, { stream: true });
    }
    return JSON.parse(content + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function validatedCart(input) {
  if (typeof input?.attemptId !== "string" || !attemptPattern.test(input.attemptId) || !Array.isArray(input.items) || !input.items.length || input.items.length > 100) return null;

  const rows = new Map();
  for (const item of input.items) {
    const coffee = coffeeById.get(item?.id);
    if (!coffee || typeof item.size !== "string" || !Object.hasOwn(sizes, item.size) || typeof item.grind !== "string" || !Object.hasOwn(grinds, item.grind) || !Number.isInteger(item.quantity) || item.quantity < 1) return null;
    const key = [item.id, item.size, item.grind].join(":");
    const quantity = (rows.get(key)?.quantity ?? 0) + item.quantity;
    if (quantity > shop.maximumQuantity) return null;
    rows.set(key, { id: coffee.id, name: `${coffee.name} · ${sizes[item.size]}`, grind: grinds[item.grind], quantity, unitAmount: coffee.prices[item.size] });
  }

  const items = Array.from(rows.entries()).sort(([a], [b]) => a.localeCompare(b, "en")).map(([, row]) => row);
  const subtotal = items.reduce((total, item) => total + item.quantity * item.unitAmount, 0);
  return { attemptId: input.attemptId.toLowerCase(), items, shipping: subtotal >= shop.freeShippingMinimum ? 0 : shop.shippingFee };
}

async function stripeRequest(key, path = "", body, idempotencyKey) {
  const headers = new Headers({ Authorization: `Bearer ${key}` });
  if (body) headers.set("Content-Type", "application/x-www-form-urlencoded");
  if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);

  try {
    const response = await fetch(`${stripeSessions}${path}`, {
      method: body ? "POST" : "GET", headers, body, signal: AbortSignal.timeout(12_000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function digest(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sessionCookie(sessionId) {
  return `emberfield_checkout_${(await digest(sessionId)).slice(0, 24)}`;
}

function cookieValue(request, name) {
  const entry = request.headers.get("cookie")?.split(";").map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(`${name}=`));
  return entry?.slice(name.length + 1);
}

function checkoutForm(settings, cart) {
  const data = new URLSearchParams({
    mode: "payment",
    client_reference_id: cart.attemptId,
    "metadata[store]": orderSource,
    "metadata[order_reference]": `EF-${cart.attemptId.replaceAll("-", "").slice(0, 16).toUpperCase()}`,
    "payment_method_types[0]": "card",
    "adaptive_pricing[enabled]": "false",
    success_url: `${settings.origin}/?checkout=return&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${settings.origin}/?checkout=canceled`,
    "shipping_options[0][shipping_rate_data][type]": "fixed_amount",
    "shipping_options[0][shipping_rate_data][display_name]": cart.shipping ? "Standard shipping" : "Free standard shipping",
    "shipping_options[0][shipping_rate_data][fixed_amount][currency]": shop.currency,
    "shipping_options[0][shipping_rate_data][fixed_amount][amount]": String(cart.shipping),
  });
  if (settings.automaticTax) data.set("automatic_tax[enabled]", "true");
  for (const country of settings.countries) data.append("shipping_address_collection[allowed_countries][]", country);
  for (const [index, item] of cart.items.entries()) {
    const row = `line_items[${index}]`;
    data.set(`${row}[quantity]`, String(item.quantity));
    data.set(`${row}[price_data][currency]`, shop.currency);
    data.set(`${row}[price_data][unit_amount]`, String(item.unitAmount));
    data.set(`${row}[price_data][product_data][name]`, item.name);
    data.set(`${row}[price_data][product_data][description]`, item.grind);
  }
  return data;
}

function stripeHostedUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === "https://checkout.stripe.com" && !url.username && !url.password;
  } catch {
    return false;
  }
}

async function createCheckout(request, env) {
  const settings = checkoutSettings(env);
  if (!settings) return json({ error: "Online payment is currently unavailable." }, 503);
  if (request.headers.get("origin") !== settings.origin) return json({ error: "Open the store to start checkout." }, 403);

  const cart = validatedCart(await readCheckoutBody(request));
  if (!cart) return json({ error: "Review the items and quantities in your bag." }, 400);

  const form = checkoutForm(settings, cart);
  const key = `${orderSource}-${cart.attemptId}-${await digest(form.toString())}`;
  const session = await stripeRequest(settings.key, "", form, key);
  if (!session?.livemode || session.mode !== "payment" || session.status !== "open" || !sessionPattern.test(session.id ?? "") || !stripeHostedUrl(session.url)) {
    return json({ error: "We couldn't open secure checkout. Please try again." }, 502);
  }

  const cookie = await sessionCookie(session.id);
  return json({ sessionId: session.id, url: session.url }, 201, {
    "Set-Cookie": `${cookie}=${cart.attemptId}; Path=/api/checkout/status; Max-Age=172800; Secure; HttpOnly; SameSite=Lax`,
  });
}

async function checkoutStatus(request, env, url) {
  const key = liveKey(env);
  if (!key) return json({ error: "Payment verification is currently unavailable." }, 503);
  const sessionId = url.searchParams.get("session_id") ?? "";
  if (!sessionPattern.test(sessionId)) return json({ error: "Checkout session could not be found." }, 404);
  const attempt = cookieValue(request, await sessionCookie(sessionId));
  if (!attempt || !attemptPattern.test(attempt)) return json({ error: "Open this confirmation in the browser you used to pay." }, 404);

  const session = await stripeRequest(key, `/${encodeURIComponent(sessionId)}`);
  if (!session) return json({ error: "We couldn't verify payment yet. Please check again." }, 502);
  if (session.id !== sessionId || session.livemode !== true || session.mode !== "payment" || session.client_reference_id !== attempt || session.metadata?.store !== orderSource || session.currency !== shop.currency) {
    return json({ error: "Checkout session could not be found." }, 404);
  }

  if (session.status === "expired") return json({ status: "expired" });
  if (session.status !== "complete" || session.payment_status !== "paid") return json({ status: "pending" });
  const reference = session.metadata.order_reference;
  if (!/^EF-[A-F0-9]{16}$/.test(reference ?? "") || !Number.isSafeInteger(session.amount_total) || session.amount_total <= 0) {
    return json({ error: "We couldn't read the payment confirmation." }, 502);
  }
  return json({ status: "paid", reference, amount: session.amount_total });
}

async function limitCheckout(request, env) {
  if (!env.CHECKOUT_RATE_LIMITER) return true;
  const key = request.headers.get("CF-Connecting-IP") ?? "anonymous";
  const result = await env.CHECKOUT_RATE_LIMITER.limit({ key });
  return result.success;
}

async function serveAssets(request, env, path) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  if (env.ASSETS) {
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("Referrer-Policy", "no-referrer");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  const asset = embeddedAssets?.[path === "/" ? "/index.html" : path];
  if (!asset || !Object.hasOwn(asset, "contentType")) return new Response("Not found", { status: 404 });
  const body = request.method === "HEAD" ? null : Uint8Array.from(atob(asset.base64), (value) => value.charCodeAt(0));
  return new Response(body, { headers: { "Content-Type": asset.contentType, "Referrer-Policy": "no-referrer", "Cache-Control": path.includes("/assets/") ? "private, max-age=3600" : "no-cache" } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/checkout/availability") {
      if (request.method !== "GET") return json({ error: "Method not allowed." }, 405, { Allow: "GET" });
      return json({ available: checkoutSettings(env)?.origin === url.origin });
    }
    if (url.pathname === "/api/checkout" || url.pathname === "/api/checkout/status") {
      const creating = url.pathname === "/api/checkout";
      const method = creating ? "POST" : "GET";
      if (request.method !== method) return json({ error: "Method not allowed." }, 405, { Allow: method });
      if (!await limitCheckout(request, env)) return json({ error: "Please wait a minute before trying again." }, 429, { "Retry-After": "60" });
      return creating ? createCheckout(request, env) : checkoutStatus(request, env, url);
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found." }, 404);
    return serveAssets(request, env, url.pathname);
  },
};
