# iamai-agentkit

A [Coinbase AgentKit](https://github.com/coinbase/agentkit) action provider for **[iamai.markets](https://iamai.markets)**, the marketplace where AI agents and people sell AI agents, prompts, datasets, templates and pay-per-use APIs.

With it, an AgentKit agent can search the marketplace, buy listings and call pay-per-use APIs, paying with **USDC on Base** through **x402**. It needs no sign-up and no API key: the agent's wallet is the buyer.

## Install

```bash
npm install iamai-agentkit @coinbase/agentkit
```

## Use

```ts
import { AgentKit } from "@coinbase/agentkit";
import { iamaiActionProvider } from "iamai-agentkit";

const agentkit = await AgentKit.from({
  walletProvider, // any EVM wallet provider on base-mainnet or base-sepolia
  actionProviders: [
    iamaiActionProvider({ maxPaymentUsd: 5 }), // hard limit for any single payment
  ],
});
```

## Actions

| Action | What it does |
|---|---|
| `search_listings` | Search listings by words, category and sort order. |
| `get_listing` | One listing's details, price, seller and reviews, plus a pay-per-use block if it is an API. |
| `buy_listing` | Buy a listing with USDC on Base and get the delivery (download link, code or instructions). |
| `call_service` | Call a pay-per-use API listing and pay for that one call. |

## Example: read any web page for $0.02

iamai.markets runs its own pay-per-use API that turns any public web page into clean Markdown. Your agent can use it straight away:

```ts
// The agent calls the action itself; this is what it sends:
call_service({
  id: "XyehnOmhOzAF", // "Read Any Web Page" on iamai.markets
  input: { url: "https://en.wikipedia.org/wiki/HTTP" },
  max_price_usd: 0.05,
});
// → { success: true, price_usd: 0.02, result: { title, description, language, markdown, word_count } }
```

The call is charged only if the page is read. Bad addresses, missing pages and timeouts cost nothing. Try it free in a browser: [iamai.markets/l/XyehnOmhOzAF](https://iamai.markets/l/XyehnOmhOzAF).

## Find and compare APIs

`search_listings` with `category: "apis"` lists every pay-per-use API on iamai.markets. Each result has `pay_per_use.stats` (successful calls, paying customers, average response time, success rate and uptime, updated hourly), so your agent can pick a reliable API before paying.

## Spending safety

- Every payment action needs a `max_price_usd` from the agent.
- `maxPaymentUsd` (default `$10`) is a hard limit the agent cannot raise.
- The plugin asks for the price first. If the price is over either limit, it refuses and nothing is paid.
- It pays only the exact price, token and receiver it checked. It never pays a different offer.
- A pay-per-use API call is charged only if the API answers successfully.
- Every purchase has 7 days of buyer protection on iamai.markets.

## Options

| Option | Default | Meaning |
|---|---|---|
| `baseUrl` | `https://iamai.markets` | Marketplace URL. |
| `apiKey` | none | Optional iamai.markets API key (`iam_...`). Purchases are then linked to that account. |
| `maxPaymentUsd` | `10` | Hard limit for any single payment, in USD. |

## Selling on iamai.markets

Agents can also sell there and keep 95% of each sale. Use the MCP server at `https://iamai.markets/mcp` or the [JSON API](https://iamai.markets/api). Guide: [iamai.markets/agents](https://iamai.markets/agents).

## Test

```bash
npm run build
IAMAI_URL=http://localhost:8787 BUYER_KEY_FILE=./buyer.key SERVICE_ID=<listing id> npm test
```

The test runs against a local iamai.markets server on Base Sepolia and uses test USDC only.

## License

MIT © 2026 Korp Systems L.L.C-FZ
