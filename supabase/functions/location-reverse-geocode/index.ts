import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://qianzhi.pw",
  "https://www.qianzhi.pw",
  "https://admin.qianzhi.pw",
  "http://localhost:5173",
]);

function cors(origin: string | null): Record<string, string> {
  const allowed = origin && allowedOrigins.has(origin) ? origin : "https://qianzhi.pw";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(body: unknown, status: number, origin: string | null, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), ...extra, "Content-Type": "application/json; charset=utf-8" },
  });
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

async function cacheKey(secret: string, latitude: number, longitude: number): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  // 缓存版本前缀 "town-v1"：镇级上线前的旧标签只到县级，与新标签
  // 同一网格、同一 key 算法会撞上；加版本后旧县级标签永不命中，
  // 不用批量删缓存行，旧行 180 天到期后自然失效。
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("town-v1:" + latitude.toFixed(2) + "," + longitude.toFixed(2)),
  );
  return hex(new Uint8Array(signature));
}

function keyFromMap(raw: string | undefined): string {
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const preferred = parsed.default;
    if (typeof preferred === "string") return preferred;
    const first = Object.values(parsed).find(value => typeof value === "string");
    return typeof first === "string" ? first : "";
  } catch {
    return "";
  }
}

function uniqueParts(values: Array<string | undefined>): string[] {
  return [...new Set(values.map(value => (value || "").trim()).filter(Boolean))];
}

// AbortSignal.timeout 在个别运行时版本上会直接抛错，用 AbortController
// 手工计时最稳妥。日志只记上游状态码/错误名，绝不记坐标。
async function fetchWithTimeout(url: URL, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function streetLike(value: unknown): boolean {
  return typeof value === "string" && /(街道|小区|巷|弄|号|栋|幢|单元|室)/.test(value);
}

function pickName(...values: unknown[]): string | undefined {
  return values.find(
    value => typeof value === "string" && value.trim().length > 0 && !streetLike(value)
  ) as string | undefined;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigins.has(origin)) {
    return json({ error: "请求来源不受支持。" }, 403, origin);
  }
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (request.method !== "POST") return json({ error: "仅支持 POST 请求。" }, 405, origin);

  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return json({ error: "请先登录后再分享所在地区。" }, 401, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")
    || keyFromMap(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"));
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    || keyFromMap(Deno.env.get("SUPABASE_SECRET_KEYS"));
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "位置服务暂不可用，请手动填写城市或地区。" }, 503, origin);
  }

  const token = authorization.slice("Bearer ".length);
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user) {
    return json({ error: "登录状态已失效，请重新登录。" }, 401, origin);
  }

  let payload: { latitude?: unknown; longitude?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json({ error: "定位数据无效，请手动填写城市或地区。" }, 400, origin);
  }

  const rawLatitude = Number(payload.latitude);
  const rawLongitude = Number(payload.longitude);
  if (!Number.isFinite(rawLatitude) || !Number.isFinite(rawLongitude)
    || rawLatitude < -90 || rawLatitude > 90 || rawLongitude < -180 || rawLongitude > 180) {
    return json({ error: "定位数据无效，请手动填写城市或地区。" }, 400, origin);
  }

  // Enforce the ~1 km grid again on the server (0.01 degrees), matching the
  // client: the point sent upstream stays within the client's 1000 m error
  // budget, and exact GPS coordinates are never logged or stored. The cache
  // key uses the same 2-decimal grid, so labels cached for the old ~10 km
  // grid are never served for a 1 km cell.
  const latitude = Math.round(rawLatitude * 100) / 100;
  const longitude = Math.round(rawLongitude * 100) / 100;
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  try {
    const key = await cacheKey(serviceRoleKey, latitude, longitude);
    const { data: cached } = await serviceClient
      .from("location_geocode_cache")
      .select("location_label")
      .eq("location_key", key)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (cached?.location_label) {
      return json({ location: cached.location_label, precision: "town_region" }, 200, origin);
    }

    const { data: slotGranted, error: slotError } = await serviceClient.rpc("claim_location_geocode_slot");
    if (slotError) {
      return json({ error: "位置服务暂不可用，请手动填写城市或地区。" }, 503, origin);
    }
    if (slotGranted !== true) {
      return json({ error: "位置查询繁忙，请稍后重试，或手动填写城市/地区。" }, 429, origin, { "Retry-After": "1" });
    }

    // This environment setting allows the geocoding provider to be switched without a client release.
    const endpoint = (Deno.env.get("LOCATION_GEOCODER_ENDPOINT") || "https://nominatim.openstreetmap.org/reverse").trim();
    const endpointUrl = new URL(endpoint);
    if (endpointUrl.protocol !== "https:") {
      return json({ error: "位置服务配置无效，请手动填写城市或地区。" }, 503, origin);
    }
    endpointUrl.searchParams.set("format", "jsonv2");
    endpointUrl.searchParams.set("lat", latitude.toFixed(2));
    endpointUrl.searchParams.set("lon", longitude.toFixed(2));
    endpointUrl.searchParams.set("addressdetails", "1");
    endpointUrl.searchParams.set("accept-language", "zh-CN");

    // 镇级识别：先用 zoom 14 取镇名（address.town），拿不到镇再用
    // zoom 10 兜底到县/市；山区等没有镇/县名的格子再放宽到 8、5。
    // 取地名只取镇 → 县 → 市/区，村（village）永远不取：村子常常
    // 不到 1 公里宽，1000 米误差可能串村；县城点在 zoom 14 下会
    // 返回街道里的小自然村（如「太平村」），显示出来会误导人。
    // zoom 14 只给村名/街道名、拼不出镇/县/市时不采纳，留到更粗
    // 的层级再找县/市；各级都拼不出带镇/县/市的标签时，才用
    // 仅有市/省的那一版作最后兜底。
    // 上游抖动（非 2xx/网络错误）同层级重试一次；每次上游调用间隔
    // 至少 1.1 秒，守住 Nominatim 每秒 1 次的使用政策。
    let parts: string[] = [];
    let fallbackParts: string[] = [];
    let upstreamFailed = false;
    let firstCall = true;
    for (const zoom of ["14", "10", "8", "5"]) {
      endpointUrl.searchParams.set("zoom", zoom);
      let accepted = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!firstCall) await new Promise(resolve => setTimeout(resolve, 1100));
        firstCall = false;
        try {
          const response = await fetchWithTimeout(endpointUrl, {
            headers: {
              "Accept": "application/json",
              "User-Agent": "QianzhiLocation/1.0 (+https://qianzhi.pw)",
              "Referer": "https://qianzhi.pw/",
            },
          }, 10000);
          if (!response.ok) {
            console.error("nominatim upstream status", response.status, "zoom", zoom);
            upstreamFailed = true;
            continue;
          }
          const result = await response.json();
          const address = result?.address && typeof result.address === "object" ? result.address : {};
          // zoom 14 下 address.city 可能是街道级地名（如平昌的「同州街道」），
          // 本站只保存镇级及以上的地区：镇与县是两档，各占一位
          // （「驷马镇 · 平昌县 · 巴中市」），再拼市/区，并滤掉街道级名称，
          // 否则拼出的标签会被前端的地区校验直接拒绝、整条定位链白走。
          const town = pickName(address.town);
          const county = pickName(address.county);
          const citySlot = pickName(address.city, address.city_district,
            address.district, address.municipality);
          const prefecture = pickName(address.region, address.city);
          const state = pickName(address.state, address.province, address.state_district);
          const zoomParts = uniqueParts([town, county, citySlot, prefecture, state, address.country]);
          upstreamFailed = false;
          if (town || county || citySlot) {
            parts = zoomParts;
            accepted = true;
          } else if (zoomParts.length && !fallbackParts.length) {
            fallbackParts = zoomParts;
          }
          break;
        } catch (error) {
          console.error("nominatim fetch failed", error instanceof Error ? error.name : "unknown", "zoom", zoom);
          upstreamFailed = true;
        }
      }
      if (accepted) break;
    }
    if (!parts.length) parts = fallbackParts;
    if (!parts.length) {
      // Nominatim 对机房出口 IP 经常限流/拒绝（2026-12-06 实测服务端通道
      // 恒 503、缓存表从未写入）：服务端再走一遍 BigDataCloud 兜底，
      // 与前端直连通道同一口径（滤街道级、只拼镇级及以上地区），
      // 避免服务端通道整条不可用时只能靠前端兜底。
      // BigDataCloud 的 locality 只能到县级（实测驷马镇点返回「平昌县」，
      // 给不出镇名），但个别地方可能返回村名：村名一律不要，退到县/市。
      try {
        // api.bigdatacloud.net 会 307 跳到 api-bdc.io，服务端直连后者更稳；
        // 带上本站 Referer/Origin，与前端直连通道同一副面孔。
        const bdcUrl = new URL("https://api-bdc.io/data/reverse-geocode-client");
        bdcUrl.searchParams.set("latitude", latitude.toFixed(2));
        bdcUrl.searchParams.set("longitude", longitude.toFixed(2));
        bdcUrl.searchParams.set("localityLanguage", "zh");
        const bdcResponse = await fetchWithTimeout(bdcUrl, {
          headers: {
            "Accept": "application/json",
            "Referer": "https://qianzhi.pw/",
            "Origin": "https://qianzhi.pw",
          },
        }, 10000);
        if (!bdcResponse.ok) {
          const detail = (await bdcResponse.text().catch(() => "")).replace(/\d/g, "#").slice(0, 160);
          console.error("bigdatacloud upstream status", bdcResponse.status, detail);
          upstreamFailed = true;
        } else {
          const bdc = await bdcResponse.json();
          const locality = typeof bdc?.locality === "string"
            && !/(村|屯|寨|组)$/.test(bdc.locality.trim())
            ? bdc.locality
            : undefined;
          parts = uniqueParts([
            pickName(locality),
            pickName(bdc?.city),
            pickName(bdc?.principalSubdivision),
            pickName(bdc?.countryName),
          ]);
          if (parts.length) upstreamFailed = false;
        }
      } catch (error) {
        console.error("bigdatacloud fetch failed", error instanceof Error ? error.name : "unknown");
        upstreamFailed = true;
      }
    }
    if (!parts.length) {
      return upstreamFailed
        ? json({ error: "地区识别暂时不可用，请稍后重试，或手动填写城市/地区。" }, 503, origin)
        : json({ error: "没有识别到城市或地区，请手动填写。" }, 422, origin);
    }
    const location = parts.join(" · ").slice(0, 80);
    const expiresAt = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();
    await serviceClient.from("location_geocode_cache").upsert({
      location_key: key,
      location_label: location,
      expires_at: expiresAt,
    }, { onConflict: "location_key" });

    return json({ location, precision: "town_region" }, 200, origin);
  } catch (error) {
    // Do not log request coordinates or upstream location payloads;
    // the error name alone is enough to tell failures apart in logs.
    console.error("location function failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "地区识别暂时不可用，请手动填写城市或地区。" }, 503, origin);
  }
});
