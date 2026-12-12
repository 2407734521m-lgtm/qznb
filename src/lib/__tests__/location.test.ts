import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOCATION_TARGET_ACCURACY_METERS,
  LocationError,
  coarsenCoordinates,
  distanceMeters,
  estimateTotalErrorMeters,
  resolveApproximateRegion,
} from '../location';
import { supabase } from '../supabase';

vi.mock('../supabase', () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    rpc: vi.fn(),
  },
}));

vi.mock('../installedApp', () => ({
  isInApp: () => false,
}));

const invokeMock = supabase.functions.invoke as unknown as ReturnType<typeof vi.fn>;

type SuccessCb = (position: any) => void;
type ErrorCb = (error: any) => void;

let watchSuccess: SuccessCb | null = null;
let watchError: ErrorCb | null = null;
let watchOptions: any = null;
let onceOptions: any = null;
const clearWatch = vi.fn();

function makePosition(latitude: number, longitude: number, accuracy: number) {
  return {
    coords: { latitude, longitude, accuracy },
    timestamp: Date.now(),
  };
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
  watchSuccess = null;
  watchError = null;
  watchOptions = null;
  onceOptions = null;
  clearWatch.mockClear();
  invokeMock.mockReset();
  invokeMock.mockResolvedValue({
    data: { location: '平昌县 · 四川省 · 中国' },
    error: null,
  });

  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', {
    permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) },
    geolocation: {
      watchPosition: vi.fn((success: SuccessCb, error: ErrorCb, options: any) => {
        watchSuccess = success;
        watchError = error;
        watchOptions = options;
        return 7;
      }),
      getCurrentPosition: vi.fn((_success: SuccessCb, _error: ErrorCb, options: any) => {
        onceOptions = options;
      }),
      clearWatch,
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('coarsenCoordinates（约 1 公里网格）', () => {
  it('坐标粗化到 0.01 度网格', () => {
    expect(coarsenCoordinates(31.584569, 107.081756)).toEqual({ latitude: 31.58, longitude: 107.08 });
    expect(coarsenCoordinates(31.5851, 107.0851)).toEqual({ latitude: 31.59, longitude: 107.09 });
  });

  it('负坐标同样按网格取整', () => {
    expect(coarsenCoordinates(-33.8568, 151.2153)).toEqual({ latitude: -33.86, longitude: 151.22 });
  });
});

describe('distanceMeters / estimateTotalErrorMeters', () => {
  it('0.01 度纬度差约 1112 米', () => {
    const d = distanceMeters({ latitude: 31.58, longitude: 107.08 }, { latitude: 31.59, longitude: 107.08 });
    expect(d).toBeGreaterThan(1105);
    expect(d).toBeLessThan(1120);
  });

  it('点在网格中心时估算误差约等于设备报告精度', () => {
    const total = estimateTotalErrorMeters({ latitude: 31.58, longitude: 107.08, accuracy: 120 });
    expect(total).toBeCloseTo(120, 0);
  });

  it('点在网格角落时粗化位移计入误差：精度 200 米可接受、300 米超标', () => {
    // 31.585 / 107.085 位于网格角落，粗化位移约 730 米。
    const ok = estimateTotalErrorMeters({ latitude: 31.585, longitude: 107.085, accuracy: 200 });
    const over = estimateTotalErrorMeters({ latitude: 31.585, longitude: 107.085, accuracy: 300 });
    expect(ok).toBeLessThanOrEqual(LOCATION_TARGET_ACCURACY_METERS);
    expect(over).toBeGreaterThan(LOCATION_TARGET_ACCURACY_METERS);
  });

  it('设备不报告精度时无法验证，估算误差为无穷大', () => {
    expect(estimateTotalErrorMeters({ latitude: 31.58, longitude: 107.08, accuracy: Number.POSITIVE_INFINITY }))
      .toBe(Number.POSITIVE_INFINITY);
  });
});

describe('resolveApproximateRegion 定位精度门槛', () => {
  it('高精度且不用缓存定位（maximumAge=0）', async () => {
    const pending = resolveApproximateRegion();
    await flushMicrotasks();
    expect(watchOptions).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
    expect(onceOptions).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
    watchSuccess?.(makePosition(31.5801, 107.0801, 20));
    await expect(pending).resolves.toBe('平昌县 · 四川省 · 中国');
  });

  it('先粗后准：采用准的那笔，粗化坐标发给识别服务', async () => {
    const progress: number[] = [];
    const pending = resolveApproximateRegion(p => progress.push(p.totalErrorMeters));
    await flushMicrotasks();
    // 第一笔基站粗定位（误差 5000 米）不能直接采用。
    watchSuccess?.(makePosition(31.61, 107.11, 5000));
    await flushMicrotasks();
    expect(invokeMock).not.toHaveBeenCalled();
    // GPS 锁定后的准定位（网格中心附近、精度 25 米，估算误差约 50 米）立即采用。
    watchSuccess?.(makePosition(31.5802, 107.0802, 25));
    await expect(pending).resolves.toBe('平昌县 · 四川省 · 中国');
    expect(invokeMock).toHaveBeenCalledWith('location-reverse-geocode', {
      body: { latitude: 31.58, longitude: 107.08 },
    });
    expect(progress[progress.length - 1]).toBeLessThanOrEqual(LOCATION_TARGET_ACCURACY_METERS);
    expect(clearWatch).toHaveBeenCalled();
  });

  it('达到 1000 米内后等一小段时间，期间有更准的就用更准的', async () => {
    const pending = resolveApproximateRegion();
    await flushMicrotasks();
    // 网格中心附近、精度 600 米：已达标但不算优秀，先等信号变好。
    watchSuccess?.(makePosition(31.5801, 107.0801, 600));
    await vi.advanceTimersByTimeAsync(2000);
    expect(invokeMock).not.toHaveBeenCalled();
    // 更准的一笔（换到相邻网格）立即采用。
    watchSuccess?.(makePosition(31.5901, 107.0901, 30));
    await expect(pending).resolves.toBe('平昌县 · 四川省 · 中国');
    expect(invokeMock).toHaveBeenCalledWith('location-reverse-geocode', {
      body: { latitude: 31.59, longitude: 107.09 },
    });
  });

  it('一直只有超标定位时不保存，报 accuracy 错误并说明误差', async () => {
    const pending = resolveApproximateRegion();
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'accuracy' });
    await flushMicrotasks();
    watchSuccess?.(makePosition(31.5846, 107.0818, 5000));
    await vi.advanceTimersByTimeAsync(25000);
    await assertion;
    expect(invokeMock).not.toHaveBeenCalled();
    await expect(pending).rejects.toBeInstanceOf(LocationError);
  });

  it('权限被拒时立刻报 denied', async () => {
    const pending = resolveApproximateRegion();
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'denied' });
    await flushMicrotasks();
    watchError?.({ code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    await assertion;
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('完全定不到位时超时报 timeout', async () => {
    const pending = resolveApproximateRegion();
    const assertion = expect(pending).rejects.toMatchObject({ kind: 'timeout' });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(25000);
    await assertion;
  });
});

describe('镇级识别（resolveApproximateRegion 直连兜底）', () => {
  // 服务端通道失败时才走直连：BDC → Nominatim。让 invoke 报错，
  // 再按 URL 分流 mock fetch，核对各通道的取地名口径。
  function nominatimPayload(zoom: string) {
    if (zoom === '14') {
      return {
        address: {
          town: '驷马镇',
          county: '平昌县',
          region: '巴中市',
          state: '四川省',
          country: '中国',
        },
      };
    }
    return {
      address: {
        county: '平昌县',
        region: '巴中市',
        state: '四川省',
        country: '中国',
      },
    };
  }

  function stubFetch(handlers: {
    bdc?: (url: string) => unknown;
    nominatim?: (url: string) => unknown;
  }) {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('bigdatacloud')) {
        if (!handlers.bdc) throw new Error('bdc down');
        const body = await handlers.bdc(url);
        return { ok: true, json: async () => body };
      }
      if (url.includes('nominatim')) {
        const zoom = new URL(url).searchParams.get('zoom') ?? '10';
        const body = handlers.nominatim
          ? await handlers.nominatim(url)
          : nominatimPayload(zoom);
        return { ok: true, json: async () => body };
      }
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  async function triggerGoodFix() {
    await flushMicrotasks();
    // 网格中心附近、精度 20 米：估算误差足够小，立即采用。
    watchSuccess?.(makePosition(31.5801, 107.0801, 20));
  }

  it('有镇时优先取镇，先试 zoom 14', async () => {
    invokeMock.mockResolvedValue({ data: null, error: new Error('server down') });
    const fetchMock = stubFetch({});
    const pending = resolveApproximateRegion();
    await triggerGoodFix();
    await expect(pending).resolves.toBe('驷马镇 · 平昌县 · 巴中市 · 四川省 · 中国');
    const urls = fetchMock.mock.calls.map(call => String(call[0]));
    expect(urls.some(url => url.includes('nominatim') && url.includes('zoom=14'))).toBe(true);
    const firstNominatim = urls.findIndex(url => url.includes('nominatim'));
    expect(urls[firstNominatim]).toContain('zoom=14');
  });

  it('有村无镇时不取村、退回县；city 字段是街道名时过滤掉', async () => {
    invokeMock.mockResolvedValue({ data: null, error: new Error('server down') });
    stubFetch({
      nominatim: () => ({
        address: {
          village: '太平村',
          city: '同州街道',
          county: '平昌县',
          region: '巴中市',
          state: '四川省',
          country: '中国',
        },
      }),
    });
    const pending = resolveApproximateRegion();
    await triggerGoodFix();
    await expect(pending).resolves.toBe('平昌县 · 巴中市 · 四川省 · 中国');
  });

  it('zoom 14 拼不出镇/县/市时用 zoom 10 兜底', async () => {
    invokeMock.mockResolvedValue({ data: null, error: new Error('server down') });
    const fetchMock = stubFetch({
      nominatim: (url: string) => {
        const zoom = new URL(url).searchParams.get('zoom');
        if (zoom === '14') {
          return {
            address: {
              village: '太平村',
              region: '巴中市',
              state: '四川省',
              country: '中国',
            },
          };
        }
        return {
          address: {
            county: '平昌县',
            region: '巴中市',
            state: '四川省',
            country: '中国',
          },
        };
      },
    });
    const pending = resolveApproximateRegion();
    await triggerGoodFix();
    await expect(pending).resolves.toBe('平昌县 · 巴中市 · 四川省 · 中国');
    const urls = fetchMock.mock.calls.map(call => String(call[0]));
    expect(urls.some(url => url.includes('nominatim') && url.includes('zoom=10'))).toBe(true);
  });

  it('BigDataCloud 的 locality 是村名时丢掉，退到县/市', async () => {
    invokeMock.mockResolvedValue({ data: null, error: new Error('server down') });
    stubFetch({
      bdc: () => ({
        locality: '太平村',
        city: '巴中市',
        principalSubdivision: '四川省',
        countryName: '中国',
      }),
    });
    const pending = resolveApproximateRegion();
    await triggerGoodFix();
    await expect(pending).resolves.toBe('巴中市 · 四川省 · 中国');
  });
});
