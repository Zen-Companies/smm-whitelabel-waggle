import "server-only";
import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import type { Resolver, Transport } from "./fetch-page";

// The real network for the website reader. The resolver returns every address of a host; the
// transport connects only to the address fetchPage already checked (its `lookup` never asks DNS),
// while TLS still checks the certificate against the host name.

export const nodeResolver: Resolver = async (hostname) => {
  const all = await lookup(hostname, { all: true, verbatim: true });
  return all.map((a) => ({ address: a.address, family: a.family === 6 ? 6 : 4 }));
};

export const nodeTransport: Transport = ({ url, address, signal, headers }) =>
  new Promise((resolve, reject) => {
    const pinned: LookupFunction = (_host, options, callback) => {
      if ((options as { all?: boolean }).all) {
        (callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [
          { address: address.address, family: address.family },
        ]);
      } else {
        callback(null, address.address, address.family);
      }
    };
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers,
        lookup: pinned,
        signal,
        agent: false,
      },
      (res) => {
        const h: Record<string, string | undefined> = {};
        for (const [k, v] of Object.entries(res.headers)) {
          h[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
        }
        resolve({
          status: res.statusCode ?? 0,
          headers: h,
          body: res,
          close: () => res.destroy(),
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
