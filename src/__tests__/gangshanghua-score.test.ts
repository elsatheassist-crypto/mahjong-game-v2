import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getSelfDrawnActions } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Regression test for issue #22: 槓上開花 (winning on the replacement
 * tile drawn after a kong) is defined as 1 tai in score.ts but no caller
 * ever passes it, so kong wins score as plain 自摸 only. The AI kong
 * path is the cheapest way to drive the full win → confirmReveal →
 * score chain; the derivation lives in confirmReveal, so this also
 * covers the human path once the score asserts pass.
 */

const kongTile = () => createTile(Suit.WAN, 7);

function createWall(): { tiles: Tile[]; position: number } {
  // tiles[0] is the drawn tile (4th WAN7, upgrades the peng to gang),
  // tiles[1] is the replacement that completes WAN1-2-3 three sets.
  return {
    tiles: [
      kongTile(),
      createTile(Suit.WAN, 3),
      ...Array.from({ length: 20 }, (_, i) => createTile(Suit.TONG, (i % 9) + 1)),
    ],
    position: 0,
  };
}

function createAIDrawState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];

  players[1] = {
    ...players[1],
    hand: [
      createTile(Suit.WAN, 1),
      createTile(Suit.WAN, 1),
      createTile(Suit.WAN, 1),
      createTile(Suit.WAN, 2),
      createTile(Suit.WAN, 2),
      createTile(Suit.WAN, 2),
      createTile(Suit.WAN, 3),
      createTile(Suit.WAN, 3),
      createTile(Suit.WAN, 5),
      createTile(Suit.WAN, 5),
      createTile(Suit.TIAO, 1),
      createTile(Suit.TIAO, 2),
      createTile(Suit.TIAO, 3),
    ],
    melds: [
      {
        type: 'peng' as const,
        tiles: [kongTile(), kongTile(), kongTile()],
        source: kongTile(),
      },
    ],
  };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 1,
    turnAction: 'draw',
    wall: createWall(),
    players,
  };
}

vi.mock('../ai', () => ({
  createAI: () => ({
    decideSelfDrawn: async (
      _player: unknown,
      availableActions: ReturnType<typeof getSelfDrawnActions>,
    ) => {
      const bugang = availableActions.find((a) => a.type === 'gang' && a.meld.source === 'self');
      expect(bugang).toBeDefined();
      return { action: 'meld', meldAction: bugang };
    },
  }),
}));

describe('槓上開花 scoring (issue #22)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('scores a win on the kong replacement tile with 自摸 and 槓上開花', async () => {
    useGameStore.setState({ state: createAIDrawState(), isAITurn: true });
    await useGameStore.getState().executeAITurn();

    expect(useGameStore.getState().state.winType).toBe('zimo');
    useGameStore.getState().confirmReveal();

    const breakdown = useGameStore.getState().state.winScoreBreakdown;
    expect(breakdown).toBeDefined();
    const names = breakdown!.details.map((d) => d.name);
    // 基本胡 1 + 自摸 1 + 槓上開花 1 = 3 (issue #10 adds the base tai).
    // A gang meld breaks 平胡 eligibility (win.ts requires all-chi
    // melds), so the hand classifies as standard and takes the base.
    expect(names).toContain('自摸');
    expect(names).toContain('槓上開花');
    expect(breakdown!.total).toBe(3);
  });

  it('scores 槓上開花 for a win on the replacement after a claimed kong (明槓)', () => {
    // Waiting phase: another player discarded the 4th WAN7. The human
    // claims the kong (playerGang) and the replacement WAN3 completes
    // the hand. playerGang now sets lastAction 'gang', which is the
    // only untested line of the derivation.
    const initialState = createInitialState();
    const players = [...initialState.players];
    const lastDiscard = kongTile();

    players[0] = {
      ...players[0],
      hand: [
        createTile(Suit.WAN, 1),
        createTile(Suit.WAN, 2),
        createTile(Suit.WAN, 4),
        createTile(Suit.WAN, 5),
        createTile(Suit.WAN, 6),
        createTile(Suit.TIAO, 1),
        createTile(Suit.TIAO, 2),
        createTile(Suit.TIAO, 3),
        createTile(Suit.TIAO, 4),
        createTile(Suit.TIAO, 5),
        createTile(Suit.TIAO, 6),
        createTile(Suit.TONG, 5),
        createTile(Suit.TONG, 5),
        createTile(Suit.WAN, 7),
        createTile(Suit.WAN, 7),
        createTile(Suit.WAN, 7),
      ],
      melds: [],
    };

    useGameStore.setState({
      state: {
        ...initialState,
        phase: GamePhase.PLAYING,
        currentPlayer: 0,
        turnAction: 'waiting',
        lastDiscard,
        lastDiscardPlayer: 1,
        discardSequence: [lastDiscard],
        wall: { tiles: [createTile(Suit.WAN, 3), ...Array.from({ length: 20 }, (_, i) => createTile(Suit.TONG, (i % 9) + 1))], position: 0 },
        players,
      },
    });

    useGameStore.getState().gangAction();
    expect(useGameStore.getState().state.lastAction).toBe('gang');

    useGameStore.getState().winAction();
    expect(useGameStore.getState().state.winType).toBe('zimo');

    useGameStore.getState().confirmReveal();
    const breakdown = useGameStore.getState().state.winScoreBreakdown!;
    const names = breakdown.details.map((d) => d.name);
    // Final 14 hand = WAN1-2-3 (replacement completes it), WAN4-5-6,
    // TIAO1-2-3, TIAO4-5-6, TONG5 pair + gang meld: all-sequence sets,
    // but a gang meld still breaks 平胡, so the hand is standard:
    // 基本胡 1 + 自摸 1 + 槓上開花 1 = 3 (issue #10 adds the base tai).
    expect(names).toContain('自摸');
    expect(names).toContain('槓上開花');
    expect(breakdown.total).toBe(3);
  });
});
