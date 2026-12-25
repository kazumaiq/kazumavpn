const MAX_DNS_PACKET_BYTES = 4096;

function concatUint8Arrays(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  if (a.byteLength === 0) {
    return new Uint8Array(b);
  }
  if (b.byteLength === 0) {
    return new Uint8Array(a);
  }
  const merged = new Uint8Array(a.byteLength + b.byteLength);
  merged.set(a, 0);
  merged.set(b, a.byteLength);
  return merged;
}

export function createDnsUdpWritable(
  webSocket: WebSocket,
  vlessResponseHeader: Uint8Array,
  dohUrl: string,
  fetchFn: typeof fetch = fetch,
): WritableStream<Uint8Array> {
  let pending = new Uint8Array(0);
  let hasSentVlessHeader = false;
  let queue: Promise<void> = Promise.resolve();

  const processPacket = async (packet: Uint8Array): Promise<void> => {
    try {
      const requestBody = new Uint8Array(packet);
      const response = await fetchFn(dohUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/dns-message",
          Accept: "application/dns-message",
        },
        body: requestBody,
      });

      if (!response.ok) {
        console.error(
          JSON.stringify({
            message: "doh request failed",
            status: response.status,
          }),
        );
        return;
      }

      const dohResult = new Uint8Array(await response.arrayBuffer());
      if (dohResult.byteLength > 65535) {
        console.error(
          JSON.stringify({
            message: "doh response too large",
            bytes: dohResult.byteLength,
          }),
        );
        return;
      }

      const lengthPrefix = new Uint8Array(2);
      lengthPrefix[0] = (dohResult.byteLength >> 8) & 0xff;
      lengthPrefix[1] = dohResult.byteLength & 0xff;

      if (webSocket.readyState !== WebSocket.OPEN) {
        return;
      }

      if (!hasSentVlessHeader) {
        const frame = new Uint8Array(
          vlessResponseHeader.byteLength + 2 + dohResult.byteLength,
        );
        frame.set(vlessResponseHeader, 0);
        frame.set(lengthPrefix, vlessResponseHeader.byteLength);
        frame.set(dohResult, vlessResponseHeader.byteLength + 2);
        webSocket.send(frame);
        hasSentVlessHeader = true;
      } else {
        const frame = new Uint8Array(2 + dohResult.byteLength);
        frame.set(lengthPrefix, 0);
        frame.set(dohResult, 2);
        webSocket.send(frame);
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "doh forwarding error",
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  };

  return new WritableStream<Uint8Array>({
    write(chunk) {
      pending = concatUint8Arrays(pending, chunk);

      while (pending.byteLength >= 2) {
        const packetLen = (pending[0] << 8) | pending[1];
        if (packetLen === 0 || packetLen > MAX_DNS_PACKET_BYTES) {
          throw new Error(`Invalid DNS packet length: ${packetLen}`);
        }
        if (pending.byteLength < 2 + packetLen) {
          break;
        }
        const packet = pending.slice(2, 2 + packetLen);
        pending = pending.slice(2 + packetLen);
        queue = queue.then(() => processPacket(packet));
      }

      return queue;
    },
    async close() {
      await queue;
    },
  });
}
