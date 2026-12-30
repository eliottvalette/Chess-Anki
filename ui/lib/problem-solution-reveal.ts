export type SolutionHintStage = 'none' | 'piece' | 'arrow' | 'opponent';

export type SolutionRevealAction =
  | { kind: 'piece' | 'arrow' | 'play'; move: string }
  | { kind: 'wait' }
  | { kind: 'complete' };

export function getSolutionRevealAction(
  solution: readonly string[],
  solutionIndex: number,
  stage: SolutionHintStage,
): SolutionRevealAction {
  if (!Number.isInteger(solutionIndex) || solutionIndex < 0 || solutionIndex > solution.length) {
    throw new Error('Solution reveal has an invalid move index.');
  }
  if (stage === 'opponent') return { kind: 'wait' };
  if (solutionIndex === solution.length) return { kind: 'complete' };
  const move = solution[solutionIndex];
  if (!move) throw new Error('Solution reveal has no move at the current index.');
  if (stage === 'none') return { kind: 'piece', move };
  if (stage === 'piece') return { kind: 'arrow', move };
  return { kind: 'play', move };
}
