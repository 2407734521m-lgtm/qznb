import { useAuth } from '../auth';
import { useUserPreferences } from '../lib/useUserPreferences';
import SettingsShell from '../components/SettingsShell';
import DgSegmentedCapsule from '../components/dg/DgSegmentedCapsule';

/** 通用设置：独立子页（原为设置页内展开面板，2026-11-07 拆出） */
export default function MeGeneral() {
  const uid = useAuth().session!.user.id;
  const { prefs, setPrefs } = useUserPreferences(uid);

  return (
    <SettingsShell title="通用设置">
      <p>页面动效</p>
      <DgSegmentedCapsule
        ariaLabel="页面动效"
        value={prefs.motion === 'reduce' ? 'reduce' : 'system'}
        onChange={value => setPrefs(old => ({ ...old, motion: value }))}
        options={[
          { value: 'system', label: '跟随设备' },
          { value: 'reduce', label: '减少动画' },
        ] as const}
      />
      <p className="qz-settings-row-note">跟随设备时按手机的减少动态效果设置决定；选「减少动画」后本站主动减弱页面与灵动岛动画。</p>
    </SettingsShell>
  );
}
