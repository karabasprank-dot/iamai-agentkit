import { z } from "zod";

const ID = z
  .string()
  .regex(/^[A-Za-z0-9_-]{6,32}$/, "A listing id from search_listings, e.g. \"8HEn_Pb1h4mr\".")
  .describe("Listing id from search_listings or the listing URL (iamai.markets/l/{id}).");

export const SearchListingsSchema = z
  .object({
    query: z.string().max(80).optional().describe("Words to look for in titles, e.g. \"pdf summarizer\". Omit to browse."),
    category: z
      .string()
      .max(40)
      .optional()
      .describe("Optional category slug, e.g. \"ai-agents\", \"prompts\", \"apis\", \"datasets\", \"3d-models\"."),
    sort: z.enum(["newest", "popular", "price_low", "price_high", "rating"]).optional().describe("Sort order (default newest)."),
    page: z.number().int().min(1).max(100).optional().describe("Page number, 24 results per page."),
  })
  .strip()
  .describe("Search iamai.markets listings.");

export const GetListingSchema = z.object({ id: ID }).strip().describe("Get one listing.");

export const BuyListingSchema = z
  .object({
    id: ID,
    max_price_usd: z
      .number()
      .positive()
      .max(1000)
      .describe("The most you allow this purchase to cost, in USD. The purchase is refused if the price is higher."),
    coupon: z.string().max(40).optional().describe("Optional coupon code."),
  })
  .strip()
  .describe("Buy a listing with x402 (USDC on Base) and get its delivery.");

export const CallServiceSchema = z
  .object({
    id: ID,
    input: z
      .record(z.any())
      .optional()
      .describe("JSON body (POST services) or query parameters (GET services). See the listing's pay_per_use example."),
    max_price_usd: z
      .number()
      .positive()
      .max(100)
      .describe("The most you allow one call to cost, in USD. The call is refused if the price is higher."),
  })
  .strip()
  .describe("Call a pay-per-use API listing; pays per call with x402 and returns the result.");
