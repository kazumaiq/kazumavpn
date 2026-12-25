import { parseConfig, parseProxyEndpoint, timingSafeEqualString } from "./config";
import {
  renderDecoyHtml,
  renderIconSvg,
  renderManifestJson,
  renderPanelHtml,
  renderQrSvg,
  renderSetupNeededHtml,
} from "./panel";
import {
  buildClashConfig,
  buildNodes,
  buildSingBoxConfig,
  buildV2RaySubscription,
  buildVlessUri,
  detectSubscriptionFormat,
} from "./subscriptions";
import { handleVlessWebSocket } from "./vless";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function htmlResponse(html: string, status = 200, noStore = false): Response {
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    ...SECURITY_HEADERS,
  };
  if (noStore) {
    headers["Cache-Control"] = "no-store";
  }
  return new Response(html, { status, headers });
}

function getCfMeta(request: Request): { colo: string; country: string } {
  const cf = (request as Request & { cf?: { colo?: unknown; country?: unknown } }).cf;
  const colo = typeof cf?.colo === "string" && cf.colo ? cf.colo : "CF";
  const country = typeof cf?.country === "string" && cf.country ? cf.country : "Global";
  return { colo, country };
}

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      const upgradeHeader = request.headers.get("Upgrade");
      const config = parseConfig(env);

      // WebSocket upgrade path for VLESS tunnel
      if (upgradeHeader && upgradeHeader.toLowerCase() === "websocket") {
        if (!config) {
          return new Response("UUID secret is not configured", { status: 503 });
        }
        return await handleVlessWebSocket(request, config);
      }

      // Public decoy landing page
      if (url.pathname === "/" || url.pathname === "") {
        return htmlResponse(renderDecoyHtml(), 200);
      }

      // Public app icon for PWA / Apple Touch Icon
      if (url.pathname === "/icon.svg") {
        return new Response(renderIconSvg(), {
          status: 200,
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "Cache-Control": "public, max-age=86400",
            ...SECURITY_HEADERS,
          },
        });
      }

      // Missing UUID secret setup guide
      if (!config) {
        if (url.pathname.startsWith("/api/")) {
          return Response.json(
            { error: "UUID secret is not configured" },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
        return htmlResponse(renderSetupNeededHtml(), 503, true);
      }

      // PWA Web App Manifest: /manifest-<secret>.webmanifest
      const manifestMatch = url.pathname.match(/^\/manifest-(.+)\.webmanifest$/);
      if (manifestMatch && manifestMatch[1]) {
        const token = safeDecodeSegment(manifestMatch[1]);
        if (await timingSafeEqualString(token, config.panelSecret)) {
          return new Response(renderManifestJson(config.panelSecret), {
            status: 200,
            headers: {
              "Content-Type": "application/manifest+json; charset=utf-8",
              "Cache-Control": "no-store",
              ...SECURITY_HEADERS,
            },
          });
        }
        return new Response("Not Found", { status: 404 });
      }

      // Subscription endpoint: /sub/<secret>
      const subMatch = url.pathname.match(/^\/sub\/([^/]+)$/);
      if (subMatch && subMatch[1]) {
        const token = safeDecodeSegment(subMatch[1]);
        if (!(await timingSafeEqualString(token, config.panelSecret))) {
          return new Response("Not Found", { status: 404 });
        }

        const proxyOverride = parseProxyEndpoint(url.searchParams.get("proxyip") ?? "");
        const nodes = buildNodes(config, url.hostname, proxyOverride);
        const format = detectSubscriptionFormat(
          url,
          request.headers.get("User-Agent") ?? "",
        );
        const profileTitle = encodeURIComponent(config.nodeName);

        const commonHeaders: Record<string, string> = {
          "Cache-Control": "no-store",
          "Profile-Title": `base64:${btoa(String.fromCharCode(...new TextEncoder().encode(config.nodeName)))}`,
          "Profile-Update-Interval": "24",
          "Subscription-Userinfo": "upload=0; download=0; total=0; expire=0",
          "Content-Disposition": `inline; filename="${profileTitle}"`,
          ...SECURITY_HEADERS,
        };

        if (format === "singbox") {
          return new Response(buildSingBoxConfig(nodes), {
            status: 200,
            headers: {
              ...commonHeaders,
              "Content-Type": "application/json; charset=utf-8",
            },
          });
        }

        if (format === "clash") {
          return new Response(buildClashConfig(nodes), {
            status: 200,
            headers: {
              ...commonHeaders,
              "Content-Type": "text/yaml; charset=utf-8",
            },
          });
        }

        if (format === "raw") {
          return new Response(nodes.map(buildVlessUri).join("\n"), {
            status: 200,
            headers: {
              ...commonHeaders,
              "Content-Type": "text/plain; charset=utf-8",
            },
          });
        }

        return new Response(buildV2RaySubscription(nodes), {
          status: 200,
          headers: {
            ...commonHeaders,
            "Content-Type": "text/plain; charset=utf-8",
          },
        });
      }

      // API Ping: /api/<secret>/ping
      const pingMatch = url.pathname.match(/^\/api\/([^/]+)\/ping$/);
      if (pingMatch && pingMatch[1]) {
        const token = safeDecodeSegment(pingMatch[1]);
        if (!(await timingSafeEqualString(token, config.panelSecret))) {
          return new Response("Not Found", { status: 404 });
        }
        const { colo, country } = getCfMeta(request);
        return Response.json(
          { ok: true, colo, country, ts: Date.now() },
          {
            status: 200,
            headers: {
              "Cache-Control": "no-store",
              ...SECURITY_HEADERS,
            },
          },
        );
      }

      // API Egress GeoIP: /api/<secret>/egress
      const egressMatch = url.pathname.match(/^\/api\/([^/]+)\/egress$/);
      if (egressMatch && egressMatch[1]) {
        const token = safeDecodeSegment(egressMatch[1]);
        if (!(await timingSafeEqualString(token, config.panelSecret))) {
          return new Response("Not Found", { status: 404 });
        }
        const { colo } = getCfMeta(request);
        try {
          const geoRes = await fetch(
            "http://ip-api.com/json/?fields=status,country,countryCode,city,isp,as,query",
            { signal: AbortSignal.timeout(4000) },
          );
          if (!geoRes.ok) {
            throw new Error(`GeoIP HTTP ${geoRes.status}`);
          }
          const geo = (await geoRes.json()) as {
            status?: string;
            query?: string;
            country?: string;
            countryCode?: string;
            city?: string;
            isp?: string;
            as?: string;
          };
          if (geo.status !== "success") {
            throw new Error("GeoIP lookup returned non-success status");
          }
          return Response.json(
            {
              ok: true,
              ip: geo.query ?? "",
              country: geo.country ?? "",
              countryCode: geo.countryCode ?? "",
              city: geo.city ?? "",
              isp: geo.isp ?? "",
              as: geo.as ?? "",
              colo,
            },
            {
              status: 200,
              headers: {
                "Cache-Control": "no-store",
                ...SECURITY_HEADERS,
              },
            },
          );
        } catch (error) {
          console.error(
            JSON.stringify({
              message: "egress geoip check failed",
              error: error instanceof Error ? error.message : String(error),
            }),
          );
          return Response.json(
            {
              ok: false,
              error: "Не удалось определить выходной IP",
              colo,
            },
            {
              status: 502,
              headers: {
                "Cache-Control": "no-store",
                ...SECURITY_HEADERS,
              },
            },
          );
        }
      }

      // API QR SVG: /api/<secret>/qr?text=...
      const qrMatch = url.pathname.match(/^\/api\/([^/]+)\/qr$/);
      if (qrMatch && qrMatch[1]) {
        const token = safeDecodeSegment(qrMatch[1]);
        if (!(await timingSafeEqualString(token, config.panelSecret))) {
          return new Response("Not Found", { status: 404 });
        }
        const text = url.searchParams.get("text") ?? "";
        if (text.length === 0 || text.length > 2048) {
          return Response.json(
            { error: "Query parameter 'text' must be 1..2048 characters" },
            { status: 400, headers: { "Cache-Control": "no-store" } },
          );
        }
        return new Response(renderQrSvg(text), {
          status: 200,
          headers: {
            "Content-Type": "image/svg+xml; charset=utf-8",
            "Cache-Control": "no-store",
            ...SECURITY_HEADERS,
          },
        });
      }

      // Authenticated PWA control panel: /<secret>
      const singleSegmentMatch = url.pathname.match(/^\/([^/]+)\/?$/);
      if (singleSegmentMatch && singleSegmentMatch[1]) {
        const token = safeDecodeSegment(singleSegmentMatch[1]);
        if (await timingSafeEqualString(token, config.panelSecret)) {
          const { colo, country } = getCfMeta(request);
          const origin = url.origin;
          const secretEncoded = encodeURIComponent(config.panelSecret);
          const nodes = buildNodes(config, url.hostname);
          const proxyIpDefault =
            config.proxyIps.length > 0
              ? `${config.proxyIps[0].host}:${config.proxyIps[0].port}`
              : "";

          const html = renderPanelHtml({
            origin,
            secret: config.panelSecret,
            nodeName: config.nodeName,
            primaryVlessUri: buildVlessUri(nodes[0]),
            subUrl: `${origin}/sub/${secretEncoded}`,
            singBoxUrl: `${origin}/sub/${secretEncoded}?format=singbox`,
            clashUrl: `${origin}/sub/${secretEncoded}?format=clash`,
            colo,
            country,
            proxyIpDefault,
            nodeCount: nodes.length,
          });
          return htmlResponse(html, 200, true);
        }
      }

      return new Response("Not Found", {
        status: 404,
        headers: SECURITY_HEADERS,
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "unhandled worker error",
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return Response.json(
        { error: "Internal server error" },
        { status: 500, headers: SECURITY_HEADERS },
      );
    }
  },
} satisfies ExportedHandler<Env>;
