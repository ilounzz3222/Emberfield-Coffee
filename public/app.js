import { coffees, sizes, grinds, shop } from "./catalog.js";

const coffeeById = new Map(coffees.map((coffee) => [coffee.id, coffee]));
const { freeShippingMinimum, shippingFee, maximumQuantity } = shop;

const brewMethods = {
  "pour-over": {
    label: "Pour-over",
    coffee: "cloudline",
    reason: "A clean filter brew lets Cloudline's blueberry and floral notes come through.",
    profiles: { bright: "highland-bloom", balanced: "honey-ridge", rich: "cedar-house", decaf: "soft-landing" },
  },
  espresso: {
    label: "Espresso",
    coffee: "daybreak",
    reason: "Daybreak gives you a balanced shot with milk chocolate sweetness and a touch of orange.",
    profiles: { bright: "wild-currant", balanced: "daybreak", rich: "fireside", decaf: "quiet-hours" },
  },
  "moka-pot": {
    label: "Moka pot",
    coffee: "night-shift",
    reason: "Night Shift's deep cocoa and molasses notes suit a strong, compact stovetop brew.",
    profiles: { bright: "summer-orchard", balanced: "honey-ridge", rich: "afterglow", decaf: "quiet-hours" },
  },
  "french-press": {
    label: "French press",
    coffee: "cedar-house",
    reason: "A French press brings out Cedar House's cocoa richness and rounded caramel finish.",
    profiles: { bright: "cloudline", balanced: "cedar-house", rich: "fireside", decaf: "quiet-hours" },
  },
  drip: {
    label: "Coffee maker",
    coffee: "honey-ridge",
    reason: "Honey Ridge's baked apple and maple make an easygoing everyday filter coffee.",
    profiles: { bright: "summer-orchard", balanced: "daybreak", rich: "cedar-house", decaf: "soft-landing" },
  },
};
const flavorDescriptions = {
  bright: "fruit-forward character",
  balanced: "rounded sweetness",
  rich: "deep, toasted flavor",
  decaf: "mellow decaf profile",
};

const cartKey = "paper-kettle-bag-v1";
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const shortMoney = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 0 });
const byId = (id) => document.getElementById(id);
const photoPath = (coffee) => `assets/emberfield-${coffee.id}.webp`;

const productGrid = byId("product-grid");
const roastFilters = byId("roast-filters");
const searchField = byId("coffee-search");
const sortField = byId("coffee-sort");
const brewButtons = byId("brew-methods");
const finderResult = byId("finder-result");
const flavorField = byId("flavor-profile");
const productDialog = byId("product-dialog");
const productForm = byId("product-form");
const cartDialog = byId("cart-dialog");
const cartTrigger = byId("cart-trigger");
const cartBody = byId("cart-body");
const cartFoot = byId("cart-foot");
const cartTitle = byId("cart-title");
const shippingDialog = byId("shipping-dialog");
const navigation = byId("navigation");
const menuToggle = byId("menu-toggle");

let bag = readBag();
let selectedCoffee = coffees[0];
let selectedBrew = "pour-over";
let selectedRoast = "all";
let cartView = "bag";
let checkoutAvailability = "checking";
let checkoutInProgress = false;
let checkoutAttempt = null;

function readBag() {
  try {
    const items = JSON.parse(localStorage.getItem(cartKey));
    if (!Array.isArray(items)) return [];

    return items.filter((item) =>
      coffeeById.has(item?.id) && Object.hasOwn(sizes, item.size) && Object.hasOwn(grinds, item.grind) &&
      Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= maximumQuantity
    );
  } catch {
    return [];
  }
}

function saveBag() {
  try {
    localStorage.setItem(cartKey, JSON.stringify(bag));
  } catch {
    // The in-memory bag still works if storage is blocked.
  }
  updateBagCount();
}

function updateBagCount() {
  const count = bag.reduce((total, item) => total + item.quantity, 0);
  byId("cart-count").textContent = count;
  cartTrigger.setAttribute("aria-label", `Bag, ${count} ${count === 1 ? "item" : "items"}`);
}

function renderShop() {
  const terms = searchField.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = coffees.filter((coffee) => {
    const inRoast = selectedRoast === "all" || coffee.filter.split(" ").includes(selectedRoast);
    const details = [coffee.name, coffee.origin, coffee.roast, coffee.notes, coffee.type, coffee.process].join(" ").toLowerCase();
    return inRoast && terms.every((term) => details.includes(term));
  });

  switch (sortField.value) {
    case "price-asc": matches.sort((a, b) => a.prices.small - b.prices.small); break;
    case "price-desc": matches.sort((a, b) => b.prices.small - a.prices.small); break;
    case "name": matches.sort((a, b) => a.name.localeCompare(b.name, "en")); break;
  }
  byId("filter-status").textContent = `${matches.length} ${matches.length === 1 ? "coffee" : "coffees"}`;

  if (!matches.length) {
    productGrid.innerHTML = `
      <div class="empty-results">
        <h3>No coffees found</h3>
        <p>Try a different search or explore the full collection.</p>
        <button class="button" type="button" id="reset-catalog">Reset filters</button>
      </div>
    `;
    return;
  }
  productGrid.innerHTML = matches.map((coffee) => `
    <article class="product-card">
      <button class="product-media" type="button" data-coffee="${coffee.id}" style="--swatch:${coffee.color}" aria-label="View ${coffee.name}">
        <img src="${photoPath(coffee)}" width="627" height="627" alt="" loading="lazy">
        <span class="roast-tag">${coffee.filter.includes("decaf") ? "Decaf" : coffee.roast}</span>
      </button>
      <div class="product-info">
        <p class="product-origin">${coffee.origin}</p>
        <div class="product-heading">
          <h3>${coffee.name}</h3>
          <p class="product-price">From ${shortMoney.format(coffee.prices.small / 100)}</p>
        </div>
        <p class="product-notes">${coffee.notes}</p>
        <button class="button" type="button" data-coffee="${coffee.id}" aria-label="Choose options for ${coffee.name}">Choose options</button>
      </div>
    </article>
  `).join("");
}

function renderBrew() {
  const method = brewMethods[selectedBrew];
  const profile = flavorField.value;
  const coffee = coffeeById.get(method.profiles[profile] ?? method.coffee);
  const reason = profile === "any" ? method.reason : `Try ${coffee.name} for its ${flavorDescriptions[profile]}. We’ll preselect a grind for your brewer.`;
  finderResult.innerHTML = `
    <img class="finder-photo" src="${photoPath(coffee)}" width="627" height="627" alt="${coffee.name} coffee bag" style="--swatch:${coffee.color}" loading="lazy">
    <div class="recommendation">
      <p class="eyebrow">${method.label} match</p>
      <h3>${coffee.name}</h3>
      <p class="match-notes">${coffee.notes}</p>
      <p>${reason}</p>
      <button class="button button-primary" type="button" data-coffee="${coffee.id}" aria-label="Choose options for ${coffee.name}">Choose options</button>
    </div>
  `;
}

function openProduct(id, grind = "whole") {
  selectedCoffee = coffeeById.get(id);
  const photo = byId("product-photo");
  photo.src = photoPath(selectedCoffee);
  photo.alt = `${selectedCoffee.name} coffee bag`;
  photo.parentElement.style.setProperty("--swatch", selectedCoffee.color);
  byId("product-origin").textContent = selectedCoffee.origin;
  byId("product-title").textContent = selectedCoffee.name;
  byId("product-notes").textContent = selectedCoffee.notes;
  byId("product-description").textContent = selectedCoffee.description;
  byId("product-facts").textContent = `${selectedCoffee.roast} · ${selectedCoffee.type} · ${selectedCoffee.process}`;
  byId("size-options").innerHTML = Object.entries(sizes).map(([value, label]) => `
    <label class="size-option">
      <input type="radio" name="size" value="${value}" ${value === "small" ? "checked" : ""}>
      <span><strong>${label}</strong>${shortMoney.format(selectedCoffee.prices[value] / 100)}</span>
    </label>
  `).join("");
  byId("grind").value = grind;
  byId("add-price").textContent = money.format(selectedCoffee.prices.small / 100);
  productDialog.showModal();
  productDialog.scrollTop = 0;
}

function addToBag(size, grind) {
  const existing = bag.find((item) => item.id === selectedCoffee.id && item.size === size && item.grind === grind);
  if (existing?.quantity === maximumQuantity) {
    byId("announcement").textContent = `The bag already contains ${maximumQuantity} of this option.`;
    return;
  }

  if (existing) {
    existing.quantity += 1;
  } else {
    bag.push({ id: selectedCoffee.id, size, grind, quantity: 1 });
  }
  saveBag();
  byId("announcement").textContent = `${selectedCoffee.name}, ${sizes[size]}, added to your bag.`;
}

function renderCartItems() {
  return bag.map((item, index) => {
    const coffee = coffeeById.get(item.id);
    return `
      <article class="cart-item">
        <img src="${photoPath(coffee)}" width="76" height="76" alt="">
        <div>
          <h3>${coffee.name}</h3>
          <p>${sizes[item.size]} · ${grinds[item.grind]}</p>
            <div class="cart-item-controls">
              <div class="quantity" role="group" aria-label="Quantity for ${coffee.name}">
                <button type="button" data-action="decrease" data-index="${index}" aria-label="Decrease quantity of ${coffee.name}" ${item.quantity === 1 ? "disabled" : ""}>−</button>
                <span>${item.quantity}</span>
                <button type="button" data-action="increase" data-index="${index}" aria-label="Increase quantity of ${coffee.name}" ${item.quantity === maximumQuantity ? "disabled" : ""}>+</button>
              </div>
              <button class="remove-item" type="button" data-action="remove" data-index="${index}" aria-label="Remove ${coffee.name}">Remove</button>
            </div>
        </div>
        <span class="cart-item-price">${money.format(coffee.prices[item.size] * item.quantity / 100)}</span>
      </article>
    `;
  }).join("");
}

function renderCart() {
  cartTitle.textContent = "Your bag";

  if (bag.length === 0) {
    cartBody.innerHTML = `
      <div class="empty-bag">
        <p>Your bag is empty.</p>
        <a class="button button-primary" href="#coffee" data-action="continue">Shop coffee</a>
      </div>
    `;
    cartFoot.innerHTML = "";
    return;
  }

  const subtotal = bag.reduce((total, item) => total + coffeeById.get(item.id).prices[item.size] * item.quantity, 0);
  const shipping = subtotal >= freeShippingMinimum ? 0 : shippingFee;
  cartBody.innerHTML = renderCartItems();
  const ready = checkoutAvailability === "ready";
  const note = checkoutAvailability === "checking" ? "Checking secure checkout availability." : "Online payment is currently unavailable.";
  cartFoot.innerHTML = `
    ${shipping ? `<p class="cart-status">${money.format((freeShippingMinimum - subtotal) / 100)} away from free shipping.</p>` : ""}
    <dl class="cart-summary">
      <div><dt>Subtotal</dt><dd>${money.format(subtotal / 100)}</dd></div>
      <div><dt>Standard shipping</dt><dd>${shipping ? money.format(shipping / 100) : "Free"}</dd></div>
      <div class="cart-total"><dt>Estimated total</dt><dd>${money.format((subtotal + shipping) / 100)}</dd></div>
    </dl>
    <p class="checkout-notice" id="checkout-notice" role="status">${ready ? "Final total and delivery details appear in Stripe Checkout." : note}</p>
    <button class="button button-primary" type="button" data-action="checkout" ${ready && !checkoutInProgress ? "" : "disabled"}>Continue to secure payment</button>
  `;
}

function openCart() {
  cartView = "bag";
  renderCart();
  if (!cartDialog.open) cartDialog.showModal();
  cartBody.scrollTop = 0;
  void checkCheckoutAvailability();
}

function updateLine(index, action) {
  const item = bag[index];
  if (!item || cartView !== "bag" || checkoutInProgress) return;

  const coffee = coffeeById.get(item.id);
  if (action === "remove") {
    bag.splice(index, 1);
    byId("announcement").textContent = `${coffee.name} removed from your bag.`;
  } else {
    const change = action === "increase" ? 1 : -1;
    item.quantity = Math.max(1, Math.min(maximumQuantity, item.quantity + change));
    byId("announcement").textContent = `${coffee.name} quantity ${item.quantity}.`;
  }
  saveBag();
  renderCart();
  const next = cartBody.querySelector(`[data-action="${action}"][data-index="${index}"]:enabled`);
  (next ?? cartBody.querySelector("button:enabled, a") ?? cartTitle).focus({ preventScroll: true });
}

async function checkCheckoutAvailability() {
  try {
    const response = await fetch("/api/checkout/availability", { cache: "no-store" });
    checkoutAvailability = response.ok && (await response.json()).available === true ? "ready" : "unavailable";
  } catch {
    checkoutAvailability = "unavailable";
  }
  if (cartView === "bag" && cartDialog.open && !checkoutInProgress) renderCart();
}

function checkoutMessage(message) {
  const note = byId("checkout-notice");
  if (note) note.textContent = message;
}

function cartFingerprint(items) {
  return JSON.stringify(items.map(({ id, size, grind, quantity }) => [id, size, grind, quantity].join(":")).sort());
}

async function startCheckout(button) {
  if (checkoutInProgress || checkoutAvailability !== "ready" || !bag.length) return;
  const items = bag.map(({ id, size, grind, quantity }) => ({ id, size, grind, quantity }));
  const cart = cartFingerprint(items);
  if (checkoutAttempt?.cart !== cart) checkoutAttempt = { cart, id: crypto.randomUUID() };
  checkoutInProgress = true;
  button.disabled = true;
  checkoutMessage("Opening Stripe Checkout…");

  try {
    const response = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ attemptId: checkoutAttempt.id, items }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Secure checkout is temporarily unavailable.");
    const destination = new URL(data.url);
    if (destination.origin !== "https://checkout.stripe.com" || !/^cs_live_[a-zA-Z0-9]{10,160}$/.test(data.sessionId ?? "")) throw new Error("We couldn't open secure checkout. Please try again.");

    try {
      sessionStorage.setItem(`emberfield.checkout.${data.sessionId}`, cart);
    } catch {
      // Verification and confirmation work even if browser storage is blocked.
    }
    if (!cartDialog.open || cartView !== "bag") return;
    if (window.top === window) {
      window.location.assign(destination.href);
      return;
    }

    const link = document.createElement("a");
    link.className = "button button-primary";
    link.href = destination.href;
    link.target = "_top";
    link.rel = "noreferrer";
    link.textContent = "Open Stripe Checkout";
    button.replaceWith(link);
    link.focus();
    checkoutMessage("Continue on Stripe to enter delivery and payment details.");
  } catch (error) {
    checkoutMessage(error instanceof Error ? error.message : "We couldn't open secure checkout. Please try again.");
  } finally {
    checkoutInProgress = false;
    button.disabled = false;
  }
}

function cleanCheckoutUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete("checkout");
  url.searchParams.delete("session_id");
  window.history.replaceState(null, "", url.href);
}

function showPaymentStatus(title, heading, detail, retry = false) {
  cartView = "payment";
  if (!cartDialog.open) cartDialog.showModal();
  cartTitle.textContent = title;
  cartBody.innerHTML = `
    <div class="order-complete">
      <h3 id="payment-heading"></h3>
      <p id="payment-detail" role="status"></p>
      ${retry ? '<button class="button button-primary" type="button" data-action="check-payment">Check payment again</button>' : '<a class="button button-primary" href="#coffee" data-action="continue">Continue shopping</a>'}
    </div>
  `;
  byId("payment-heading").textContent = heading;
  byId("payment-detail").textContent = detail;
  cartFoot.innerHTML = "";
  cartBody.scrollTop = 0;
  cartTitle.focus();
}

async function verifyPayment(sessionId) {
  showPaymentStatus("Payment status", "Checking your payment", "Please wait while Stripe confirms the order.");
  try {
    const response = await fetch(`/api/checkout/status?session_id=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Please check your payment again in a moment.");
    if (result.status === "paid" && /^EF-[A-F0-9]{16}$/.test(result.reference ?? "") && Number.isSafeInteger(result.amount) && result.amount > 0) {
      try {
        const key = `emberfield.checkout.${sessionId}`;
        const current = readBag();
        bag = sessionStorage.getItem(key) === cartFingerprint(current) ? [] : current;
        saveBag();
        sessionStorage.removeItem(key);
      } catch {
        // Keep the bag intact if browser storage is unavailable.
      }
      showPaymentStatus("Order confirmed", `Order ${result.reference}`, `Payment received. Total paid ${money.format(result.amount / 100)}.`);
      cleanCheckoutUrl();
    } else if (result.status === "expired") {
      showPaymentStatus("Checkout expired", "Start a new checkout", "Your coffee selections are still in your bag.");
      cleanCheckoutUrl();
    } else {
      showPaymentStatus("Payment pending", "Waiting for payment confirmation", "Check again before starting another payment.", true);
    }
  } catch (error) {
    showPaymentStatus("Payment status", "Payment confirmation unavailable", error instanceof Error ? error.message : "Check again in a moment.", true);
  }
}

function restoreCheckout() {
  const query = new URLSearchParams(window.location.search);
  if (query.get("checkout") === "return") {
    const sessionId = query.get("session_id");
    if (sessionId) void verifyPayment(sessionId);
  } else if (query.get("checkout") === "canceled") {
    checkoutAttempt = null;
    cleanCheckoutUrl();
    openCart();
    byId("announcement").textContent = "Checkout canceled. Your bag is still available.";
  }
}

function setMenu(open) {
  menuToggle.setAttribute("aria-expanded", open);
  menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  navigation.dataset.open = open;
}

function setRoastFilter(roast) {
  selectedRoast = roast;
  for (const button of roastFilters.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", button.dataset.roast === roast);
  }
  renderShop();
}

renderShop();
renderBrew();
updateBagCount();

roastFilters.addEventListener("click", (event) => {
  const active = event.target.closest("button[data-roast]");
  if (active) setRoastFilter(active.dataset.roast);
});

searchField.addEventListener("input", renderShop);
sortField.addEventListener("change", renderShop);
flavorField.addEventListener("change", renderBrew);
byId("search-trigger").addEventListener("click", () => {
  setMenu(false);
  byId("coffee").scrollIntoView();
  searchField.focus({ preventScroll: true });
});
byId("shipping-trigger").addEventListener("click", () => shippingDialog.showModal());

brewButtons.addEventListener("click", (event) => {
  const active = event.target.closest("button[data-brew]");
  if (!active) return;

  selectedBrew = active.dataset.brew;
  for (const button of brewButtons.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", button === active);
  }
  renderBrew();
});

productGrid.addEventListener("click", (event) => {
  if (event.target.closest("#reset-catalog")) {
    searchField.value = "";
    sortField.value = "featured";
    setRoastFilter("all");
    searchField.focus();
    return;
  }
  const button = event.target.closest("button[data-coffee]");
  if (button) openProduct(button.dataset.coffee);
});

finderResult.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-coffee]");
  if (button) openProduct(button.dataset.coffee, selectedBrew);
});

productForm.addEventListener("change", () => {
  const size = new FormData(productForm).get("size");
  byId("add-price").textContent = money.format(selectedCoffee.prices[size] / 100);
});

productForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = new FormData(productForm);
  addToBag(values.get("size"), values.get("grind"));
  productDialog.close();
  openCart();
});

cartTrigger.addEventListener("click", openCart);
cartDialog.addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;

  const action = trigger.dataset.action;
  switch (action) {
    case "increase":
    case "decrease":
    case "remove":
      updateLine(Number(trigger.dataset.index), action);
      break;
    case "checkout":
      void startCheckout(trigger);
      break;
    case "check-payment":
      restoreCheckout();
      break;
    case "continue":
      cartDialog.close();
      break;
  }
});

for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => byId(button.dataset.close).close());
}

for (const dialog of [productDialog, cartDialog, shippingDialog]) {
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
      dialog.close();
    }
  });
}

menuToggle.addEventListener("click", () => setMenu(menuToggle.getAttribute("aria-expanded") === "false"));
navigation.addEventListener("click", (event) => {
  if (event.target.closest("a")) setMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
    setMenu(false);
    menuToggle.focus();
  }
});

restoreCheckout();
