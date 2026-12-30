import type { Chess, Square } from 'chess.js';
import type { CSSProperties } from 'react';

export const DEFAULT_LAST_MOVE_STYLE = {
  backgroundColor: 'color-mix(in srgb, var(--warning) 20%, transparent)',
  boxShadow: 'inset 0 0 0 2px color-mix(in srgb, var(--warning) 45%, transparent)',
} satisfies CSSProperties;

export function getLegalMoveSquareStyles(game: Chess, square: Square): Record<string, CSSProperties> {
  const styles: Record<string, CSSProperties> = {
    [square]: {
      boxShadow: 'inset 0 0 0 3px color-mix(in srgb, var(--accent) 90%, transparent)',
      backgroundColor: 'color-mix(in srgb, var(--accent) 18%, transparent)',
    },
  };

  for (const move of game.moves({ square, verbose: true })) {
    styles[move.to] = game.get(move.to)
      ? {
          boxShadow: 'inset 0 0 0 2px rgba(242, 243, 245, 0.34)',
          background:
            'radial-gradient(circle, color-mix(in srgb, var(--accent) 28%, transparent) 0%, color-mix(in srgb, var(--accent) 8%, transparent) 54%, transparent 56%)',
        }
      : {
          background:
            'radial-gradient(circle, rgba(242, 243, 245, 0.5) 0%, rgba(242, 243, 245, 0.32) 16%, transparent 18%)',
        };
  }

  return styles;
}
