import { GameLogEvent } from '../core/gameLog';

const MELD_NAMES: Record<string, string> = {
  chi: '吃',
  peng: '碰',
  gang: '槓',
  angang: '暗槓',
};

/**
 * One readable, deterministic line per event. No timestamps, no
 * randomness — the same events always format to the same text.
 */
export function formatGameLog(events: GameLogEvent[]): string {
  return events.map((event, i) => `${i + 1}. ${formatEvent(event)}`).join('\n');
}

function formatEvent(event: GameLogEvent): string {
  switch (event.type) {
    case 'game-start':
      return `game-start (wall ${event.wallRemaining})`;
    case 'draw': {
      const source = event.source === 'wall' ? '' : `${event.source} `;
      return `P${event.player} draw ${event.tile} (${source}wall ${event.wallRemaining})`;
    }
    case 'flower':
      return `P${event.player} flower [${event.tiles.join(',')}]`;
    case 'discard':
      return `P${event.player} discard ${event.tile}`;
    case 'meld': {
      const from = event.from !== undefined ? ` from P${event.from}` : '';
      return `P${event.player} ${MELD_NAMES[event.meldType]} [${event.tiles.join(',')}]${from}`;
    }
    case 'pass':
      return `P${event.player} pass`;
    case 'win': {
      const from = event.discarder !== undefined ? ` from P${event.discarder}` : '';
      return `P${event.player} win ${event.winType}${from}`;
    }
    case 'score': {
      const details = event.details.map(d => `${d.name} ${d.tai}`).join(', ');
      return `P${event.player} score +${event.total}: ${details}`;
    }
    case 'draw-game':
      return `draw-game ${event.reason} (wall ${event.wallRemaining})`;
    case 'game-end':
      return `game-end winner=${event.winner === null ? 'null' : `P${event.winner}`}`;
  }
}
