export interface ParsedProxyEndpoint {
  host: string;
  port: number;
  explicitPort?: boolean;
}

export interface CustomDomainNode {
  host: string;
  port: number;
  label: string;
}

export interface AppConfig {
  uuids: string[];
  uuidBytes: Uint8Array[];
  primaryUuid: string;
  panelSecret: string;
  proxyIps: ParsedProxyEndpoint[];
  customDomains: CustomDomainNode[];
  dohUrl: string;
  nodeName: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_DOH_URL = "https://cloudflare-dns.com/dns-query";
const DEFAULT_NODE_NAME = "KazumaVPN";

export function parseUuidToBytes(uuid: string): Uint8Array | null {
  const trimmed = uuid.trim();
  if (!UUID_REGEX.test(trimmed)) {
    return null;
  }
  const hex = trimmed.replaceAll("-", "");
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function parseProxyEndpoint(raw: string): ParsedProxyEndpoint | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  let host = "";
  let portStr = "443";
  let explicitPort = false;

  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx <= 1) {
      return null;
    }
    host = trimmed.slice(1, closeIdx).trim();
    const rest = trimmed.slice(closeIdx + 1);
    if (rest.length > 0) {
      if (!rest.startsWith(":")) {
        return null;
      }
      portStr = rest.slice(1);
      explicitPort = true;
    }
  } else {
    const firstColon = trimmed.indexOf(":");
    const lastColon = trimmed.lastIndexOf(":");
    if (firstColon !== -1 && firstColon === lastColon) {
      host = trimmed.slice(0, lastColon).trim();
      portStr = trimmed.slice(lastColon + 1).trim();
      explicitPort = true;
    } else if (firstColon === -1) {
      host = trimmed;
    } else {
      // Bare IPv6 address without brackets
      host = trimmed;
    }
  }

  if (!host || /\s/.test(host) || host.includes("/") || host.includes("@")) {
    return null;
  }

  if (!/^\d{1,5}$/.test(portStr)) {
    return null;
  }
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }

  return { host, port, explicitPort };
}

export function parseProxyIpList(raw: string | undefined): ParsedProxyEndpoint[] {
  if (!raw) {
    return [];
  }
  const result: ParsedProxyEndpoint[] = [];
  for (const part of raw.split(",")) {
    const parsed = parseProxyEndpoint(part);
    if (parsed) {
      result.push(parsed);
    }
  }
  return result;
}

export function parseCustomDomains(raw: string | undefined): CustomDomainNode[] {
  if (!raw) {
    return [];
  }
  const nodes: CustomDomainNode[] = [];
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) {
      continue;
    }
    const hashIdx = trimmed.indexOf("#");
    const addrPart = hashIdx === -1 ? trimmed : trimmed.slice(0, hashIdx).trim();
    const labelPart =
      hashIdx === -1 ? "" : trimmed.slice(hashIdx + 1).trim();
    const parsed = parseProxyEndpoint(addrPart);
    if (!parsed) {
      continue;
    }
    nodes.push({
      host: parsed.host,
      port: parsed.port,
      label: labelPart || parsed.host,
    });
  }
  return nodes;
}

export function parseConfig(env: Env): AppConfig | null {
  const rawUuid = typeof env.UUID === "string" ? env.UUID : "";
  const uuids: string[] = [];
  const uuidBytes: Uint8Array[] = [];

  for (const part of rawUuid.split(",")) {
    const cleaned = part.trim().toLowerCase();
    const bytes = parseUuidToBytes(cleaned);
    if (bytes) {
      uuids.push(cleaned);
      uuidBytes.push(bytes);
    }
  }

  if (uuids.length === 0) {
    return null;
  }

  const primaryUuid = uuids[0];
  const rawSubToken = typeof env.SUB_TOKEN === "string" ? env.SUB_TOKEN.trim() : "";
  const panelSecret = rawSubToken || primaryUuid;

  const rawDoh = typeof env.DOH_URL === "string" ? env.DOH_URL.trim() : "";
  const dohUrl = rawDoh || DEFAULT_DOH_URL;

  const rawName = typeof env.NODE_NAME === "string" ? env.NODE_NAME.trim() : "";
  const nodeName = rawName || DEFAULT_NODE_NAME;

  return {
    uuids,
    uuidBytes,
    primaryUuid,
    panelSecret,
    proxyIps: parseProxyIpList(env.PROXY_IP),
    customDomains: parseCustomDomains(env.CUSTOM_DOMAINS),
    dohUrl,
    nodeName,
  };
}

export async function timingSafeEqualString(
  a: string,
  b: string,
): Promise<boolean> {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.byteLength; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}
