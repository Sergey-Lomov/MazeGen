import { Maximize2 } from "lucide-react";
import { SliderRow } from "../SliderRow";
import { FlatIconButton } from "../FlatIconButton";
import * as m from "~/paraglide/messages";

/** Rounds a scale down to 2 decimals: an up-rounded fit scale can push content a fraction of a percent past the margins and
 *  flag a spurious overflow warning although the true (unrounded) fit was exact. */
export function floorScale(value: number): number {
  return Math.floor(value * 100) / 100;
}

/** The scale slider both export settings panels open with: bounded slider plus an exact input, and the button that sets the
 *  scale from the panel's own source (the viewport zoom for the digital image, the sheet fit for print). */
export function ExportScaleRow({ value, onChange, onFit, fitTitle }: {
  value: number;
  onChange: (scale: number) => void;
  onFit: () => void;
  fitTitle: string;
}) {
  return (
    <SliderRow
      label={m["image_export.format.png.digital.scale"]()}
      value={value}
      onChange={onChange}
      min={1}
      max={8}
      step={0.1}
      preciseWidth={48}
      preciseMin={0.11}
      preciseMax={null}
      preciseAriaLabel={m["image_export.format.png.digital.scale"]()}
      trailingAction={
        <FlatIconButton onClick={onFit} title={fitTitle} tooltipStretch layoutStyle={{ aspectRatio: "1 / 1", margin: 0 }}>
          <Maximize2 size={16} />
        </FlatIconButton>
      }
    />
  );
}
