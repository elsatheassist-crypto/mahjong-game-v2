import { Tile } from './tile';
import { Meld } from './player';
import { WinType, getWinTypes, checkWin } from './win';

export interface ScoreBreakdown {
  total: number;
  details: ScoreDetail[];
}

export interface ScoreDetail {
  name: string;
  tai: number;
  type: WinType | string;
}

export function calculateScore(
  hand: Tile[],
  melds: Meld[],
  specialType?: string
): number {
  return calculateScoreBreakdown(hand, melds, specialType).total;
}

export function calculateScoreBreakdown(
  hand: Tile[],
  melds: Meld[],
  specialType?: string,
  flowerCount?: number
): ScoreBreakdown {
  const details: ScoreDetail[] = [];

  // Flower wins (八仙過海 / 七搶一) are their own win condition: the
  // winner's hand need not be a winning shape, and the flowers live in
  // the player's flower area, not the hand — so this is scored before
  // the isWin gate below, from the passed-in flower count (issue #26).
  if (specialType === 'flower') {
    const count = flowerCount ?? 0;
    if (count === 8) {
      details.push({ name: '八仙過海', tai: 8, type: 'flower' });
    } else if (count === 7) {
      details.push({ name: '七搶一', tai: 4, type: 'flower' });
    }
    if (details.length > 0) {
      return { total: details.reduce((sum, d) => sum + d.tai, 0), details };
    }
    // Not actually 7/8 flowers — fall through to the normal path.
  }

  const winResult = checkWin(hand, melds);

  if (!winResult.isWin) {
    return { total: 0, details: [] };
  }

  const winTypes = getWinTypes(hand, melds);

  // NOTE: tianhu, dihu, renhu, haidilaoyue, hediayuyu and qiangganghu
  // below have no caller and no derivable fact yet: the 鐵八墩 rule ends
  // the game at ≤16 remaining tiles (gameStore), so the wall never
  // exhausts and the 海底/河底 wins cannot occur; first-turn wins (天/地/
  // 人胡) and 搶槓胡 need tracking the game does not do. They stay here
  // as scoring rules for when those features land (issue #26).
  if (specialType === 'tianhu') {
    details.push({ name: '天胡', tai: 16, type: 'tianhu' });
  }
  if (specialType === 'dihu') {
    details.push({ name: '地胡', tai: 16, type: 'dihu' });
  }
  if (winTypes.includes('dasi_xi')) {
    details.push({ name: '大四喜', tai: 16, type: 'dasi_xi' });
  }

  if (specialType === 'renhu') {
    details.push({ name: '人胡', tai: 8, type: 'renhu' });
  }
  if (winTypes.includes('dasanyuan')) {
    details.push({ name: '大三元', tai: 8, type: 'dasanyuan' });
  }
  if (winTypes.includes('ziyise')) {
    details.push({ name: '字一色', tai: 8, type: 'ziyise' });
  }
  if (winTypes.includes('qingyise')) {
    details.push({ name: '清一色', tai: 8, type: 'qingyise' });
  }

  if (winTypes.includes('hunyise')) {
    details.push({ name: '混一色', tai: 4, type: 'hunyise' });
  }
  if (winTypes.includes('pengpenghu')) {
    details.push({ name: '碰碰胡', tai: 4, type: 'pengpenghu' });
  }

  if (winTypes.includes('quanqiuren')) {
    details.push({ name: '全求人', tai: 2, type: 'quanqiuren' });
  }

  // A kong-replacement win is self-drawn by definition, so 槓上開花 also scores 自摸.
  if (specialType === 'zimo' || specialType === 'gangshanghua') {
    details.push({ name: '自摸', tai: 1, type: 'zimo' });
  }
  if (winTypes.includes('menqing')) {
    details.push({ name: '門清', tai: 1, type: 'menqing' });
  }
  if (winTypes.includes('pinghu')) {
    details.push({ name: '平胡', tai: 1, type: 'pinghu' });
  }
  if (winTypes.includes('standard')) {
    details.push({ name: '基本胡', tai: 1, type: 'standard' });
  }
  if (specialType === 'haidilaoyue') {
    details.push({ name: '海底撈月', tai: 1, type: 'haidilaoyue' });
  }
  if (specialType === 'hediayuyu') {
    details.push({ name: '河底撈魚', tai: 1, type: 'hediayuyu' });
  }
  if (specialType === 'gangshanghua') {
    details.push({ name: '槓上開花', tai: 1, type: 'gangshanghua' });
  }
  if (specialType === 'qiangganghu') {
    details.push({ name: '搶槓胡', tai: 1, type: 'qiangganghu' });
  }

  const total = details.reduce((sum, d) => sum + d.tai, 0);
  return { total, details };
}
