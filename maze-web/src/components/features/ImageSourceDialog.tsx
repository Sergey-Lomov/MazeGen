import { useRef, useState, type CSSProperties } from "react";
import { Modal } from "../Modal";
import { Button } from "../Button";
import { Stack } from "../Layout";
import { TextFieldRow } from "../TextFieldRow";
import { dialogSpacing, typography, ui } from "../../styles/theme";
import { ensureImageLoaded, imageNaturalSize, isDataImageUrl, imageStatus, subscribeImageStatus } from "../../composition/imageSource";
import * as m from "~/paraglide/messages";

/** A picked file is embedded as a `data:` URL, so it is stored with the project and survives a reload (GitHub issue #1136). */
function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

/** Chooses where an image comes from (GitHub issue #1113): a URL typed in, or a file picked from the device, which is embedded in
 *  the element as a `data:` URL and so is saved with the project. `onConfirm` gets the URL and the picture's natural size, `null`
 *  when it did not load (the element is still made, with a warning). */
export function ImageSourceDialog({ initialUrl = "", onConfirm, onClose }: {
  initialUrl?: string;
  onConfirm: (url: string, natural: { width: number; height: number } | null) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState(isDataImageUrl(initialUrl) ? "" : initialUrl);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const canConfirm = url.trim() !== "" && !busy;

  const confirm = (value: string) => {
    const trimmed = value.trim();
    if (trimmed === "") return;
    setBusy(true);
    ensureImageLoaded(trimmed);
    const finish = () => onConfirm(trimmed, imageNaturalSize(trimmed));
    // The shared cache settles the URL (loaded or failed); the natural size is read from it only then.
    const settled = () => imageStatus(trimmed) !== "loading";
    if (settled()) {
      finish();
      return;
    }
    const unsubscribe = subscribeImageStatus(() => {
      if (!settled()) return;
      unsubscribe();
      finish();
    });
  };

  return (
    <Modal title={m["composition.image.dialog_title"]()} size="approve" onClose={onClose} onConfirm={canConfirm ? () => confirm(url) : undefined}>
      <Stack gap="itemGap">
        <TextFieldRow label={m["composition.image.url"]()} value={url} onChange={setUrl} inputWidth={240} />
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          data-testid="composition-image-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setBusy(true);
            // An unreadable file leaves the dialog as it was, so another one can be picked.
            void readAsDataUrl(file).then((dataUrl) => (dataUrl === "" ? setBusy(false) : confirm(dataUrl)));
          }}
        />
        <Button variant="secondary" onClick={() => fileInput.current?.click()}>{m["composition.image.pick_file"]()}</Button>
        <span style={styles.note}>{m["composition.image.local_note"]()}</span>
      </Stack>
      <div style={styles.footer}>
        <Button variant="secondary" dialogAction onClick={onClose}>{m["common.cancel"]()}</Button>
        <Button variant="primary" dialogAction disabled={!canConfirm} onClick={() => confirm(url)}>{m["common.ok"]()}</Button>
      </div>
    </Modal>
  );
}

const styles: Record<string, CSSProperties> = {
  note: { ...typography.body, color: ui.text.secondary },
  footer: { display: "flex", justifyContent: "flex-end", gap: dialogSpacing.gap, paddingTop: dialogSpacing.paddingY },
};
