export type ProblemStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'opponent'
  | 'incorrect'
  | 'revealing'
  | 'solved'
  | 'failed';

export type ProblemKeyboardAction = 'ignore' | 'prevent' | 'redo' | 'next';

export function getProblemKeyboardAction({
  code,
  key,
  status,
  isEditable,
  isInteractive,
  isBoardTarget,
  hasModifier,
  repeat,
}: {
  code: string;
  key: string;
  status: ProblemStatus;
  isEditable: boolean;
  isInteractive: boolean;
  isBoardTarget: boolean;
  hasModifier: boolean;
  repeat: boolean;
}): ProblemKeyboardAction {
  if (hasModifier || isEditable) return 'ignore';
  if (key === 'ArrowLeft' && status === 'incorrect') return 'redo';
  if (code !== 'Space' || (isInteractive && !isBoardTarget)) return 'ignore';
  if (!repeat && (status === 'incorrect' || status === 'revealing' || status === 'solved' || status === 'failed'))
    return 'next';
  return 'prevent';
}
