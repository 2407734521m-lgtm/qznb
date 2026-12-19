import { adminErrorMessage } from '../lib/errorMessage';
import { sendBroadcastWake } from '../lib/broadcastWake';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { confirmDialog } from '../lib/dialog';
import OptionSheet from './OptionSheet';
import { useScrollLock } from '../lib/useScrollLock';
import { alog } from '../pages/admin/shared';
import { supabase } from '../lib/supabase';
import type { Database } from '../lib/database.types';

type Recipient = { id: string; name: string };

type Props = {
  recipient: Recipient;
  createdBy: string;
  onClose: () => void;
  setMsg: (message: string) => void;
};

// Pro 重做（只换外皮，不改行为）：面板/字段/按钮与选中药丸的
// var(--admin-*) 换成 Ant Design Pro 原版令牌色（#ffffff / rgba(236,72,153,.12) /
// rgba(0,0,0,0.88) / 主色 #ec4899），发布按钮走马卡龙主色 #ec4899；Esc 关闭、
// 头尾固定、自动居中、说明文字 #5b6b84、正文 textarea 最小高度 131px 一字不动；5 种
// 类型、8 种样式、版本选择器与发布校验逻辑全部保留。对话框壳版式借
// shadcn-ui/ui 的 Dialog（约 130.5k stars，MIT）。
const overlay: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 260,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 'max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom))',
  background: 'rgba(15, 23, 42, .48)',
  overscrollBehavior: 'contain',
  // 面板万一高于视口时遮罩本身可滚，配合面板 margin auto，顶部不会被居中裁掉。
  overflowY: 'auto',
};

const panel: React.CSSProperties = {
  width: '100%',
  maxWidth: 480,
  maxHeight: 'min(760px, calc(100dvh - 32px))',
  boxSizing: 'border-box',
  display: 'flex',
  flexDirection: 'column',
  border: '1px solid rgba(236,72,153,.12)',
  borderRadius: 18,
  padding: 18,
  // margin auto：flex 居中的兜底——面板高于视口时自动顶到上沿、遮罩可滚，
  // resize / 转屏后仍居中，不靠写死的 top 偏移。
  margin: 'auto',
  background: '#ffffff',
  color: 'rgba(0,0,0,0.88)',
  boxShadow: '0 24px 70px rgba(15, 23, 42, .2)',
};

// 中间内容区：面板太高时只有这里滚动，头部和底部按钮固定不动。
const bodyScroll: React.CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  display: 'grid',
  gap: 8,
  marginTop: 16,
  paddingRight: 2,
};

const footer: React.CSSProperties = {
  flexShrink: 0,
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  marginTop: 12,
  paddingTop: 12,
  borderTop: '1px solid rgba(236,72,153,.12)',
};

const field: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  border: '1px solid #d9d9d9',
  borderRadius: 11,
  padding: '11px 12px',
  background: '#ffffff',
  color: 'rgba(0,0,0,0.88)',
  font: 'inherit',
  fontSize: 13,
};

// 说明/标签/提示文字：白底上的深 slate，实测对比度 5.41:1（≥4.5:1）。
// 不用 var(--admin-muted)：多份样式表各自定义了 --admin-muted，
// portal 到 body 后解析结果不可控；字面色值写死才不会再被层叠反转。
const muted: React.CSSProperties = {
  color: '#5b6b84',
  fontSize: 12,
  lineHeight: 1.65,
};

const button: React.CSSProperties = {
  border: '1px solid #d9d9d9',
  borderRadius: 10,
  padding: '9px 12px',
  background: '#ffffff',
  color: 'rgba(0,0,0,0.88)',
  fontSize: 12,
  cursor: 'pointer',
};

const expiryOptions = [
  { value: '1', label: '1 天' },
  { value: '3', label: '3 天' },
  { value: '7', label: '7 天' },
  { value: '0', label: '不过期' },
] as const;

type ComposerKind = 'popup' | 'vote' | 'form' | 'signup' | 'app_update';
type PopupVisualStyle = 'standard' | 'highlight' | 'compact' | 'update' | 'hero' | 'urgent' | 'celebration' | 'glass';
type Release = {
  id: number; version_name: string; version_code: number; update_notes: string;
  force_update: boolean; min_code: number; published_at: string;
};

const COMPOSER_KIND_OPTIONS = [
  { value: 'popup', label: '普通弹窗' },
  { value: 'vote', label: '投票' },
  { value: 'form', label: '填写' },
  { value: 'signup', label: '报名' },
  { value: 'app_update', label: '软件版更新' },
];
const COMPOSER_KIND_LABEL: Record<string, string> = {
  popup: '普通弹窗', vote: '投票', form: '填写', signup: '报名', app_update: '软件版更新',
};
const VISUAL_STYLE_OPTIONS = [
  { value: 'standard', label: '标准样式' },
  { value: 'highlight', label: '重点提醒' },
  { value: 'compact', label: '紧凑样式' },
  { value: 'update', label: '版本更新' },
  { value: 'hero', label: '大图横幅' },
  { value: 'urgent', label: '紧急提醒' },
  { value: 'celebration', label: '庆祝' },
  { value: 'glass', label: '毛玻璃' },
];
const VISUAL_STYLE_LABEL: Record<string, string> = {
  standard: '标准样式', highlight: '重点提醒', compact: '紧凑样式', update: '版本更新',
  hero: '大图横幅', urgent: '紧急提醒', celebration: '庆祝', glass: '毛玻璃',
};
const PUBLISH_BUTTON_LABEL: Record<string, string> = {
  popup: '发布单独弹窗', vote: '发布单独投票', form: '发布单独填写', signup: '发布单独报名', app_update: '发布软件版更新',
};

// wo55-215 单独弹窗编写器草稿（只存本机 localStorage，键名见组件内 DRAFT_KEY）。
type PopupDraft = {
  title?: string; body?: string; buttonLabel?: string; imageUrl?: string;
  actionUrl?: string; actionLabel?: string;
  visualStyle?: PopupVisualStyle;
  maxImpressions?: '1' | '2' | '3' | '5';
  repeatIntervalHours?: '1' | '6' | '12' | '24' | '72';
  expiryDays?: '1' | '3' | '7' | '0';
  composerKind?: ComposerKind;
  optionsText?: string; releaseId?: string;
};
function readPopupDraft(key: string): PopupDraft {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PopupDraft;
    if (!parsed || typeof parsed !== 'object') return {};
    // 枚举字段只认合法值，旧草稿/脏数据落回默认。
    const visualStyle = (['standard', 'highlight', 'compact', 'update', 'hero', 'urgent', 'celebration', 'glass'] as const)
      .includes(parsed.visualStyle as PopupVisualStyle) ? parsed.visualStyle : undefined;
    const composerKind = (['popup', 'vote', 'form', 'signup', 'app_update'] as const)
      .includes(parsed.composerKind as ComposerKind) ? parsed.composerKind : undefined;
    const maxImpressions = (['1', '2', '3', '5'] as const).includes(parsed.maxImpressions as '1' | '2' | '3' | '5') ? parsed.maxImpressions : undefined;
    const repeatIntervalHours = (['1', '6', '12', '24', '72'] as const).includes(parsed.repeatIntervalHours as '1' | '6' | '12' | '24' | '72') ? parsed.repeatIntervalHours : undefined;
    const expiryDays = (['1', '3', '7', '0'] as const).includes(parsed.expiryDays as '1' | '3' | '7' | '0') ? parsed.expiryDays : undefined;
    const text = (v: unknown) => typeof v === 'string' ? v : undefined;
    return {
      title: text(parsed.title), body: text(parsed.body), buttonLabel: text(parsed.buttonLabel),
      imageUrl: text(parsed.imageUrl), actionUrl: text(parsed.actionUrl), actionLabel: text(parsed.actionLabel),
      visualStyle, maxImpressions, repeatIntervalHours, expiryDays, composerKind,
      optionsText: text(parsed.optionsText), releaseId: text(parsed.releaseId),
    };
  } catch { return {}; }
}

export default function AdminMemberPopupComposer({ recipient, createdBy, onClose, setMsg }: Props) {
  useScrollLock(true);
  // wo55-215 草稿自动存本机：键名 qz-popup-draft-<收件人 id>，字段变动即存
  // localStorage，重开同一收件人时恢复；只存本机、不写库、不自动发布。
  // 发布成功后清掉草稿；「清空草稿」按钮只清本机草稿，不动已发布内容。
  const DRAFT_KEY = 'qz-popup-draft-' + recipient.id;
  const [draftSeed] = useState<PopupDraft>(() => readPopupDraft(DRAFT_KEY));
  const [title, setTitle] = useState(draftSeed.title ?? '');
  const [body, setBody] = useState(draftSeed.body ?? '');
  const [buttonLabel, setButtonLabel] = useState(draftSeed.buttonLabel ?? '知道了');
  const [imageUrl, setImageUrl] = useState(draftSeed.imageUrl ?? '');
  const [actionUrl, setActionUrl] = useState(draftSeed.actionUrl ?? '');
  const [actionLabel, setActionLabel] = useState(draftSeed.actionLabel ?? '查看详情');
  const [visualStyle, setVisualStyle] = useState<PopupVisualStyle>(draftSeed.visualStyle ?? 'standard');
  const [maxImpressions, setMaxImpressions] = useState<'1' | '2' | '3' | '5'>(draftSeed.maxImpressions ?? '1');
  const [repeatIntervalHours, setRepeatIntervalHours] = useState<'1' | '6' | '12' | '24' | '72'>(draftSeed.repeatIntervalHours ?? '24');
  const [expiryDays, setExpiryDays] = useState<'1' | '3' | '7' | '0'>(draftSeed.expiryDays ?? '7');
  const [composerKind, setComposerKind] = useState<ComposerKind>(draftSeed.composerKind ?? 'popup');
  const [optionsText, setOptionsText] = useState(draftSeed.optionsText ?? '');
  const [releases, setReleases] = useState<Release[]>([]);
  const [releaseId, setReleaseId] = useState(draftSeed.releaseId ?? '');
  const [releasesLoaded, setReleasesLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const confirmingRef = useRef(false);

  // wo55-215 字段变动即存本机草稿（本机存不下就跳过，不影响发布）。
  useEffect(() => {
    try {
      const draft: PopupDraft = {
        title, body, buttonLabel, imageUrl, actionUrl, actionLabel, visualStyle,
        maxImpressions, repeatIntervalHours, expiryDays, composerKind, optionsText, releaseId,
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch { /* 忽略：草稿存不下不拦发布 */ }
  }, [DRAFT_KEY, title, body, buttonLabel, imageUrl, actionUrl, actionLabel, visualStyle, maxImpressions, repeatIntervalHours, expiryDays, composerKind, optionsText, releaseId]);

  // wo55-215 清空本机草稿：字段回到默认、删掉 localStorage 里的草稿。
  function clearDraft() {
    setTitle('');
    setBody('');
    setButtonLabel('知道了');
    setImageUrl('');
    setActionUrl('');
    setActionLabel('查看详情');
    setVisualStyle('standard');
    setMaxImpressions('1');
    setRepeatIntervalHours('24');
    setExpiryDays('7');
    setComposerKind('popup');
    setOptionsText('');
    setReleaseId('');
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* 忽略 */ }
    setMsg('已清空本机保存的草稿。');
  }

  // 图片/跳转字段只在普通弹窗与软件版更新时出现与写入，其余类型不写。
  const withMedia = composerKind === 'popup' || composerKind === 'app_update';

  // Esc 关闭：确认框打开时由它自己处理 Esc（取消），这里不抢，
  // 免得一次 Esc 把确认框和本弹窗一起关掉；发布进行中也不关。
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (busy || confirmingRef.current) return;
      onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  // 软件版更新的版本列表：只在选了该类型时才拉一次。
  useEffect(() => {
    if (composerKind !== 'app_update' || releasesLoaded) return;
    void (async () => {
      const { data } = await supabase.rpc('admin_list_app_releases');
      setReleases((data ?? []) as Release[]);
      setReleasesLoaded(true);
    })();
  }, [composerKind, releasesLoaded]);

  function handleKindChange(v: string) {
    setComposerKind(v as ComposerKind);
    if (v === 'app_update') setVisualStyle('update');
  }

  // 选版本后自动带标题、正文与样式；标题正文仍可手动改。
  function applyRelease(idStr: string) {
    setReleaseId(idStr);
    const r = releases.find(x => String(x.id) === idStr);
    if (!r) return;
    setTitle(`版本更新：${r.version_name}`);
    setBody(r.update_notes || '');
    setVisualStyle('update');
  }

  async function publish() {
    const normalizedTitle = title.trim();
    const normalizedBody = body.trim();
    const voteOpts = composerKind === 'vote'
      ? [...new Set(optionsText.split('\n').map(s => s.trim()).filter(s => s.length > 0))].slice(0, 6)
      : [];
    const appRelease = composerKind === 'app_update'
      ? releases.find(r => String(r.id) === releaseId)
      : undefined;
    if (composerKind === 'vote') {
      if (!normalizedTitle) {
        setMsg('投票先填问题（标题）。');
        return;
      }
      if (voteOpts.length < 2) {
        setMsg('投票至少要 2 个选项，一行一个。');
        return;
      }
    } else if (composerKind === 'app_update') {
      if (!appRelease) {
        setMsg('软件版更新要先选一个已发布版本。');
        return;
      }
    } else if (!normalizedTitle && !normalizedBody) {
      setMsg('弹窗标题和正文至少填写一项。');
      return;
    }
    if (!createdBy) {
      setMsg('管理员会话已失效，请重新登录。');
      return;
    }
    if (withMedia && imageUrl.trim() && !/^https:\/\//i.test(imageUrl.trim())) {
      setMsg('图片地址必须使用 HTTPS。');
      return;
    }
    if (withMedia && actionUrl.trim() && (!actionUrl.trim().startsWith('/') || actionUrl.trim().startsWith('//'))) {
      setMsg('跳转地址只能填写站内路径，例如 /discover。');
      return;
    }

    const { data: eligibleMember, error: memberError } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', recipient.id)
      .eq('joined', true)
      .maybeSingle();
    if (memberError || !eligibleMember) {
      setMsg(memberError ? '无法确认该成员状态：' + adminErrorMessage(memberError) : '该成员当前未加入，不能向其发送弹窗。');
      return;
    }

    const days = Number(expiryDays);
    const deliveryDescription = days > 0
      ? '对方在线时会在下一轮页面同步时看到；离线时会在 ' + days + ' 天有效期内下次打开网站或软件版时看到。'
      : '对方在线时会在下一轮页面同步时看到；离线时下次打开网站或软件版时也会看到。';
    const kindNoun = COMPOSER_KIND_LABEL[composerKind];
    confirmingRef.current = true;
    const confirmed = await confirmDialog(
      '确认只向「' + recipient.name + '」发布这条' + kindNoun + '？' + deliveryDescription + '这不是手机系统推送。',
      { confirmText: '发布给此成员' },
    ).finally(() => { confirmingRef.current = false; });
    if (!confirmed) return;

    setBusy(true);
    // release_id 只在软件版更新时带上；database.types.ts 里尚无该列，
    // 生成类型会对多余属性报错，这里先把整包转成 Insert 再传（运行时原样带上 release_id），
    // DB 线加列并重生成类型后无需改动这里。
    const insertPayload = {
      kind: composerKind,
      title: normalizedTitle || (composerKind === 'app_update' && appRelease ? `版本更新：${appRelease.version_name}` : ''),
      body: normalizedBody,
      button_label: buttonLabel.trim() || '知道了',
      audience: 'selected',
      created_by: createdBy,
      options: voteOpts,
      target_ids: [recipient.id],
      image_url: withMedia ? (imageUrl.trim() || null) : null,
      action_url: withMedia ? (actionUrl.trim() || null) : null,
      action_label: actionLabel.trim() || '查看详情',
      visual_style: visualStyle,
      max_impressions: Number(maxImpressions),
      repeat_interval_hours: Number(repeatIntervalHours),
      starts_at: null,
      expires_at: days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null,
      ...(composerKind === 'app_update' && appRelease ? { release_id: appRelease.id } : {}),
    };
    const { error } = await supabase.from('admin_broadcasts').insert(
      insertPayload as unknown as Database['public']['Tables']['admin_broadcasts']['Insert'],
    );
    setBusy(false);

    if (error) {
      setMsg('单独' + kindNoun + '发布失败：' + adminErrorMessage(error));
      return;
    }

    // 单独弹窗没有定时发布，insert 成功就叫醒该成员（信号不带收件人，
    // 所有在线成员收到后都跑一次轮询，只有收件人能领到这条定向广播）。
    void sendBroadcastWake();
    // wo55-215 发布成功后清掉本机草稿，下次重开是空白编写器。
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* 忽略 */ }
    await alog('broadcast_post', {
      kind: composerKind,
      audience: 'selected',
      targets: 1,
      entrypoint: 'member_account',
    });
    setMsg('已向「' + recipient.name + '」发布单独' + kindNoun + '。');
    onClose();
  }

  const selectedRelease = releases.find(r => String(r.id) === releaseId);
  const voteOptsPreview = composerKind === 'vote'
    ? [...new Set(optionsText.split('\n').map(s => s.trim()).filter(s => s.length > 0))].slice(0, 6)
    : [];
  // 发布按钮的可用状态与 publish() 里的校验同口径。
  const canPublish = composerKind === 'app_update'
    ? releaseId !== ''
    : composerKind === 'vote'
      ? title.trim() !== '' && voteOptsPreview.length >= 2
      : title.trim() !== '' || body.trim() !== '';

  // portal 到 body：页签内容块的入场动画用 fill both，结束后仍留着
  // transform: translateY(0)，fixed 弹窗会被它拽离视口；挂 body 下只认视口。
  return createPortal(<>
    {/* 正文 textarea 的占位色：弹窗 portal 到 body，不在 .admin-shell-v3 内，
        管理后台那些 textarea::placeholder 规则都够不着；兜底是全局液态玻璃规则
        #8290a5 !important，13px 下只有约 3.3:1，空着的 5 行大框里几乎看不清。
        只钉这一个 textarea 的占位色，用本弹窗标签同款 #5b6b84（5.41:1）；
        标题/图片/跳转三个 input 的占位不动。 */}
    <style>{'.admin-member-popup-composer textarea::placeholder{color:#5b6b84!important;opacity:1}'}</style>
    <div
      style={overlay}
      role="presentation"
      onClick={event => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-member-popup-title"
        className="admin-modal-card admin-member-popup-composer"
        onClick={event => event.stopPropagation()}
        style={panel}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexShrink: 0 }}>
          <div>
            <h3 id="admin-member-popup-title" style={{ margin: 0, fontSize: 17 }}>向成员单独弹窗</h3>
            <p style={{ ...muted, margin: '5px 0 0' }}>仅发送给：<strong>{recipient.name}</strong></p>
          </div>
          <button type="button" style={button} disabled={busy} onClick={onClose}>关闭</button>
        </div>

        <div style={bodyScroll}>
          <div>
            <div style={muted}>弹窗类型</div>
            <div style={{ marginTop: 7 }}>
              <OptionSheet
                value={composerKind}
                options={COMPOSER_KIND_OPTIONS}
                onChange={handleKindChange}
                buttonText={COMPOSER_KIND_LABEL[composerKind]}
                title="弹窗类型"
                buttonStyle={button}
              />
            </div>
          </div>
          {composerKind === 'app_update' && (
            <div>
              <div style={muted}>选择已发布版本</div>
              <div style={{ marginTop: 7 }}>
                <OptionSheet
                  value={releaseId}
                  options={releases.map(r => ({ value: String(r.id), label: `${r.version_name} · #${r.version_code}${r.force_update ? ' · 强制更新' : ''}` }))}
                  onChange={applyRelease}
                  buttonText={selectedRelease ? `版本：${selectedRelease.version_name}` : '选择已发布版本'}
                  title="选择软件版本"
                  buttonStyle={button}
                />
              </div>
              {!releasesLoaded && <p style={{ ...muted, margin: '6px 0 0' }}>正在加载已发布版本…</p>}
              {releasesLoaded && releases.length === 0 && <p style={{ ...muted, margin: '6px 0 0' }}>还没有已发布的软件版本，先在「软件运营」里发布版本再来选。</p>}
              {selectedRelease && <p style={{ ...muted, margin: '6px 0 0' }}>最低版本 {selectedRelease.min_code} · {new Date(selectedRelease.published_at).toLocaleDateString()}发布</p>}
            </div>
          )}
          <label htmlFor="admin-member-popup-title" style={muted}>弹窗标题 · 最多 60 字</label>
          <input
            id="admin-member-popup-title"
            value={title}
            maxLength={60}
            onChange={event => setTitle(event.target.value)}
            placeholder={composerKind === 'vote' ? '输入投票问题（必填）' : composerKind === 'app_update' ? '标题（选版本后自动带入，可改）' : '输入弹窗标题'}
            style={field}
          />
          <label htmlFor="admin-member-popup-body" style={muted}>弹窗正文 · 最多 500 字</label>
          {/* 正文框 minHeight：它在纵向滚动的 grid 内容区里是子项，textarea 自身
              overflow:auto 使其自动最小高度为 0，Chromium 会把它压到只剩
              padding+边框（24px），占位字形只剩上半截；min-height 按 rows=5
              的自然高度（5×13×1.65+22+2≈131px）顶住底线，渲染高度仍由
              rows 决定。改 rows/字号/行高时同步改这个数。 */}
          <textarea
            id="admin-member-popup-body"
            value={body}
            maxLength={500}
            rows={5}
            onChange={event => setBody(event.target.value)}
            placeholder={composerKind === 'vote' ? '补充说明（可留空）' : composerKind === 'form' ? '说明要收集什么（会显示在弹窗里）' : composerKind === 'signup' ? '活动说明：时间、地点、要带什么' : composerKind === 'app_update' ? '更新说明（选版本后自动带入，可改）' : '输入只想让这位成员看到的内容'}
            style={{ ...field, resize: 'vertical', lineHeight: 1.65, minHeight: 131 }}
          />
          {composerKind === 'vote' && <>
            <label htmlFor="admin-member-popup-options" style={muted}>投票选项 · 一行一个，至少 2 个、最多 6 个</label>
            <textarea
              id="admin-member-popup-options"
              value={optionsText}
              maxLength={300}
              rows={4}
              onChange={event => setOptionsText(event.target.value)}
              placeholder={'一行一个，例如：\n周六\n周日'}
              style={{ ...field, resize: 'vertical', lineHeight: 1.65, minHeight: 105 }}
            />
          </>}
          <label htmlFor="admin-member-popup-button" style={muted}>确认按钮文字 · 最多 12 字</label>
          <input
            id="admin-member-popup-button"
            value={buttonLabel}
            maxLength={12}
            onChange={event => setButtonLabel(event.target.value)}
            placeholder="知道了"
            style={field}
          />
          {withMedia && <>
            <label htmlFor="admin-member-popup-image" style={muted}>图片 HTTPS 地址（可选）</label>
            <input id="admin-member-popup-image" value={imageUrl} maxLength={1000}
              onChange={event => setImageUrl(event.target.value)} placeholder="https://…" style={field} />
            <label htmlFor="admin-member-popup-link" style={muted}>站内跳转路径（可选）</label>
            <input id="admin-member-popup-link" value={actionUrl} maxLength={300}
              onChange={event => setActionUrl(event.target.value)} placeholder="/discover" style={field} />
            {actionUrl.trim() && <>
              <label htmlFor="admin-member-popup-action-label" style={muted}>跳转按钮文字</label>
              <input id="admin-member-popup-action-label" value={actionLabel} maxLength={20}
                onChange={event => setActionLabel(event.target.value)} style={field} />
            </>}
          </>}
          <div>
            <div style={muted}>弹窗样式</div>
            <div style={{ marginTop: 7 }}>
              <OptionSheet
                value={visualStyle}
                options={VISUAL_STYLE_OPTIONS}
                onChange={value => setVisualStyle(value as PopupVisualStyle)}
                buttonText={VISUAL_STYLE_LABEL[visualStyle] ?? '标准样式'}
                title="弹窗样式"
                buttonStyle={button}
              />
            </div>
          </div>
          <div>
            <div style={muted}>最多展示次数</div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 7 }}>
              {(['1','2','3','5'] as const).map(value => (
                <button key={value} type="button" aria-pressed={maxImpressions===value}
                  onClick={() => setMaxImpressions(value)} style={{ ...button, fontWeight: maxImpressions===value ? 700 : 500 }}>
                  {value} 次
                </button>
              ))}
            </div>
          </div>
          <div>
            <div style={muted}>重复展示间隔</div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 7 }}>
              {([{value:'1',label:'1 小时'},{value:'6',label:'6 小时'},{value:'12',label:'12 小时'},{value:'24',label:'24 小时'},{value:'72',label:'3 天'}] as const).map(option => (
                <button key={option.value} type="button" aria-pressed={repeatIntervalHours===option.value}
                  onClick={() => setRepeatIntervalHours(option.value)} style={{ ...button, fontWeight: repeatIntervalHours===option.value ? 700 : 500 }}>
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div style={muted}>弹窗有效期</div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 7 }}>
              {expiryOptions.map(option => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={expiryDays === option.value}
                  onClick={() => setExpiryDays(option.value)}
                  style={{
                    ...button,
                    borderColor: expiryDays === option.value ? '#ec4899' : '#d9d9d9',
                    background: expiryDays === option.value ? '#fce7f3' : '#ffffff',
                    fontWeight: expiryDays === option.value ? 700 : 500,
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <p style={{ ...muted, margin: 0 }}>成员端只会按这位成员的账号 ID 显示弹窗，其他成员不会收到。有效期默认 7 天。</p>
          {composerKind === 'app_update' && <p style={{ ...muted, margin: 0 }}>软件版更新按所选版本自动带标题与更新说明；成员端点「下载并更新」。</p>}
        </div>
        <div style={footer}>
          {/* wo55-215 清空本机草稿：只清 localStorage 里的草稿与当前字段，不动已发布内容。 */}
          <button type="button" style={button} disabled={busy} onClick={clearDraft} data-wo="wo55-215">清空草稿</button>
          <button type="button" style={button} disabled={busy} onClick={onClose}>取消</button>
          <button
            type="button"
            disabled={busy || !canPublish}
            onClick={() => void publish()}
            style={{
              ...button,
              border: 0,
              color: '#fff',
              background: '#ec4899',
              opacity: busy || !canPublish ? .55 : 1,
              fontWeight: 700,
            }}
          >
            {busy ? '发布中…' : PUBLISH_BUTTON_LABEL[composerKind]}
          </button>
        </div>
      </section>
    </div>
  </>, document.body);
}
