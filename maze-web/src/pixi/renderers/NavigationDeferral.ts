/** Keeps the navigation layer as it was while a teleport connector is dragged (GitHub issue #1149): the labels stay in place
 *  and are drawn again once the drag ends. The first render always draws them. */
export class NavigationDeferral {
  private drawn = false;
  private deferred = false;

  /** Call once per render: true when the navigation layer must be left untouched. */
  begin(dragging: boolean): boolean {
    this.deferred = dragging && this.drawn;
    if (!this.deferred) this.drawn = true;
    return this.deferred;
  }

  /** The drag that made the last render skip the navigation layer has ended, so it needs a redraw. */
  released(dragging: boolean): boolean {
    return this.deferred && !dragging;
  }
}
