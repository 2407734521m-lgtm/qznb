import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  formatTodayZh,
  normalizeLinkUrl,
  renderRichText,
  shortenUrlForDisplay,
  stripRichText,
  unwrapRichText,
} from './richText';

const html = (text: string) => renderToStaticMarkup(<>{renderRichText(text)}</>);

describe('stripRichText（收件箱预览 / 回复引用 / 复制）', () => {
  it('各种标记都剥掉、只留字', () => {
    expect(stripRichText('**粗**和__斜__和`码`和~~删~~和++下划++')).toBe('粗和斜和码和删和下划');
    expect(stripRichText('[点这里](https://qianzhi.pw)')).toBe('点这里');
    expect(stripRichText('@[千](abc-123)你好')).toBe('千你好');
    expect(stripRichText('> 引用的一行\n第二行')).toBe('引用的一行\n第二行');
  });

  it('剧透不泄露原文', () => {
    expect(stripRichText('明天||去看电影||吧')).toBe('明天•••吧');
    expect(stripRichText('||__**测试**__||')).toBe('•••');
    expect(stripRichText('我：||测试测试测试||')).toBe('我：•••');
    expect(stripRichText('前\u2063隐藏内容\u2064后')).toBe('前•••后');
  });

  it('iMessage 隐形墨水预览隐藏全文，其他气泡特效不泄露内部标记', () => {
    expect(stripRichText('[[im-bubble-effect:invisible-ink]]这是一条秘密消息')).toBe('•••');
    expect(stripRichText('[[im-bubble-effect:slam]]**撞击消息**')).toBe('撞击消息');
  });

  it('未配对的标记原样留着', () => {
    expect(stripRichText('这条没配对 || 哦')).toBe('这条没配对 || 哦');
    expect(stripRichText('**没闭合')).toBe('**没闭合');
  });
});

describe('unwrapRichText（纯文本：拆掉标记、字留下来）', () => {
  it('剧透的字也留下来', () => {
    expect(unwrapRichText('明天||去看电影||吧')).toBe('明天去看电影吧');
    expect(unwrapRichText('**粗**和[点这里](https://qianzhi.pw)')).toBe('粗和点这里');
  });

  it('特效标记只在纯文本编辑视图中移除，不丢失消息内容', () => {
    expect(unwrapRichText('[[im-bubble-effect:gentle]]**轻柔消息**')).toBe('轻柔消息');
  });
});

describe('normalizeLinkUrl', () => {
  it('没写协议补 https，http 原样留', () => {
    expect(normalizeLinkUrl('qianzhi.pw')).toBe('https://qianzhi.pw/');
    expect(normalizeLinkUrl('http://example.com/a')).toBe('http://example.com/a');
  });

  it('javascript:/data: 与空串一律不要', () => {
    expect(normalizeLinkUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeLinkUrl('data:text/html,<b>x</b>')).toBeNull();
    expect(normalizeLinkUrl('   ')).toBeNull();
  });
});

describe('formatTodayZh', () => {
  it('中文年月日', () => {
    expect(formatTodayZh(new Date(2026, 10, 17))).toBe('2026年11月17日');
  });
});

describe('renderRichText', () => {
  it('加粗/斜体/等宽/删除线/下划线', () => {
    const out = html('**粗**__斜__`码`~~删~~++下划++');
    expect(out).toContain('<strong>粗</strong>');
    expect(out).toContain('<em>斜</em>');
    expect(out).toContain('<code class="im-code">码</code>');
    expect(out).toContain('<del>删</del>');
    expect(out).toContain('<u>下划</u>');
  });

  it('剧透包成隐形墨水、链接与 @提及可点', () => {
    const out = html('明天||去看电影||吧 [官网](https://qianzhi.pw) @[千](abc-123)');
    expect(out).toContain('im-ink');
    expect(out).toContain('<a class="im-link" href="https://qianzhi.pw" target="_blank" rel="noopener noreferrer">官网</a>');
    expect(out).toContain('class="im-mention"');
    expect(out).toContain('千');
  });

  it('新版零宽剧透标记不显示起止竖线，仍解析内部格式', () => {
    const markerOpen = '\u2063';
    const markerClose = '\u2064';
    const source = `前${markerOpen}**隐藏内容**${markerClose}后`;
    const out = html(source);
    expect(out).toContain('im-ink');
    expect(out).toContain('<strong>隐藏内容</strong>');
    expect(out).not.toContain(markerOpen);
    expect(out).not.toContain(markerClose);
    expect(unwrapRichText(source)).toBe('前隐藏内容后');
  });

  it('跨多行选中的剧透仍作为同一个隐形墨水区域渲染', () => {
    const out = html('前||第一行\n第二行||后');
    expect((out.match(/class="im-ink"/g) ?? [])).toHaveLength(1);
    expect(out).toContain('<span class="im-ink-content"');
    expect(out).toContain('第一行\n第二行');
    expect(out).toContain('<canvas class="im-ink-canvas" aria-hidden="true"');
    expect(out).not.toContain('im-ink-char');
    expect(out).not.toContain('||');
  });

  it('代码片段里的 || 不应被当成剧透', () => {
    const out = html('`||代码里的标记||`');
    expect(out).toContain('<code class="im-code">||代码里的标记||</code>');
    expect(out).not.toContain('im-ink');
  });

  it('行首 > 是引用块，普通文字原样', () => {
    const out = html('> 引用的一行\n第二行');
    expect(out).toContain('<blockquote class="im-quote">引用的一行</blockquote>');
    expect(out).toContain('第二行');
  });

  it('剧透里的加粗/斜体/删除线/下划线能渲染，不再原样露出标记', () => {
    const out = html('||__**测试**__||');
    expect(out).toContain('im-ink');
    expect(out).toContain('<em>');
    expect(out).toContain('<strong>测试</strong>');
    expect(out).not.toContain('__');
    expect(out).not.toContain('**');
  });

  it('剧透里的链接、@提及与等宽能渲染', () => {
    const out = html('||[官网](https://qianzhi.pw) @[千](abc-123) `码`||');
    expect(out).toContain('im-ink');
    expect(out).toContain('<a class="im-link" href="https://qianzhi.pw" target="_blank" rel="noopener noreferrer" tabindex="-1">官网</a>');
    expect(out).toContain('class="im-mention"');
    expect(out).toContain('<code class="im-code">码</code>');
  });

  it('剧透套剧透不死循环：按非贪婪配对拆成两段剧透', () => {
    const out = html('||a ||b|| c||');
    expect((out.match(/class="im-ink"/g) ?? [])).toHaveLength(2);
    expect(out).toContain('a ');
    expect(out).toContain(' c');
  });

  it('加粗里可以再嵌套剧透', () => {
    const out = html('**明天 ||去看电影||**');
    expect(out).toContain('<strong>明天 ');
    expect(out).toContain('im-ink');
  });

  it('未配对的标记原样显示，javascript 链接不生成 a 标签、只当普通文字', () => {
    const out = html('**没闭合 [点](javascript:alert(1))');
    expect(out).toContain('**没闭合');
    expect(out).not.toContain('<a ');
    expect(out).toContain('[点](javascript:alert(1))');
  });
});

describe('InvisibleInk（剧透盖着时的读屏与 Tab 保护：初始态）', () => {
  it('盖着时内容包在 aria-hidden 里、读屏读不到原文', () => {
    const out = html('||明天去看电影||');
    expect(out).toContain('aria-label="隐形消息，滑动擦除或点按显示内容"');
    expect(out).toContain('<span class="im-ink-content" aria-hidden="true"');
    // 原文仍在 DOM 里（视觉遮罩要盖住它），但 aria-hidden 让读屏跳过这段子树。
    expect(out).toContain('明天去看电影');
  });

  it('盖着时剧透里的链接/@拿出 Tab 顺序，剧透外的链接不动', () => {
    const out = html('||[官网](https://qianzhi.pw) @[千](abc-123)|| [站外](https://example.com)');
    expect(out).toContain('<a class="im-link" href="https://qianzhi.pw" target="_blank" rel="noopener noreferrer" tabindex="-1">官网</a>');
    expect(out).toContain('tabindex="-1"');
    // 剧透外的链接保持默认可聚焦，不带 tabindex。
    expect(out).toContain('<a class="im-link" href="https://example.com" target="_blank" rel="noopener noreferrer">站外</a>');
    expect(out).not.toContain('tabindex="-1">站外</a>');
  });

  it('盖着时剧透里的 @提及按钮同样拿出 Tab 顺序', () => {
    const out = html('||@[千](abc-123) 你好||');
    expect(out).toContain('class="im-mention"');
    expect(out).toContain('tabindex="-1"');
  });
});

describe('裸链接缩短显示（2026-12-19 录屏 B4）', () => {
  const longUrl = 'https://www.iesdouyin.com/share/note/7712434763935668838/?region=CN&mid=764150291127153418&u_code=f3habmeml23k47&did=MS4wLjABAAAAkDp_NS6gYpEuoHb-q4PrlYFQzy2dhcPv4gqw1DQGOKiW2vVV0n3dP6Tz7ds2ar&iid=MS4wLjABAAAAP4ngnPMk1eO5xoNyOdzcKbiYLWiiPshgAJbjkl_F1Vo-3LuzN0DIHlFlWKpit2CbI&with_sec_did=1&share_sign=0dMdnZoalNjDSw126B8rFzQZiafm9dxyRul_4xP_7c-';
  it('长裸链接只显示域名 + 截断路径，href 仍是完整原链接', () => {
    const out = html('看看这个 ' + longUrl + ' 好看吗');
    // href/title 里是完整 URL（& 在 HTML 属性里转义成 &amp;，只断言到第一个 & 之前）。
    expect(out).toContain('href="https://www.iesdouyin.com/share/note/7712434763935668838/?region=CN');
    expect(out).toContain('title="https://www.iesdouyin.com/share/note/7712434763935668838/?region=CN');
    // 可见文字只有缩短版：不含完整长串，带 … 截断符。
    expect(out).toContain('www.iesdouyin.com/sh');
    expect(out).toContain('…');
    expect(out).not.toContain('>https://www.iesdouyin.com/share/note/7712434763935668838/');
    expect(out).not.toContain('share_sign=0dMdnZoalNjDSw126B8rFzQZiafm9dxyRul_4xP_7c-</a>');
  });

  it('短裸链接只去协议、整段显示', () => {
    expect(shortenUrlForDisplay('https://qianzhi.pw/')).toBe('qianzhi.pw');
    expect(shortenUrlForDisplay('https://qianzhi.pw/signature/')).toBe('qianzhi.pw/signature/');
  });

  it('末尾标点不算进链接', () => {
    const out = html('看 https://qianzhi.pw/signature/，好吗？');
    expect(out).toContain('href="https://qianzhi.pw/signature/"');
    expect(out).toContain('</a>，好吗？');
  });

  it('[文字](链接) 的写法不受裸链接分支影响', () => {
    const out = html('[官网](https://qianzhi.pw/signature/)');
    expect(out).toContain('>官网</a>');
    expect(out).not.toContain('qianzhi.pw/signature/</a>');
  });

  it('录屏原样粘贴：抖音分享全文（含【】标题 + 两段拼接 + 超长链接）也只显示缩短版', () => {
    // 2026-12-19 22:26 录屏里的原样粘贴：两段分享文案拼在一起，第一段
    // 以 NWZ:/ 口令收尾，第二段是 3.02 复制打开抖音 + 超长链接。之前
    // 整段以原文塞进蓝气泡，气泡几十行高、盖住日期小牌。
    const paste =
      'NWZ:/ @C.Uy 03/26 3.02 复制打开抖音，看看【善策-UI设计的图文作品】毛玻璃后台三页，甲 方看完不说话直接打款。工作台、看 … https://www.iesdouyin.com/share/note/7712434763935668883/?region=CN&mid=764150211721153418&u_code=f3habmeml23k47&did=MS4wLjABAAAAkDk-p_NS6gYpEu0Hb-q4PrIFYQY2dhcPv4gvw1DQGOKIW2vVV0n3dP6Tz7ds2ar&lid=MS4wLjABAAAAAp4ngnPMk1eO5xoNyOdzckbiYWLwiPshgAJbklF1Vo-3LuzN0DiHIFWIKpIt2CbI&with_sec_did=1&video_share_track_ver=&titleType=title&schema_type=37&share_sign=0dMdnZoaINjDiSw126B8r8FxOZlafm9dxyzRuI_4xP-7c-';
    const out = html(paste);
    expect(out).toContain('href="https://www.iesdouyin.com/share/note/7712434763935668883/?region=CN');
    expect(out).toContain('www.iesdouyin.com/sh');
    expect(out).toContain('…');
    expect(out).not.toContain('>https://www.iesdouyin.com/share/note/7712434763935668883/');
    expect(out).not.toContain('share_sign=0dMdnZoaINjDiSw126B8r8FxOZlafm9dxyzRuI_4xP-7c-</a>');
  });
});
