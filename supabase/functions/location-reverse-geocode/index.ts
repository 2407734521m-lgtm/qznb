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
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(latitude.toFixed(5) + "," + longitude.toFixed(5)),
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

// 与前端同一口径：坐标粗化到 500 米网格（工单 #11，2026-12-06）。
function snapToGrid(latitude: number, longitude: number): { latitude: number; longitude: number } {
  const latStep = 500 / 111320;
  const cosLat = Math.max(0.2, Math.cos((latitude * Math.PI) / 180));
  const lonStep = 500 / (111320 * cosLat);
  return {
    latitude: Math.round(latitude / latStep) * latStep,
    longitude: Math.round(longitude / lonStep) * lonStep,
  };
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

  // Enforce the 500 m grid again on the server. Exact GPS coordinates are never logged or stored.
  const { latitude, longitude } = snapToGrid(rawLatitude, rawLongitude);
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
      return json({ location: cached.location_label, precision: "district_region" }, 200, origin);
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
    endpointUrl.searchParams.set("lat", latitude.toFixed(5));
    endpointUrl.searchParams.set("lon", longitude.toFixed(5));
    endpointUrl.searchParams.set("addressdetails", "1");
    endpointUrl.searchParams.set("accept-language", "zh-CN");

    // 坐标已粗化到 500 米网格：先按区县级（zoom 14）识别，识别不到再
    // 逐级放宽到 12、10；上游抖动（非 2xx/网络错误）同层级重试一次。
    // 每次上游调用间隔至少 1.1 秒，守住 Nominatim 每秒 1 次的使用政策。
    let parts: string[] = [];
    let upstreamFailed = false;
    let firstCall = true;
    for (const zoom of ["14", "12", "10"]) {
      endpointUrl.searchParams.set("zoom", zoom);
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!firstCall) await new Promise(resolve => setTimeout(resolve, 1100));
        firstCall = false;
        try {
          const response = await fetch(endpointUrl, {
            headers: {
              "Accept": "application/json",
              "User-Agent": "QianzhiLocation/1.0 (+https://qianzhi.pw)",
              "Referer": "https://qianzhi.pw/",
            },
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok) {
            upstreamFailed = true;
            continue;
          }
          const result = await response.json();
          const address = result?.address && typeof result.address === "object" ? result.address : {};
          // zoom 14 下 address.city/suburb 可能是街道级地名（如平昌的「同州街道」），
          // 本站只保存区县级地区：优先取 county/district 等区县字段，并滤掉街道级名称，
          // 否则拼出的标签会被前端的地区校验直接拒绝、整条定位链白走。
          const streetLike = (value: unknown) => typeof value === "string"
            && /(街道|小区|巷|弄|号|栋|幢|单元|室)/.test(value);
          const pick = (...values: unknown[]) => values.find(
            value => typeof value === "string" && value.trim().length > 0 && !streetLike(value)
          ) as string | undefined;
          const local = pick(address.county, address.district, address.city_district,
            address.town, address.village, address.municipality, address.city);
          const prefecture = pick(address.region, address.city);
          const state = pick(address.state, address.province, address.state_district);
          parts = uniqueParts([local, prefecture, state, address.country]);
          upstreamFailed = false;
          break;
        } catch {
          upstreamFailed = true;
        }
      }
      if (parts.length) break;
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

    return json({ location, precision: "district_region" }, 200, origin);
  } catch {
    // Do not log request coordinates or upstream location payloads.
    return json({ error: "地区识别暂时不可用，请手动填写城市或地区。" }, 503, origin);
  }
});
