export {};

declare global {
  interface Env {
    /**
     * Runtime secret: one or more RFC 4122 UUIDs separated by commas.
     * Set via Cloudflare Dashboard or `wrangler secret put UUID`.
     */
    UUID?: string;
    /**
     * Optional runtime secret used as the URL token for the PWA panel and subscriptions.
     * Falls back to the primary UUID when unset.
     */
    SUB_TOKEN?: string;
  }
}
