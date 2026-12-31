export interface ViewTransform {
  x: number;
  y: number;
  scale: number;
}

/** Keeps the view every card but Image Export shares while the export uses a view of its own, and hands it back on leaving the export.
 *
 *  The result does not depend on the order in which the store subscribers react to a card change: while the export is on (from
 *  `enterExport` or from the first viewport change seen under the export card) viewport changes are the export's own and are never
 *  recorded, and the flag drops only in `leaveExport`, which returns the view to restore. A stale change reported between the card
 *  change and `leaveExport` is therefore ignored, and one reported after it already carries the restored view. */
export class SharedViewKeeper {
  private shared: ViewTransform | null = null;
  private inExport = false;

  /** Reports every viewport change together with whether the export card is the open one at that moment. */
  onViewport(view: ViewTransform, exportCardOpen: boolean): void {
    if (exportCardOpen) this.inExport = true;
    else if (!this.inExport) this.shared = { ...view };
  }

  enterExport(): void {
    this.inExport = true;
  }

  /** The view to restore on leaving the export, `null` when no shared view was ever recorded. */
  leaveExport(): ViewTransform | null {
    this.inExport = false;
    return this.shared ? { ...this.shared } : null;
  }
}
