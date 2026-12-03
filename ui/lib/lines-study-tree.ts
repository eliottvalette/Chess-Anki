import { Chess } from 'chess.js';
import type { AnalysisResult } from './analysis-types.ts';
import { applyStoredMoveFromUci, classifyTimelineMoves } from './chess-analysis-client.ts';
import {
  countReviewDueNodes,
  normalizeOpeningFen,
  type OpeningSide,
  type OpeningTreeDetail,
  type OpeningTreeEdge,
  type OpeningTreeNode,
  resolveAcceptedTrainMoveUcis,
  resolveCanonicalRootNode,
  shortHash,
} from './opening-tree.ts';

const STUDY_ANALYSIS_BATCH_SIZE = 2;

export async function buildLinesStudyTree(
  tree: OpeningTreeDetail,
  trainSide: OpeningSide,
  analyze: (position: { fen: string; moves: string[] }) => Promise<AnalysisResult>,
  signal: AbortSignal,
  previousStudy?: OpeningTreeDetail,
): Promise<OpeningTreeDetail> {
  signal.throwIfAborted();
  const root = resolveCanonicalRootNode(tree);
  if (!root || root.fenKey !== tree.rootFenKey) {
    throw new Error('The selected opening has no study root.');
  }

  const rootMoves = tree.rootUci;
  const rootGame = new Chess();
  for (const uci of rootMoves) {
    rootGame.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  }
  if (normalizeOpeningFen(rootGame.fen()) !== root.fenKey) {
    throw new Error('The move history does not reach the selected study root.');
  }

  type Position = { node: OpeningTreeNode; moves: string[] };
  const sourceNodes = new Map(tree.nodes.map((node) => [node.fenKey, node]));
  const compatibleStudy =
    previousStudy?.id === tree.id &&
    previousStudy.rootFenKey === tree.rootFenKey &&
    previousStudy.studyTrainSide === trainSide
      ? previousStudy
      : undefined;
  const previousNodes = new Map(compatibleStudy?.nodes.map((node) => [node.fenKey, node]));
  const previousEdges = new Map<string, OpeningTreeEdge[]>();
  for (const edge of compatibleStudy?.edges ?? []) {
    const outgoing = previousEdges.get(edge.fromNodeId) ?? [];
    outgoing.push(edge);
    previousEdges.set(edge.fromNodeId, outgoing);
  }
  const recordedEdges = new Map<string, OpeningTreeEdge[]>();
  for (const edge of tree.edges) {
    const edges = recordedEdges.get(edge.fromNodeId) ?? [];
    edges.push(edge);
    recordedEdges.set(edge.fromNodeId, edges);
  }
  const positions = new Map<string, Position>();
  const edges: OpeningTreeEdge[] = [];
  const analysisByHistory = new Map<string, Promise<AnalysisResult>>();

  function addPosition(fen: string, ply: number, moves: string[]) {
    const fenKey = normalizeOpeningFen(fen);
    const existing = positions.get(fenKey);
    if (existing) return existing;
    const source = sourceNodes.get(fenKey);
    const previous = previousNodes.get(fenKey);
    const position: Position = {
      node: {
        id: `opening-node-${shortHash(`${tree.id}:${fenKey}`)}`,
        recentGames: 0,
        cardCount: 0,
        masteryScore: 0,
        seenCount: 0,
        correctCount: 0,
        missCount: 0,
        ...source,
        ...(previous && {
          masteryScore: previous.masteryScore,
          seenCount: previous.seenCount,
          correctCount: previous.correctCount,
          missCount: previous.missCount,
        }),
        fen,
        fenKey,
        ply,
        sideToMove: fen.split(' ')[1] === 'w' ? 'white' : 'black',
        bestUci: null,
        bestSan: null,
        evalCp: null,
      },
      moves,
    };
    positions.set(fenKey, position);
    return position;
  }

  function analyzePosition(fen: string, moves: string[]) {
    signal.throwIfAborted();
    const key = moves.join(' ');
    const request = analysisByHistory.get(key) ?? analyze({ fen, moves });
    analysisByHistory.set(key, request);
    return request;
  }

  async function studyContinuations({ node, moves }: Position) {
    const game = new Chess(node.fen);
    if (node.ply >= tree.targetDepth || game.isGameOver()) return [];
    const previous = previousNodes.get(node.fenKey);
    const preparedEdges = previous && previousEdges.get(previous.id);
    if (previous?.bestUci && preparedEdges?.some((edge) => edge.isEngineBest && edge.uci === previous.bestUci)) {
      node.evalCp = previous.evalCp;
      return preparedEdges.map((edge) => ({ uci: edge.uci, source: edge, isBest: edge.isEngineBest }));
    }
    const analysis = await analyzePosition(node.fen, moves);
    signal.throwIfAborted();
    const bestUci = analysis.bestMove;
    if (!bestUci || !analysis.whitePerspective) {
      throw new Error(`Stockfish returned no study move for ${node.fen}.`);
    }

    const sourceEdges = recordedEdges.get(node.id) ?? [];
    if (node.sideToMove === trainSide && node.seenCount > 0) {
      const oldBest = previousNodes.get(node.fenKey)?.bestUci ?? resolveAcceptedTrainMoveUcis(tree, node.id).primaryUci;
      if (oldBest !== bestUci) {
        node.masteryScore = 0;
        node.seenCount = 0;
        node.correctCount = 0;
        node.missCount = 0;
      }
    }
    const bestEdge = sourceEdges.find((edge) => edge.uci === bestUci);
    const continuations = [{ uci: bestUci, source: bestEdge, isBest: true }];
    if (node.sideToMove !== trainSide && (!tree.sampleTrainSide || tree.sampleTrainSide === trainSide)) {
      for (const edge of sourceEdges) {
        if (edge.uci === bestUci || edge.recentCount === 0) continue;
        const { nextFen, stored } = applyStoredMoveFromUci(node.fen, edge.uci);
        const after = await analyzePosition(nextFen, [...moves, edge.uci]);
        if (!after.whitePerspective) {
          throw new Error(`Stockfish returned no evaluation after ${stored.san} from ${node.fen}.`);
        }
        const [review] = classifyTimelineMoves([stored], [analysis], [after], node.fen);
        if (review?.category === 'mistake' || review?.category === 'miss' || review?.category === 'blunder') {
          continuations.push({ uci: edge.uci, source: edge, isBest: false });
        }
      }
    }
    node.evalCp = analysis.whitePerspective.type === 'cp' ? analysis.whitePerspective.value : null;
    return continuations;
  }

  const rootPly = rootMoves.length;
  const queue = [addPosition(rootGame.fen(), rootPly, rootMoves)];
  for (let start = 0; start < queue.length; ) {
    const batch = queue.slice(start, start + STUDY_ANALYSIS_BATCH_SIZE);
    start += batch.length;
    const continuations = await Promise.all(batch.map(studyContinuations));
    signal.throwIfAborted();

    for (const [index, { node, moves }] of batch.entries()) {
      for (const { uci, source, isBest } of continuations[index]) {
        const { nextFen, stored } = applyStoredMoveFromUci(node.fen, uci);
        const existing = positions.get(normalizeOpeningFen(nextFen));
        if (existing && existing.node.ply <= node.ply) continue;

        const next = existing ?? addPosition(nextFen, node.ply + 1, [...moves, uci]);
        if (!existing) queue.push(next);
        edges.push({
          id: source?.id ?? `opening-edge-${shortHash(`${tree.id}:${node.id}:${uci}`)}`,
          fromNodeId: node.id,
          toNodeId: next.node.id,
          uci,
          san: stored.san,
          moveBy: node.sideToMove,
          source: source?.source ?? 'engine_best',
          recentCount: source?.recentCount ?? 0,
          cardCount: source?.cardCount ?? 0,
          mastersGames: source?.mastersGames ?? 0,
          priority: isBest ? 40 : (source?.priority ?? 0),
          isEngineBest: isBest,
        });
        if (isBest) {
          node.bestUci = uci;
          node.bestSan = stored.san;
        }
      }
    }
  }

  const nodes = [...positions.values()].map(({ node }) => node);
  const study = { ...tree, rootPly, nodes, edges, nodeCount: nodes.length, studyTrainSide: trainSide };
  return { ...study, dueCount: countReviewDueNodes(study, trainSide) };
}
