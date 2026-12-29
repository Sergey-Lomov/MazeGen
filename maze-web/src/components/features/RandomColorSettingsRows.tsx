import { useState } from "react";
import { LinkedUnregisteredColorRow } from "./LinkedRows";
import { RangeRow } from "../RangeRow";
import { Modal } from "../Modal";
import { FlatIconButton } from "../FlatIconButton";
import { Wand2 } from "lucide-react";
import { fitPrototypeToBackgrounds } from "../../domain/renderers/randomColor";
import { typography } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** The prototype color and hue range of a random color mode (GitHub issue #1171), shared by Vector by walls and Vector by corridors. */
export function RandomColorSettingsRows({ prototype, hueMin, hueMax, defaultPrototype, backgrounds, onPrototype, onHueRange }: {
  prototype: number;
  hueMin: number;
  hueMax: number;
  defaultPrototype: number;
  /** The colors the random colors are drawn on; the fit button picks the lightness that contrasts best with all of them. */
  backgrounds: readonly number[];
  onPrototype: (color: number) => void;
  onHueRange: (min: number, max: number) => void;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  return (
    <>
      <LinkedUnregisteredColorRow
        label={m["image_export.random_colors.prototype"]()}
        color={prototype}
        onChange={onPrototype}
        defaultColor={defaultPrototype}
        info={() => setInfoOpen(true)}
        extra={(
          <FlatIconButton title={m["image_export.random_colors.fit_to_background"]()} size="compact" onClick={() => onPrototype(fitPrototypeToBackgrounds(prototype, backgrounds))}>
            <Wand2 size={14} />
          </FlatIconButton>
        )}
        linkTarget={null}
      />
      <RangeRow label={m["image_export.random_colors.hue_range"]()} min={hueMin} max={hueMax} lower={0} upper={360} onChange={onHueRange} />
      {infoOpen && (
        <Modal title={m["image_export.random_colors.prototype_info_title"]()} onClose={() => setInfoOpen(false)}>
          <div style={{ ...typography.body }}>{m["image_export.random_colors.prototype_info"]()}</div>
        </Modal>
      )}
    </>
  );
}
