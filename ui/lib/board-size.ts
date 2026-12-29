export function getAnalysisBoardSize({
  containerWidth,
  containerHeight,
  containerTop,
  viewportWidth,
  viewportHeight,
}: {
  containerWidth: number;
  containerHeight: number;
  containerTop: number;
  viewportWidth: number;
  viewportHeight: number;
}): number | null {
  if (containerWidth <= 0 || viewportWidth <= 0 || viewportHeight <= 0) return null;

  const narrow = viewportWidth <= 980;
  const availableWidth = containerWidth - (narrow ? 28 : 150);
  const viewportSpace = viewportHeight - Math.max(0, containerTop);
  const availableHeight = narrow || containerHeight < 300 ? viewportSpace - 190 : containerHeight - 150;
  const size = Math.floor(Math.min(availableWidth, availableHeight));

  return size > 0 ? size : null;
}
