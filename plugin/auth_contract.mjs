export const SESSION_COOKIE_NAMES = Object.freeze([
  '__Secure-authjs.session-token',
  'authjs.session-token',
  '__Secure-next-auth.session-token',
  'next-auth.session-token',
]);

export function parseApiTokenResponse(data, nowMs = Date.now()) {
  const accessToken = String(data?.accessToken ?? '').trim();
  if (!accessToken) return null;
  const rawExpAt = Number(data?.expiresAt);
  let expiresAtMs = (Number.isFinite(rawExpAt) && rawExpAt > 0)
    ? (rawExpAt < 1_000_000_000_000 ? rawExpAt * 1000 : rawExpAt)
    : 0;
  if (!(expiresAtMs > nowMs)) {
    const rawExpIn = Number(data?.expiresIn);
    expiresAtMs = nowMs + (Number.isFinite(rawExpIn) && rawExpIn > 0 ? rawExpIn * 1000 : 300_000);
  }
  return { accessToken, expiresAtMs };
}

export function extractSetCookieValue(headers, names = SESSION_COOKIE_NAMES) {
  let rawList = [];
  if (typeof headers?.getSetCookie === 'function') {
    rawList = headers.getSetCookie();
  } else {
    const headerVal = typeof headers?.get === 'function' ? headers.get('set-cookie') : headers?.['set-cookie'];
    if (Array.isArray(headerVal)) rawList = headerVal;
    else if (typeof headerVal === 'string' && headerVal.trim()) {
      rawList = headerVal.split(/,(?=\s*[^;,\s=]+=)/);
    }
  }
  const found = new Map();
  for (const raw of rawList) {
    const parts = String(raw || '').split(';');
    const pair = parts[0] || '';
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    if (!names.includes(name)) continue;
    const value = pair.slice(eq + 1).trim();
    const attrs = parts.slice(1).map((a) => a.trim());
    const maxAge = attrs.find((a) => /^max-age=/i.test(a));
    const expires = attrs.find((a) => /^expires=/i.test(a));
    const dead = !value
      || (maxAge && Number(maxAge.split('=')[1]) <= 0)
      || (expires && Date.parse(expires.slice(expires.indexOf('=') + 1)) <= Date.now());
    if (dead) found.delete(name);
    else found.set(name, value);
  }
  for (const name of names) {
    if (found.has(name)) return { name, value: found.get(name) };
  }
  return null;
}


