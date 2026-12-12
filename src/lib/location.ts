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
  | 'accuracy' // 定到位了，但估算误差超过 1000 米，没有保存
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

// 定位精度口径（工单 #11：误差不超过 1000 米）：
// - 只接受「设备报告的定位精度 + 粗化位移」合计不超过 1000 米的定位结果；
//   设备报告的精度是浏览器给出的估算半径（约 68% 置信），不是硬保证，
//   所以文案里统一说「估算误差」。
// - 坐标离开浏览器前先粗化到 0.01 度网格（约 1.1 公里 × 1 公里），
//   识别服务只收到粗化后的点；网站只保存识别出的镇级地区文字，
//   不保存原始坐标。粗化位移按每次定位的实际坐标精确计算并计入误差预算，
//   不是用网格最坏值一刀切：点越靠近网格中心，能接受的设备精度越宽。
// - GPS 与 OpenStreetMap / BigDataCloud 都是 WGS-84 坐标系，不做 GCJ-02
//   转换——转了反而会多出 100～700 米的系统偏差。
export const LOCATION_TARGET_ACCURACY_METERS = 1000;
export const LOCATION_GRID_DEGREES = 0.01;
// 估算误差已经足够小时直接采用，不让成员对着按钮干等信号继续变好。
const LOCATION_EXCELLENT_ERROR_METERS = 150;
// 第一次达到 1000 米内之后再给一小段时间等更好的信号，然后采用最好的一笔。
const LOCATION_REFINE_GRACE_MS = 4000;
// 一次定位的总等待上限：GPS 冷启动需要时间，但也不能无限等。
const LOCATION_ACQUIRE_TIMEOUT_MS = 25000;

export type DeviceFix = {
  latitude: number;
  longitude: number;
  /** 设备报告的定位精度（米）；缺失或无效时为 Infinity，表示无法验证精度。 */
  accuracy: number;
  timestamp: number;
};

export type LocationProgress = {
  /** 目前最好一笔定位的设备报告精度（米）。 */
  accuracyMeters: number;
  /** 目前最好一笔定位的估算总误差（设备精度 + 粗化位移，米）。 */
  totalErrorMeters: number;
};

export function coarsenCoordinates(latitude: number, longitude: number): { latitude: number; longitude: number } {
  const step = 1 / LOCATION_GRID_DEGREES;
  return {
    latitude: Math.round(latitude * step) / step,
    longitude: Math.round(longitude * step) / step,
  };
}

export function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * sinLon * sinLon;
  return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * 估算「发给识别服务的粗化点」与真实位置之间最多差多少米：
 * 设备报告精度（真实位置在测量点附近的半径）+ 粗化位移（测量点到粗化点的距离）。
 */
export function estimateTotalErrorMeters(fix: Pick<DeviceFix, 'latitude' | 'longitude' | 'accuracy'>): number {
  if (!Number.isFinite(fix.accuracy)) return Number.POSITIVE_INFINITY;
  return fix.accuracy + distanceMeters(fix, coarsenCoordinates(fix.latitude, fix.longitude));
}

function toDeviceFix(position: GeolocationPosition): DeviceFix | null {
  const { latitude, longitude, accuracy } = position.coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    latitude,
    longitude,
    accuracy: Number.isFinite(accuracy) && accuracy > 0 ? accuracy : Number.POSITIVE_INFINITY,
    timestamp: position.timestamp,
  };
}

function acquireAccurateFix(onProgress?: (progress: LocationProgress) => void): Promise<DeviceFix> {
  // watchPosition 会随着信号变好陆续给出更准的结果：第一笔常常只是基站/Wi-Fi
  // 的粗定位（误差几百到几千米），GPS 锁定后才变准。旧实现拿到第一笔就停，
  // 等于把粗定位当结果用；这里持续收集，只保留估算误差最小的一笔，
  // 达到 1000 米内才采用。同时发一笔 getCurrentPosition 喂同一套逻辑，
  // 覆盖个别 WebView 里 watch 回调不触发的情况。
  // maximumAge 一律为 0：不接受缓存的旧定位，旧定位可能是几分钟前别处的位置。
  return new Promise((resolve, reject) => {
    let settled = false;
    let best: DeviceFix | null = null;
    let bestTotalError = Number.POSITIVE_INFINITY;
    let sawUnavailable = false;
    let graceTimer: number | undefined;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(hardTimer);
      if (graceTimer !== undefined) window.clearTimeout(graceTimer);
      navigator.geolocation.clearWatch(watchId);
      fn();
    };

    const settleWithBest = () => {
      if (best && bestTotalError <= LOCATION_TARGET_ACCURACY_METERS) {
        const fix = best;
        finish(() => resolve(fix));
      } else if (best) {
        const meters = Math.round(bestTotalError);
        finish(() => reject(new LocationError('accuracy',
          `这次定位的估算误差约 ${meters} 米，超过 1000 米，所以没有保存。可以到窗边或室外再试一次，或改用下面的网络位置识别，也可以手动填写城市/地区。`)));
      } else if (sawUnavailable) {
        finish(() => reject(new LocationError('unavailable', isInApp()
          ? '暂时无法获取位置，请确认手机定位开关已打开、应用定位权限已允许；也可以改用下面的网络位置识别，或手动填写城市/地区。'
          : '暂时无法获取位置，请确认手机定位开关已打开、浏览器定位权限已允许；也可以改用下面的网络位置识别，或手动填写城市/地区。')));
      } else {
        finish(() => reject(new LocationError('timeout',
          '获取位置超时：室内或信号弱时定位会很慢。可以到窗边重试，或改用下面的网络位置识别，也可以手动填写城市/地区。')));
      }
    };

    const onFix = (position: GeolocationPosition) => {
      if (settled) return;
      const fix = toDeviceFix(position);
      if (!fix) return;
      const totalError = estimateTotalErrorMeters(fix);
      if (totalError >= bestTotalError) return;
      best = fix;
      bestTotalError = totalError;
      onProgress?.({
        accuracyMeters: Math.round(fix.accuracy),
        totalErrorMeters: Math.round(totalError),
      });
      if (totalError <= LOCATION_EXCELLENT_ERROR_METERS) {
        settleWithBest();
      } else if (totalError <= LOCATION_TARGET_ACCURACY_METERS && graceTimer === undefined) {
        graceTimer = window.setTimeout(settleWithBest, LOCATION_REFINE_GRACE_MS);
      }
    };

    const onError = (error: GeolocationPositionError) => {
      if (settled) return;
      // 权限被拒立刻收工；暂时定不到位先继续等，超时再按最好结果收尾。
      if (error.code === error.PERMISSION_DENIED) {
        finish(() => reject(new LocationError('denied', deniedMessage())));
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        sawUnavailable = true;
      }
    };

    const watchId = navigator.geolocation.watchPosition(onFix, onError, {
      enableHighAccuracy: true,
      maximumAge: 0,
    });
    navigator.geolocation.getCurrentPosition(onFix, onError, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0,
    });
    const hardTimer = window.setTimeout(settleWithBest, LOCATION_ACQUIRE_TIMEOUT_MS);
  });
}

async function getDeviceFix(onProgress?: (progress: LocationProgress) => void): Promise<DeviceFix> {
  if (!navigator.geolocation) {
    throw new LocationError('unsupported', isInApp()
      ? '当前应用不支持定位，请改用下面的网络位置识别，或手动填写城市或地区。'
      : '当前浏览器不支持定位，请改用下面的网络位置识别，或手动填写城市或地区。');
  }
  // 之前拒绝过授权时，浏览器不会再弹授权框，定位会立刻被拒；
  // 先问权限状态，被拒就直接说明白，不让成员对着没反应的按钮干等。
  if (await geolocationPermissionState() === 'denied') {
    throw new LocationError('denied', deniedMessage());
  }
  // 高精度优先：低精度走网络定位，在没有谷歌定位服务的安卓机上经常直接失败；
  // 高精度会用 GPS/基站/Wi-Fi 一起定，室内慢一点但成功率明显更高。
  return acquireAccurateFix(onProgress);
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

// 街道级名称一律不要：OSM 的 city 字段常装街道名（如平昌的「同州街道」），
// BigDataCloud 的 locality 个别地方也可能返回街道名。
function streetLike(value: unknown): boolean {
  return typeof value === 'string'
    && /(街道|小区|巷|弄|号|栋|幢|单元|室)/.test(value);
}

// 村名一律不要：村子常常不到 1 公里宽，1000 米误差可能串村；
// 县城点还会返回街道里的小自然村（如「太平村」），显示出来会误导人。
function villageLike(value: unknown): boolean {
  return typeof value === 'string' && /(村|屯|寨|组)$/.test(value.trim());
}

function pickRegionName(...values: unknown[]): string | undefined {
  return values.find(
    value => typeof value === 'string' && value.trim().length > 0 && !streetLike(value),
  ) as string | undefined;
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
// 只在成员本人点了同意之后才调用，坐标在调用前已经粗化到约 1 公里网格。
// BigDataCloud 的 locality 只能到县级（实测驷马镇点返回「平昌县」，
// 给不出镇名），镇级靠服务端与 Nominatim 直连通道；locality 若是
// 村名或街道名就不要，退到县/市。
function parseBigDataCloud(result: any): string {
  const locality = typeof result?.locality === 'string'
    && !streetLike(result.locality) && !villageLike(result.locality)
    ? result.locality
    : undefined;
  return joinRegionParts([
    locality,
    pickRegionName(result?.city),
    pickRegionName(result?.principalSubdivision),
    pickRegionName(result?.countryName),
  ]);
}

async function reverseGeocodeBigDataCloud(latitude: number, longitude: number): Promise<string> {
  const url = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
  url.searchParams.set('latitude', latitude.toFixed(2));
  url.searchParams.set('longitude', longitude.toFixed(2));
  url.searchParams.set('localityLanguage', 'zh');
  return parseBigDataCloud(await fetchJson(url.toString()));
}

async function reverseGeocodeNominatim(latitude: number, longitude: number): Promise<string> {
  // 最后兜底：直连 OpenStreetMap 识别。国内直连这个域名经常很慢甚至打不开，
  // 所以只排在服务端与 BigDataCloud 都失败之后。坐标已粗化到约 1 公里网格。
  // 镇级识别：先用 zoom 14 取镇名，拿不到镇再用 zoom 10 兜底到县/市；
  // zoom 14 只给村名/街道名、拼不出镇/县/市时不采纳，留到 zoom 10 再找，
  // 两级都拼不出带镇/县/市的标签时，才用仅有市/省的那一版作最后兜底。
  let fallback: string | null = null;
  for (const zoom of ['14', '10']) {
    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', latitude.toFixed(2));
      url.searchParams.set('lon', longitude.toFixed(2));
      url.searchParams.set('zoom', zoom);
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('accept-language', 'zh-CN');
      const result = await fetchJson(url.toString());
      const address = result?.address && typeof result.address === 'object' ? result.address : {};
      // 与服务端同一口径：优先镇级地名、滤掉街道级名称（如「同州街道」），
      // 村（village）永远不取，否则拼出的标签会被地区校验拒绝或误导人。
      // 镇与县是两档，各占一位（「驷马镇 · 平昌县 · 巴中市」）。
      const town = pickRegionName(address.town);
      const county = pickRegionName(address.county);
      const citySlot = pickRegionName(address.city, address.city_district,
        address.district, address.municipality);
      const prefecture = pickRegionName(address.region, address.city);
      const state = pickRegionName(address.state, address.province, address.state_district);
      const label = joinRegionParts([town, county, citySlot, prefecture, state, address.country]);
      if (town || county || citySlot) return label;
      if (fallback === null) fallback = label;
    } catch { /* 换更粗的层级再试 */ }
  }
  if (fallback !== null) return fallback;
  throw new Error('nominatim empty');
}

/**
 * Requests a one-time device location only after the user explicitly chooses to share.
 * The fix is accepted only when its estimated total error (device-reported
 * accuracy plus the ~1 km grid coarsening displacement) is within 1000 m;
 * coordinates are coarsened to that grid before leaving the browser and only
 * the returned town-level label is used by the caller and persisted to
 * member_presence. Throws LocationError so the caller can offer the
 * network-based fallback.
 */
export async function resolveApproximateRegion(
  onProgress?: (progress: LocationProgress) => void,
): Promise<string> {
  const fix = await getDeviceFix(onProgress);
  const { latitude, longitude } = coarsenCoordinates(fix.latitude, fix.longitude);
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
 * off by a city (well over 1000 m) when the carrier routes traffic
 * through another city, so this path cannot meet the 1000 m target and
 * stays an explicitly confirmed fallback only.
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
