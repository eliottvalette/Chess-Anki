import assert from 'node:assert/strict';
import test from 'node:test';
import { getAnalysisBoardSize } from './board-size.ts';

test('Review and Lines board fills the available desktop height', () => {
  assert.equal(
    getAnalysisBoardSize({
      containerWidth: 1050,
      containerHeight: 850,
      containerTop: 18,
      viewportWidth: 1600,
      viewportHeight: 900,
    }),
    700,
  );
});

test('a transient zero-height container uses visible viewport space', () => {
  assert.equal(
    getAnalysisBoardSize({
      containerWidth: 1050,
      containerHeight: 0,
      containerTop: 18,
      viewportWidth: 1600,
      viewportHeight: 900,
    }),
    692,
  );
});

test('the narrow layout uses viewport height instead of its content-driven height', () => {
  assert.equal(
    getAnalysisBoardSize({
      containerWidth: 390,
      containerHeight: 280,
      containerTop: 18,
      viewportWidth: 390,
      viewportHeight: 780,
    }),
    362,
  );
});

test('an unmeasured or invisible container does not collapse the board', () => {
  assert.equal(
    getAnalysisBoardSize({
      containerWidth: 0,
      containerHeight: 0,
      containerTop: 18,
      viewportWidth: 1600,
      viewportHeight: 900,
    }),
    null,
  );
});
