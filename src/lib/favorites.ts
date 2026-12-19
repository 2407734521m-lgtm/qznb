import { supabase } from './supabase';
import { disintegrateElement } from './disintegrate';
import { showUndoToast } from '../components/SwipeToDelete';

/**
 * 收藏共用链路（复用 favorites 表与现有 RLS，不建表、不改权限、不提 SQL）。
 *
 * favorites 主键 (profile_id, target_type, target_id)，target_type 只能
 * member/post（check 约束）；f_ins/f_del/f_sel 三条策略只允许登录用户
 * 操作自己的行。发现页的“功能收藏”是另一套 localStorage，与这里无关。
 */

/** 收藏目标类型：与 favorites.target_type 的 check 约束一致。 */
export type FavoriteTargetType = 'member' | 'post';

type FavoriteWriteResult = { error: { message: string } | null };

/** 查某条收藏是否存在。 */
export async function isFavorited(
  profileId: string,
  targetType: FavoriteTargetType,
  targetId: string,
): Promise<boolean> {
  const { data, error } = await supabase.from('favorites')
    .select('target_id').eq('profile_id', profileId).eq('target_type', targetType)
    .eq('target_id', targetId).maybeSingle();
  if (error) return false;
  return !!data;
}

/** 收藏：插 favorites 行；已收藏时幂等（主键冲突不报错）。 */
export async function addFavorite(
  profileId: string,
  targetType: FavoriteTargetType,
  targetId: string,
): Promise<FavoriteWriteResult> {
  const { error } = await supabase.from('favorites').upsert(
    { profile_id: profileId, target_type: targetType, target_id: targetId },
    { onConflict: 'profile_id,target_type,target_id' },
  );
  return { error };
}

/** 取消收藏：删 favorites 行。只供撤销窗口到期后的真正提交调用。 */
export async function removeFavorite(
  profileId: string,
  targetType: FavoriteTargetType,
  targetId: string,
): Promise<FavoriteWriteResult> {
  const { error } = await supabase.from('favorites').delete()
    .eq('profile_id', profileId).eq('target_type', targetType).eq('target_id', targetId);
  return { error };
}

export interface UnfavoriteUndoOptions {
  /**
   * 粒子要抓的元素：行真正从界面消失时传（我的收藏）；卡片/主页留在
   * 原地时不传，只走 5 秒撤销 toast——remove() 的语义是元素离场，
   * 播在留下的元素上会把它置为 pointer-events:none。
   */
  element?: HTMLElement | null;
  profileId: string;
  targetType: FavoriteTargetType;
  targetId: string;
  /** 动画开始时调用：把条目/收藏态从界面拿掉。 */
  onRemoveFromView: () => void;
  /** 5 秒内点“撤销”：把条目/收藏态恢复显示（库里还没删）。 */
  onRestoreView: () => void;
  /** 撤销窗口到期、真正删库成功后调用（例如列表已刷新重拉回条目时再拿掉）。 */
  onCommitted?: () => void;
  /** 撤销窗口到期、真正删库失败时调用（调用方把条目/收藏态放回原位并提示）。 */
  onCommitFailed?: (message: string) => void;
  /**
   * 到期时再判一次是否真删：5 秒内用户又重新收藏过就跳过删除，
   * 别把刚插回去的行删掉。不传则到期必删。
   */
  shouldCommit?: () => boolean;
  /** 撤销或提交落定后调用（调用方清掉“待撤销”标记）。 */
  onSettled?: () => void;
}

/**
 * 取消收藏的延迟提交链路（与我的收藏左滑同一套：粒子 + 5 秒撤销 toast）：
 * 先播粒子（传了 element 才播），库在动画开始时调 onRemoveFromView 把
 * 条目从界面拿掉并弹出撤销 toast；5 秒内点“撤销”就恢复显示、不动库；
 * 不点才真正删 favorites 行。提交失败时调 onCommitFailed，调用方恢复。
 */
export function unfavoriteWithUndo(options: UnfavoriteUndoOptions): void {
  const commit = () => {
    options.onRemoveFromView();
    showUndoToast({
      message: '已取消收藏',
      onUndo: () => {
        options.onRestoreView();
        options.onSettled?.();
      },
      onCommit: () => {
        options.onSettled?.();
        if (options.shouldCommit && !options.shouldCommit()) return;
        void removeFavorite(options.profileId, options.targetType, options.targetId)
          .then(({ error }) => {
            if (error) options.onCommitFailed?.(error.message);
            else options.onCommitted?.();
          });
      },
    });
  };
  if (options.element) {
    void disintegrateElement(options.element, { onCommit: commit });
  } else {
    commit();
  }
}
