import { describe, expect, it } from 'vitest';
import {
  bentoEntryIsActive,
  bentoStaggerDelayMs,
  focusCardVisual,
  focusMotion,
  hasHiddenMembers,
  memberCountLabel,
  normalizeBentoSize,
  resolveBentoAction,
  resolveFocusActivate,
  resolveFocusBlur,
  resolveFocusHover,
  shouldFocusOnFocusEvent,
  visibleMemberCount,
} from './fx3DiscoverHelpers';

describe('focusCardVisual（聚焦视觉态）', () => {
  it('无聚焦时全部 idle，不启用模糊', () => {
    expect(focusCardVisual(null, 'a')).toBe('idle');
    expect(focusCardVisual(null, 'b')).toBe('idle');
  });

  it('有聚焦时聚焦卡 focused、其余 dimmed', () => {
    expect(focusCardVisual('a', 'a')).toBe('focused');
    expect(focusCardVisual('a', 'b')).toBe('dimmed');
  });
});

describe('resolveFocusActivate（点按两步：先聚焦、再开预览）', () => {
  it('点未聚焦卡只聚焦，不打开预览', () => {
    expect(resolveFocusActivate(null, 'a')).toEqual({ focusedId: 'a', openPreview: false });
    expect(resolveFocusActivate('a', 'b')).toEqual({ focusedId: 'b', openPreview: false });
  });

  it('点已聚焦卡放行打开预览，聚焦保持', () => {
    expect(resolveFocusActivate('a', 'a')).toEqual({ focusedId: 'a', openPreview: true });
  });
});

describe('resolveFocusHover（悬停聚焦只认鼠标/笔）', () => {
  it('鼠标与笔悬停移动聚焦', () => {
    expect(resolveFocusHover(null, 'a', 'mouse')).toBe('a');
    expect(resolveFocusHover('a', 'b', 'pen')).toBe('b');
  });

  it('触屏不移动聚焦，避免滚动误触', () => {
    expect(resolveFocusHover('a', 'b', 'touch')).toBe('a');
    expect(resolveFocusHover(null, 'b', 'touch')).toBeNull();
  });
});

describe('shouldFocusOnFocusEvent（指针引起的焦点不算已聚焦）', () => {
  it('键盘 Tab 焦点直接聚焦', () => {
    expect(shouldFocusOnFocusEvent(null, 'a')).toBe(true);
    expect(shouldFocusOnFocusEvent('b', 'a')).toBe(true);
  });

  it('同卡指针按下引起的焦点不聚焦，交给点击两步判定', () => {
    expect(shouldFocusOnFocusEvent('a', 'a')).toBe(false);
  });
});

describe('resolveFocusBlur（焦点离开墙才清聚焦）', () => {
  it('焦点仍在墙内时保持聚焦', () => {
    expect(resolveFocusBlur('a', 'a', true)).toBe('a');
  });

  it('焦点离开墙且离开的是聚焦卡时清除', () => {
    expect(resolveFocusBlur('a', 'a', false)).toBeNull();
  });

  it('离开的不是聚焦卡时不误清', () => {
    expect(resolveFocusBlur('a', 'b', false)).toBe('a');
    expect(resolveFocusBlur(null, 'a', false)).toBeNull();
  });
});

describe('focusMotion（reduced 只减弱不静止）', () => {
  it('常规参数：放大 1.08、模糊 3px', () => {
    const m = focusMotion(false);
    expect(m.scale).toBeCloseTo(1.08);
    expect(m.blurPx).toBe(3);
    expect(m.dimOpacity).toBeCloseTo(0.5);
    expect(m.durationMs).toBe(280);
  });

  it('reduced 参数幅度更小但仍有动画', () => {
    const m = focusMotion(true);
    expect(m.scale).toBeGreaterThan(1);
    expect(m.scale).toBeLessThan(focusMotion(false).scale);
    expect(m.blurPx).toBeGreaterThan(0);
    expect(m.blurPx).toBeLessThan(focusMotion(false).blurPx);
    expect(m.durationMs).toBeGreaterThan(0);
  });
});

describe('visibleMemberCount / hasHiddenMembers（成员墙分页展示）', () => {
  it('未展开至多一页 12 位', () => {
    expect(visibleMemberCount(30, false)).toBe(12);
    expect(visibleMemberCount(9, false)).toBe(9);
    expect(visibleMemberCount(0, false)).toBe(0);
  });

  it('展开后全部展示', () => {
    expect(visibleMemberCount(30, true)).toBe(30);
  });

  it('非法总数按 0 处理，非法页大小回退默认', () => {
    expect(visibleMemberCount(Number.NaN, false)).toBe(0);
    expect(visibleMemberCount(-3, true)).toBe(0);
    expect(visibleMemberCount(30, false, 0)).toBe(12);
  });

  it('有收起成员时才显示展开按钮', () => {
    expect(hasHiddenMembers(30, false)).toBe(true);
    expect(hasHiddenMembers(12, false)).toBe(false);
    expect(hasHiddenMembers(30, true)).toBe(false);
  });
});

describe('memberCountLabel（成员计数不编造）', () => {
  it('未加载或为空时只显示「班级成员」', () => {
    expect(memberCountLabel(0)).toBe('班级成员');
    expect(memberCountLabel(9, 30, false)).toBe('班级成员');
  });

  it('正常计数显示真实人数', () => {
    expect(memberCountLabel(9)).toBe('9 位成员');
    expect(memberCountLabel(1)).toBe('1 位成员');
  });

  it('达到拉取上限显示 30+', () => {
    expect(memberCountLabel(30)).toBe('30+ 位成员');
    expect(memberCountLabel(45)).toBe('30+ 位成员');
  });

  it('非法计数按空处理', () => {
    expect(memberCountLabel(Number.NaN)).toBe('班级成员');
    expect(memberCountLabel(-2)).toBe('班级成员');
  });
});

describe('normalizeBentoSize / bentoStaggerDelayMs', () => {
  it('合法尺寸原样保留，非法回退 sm', () => {
    expect(normalizeBentoSize('lg')).toBe('lg');
    expect(normalizeBentoSize('md')).toBe('md');
    expect(normalizeBentoSize('xl')).toBe('sm');
    expect(normalizeBentoSize(undefined)).toBe('sm');
  });

  it('入场延迟逐格递增并封顶', () => {
    expect(bentoStaggerDelayMs(0, false)).toBe(0);
    expect(bentoStaggerDelayMs(1, false)).toBe(70);
    expect(bentoStaggerDelayMs(2, false)).toBe(140);
    expect(bentoStaggerDelayMs(99, false)).toBe(280);
  });

  it('reduced 时延迟更短，非法序号为 0', () => {
    expect(bentoStaggerDelayMs(2, true)).toBe(60);
    expect(bentoStaggerDelayMs(99, true)).toBe(120);
    expect(bentoStaggerDelayMs(Number.NaN, false)).toBe(0);
    expect(bentoStaggerDelayMs(-1, false)).toBe(0);
  });
});

describe('resolveBentoAction / bentoEntryIsActive（入口导航口径不变）', () => {
  it('动态与相册切换页内 tab', () => {
    expect(resolveBentoAction('feed')).toEqual({ type: 'tab', tab: 'feed' });
    expect(resolveBentoAction('albums')).toEqual({ type: 'tab', tab: 'albums' });
  });

  it('班级成员滚动到成员墙，未知入口不动作', () => {
    expect(resolveBentoAction('members')).toEqual({ type: 'scroll-members' });
    expect(resolveBentoAction('unknown')).toEqual({ type: 'none' });
    expect(resolveBentoAction('')).toEqual({ type: 'none' });
  });

  it('只有当前 tab 入口算选中，成员入口永不选中', () => {
    expect(bentoEntryIsActive('feed', 'feed')).toBe(true);
    expect(bentoEntryIsActive('feed', 'albums')).toBe(false);
    expect(bentoEntryIsActive('albums', 'albums')).toBe(true);
    expect(bentoEntryIsActive('members', 'feed')).toBe(false);
  });
});
