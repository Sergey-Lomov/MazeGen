import React from "react";
import { Modal } from "../Modal";
import { muted, typography } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** Explains the "Auto compositions" switch of the Image Export card (GitHub issue #1106), same plain-paragraphs pattern as `PostEditModals.tsx`. */
export function AutoCompositionsInfoModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title={m["composition.auto_label"]()} onClose={onClose}>
      <div style={styles.desc}>{m["composition.auto_info_p0"]()}</div>
      <div style={styles.desc}>{m["composition.auto_info_p1"]()}</div>
      <div style={styles.desc}>{m["composition.auto_info_p2"]()}</div>
      <div style={styles.desc}>{m["composition.auto_info_p3"]()}</div>
      <div style={styles.desc}>{m["composition.auto_info_p4"]()}</div>
    </Modal>
  );
}

const styles: Record<string, React.CSSProperties> = {
  desc: { ...muted(typography.body) },
};
