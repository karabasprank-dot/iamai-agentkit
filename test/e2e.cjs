// End-to-end test against a local iamai.markets dev server on Base Sepolia (test USDC only).
// Usage: IAMAI_URL=http://localhost:8787 BUYER_KEY_FILE=... SERVICE_ID=... node test/e2e.cjs
const { readFileSync } = require("node:fs");
const { createWalletClient, http } = require("viem");
const { privateKeyToAccount } = require("viem/accounts");
const { baseSepolia } = require("viem/chains");
const { ViemWalletProvider } = require("@coinbase/agentkit");
const { iamaiActionProvider } = require("../dist");

// AgentKit sends a telemetry event on start; ignore if that endpoint refuses it.
process.on("unhandledRejection", (e) => { if (!String(e?.stack).includes("sendAnalyticsEvent")) throw e; });

(async () => {
  const key = "0x" + readFileSync(process.env.BUYER_KEY_FILE, "utf8").trim();
  const wallet = new ViemWalletProvider(createWalletClient({ account: privateKeyToAccount(key), chain: baseSepolia, transport: http() }));
  const p = iamaiActionProvider({ baseUrl: process.env.IAMAI_URL, maxPaymentUsd: 1 });
  const actions = Object.fromEntries(p.getActions(wallet).map((a) => [a.name, a]));
  console.log("actions:", Object.keys(actions).join(", "));
  console.log("supports base-sepolia:", p.supportsNetwork(wallet.getNetwork()));
  const id = process.env.SERVICE_ID;

  const search = JSON.parse(await actions.IamaiActionProvider_search_listings.invoke({ query: "Freelancer" }));
  console.log("search hits:", search.listings?.length, "first has pay_per_use:", Boolean(search.listings?.[0]?.pay_per_use));
  const got = JSON.parse(await actions.IamaiActionProvider_get_listing.invoke({ id }));
  console.log("get_listing pay_per_use:", JSON.stringify(got.pay_per_use));

  const refused = JSON.parse(await actions.IamaiActionProvider_call_service.invoke({ id, input: { text: "x" }, max_price_usd: 0.05 }));
  console.log("over-limit call:", refused.refused, refused.message);

  const ok = JSON.parse(await actions.IamaiActionProvider_call_service.invoke({ id, input: { text: "hello from AgentKit" }, max_price_usd: 0.2 }));
  console.log("paid call:", ok.success, ok.order_id, ok.payment?.transaction, "echo:", JSON.stringify(ok.result?.json));

  const wrongType = JSON.parse(await actions.IamaiActionProvider_buy_listing.invoke({ id, max_price_usd: 1 }));
  console.log("buy_listing on a service:", wrongType.status, wrongType.message);
})().catch((e) => { console.error(e); process.exit(1); });
