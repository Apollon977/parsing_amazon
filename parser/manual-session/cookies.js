import fs from 'node:fs/promises';
import path from 'node:path';

function normalizeCookieExpires(expires) {
  if (expires === 'Infinity') {
    return 'Infinity';
  }

  if (expires instanceof Date) {
    return expires.toISOString();
  }

  if (typeof expires?.toISOString === 'function') {
    return expires.toISOString();
  }

  return expires ?? null;
}

export function listCookies(session, url) {
  const cookies = session?.jar?.getCookiesSync(url) ?? [];

  return cookies.map((cookie) => ({
    key: cookie.key,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite ?? null,
    expires: normalizeCookieExpires(cookie.expires),
  }));
}

export function getCookieNames(session, url) {
  return listCookies(session, url).map((cookie) => cookie.key);
}

export function buildCookieHeader(session, url) {
  const cookies = session?.jar?.getCookiesSync(url) ?? [];

  return cookies.map((cookie) => `${cookie.key}=${cookie.value}`).join('; ');
}

export async function writeCookieSnapshot(session, filePath) {
  const snapshot = session?.jar?.serializeSync?.();

  if (!snapshot) {
    return null;
  }

  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(snapshot, null, 2), 'utf8');
  return filePath;
}
