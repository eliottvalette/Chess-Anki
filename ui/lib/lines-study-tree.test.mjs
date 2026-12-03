import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLinesStudyTree } from './lines-study-tree.ts';
import { buildOpeningGraphForest, projectTreeFromFenKey } from './opening-graph.ts';
import { buildDrillPath, buildReviewQueue, normalizeOpeningFen, parseSanMoves } from './opening-tree.ts';

const SCOTCH = 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4'.split(' ');

function makeTree(trainSide, rootMoves, games, targetDepth) {
  const inputs = games.map((moves, index) => ({
    id: String(index),
    name: 'Scotch',
    trainSide,
    moves,
    source: 'recent_game',
  }));
  const { graphs } = buildOpeningGraphForest(inputs, { ownerProfileId: 'study-test', targetDepth });
  const root = parseSanMoves(rootMoves);
  const tree = projectTreeFromFenKey(graphs, normalizeOpeningFen(root.at(-1).fenAfter), new Map());
  assert.ok(tree);
  return { ...tree, rootUci: root.map((move) => move.uci), targetDepth: root.length + 1 };
}

function analysis(bestMove, value) {
  return { bestMove, whitePerspective: { type: 'cp', value }, lines: [] };
}

test('the Scotch drill replaces the previously taught Be3 with the Stockfish move even outside the sample', async () => {
  const rootMoves = [...SCOTCH, 'Nf6'];
  const raw = makeTree('white', rootMoves, [[...rootMoves, 'Be3', 'd5', 'Nxc6', 'bxc6', 'e5']], 14);
  const rawRoot = raw.nodes.find((node) => node.fenKey === raw.rootFenKey);
  rawRoot.masteryScore = 100;
  rawRoot.seenCount = 3;
  rawRoot.correctCount = 3;
  const study = await buildLinesStudyTree(
    { ...raw, targetDepth: raw.targetDepth + 1 },
    'white',
    async ({ moves }) => {
      if (moves.length === rootMoves.length) return analysis('d4c6', 40);
      assert.equal(moves.at(-1), 'd4c6');
      return analysis('b7c6', 40);
    },
    new AbortController().signal,
  );
  assert.deepEqual(
    study.edges.map(({ san }) => san),
    ['Nxc6', 'bxc6'],
  );
  const drill = buildDrillPath(study, { trainSide: 'white' });
  assert.equal(drill[0].bestSan, 'Nxc6');
  assert.equal(drill[2].edgeSanFromParent, 'bxc6');
  assert.deepEqual(buildReviewQueue(study, 'white'), [rawRoot.id]);
  assert.equal(study.nodes[0].masteryScore, 0);
  assert.equal(rawRoot.masteryScore, 100);
});

test('an opponent can play the engine move or a recorded error for either training color', async () => {
  for (const scenario of [
    {
      side: 'white',
      root: SCOTCH,
      best: ['Bc5', 'f8c5'],
      error: ['Nf6', 'g8f6', 320],
      other: ['Qf6', 'd8f6'],
    },
    {
      side: 'black',
      root: [...SCOTCH, 'Nf6'],
      best: ['Nxc6', 'd4c6'],
      error: ['Be3', 'c1e3', -320],
      other: ['Nc3', 'b1c3'],
    },
  ]) {
    const raw = makeTree(
      scenario.side,
      scenario.root,
      [
        [...scenario.root, scenario.error[0]],
        [...scenario.root, scenario.other[0]],
      ],
      14,
    );
    const study = await buildLinesStudyTree(
      raw,
      scenario.side,
      async ({ moves }) =>
        moves.length === scenario.root.length
          ? analysis(scenario.best[1], 0)
          : analysis(null, moves.at(-1) === scenario.error[1] ? scenario.error[2] : 0),
      new AbortController().signal,
    );
    assert.deepEqual(
      study.edges.map(({ san, isEngineBest, recentCount }) => [san, isEngineBest, recentCount]),
      [
        [scenario.best[0], true, 0],
        [scenario.error[0], false, 1],
      ],
    );
    assert.equal(study.rootPly, scenario.root.length);
  }
});

test('changing the study cap keeps the expected move of a single prepared line', async () => {
  const root = [...SCOTCH, 'Nf6'];
  const raw = makeTree('white', root, [[...root, 'Be3']], 14);
  const signal = new AbortController().signal;
  const short = await buildLinesStudyTree(raw, 'white', async () => analysis('d4c6', 40), signal);
  const long = await buildLinesStudyTree(
    { ...raw, targetDepth: raw.targetDepth + 1 },
    'white',
    async ({ moves }) => {
      assert.equal(moves.length, root.length + 1);
      return analysis('b7c6', 30);
    },
    signal,
    short,
  );
  const shortened = await buildLinesStudyTree(
    raw,
    'white',
    async () => assert.fail('Unexpected reanalysis'),
    signal,
    long,
  );
  for (const study of [short, long, shortened]) {
    assert.equal(buildDrillPath(study, { trainSide: 'white' })[0].bestSan, 'Nxc6');
  }
});
