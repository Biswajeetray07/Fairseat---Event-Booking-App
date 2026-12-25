import { isIPv6 } from "node:net";

const IPV4_IN_IPV6 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

/**
 * Who to count a request against. One home gets a whole block of IPv6 addresses (a /64) and can
 * use a new one for every request, so the block counts as one address.
 */
export function clientNetwork(ip: string): string {
  const ipv4 = IPV4_IN_IPV6.exec(ip)?.[1];
  if (ipv4) return ipv4;
  if (!isIPv6(ip)) return ip;

  // "::" stands for as many zeros as are missing
  const [start, end] = ip.split("::").map((part) => part.split(":").filter(Boolean));
  const zeros = Array<string>(8 - start.length - (end?.length ?? 0)).fill("0");
  const block = [...start, ...zeros, ...(end ?? [])].slice(0, 4);
  return `${block.map((group) => Number.parseInt(group, 16).toString(16)).join(":")}::/64`;
}
