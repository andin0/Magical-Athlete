import type { TrackConfig, TrackSide, TrackSpace } from './types';

function buildSpaces(length: number, overrides: Record<number, Partial<TrackSpace>>): TrackSpace[] {
  const spaces: TrackSpace[] = [];
  for (let i = 0; i <= length; i++) {
    const baseEffect = i === 0 ? 'start' : i === length ? 'finish' : 'normal';
    const patch = overrides[i] ?? {};
    spaces.push({
      index: i,
      effect: patch.effect ?? baseEffect,
      arrowDelta: patch.arrowDelta,
      label: patch.label ?? (i === 0 ? '起点' : i === length ? '终点' : undefined),
    });
  }
  return spaces;
}

/**
 * CMYK 版双面赛道（31 格：Space 0 起点 ~ Space 30 终点领奖台）
 * - 第 2 弯道设为 Space 20（Blimp 飞艇分界线）
 * - Mild Mile（温和赛道）：极少干扰格，重在纯粹技能碰撞
 * - Wild Wilds（狂野赛道）：密集的箭头、绊倒、星星格，大起大落
 *   （注：物理版图具体格号可在上线前对照实体版图在此处一键微调）
 */
export const TRACKS: Record<TrackSide, TrackConfig> = {
  mild: {
    id: 'mild',
    name: 'Mild Mile',
    zhName: '温和赛道 (Mild Mile)',
    description: '晴朗标准的 31 格赛道，只有少量基础提示格，全凭选手技能硬碰硬。',
    length: 30,
    secondCornerIndex: 20,
    spaces: buildSpaces(30, {
      7: { effect: 'star', label: '★ +1分' },
      13: { effect: 'arrow', arrowDelta: 2, label: '→ +2' },
      18: { effect: 'trip', label: '🪨 摔倒' },
      24: { effect: 'star', label: '★ +1分' },
    }),
  },
  wild: {
    id: 'wild',
    name: 'Wild Wilds',
    zhName: '狂野赛道 (Wild Wilds)',
    description: '充满箭头弹射、绊倒岩石与星星奖励的狂野 31 格赛道，领先者随时翻车！',
    length: 30,
    secondCornerIndex: 20,
    spaces: buildSpaces(30, {
      3: { effect: 'arrow', arrowDelta: 3, label: '→ +3' },
      5: { effect: 'star', label: '★ +1分' },
      8: { effect: 'trip', label: '🪨 摔倒' },
      11: { effect: 'arrow', arrowDelta: -2, label: '← -2' },
      14: { effect: 'star', label: '★ +1分' },
      16: { effect: 'arrow', arrowDelta: 4, label: '→ +4' },
      19: { effect: 'trip', label: '🪨 摔倒' },
      21: { effect: 'arrow', arrowDelta: -3, label: '← -3' },
      23: { effect: 'star', label: '★ +1分' },
      25: { effect: 'trip', label: '🪨 摔倒' },
      27: { effect: 'arrow', arrowDelta: -4, label: '← -4' },
      28: { effect: 'star', label: '★ +1分' },
    }),
  },
};

export const RACE_TRACK_SCHEDULE: TrackSide[] = ['mild', 'wild', 'mild', 'wild'];

export const RACE_CHIP_VALUES = {
  progressive: [
    { gold: 3, silver: 1 },
    { gold: 4, silver: 2 },
    { gold: 5, silver: 3 },
    { gold: 6, silver: 4 },
  ],
  flat: [
    { gold: 3, silver: 1 },
    { gold: 3, silver: 1 },
    { gold: 3, silver: 1 },
    { gold: 3, silver: 1 },
  ],
};
