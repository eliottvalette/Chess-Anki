import type { Chess, Square } from 'chess.js';
import type { CSSProperties } from 'react';

export const DEFAULT_LAST_MOVE_STYLE = {
  backgroundColor: 'rgba(214, 182, 109, 0.20)',
  boxShadow: 'inset 0 0 0 2px rgba(214, 182, 109, 0.45)',
} satisfies CSSProperties;

export function getLegalMoveSquareStyles(game: Chess, square: Square): Record<string, CSSProperties> {
  const styles: Record<string, CSSProperties> = {
    [square]: {
      boxShadow: 'inset 0 0 0 3px rgba(152, 184, 255, 0.9)',
      backgroundColor: 'rgba(152, 184, 255, 0.18)',
    },
  };

  for (const move of game.moves({ square, verbose: true })) {
    styles[move.to] = game.get(move.to)
      ? {
          boxShadow: 'inset 0 0 0 2px rgba(242, 243, 245, 0.34)',
          background:
            'radial-gradient(circle, rgba(152, 184, 255, 0.28) 0%, rgba(152, 184, 255, 0.08) 54%, transparent 56%)',
        }
      : {
          background:
            'radial-gradient(circle, rgba(242, 243, 245, 0.5) 0%, rgba(242, 243, 245, 0.32) 16%, transparent 18%)',
        };
  }

  return styles;
}
