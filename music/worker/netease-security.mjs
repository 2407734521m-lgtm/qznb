// Small, runtime-independent security helpers shared by the NetEase Worker and its tests.

export function normalizeMusicApiCookie(cookie) {
  const attributes = String(cookie || "")
    .split(";")
    .map(part => part.trim())
    .filter(part => part && !/^SameSite=/i.test(part) && !/^Secure$/i.test(part));
  return `${attributes.join("; ")}; SameSite=Lax; Secure`;
}

export function isCrossSiteMusicApiRequest(request) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return Boolean((origin && origin !== url.origin) || fetchSite === "cross-site");
}

// Fail-closed companion for state-changing provider APIs: a browser POST from
// our own pages always carries Origin and/or Sec-Fetch-Site, so a request with
// neither header has no same-site evidence at all. Only the Migu adapter opts
// into this stricter check; other platforms keep the behavior above.
export function isMissingSameSiteEvidence(request) {
  return !request.headers.get("origin") && !request.headers.get("sec-fetch-site");
}

// Log-safe error summary: name, a URL-stripped message and an HTTP status when
// present. Axios-style errors carry config/headers (pacmtoken, ST tokens,
// password ciphertext) and request URLs; none of that may reach the logs.
export function describeErrorForLog(error) {
  const name = typeof error?.name === "string" && error.name ? error.name : "Error";
  const rawMessage = typeof error?.message === "string" ? error.message : "";
  const message = rawMessage.replace(/https?:\/\/\S+/g, "[url]").slice(0, 200);
  const status = Number(error?.response?.status ?? error?.status);
  return {
    name,
    message,
    ...(Number.isSafeInteger(status) && status >= 100 && status <= 599 ? { status } : {}),
  };
}

// NetEase QR login may return a large cookie set. When the QR checker explicitly
// requests noCookie=true, the adapter must keep those cookies in the JSON body
// instead of emitting multiple Set-Cookie response headers.
export function shouldSuppressNeteaseQrCookieHeader(route, query = {}) {
  if (route !== "/login/qr/check") return false;
  const value = query && query.noCookie;
  return value === true || value === 1 || /^(true|1)$/i.test(String(value ?? "").trim());
}
