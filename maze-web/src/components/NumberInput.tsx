import React, { useEffect, useRef, useState } from "react";
import { useFieldHint } from "./FieldHint";
import { inputHintReason, isParseableNumber, normalizeNumberCommit, type InputNormalizationReason, type NormalizerResult } from "./inputNormalization";

interface Props {
  /** Current committed value as a string (the same encoding the rest of the param pipeline uses). */
  value: string;
  /** Fired once when the field is left (Enter leaves it) with the normalized value (restored to the last valid one when
   * emptied, rounded, clamped), and only if that differs from `value`. Nothing is reported while the user is typing: a
   * consumer never sees an intermediate "1" of "15", and a half-typed or empty field never commits (GitHub issue #452).
   * Omit it when the owner takes the value from `onBlurCommit` instead. */
  onChange?: (value: string) => void;
  /** Fired on every keystroke with the raw text, for an owner that follows typing without committing it (a preview that
   * waits for a pause); never a substitute for `onChange`. */
  onDraftChange?: (text: string) => void;
  min?: number;
  max?: number;
  /** Integer field — keeps decimal-separator drafts visible but uncommitted, and rounds + clamps
   * the value on blur. A float field only clamps. */
  integer?: boolean;
  /** An empty field is a valid, committed value (`""`) instead of being restored to the last valid
   * one — for optional numbers such as an unbounded limit. */
  allowEmpty?: boolean;
  disabled?: boolean;
  /** Shows the value and lets it be selected and copied, but not edited. */
  readOnly?: boolean;
  name?: string;
  id?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
  style?: React.CSSProperties;
  /** Forwarded to the underlying input (callers stop row-level click propagation with this). */
  onClick?: (e: React.MouseEvent<HTMLInputElement>) => void;
  /** Called on blur with the fully normalized value (after empty-restore / round / clamp), for
   * callers that need a further cross-field adjustment — e.g. an interval's min/max inversion
   * clamp, which this component can't know about on its own. */
  onBlurCommit?: (normalized: string) => void;
  /** An adjustment the owner made to this field's value (e.g. a cross-field cascade the field
   * can't see). Shown as the field hint whenever a new object is passed; `null`/`undefined` is
   * ignored. */
  externalReason?: InputNormalizationReason | null;
  /** A validation error the owner found in this field (a cross-field rule the field cannot see).
   * Whenever a new object is passed the field takes focus and shows `message` as an error hint;
   * the hint is dropped when `null` replaces it or the field is next edited. */
  externalError?: { message: () => string } | null;
}

// A numeric `<input>` that never lets a transiently-empty field escape as a committed value.
// While the user is mid-edit (field focused, or emptied) it renders its own local string and
// reports the last valid value upward; on blur an empty/unparseable field is restored to that
// last valid value. Integer fields additionally reject decimal separators and round+clamp on
// blur; float fields only clamp. Rejected drafts stay visible like TextInput drafts and are never
// committed, so the field hint explains why the typed character was not accepted.
export function NumberInput({ value, onChange, onDraftChange, min, max, integer, allowEmpty, disabled, readOnly, name = "number-input", id, ariaLabel, autoFocus, style, onClick, onBlurCommit, externalReason, externalError }: Props) {
  const hint = useFieldHint();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const errorShownRef = useRef(false);
  // Local display string — decoupled from `value` while the field is focused so the user can
  // clear it and type a new number without the prop snapping it back mid-edit.
  const [draft, setDraft] = useState(value);
  const focusedRef = useRef(false);
  // Last value that actually parsed as a finite number — seeded from the initial prop, updated
  // on every valid keystroke and whenever a new valid `value` arrives from outside.
  const lastValidRef = useRef(isParseableNumber(value) ? value : "");

  useEffect(() => {
    if (isParseableNumber(value)) lastValidRef.current = value;
    // Only mirror an incoming prop change into the field when the user isn't editing it.
    if (!focusedRef.current) setDraft(value);
  }, [value]);

  // After a blur the owner has had its say: show what it holds even when `value` did not change (it may have adjusted the
  // committed number, e.g. an interval collapsing to a point, or ignored it).
  const [blurTick, setBlurTick] = useState(0);
  useEffect(() => {
    if (blurTick > 0 && !focusedRef.current) setDraft(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-sync after each blur only
  }, [blurTick]);

  useEffect(() => {
    if (externalReason) hint.show(inputHintReason(externalReason));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- show on each new reason object only
  }, [externalReason]);

  useEffect(() => {
    if (!externalError) {
      if (errorShownRef.current) hint.dismiss();
      errorShownRef.current = false;
      return;
    }
    errorShownRef.current = true;
    // Deferred: a field that mounts with the error (its tab was just opened) has no hint anchor yet.
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      hint.show({ key: "external_error", message: externalError.message, tone: "error" });
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to each new error object only
  }, [externalError]);

  // The value the owner already has; a commit that leaves it unchanged is not reported.
  const sameAsValue = (next: string) => next === value || (isParseableNumber(next) && isParseableNumber(value) && Number(next) === Number(value));

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    setDraft(raw);
    onDraftChange?.(raw);
    if (allowEmpty && raw.trim() === "") {
      lastValidRef.current = "";
      hint.dismiss();
      return;
    }
    const separatorRejected = Boolean(integer && /[.,]/.test(raw));
    const transientDraft = raw === "" || raw === "-" || /^-?\d+[eE]?$/.test(raw) || (!integer && /^-?(?:\d+\.?\d*|\.\d*)$/.test(raw));
    const result: NormalizerResult<string> = {
      raw,
      value: isParseableNumber(raw) && !separatorRejected ? raw : lastValidRef.current,
      reason: separatorRejected
        ? { kind: "decimal_separator_rejected" }
        : !isParseableNumber(raw) && !transientDraft
          ? { kind: "character_rejected" }
          : null,
    };
    if (!isParseableNumber(result.raw) || separatorRejected) {
      // Empty, or a transient non-number the field allows mid-edit ("-", "1e", "."): keep showing it; blur restores the
      // last valid value, so downstream never sees an unparseable string (GitHub issue #452).
      if (result.reason) hint.show(inputHintReason(result.reason));
      return;
    }
    hint.dismiss();
    lastValidRef.current = result.value;
  }

  function handleBlur() {
    focusedRef.current = false;
    if (allowEmpty && draft.trim() === "") {
      setDraft("");
      if (value !== "") onChange?.("");
      onBlurCommit?.("");
      setBlurTick((n) => n + 1);
      return;
    }
    const result = normalizeNumberCommit(draft, lastValidRef.current, { min, max, integer });
    if (result.value !== draft) setDraft(result.value);
    lastValidRef.current = result.value;
    if (!sameAsValue(result.value)) onChange?.(result.value);
    onBlurCommit?.(result.value);
    if (result.reason) hint.show(inputHintReason(result.reason));
    setBlurTick((n) => n + 1);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (integer && (e.key === "." || e.key === ",")) {
      const result: NormalizerResult<string> = {
        raw: e.key,
        value: draft,
        reason: { kind: "decimal_separator_rejected" },
      };
      hint.show(inputHintReason(result.reason!));
    }
    if (e.key === "Enter") e.currentTarget.blur();
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    if (integer && /[.,]/.test(e.clipboardData.getData("text"))) {
      const result: NormalizerResult<string> = {
        raw: e.clipboardData.getData("text"),
        value: draft,
        reason: { kind: "decimal_separator_rejected" },
      };
      hint.show(inputHintReason(result.reason!));
    }
  }

  return (
    <>
      <input
        ref={(el) => { inputRef.current = el; hint.anchorRef(el); }}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        data-blur-on-enter=""
        name={name}
        id={id}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        style={{ ...style, ...hint.fieldStyle }}
        value={draft}
        min={min}
        max={max}
        step={integer ? 1 : 0.1}
        disabled={disabled}
        readOnly={readOnly}
        aria-describedby={hint.describedBy}
        onFocus={() => { focusedRef.current = true; }}
        onChange={handleChange}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onClick={onClick}
      />
      {hint.hint}
    </>
  );
}
