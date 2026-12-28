# Keyboard interactions

## Escape responders

Global Escape behavior is coordinated by `maze-web/src/keyboard/escapeResponder.ts`, not by
independent `window` key listeners. A responder returns `true` only when it cancelled a live
operation. The dispatcher tries responders in descending priority and then newest-first order;
after the first `true`, it prevents the event and no lower responder sees that key.

Priorities are `panel < transient < mode < modal`. A side panel is therefore the fallback close action,
an in-progress canvas operation cancels before its editor closes, and a modal closes before either.
`mode` is for a side panel that is a mode of its own over the canvas (a position pick of the scenario map):
its Escape ends the pick before a tool picked on the canvas is dropped (`escapeFirst` in `PanelBehavior`).
Responder registrations must be released on unmount or controller destruction. A persistent
controller may remain registered, but must return `false` when it has no cancellable state.

Transient popups such as the footer language menu (`LanguageSwitcher`) claim Escape at `transient`
priority only while open, so they close before the side panel behind them.

Nested or local DOM controls may handle Escape themselves before the global dispatcher. Any
window-level Escape behavior must use the dispatcher so it participates in this ordering.

## Hotkey claims

Window-level hotkeys that must not leak to the focused control (e.g. the hold-to-preview key `P`, which hides the
composition controls so the element shows as it will look) are claimed through `maze-web/src/keyboard/hotkeyClaims.ts`
(`claimHotkeys`). The dispatcher listens on `window` in the capture phase, so a consumed press never reaches a focused
slider, switch, button or select (which would show a `:focus-visible` ring or react to the key).

- `onDown` returns `true` when it consumed the press. The newest claim is asked first.
- A consumed press is swallowed completely: `keydown`, its auto-repeats and the matching `keyup` get `preventDefault()` and
  `stopImmediatePropagation()`; `onUp` runs on the release, or when the claim is released while the key is still held. A release of a key that was not consumed is untouched.
- The browser turns `:focus-visible` on for the focused control at any key press, even one stopped before it gets there, so
  consuming a press also blurs the focused element (the focus is lost; the ring never shows).
- While the focus is inside a modal dialog (`aria-modal="true"`, set by `Modal`) no press is offered to claims: the dialog's own
  Enter / Space confirm and Tab trap keep working.
- Presses whose target is a text-entry field (`isTypingTarget`) are never offered to claims.
- Losing window focus reports every held key as released (`onUp`), since the real release happens elsewhere.

Every global (non-text-field) hotkey goes through `claimHotkeys`; none keeps an own bubble-phase `window` listener:

- scene hotkeys (`SceneInteraction`): the preview key `P`, Delete of a teleport connector, Enter / Space ending a floor-label drag or
  a background-image edit, Shift+1 (reset zoom);
- tool and field shortcuts: `FieldEditController` (copy / paste, smoothing `S`, operation and primitive keys, Space-to-pan,
  Delete / Backspace / Enter of a selection), `PostEditController` and `PresetConnectionsController` (tool letters);
- composition shortcuts: element-tool letters and Delete in `CompositionsFeature`, Delete in `CompositionElementEditPanel`.

A claim returns `false` for a key it does not use (modifier keys such as Shift / Control, Enter without a selection), so the key
stays with the page. Because a consumed key's `keyup` is swallowed, a claim that tracks a held key (`FieldEditController`: Space,
`S`; `SceneInteraction`: `P`) resets it in `onUp(code)`. A held key is identified by `code`: a second `keydown` without a `keyup`
in between is an auto-repeat and is swallowed without asking the claims again.

Kept local on purpose: modal Enter / Space confirm and dialog-specific capture listeners (`Modal`, `AbstractPatternEditorDialog`,
`BasicConfigFeature`, `GenerationFeature`, `BackgroundImageAutoFillControls`), the alt-menu guard, and handlers bound to a
focused element (`onKeyDown` props).

New hotkeys use `claimHotkeys` instead of an own `window` listener.
