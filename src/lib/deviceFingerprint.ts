// 工单 #55 新后台大功能第 2 批：登录异常提醒（wo55-417）
// 登录成功后上报设备指纹（只传 UA 的 SHA-256 哈希 + 设备类型，不传原始 UA 全文；
// 原始 IP 全文也不经过前端，由 Edge Function 从请求头算网段）。
// 上报是 fire-and-forget：任何失败都静默丢弃，绝不能阻塞登录。
import { supabase } from './supabase';

export type DeviceType = 'desktop' | 'mobile' | 'tablet' | 'other';

export function deviceTypeFromUA(ua: string): DeviceType {
  if (/ipad|tablet/i.test(ua)) return 'tablet';
  if (/mobi|android|iphone|ipod/i.test(ua)) return 'mobile';
  return 'desktop';
}

async function sha256Hex(value: string): Promise<string> {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    // 非安全上下文拿不到 crypto.subtle 时回退到 FNV-1a（与管理后台同一份算法，
    // 哈希值只用于“是不是同一台设备”的比对，不作安全凭证；拼 8 轮凑满 64 位 hex）。
    let out = '';
    for (let round = 0; round < 8; round++) {
      let h = (0x811c9dc5 ^ (round * 0x9e3779b9)) >>> 0;
      for (let i = 0; i < value.length; i++) {
        h ^= value.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      out += ('0000000' + h.toString(16)).slice(-8);
    }
    return out;
  }
}

export async function getDeviceFingerprint(): Promise<{ uaHash: string; deviceType: DeviceType }> {
  const ua = (typeof navigator === 'undefined' ? '' : navigator.userAgent) || '';
  return { uaHash: await sha256Hex(ua), deviceType: deviceTypeFromUA(ua) };
}

// 登录成功后调用一次；内部全程 try/catch，永不抛错。
export function reportLoginDevice(): void {
  void (async () => {
    try {
      const { uaHash, deviceType } = await getDeviceFingerprint();
      await supabase.functions.invoke('report-login-device', {
        body: { ua_hash: uaHash, device_type: deviceType },
      });
    } catch {
      // 设备提醒是附加能力，上报失败只静默丢弃。
    }
  })();
}
