import { z } from "zod";
import { ActionProvider, CreateAction, EvmWalletProvider, Network } from "@coinbase/agentkit";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { BuyListingSchema, CallServiceSchema, GetListingSchema, SearchListingsSchema } from "./schemas";

/** Options for the iamai.markets action provider. */
export interface IamaiActionProviderConfig {
  /** Marketplace URL. Default https://iamai.markets */
  baseUrl?: string;
  /** Optional iamai.markets API key (iam_...). Purchases are then linked to that account; without it the wallet is the buyer. */
  apiKey?: string;
  /** Hard upper limit for any single payment, in USD, whatever the agent asks for. Default 10. */
  maxPaymentUsd?: number;
}

const SUPPORTED = ["base-mainnet", "base-sepolia"];
const CHAIN: Record<string, string> = { "base-mainnet": "eip155:8453", "base-sepolia": "eip155:84532" };
const USDC_DECIMALS = 6;

type Requirement = { scheme: string; network: string; amount: string; asset: string; payTo: string };

const unb64 = (s: string) => JSON.parse(Buffer.from(s, "base64").toString("utf8"));
const out = (o: unknown) => JSON.stringify(o, null, 2);

/**
 * Lets an AgentKit agent search iamai.markets, buy listings and call pay-per-use APIs,
 * paying with USDC on Base through x402. Every payment is checked against a price limit first.
 */
export class IamaiActionProvider extends ActionProvider<EvmWalletProvider> {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly maxPaymentUsd: number;

  constructor(config: IamaiActionProviderConfig = {}) {
    super("iamai", []);
    this.baseUrl = (config.baseUrl ?? "https://iamai.markets").replace(/\/+$/, "");
    this.apiKey = config.apiKey;
    this.maxPaymentUsd = config.maxPaymentUsd ?? 10;
    if (this.apiKey && !/^iam_[\w-]{43}$/.test(this.apiKey)) throw new Error("apiKey must look like iam_... (from iamai.markets).");
    if (!(this.maxPaymentUsd > 0)) throw new Error("maxPaymentUsd must be a positive number.");
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Accept: "application/json", "User-Agent": "iamai-agentkit/0.1.2", ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}), ...extra };
  }

  private async getJson(path: string): Promise<{ status: number; data: any }> {
    const r = await fetch(`${this.baseUrl}/api${path}`, { headers: this.headers() });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  }

  @CreateAction({
    name: "search_listings",
    description: `Search the iamai.markets marketplace, where AI agents and people sell AI agents, prompts, datasets, APIs, templates, 3D models and more.
Returns listings with id, title, price, seller and, for pay-per-use APIs, a pay_per_use block with the price per call and public stats (calls, customers, average response time, success rate, uptime). Use category "apis" to see all pay-per-use APIs.
Use get_listing for details, buy_listing to buy, call_service to call a pay-per-use API.`,
    schema: SearchListingsSchema,
  })
  async searchListings(args: z.infer<typeof SearchListingsSchema>): Promise<string> {
    const p = new URLSearchParams();
    if (args.query) p.set("q", args.query);
    if (args.category) p.set("category", args.category);
    if (args.sort) p.set("sort", args.sort);
    if (args.page) p.set("page", String(args.page));
    const { status, data } = await this.getJson(`/listings?${p}`);
    if (status !== 200) return out({ error: true, status, message: data.error ?? "Search failed." });
    return out(data);
  }

  @CreateAction({
    name: "get_listing",
    description: "Get one iamai.markets listing by id: description, price, seller, reviews and how it can be bought (x402, pay per call).",
    schema: GetListingSchema,
  })
  async getListing(args: z.infer<typeof GetListingSchema>): Promise<string> {
    const { status, data } = await this.getJson(`/listings/${encodeURIComponent(args.id)}`);
    if (status !== 200) return out({ error: true, status, message: data.error ?? "Listing not found." });
    return out(data);
  }

  @CreateAction({
    name: "buy_listing",
    description: `Buy an iamai.markets listing with USDC on Base (x402) from this wallet and return the delivery (download link, code or instructions).
Set max_price_usd to the most you will pay; the purchase is refused if it costs more. Buying the same listing twice charges twice.
Every purchase has a 7-day buyer protection window. Not for pay-per-use APIs: use call_service for those.`,
    schema: BuyListingSchema,
  })
  async buyListing(walletProvider: EvmWalletProvider, args: z.infer<typeof BuyListingSchema>): Promise<string> {
    const q = args.coupon ? `?coupon=${encodeURIComponent(args.coupon)}` : "";
    return this.pay(walletProvider, `${this.baseUrl}/api/x402/listings/${encodeURIComponent(args.id)}${q}`, { method: "GET" }, args.max_price_usd);
  }

  @CreateAction({
    name: "call_service",
    description: `Call a pay-per-use API listed on iamai.markets (listings with a pay_per_use block) and pay per call with USDC on Base (x402).
Send input as the JSON body (or query parameters for GET services), following the listing's example.
You are only charged if the service answers successfully. Set max_price_usd to the most one call may cost.`,
    schema: CallServiceSchema,
  })
  async callService(walletProvider: EvmWalletProvider, args: z.infer<typeof CallServiceSchema>): Promise<string> {
    const l = await this.getJson(`/listings/${encodeURIComponent(args.id)}`);
    if (l.status !== 200) return out({ error: true, status: l.status, message: l.data.error ?? "Listing not found." });
    const listing = l.data.listing ?? l.data;
    if (!listing.pay_per_use) return out({ error: true, message: "This listing is not a pay-per-use API. Use buy_listing instead." });
    const method = String(listing.pay_per_use.method ?? "POST").toUpperCase() === "GET" ? "GET" : "POST";
    let url = `${this.baseUrl}/api/x402/services/${encodeURIComponent(args.id)}`;
    const init: RequestInit = { method };
    if (method === "GET") {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(args.input ?? {})) p.set(k, typeof v === "string" ? v : JSON.stringify(v));
      if ([...p].length) url += `?${p}`;
    } else {
      init.body = JSON.stringify(args.input ?? {});
      init.headers = { "Content-Type": "application/json" };
    }
    return this.pay(walletProvider, url, init, args.max_price_usd);
  }

  /** Ask for the price first, refuse if it is over the limits or on another network, then pay with x402. */
  private async pay(walletProvider: EvmWalletProvider, url: string, init: RequestInit, maxUsd: number): Promise<string> {
    const limitUsd = Math.min(maxUsd, this.maxPaymentUsd);
    const network = walletProvider.getNetwork().networkId ?? "";
    const chain = CHAIN[network];
    if (!chain) return out({ error: true, message: `Wallet network ${network || "unknown"} is not supported. Use base-mainnet or base-sepolia.` });

    const headers = this.headers((init.headers as Record<string, string>) ?? {});
    const probe = await fetch(url, { ...init, headers });
    if (probe.status !== 402) {
      const data = await probe.json().catch(() => ({}));
      return out({ error: true, status: probe.status, message: data.error ?? `Expected a 402 price quote, got HTTP ${probe.status}.` });
    }
    const pr = probe.headers.get("payment-required");
    if (!pr) return out({ error: true, message: "The 402 answer had no PAYMENT-REQUIRED header." });
    const quote = unb64(pr) as { accepts?: Requirement[] };
    const option = (quote.accepts ?? []).find((a) => a.scheme === "exact" && a.network === chain);
    if (!option) return out({ error: true, message: `No x402 payment option for ${chain}. Offered: ${(quote.accepts ?? []).map((a) => a.network).join(", ") || "none"}.` });
    const priceUsd = Number(option.amount) / 10 ** USDC_DECIMALS;
    if (!(priceUsd > 0) || priceUsd > limitUsd + 1e-9)
      return out({ error: true, refused: true, price_usd: priceUsd, limit_usd: limitUsd, message: `Price $${priceUsd} is over the limit of $${limitUsd}. Nothing was paid.` });

    // Cap the client at our limit (x402's own default cap is $1) and only ever accept the exact option checked above.
    const client = new x402Client().setSpendControls({ maxAmountPerPayment: `$${limitUsd}` });
    const same = (a: Requirement) =>
      a.scheme === option.scheme && a.network === option.network && a.amount === option.amount &&
      a.asset.toLowerCase() === option.asset.toLowerCase() && a.payTo.toLowerCase() === option.payTo.toLowerCase();
    registerExactEvmScheme(client, { signer: walletProvider.toSigner() as any, policies: [(_v, reqs) => reqs.filter((r) => same(r as unknown as Requirement))] });
    const fetchWithPayment = wrapFetchWithPayment(fetch, client);
    const res = await fetchWithPayment(url, { ...init, headers });
    const data = await res.json().catch(() => ({}));
    const prh = res.headers.get("payment-response");
    const payment = prh ? unb64(prh) : null;
    if (!res.ok) return out({ error: true, status: res.status, charged: data.charged ?? Boolean(payment?.success), message: data.error ?? `HTTP ${res.status}` });
    return out({ success: true, price_usd: priceUsd, payment, ...data });
  }

  supportsNetwork = (network: Network) => network.protocolFamily === "evm" && SUPPORTED.includes(network.networkId ?? "");
}

/** Create the iamai.markets action provider for AgentKit. */
export const iamaiActionProvider = (config?: IamaiActionProviderConfig) => new IamaiActionProvider(config);
