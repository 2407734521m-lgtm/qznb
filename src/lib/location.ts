import { supabase } from './supabase';
import { isInApp } from './installedApp';

const LOCATION_MAX_LENGTH = 80;

// 工单 #11（2026-12-06）：定位误差不超过 1000 米。采样时只接受误差
// 1000 米以内的定位结果；坐标发去识别前粗化到 500 米网格，只保留
// 大致区域，具体位置不保存（保存的仍然只是区县级地区文字）。
const MAX_ACCURACY_METERS = 1000;
const GRID_METERS = 500;

function snapToGrid(latitude: number, longitude: number): { latitude: number; longitude: number } {
  const latStep = GRID_METERS / 111320;
  const cosLat = Math.max(0.2, Math.cos((latitude * Math.PI) / 180));
  const lonStep = GRID_METERS / (111320 * cosLat);
  return {
    latitude: Math.round(latitude / latStep) * latStep,
    longitude: Math.round(longitude / lonStep) * lonStep,
  };
}

export function normalizeSharedRegion(value: string): string {
  const cleaned = value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > LOCATION_MAX_LENGTH) {
    throw new Error('请填写 2～80 个字符的城市或地区名称。');
  }
  // Avoid accidentally storing a street-level address in this city/region field.
  if (/(?:\d{1,5}\s*(?:号|栋|幢|单元|室)|街道|小区|巷|弄|楼\d*)/.test(cleaned)) {
    throw new Error('这里只保存城市或地区，请不要填写街道、门牌号或楼栋信息。');
  }
  return cleaned;
}

// 位置获取失败的种类：界面据此决定下一步（被拒绝时引导去开权限或改用网络识别，
// 定位不到时直接给网络识别入口），不再只靠匹配错误文案猜。
export type LocationFailureKind =
  | 'denied' // 系统/浏览器明确拒绝了定位授权
  | 'unavailable' // 设备暂时定不到位（定位开关关、信号差、WebView 不支持等）
  | 'timeout' // 等太久没定到位
  | 'inaccurate' // 定到位了但误差超过 1000 米，不采用
  | 'unsupported' // 环境没有定位能力
  | 'identify' // 拿到坐标但识别不出城市/地区
  | 'network'; // 网络位置识别也失败

export class LocationError extends Error {
  kind: LocationFailureKind;
  constructor(kind: LocationFailureKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

function deniedMessage(): string {
  // 应用里就说应用、浏览器里就说浏览器：应用壳不是浏览器，
  // 「去浏览器授权」这类话在应用里只会让人摸不着头脑。
  return isInApp()
    ? '你没有允许应用定位。可以到系统设置里给「Class Memory」打开定位权限，也可以改用下面的网络位置识别，或手动填写城市/地区。'
    : '你没有允许浏览器定位。可以到浏览器设置里重新允许本站定位，也可以改用下面的网络位置识别，或手动填写城市/地区。';
}

async function geolocationPermissionState(): Promise<'granted' | 'denied' | 'prompt' | null> {
  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    return status?.state ?? null;
  } catch {
    return null;
  }
}

type PositionFix = { latitude: number; longitude: number; accuracy: number };

function samplePosition(budgetMs: number): Promise<PositionFix> {
  // 持续采样直到精度达标：只接受误差 1000 米以内的结果。第一笔结果
  // 往往是基站粗定位、误差几公里，GPS 信号跟上后会迅速变准，所以
  // 达标后也先采样一小段时间再采用，误差已经很小（≤50 米）则直接采用。
  // maximumAge 用 0：不吃缓存的旧位置，避免把人定到之前去过的地方。
  return new Promise((resolve, reject) => {
    let settled = false;
    let best: PositionFix | null = null;
    const startedAt = Date.now();
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      navigator.geolocation.clearWatch(watchId);
      fn();
    };
    const watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        const fix: PositionFix = {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
        };
        if (!best || fix.accuracy < best.accuracy) best = fix;
        const elapsed = Date.now() - startedAt;
        if (best.accuracy <= 50 || (best.accuracy <= MAX_ACCURACY_METERS && elapsed >= 2500)) {
          const chosen = best;
          finish(() => resolve(chosen));
        }
      },
      error => {
        // 权限被拒立刻收工；暂时定不到位先继续等，超时统一处理。
        if (error.code === error.PERMISSION_DENIED) finish(() => reject(error));
      },
      { enableHighAccuracy: true, maximumAge: 0 }
    );
    const timer = window.setTimeout(() => {
      finish(() => {
        if (best && best.accuracy <= MAX_ACCURACY_METERS) {
          resolve(best);
        } else if (best) {
          reject(new LocationError('inaccurate',
            `定位精度不够：当前误差约 ${Math.round(best.accuracy)} 米，本站只采用误差 ${MAX_ACCURACY_METERS} 米以内的结果。可以到窗边或室外重试，或改用下面的网络位置识别，也可以手动填写城市/地区。`));
        } else {
          reject({ code: 3, TIMEOUT: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2 } as GeolocationPositionError);
        }
      });
    }, budgetMs);
  });
}

async function getDeviceCoordinates(): Promise<{ latitude: number; longitude: number }> {
  if (!navigator.geolocation) {
    throw new LocationError('unsupported', isInApp()
      ? '当前应用不支持定位，请改用下面的网络位置识别，或手动填写城市或地区。'
      : '当前浏览器不支持定位，请改用下面的网络位置识别，或手动填写城市或地区。');
  }
  // 之前拒绝过授权时，浏览器不会再弹授权框，一次性定位会立刻被拒；
  // 先问权限状态，被拒就直接说明白，不让成员对着没反应的按钮干等。
  if (await geolocationPermissionState() === 'denied') {
    throw new LocationError('denied', deniedMessage());
  }
  try {
    // 高精度持续采样 22 秒：GPS 冷启动需要时间，达标（误差 ≤1000 米）
    // 就提前结束；超时仍不达标按精度不够处理，不拿粗结果凑数。
    const fix = await samplePosition(22000);
    return { latitude: fix.latitude, longitude: fix.longitude };
  } catch (error) {
    if (error instanceof LocationError) throw error;
    const code = (error as GeolocationPositionError)?.code;
    if (code === 1) throw new LocationError('denied', deniedMessage());
    if (code === 3) {
      throw new LocationError('timeout', '获取位置超时：室内或信号弱时定位会很慢。可以到窗边重试，或改用下面的网络位置识别，也可以手动填写城市/地区。');
    }
    throw new LocationError('unavailable', isInApp()
      ? '暂时无法获取位置，请确认手机定位开关已打开、应用定位权限已允许；也可以改用下面的网络位置识别，或手动填写城市/地区。'
      : '暂时无法获取位置，请确认手机定位开关已打开、浏览器定位权限已允许；也可以改用下面的网络位置识别，或手动填写城市/地区。');
  }
}

async function invokeErrorMessage(error: unknown): Promise<string> {
  // 函数以非 2xx 返回时，supabase-js 把响应体放在 error.context 里而不是 data 里，
  // 不挖出来用户就只会看到一句没头没脑的「暂时无法识别」。
  try {
    const ctx = (error as { context?: unknown })?.context;
    if (ctx instanceof Response) {
      const body = await ctx.clone().json().catch(() => null);
      if (body && typeof body.error === 'string') return body.error;
    }
  } catch { /* 挖不到就算了，用兜底文案 */ }
  return '';
}

function joinRegionParts(parts: Array<string | undefined>): string {
  const cleaned = [...new Set(parts.map(value => (typeof value === 'string' ? value.trim() : '')).filter(Boolean))];
  if (!cleaned.length) throw new Error('empty region');
  return normalizeSharedRegion(cleaned.join(' · ').slice(0, LOCATION_MAX_LENGTH));
}

async function fetchJson(url: string, timeoutMs = 10000): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
    if (!response.ok) throw new Error(`http ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// BigDataCloud 免费客户端识别：免密钥、支持跨域、中文地名；
// 带坐标时按坐标识别，不带坐标时按上网 IP 识别，返回结构一致。
// 只在成员本人点了同意之后才调用，坐标在调用前已经粗化到 500 米网格。
function parseBigDataCloud(result: any): string {
  // 坐标变细后 locality 可能是街道级地名，本站只保存区县级地区，
  // 先滤掉街道级名称再拼，否则会被地区校验拒绝、整条通道白走。
  const streetLike = (value: unknown) => typeof value === 'string'
    && /(街道|小区|巷|弄|号|栋|幢|单元|室)/.test(value);
  const parts = [result?.locality, result?.city, result?.principalSubdivision, result?.countryName]
    .filter(value => !streetLike(value));
  return joinRegionParts(parts);
}

async function reverseGeocodeBigDataCloud(latitude: number, longitude: number): Promise<string> {
  const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
  url.searchParams.set('latitude', latitude.toFixed(5));
  url.searchParams.set('longitude', longitude.toFixed(5));
  url.searchParams.set('localityLanguage', 'zh');
  return parseBigDataCloud(await fetchJson(url.toString()));
}

async function reverseGeocodeNominatim(latitude: number, longitude: number): Promise<string> {
  // 最后兜底：直连 OpenStreetMap 识别。国内直连这个域名经常很慢甚至打不开，
  // 所以只排在服务端与 BigDataCloud 都失败之后。坐标已粗化到 500 米网格，
  // 先按区县级（zoom 14）识别，识别不到再逐级放宽。
  for (const zoom of ['14', '12', '10']) {
    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', latitude.toFixed(5));
      url.searchParams.set('lon', longitude.toFixed(5));
      url.searchParams.set('zoom', zoom);
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('accept-language', 'zh-CN');
      const result = await fetchJson(url.toString());
      const address = result?.address && typeof result.address === 'object' ? result.address : {};
      // 与服务端同一口径：优先县级地名、滤掉街道级名称（如「同州街道」），
      // 否则拼出的标签会被地区校验拒绝。
      const streetLike = (value: unknown) => typeof value === 'string'
        && /(街道|小区|巷|弄|号|栋|幢|单元|室)/.test(value);
      const pick = (...values: unknown[]) => values.find(
        value => typeof value === 'string' && value.trim().length > 0 && !streetLike(value)
      ) as string | undefined;
      const local = pick(address.county, address.district, address.city_district,
        address.town, address.village, address.municipality, address.city);
      const prefecture = pick(address.region, address.city);
      const state = pick(address.state, address.province, address.state_district);
      return joinRegionParts([local, prefecture, state, address.country]);
    } catch { /* 换更粗的层级再试 */ }
  }
  throw new Error('nominatim empty');
}

/**
 * Requests a one-time device location only after the user explicitly chooses to share.
 * Only fixes accurate to within 1000 m are accepted; coordinates are snapped to a
 * 500 m grid before leaving the browser, and only the returned district/region
 * label is used by the caller and persisted to member_presence.
 * Throws LocationError so the caller can offer the network-based fallback.
 */
export async function resolveApproximateRegion(): Promise<string> {
  const coordinates = await getDeviceCoordinates();
  const { latitude, longitude } = snapToGrid(coordinates.latitude, coordinates.longitude);
  const { data, error } = await supabase.functions.invoke<{ location?: string; error?: string }>('location-reverse-geocode', {
    body: { latitude, longitude },
  });
  if (!error) {
    const location = typeof data?.location === 'string' ? data.location : '';
    if (location) {
      try {
        return normalizeSharedRegion(location);
      } catch { /* 服务端标签不合本站地区口径时继续走直连通道，不直接失败 */ }
    }
  }
  // 服务端识别没成时依次走两个直连通道；都失败时把服务端的真实原因告诉用户。
  try {
    return await reverseGeocodeBigDataCloud(latitude, longitude);
  } catch { /* 继续下一通道 */ }
  try {
    return await reverseGeocodeNominatim(latitude, longitude);
  } catch { /* 直连也失败，用服务端原因 */ }
  const message = error ? await invokeErrorMessage(error) : '';
  throw new LocationError('identify', message || '已拿到定位，但暂时识别不出所在地区。可以改用下面的网络位置识别，或手动填写城市/地区。');
}

/**
 * Network-based region lookup: resolves the city/region of the member's
 * internet connection (IP geolocation) without any device positioning.
 * Only call after the member explicitly chooses this method, and always
 * show the result for confirmation before saving — IP locations can be
 * off by a city when the carrier routes traffic through another city.
 */
export async function resolveRegionByNetwork(): Promise<string> {
  try {
    const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
    url.searchParams.set('localityLanguage', 'zh');
    return parseBigDataCloud(await fetchJson(url.toString()));
  } catch { /* 继续下一通道 */ }
  try {
    const result = await fetchJson('https://ipwho.is/?lang=zh-CN');
    if (result?.success === false) throw new Error('ipwho failed');
    return joinRegionParts([result?.city, result?.region, result?.country]);
  } catch { /* 两条通道都失败 */ }
  throw new LocationError('network', '网络位置识别暂时不可用，请手动填写城市或地区。');
}

export async function saveSharedRegion(value: string): Promise<string> {
  const location = normalizeSharedRegion(value);
  const { data, error } = await supabase.rpc('set_my_shared_region', { p_location: location });
  if (error) throw new Error(error.message);
  return typeof data === 'string' ? data : location;
}

export async function revokeSharedRegion(): Promise<void> {
  const { error } = await supabase.rpc('revoke_my_shared_region');
  if (error) throw new Error(error.message);
}
