import { supabase } from './supabase';
import { isInApp } from './installedApp';

const LOCATION_MAX_LENGTH = 80;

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

function positionOnce(options: PositionOptions): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      error => reject(error),
      options
    );
  });
}

function positionWatch(timeoutMs: number): Promise<{ latitude: number; longitude: number }> {
  // watchPosition 会持续等信号变好再回第一笔结果，室内冷启动时常常
  // 比一次性 getCurrentPosition 更容易定到位；拿到第一笔就停。
  return new Promise((resolve, reject) => {
    let settled = false;
    const watchId = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        navigator.geolocation.clearWatch(watchId);
        resolve({ latitude: coords.latitude, longitude: coords.longitude });
      },
      error => {
        if (settled) return;
        // 权限被拒立刻收工；暂时定不到位先继续等，超时再放弃。
        if (error.code === error.PERMISSION_DENIED) {
          settled = true;
          window.clearTimeout(timer);
          navigator.geolocation.clearWatch(watchId);
          reject(error);
        }
      },
      { enableHighAccuracy: true, maximumAge: 60 * 1000 }
    );
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      navigator.geolocation.clearWatch(watchId);
      reject({ code: 3, TIMEOUT: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2 } as GeolocationPositionError);
    }, timeoutMs);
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
    // 高精度优先：低精度走网络定位，在没有谷歌定位服务的安卓机上经常直接失败；
    // 高精度会用 GPS/基站/Wi-Fi 一起定，室内慢一点但成功率明显更高。
    return await positionOnce({ enableHighAccuracy: true, timeout: 12000, maximumAge: 60 * 1000 });
  } catch (error) {
    const code = (error as GeolocationPositionError)?.code;
    if (code === 1) throw new LocationError('denied', deniedMessage());
    // 超时或暂时定不到位：换持续定位再等一轮，GPS 冷启动需要时间。
    try {
      return await positionWatch(15000);
    } catch (watchError) {
      const watchCode = (watchError as GeolocationPositionError)?.code;
      if (watchCode === 1) throw new LocationError('denied', deniedMessage());
      if (watchCode === 3 || code === 3) {
        throw new LocationError('timeout', '获取位置超时：室内或信号弱时定位会很慢。可以到窗边重试，或改用下面的网络位置识别，也可以手动填写城市/地区。');
      }
      throw new LocationError('unavailable', isInApp()
        ? '暂时无法获取位置，请确认手机定位开关已打开、应用定位权限已允许；也可以改用下面的网络位置识别，或手动填写城市/地区。'
        : '暂时无法获取位置，请确认手机定位开关已打开、浏览器定位权限已允许；也可以改用下面的网络位置识别，或手动填写城市/地区。');
    }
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
// 只在成员本人点了同意之后才调用，坐标在调用前已经粗略到约 10 公里。
function parseBigDataCloud(result: any): string {
  return joinRegionParts([
    result?.locality,
    result?.city,
    result?.principalSubdivision,
    result?.countryName,
  ]);
}

async function reverseGeocodeBigDataCloud(latitude: number, longitude: number): Promise<string> {
  const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
  url.searchParams.set('latitude', latitude.toFixed(1));
  url.searchParams.set('longitude', longitude.toFixed(1));
  url.searchParams.set('localityLanguage', 'zh');
  return parseBigDataCloud(await fetchJson(url.toString()));
}

async function reverseGeocodeNominatim(latitude: number, longitude: number): Promise<string> {
  // 最后兜底：直连 OpenStreetMap 识别。国内直连这个域名经常很慢甚至打不开，
  // 所以只排在服务端与 BigDataCloud 都失败之后。坐标已粗略到约 10 公里。
  for (const zoom of ['10', '8']) {
    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', latitude.toFixed(1));
      url.searchParams.set('lon', longitude.toFixed(1));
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
      const local = pick(address.county, address.town, address.village, address.municipality,
        address.city_district, address.district, address.city);
      const prefecture = pick(address.region, address.city);
      const state = pick(address.state, address.province, address.state_district);
      return joinRegionParts([local, prefecture, state, address.country]);
    } catch { /* 换更粗的层级再试 */ }
  }
  throw new Error('nominatim empty');
}

/**
 * Requests a one-time device location only after the user explicitly chooses to share.
 * Coordinates are rounded to roughly 10 km before leaving the browser; only the
 * returned city/region label is used by the caller and persisted to member_presence.
 * Throws LocationError so the caller can offer the network-based fallback.
 */
export async function resolveApproximateRegion(): Promise<string> {
  const coordinates = await getDeviceCoordinates();
  const latitude = Math.round(coordinates.latitude * 10) / 10;
  const longitude = Math.round(coordinates.longitude * 10) / 10;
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
