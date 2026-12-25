import { describe, expect, it } from "vitest";
import { parseConfig } from "../src/config";
import {
  buildClashConfig,
  buildNodes,
  buildSingBoxConfig,
  buildV2RaySubscription,
  buildVlessUri,
  detectSubscriptionFormat,
} from "../src/subscriptions";

const TEST_UUID = "123e4567-e89b-12d3-a456-426614174000";

function makeConfig() {
  const cfg = parseConfig({
    UUID: TEST_UUID,
    NODE_NAME: "KazumaVPN",
    DOH_URL: "https://cloudflare-dns.com/dns-query",
    PROXY_IP: "",
    CUSTOM_DOMAINS: "alt.example.com:8443#EU Fast",
  } as unknown as Env);
  if (!cfg) throw new Error("Expected valid config");
  return cfg;
}

describe("subscriptions", () => {
  it("builds VLESS URI with alpn=http/1.1, fp=ios, ed=2048, and optional proxyip", () => {
    const config = makeConfig();
    const nodes = buildNodes(config, "kazuma.workers.dev", {
      host: "proxy.test",
      port: 443,
    });
    expect(nodes).toHaveLength(2);

    const uri = buildVlessUri(nodes[0]);
    expect(uri.startsWith(`vless://${TEST_UUID}@kazuma.workers.dev:443?`)).toBe(true);
    const parsed = new URL(uri);
    expect(parsed.searchParams.get("alpn")).toBe("http/1.1");
    expect(parsed.searchParams.get("fp")).toBe("ios");
    expect(parsed.searchParams.get("type")).toBe("ws");
    expect(parsed.searchParams.get("security")).toBe("tls");
    expect(parsed.searchParams.get("path")).toContain("/ws?ed=2048&proxyip=");
    expect(decodeURIComponent(parsed.hash.slice(1))).toBe("KazumaVPN • CF Edge");
  });

  it("base64-encodes V2Ray subscriptions", () => {
    const config = makeConfig();
    const nodes = buildNodes(config, "kazuma.workers.dev");
    const sub = buildV2RaySubscription(nodes);
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(sub), (c) => c.charCodeAt(0)),
    );
    const lines = decoded.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("vless://");
    expect(lines[1]).toContain("alt.example.com:8443");
  });

  it("generates valid sing-box JSON profile", () => {
    const config = makeConfig();
    const nodes = buildNodes(config, "kazuma.workers.dev");
    const json = JSON.parse(buildSingBoxConfig(nodes)) as {
      inbounds: Array<{ type: string; address: string[] }>;
      dns: { servers: Array<{ tag: string; address: string }> };
      outbounds: Array<{
        type: string;
        tag: string;
        tls?: { alpn: string[] };
        transport?: { path: string };
      }>;
      route: { rules: Array<{ action?: string; protocol?: string }> };
    };

    expect(json.inbounds[0].type).toBe("tun");
    expect(json.inbounds[0].address).toContain("172.19.0.1/30");
    expect(json.dns.servers.length).toBeGreaterThanOrEqual(2);
    expect(json.dns.servers.find((s) => s.tag === "remote-dns")?.address).toBe(
      "https://8.8.8.8/dns-query",
    );
    expect(json.outbounds.some((o) => o.type === "selector" && o.tag === "proxy")).toBe(true);
    expect(json.outbounds.some((o) => o.type === "urltest" && o.tag === "auto")).toBe(true);
    expect(json.outbounds.some((o) => o.type === "direct")).toBe(true);
    const vless = json.outbounds.find((o) => o.type === "vless");
    expect(vless?.tls?.alpn).toEqual(["http/1.1"]);
    expect(vless?.transport?.path).toBe("/ws");
    expect(vless?.transport?.path).not.toContain("ed=2048");
    expect(json.route.rules.some((r) => r.action === "sniff")).toBe(true);
    expect(json.route.rules.some((r) => r.protocol === "dns" && r.action === "hijack-dns")).toBe(
      true,
    );
    expect(json.route.rules.some((r) => r.protocol === "quic" && r.action === "reject")).toBe(
      true,
    );
  });

  it("generates Clash Meta YAML profile", () => {
    const config = makeConfig();
    const nodes = buildNodes(config, "kazuma.workers.dev");
    const yaml = buildClashConfig(nodes);
    expect(yaml).toContain("proxies:");
    expect(yaml).toContain("proxy-groups:");
    expect(yaml).toContain("type: vless");
    expect(yaml).toContain("max-early-data: 2048");
    expect(yaml).toContain("http/1.1");
    expect(yaml).toContain("https://8.8.8.8/dns-query");
    expect(yaml).toContain("AND,((NETWORK,UDP),(DST-PORT,443)),REJECT");
    expect(yaml).not.toContain("ed=2048");
  });

  it("detects subscription format from query or User-Agent", () => {
    expect(
      detectSubscriptionFormat(new URL("https://x.dev/sub/a?format=clash"), "Safari"),
    ).toBe("clash");
    expect(
      detectSubscriptionFormat(
        new URL("https://x.dev/sub/a"),
        "HiddifyNext/5.9.15 (ios) like ClashMeta v2ray sing-box",
      ),
    ).toBe("v2ray");
    expect(
      detectSubscriptionFormat(new URL("https://x.dev/sub/a"), "SFI/1.12.0 sing-box"),
    ).toBe("singbox");
    expect(
      detectSubscriptionFormat(new URL("https://x.dev/sub/a"), "ClashMeta/1.18"),
    ).toBe("clash");
    expect(
      detectSubscriptionFormat(new URL("https://x.dev/sub/a"), "Mozilla/5.0 iPhone"),
    ).toBe("v2ray");
  });
});
