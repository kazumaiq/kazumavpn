import { describe, expect, it } from "vitest";
import {
  type AppConfig,
  parseConfig,
  parseProxyEndpoint,
  parseUuidToBytes,
  timingSafeEqualString,
} from "../src/config";
import {
  attachVlessSession,
  decodeEarlyData,
  extractProxyIpOverride,
  handleVlessWebSocket,
  parseVlessHeader,
} from "../src/vless";

const TEST_UUID = "123e4567-e89b-12d3-a456-426614174000";
const OTHER_UUID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function buildVlessPacket(opts: {
  uuid: string;
  version?: number;
  addons?: Uint8Array;
  command?: number;
  port?: number;
  addressType: number;
  addressBytes: Uint8Array;
  payload?: Uint8Array;
}): ArrayBuffer {
  const uuidBytes = parseUuidToBytes(opts.uuid);
  if (!uuidBytes) throw new Error("Invalid uuid in test helper");
  const addons = opts.addons ?? new Uint8Array(0);
  const payload = opts.payload ?? new Uint8Array(0);

  const totalLen =
    1 + 16 + 1 + addons.byteLength + 1 + 2 + 1 + opts.addressBytes.byteLength + payload.byteLength;
  const buf = new Uint8Array(totalLen);
  const view = new DataView(buf.buffer);

  let offset = 0;
  buf[offset++] = opts.version ?? 0;
  buf.set(uuidBytes, offset);
  offset += 16;
  buf[offset++] = addons.byteLength;
  buf.set(addons, offset);
  offset += addons.byteLength;
  buf[offset++] = opts.command ?? 1;
  view.setUint16(offset, opts.port ?? 443, false);
  offset += 2;
  buf[offset++] = opts.addressType;
  buf.set(opts.addressBytes, offset);
  offset += opts.addressBytes.byteLength;
  buf.set(payload, offset);

  return buf.buffer;
}

function makeTestConfig(proxyIp = ""): AppConfig {
  const cfg = parseConfig({
    UUID: TEST_UUID,
    NODE_NAME: "KazumaVPN",
    DOH_URL: "https://cloudflare-dns.com/dns-query",
    PROXY_IP: proxyIp,
    CUSTOM_DOMAINS: "",
  } as unknown as Env);
  if (!cfg) throw new Error("Failed to build test config");
  return cfg;
}

function createMockSocket(options: {
  incomingChunks?: Uint8Array[];
  onWrite?: (data: Uint8Array) => void;
  keepOpen?: boolean;
}) {
  const written: Uint8Array[] = [];
  let closed = false;
  let closeResolve!: () => void;
  const closedPromise = new Promise<void>((resolve) => {
    closeResolve = resolve;
  });

  let streamController!: ReadableStreamDefaultController<Uint8Array>;
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
      for (const chunk of options.incomingChunks ?? []) {
        controller.enqueue(chunk);
      }
      if (!options.keepOpen) {
        controller.close();
      }
    },
  });

  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      written.push(chunk.slice());
      options.onWrite?.(chunk);
    },
  });

  const socket = {
    readable,
    writable,
    closed: closedPromise,
    opened: Promise.resolve({ remoteAddress: "1.1.1.1", localAddress: "127.0.0.1" }),
    upgraded: false,
    secureTransport: "off",
    close() {
      if (!closed) {
        closed = true;
        try {
          streamController.close();
        } catch {
          // Already closed
        }
        closeResolve();
      }
      return closedPromise;
    },
    startTls() {
      return socket;
    },
  } as unknown as Socket;

  return { socket, written };
}

function createMockWebSocket() {
  const target = new EventTarget();
  const sent: Uint8Array[] = [];
  const waiters: Array<{ count: number; resolve: () => void }> = [];
  let accepted = false;
  let binaryType: "blob" | "arraybuffer" = "blob";
  let binaryTypeAtAccept: "blob" | "arraybuffer" | null = null;
  let readyState: number = WebSocket.OPEN;
  let closeCode: number | null = null;
  let closeReason: string | null = null;

  const notifyWaiters = () => {
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      if (sent.length >= waiters[i].count) {
        waiters[i].resolve();
        waiters.splice(i, 1);
      }
    }
  };

  const ws = {
    get readyState() {
      return readyState;
    },
    get binaryType() {
      return binaryType;
    },
    set binaryType(value: "blob" | "arraybuffer") {
      binaryType = value;
    },
    accept() {
      accepted = true;
      binaryTypeAtAccept = binaryType;
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    send(data: ArrayBuffer | ArrayBufferView | string) {
      if (data instanceof ArrayBuffer) {
        sent.push(new Uint8Array(data.slice(0)));
      } else if (ArrayBuffer.isView(data)) {
        sent.push(
          new Uint8Array(
            data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
          ),
        );
      }
      notifyWaiters();
    },
    close(code = 1000, reason = "") {
      if (readyState === WebSocket.CLOSED) return;
      readyState = WebSocket.CLOSED;
      closeCode = code;
      closeReason = reason;
      const evt = new Event("close") as Event & { code: number; reason: string };
      evt.code = code;
      evt.reason = reason;
      target.dispatchEvent(evt);
    },
  } as unknown as WebSocket;

  return {
    ws,
    sent,
    get accepted() {
      return accepted;
    },
    get binaryTypeAtAccept() {
      return binaryTypeAtAccept;
    },
    get closeCode() {
      return closeCode;
    },
    get closeReason() {
      return closeReason;
    },
    waitForSent(count: number) {
      if (sent.length >= count) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Timed out waiting for ${count} sent WS frame(s)`)),
          2000,
        );
        waiters.push({
          count,
          resolve: () => {
            clearTimeout(timer);
            resolve();
          },
        });
      });
    },
    emitMessage(data: ArrayBuffer | Uint8Array | Blob) {
      const payload =
        data instanceof Blob || data instanceof ArrayBuffer
          ? data
          : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
      target.dispatchEvent(new MessageEvent("message", { data: payload }));
    },
    emitClose() {
      ws.close(1000, "Client closed");
    },
  };
}

describe("config helpers", () => {
  it("parses valid proxy endpoints and rejects invalid ones", () => {
    expect(parseProxyEndpoint("proxy.example.com")).toEqual({
      host: "proxy.example.com",
      port: 443,
      explicitPort: false,
    });
    expect(parseProxyEndpoint("1.2.3.4:8443")).toEqual({
      host: "1.2.3.4",
      port: 8443,
      explicitPort: true,
    });
    expect(parseProxyEndpoint("[2606:4700::1]:443")).toEqual({
      host: "2606:4700::1",
      port: 443,
      explicitPort: true,
    });
    expect(parseProxyEndpoint("bad host:443")).toBeNull();
    expect(parseProxyEndpoint("example.com:99999")).toBeNull();
  });

  it("compares tokens in constant time", async () => {
    expect(await timingSafeEqualString("secret-token", "secret-token")).toBe(true);
    expect(await timingSafeEqualString("secret-token", "secret-toke")).toBe(false);
    expect(await timingSafeEqualString("secret-token", "other")).toBe(false);
  });
});

describe("parseVlessHeader", () => {
  const validBytes = [parseUuidToBytes(TEST_UUID)!];

  it("parses IPv4 TCP header with payload", () => {
    const payload = new TextEncoder().encode("GET / HTTP/1.1\r\n");
    const buf = buildVlessPacket({
      uuid: TEST_UUID,
      command: 1,
      port: 80,
      addressType: 1,
      addressBytes: new Uint8Array([93, 184, 216, 34]),
      payload,
    });

    const res = parseVlessHeader(buf, validBytes);
    expect(res.hasError).toBe(false);
    if (!res.hasError) {
      expect(res.addressRemote).toBe("93.184.216.34");
      expect(res.portRemote).toBe(80);
      expect(res.isUDP).toBe(false);
      expect(res.vlessVersion).toBe(0);
      expect(new TextDecoder().decode(buf.slice(res.rawDataIndex))).toBe(
        "GET / HTTP/1.1\r\n",
      );
    }
  });

  it("parses domain UDP/53 header and skips addons", () => {
    const domain = new TextEncoder().encode("example.com");
    const addr = new Uint8Array(1 + domain.byteLength);
    addr[0] = domain.byteLength;
    addr.set(domain, 1);

    const buf = buildVlessPacket({
      uuid: TEST_UUID,
      addons: new Uint8Array([1, 2, 3, 4]),
      command: 2,
      port: 53,
      addressType: 2,
      addressBytes: addr,
    });

    const res = parseVlessHeader(buf, validBytes);
    expect(res.hasError).toBe(false);
    if (!res.hasError) {
      expect(res.addressRemote).toBe("example.com");
      expect(res.portRemote).toBe(53);
      expect(res.isUDP).toBe(true);
    }
  });

  it("parses IPv6 TCP header", () => {
    const ipv6 = new Uint8Array([
      0x26, 0x06, 0x47, 0x00, 0x00, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01,
    ]);
    const buf = buildVlessPacket({
      uuid: TEST_UUID,
      command: 1,
      port: 443,
      addressType: 3,
      addressBytes: ipv6,
    });

    const res = parseVlessHeader(buf, validBytes);
    expect(res.hasError).toBe(false);
    if (!res.hasError) {
      expect(res.addressRemote).toBe("[2606:4700:0:0:0:0:0:1]");
      expect(res.portRemote).toBe(443);
    }
  });

  it("rejects invalid UUID, truncated buffer, and unsupported address type", () => {
    const wrongUuid = buildVlessPacket({
      uuid: OTHER_UUID,
      addressType: 1,
      addressBytes: new Uint8Array([1, 1, 1, 1]),
    });
    expect(parseVlessHeader(wrongUuid, validBytes).hasError).toBe(true);

    expect(parseVlessHeader(new ArrayBuffer(10), validBytes).hasError).toBe(true);

    const badType = buildVlessPacket({
      uuid: TEST_UUID,
      addressType: 9,
      addressBytes: new Uint8Array([1, 2, 3, 4]),
    });
    expect(parseVlessHeader(badType, validBytes).hasError).toBe(true);
  });
});

describe("decodeEarlyData & extractProxyIpOverride", () => {
  it("decodes URL-safe base64 VLESS early data", () => {
    const pkt = new Uint8Array(
      buildVlessPacket({
        uuid: TEST_UUID,
        addressType: 1,
        addressBytes: new Uint8Array([1, 1, 1, 1]),
      }),
    );
    let bin = "";
    for (const b of pkt) bin += String.fromCharCode(b);
    const b64url = btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

    const result = decodeEarlyData(b64url);
    expect(result.error).toBeNull();
    expect(result.earlyData).not.toBeNull();
    expect(new Uint8Array(result.earlyData!)).toEqual(pkt);
  });

  it("ignores non-VLESS subprotocol values", () => {
    expect(decodeEarlyData("chat")).toEqual({ earlyData: null, error: null });
    expect(decodeEarlyData(null)).toEqual({ earlyData: null, error: null });
  });

  it("extracts proxyip from query, path, or %3F-encoded pathname", () => {
    expect(
      extractProxyIpOverride(new URL("https://example.com/ws?proxyip=1.2.3.4:8443")),
    ).toEqual({ host: "1.2.3.4", port: 8443, explicitPort: true });
    expect(
      extractProxyIpOverride(new URL("https://example.com/proxyip=proxy.test:443")),
    ).toEqual({ host: "proxy.test", port: 443, explicitPort: true });
    expect(
      extractProxyIpOverride(
        new URL("https://example.com/ws%3Fed=2048%26proxyip=1.2.3.4:8443"),
      ),
    ).toEqual({ host: "1.2.3.4", port: 8443, explicitPort: true });
  });
});

describe("attachVlessSession & handleVlessWebSocket", () => {
  it("returns 101 upgrade with WebSocket and does not echo Sec-WebSocket-Protocol", async () => {
    const config = makeTestConfig();
    const request = new Request("https://kazuma.workers.dev/ws", {
      headers: {
        Upgrade: "websocket",
        "Sec-WebSocket-Protocol": "chat",
      },
    });
    const res = await handleVlessWebSocket(request, config);
    expect(res.status).toBe(101);
    expect(res.webSocket).not.toBeNull();
    expect(res.headers.get("Sec-WebSocket-Protocol")).toBeNull();
  });

  it("relays TCP traffic bidirectionally, sets binaryType before accept(), and prepends [0, 0]", async () => {
    const responseBody = new TextEncoder().encode("HELLO-WORLD");
    const mockSocket = createMockSocket({
      incomingChunks: [responseBody],
      keepOpen: true,
    });
    const mockWs = createMockWebSocket();
    const calls: Array<{ hostname: string; port: number }> = [];

    const config = makeTestConfig();
    const sessionPromise = attachVlessSession(mockWs.ws, null, [], config, {
      connectFn: (addr) => {
        calls.push(addr as { hostname: string; port: number });
        return mockSocket.socket;
      },
    });

    expect(mockWs.accepted).toBe(true);
    expect(mockWs.binaryTypeAtAccept).toBe("arraybuffer");

    const vlessBuf = buildVlessPacket({
      uuid: TEST_UUID,
      command: 1,
      port: 443,
      addressType: 1,
      addressBytes: new Uint8Array([93, 184, 216, 34]),
      payload: new TextEncoder().encode("PING-1"),
    });
    mockWs.emitMessage(vlessBuf);
    mockWs.emitMessage(new TextEncoder().encode("PING-2"));

    await mockWs.waitForSent(1);
    mockWs.emitClose();
    await sessionPromise;

    expect(calls).toEqual([{ hostname: "93.184.216.34", port: 443 }]);
    expect(mockSocket.written.map((c) => new TextDecoder().decode(c))).toEqual([
      "PING-1",
      "PING-2",
    ]);
    expect(mockWs.sent).toHaveLength(1);
    expect(mockWs.sent[0][0]).toBe(0);
    expect(mockWs.sent[0][1]).toBe(0);
    expect(new TextDecoder().decode(mockWs.sent[0].subarray(2))).toBe("HELLO-WORLD");
  });

  it("handles Blob binary WebSocket frames defensively in FIFO order", async () => {
    const mockSocket = createMockSocket({
      incomingChunks: [new TextEncoder().encode("BLOB-OK")],
      keepOpen: true,
    });
    const mockWs = createMockWebSocket();
    const config = makeTestConfig();

    const sessionPromise = attachVlessSession(mockWs.ws, null, [], config, {
      connectFn: () => mockSocket.socket,
    });

    const vlessBuf = buildVlessPacket({
      uuid: TEST_UUID,
      command: 1,
      port: 80,
      addressType: 1,
      addressBytes: new Uint8Array([93, 184, 216, 34]),
      payload: new TextEncoder().encode("PART-1"),
    });
    mockWs.emitMessage(new Blob([vlessBuf]));
    mockWs.emitMessage(new Blob([new TextEncoder().encode("PART-2")]));

    await mockWs.waitForSent(1);
    mockWs.emitClose();
    await sessionPromise;

    expect(mockSocket.written.map((c) => new TextDecoder().decode(c))).toEqual([
      "PART-1",
      "PART-2",
    ]);
    expect(new TextDecoder().decode(mockWs.sent[0].subarray(2))).toBe("BLOB-OK");
  });

  it("uses targetPort when ProxyIP omits explicit port and explicit port otherwise", async () => {
    const emptyDirect = createMockSocket({ incomingChunks: [] });
    const emptyProxyImplicit = createMockSocket({ incomingChunks: [] });
    const okProxyExplicit = createMockSocket({
      incomingChunks: [new TextEncoder().encode("PORT-OK")],
    });
    const mockWs = createMockWebSocket();
    const calls: Array<{ hostname: string; port: number }> = [];

    const config = makeTestConfig("implicit.example.com,explicit.example.com:8443");
    const sessionPromise = attachVlessSession(
      mockWs.ws,
      null,
      config.proxyIps,
      config,
      {
        connectFn: (addr) => {
          calls.push(addr as { hostname: string; port: number });
          if (calls.length === 1) return emptyDirect.socket;
          if (calls.length === 2) return emptyProxyImplicit.socket;
          return okProxyExplicit.socket;
        },
      },
    );

    mockWs.emitMessage(
      buildVlessPacket({
        uuid: TEST_UUID,
        command: 1,
        port: 80,
        addressType: 1,
        addressBytes: new Uint8Array([172, 67, 1, 9]),
        payload: new TextEncoder().encode("GET / HTTP/1.1\r\n\r\n"),
      }),
    );

    await sessionPromise;

    expect(calls).toEqual([
      { hostname: "172.67.1.9", port: 80 },
      { hostname: "implicit.example.com", port: 80 },
      { hostname: "explicit.example.com", port: 8443 },
    ]);
    expect(new TextDecoder().decode(mockWs.sent[0].subarray(2))).toBe("PORT-OK");
  });

  it("falls back to PROXY_IP when direct connect throws without blocking subsequent frames", async () => {
    const fallbackSocket = createMockSocket({
      incomingChunks: [new TextEncoder().encode("FROM-FALLBACK")],
      keepOpen: true,
    });
    const mockWs = createMockWebSocket();
    const calls: Array<{ hostname: string; port: number }> = [];

    const config = makeTestConfig("fallback.example.com:8443");
    const sessionPromise = attachVlessSession(
      mockWs.ws,
      null,
      [{ host: "fallback.example.com", port: 8443, explicitPort: true }],
      config,
      {
        connectFn: (addr) => {
          calls.push(addr as { hostname: string; port: number });
          if (calls.length === 1) {
            throw new Error("CF loop blocked");
          }
          return fallbackSocket.socket;
        },
      },
    );

    mockWs.emitMessage(
      buildVlessPacket({
        uuid: TEST_UUID,
        command: 1,
        port: 443,
        addressType: 1,
        addressBytes: new Uint8Array([104, 16, 132, 229]),
        payload: new TextEncoder().encode("REQ-1"),
      }),
    );
    mockWs.emitMessage(new TextEncoder().encode("REQ-2"));

    await mockWs.waitForSent(1);
    mockWs.emitClose();
    await sessionPromise;

    expect(calls).toEqual([
      { hostname: "104.16.132.229", port: 443 },
      { hostname: "fallback.example.com", port: 8443 },
    ]);
    expect(fallbackSocket.written.map((c) => new TextDecoder().decode(c))).toEqual([
      "REQ-1",
      "REQ-2",
    ]);
    expect(mockWs.sent).toHaveLength(1);
    expect(new TextDecoder().decode(mockWs.sent[0].subarray(2))).toBe("FROM-FALLBACK");
  });

  it("falls back across multiple PROXY_IP candidates when first returns 0 bytes", async () => {
    const emptyDirect = createMockSocket({ incomingChunks: [] });
    const emptyProxy1 = createMockSocket({ incomingChunks: [] });
    const okProxy2 = createMockSocket({
      incomingChunks: [new TextEncoder().encode("RECOVERED-2")],
    });
    const mockWs = createMockWebSocket();
    const calls: Array<{ hostname: string; port: number }> = [];

    const config = makeTestConfig("p1.example.com:443,p2.example.com:443");
    const sessionPromise = attachVlessSession(
      mockWs.ws,
      null,
      [
        { host: "p1.example.com", port: 443, explicitPort: true },
        { host: "p2.example.com", port: 443, explicitPort: true },
      ],
      config,
      {
        connectFn: (addr) => {
          calls.push(addr as { hostname: string; port: number });
          if (calls.length === 1) return emptyDirect.socket;
          if (calls.length === 2) return emptyProxy1.socket;
          return okProxy2.socket;
        },
      },
    );

    mockWs.emitMessage(
      buildVlessPacket({
        uuid: TEST_UUID,
        command: 1,
        port: 443,
        addressType: 1,
        addressBytes: new Uint8Array([172, 67, 1, 1]),
        payload: new TextEncoder().encode("DATA"),
      }),
    );

    await sessionPromise;

    expect(calls).toEqual([
      { hostname: "172.67.1.1", port: 443 },
      { hostname: "p1.example.com", port: 443 },
      { hostname: "p2.example.com", port: 443 },
    ]);
    expect(new TextDecoder().decode(okProxy2.written[0])).toBe("DATA");
    expect(mockWs.sent).toHaveLength(1);
    expect(new TextDecoder().decode(mockWs.sent[0].subarray(2))).toBe("RECOVERED-2");
  });

  it("replays buffered split-frame client handshake when direct socket closes with 0 bytes", async () => {
    const emptySocket = createMockSocket({ incomingChunks: [], keepOpen: true });
    const fallbackSocket = createMockSocket({
      incomingChunks: [new TextEncoder().encode("TLS-OK")],
    });
    const mockWs = createMockWebSocket();
    const calls: Array<{ hostname: string; port: number }> = [];

    const config = makeTestConfig("proxy.backup.net:443");
    const sessionPromise = attachVlessSession(
      mockWs.ws,
      null,
      [{ host: "proxy.backup.net", port: 443, explicitPort: true }],
      config,
      {
        connectFn: (addr) => {
          calls.push(addr as { hostname: string; port: number });
          return calls.length === 1 ? emptySocket.socket : fallbackSocket.socket;
        },
      },
    );

    // Frame 1: VLESS header with empty payload
    mockWs.emitMessage(
      buildVlessPacket({
        uuid: TEST_UUID,
        command: 1,
        port: 443,
        addressType: 1,
        addressBytes: new Uint8Array([172, 67, 1, 2]),
      }),
    );
    // Frame 2: TLS ClientHello sent in a separate frame
    mockWs.emitMessage(new TextEncoder().encode("CLIENT-HELLO"));
    // Close direct socket with 0 incoming bytes to trigger fallback
    await Promise.resolve();
    await Promise.resolve();
    await emptySocket.socket.close();

    await sessionPromise;

    expect(calls).toEqual([
      { hostname: "172.67.1.2", port: 443 },
      { hostname: "proxy.backup.net", port: 443 },
    ]);
    expect(new TextDecoder().decode(fallbackSocket.written[0])).toBe("CLIENT-HELLO");
    expect(mockWs.sent).toHaveLength(1);
    expect(new TextDecoder().decode(mockWs.sent[0].subarray(2))).toBe("TLS-OK");
  });

  it("closes WebSocket with code 1002 when VLESS UUID is invalid", async () => {
    const mockWs = createMockWebSocket();
    const config = makeTestConfig();

    const sessionPromise = attachVlessSession(mockWs.ws, null, [], config);
    mockWs.emitMessage(
      buildVlessPacket({
        uuid: OTHER_UUID,
        command: 1,
        port: 443,
        addressType: 1,
        addressBytes: new Uint8Array([1, 1, 1, 1]),
      }),
    );

    await sessionPromise;
    expect(mockWs.closeCode).toBe(1002);
  });
});
