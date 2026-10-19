// Reserve the overflow trigger even when every primary section fits: it also
// contains the less frequently used sections. Widths include each item's padding.
export function visibleNavCount(available: number, widths: number[], moreWidth: number, gap: number): number {
  let used = moreWidth;
  let count = 0;
  for (const width of widths) {
    if (used + gap + width > available) break;
    used += gap + width;
    count++;
  }
  return count;
}
