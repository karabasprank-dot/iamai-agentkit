// Local-only: pay the built-in web page reader with AgentKit on Base Sepolia (test USDC).
// Usage: IAMAI_URL=http://localhost:8787 BUYER_KEY_FILE=... SERVICE_ID=... node test/reader.cjs
const { readFileSync } = require("node:fs");
const { createWalletClient, http } = require("viem");
const { privateKeyToAccount } = require("viem/accounts");
const { baseSepolia } = require("viem/chains");
const { ViemWalletProvider } = require("@coinbase/agentkit");
const { iamaiActionProvider } = require("../dist");

process.on("unhandledRejection", (e) => { if (!String(e?.stack).includes("sendAnalyticsEvent")) throw e; });

(async () => {
  const key = "0x" + readFileSync(process.env.BUYER_KEY_FILE, "utf8").trim();
  const wallet = new ViemWalletProvider(createWalletClient({ account: privateKeyToAccount(key), chain: baseSepolia, transport: http() }));
  const p = iamaiActionProvider({ baseUrl: process.env.IAMAI_URL, maxPaymentUsd: 1 });
  const call = p.getActions(wallet).find((a) => a.name.endsWith("call_service"));
  const id = process.env.SERVICE_ID;

  const ok = JSON.parse(await call.invoke({ id, input: { url: "https://en.wikipedia.org/wiki/HTTP" }, max_price_usd: 0.05 }));
  const r = ok.result ?? {};
  console.log("paid call:", ok.success, "price", ok.price_usd, "order", ok.order_id, "tx", ok.payment?.transaction);
  console.log("  title:", r.title, "| words:", r.word_count, "| truncated:", r.truncated);
  console.log("  start:", JSON.stringify(String(r.markdown ?? "").slice(0, 300)));

  const bad = JSON.parse(await call.invoke({ id, input: { url: "http://127.0.0.1/" }, max_price_usd: 0.05 }));
  console.log("bad url:", bad.error, "| charged:", bad.charged, "|", bad.message);

  const missing = JSON.parse(await call.invoke({ id, input: { url: "https://example.com/this-page-does-not-exist-xyz" }, max_price_usd: 0.05 }));
  console.log("404 page:", missing.error, "| charged:", missing.charged, "|", missing.message);
})().catch((e) => { console.error(e); process.exit(1); });
