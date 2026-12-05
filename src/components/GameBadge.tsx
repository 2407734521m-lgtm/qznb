import { gameBadgeText, gameByName, gameIcon, rankTier } from '../data/games';
import './GameBadge.css';

/**
 * 游戏称号徽章：游戏图标 +「游戏名 · 段位」/「游戏名玩家」，段位按相对位置分三档色。
 * effect='full' 用于身份区（高阶流光边框+扫光、进阶扫光，见 GameBadge.css 特效段）；
 * 列表等密集场景用 'static' 只显档位色。
 */
export default function GameBadge({ gameName, rank, size = 'md', effect = 'static', onClick, ariaLabel }: {
  gameName: string;
  rank?: string | null;
  size?: 'sm' | 'md';
  effect?: 'full' | 'static';
  onClick?: () => void;
  ariaLabel?: string;
}) {
  const tier = rankTier(gameByName(gameName), rank);
  const className = `game-badge is-${tier}${size === 'sm' ? ' is-sm' : ''}${onClick ? ' is-clickable' : ''}`;
  const content = (
    <>
      <span className="game-badge-icon" aria-hidden="true">{gameIcon(gameName)}</span>
      <span className="game-badge-text">{gameBadgeText(gameName, rank)}</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={className} data-tier={tier} data-effect={effect} onClick={onClick} aria-label={ariaLabel}>
        {content}
      </button>
    );
  }
  return <span className={className} data-tier={tier} data-effect={effect}>{content}</span>;
}
