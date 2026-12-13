import type { ReactNode } from 'react';
import { GlassMenu, type GlassMenuEntry } from './GlassMenu';
import './glass.css';

export type { GlassMenuEntry };

/**
 * GlassDropdownMenu（原库 GlassDropdownMenu.vue，仅 22 行包装，
 * 直接透传给 GlassMenu mode="dropdown"）。
 *
 * props：label / items / over（'center' | 'edge'，有 over → morph 开场，
 * 无 over → stretch 开场；本批只留定位语义）/ from（morph 时表面来向，
 * 默认 'top'）/ tempo；事件 onSelect(value)。
 * 插槽 → React：anchor（自定义锚点内容，替代默认触发器文案；原库
 * anchor 插槽收 { popup }，CSS 降档下无 popup 控制器，只留内容替换）、
 * trigger（自定义触发器）、children（替代 items 的自定义内容）。label
 * 恒有，故原库“无触发器纯菜单”分支本批不用。
 *
 * ⚠️ 危险项隔离（任务红线）：菜单里一旦有 destructive 项，调用方须在
 * 它与普通项之间放一条分隔（本组件不代劳、因为分隔位置是落点语义）；
 * 危险项本身只标红（text-red-600 / 暗色 text-red-400），不擅自加
 * 二次确认——确认强度由落点定（见审计二、落点 1：删帖仍走 confirmDialog）。
 *
 * ⚠️ 落点：站内没有通用下拉菜单、「更多」菜单也不存在；OptionSheet 是
 * vaul 底部抽屉单选器，不是菜单，不可复用/改写。动态卡平铺按钮、成员卡、
 * 后台行操作目前都没有「更多」菜单——只在用户已点头的落点接线；不确定的
 * 落点只建好组件、不接线（见回报“已建未接线”清单）。私信长按动作片
 * 不要用本组件替换。
 */
export interface GlassDropdownMenuProps {
  label: string;
  items?: GlassMenuEntry[];
  over?: 'center' | 'edge';
  from?: 'top' | 'bottom';
  tempo?: 'default' | 'quick';
  /** 自定义锚点内容（原库 #anchor，收 { popup }；CSS 降档下只替换触发器文案）。 */
  anchor?: ReactNode;
  trigger?: ReactNode;
  children?: ReactNode;
  onSelect: (value: string) => void;
}

export default function GlassDropdownMenu({
  label,
  items,
  over,
  from = 'top',
  tempo = 'default',
  anchor,
  trigger,
  children,
  onSelect,
}: GlassDropdownMenuProps) {
  // tempo 只改时间不改形状（原库 QUICK 口径）；CSS 下以 data 属性留痕，
  // 开场时长由 .glass-menu-panel 的 transition 承担。
  return (
    <div data-glass-tempo={tempo}>
      <GlassMenu
        mode="dropdown"
        trigger={anchor ?? trigger ?? label}
        items={items}
        over={over}
        from={from}
        onSelect={onSelect}
        triggerLabel={label}
      >
        {children}
      </GlassMenu>
    </div>
  );
}
