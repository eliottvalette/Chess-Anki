export type LinesFeedback = {
  pending: boolean;
  correct: boolean;
  exact: boolean;
  expectedSan: string;
  expectedUci?: string;
  playedSan: string;
  playedUci: string;
  validationMode: 'strict_best' | 'within_eval_loss';
  evalLossCp?: number;
  maxEvalLossCp?: number;
  scoreSwingCp?: number;
};
