import { connect } from "cloudflare:sockets";
import {
  type AppConfig,
  type ParsedProxyEndpoint,
  parseProxyEndpoint,
  timingSafeEqualBytes,
} from "./config";
import { createDnsUdpWritable } from "./dns";

const ADDRESS_TYPE_IPV4 = 1;
const ADDRESS_TYPE_DOMAIN = 2;
const ADDRESS_TYPE_IPV6 = 3;

const COMMAND_TCP = 1;
const COMMAND_UDP = 2;

export type VlessHeaderResult =
  | {
      hasError: false;
      addressRemote: string;
      addressType: number;
      portRemote: number;
      rawDataIndex: number;
      vlessVersion: number;
      isUDP: boolean;
    }
  | {
      hasError: true;
      message: string;
    };

export interface VlessHandlerDeps {
  connectFn?: typeof connect;
  fetchFn?: typeof fetch;
}

export function parseVlessHeader(
  buffer: ArrayBuffer,
  validUuidBytes: Uint8Array[],
): VlessHeaderResult {
  if (buffer.byteLength < 24) {
    return { hasError: true, message: "Invalid VLESS header length" };
  }

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const vlessVersion = bytes[0];

  const clientUuid = bytes.subarray(1, 17);
  let isValidUuid = false;
  for (const expected of validUuidBytes) {
    if (timingSafeEqualBytes(clientUuid, expected)) {
      isValidUuid = true;
    }
  }
  if (!isValidUuid) {
    return { hasError: true, message: "Invalid VLESS UUID" };
  }

  const addonsLength = bytes[17];
  const commandIndex = 18 + addonsLength;
  if (commandIndex + 4 > buffer.byteLength) {
    return { hasError: true, message: "Truncated VLESS command section" };
  }

  const command = bytes[commandIndex];
  let isUDP = false;
  if (command === COMMAND_TCP) {
    isUDP = false;
  } else if (command === COMMAND_UDP) {
    isUDP = true;
  } else {
    return { hasError: true, message: `Unsupported VLESS command: ${command}` };
  }

  const portRemote = view.getUint16(commandIndex + 1, false);
  const addressType = bytes[commandIndex + 3];
  const addressStart = commandIndex + 4;

  let addressRemote = "";
  let rawDataIndex = addressStart;

  if (addressType === ADDRESS_TYPE_IPV4) {
    if (addressStart + 4 > buffer.byteLength) {
      return { hasError: true, message: "Truncated IPv4 address" };
    }
    addressRemote = Array.from(bytes.subarray(addressStart, addressStart + 4)).join(
      ".",
    );
    rawDataIndex = addressStart + 4;
  } else if (addressType === ADDRESS_TYPE_DOMAIN) {
    if (addressStart + 1 > buffer.byteLength) {
      return { hasError: true, message: "Truncated domain length" };
    }
    const domainLen = bytes[addressStart];
    const domainStart = addressStart + 1;
    if (domainLen === 0 || domainStart + domainLen > buffer.byteLength) {
      return { hasError: true, message: "Truncated domain address" };
    }
    addressRemote = new TextDecoder().decode(
      bytes.subarray(domainStart, domainStart + domainLen),
    );
    rawDataIndex = domainStart + domainLen;
  } else if (addressType === ADDRESS_TYPE_IPV6) {
    if (addressStart + 16 > buffer.byteLength) {
      return { hasError: true, message: "Truncated IPv6 address" };
    }
    const segments: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      segments.push(view.getUint16(addressStart + i * 2, false).toString(16));
    }
    addressRemote = `[${segments.join(":")}]`;
    rawDataIndex = addressStart + 16;
  } else {
    return {
      hasError: true,
      message: `Unsupported address type: ${addressType}`,
    };
  }

  return {
    hasError: false,
    addressRemote,
    addressType,
    portRemote,
    rawDataIndex,
    vlessVersion,
    isUDP,
  };
}

export function decodeEarlyData(headerValue: string | null): {
  earlyData: ArrayBuffer | null;
  error: Error | null;
} {
  if (!headerValue) {
    return { earlyData: null, error: null };
  }
  try {
    const normalized = headerValue
      .replaceAll("-", "+")
      .replaceAll("_", "/")
      .trim();
    const padded =
      normalized.length % 4 === 0
        ? normalized
        : normalized + "=".repeat(4 - (normalized.length % 4));
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (bytes.byteLength < 24 || bytes[0] !== 0) {
      return { earlyData: null, error: null };
    }
    return { earlyData: bytes.buffer, error: null };
  } catch (error) {
    return {
      earlyData: null,
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
}

export function extractProxyIpOverride(url: URL): ParsedProxyEndpoint | null {
  const fromQuery = url.searchParams.get("proxyip");
  if (fromQuery) {
    return parseProxyEndpoint(fromQuery);
  }
  let decodedPath = url.pathname;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    // Use raw pathname if malformed percent-encoding
  }
  const qIdx = decodedPath.indexOf("?");
  if (qIdx !== -1) {
    const embeddedParams = new URLSearchParams(decodedPath.slice(qIdx + 1));
    const embeddedProxyIp = embeddedParams.get("proxyip");
    if (embeddedProxyIp) {
      return parseProxyEndpoint(embeddedProxyIp);
    }
  }
  const match = decodedPath.match(/(?:^|\/)proxyip=([^/?&#]+)/i);
  if (match && match[1]) {
    return parseProxyEndpoint(match[1]);
  }
  return null;
}

function toUint8Array(data: unknown): Uint8Array | null {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

function closeSocketSafely(socket: Socket | null): void {
  if (!socket) {
    return;
  }
  try {
    socket.close();
  } catch {
    // Ignore close errors on already-closed sockets
  }
}

function closeWebSocketSafely(
  ws: WebSocket,
  code = 1000,
  reason = "Closed",
): void {
  try {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close(code, reason);
    }
  } catch {
    // Ignore close errors
  }
}

function createWebSocketReadableStream(
  server: WebSocket,
  earlyData: ArrayBuffer | null,
): ReadableStream<Uint8Array> {
  let closed = false;
  let frameQueue: Promise<void> = Promise.resolve();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const enqueueFrame = (data: unknown) => {
        if (closed) {
          return;
        }
        const syncChunk = toUint8Array(data);
        if (syncChunk) {
          frameQueue = frameQueue.then(() => {
            if (!closed) {
              controller.enqueue(syncChunk);
            }
          });
          return;
        }
        if (data instanceof Blob) {
          frameQueue = frameQueue
            .then(async () => {
              const buf = await data.arrayBuffer();
              if (!closed) {
                controller.enqueue(new Uint8Array(buf));
              }
            })
            .catch((err) => {
              if (!closed) {
                closed = true;
                controller.error(err);
              }
            });
        }
      };

      const safeClose = () => {
        frameQueue = frameQueue.then(() => {
          if (closed) {
            return;
          }
          closed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        });
      };

      const safeError = (err: unknown) => {
        if (closed) {
          return;
        }
        closed = true;
        controller.error(err);
      };

      server.addEventListener("message", (event) => {
        enqueueFrame(event.data);
      });

      server.addEventListener("close", () => {
        safeClose();
      });

      server.addEventListener("error", (event) => {
        const message =
          "message" in event && typeof event.message === "string"
            ? event.message
            : "WebSocket error";
        safeError(new Error(message));
      });

      if (earlyData) {
        enqueueFrame(earlyData);
      }
    },
    cancel() {
      closed = true;
      closeWebSocketSafely(server);
    },
  });
}

const MAX_EARLY_BUFFER_BYTES = 64 * 1024;
const MAX_PROXY_IP_CANDIDATES = 3;

function selectProxyIpCandidates(
  url: URL,
  config: AppConfig,
): ParsedProxyEndpoint[] {
  const candidates: ParsedProxyEndpoint[] = [];
  const seen = new Set<string>();

  const addCandidate = (ep: ParsedProxyEndpoint | null) => {
    if (!ep) {
      return;
    }
    const key = `${ep.host.toLowerCase()}:${ep.port}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    candidates.push(ep);
  };

  addCandidate(extractProxyIpOverride(url));
  for (const ep of config.proxyIps) {
    addCandidate(ep);
    if (candidates.length >= MAX_PROXY_IP_CANDIDATES) {
      break;
    }
  }
  return candidates.slice(0, MAX_PROXY_IP_CANDIDATES);
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 0) {
    return new Uint8Array(0);
  }
  if (chunks.length === 1) {
    return chunks[0];
  }
  let total = 0;
  for (const c of chunks) {
    total += c.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

async function pipeRemoteToWebSocket(
  remoteSocket: Socket,
  webSocket: WebSocket,
  vlessResponseHeader: Uint8Array,
  onFirstIncomingData?: () => void,
  onNoIncomingData?: () => Promise<void>,
): Promise<void> {
  let headerSent = false;
  let hasIncomingData = false;

  try {
    await remoteSocket.readable.pipeTo(
      new WritableStream<Uint8Array>({
        write(chunk) {
          if (!hasIncomingData) {
            hasIncomingData = true;
            onFirstIncomingData?.();
          }
          if (webSocket.readyState !== WebSocket.OPEN) {
            throw new Error("WebSocket is no longer open");
          }
          if (!headerSent) {
            const payload = new Uint8Array(
              vlessResponseHeader.byteLength + chunk.byteLength,
            );
            payload.set(vlessResponseHeader, 0);
            payload.set(chunk, vlessResponseHeader.byteLength);
            webSocket.send(payload);
            headerSent = true;
          } else {
            webSocket.send(chunk);
          }
        },
      }),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "remote socket read error",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    closeSocketSafely(remoteSocket);
  }

  if (!hasIncomingData && onNoIncomingData) {
    await onNoIncomingData();
    return;
  }

  closeSocketSafely(remoteSocket);
  closeWebSocketSafely(webSocket);
}

async function writeToSocket(socket: Socket, data: Uint8Array): Promise<void> {
  if (data.byteLength === 0) {
    return;
  }
  const writer = socket.writable.getWriter();
  try {
    await writer.write(data);
  } finally {
    writer.releaseLock();
  }
}

export function attachVlessSession(
  server: WebSocket,
  earlyData: ArrayBuffer | null,
  proxyIps: ParsedProxyEndpoint[],
  config: AppConfig,
  deps: VlessHandlerDeps = {},
): Promise<void> {
  const connectFn = deps.connectFn ?? connect;
  const fetchFn = deps.fetchFn ?? fetch;

  const readable = createWebSocketReadableStream(server, earlyData);
  if ("binaryType" in server) {
    server.binaryType = "arraybuffer";
  }
  server.accept();

  const remoteState: {
    socket: Socket | null;
    isDns: boolean;
    dnsWriter: WritableStreamDefaultWriter<Uint8Array> | null;
    pipePromise: Promise<void> | null;
    hasIncomingData: boolean;
    closed: boolean;
    earlyChunks: Uint8Array[];
    earlyBytes: number;
  } = {
    socket: null,
    isDns: false,
    dnsWriter: null,
    pipePromise: null,
    hasIncomingData: false,
    closed: false,
    earlyChunks: [],
    earlyBytes: 0,
  };

  const bufferEarlyChunk = (chunk: Uint8Array) => {
    if (
      remoteState.hasIncomingData ||
      chunk.byteLength === 0 ||
      remoteState.earlyBytes >= MAX_EARLY_BUFFER_BYTES
    ) {
      return;
    }
    const remaining = MAX_EARLY_BUFFER_BYTES - remoteState.earlyBytes;
    const toStore =
      chunk.byteLength <= remaining
        ? chunk.slice()
        : chunk.slice(0, remaining);
    remoteState.earlyChunks.push(toStore);
    remoteState.earlyBytes += toStore.byteLength;
  };

  const clearEarlyBuffer = () => {
    remoteState.hasIncomingData = true;
    remoteState.earlyChunks = [];
    remoteState.earlyBytes = 0;
  };

  const connectAndPipe = async (
    targetHost: string,
    targetPort: number,
    initialPayload: Uint8Array,
    vlessResponseHeader: Uint8Array,
  ): Promise<void> => {
    bufferEarlyChunk(initialPayload);

    const resolveFallbackPort = (candidate: ParsedProxyEndpoint): number =>
      candidate.explicitPort ? candidate.port : targetPort;

    const tryFallbackAt = (index: number): { started: true } | { started: false } => {
      for (let i = index; i < proxyIps.length; i += 1) {
        if (remoteState.closed || server.readyState !== WebSocket.OPEN) {
          return { started: false };
        }
        const candidate = proxyIps[i];
        let fallbackSocket: Socket | null = null;
        try {
          fallbackSocket = connectFn({
            hostname: candidate.host,
            port: resolveFallbackPort(candidate),
          });
          remoteState.socket = fallbackSocket;
          const replay = concatChunks(remoteState.earlyChunks);
          const writePromise = writeToSocket(fallbackSocket, replay).catch(
            (writeError) => {
              console.error(
                JSON.stringify({
                  message: "proxyip fallback write failed",
                  error:
                    writeError instanceof Error
                      ? writeError.message
                      : String(writeError),
                }),
              );
              closeSocketSafely(fallbackSocket);
            },
          );
          const nextIndex = i + 1;
          remoteState.pipePromise = writePromise.then(() =>
            pipeRemoteToWebSocket(
              fallbackSocket!,
              server,
              vlessResponseHeader,
              clearEarlyBuffer,
              nextIndex < proxyIps.length
                ? () => runFallbackLoop(nextIndex)
                : undefined,
            ),
          );
          return { started: true };
        } catch (fallbackError) {
          console.error(
            JSON.stringify({
              message: "proxyip fallback connect failed",
              error:
                fallbackError instanceof Error
                  ? fallbackError.message
                  : String(fallbackError),
            }),
          );
          closeSocketSafely(fallbackSocket);
        }
      }
      return { started: false };
    };

    const runFallbackLoop = async (startIndex: number): Promise<void> => {
      for (let i = startIndex; i < proxyIps.length; i += 1) {
        if (remoteState.closed || server.readyState !== WebSocket.OPEN) {
          closeWebSocketSafely(server);
          return;
        }
        const candidate = proxyIps[i];
        let fallbackSocket: Socket | null = null;
        try {
          fallbackSocket = connectFn({
            hostname: candidate.host,
            port: resolveFallbackPort(candidate),
          });
          remoteState.socket = fallbackSocket;
          const replay = concatChunks(remoteState.earlyChunks);
          await writeToSocket(fallbackSocket, replay);
        } catch (fallbackError) {
          console.error(
            JSON.stringify({
              message: "proxyip fallback failed",
              error:
                fallbackError instanceof Error
                  ? fallbackError.message
                  : String(fallbackError),
            }),
          );
          closeSocketSafely(fallbackSocket);
          continue;
        }

        const nextIndex = i + 1;
        await pipeRemoteToWebSocket(
          fallbackSocket,
          server,
          vlessResponseHeader,
          clearEarlyBuffer,
          nextIndex < proxyIps.length
            ? () => runFallbackLoop(nextIndex)
            : undefined,
        );
        return;
      }
      closeWebSocketSafely(server, 1011, "Upstream connection failed");
    };

    let primarySocket: Socket | null = null;
    try {
      primarySocket = connectFn({ hostname: targetHost, port: targetPort });
      remoteState.socket = primarySocket;
      await writeToSocket(primarySocket, initialPayload);
    } catch (primaryError) {
      console.error(
        JSON.stringify({
          message: "direct connect failed",
          error:
            primaryError instanceof Error
              ? primaryError.message
              : String(primaryError),
        }),
      );
      closeSocketSafely(primarySocket);
      if (proxyIps.length > 0) {
        const result = tryFallbackAt(0);
        if (result.started) {
          return;
        }
      }
      closeWebSocketSafely(server, 1011, "Upstream connection failed");
      return;
    }

    remoteState.pipePromise = pipeRemoteToWebSocket(
      primarySocket,
      server,
      vlessResponseHeader,
      clearEarlyBuffer,
      proxyIps.length > 0 ? () => runFallbackLoop(0) : undefined,
    );
  };

  return readable
    .pipeTo(
      new WritableStream<Uint8Array>({
        async write(chunk) {
          if (remoteState.isDns && remoteState.dnsWriter) {
            await remoteState.dnsWriter.write(chunk);
            return;
          }

          if (remoteState.socket) {
            bufferEarlyChunk(chunk);
            await writeToSocket(remoteState.socket, chunk);
            return;
          }

          const headerBuffer = new Uint8Array(chunk).buffer;
          const parsed = parseVlessHeader(headerBuffer, config.uuidBytes);
          if (parsed.hasError) {
            console.error(
              JSON.stringify({
                message: "vless header rejected",
                reason: parsed.message,
              }),
            );
            closeWebSocketSafely(server, 1002, "Protocol error");
            throw new Error(parsed.message);
          }

          const vlessResponseHeader = new Uint8Array([parsed.vlessVersion, 0]);
          const initialPayload = chunk.subarray(parsed.rawDataIndex);

          if (parsed.isUDP) {
            if (parsed.portRemote !== 53) {
              console.error(
                JSON.stringify({
                  message: "unsupported udp port",
                  port: parsed.portRemote,
                }),
              );
              closeWebSocketSafely(server, 1003, "UDP only supported on port 53");
              throw new Error("UDP is only supported for DNS port 53");
            }

            remoteState.isDns = true;
            const dnsStream = createDnsUdpWritable(
              server,
              vlessResponseHeader,
              config.dohUrl,
              fetchFn,
            );
            remoteState.dnsWriter = dnsStream.getWriter();
            if (initialPayload.byteLength > 0) {
              await remoteState.dnsWriter.write(initialPayload);
            }
            return;
          }

          await connectAndPipe(
            parsed.addressRemote,
            parsed.portRemote,
            initialPayload,
            vlessResponseHeader,
          );
        },
        async close() {
          remoteState.closed = true;
          if (remoteState.dnsWriter) {
            await remoteState.dnsWriter.close();
            remoteState.dnsWriter = null;
          }
          closeSocketSafely(remoteState.socket);
          remoteState.socket = null;
          if (remoteState.pipePromise) {
            await remoteState.pipePromise;
          }
        },
        async abort() {
          remoteState.closed = true;
          if (remoteState.dnsWriter) {
            await remoteState.dnsWriter.abort().catch(() => undefined);
            remoteState.dnsWriter = null;
          }
          closeSocketSafely(remoteState.socket);
          closeWebSocketSafely(server);
        },
      }),
    )
    .catch((error) => {
      remoteState.closed = true;
      console.error(
        JSON.stringify({
          message: "vless websocket pipeline terminated",
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      closeSocketSafely(remoteState.socket);
      closeWebSocketSafely(server);
    });
}

export async function handleVlessWebSocket(
  request: Request,
  config: AppConfig,
  deps: VlessHandlerDeps = {},
): Promise<Response> {
  const url = new URL(request.url);
  const proxyIps = selectProxyIpCandidates(url, config);

  const webSocketPair = new WebSocketPair();
  const [client, server] = Object.values(webSocketPair);

  const { earlyData, error: earlyDataError } = decodeEarlyData(
    request.headers.get("Sec-WebSocket-Protocol"),
  );
  if (earlyDataError) {
    console.error(
      JSON.stringify({
        message: "early data decode failed",
        error: earlyDataError.message,
      }),
    );
  }

  void attachVlessSession(server, earlyData, proxyIps, config, deps);

  return new Response(null, {
    status: 101,
    webSocket: client,
  });
}
