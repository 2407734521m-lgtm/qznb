/**
 * 外观偏好（浅色 / 深色 / 跟随系统）。
 *
 * 偏好本体走 userPreferences 账号同步；这里只管设备级镜像与生效：
 * 镜像键供 main.tsx 首帧前同步套用（仿 qznb_motion_preference_v1 先例），
 * 生效方式是在 <html> 上写 data-color-scheme="light|dark"（已解析值），
 * styles-konsta-me.css 以此切换「我的 / 设置」作用域的 Konsta token。
 * 其他页面继续走壁纸 Material You 配色，不受此开关影响。
 */
export type ColorSchemePreference = 'system' | 'light' | 'dark';

export const COLOR_SCHEME_MIRROR_KEY = 'qznb_color_scheme_v1';

export function normalizeColorScheme(value: unknown): ColorSchemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function readColorSchemeMirror(): ColorSchemePreference {
  try {
    return normalizeColorScheme(localStorage.getItem(COLOR_SCHEME_MIRROR_KEY));
  } catch {
    return 'system';
  }
}

export function resolveColorScheme(
  preference: ColorSchemePreference,
  systemDark: boolean,
): 'light' | 'dark' {
  if (preference === 'light' || preference === 'dark') return preference;
  return systemDark ? 'dark' : 'light';
}

function systemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

/** 写镜像 + 立即生效。设置页改偏好时调用。 */
export function applyColorScheme(preference: ColorSchemePreference): void {
  try { localStorage.setItem(COLOR_SCHEME_MIRROR_KEY, preference); } catch { /* ignore */ }
  const resolved = resolveColorScheme(preference, systemPrefersDark());
  document.documentElement.dataset.colorScheme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

/**
 * 首帧前初始化：读镜像套用，并监听系统深浅变化（偏好为「跟随系统」时跟随）。
 * 只调用一次（main.tsx）。
 */
export function initColorScheme(): void {
  applyColorScheme(readColorSchemeMirror());
  try {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', () => {
      if (readColorSchemeMirror() === 'system') applyColorScheme('system');
    });
  } catch { /* ignore */ }
}
