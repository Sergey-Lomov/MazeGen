# features/ — render settings panels

## Info (help) for a section or a parameter

Help text is never printed inline in a settings panel. It sits behind a flat info icon next to the title and opens in a `Modal`:

- **Section / sub-group**: `SectionHeader` (or `CollapsibleSubGroup`) with `onOpenInfo={() => setInfoOpen(true)}`; the caller keeps the `useState` and renders `<Modal title=... onClose=...>` with the text. Precedents: `GlueTabSettingsSubsection`, `EdgeMarkerSettingsSubsection`, `TopologySettingsSection` (cut lines), the "Overrides" group of `ScenarioNodeEventsSection`.
- **Single parameter**: the row's `info={() => ...}` prop (`ToggleRow`, `SelectRow`, `Linked*Row`), or `LabelWithInfo` for a free-standing label. Precedents: the `info` props of `ScenarioNodeEventsSection` passage rows with `PassageInfoModal` (what the parameter does, then what each value does), `simulate_gaps_info` in `SharedStyleSection`.
- A stand-alone caption paragraph in the panel body is not an info mechanism: use it only for a state that must stay visible (a warning, a hint under a rejected input: `FieldHint`).
