import React, { useCallback, useEffect, useRef, useState } from "react";
import { useFieldHint } from "./FieldHint";

export interface InlineRename {
  /** Starts editing the entry `id`, whose current name is `name`. */
  start: (id: string, name: string) => void;
  isRenaming: (id: string) => boolean;
  /** Ref of the entry's name text (and of its input while editing): the empty-name hint is anchored to it. */
  anchorFor: (id: string) => ((el: HTMLElement | null) => void) | undefined;
  /** Render once in the owner, so the hint goes away with it. */
  hint: React.ReactNode;
  /** Hides the hint: for an owner whose other rename starts while this one's hint is still showing. */
  dismissHint: () => void;
  /** Props of the field of entry `id`; for `InlineRenameInput` only, not for callers. */
  input: (id: string) => {
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onBlur: () => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
    onClick: (e: React.MouseEvent<HTMLInputElement>) => void;
    ref: ((el: HTMLElement | null) => void) | undefined;
    "aria-describedby": string | undefined;
    fieldStyle: React.CSSProperties | undefined;
  };
}

/** Inline rename of one entry of a list at a time. Enter and blur commit, Escape cancels without closing the panel
 *  around it, a click in the field stays in the field. The name is trimmed; an unchanged name is not committed; an empty
 *  one is reverted and explained by a hint on the restored name. `onCommit` receives the new, non-empty name. */
export function useInlineRename({ onCommit, emptyMessage }: { onCommit: (id: string, name: string) => void; emptyMessage: () => string }): InlineRename {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // The input unmounts on an empty commit, so the hint waits for the name text of the entry (`revertedId`) to mount.
  const [revertedId, setRevertedId] = useState<string | null>(null);
  const [hintPending, setHintPending] = useState(false);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const hint = useFieldHint();
  const setHintAnchor = hint.anchorRef;
  // Read synchronously: Enter unmounts the input, and a blur that follows must not commit a second time.
  const activeRef = useRef<{ id: string; original: string } | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const emptyMessageRef = useRef(emptyMessage);
  emptyMessageRef.current = emptyMessage;

  const attach = useCallback((el: HTMLElement | null) => {
    setHintAnchor(el);
    setAnchorEl(el);
  }, [setHintAnchor]);
  const hintTargetId = renamingId ?? revertedId;

  const start = useCallback((id: string, name: string) => {
    hint.dismiss();
    setRevertedId(null);
    activeRef.current = { id, original: name };
    setDraft(name);
    setRenamingId(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `hint.dismiss` is stable
  }, [hint.dismiss]);

  const finish = useCallback(() => {
    activeRef.current = null;
    setRenamingId(null);
  }, []);

  const commit = useCallback(() => {
    const active = activeRef.current;
    if (!active) return;
    const trimmed = draft.trim();
    if (trimmed === "") {
      setRevertedId(active.id);
      setHintPending(true);
    } else {
      hint.dismiss();
      setRevertedId(null);
      if (trimmed !== active.original) onCommitRef.current(active.id, trimmed);
    }
    finish();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `hint.dismiss` is stable
  }, [draft, finish, hint.dismiss]);

  useEffect(() => {
    if (!hintPending || !anchorEl) return;
    hint.show({ key: "empty_name", message: () => emptyMessageRef.current() });
    setHintPending(false);
  }, [hintPending, anchorEl, hint]);

  return {
    start,
    isRenaming: (id) => renamingId === id,
    anchorFor: (id) => (hintTargetId === id ? attach : undefined),
    hint: hint.hint,
    dismissHint: hint.dismiss,
    input: (id) => ({
      value: draft,
      onChange: (e) => {
        setDraft(e.target.value);
        hint.dismiss();
      },
      onBlur: commit,
      onKeyDown: (e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          // Only the rename is cancelled: the panel or dialog around the field stays open.
          e.preventDefault();
          e.stopPropagation();
          finish();
        }
      },
      onClick: (e) => e.stopPropagation(),
      ref: hintTargetId === id ? attach : undefined,
      "aria-describedby": hint.describedBy,
      fieldStyle: hintTargetId === id ? hint.fieldStyle : undefined,
    }),
  };
}

/** The input of the entry `id` being renamed through `useInlineRename`. `style` is the caller's look of the field. */
export function InlineRenameInput({ rename, id, name, style }: { rename: InlineRename; id: string; name: string; style: React.CSSProperties }) {
  const { fieldStyle, ...props } = rename.input(id);
  return <input {...props} name={name} autoFocus style={{ ...style, ...fieldStyle }} />;
}
