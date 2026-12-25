import { describe, expect, it } from "vitest";
import { createDnsUdpWritable } from "../src/dns";

function frameDnsPacket(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(2 + payload.byteLength);
  out[0] = (payload.byteLength >> 8) & 0xff;
  out[1] = payload.byteLength & 0xff;
  out.set(payload, 2);
  return out;
}

function createFakeWs() {
  const sent: Uint8Array[] = [];
  const ws = {
    readyState: WebSocket.OPEN,
    send(data: ArrayBuffer | ArrayBufferView | string) {
      if (data instanceof ArrayBuffer) {
        sent.push(new Uint8Array(data));
      } else if (ArrayBuffer.isView(data)) {
        sent.push(
          new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)),
        );
      }
    },
  } as unknown as WebSocket;
  return { ws, sent };
}

describe("createDnsUdpWritable", () => {
  it("handles a single packet, prepends VLESS header once, and sends proper DoH POST", async () => {
    const { ws, sent } = createFakeWs();
    const captured: Array<{ url: string; method: string; contentType: string | null; bodyLen: number }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      const body = init?.body as Uint8Array;
      captured.push({
        url: String(input),
        method: init?.method ?? "GET",
        contentType: headers.get("Content-Type"),
        bodyLen: body.byteLength,
      });
      const reply = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]);
      return new Response(reply, {
        status: 200,
        headers: { "Content-Type": "application/dns-message" },
      });
    };

    const stream = createDnsUdpWritable(
      ws,
      new Uint8Array([0, 0]),
      "https://cloudflare-dns.com/dns-query",
      mockFetch,
    );
    const writer = stream.getWriter();

    const query = new Uint8Array([1, 2, 3, 4, 5]);
    await writer.write(frameDnsPacket(query));
    await writer.close();

    expect(captured).toEqual([
      {
        url: "https://cloudflare-dns.com/dns-query",
        method: "POST",
        contentType: "application/dns-message",
        bodyLen: 5,
      },
    ]);
    expect(sent).toHaveLength(1);
    expect(Array.from(sent[0])).toEqual([0, 0, 0, 4, 0xaa, 0xbb, 0xcc, 0xdd]);
  });

  it("handles two packets in one chunk and a packet split across chunks", async () => {
    const { ws, sent } = createFakeWs();
    let callIdx = 0;

    const mockFetch: typeof fetch = async () => {
      callIdx += 1;
      return new Response(new Uint8Array([callIdx, 0x10]), { status: 200 });
    };

    const stream = createDnsUdpWritable(
      ws,
      new Uint8Array([0, 0]),
      "https://cloudflare-dns.com/dns-query",
      mockFetch,
    );
    const writer = stream.getWriter();

    const p1 = frameDnsPacket(new Uint8Array([1, 1, 1]));
    const p2 = frameDnsPacket(new Uint8Array([2, 2]));
    const combined = new Uint8Array(p1.byteLength + p2.byteLength);
    combined.set(p1, 0);
    combined.set(p2, p1.byteLength);

    await writer.write(combined);

    const p3 = frameDnsPacket(new Uint8Array([3, 3, 3, 3]));
    await writer.write(p3.slice(0, 3));
    await writer.write(p3.slice(3));
    await writer.close();

    expect(sent).toHaveLength(3);
    // First reply includes 2-byte VLESS response header [0, 0]
    expect(Array.from(sent[0])).toEqual([0, 0, 0, 2, 1, 0x10]);
    // Subsequent replies contain only 2-byte length prefix + DNS payload
    expect(Array.from(sent[1])).toEqual([0, 2, 2, 0x10]);
    expect(Array.from(sent[2])).toEqual([0, 2, 3, 0x10]);
  });
});
