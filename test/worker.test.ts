import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";

const TEST_UUID = "123e4567-e89b-12d3-a456-426614174000";

function makeEnv(overrides: Record<string, string | undefined> = {}): Env {
  return {
    UUID: TEST_UUID,
    NODE_NAME: "KazumaVPN",
    DOH_URL: "https://cloudflare-dns.com/dns-query",
    PROXY_IP: "",
    CUSTOM_DOMAINS: "",
    ...overrides,
  } as unknown as Env;
}

describe("Worker fetch integration", () => {
  it("serves neutral decoy HTML at / without mentioning VPN or secrets", async () => {
    const res = await worker.fetch(new Request("https://kazuma.workers.dev/"), makeEnv());
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Service Operational");
    expect(html.toLowerCase()).not.toContain("vless");
    expect(html.toLowerCase()).not.toContain("vpn");
    expect(html).not.toContain(TEST_UUID);
  });

  it("returns 503 setup page when UUID is missing", async () => {
    const res = await worker.fetch(
      new Request("https://kazuma.workers.dev/setup"),
      makeEnv({ UUID: "" }),
    );
    expect(res.status).toBe(503);
    const html = await res.text();
    expect(html).toContain("UUID");
  });

  it("returns 404 for wrong panel and subscription tokens", async () => {
    const env = makeEnv();
    expect(
      (await worker.fetch(new Request("https://kazuma.workers.dev/wrong-token"), env)).status,
    ).toBe(404);
    expect(
      (await worker.fetch(new Request("https://kazuma.workers.dev/sub/wrong-token"), env)).status,
    ).toBe(404);
    expect(
      (await worker.fetch(new Request("https://kazuma.workers.dev/api/wrong-token/ping"), env))
        .status,
    ).toBe(404);
  });

  it("serves Russian PWA panel with deep links and inline SVG QR code", async () => {
    const res = await worker.fetch(
      new Request(`https://kazuma.workers.dev/${TEST_UUID}`),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const html = await res.text();
    expect(html).toContain("hiddify://import/");
    expect(html).toContain("streisand://import/");
    expect(html).toContain("sing-box://import-remote-profile");
    expect(html).toContain("v2box://install-sub");
    expect(html).toContain("<svg");
    expect(html).toContain("apple-mobile-web-app-capable");
  });

  it("serves valid PWA manifest for authenticated token", async () => {
    const res = await worker.fetch(
      new Request(`https://kazuma.workers.dev/manifest-${TEST_UUID}.webmanifest`),
      makeEnv(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/manifest+json");
    const manifest = (await res.json()) as { start_url: string; display: string };
    expect(manifest.start_url).toBe(`/${TEST_UUID}`);
    expect(manifest.display).toBe("standalone");
  });

  it("serves subscriptions in v2ray, singbox, and clash formats", async () => {
    const env = makeEnv();

    const v2rayRes = await worker.fetch(
      new Request(`https://kazuma.workers.dev/sub/${TEST_UUID}`),
      env,
    );
    expect(v2rayRes.status).toBe(200);
    expect(v2rayRes.headers.get("Profile-Update-Interval")).toBe("24");
    const decoded = atob(await v2rayRes.text());
    expect(decoded).toContain(`vless://${TEST_UUID}@kazuma.workers.dev:443`);

    const sbRes = await worker.fetch(
      new Request(`https://kazuma.workers.dev/sub/${TEST_UUID}?format=singbox`),
      env,
    );
    expect(sbRes.status).toBe(200);
    expect(sbRes.headers.get("Content-Type")).toContain("application/json");
    const sbJson = (await sbRes.json()) as { inbounds: Array<{ type: string }> };
    expect(sbJson.inbounds[0].type).toBe("tun");

    const clashRes = await worker.fetch(
      new Request(`https://kazuma.workers.dev/sub/${TEST_UUID}?format=clash`),
      env,
    );
    expect(clashRes.status).toBe(200);
    expect(await clashRes.text()).toContain("proxy-groups:");
  });

  it("serves ping JSON and QR SVG API endpoints with input validation", async () => {
    const env = makeEnv();

    const pingRes = await worker.fetch(
      new Request(`https://kazuma.workers.dev/api/${TEST_UUID}/ping`),
      env,
    );
    expect(pingRes.status).toBe(200);
    const ping = (await pingRes.json()) as { ok: boolean; colo: string; ts: number };
    expect(ping.ok).toBe(true);
    expect(typeof ping.colo).toBe("string");
    expect(typeof ping.ts).toBe("number");

    const qrRes = await worker.fetch(
      new Request(`https://kazuma.workers.dev/api/${TEST_UUID}/qr?text=hello-kazuma`),
      env,
    );
    expect(qrRes.status).toBe(200);
    expect(qrRes.headers.get("Content-Type")).toContain("image/svg+xml");
    expect(await qrRes.text()).toContain("<svg");

    const badQrRes = await worker.fetch(
      new Request(`https://kazuma.workers.dev/api/${TEST_UUID}/qr`),
      env,
    );
    expect(badQrRes.status).toBe(400);

    const tooLong = "a".repeat(2049);
    const longQrRes = await worker.fetch(
      new Request(`https://kazuma.workers.dev/api/${TEST_UUID}/qr?text=${tooLong}`),
      env,
    );
    expect(longQrRes.status).toBe(400);
  });

  it("serves egress GeoIP JSON behind token auth", async () => {
    const env = makeEnv();

    expect(
      (await worker.fetch(new Request("https://kazuma.workers.dev/api/wrong-token/egress"), env))
        .status,
    ).toBe(404);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        status: "success",
        query: "104.28.1.2",
        country: "Poland",
        countryCode: "PL",
        city: "Warsaw",
        isp: "Cloudflare, Inc.",
        as: "AS13335 Cloudflare, Inc.",
      }),
    );
    try {
      const egressRes = await worker.fetch(
        new Request(`https://kazuma.workers.dev/api/${TEST_UUID}/egress`),
        env,
      );
      expect(egressRes.status).toBe(200);
      expect(egressRes.headers.get("Cache-Control")).toBe("no-store");
      const data = (await egressRes.json()) as {
        ok: boolean;
        ip: string;
        country: string;
        countryCode: string;
      };
      expect(data.ok).toBe(true);
      expect(data.ip).toBe("104.28.1.2");
      expect(data.country).toBe("Poland");
      expect(data.countryCode).toBe("PL");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
