import { useState, useSyncExternalStore } from "react";
import { InfoWarningBubble } from "../InfoWarningBubble";
import { WarningBubble } from "../WarningBubble";
import { Button } from "../Button";
import { SelectRow } from "../SelectRow";
import { Inline } from "../Layout";
import { CopyButton } from "../CopyButton";
import { typography } from "../../styles/theme";
import type { CSSProperties } from "react";
import { IMAGE_FIT_MODES, type ImageData } from "../../composition/imageData";
import { imageProblemMessage } from "../../composition/elementProblems";
import { imageNaturalSize, isDataImageUrl, isLocalImageUrl, imageStatusVersion, retryImage, subscribeImageStatus } from "../../composition/imageSource";
import { ImageSourceDialog } from "./ImageSourceDialog";
import * as m from "~/paraglide/messages";

/** Settings of an image element (GitHub issue #1113): its URL and the fit mode. The buttons (`ImageActions`) and the warning
 *  (`ImageWarning`) are placed by the edit panel below the other fields; the frame itself is dragged on the canvas. */
export function ImageFields({ data, onChange }: { data: ImageData; onChange: (data: ImageData) => void }) {
  return (
    <>
      <Inline gap="groupGap">
        <span style={styles.urlLabel}>{m["composition.image.url"]()}</span>
        <div style={styles.urlColumn}>
          <span style={styles.url} title={isDataImageUrl(data.url) ? undefined : data.url}>{data.url}</span>
          <CopyButton text={data.url} />
        </div>
      </Inline>
      <SelectRow
        label={m["composition.image.fit"]()}
        value={data.fit}
        options={IMAGE_FIT_MODES.map((fit) => ({ value: fit, label: m[`composition.image.fit.${fit}`]() }))}
        onChange={(fit) => onChange({ ...data, fit })}
        testId="composition-image-fit"
      />
    </>
  );
}

/** "Replace image" and "Frame to image" (the natural size, keeping the top-left corner; disabled while the picture is not loaded). */
export function ImageActions({ data, onChange }: { data: ImageData; onChange: (data: ImageData) => void }) {
  useSyncExternalStore(subscribeImageStatus, imageStatusVersion);
  const [replacing, setReplacing] = useState(false);
  const natural = imageNaturalSize(data.url);
  return (
    <>
      <Button variant="secondary" onClick={() => setReplacing(true)}>{m["composition.image.replace"]()}</Button>
      <Button variant="secondary" disabled={!natural} onClick={() => natural && onChange({ ...data, width: natural.width, height: natural.height })}>
        {m["composition.image.reset_size"]()}
      </Button>
      {replacing && (
        <ImageSourceDialog
          initialUrl={data.url}
          onClose={() => setReplacing(false)}
          onConfirm={(url) => {
            retryImage(url);
            setReplacing(false);
            onChange({ ...data, url });
          }}
        />
      )}
    </>
  );
}

/** The warning shown while the picture cannot be loaded. A remote URL gets an info bubble explaining the likely cause; a local
 *  file has nothing to explain. */
export function ImageWarning({ url }: { url: string }) {
  useSyncExternalStore(subscribeImageStatus, imageStatusVersion);
  const message = imageProblemMessage(url);
  if (!message) return null;
  if (isLocalImageUrl(url)) return <WarningBubble message={message} />;
  return <InfoWarningBubble message={message} description={m["composition.image.problem.details"]()} title={m["composition.image.problem.details_title"]()} />;
}

const styles: Record<string, CSSProperties> = {
  urlLabel: { ...typography.body, flex: 1 },
  // The same width as the name field above (`TextFieldRow`, `inputWidth` 200), so the line starts right under that field's left edge.
  urlColumn: { boxSizing: "border-box", width: 200, flexShrink: 0, display: "flex", alignItems: "center", gap: 4 },
  // One line, cut with an ellipsis at the end; the whole URL is in the tooltip and behind the copy button.
  url: { ...typography.body, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
};
