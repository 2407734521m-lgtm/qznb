export interface AdminPreferences {
  density: 'compact' | 'comfort';
  largeText: boolean;
  highContrast: boolean;
  reduceMotion: boolean;
  focusMode: boolean;
  privacyMask: boolean;
}

export const ADMIN_PREFERENCES_KEY = 'qznb-admin-preferences-v1';
export const ADMIN_PREFERENCES_EVENT = 'qz:admin-preferences-changed';

export const DEFAULT_ADMIN_PREFERENCES: AdminPreferences = {
  density: 'comfort',
  largeText: false,
  highContrast: false,
  reduceMotion: false,
  focusMode: false,
  privacyMask: false,
};

export function loadAdminPreferences(): AdminPreferences {
  try {
    const parsed = JSON.parse(localStorage.getItem(ADMIN_PREFERENCES_KEY) || '{}') as Partial<AdminPreferences>;
    return {
      density: parsed.density === 'compact' ? 'compact' : 'comfort',
      largeText: Boolean(parsed.largeText),
      highContrast: Boolean(parsed.highContrast),
      reduceMotion: Boolean(parsed.reduceMotion),
      focusMode: Boolean(parsed.focusMode),
      privacyMask: Boolean(parsed.privacyMask),
    };
  } catch {
    return { ...DEFAULT_ADMIN_PREFERENCES };
  }
}

export function applyAdminPreferences(preferences: AdminPreferences, root?: HTMLElement | null) {
  const shell = root ?? document.querySelector<HTMLElement>('.admin-shell-v3');
  if (!shell) return;
  shell.dataset.adminDensity = preferences.density;
  shell.dataset.adminLargeText = preferences.largeText ? 'true' : 'false';
  shell.dataset.adminHighContrast = preferences.highContrast ? 'true' : 'false';
  shell.dataset.adminReduceMotion = preferences.reduceMotion ? 'true' : 'false';
  shell.dataset.adminFocusMode = preferences.focusMode ? 'true' : 'false';
  shell.dataset.adminPrivacyMask = preferences.privacyMask ? 'true' : 'false';
}

export function saveAdminPreferences(preferences: AdminPreferences) {
  try {
    localStorage.setItem(ADMIN_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // 浏览器禁用存储时仍应用到当前页面。
  }
  applyAdminPreferences(preferences);
  window.dispatchEvent(new CustomEvent<AdminPreferences>(ADMIN_PREFERENCES_EVENT, { detail: preferences }));
  return preferences;
}

export function updateAdminPreferences(patch: Partial<AdminPreferences>) {
  return saveAdminPreferences({ ...loadAdminPreferences(), ...patch });
}

export function resetAdminPreferences() {
  try {
    localStorage.removeItem(ADMIN_PREFERENCES_KEY);
  } catch {
    // 忽略存储失败，下面仍恢复当前页面状态。
  }
  return saveAdminPreferences({ ...DEFAULT_ADMIN_PREFERENCES });
}
