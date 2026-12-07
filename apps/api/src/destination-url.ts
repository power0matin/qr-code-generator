import { isIP } from 'node:net';

const maximumDestinationLength = 2_048;

function isPrivateOrReservedIpv4(host: string): boolean {
  const octets = host.split('.').map(Number);
  if (octets.length !== 4 || octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) {
    return true;
  }
  const [a = 0, b = 0, c = 0] = octets;

  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return false;
}

function ipv6ToBigInt(address: string): bigint | null {
  const normalized = address.toLowerCase();
  if (normalized.includes('.')) return null;
  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;

  const groups = [...left, ...Array.from({ length: missing }, () => '0'), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;

  return groups.reduce((result, group) => (result << 16n) | BigInt(Number.parseInt(group, 16)), 0n);
}

function isPublicIpv6(host: string): boolean {
  const address = host.replace(/^\[|\]$/g, '');
  const value = ipv6ToBigInt(address);
  if (value === null) return false;

  // Accept global-unicast space only. This excludes unspecified, loopback,
  // link-local, unique-local, multicast, mapped and most special-use ranges.
  const globalUnicast = (value >> 125n) === 1n;
  if (!globalUnicast) return false;

  const prefix32 = value >> 96n;
  // Documentation, benchmarking, protocol-assignment and transition ranges
  // are not ordinary public unicast destinations. In particular, 6to4 can
  // embed private IPv4 addresses and must not bypass the IPv4 literal filter.
  if (
    (prefix32 >= 0x20010000n && prefix32 <= 0x200101ffn) ||
    prefix32 === 0x20010db8n ||
    (value >> 112n) === 0x2002n ||
    (value >> 108n) === 0x3fff0n
  ) return false;
  return true;
}

function isNonPublicLiteralIp(host: string): boolean {
  const address = host.replace(/^\[|\]$/g, '');
  const version = isIP(address);
  if (version === 4) return isPrivateOrReservedIpv4(address);
  if (version === 6) return !isPublicIpv6(address);
  return false;
}

export function normalizeDestinationUrl(value: unknown, redirectOrigin: string | null = null): string | null {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maximumDestinationLength ||
    value !== value.trim() ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    !parsed.hostname ||
    parsed.username.length > 0 ||
    parsed.password.length > 0
  ) {
    return null;
  }

  // DNS treats a trailing dot as the absolute form of the same hostname.
  // Strip it before checking local suffixes so names like localhost. cannot bypass
  // the local/private-host rejection. URL parsing already canonicalizes IPv4 forms.
  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    hostname.length === 0 ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    isNonPublicLiteralIp(hostname)
  ) {
    return null;
  }

  if (redirectOrigin && parsed.origin === redirectOrigin) return null;
  const normalized = parsed.toString();
  if (normalized.length > maximumDestinationLength) return null;
  return normalized;
}
