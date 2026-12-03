import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { FlatIconButton } from "./FlatIconButton";
import * as m from "~/paraglide/messages";

const COPY_CONFIRM_MS = 1500;

/** Icon-only flat button that copies `text` to the clipboard; shows a check mark for a moment after a successful copy. */
export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPY_CONFIRM_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <FlatIconButton
      title={m["notifications.copy"]()}
      variant="contextual"
      onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {}); }}
    >
      {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </FlatIconButton>
  );
}
