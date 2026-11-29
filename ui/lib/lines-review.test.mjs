import assert from 'node:assert/strict';
import test from 'node:test';

import {
  appendStoredMoveFromUci,
  buildStoredMovesFromUciList,
  restoreGameFromHistory,
} from './chess-analysis-client.ts';
import { buildLinesStudyDebugSnapshot } from './lines-debug-snapshot.ts';
import {
  appendLinesStudySessionEntry,
  createLinesStudySessionLog,
  formatLinesStudySessionLog,
} from './lines-study-session-log.ts';
import {
  buildOpeningDrillExpected,
  buildReviewQueue,
  canAnswerOpeningPrompt,
  classifyLinesMove,
  countReviewDueNodes,
  findDrillStepAtPosition,
  findPathToNode,
  hasRemainingLearnBranches,
  isLearnBranchEdgeCompleted,
  isTrainableReviewNode,
  LINES_REVIEW_DUE_MASTERY_THRESHOLD,
  pickLearnBranch,
  replayToNodeUcis,
  resolveReviewAdvance,
} from './opening-tree.ts';

function buildItalianReviewTree() {
  return {
    rootSan: ['e4', 'e5', 'Nf3', 'Nc6'],
    rootUci: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
    rootPly: 4,
    rootFenKey: 'italian-root',
    targetDepth: 22,
    nodes: [
      {
        id: 'italian-root',
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 4',
        fenKey: 'italian-root',
        ply: 4,
        sideToMove: 'white',
        bestUci: 'f1c4',
        bestSan: 'Bc4',
        evalCp: 20,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 85,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'after-bc4',
        fen: 'r1bqkbnr/pppp1ppp/2n5/2B1p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 4',
        fenKey: 'after-bc4',
        ply: 5,
        sideToMove: 'black',
        bestUci: 'g8f6',
        bestSan: 'Nf6',
        evalCp: 18,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 85,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'weak-d3',
        fen: 'r1bqkb1r/pppp1ppp/2n2n2/2b1p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 4 5',
        fenKey: 'weak-d3',
        ply: 6,
        sideToMove: 'white',
        bestUci: 'd2d3',
        bestSan: 'd3',
        evalCp: 22,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 25,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'after-d3',
        fen: 'r1bqkb1r/pppp1ppp/2n2n2/2b1p3/4P3/3P1N2/PPP2PPP/RNBQKB1R b KQkq - 0 5',
        fenKey: 'after-d3',
        ply: 7,
        sideToMove: 'black',
        bestUci: 'f8e7',
        bestSan: 'Be7',
        evalCp: 20,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 85,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'weak-castles',
        fen: 'r1bqk2r/ppppbppp/2n2n2/2b1p3/4P3/3P1N2/PPP2PPP/RNBQKB1R w KQkq - 2 6',
        fenKey: 'weak-castles',
        ply: 8,
        sideToMove: 'white',
        bestUci: 'e1g1',
        bestSan: 'O-O',
        evalCp: 21,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 55,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'mastered-node',
        fen: 'r1bqk2r/ppppbppp/2n2n2/2b1p3/4P3/3P1N2/PPP2PPP/RNBQKB1R w KQkq - 2 6',
        fenKey: 'mastered-node',
        ply: 10,
        sideToMove: 'white',
        bestUci: 'c2c3',
        bestSan: 'c3',
        evalCp: 19,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 92,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'terminal-weak',
        fen: 'r1bqkb1r/pppp1ppp/2n2n2/2b1p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 4 5',
        fenKey: 'terminal-weak',
        ply: 6,
        sideToMove: 'white',
        bestUci: null,
        bestSan: null,
        evalCp: 0,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 5,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
    ],
    edges: [
      {
        id: 'edge-bc4',
        fromNodeId: 'italian-root',
        toNodeId: 'after-bc4',
        uci: 'f1c4',
        san: 'Bc4',
        moveBy: 'white',
        source: 'engine_best',
        recentCount: 5,
        cardCount: 0,
        mastersGames: 0,
        priority: 10,
        isEngineBest: true,
      },
      {
        id: 'edge-nf6',
        fromNodeId: 'after-bc4',
        toNodeId: 'weak-d3',
        uci: 'g8f6',
        san: 'Nf6',
        moveBy: 'black',
        source: 'lichess_masters',
        recentCount: 8,
        cardCount: 0,
        mastersGames: 100,
        priority: 8,
        isEngineBest: false,
      },
      {
        id: 'edge-d3',
        fromNodeId: 'weak-d3',
        toNodeId: 'after-d3',
        uci: 'd2d3',
        san: 'd3',
        moveBy: 'white',
        source: 'engine_best',
        recentCount: 2,
        cardCount: 0,
        mastersGames: 0,
        priority: 10,
        isEngineBest: true,
      },
      {
        id: 'edge-be7',
        fromNodeId: 'after-d3',
        toNodeId: 'weak-castles',
        uci: 'f8e7',
        san: 'Be7',
        moveBy: 'black',
        source: 'recent_game',
        recentCount: 1,
        cardCount: 0,
        mastersGames: 0,
        priority: 5,
        isEngineBest: false,
      },
      {
        id: 'edge-oo',
        fromNodeId: 'weak-castles',
        toNodeId: 'mastered-node',
        uci: 'e1g1',
        san: 'O-O',
        moveBy: 'white',
        source: 'engine_best',
        recentCount: 4,
        cardCount: 0,
        mastersGames: 0,
        priority: 10,
        isEngineBest: true,
      },
    ],
  };
}

function buildReviewDrillPath(tree, nodeId, trainSide) {
  const path = findPathToNode(tree, nodeId);

  return path.map((step) => ({
    ...step,
    isTrainTurn: tree.nodes.find((node) => node.id === step.nodeId)?.sideToMove === trainSide,
    trainSide,
  }));
}

test('buildReviewQueue keeps only train-side weak trainable nodes sorted by mastery', () => {
  const tree = buildItalianReviewTree();

  assert.deepEqual(buildReviewQueue(tree, 'white'), ['weak-d3', 'weak-castles']);
  assert.equal(countReviewDueNodes(tree, 'white'), 2);
  assert.equal(isTrainableReviewNode(tree, 'weak-d3'), true);
  assert.equal(isTrainableReviewNode(tree, 'terminal-weak'), false);
  assert.equal(isTrainableReviewNode(tree, 'mastered-node'), true);
});

test('buildReviewQueue excludes nodes at or above review mastery threshold', () => {
  const tree = buildItalianReviewTree();

  assert.ok(tree.nodes.find((node) => node.id === 'mastered-node').masteryScore >= LINES_REVIEW_DUE_MASTERY_THRESHOLD);
  assert.equal(buildReviewQueue(tree, 'white').includes('mastered-node'), false);
});

test('buildReviewQueue returns empty queue for train side with no due nodes', () => {
  const tree = buildItalianReviewTree();

  assert.deepEqual(buildReviewQueue(tree, 'black'), []);
});

test('replayToNodeUcis builds a legal path to each review card', () => {
  const tree = buildItalianReviewTree();
  const queue = buildReviewQueue(tree, 'white');

  for (const nodeId of queue) {
    const fullUcis = replayToNodeUcis(tree, nodeId);

    assert.doesNotThrow(() => {
      restoreGameFromHistory(buildStoredMovesFromUciList(null, fullUcis), null, fullUcis.length);
    });
  }

  const firstCardUcis = replayToNodeUcis(tree, queue[0]);
  const secondCardUcis = replayToNodeUcis(tree, queue[1]);

  assert.equal(firstCardUcis.length, 6);
  assert.equal(secondCardUcis.length, 8);
  assert.notDeepEqual(firstCardUcis, secondCardUcis);
});

test('review drill expected move is available on due nodes only', () => {
  const tree = buildItalianReviewTree();

  assert.deepEqual(buildOpeningDrillExpected(tree, 'weak-d3'), {
    nodeId: 'weak-d3',
    uci: 'd2d3',
    san: 'd3',
    acceptedUcis: ['d2d3'],
  });
  assert.equal(buildOpeningDrillExpected(tree, 'terminal-weak'), null);
});

test('classifyLinesMove grades review answers as best or miss', () => {
  const tree = buildItalianReviewTree();
  const expected = buildOpeningDrillExpected(tree, 'weak-d3');

  assert.equal(
    classifyLinesMove(tree, 'weak-d3', 'd2d3', {
      primaryUci: expected.uci,
      acceptedUcis: expected.acceptedUcis,
    }).category,
    'best',
  );
  assert.equal(
    classifyLinesMove(tree, 'weak-d3', 'f1b5', {
      primaryUci: expected.uci,
      acceptedUcis: expected.acceptedUcis,
    }).category,
    'miss',
  );
});

test('resolveReviewAdvance walks the queue then completes', () => {
  const queue = ['weak-d3', 'weak-castles', 'extra'];

  assert.deepEqual(resolveReviewAdvance(queue, 0), {
    kind: 'next',
    nextIndex: 1,
    nextNodeId: 'weak-castles',
  });
  assert.deepEqual(resolveReviewAdvance(queue, 1), {
    kind: 'next',
    nextIndex: 2,
    nextNodeId: 'extra',
  });
  assert.deepEqual(resolveReviewAdvance(queue, 2), { kind: 'complete' });
});

test('review session simulation advances through cards after correct answers', () => {
  const tree = buildItalianReviewTree();
  const trainSide = 'white';
  const queue = buildReviewQueue(tree, trainSide);
  let reviewIndex = 0;

  while (reviewIndex < queue.length) {
    const nodeId = queue[reviewIndex];
    const fullUcis = replayToNodeUcis(tree, nodeId);
    const moveHistory = buildStoredMovesFromUciList(null, fullUcis);
    const board = restoreGameFromHistory(moveHistory, null, moveHistory.length);
    const expected = buildOpeningDrillExpected(tree, nodeId);

    assert.notEqual(expected, null);

    const played = appendStoredMoveFromUci(moveHistory, board.fen(), expected.uci);
    const classified = classifyLinesMove(tree, nodeId, expected.uci, {
      primaryUci: expected.uci,
      acceptedUcis: expected.acceptedUcis,
    });

    assert.equal(classified.category, 'best');
    assert.doesNotThrow(() => {
      restoreGameFromHistory(played.moveHistory, null, played.moveHistory.length);
    });

    const advance = resolveReviewAdvance(queue, reviewIndex);

    if (advance.kind === 'complete') {
      break;
    }

    reviewIndex = advance.nextIndex;
    assert.equal(advance.nextNodeId, queue[reviewIndex]);
  }

  assert.equal(reviewIndex, queue.length - 1);
});

test('review study undo keeps full history so redo stays legal', () => {
  const tree = buildItalianReviewTree();
  const nodeId = buildReviewQueue(tree, 'white')[0];
  const fullUcis = replayToNodeUcis(tree, nodeId);
  let moveHistory = buildStoredMovesFromUciList(null, fullUcis);
  let historyIndex = moveHistory.length;

  const board = restoreGameFromHistory(moveHistory, null, historyIndex);
  const trainMove = appendStoredMoveFromUci(moveHistory, board.fen(), 'd2d3');
  moveHistory = trainMove.moveHistory;
  historyIndex = moveHistory.length;

  const undoTarget = historyIndex - 1;
  const undoneBoard = restoreGameFromHistory(moveHistory, null, undoTarget);

  assert.equal(undoneBoard.turn(), 'w');
  assert.equal(moveHistory.length, fullUcis.length + 1);
  assert.equal(historyIndex, fullUcis.length + 1);

  const redoBoard = restoreGameFromHistory(moveHistory, null, historyIndex);

  assert.equal(redoBoard.fen(), trainMove.nextFen);
});

test('navigation finds the review step by board position across different move clocks', () => {
  const tree = buildItalianReviewTree();
  const path = buildReviewDrillPath(tree, 'weak-castles', 'white');
  for (const [index, step] of path.entries()) {
    const fen = step.fen.split(' ').slice(0, 4).join(' ') + ' 0 30';
    assert.equal(findDrillStepAtPosition(path, fen), index);
  }
});

test('undo restores the black prompt and replaying a miss leaves the drill path', () => {
  const start = 'rnbqk2r/ppp1bppp/4pn2/3p2B1/2PP4/2N1P3/PP3PPP/R2QKBNR b KQkq - 0 5';
  const history = buildStoredMovesFromUciList(start, ['h7h6', 'g5h4']);
  const step = { nodeId: 'castle', fen: start, isTrainTurn: true };
  const path = [step];
  const expected = { nodeId: 'castle', uci: 'e8g8', acceptedUcis: ['e8g8'] };
  for (const index of [1, 0, 1, 2]) {
    const fen = restoreGameFromHistory(history, start, index).fen();
    assert.equal(findDrillStepAtPosition(path, fen), index === 0 ? 0 : -1);
    assert.equal(canAnswerOpeningPrompt(fen, 'black', step, 'castle', expected), index === 0);
  }
  assert.equal(canAnswerOpeningPrompt(start, 'black', step, 'castle', null), false);
  assert.equal(canAnswerOpeningPrompt(start, 'black', step, 'other', expected), false);
});

function buildOpponentForkLearnTree() {
  return {
    rootSan: ['e4', 'e5', 'Nf3', 'Nc6'],
    rootPly: 4,
    rootFenKey: 'root',
    targetDepth: 22,
    nodes: [
      {
        id: 'root-node',
        fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
        fenKey: 'root',
        ply: 4,
        sideToMove: 'white',
        bestUci: 'd2d4',
        bestSan: 'd4',
        evalCp: 20,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 50,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'after-d4',
        fen: 'rnbqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq - 0 3',
        fenKey: 'after-d4',
        ply: 5,
        sideToMove: 'black',
        bestUci: null,
        bestSan: null,
        evalCp: 18,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 0,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'after-nf6',
        fen: 'fen-nf6',
        fenKey: 'after-nf6',
        ply: 6,
        sideToMove: 'white',
        bestUci: 'd4d5',
        bestSan: 'd5',
        evalCp: 20,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 10,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
      {
        id: 'after-be7',
        fen: 'fen-be7',
        fenKey: 'after-be7',
        ply: 6,
        sideToMove: 'white',
        bestUci: 'd4d5',
        bestSan: 'd5',
        evalCp: 20,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 20,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
      },
    ],
    edges: [
      {
        id: 'edge-d4',
        fromNodeId: 'root-node',
        toNodeId: 'after-d4',
        uci: 'd2d4',
        san: 'd4',
        moveBy: 'white',
        source: 'lichess_masters',
        recentCount: 10,
        cardCount: 0,
        mastersGames: 40,
        priority: 8,
        isEngineBest: true,
      },
      {
        id: 'edge-bc4',
        fromNodeId: 'root-node',
        toNodeId: 'after-be7',
        uci: 'f1c4',
        san: 'Bc4',
        moveBy: 'white',
        source: 'lichess_masters',
        recentCount: 1,
        cardCount: 0,
        mastersGames: 5,
        priority: 8,
        isEngineBest: false,
      },
      {
        id: 'edge-nf6',
        fromNodeId: 'after-d4',
        toNodeId: 'after-nf6',
        uci: 'g8f6',
        san: 'Nf6',
        moveBy: 'black',
        source: 'lichess_masters',
        recentCount: 8,
        cardCount: 0,
        mastersGames: 30,
        priority: 8,
        isEngineBest: false,
      },
      {
        id: 'edge-be7',
        fromNodeId: 'after-d4',
        toNodeId: 'after-be7',
        uci: 'f8e7',
        san: 'Be7',
        moveBy: 'black',
        source: 'lichess_masters',
        recentCount: 3,
        cardCount: 0,
        mastersGames: 10,
        priority: 8,
        isEngineBest: false,
      },
    ],
  };
}

test('pickLearnBranch excludes completed opponent branches by uci even with a different edge id', () => {
  const tree = buildOpponentForkLearnTree();

  const first = pickLearnBranch(tree, 'white', []);
  const completed = [
    {
      forkNodeId: 'after-d4',
      edgeId: 'duplicate-id',
      edgeUci: first.branchEdgeUci,
    },
  ];

  assert.equal(isLearnBranchEdgeCompleted('after-d4', { id: 'edge-nf6', uci: first.branchEdgeUci }, completed), true);

  const second = pickLearnBranch(tree, 'white', completed);

  assert.notEqual(second.branchEdgeUci, first.branchEdgeUci);
  assert.equal(
    hasRemainingLearnBranches(tree, 'white', [
      ...completed,
      {
        forkNodeId: second.branchForkNodeId,
        edgeId: second.branchEdgeId,
        edgeUci: second.branchEdgeUci,
      },
    ]),
    false,
  );
});

test('buildLinesStudyDebugSnapshot summarizes learn and review context', () => {
  const tree = buildItalianReviewTree();
  const snapshot = buildLinesStudyDebugSnapshot({
    linesStudyMode: 'review',
    trainSide: 'white',
    tree,
    activeNodeId: 'weak-d3',
    openingDrillActive: true,
    openingDrillStatus: 'Correct.',
    openingDrillExpected: {
      nodeId: 'weak-d3',
      uci: 'd2d3',
      san: 'd3',
      acceptedUcis: ['d2d3'],
    },
    deckFeedback: {
      correct: true,
      exact: true,
      playedSan: 'd3',
      playedUci: 'd2d3',
      expectedSan: 'd3',
      expectedUci: 'd2d3',
      validationMode: 'strict_best',
      pending: false,
    },
    deckPlaybackBusy: false,
    linesLearnBranchComplete: false,
    completedLearnBranches: [],
    historyIndex: 6,
    moveHistory: [],
    initialFen: null,
    linesReviewQueue: ['weak-d3', 'weak-castles'],
    linesReviewIndex: 0,
    sessionTrainPlyCurrent: 0,
    sessionTrainPlyTotal: 0,
    learnMaxPly: 0,
    currentFen: 'test-fen',
  });

  assert.match(snapshot, /mode: review · train white/);
  assert.match(snapshot, /session log: \(none/);
  assert.match(snapshot, /review: card 1\/2/);
  assert.match(snapshot, /node: weak-d3/);
  assert.match(snapshot, /prompt: d3 \(d2d3\)/);
  assert.match(snapshot, /fen: test-fen/);
});

test('formatLinesStudySessionLog lists chronological training events', () => {
  let log = createLinesStudySessionLog('tree-1', 'learn', 'white');
  log = appendLinesStudySessionEntry(log, 'branch_picked', {
    trigger: 'initial',
    forkNodeId: 'fork-a',
    edgeUci: 'e2e4',
    remainingAtFork: 2,
    replayUcis: ['e7e5'],
  });
  log = appendLinesStudySessionEntry(log, 'train_move', {
    mode: 'learn',
    nodeId: 'node-1',
    uci: 'g1f3',
    san: 'Nf3',
    correct: true,
  });
  log = appendLinesStudySessionEntry(log, 'next_branch_clicked', {
    forkNodeId: 'fork-a',
    edgeUci: 'e2e4',
    completedCountBefore: 1,
  });

  const formatted = formatLinesStudySessionLog(log);

  assert.match(formatted, /session since training start/);
  assert.match(formatted, /mode: learn · train white/);
  assert.match(formatted, /branch_picked/);
  assert.match(formatted, /train_move/);
  assert.match(formatted, /next_branch_clicked/);
  assert.match(formatted, /replayUcis=\[e7e5\]/);
});
