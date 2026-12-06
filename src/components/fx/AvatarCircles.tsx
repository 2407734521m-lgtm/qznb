import './fx2.css';

/**
 * 头像叠圈（AvatarCircles）：改编自 Magic UI AvatarCircles（MIT），自研实现。
 * 成员头像重叠排列，超过上限收纳为 +N；无头像/加载失败时用首字+底色兜底。
 * 数据只用页面已有成员数据，不新增接口。
 */
export interface AvatarPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

const FALLBACK_COLORS = ['#B44355', '#59748D', '#DE8F3E', '#47845A', '#7A6AA5', '#2F8C8C'];

export function avatarOverflow(total: number, max: number): number {
  if (!Number.isFinite(total) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.floor(total) - Math.floor(max));
}

export function initialOf(name: string): string {
  const trimmed = (name || '').trim();
  return trimmed ? Array.from(trimmed)[0] : '成';
}

export function fallbackColorFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

export default function AvatarCircles({ people, max = 5, total, size = 30, label }: {
  people: AvatarPerson[];
  max?: number;
  /** 总人数（大于 people.length 时 +N 按总数算）；缺省按 people.length */
  total?: number;
  size?: number;
  label?: string;
}) {
  if (!people.length) return null;
  const shown = people.slice(0, max);
  const overflow = avatarOverflow(total ?? people.length, shown.length);
  const dim = { width: size, height: size, fontSize: Math.max(10, size * 0.42) };
  return (
    <span className="fx2-avatars" role="img" aria-label={label ?? `${total ?? people.length} 位同学`}>
      {shown.map(person => (
        <span key={person.id} className="fx2-avatar" style={{ ...dim, background: fallbackColorFor(person.id) }} aria-hidden="true">
          {person.avatarUrl
            ? <img src={person.avatarUrl} alt="" loading="lazy" />
            : initialOf(person.name)}
        </span>
      ))}
      {overflow > 0 && (
        <span
          className="fx2-avatar fx2-avatar-more"
          style={{ height: size, minWidth: size, width: 'auto', padding: '0 7px', borderRadius: 999, fontSize: 11 }}
          aria-hidden="true"
        >
          +{overflow}
        </span>
      )}
    </span>
  );
}
