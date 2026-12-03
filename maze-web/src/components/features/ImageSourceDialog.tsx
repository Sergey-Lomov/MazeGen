import { useRef, useState, type CSSProperties } from "react";
import { Modal } from "../Modal";
import { Button } from "../Button";
import { Stack } from "../Layout";
import { TextFieldRow } from "../TextFieldRow";
import { dialogSpacing, typography, ui } from "../../styles/theme";
import { ensureImageLoaded, imageNaturalSize, imageStatus, subscribeImageStatus } from "../../composition/imageSource";
import * as m from "~/paraglide/messages";

/** Chooses where an image comes from (GitHub issue #1113): a URL typed in, or a file picked from the device, which becomes a local
 *  (blob) URL and so works only where it was picked. `onConfirm` gets the URL and the picture's natural size, `null` when it did
 *  not load (the element is still made, with a warning). */
export function ImageSourceDialog({ initialUrl = "", onConfirm, onClose }: {
  initialUrl?: string;
  onConfirm: (url: string, natural: { width: number; height: number } | null) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState(initialUrl);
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
            if (file) confirm(URL.createObjectURL(file));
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
