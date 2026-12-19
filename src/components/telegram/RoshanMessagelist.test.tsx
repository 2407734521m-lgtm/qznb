import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import RoshanMessagelist, { type RoshanRowData } from './RoshanMessagelist';
import RoshanSidebar from './RoshanSidebar';

vi.mock('../../lib/media', () => ({
  useThumbSignedUrl: () => ({ thumbUrl: 'https://example.com/a_128.jpg', fullUrl: 'https://example.com/a.jpg' }),
}));

const row = (over: Partial<RoshanRowData> = {}): RoshanRowData => ({
  key: 1,
  avatarPath: 'a.jpg',
  avatarFallback: '千',
  isGroup: false,
  name: '千',
  preview: '你好',
  time: '11:29',
  unreadCount: 3,
  pinned: false,
  muted: false,
  onOpen: () => {},
  ...over,
});

describe('RoshanMessagelist（原样搬 Roshan089/telegram 的行）', () => {
  it('名字/预览/时间/未读数都接本站字段', () => {
    const html = renderToStaticMarkup(<RoshanMessagelist rows={[row()]} />);
    expect(html).toContain('千');
    expect(html).toContain('你好');
    expect(html).toContain('11:29');
    expect(html).toContain('>3<');
  });

  it('未读为 0 时不渲染徽标（原版无条件渲染的毛病已修）', () => {
    const html = renderToStaticMarkup(<RoshanMessagelist rows={[row({ unreadCount: 0 })]} />);
    expect(html).not.toContain('bg-slate-600');
  });

  it('头像接本站 URL，不再把 id 当 src', () => {
    const html = renderToStaticMarkup(<RoshanMessagelist rows={[row()]} />);
    expect(html).toContain('src="https://example.com/a_128.jpg"');
  });

  it('没有原版 stray 的 onc 属性', () => {
    const html = renderToStaticMarkup(<RoshanMessagelist rows={[row()]} />);
    expect(html).not.toMatch(/\bonc[=\s>]/);
  });

  it('草稿前缀与置顶标记随 preview/name 一起渲染', () => {
    const html = renderToStaticMarkup(<RoshanMessagelist rows={[row({
      pinned: true,
      preview: (<><span style={{ color: '#e5484d' }}>草稿 </span>明天见</>),
    })]} />);
    expect(html).toContain('草稿');
    expect(html).toContain('明天见');
    expect(html).toContain('已置顶');
  });
});

describe('RoshanSidebar（原样搬 Roshan089/telegram 的侧栏）', () => {
  it('搜索条是 MUI InputBase、接本站搜索词；列表行正常渲染', () => {
    const html = renderToStaticMarkup(
      <RoshanSidebar
        query="千"
        onQueryChange={() => {}}
        searchPlaceholder="搜索聊天"
        menuItems={[{ key: 'discover', icon: null, label: '找人' }]}
        rows={[row()]}
      />,
    );
    expect(html).toContain('placeholder="搜索聊天"');
    expect(html).toContain('value="千"');
    expect(html).toContain('bg-dark_theme');
    expect(html).toContain('找人');
  });
});
