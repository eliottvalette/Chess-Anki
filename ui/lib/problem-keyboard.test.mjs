import assert from 'node:assert/strict';
import test from 'node:test';

import { getProblemKeyboardAction } from './problem-keyboard.ts';

const space = {
  code: 'Space',
  key: ' ',
  status: 'playing',
  isEditable: false,
  isInteractive: true,
  isBoardTarget: true,
  hasModifier: false,
  repeat: false,
};

test('Space on a focused puzzle piece cannot activate keyboard dragging during a problem', () => {
  for (const status of ['idle', 'loading', 'playing', 'opponent']) {
    assert.equal(getProblemKeyboardAction({ ...space, status }), 'prevent');
  }
});

test('Space advances a finished problem once, including when a board piece retains focus', () => {
  for (const status of ['incorrect', 'revealing', 'solved', 'failed']) {
    assert.equal(getProblemKeyboardAction({ ...space, status }), 'next');
    assert.equal(getProblemKeyboardAction({ ...space, status, repeat: true }), 'prevent');
  }
});

test('native controls and editable fields keep their own Space behavior', () => {
  assert.equal(getProblemKeyboardAction({ ...space, isBoardTarget: false }), 'ignore');
  assert.equal(getProblemKeyboardAction({ ...space, isEditable: true }), 'ignore');
  assert.equal(getProblemKeyboardAction({ ...space, hasModifier: true }), 'ignore');
});

test('ArrowLeft still retries an incorrect problem', () => {
  assert.equal(
    getProblemKeyboardAction({ ...space, code: 'ArrowLeft', key: 'ArrowLeft', status: 'incorrect' }),
    'redo',
  );
  assert.equal(getProblemKeyboardAction({ ...space, code: 'ArrowLeft', key: 'ArrowLeft' }), 'ignore');
});
