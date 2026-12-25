import type { AppConfig, ParsedProxyEndpoint } from "./config";

export interface VlessNode {
  name: string;
  server: string;
  port: number;
  host: string;
  sni: string;
  uuid: string;
  wsPath: string;
}

export type SubscriptionFormat = "v2ray" | "singbox" | "clash" | "raw";

export function buildWsPath(proxyIpOverride?: ParsedProxyEndpoint | null): string {
  if (!proxyIpOverride) {
    return "/ws?ed=2048";
  }
  const formatted = proxyIpOverride.host.includes(":")
    ? `[${proxyIpOverride.host}]:${proxyIpOverride.port}`
    : `${proxyIpOverride.host}:${proxyIpOverride.port}`;
  return `/ws?ed=2048&proxyip=${encodeURIComponent(formatted)}`;
}

export function buildSingBoxWsPath(
  proxyIpOverride?: ParsedProxyEndpoint | null,
): string {
  if (!proxyIpOverride) {
    return "/ws";
  }
  const formatted = proxyIpOverride.host.includes(":")
    ? `[${proxyIpOverride.host}]:${proxyIpOverride.port}`
    : `${proxyIpOverride.host}:${proxyIpOverride.port}`;
  return `/ws?proxyip=${encodeURIComponent(formatted)}`;
}

function stripEdQueryParam(wsPath: string): string {
  const qIdx = wsPath.indexOf("?");
  if (qIdx === -1) {
    return wsPath;
  }
  const pathname = wsPath.slice(0, qIdx);
  const params = new URLSearchParams(wsPath.slice(qIdx + 1));
  params.delete("ed");
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export function buildNodes(
  config: AppConfig,
  workerHostname: string,
  proxyIpOverride?: ParsedProxyEndpoint | null,
): VlessNode[] {
  const wsPath = buildWsPath(proxyIpOverride);
  const nodes: VlessNode[] = [
    {
      name: `${config.nodeName} • CF Edge`,
      server: workerHostname,
      port: 443,
      host: workerHostname,
      sni: workerHostname,
      uuid: config.primaryUuid,
      wsPath,
    },
  ];

  for (const custom of config.customDomains) {
    nodes.push({
      name: `${config.nodeName} • ${custom.label}`,
      server: custom.host,
      port: custom.port,
      host: workerHostname,
      sni: workerHostname,
      uuid: config.primaryUuid,
      wsPath,
    });
  }

  return nodes;
}

function formatHostForUri(host: string): string {
  if (host.includes(":") && !host.startsWith("[")) {
    return `[${host}]`;
  }
  return host;
}

export function buildVlessUri(node: VlessNode): string {
  const params = new URLSearchParams({
    encryption: "none",
    security: "tls",
    sni: node.sni,
    fp: "ios",
    alpn: "http/1.1",
    type: "ws",
    host: node.host,
    path: node.wsPath,
  });
  return `vless://${node.uuid}@${formatHostForUri(node.server)}:${node.port}?${params.toString()}#${encodeURIComponent(node.name)}`;
}

export function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function buildV2RaySubscription(nodes: VlessNode[]): string {
  const raw = nodes.map(buildVlessUri).join("\n");
  return encodeBase64Utf8(raw);
}

export function buildSingBoxConfig(nodes: VlessNode[]): string {
  const nodeTags = nodes.map((n) => n.name);

  const vlessOutbounds = nodes.map((node) => ({
    type: "vless",
    tag: node.name,
    server: node.server,
    server_port: node.port,
    uuid: node.uuid,
    tls: {
      enabled: true,
      server_name: node.sni,
      alpn: ["http/1.1"],
      utls: {
        enabled: true,
        fingerprint: "ios",
      },
    },
    transport: {
      type: "ws",
      path: stripEdQueryParam(node.wsPath),
      headers: {
        Host: node.host,
      },
      max_early_data: 2048,
      early_data_header_name: "Sec-WebSocket-Protocol",
    },
  }));

  const config = {
    log: {
      level: "warn",
      timestamp: true,
    },
    dns: {
      servers: [
        {
          tag: "remote-dns",
          address: "https://8.8.8.8/dns-query",
          detour: "proxy",
        },
        {
          tag: "direct-dns",
          address: "https://8.8.8.8/dns-query",
          detour: "direct",
        },
      ],
      strategy: "prefer_ipv4",
      final: "remote-dns",
    },
    inbounds: [
      {
        type: "tun",
        tag: "tun-in",
        address: ["172.19.0.1/30"],
        mtu: 9000,
        auto_route: true,
        strict_route: true,
        stack: "system",
      },
    ],
    outbounds: [
      {
        type: "selector",
        tag: "proxy",
        outbounds: ["auto", ...nodeTags, "direct"],
        default: nodeTags.length === 1 ? nodeTags[0] : "auto",
      },
      {
        type: "urltest",
        tag: "auto",
        outbounds: nodeTags,
        url: "https://www.gstatic.com/generate_204",
        interval: "5m",
        tolerance: 50,
      },
      ...vlessOutbounds,
      {
        type: "direct",
        tag: "direct",
      },
    ],
    route: {
      auto_detect_interface: true,
      final: "proxy",
      rules: [
        { action: "sniff" },
        { protocol: "dns", action: "hijack-dns" },
        { protocol: "quic", action: "reject" },
        { ip_is_private: true, outbound: "direct" },
      ],
    },
  };

  return JSON.stringify(config, null, 2);
}

function escapeYamlString(value: string): string {
  return JSON.stringify(value);
}

export function buildClashConfig(nodes: VlessNode[]): string {
  const proxiesYaml = nodes
    .map((node) => {
      return [
        `  - name: ${escapeYamlString(node.name)}`,
        `    type: vless`,
        `    server: ${escapeYamlString(node.server)}`,
        `    port: ${node.port}`,
        `    uuid: ${escapeYamlString(node.uuid)}`,
        `    network: ws`,
        `    tls: true`,
        `    udp: false`,
        `    servername: ${escapeYamlString(node.sni)}`,
        `    client-fingerprint: ios`,
        `    alpn:`,
        `      - http/1.1`,
        `    ws-opts:`,
        `      path: ${escapeYamlString(stripEdQueryParam(node.wsPath))}`,
        `      headers:`,
        `        Host: ${escapeYamlString(node.host)}`,
        `      max-early-data: 2048`,
        `      early-data-header-name: Sec-WebSocket-Protocol`,
      ].join("\n");
    })
    .join("\n");

  const nodeNameLines = nodes
    .map((node) => `      - ${escapeYamlString(node.name)}`)
    .join("\n");

  return [
    `mixed-port: 7890`,
    `allow-lan: false`,
    `mode: rule`,
    `log-level: warning`,
    `ipv6: false`,
    ``,
    `dns:`,
    `  enable: true`,
    `  enhanced-mode: fake-ip`,
    `  nameserver:`,
    `    - https://8.8.8.8/dns-query`,
    `    - https://dns.quad9.net/dns-query`,
    ``,
    `proxies:`,
    proxiesYaml,
    ``,
    `proxy-groups:`,
    `  - name: "KazumaVPN"`,
    `    type: select`,
    `    proxies:`,
    `      - "Auto"`,
    nodeNameLines,
    `      - DIRECT`,
    `  - name: "Auto"`,
    `    type: url-test`,
    `    url: https://www.gstatic.com/generate_204`,
    `    interval: 300`,
    `    proxies:`,
    nodeNameLines,
    ``,
    `rules:`,
    `  - AND,((NETWORK,UDP),(DST-PORT,443)),REJECT`,
    `  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve`,
    `  - IP-CIDR,10.0.0.0/8,DIRECT,no-resolve`,
    `  - IP-CIDR,172.16.0.0/12,DIRECT,no-resolve`,
    `  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve`,
    `  - MATCH,KazumaVPN`,
    ``,
  ].join("\n");
}

export function detectSubscriptionFormat(
  url: URL,
  userAgent: string,
): SubscriptionFormat {
  const explicit = url.searchParams.get("format")?.trim().toLowerCase();
  if (
    explicit === "v2ray" ||
    explicit === "singbox" ||
    explicit === "clash" ||
    explicit === "raw"
  ) {
    return explicit;
  }

  const ua = userAgent.toLowerCase();
  if (ua.includes("hiddify")) {
    return "v2ray";
  }
  if (ua.includes("sing-box") || ua.includes("sfi") || ua.includes("sfa")) {
    return "singbox";
  }
  if (ua.includes("clash") || ua.includes("stash") || ua.includes("mihomo")) {
    return "clash";
  }
  return "v2ray";
}
