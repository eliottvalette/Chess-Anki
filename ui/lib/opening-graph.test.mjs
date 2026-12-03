import assert from 'node:assert/strict';
import test from 'node:test';

import { maxFirstDeviationPly } from './opening-checkpoint.ts';

import {
  attachPrecomputedOpeningEvals,
  buildCatalogEntries,
  buildDynamicCatalogEntries,
  buildOpeningCheckpointStats,
  buildOpeningGraphForest,
  buildOpeningGraphId,
  buildOpeningNodeId,
  buildRecentDynamicBrowseSummaries,
  findDynamicCatalogEntry,
  findDynamicCatalogEntryById,
  hasOpeningGraphOutcomeCoverage,
  mergeOpeningGraphDraft,
  OPENING_CATALOG_PLY,
  projectCatalogSubgraph,
  projectCatalogToTreeDraft,
  projectTreeFromFenKey,
  resolveOpeningCatalogTreeIdsAtFenKey,
  resolveOpeningGraphScope,
} from './opening-graph.ts';
import {
  buildOpeningTrees,
  mergeOpeningTreeDelta,
  normalizeOpeningFen,
  parseSanMoves,
  resolveOpeningTreeRootPly,
} from './opening-tree.ts';
import { listNodesNeedingEnrichment } from './opening-tree-import.ts';

const FOUR_KNIGHTS = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6'];

test('engine enrichment includes every train-side node before the target depth', () => {
  const graph = {
    trainSide: 'black',
    targetDepth: 22,
    nodes: Array.from({ length: 320 }, (_, index) => ({
      id: `node-${index}`,
      ply: index % 22,
      sideToMove: index % 2 === 0 ? 'black' : 'white',
      recentGames: 0,
      cardCount: 0,
    })),
  };

  const selected = listNodesNeedingEnrichment(graph, 'backfill');

  assert.equal(selected.length, 160);
  assert.ok(selected.length > 120);
  assert.ok(selected.every((node) => node.sideToMove === 'black' && node.ply < graph.targetDepth));
});

test('resolveOpeningGraphScope routes white e4 games into e4 graph at startpos', () => {
  const parsed = parseSanMoves(FOUR_KNIGHTS);
  const scope = resolveOpeningGraphScope(
    { id: 'g1', name: 'Italian', trainSide: 'white', moves: FOUR_KNIGHTS, source: 'recent_game' },
    parsed,
  );

  assert.equal(scope?.library, 'e4');
  assert.equal(scope?.trainSide, 'white');
  assert.equal(scope?.startMoveIndex, 0);
});

test('buildOpeningGraphForest merges transpositions into one graph node id', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Italian',
        trainSide: 'white',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
        source: 'recent_game',
      },
      {
        id: 'g2',
        name: 'Italian alt',
        trainSide: 'white',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );

  assert.equal(forest.graphs.length, 1);
  const graph = forest.graphs[0];
  assert.ok(graph);
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  assert.equal(nodeIds.size, graph.nodes.length);
  assert.ok(graph.edges.some((edge) => edge.uci === 'f1c4'));
  assert.ok(graph.edges.some((edge) => edge.uci === 'f1b5'));
  assert.ok(forest.catalogs.length >= 1);
});

test('stable node ids are derived from profile library and fen key', () => {
  const nodeId = buildOpeningNodeId('profile-1', { trainSide: 'white', library: 'e4' }, 'fen-key');
  const graphId = buildOpeningGraphId('profile-1', { trainSide: 'white', library: 'e4' });

  assert.match(nodeId, /^opening-node-/);
  assert.match(graphId, /^opening-graph-/);
  assert.equal(buildOpeningNodeId('profile-1', { trainSide: 'white', library: 'e4' }, 'fen-key'), nodeId);
});

test('mergeOpeningGraphDraft appends new repertoire edges incrementally', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Italian',
        trainSide: 'white',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  assert.ok(graph);
  const beforeEdgeCount = graph.edges.length;
  const merged = mergeOpeningGraphDraft(
    graph,
    [
      {
        id: 'g2',
        name: 'Italian alt',
        trainSide: 'white',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12 },
  );

  assert.ok(merged.draft.edges.length >= beforeEdgeCount);
  assert.ok(merged.newEdgeIds.size > 0 || merged.draft.edges.length > beforeEdgeCount);
});

test('buildOpeningTrees exposes catalog projections compatible with drill path', () => {
  const trees = buildOpeningTrees(
    [
      {
        id: 'g1',
        name: 'Four Knights',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, rootPly: OPENING_CATALOG_PLY },
  );

  assert.equal(trees.length, 1);
  const tree = trees[0];
  assert.ok(tree);
  assert.ok(tree.nodes.length >= 2);
  assert.equal(tree.rootPly, OPENING_CATALOG_PLY);
});

test('mergeOpeningTreeDelta keeps catalog projection mergeable', () => {
  const existing = buildOpeningTrees(
    [
      {
        id: 'g1',
        name: 'Italian',
        trainSide: 'white',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, rootPly: 4 },
  )[0];
  assert.ok(existing);
  const merged = mergeOpeningTreeDelta(
    existing,
    [
      {
        id: 'g2',
        name: 'Italian alt',
        trainSide: 'white',
        moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, rootPly: 4 },
  );

  assert.ok(
    merged.newEdgeIds.size > 0 ||
      merged.draft.edges.some((edge) => edge.uci === 'f1b5') ||
      merged.draft.sourceCount >= existing.sourceCount,
  );
});

test('projectCatalogSubgraph re-roots drill tree at catalog entry', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Four Knights',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  const catalog = forest.catalogs[0];
  assert.ok(graph);
  assert.ok(catalog);
  const projected = projectCatalogSubgraph(graph, graph.nodes, graph.edges, catalog, new Map());

  assert.equal(projected.rootFenKey, catalog.fenKey);
  assert.equal(projected.rootPly, catalog.catalogPly);
  assert.ok(projected.nodes.every((node) => node.ply >= catalog.catalogPly));
});

test('catalog entries are precomputed at requested ply', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Four Knights',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  assert.ok(graph);
  const catalogs = buildCatalogEntries(
    graph,
    [
      {
        input: {
          id: 'g1',
          name: 'Four Knights',
          trainSide: 'white',
          moves: FOUR_KNIGHTS,
          source: 'recent_game',
        },
        parsed: parseSanMoves(FOUR_KNIGHTS),
      },
    ],
    { catalogPly: 4, catalogMinSources: 1 },
  );

  assert.ok(catalogs.every((entry) => entry.catalogPly === 4));
  assert.ok(catalogs.every((entry) => entry.displayUci.length === 4));
});

test('projectCatalogToTreeDraft keeps opening tree draft shape for legacy upsert helpers', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Four Knights',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  const catalog = forest.catalogs[0];
  assert.ok(graph);
  assert.ok(catalog);
  const draft = projectCatalogToTreeDraft(graph, catalog);

  assert.ok(draft.id);
  assert.ok(draft.nodes.length > 0);
  assert.ok(draft.edges.length > 0);
  assert.equal(draft.rootSan.length, 4);
});

test('resolveOpeningCatalogTreeIdsAtFenKey matches catalogs on ancestor positions before catalog ply', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Italian',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
      {
        id: 'g2',
        name: 'Sicilian',
        trainSide: 'white',
        moves: ['e4', 'c5', 'Nf3', 'd6'],
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  assert.ok(graph);

  const catalogs = forest.catalogs.map((catalog) => ({
    id: catalog.id,
    graphId: catalog.graphId,
    entryNodeId: catalog.entryNodeId,
    fenKey: catalog.fenKey,
  }));
  const nodes = graph.nodes.map((node) => ({
    id: node.id,
    graphId: graph.id,
    fenKey: node.fenKey,
  }));
  const edges = graph.edges.map((edge) => ({
    graphId: graph.id,
    fromNodeId: edge.fromNodeId,
    toNodeId: edge.toNodeId,
  }));
  const sicilianParsed = parseSanMoves(['e4', 'c5']);
  const afterSicilianFenKey = normalizeOpeningFen(sicilianParsed[1].fenAfter);
  const afterSicilianNode = graph.nodes.find((node) => node.fenKey === afterSicilianFenKey);

  assert.ok(afterSicilianNode);

  const treeIdsAtStart = resolveOpeningCatalogTreeIdsAtFenKey(
    graph.nodes.find((node) => node.ply === 0).fenKey,
    catalogs,
    nodes,
    edges,
  );
  assert.equal(treeIdsAtStart.length, catalogs.length);

  const treeIdsAfterSicilian = resolveOpeningCatalogTreeIdsAtFenKey(afterSicilianNode.fenKey, catalogs, nodes, edges);
  assert.equal(treeIdsAfterSicilian.length, 1);
});

test('resolveOpeningCatalogTreeIdsAtFenKey matches catalogs after catalog ply', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Italian',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  assert.ok(graph);

  const catalogs = forest.catalogs.map((catalog) => ({
    id: catalog.id,
    graphId: catalog.graphId,
    entryNodeId: catalog.entryNodeId,
    fenKey: catalog.fenKey,
  }));
  const nodes = graph.nodes.map((node) => ({
    id: node.id,
    graphId: graph.id,
    fenKey: node.fenKey,
  }));
  const edges = graph.edges.map((edge) => ({
    graphId: graph.id,
    fromNodeId: edge.fromNodeId,
    toNodeId: edge.toNodeId,
  }));
  const afterItalianParsed = parseSanMoves(FOUR_KNIGHTS);
  const afterBb5FenKey = normalizeOpeningFen(afterItalianParsed[4].fenAfter);

  const treeIdsAfterBb5 = resolveOpeningCatalogTreeIdsAtFenKey(afterBb5FenKey, catalogs, nodes, edges);
  assert.equal(treeIdsAfterBb5.length, 1);
  assert.equal(treeIdsAfterBb5[0], catalogs[0].id);
});

test('buildDynamicCatalogEntries groups unique prefixes at the requested browse ply', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Italian',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
      {
        id: 'g2',
        name: 'Sicilian',
        trainSide: 'white',
        moves: ['e4', 'c5', 'Nf3', 'd6'],
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  assert.ok(graph);

  const plyOneEntries = buildDynamicCatalogEntries(graph, 1);
  assert.equal(plyOneEntries.length, 1);
  assert.equal(plyOneEntries[0].name, 'e4');
  assert.deepEqual(plyOneEntries[0].displaySan, ['e4']);

  const plyTwoEntries = buildDynamicCatalogEntries(graph, 2);
  assert.equal(plyTwoEntries.length, 2);
  assert.deepEqual(plyTwoEntries.map((entry) => entry.displaySan.join(' ')).sort(), ['e4 c5', 'e4 e5']);
});

test('buildRecentDynamicBrowseSummaries aggregates matching white and black game prefixes', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'white-game',
        name: 'Italian',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
        outcome: 'win',
      },
      {
        id: 'black-game',
        name: 'Italian',
        trainSide: 'black',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
        outcome: 'loss',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );

  const summaries = buildRecentDynamicBrowseSummaries(forest.graphs, 4, new Map(), 2);

  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].name, 'e4 e5 Nf3 Nc6');
  assert.deepEqual(summaries[0].rootSan, ['e4', 'e5', 'Nf3', 'Nc6']);
  assert.equal(summaries[0].sourceCount, 2);
  assert.equal(summaries[0].linesWhite, 1);
  assert.equal(summaries[0].linesBlack, 1);
  assert.equal(summaries[0].winCount, 1);
  assert.equal(summaries[0].lossCount, 1);
  assert.equal(summaries[0].drawCount, 0);
  assert.equal(summaries[0].whiteWinCount, 1);
  assert.equal(summaries[0].whiteLossCount, 0);
  assert.equal(summaries[0].blackWinCount, 0);
  assert.equal(summaries[0].blackLossCount, 1);
  assert.equal(summaries[0].presencePercent, 100);

  const detailMatch =
    findDynamicCatalogEntry(forest.graphs, summaries[0].id, 4) ??
    findDynamicCatalogEntryById(forest.graphs, summaries[0].id);
  assert.ok(detailMatch);
});

test('buildRecentDynamicBrowseSummaries exposes the precomputed eval at the requested ply', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'white-game',
        name: 'Italian',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
        outcome: 'win',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  assert.ok(graph);
  const browseNode = graph.nodes.find((node) => node.ply === 4);
  assert.ok(browseNode);
  browseNode.evalCp = 37;

  const summaries = buildRecentDynamicBrowseSummaries(forest.graphs, 4, new Map(), 1);

  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].openingEvalCp, 37);
});

test('hasOpeningGraphOutcomeCoverage rejects legacy graphs without root outcomes', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'white-game',
        name: 'Italian',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
        outcome: 'win',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  assert.equal(hasOpeningGraphOutcomeCoverage(forest.graphs), true);

  const root = forest.graphs[0].nodes.find((node) => node.ply === 0);
  assert.ok(root);
  root.winCount = 0;
  root.lossCount = 0;
  root.drawCount = 0;

  assert.equal(hasOpeningGraphOutcomeCoverage(forest.graphs), false);
});

test('attachPrecomputedOpeningEvals keeps fallback win rates and restores persisted evals', () => {
  const summaries = [
    {
      id: 'dynamic-line',
      name: 'Italian',
      library: 'e4',
      rootFenKey: 'shared-fen',
      rootPly: 4,
      rootSan: ['e4', 'e5', 'Nf3', 'Nc6'],
      rootUci: ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
      sourceCount: 2,
      targetDepth: 22,
      nodeCount: 3,
      dueCount: 0,
      masteryScore: 0,
      winCount: 1,
      lossCount: 1,
      drawCount: 0,
    },
  ];
  const graphs = [{ nodes: [{ fenKey: 'shared-fen', evalCp: 42 }] }];

  const decorated = attachPrecomputedOpeningEvals(summaries, graphs);

  assert.equal(decorated[0].winCount, 1);
  assert.equal(decorated[0].lossCount, 1);
  assert.equal(decorated[0].openingEvalCp, 42);
});

test('projectTreeFromFenKey projects the continuation tree from a played position', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Italian',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  assert.ok(graph);
  const afterItalianParsed = parseSanMoves(FOUR_KNIGHTS);
  const afterBb5FenKey = normalizeOpeningFen(afterItalianParsed[4].fenAfter);
  const projected = projectTreeFromFenKey([graph], afterBb5FenKey, new Map());

  assert.ok(projected);
  assert.equal(projected.rootSan.join(' '), 'e4 e5 Nf3 Nc6 Bb5');
  assert.ok(projected.nodes.some((node) => node.ply > projected.rootPly));
});

test('buildDynamicCatalogEntries skips nodes that are not reachable from the graph root', () => {
  const forest = buildOpeningGraphForest(
    [
      {
        id: 'g1',
        name: 'Italian',
        trainSide: 'white',
        moves: FOUR_KNIGHTS,
        source: 'recent_game',
      },
    ],
    { ownerProfileId: 'profile-1', targetDepth: 12, catalogPly: 4 },
  );
  const graph = forest.graphs[0];
  assert.ok(graph);

  const orphanNode = {
    ...graph.nodes[graph.nodes.length - 1],
    id: 'opening-node-orphan',
    ply: 2,
    fenKey: 'orphan-fen-key',
    recentGames: 9,
    cardCount: 0,
  };
  const graphWithOrphan = {
    ...graph,
    nodes: [...graph.nodes, orphanNode],
  };

  const entries = buildDynamicCatalogEntries(graphWithOrphan, 2);
  assert.ok(entries.every((entry) => entry.entryNodeId !== orphanNode.id));
  assert.ok(entries.length > 0);
});

test('resolveOpeningTreeRootPly clamps forced plies to the requested value below catalog ply', () => {
  assert.equal(resolveOpeningTreeRootPly({ rootPly: 4, rootSan: ['e4', 'e5', 'Nf3', 'Nc6'] }, 3), 3);
  assert.equal(resolveOpeningTreeRootPly({ rootPly: 4, rootSan: ['e4', 'e5', 'Nf3', 'Nc6'] }, 4), 4);
  assert.equal(resolveOpeningTreeRootPly({ rootPly: 4, rootSan: ['e4', 'e5', 'Nf3', 'Nc6'] }, 6), 4);
});

test('opening checkpoint weights actual games at ply 20 from the training side', () => {
  const moves = 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7'.split(' ');
  const white = { id: 'white', name: 'White', trainSide: 'white', moves, source: 'recent_game', count: 3 };
  const black = { ...white, id: 'black', trainSide: 'black', count: 2 };
  const unevaluated = { ...white, id: 'missing', count: 1, moves: [...moves.slice(0, 19), 'Nc6'] };
  const short = { ...white, id: 'short', moves: moves.slice(0, 19), count: 10 };
  const card = { ...white, id: 'card', source: 'card', count: 10 };
  const games = [white, black, unevaluated, short, card];
  const { graphs } = buildOpeningGraphForest(games, { ownerProfileId: 'profile', targetDepth: 22 });
  const whiteGraph = graphs.find((graph) => graph.trainSide === 'white');
  const checkpoint = whiteGraph.nodes.find((node) => node.ply === 20 && node.recentGames === 3);
  checkpoint.evalCp = 42;
  const stats = buildOpeningCheckpointStats(games, graphs, 2);
  assert.deepEqual(stats.playedByRoot.get('e2e4 e7e5'), { white: 14, black: 2 });
  assert.deepEqual(stats.totalGamesBySide, { white: 14, black: 2 });
  assert.deepEqual(stats.countsByRoot.get('e2e4 e7e5'), {
    white: { eligible: 4, evaluated: 3, positive: 3, negative: 0 },
    black: { eligible: 2, evaluated: 2, positive: 0, negative: 2 },
  });

  const missingMoves = parseSanMoves(unevaluated.moves);
  assert.deepEqual(stats.missingPositions, [
    {
      fen: missingMoves[19].fenAfter,
      moves: missingMoves.map((move) => move.uci),
      gamesByRoot: { 'e2e4 e7e5': { white: 1, black: 0 } },
    },
  ]);

  const publicStats = buildOpeningCheckpointStats(games, [], 2);
  assert.equal(publicStats.missingPositions.length, 2);
  assert.deepEqual(publicStats.missingPositions[0].gamesByRoot, { 'e2e4 e7e5': { white: 3, black: 2 } });
});

test('Max ply measures the first deviation after the preset in absolute plies', async () => {
  const preset = 'e4 e5 Nf3 Nc6 Bc4'.split(' ');
  const histories = [preset, [...preset, 'd6'], [...preset, 'Bc5', 'd3', 'a6']];
  const evaluated = [];
  const maximum = await maxFirstDeviationPly(
    histories,
    'black',
    preset.length,
    async (_, moves) => {
      evaluated.push(moves.length + 1);
      return moves.length === 5 ? 'f8c5' : 'g8f6';
    },
    () => true,
  );
  assert.deepEqual(evaluated, [6, 6, 8]);
  assert.equal(maximum, 8);
});
