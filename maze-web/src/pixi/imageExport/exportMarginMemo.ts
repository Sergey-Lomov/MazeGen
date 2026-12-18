import type { ExportMargin } from "../../domain/imageExport/exportMargins";

/** Remembers the last measured export margin of a mode renderer together with the state references its drawn content was built from
 *  (GitHub issue #1130). `getRequiredExportMargin` redraws the whole floor before it measures, and it is asked for on every store
 *  update (the export frame), several times per maze area rebuild and once per box of a composition, so a repeated question about
 *  the same content must not redraw it again. */
export class ExportMarginMemo {
  private inputs: readonly unknown[] | null = null;
  private value: ExportMargin | null = null;

  /** The remembered margin when it was measured from exactly these inputs (compared by reference), else `null`. */
  get(inputs: readonly unknown[]): ExportMargin | null {
    const known = this.inputs;
    if (!known || !this.value || known.length !== inputs.length || known.some((ref, i) => !Object.is(ref, inputs[i]))) return null;
    return this.value;
  }

  set(inputs: readonly unknown[], value: ExportMargin): ExportMargin {
    this.inputs = inputs;
    this.value = value;
    return value;
  }

  /** The drawn content changed with no change in the inputs (a font landed, the render pass moved). */
  clear(): void {
    this.inputs = null;
    this.value = null;
  }
}
