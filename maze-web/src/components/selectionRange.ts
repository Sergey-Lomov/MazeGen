import type { SelectionModifiers } from "./SelectableList";

export interface MultiSelection {
  ids: string[];
  /** The last plain or toggled item: where a Shift range starts and the arrow keys move from. */
  anchor: string;
}

/** File-manager selection: a plain click selects only the clicked item, Ctrl / Cmd toggles it, Shift selects every
 *  item from the anchor to the clicked one (in `order`; a Ctrl+Shift range adds to the selection). The result keeps `order`. */
export function nextSelection(order: readonly string[], current: MultiSelection, id: string, modifiers: SelectionModifiers): MultiSelection {
  const inOrder = (ids: Iterable<string>) => {
    const set = new Set(ids);
    return order.filter((o) => set.has(o));
  };
  if (modifiers.range) {
    const from = order.indexOf(current.anchor);
    const to = order.indexOf(id);
    if (from >= 0 && to >= 0) {
      const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
      return { ids: inOrder(modifiers.toggle ? [...current.ids, ...range] : range), anchor: current.anchor };
    }
  }
  if (modifiers.toggle) {
    const has = current.ids.includes(id);
    return { ids: inOrder(has ? current.ids.filter((i) => i !== id) : [...current.ids, id]), anchor: id };
  }
  return { ids: [id], anchor: id };
}
