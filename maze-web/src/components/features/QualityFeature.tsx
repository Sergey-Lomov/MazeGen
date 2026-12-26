import React, { useRef, useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { LoadIconButton } from "../LoadIconButton";
import { SaveIconButton } from "../SaveIconButton";
import { AlertModal } from "../AlertModal";
import { FileNameModal, timestampedBaseName } from "../FileNameModal";
import { readJsonFile } from "../jsonFile";
import { registerNotificationCode } from "../../notifications/notificationRegistry";
import { notify } from "../../notifications/notificationStore";
import {
  downloadQualityPresetFile, saveJsonInPlace, serializeQualityPreset, prepareQualityPresetLoad, qualityPresetFileAccept, FileKindMismatchError, QUALITY_PRESET_FILE_EXTENSION,
  type ProjectFileQuality,
} from "../../store/projectExport";
import { typography, muted, disabled, spacing, inset } from "../../styles/theme";
import { sharedStyles } from "../../styles/shared";
import { Switch } from "../Switch";
import { NumberInput } from "../NumberInput";
import * as m from "~/paraglide/messages";

const DEFAULT_MAX_ITERATIONS = 100;
const DEFAULT_TIME_BUDGET_SECS = 10;

const QUALITY_PRESET_LOAD_SOURCE = "quality_preset_load";

const QUALITY_PRESET_LOAD_CODES = {
  invalid: "quality.preset.load_error",
  projectFile: "quality.preset.load_error_project_file",
  visualPreset: "quality.preset.load_error_visual_preset",
} as const;
for (const code of Object.values(QUALITY_PRESET_LOAD_CODES)) {
  registerNotificationCode(code, { severity: "error", message: () => m[code]() });
}

export function QualityFeature() {
  const activeCheckCount = useMazeStore((s) => s.rules.reduce((n, r) => n + r.checks.length, 0));
  const openCard = useMazeStore((s) => s.openCard);
  const repairMaxIterations = useMazeStore((s) => s.repairMaxIterations);
  const repairTimeBudgetSecs = useMazeStore((s) => s.repairTimeBudgetSecs);
  const setRepairMaxIterations = useMazeStore((s) => s.setRepairMaxIterations);
  const setRepairTimeBudgetSecs = useMazeStore((s) => s.setRepairTimeBudgetSecs);
  const loadQualityPreset = useMazeStore((s) => s.loadQualityPreset);
  const presetInputRef = useRef<HTMLInputElement>(null);
  const [skippedIds, setSkippedIds] = useState<string[] | null>(null);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);

  // The store only has room for "a number" or "disabled" (null) — it can't remember what number
  // was last set while disabled. Re-enabling the switch should restore that last value, not snap
  // back to the hardcoded default, so it's kept here, outside the store, surviving the toggle off.
  const [lastMaxIterations, setLastMaxIterations] = useState(repairMaxIterations ?? DEFAULT_MAX_ITERATIONS);
  const [lastTimeBudgetSecs, setLastTimeBudgetSecs] = useState(repairTimeBudgetSecs ?? DEFAULT_TIME_BUDGET_SECS);

  function handlePresetFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    readJsonFile(file, QUALITY_PRESET_LOAD_SOURCE, (json) => {
      let quality: ProjectFileQuality;
      let skipped: string[];
      try {
        ({ quality, skipped } = prepareQualityPresetLoad(json, useMazeStore.getState()));
      } catch (err) {
        if (err instanceof FileKindMismatchError) {
          notify({
            source: QUALITY_PRESET_LOAD_SOURCE,
            code: err.found === "project" ? QUALITY_PRESET_LOAD_CODES.projectFile : QUALITY_PRESET_LOAD_CODES.visualPreset,
          });
          return;
        }
        notify({ source: QUALITY_PRESET_LOAD_SOURCE, code: QUALITY_PRESET_LOAD_CODES.invalid, details: err instanceof Error ? err.message : String(err) });
        return;
      }
      loadQualityPreset(quality);
      if (skipped.length > 0) setSkippedIds(skipped);
    });
  }

  return (
    <div style={styles.root}>
      {activeCheckCount === 0 ? (
        <span style={styles.empty}>{m["status.no_checks"]()}</span>
      ) : openCard !== "quality" ? (
        <span style={styles.hint}>{m["quality.open_to_configure"]()}</span>
      ) : null}
      <div style={styles.limitsBlock}>
        <div style={styles.limitRow}>
          <Switch
            checked={repairMaxIterations != null}
            onChange={(v) => setRepairMaxIterations(v ? lastMaxIterations : null)}
          />
          <span style={styles.limitLabel}>{m["quality.repair_max_iterations_label"]()}</span>
          <NumberInput
            name="repair-max-iterations"
            style={styles.limitInput}
            disabled={repairMaxIterations == null}
            min={1}
            integer
            value={String(repairMaxIterations ?? lastMaxIterations)}
            onChange={(text) => { const v = Number(text); setLastMaxIterations(v); setRepairMaxIterations(v); }}
          />
        </div>
        <div style={styles.limitRow}>
          <Switch
            checked={repairTimeBudgetSecs != null}
            onChange={(v) => setRepairTimeBudgetSecs(v ? lastTimeBudgetSecs : null)}
          />
          <span style={styles.limitLabel}>{m["quality.repair_time_budget_label"]()}</span>
          <NumberInput
            name="repair-time-budget-seconds"
            style={styles.limitInput}
            disabled={repairTimeBudgetSecs == null}
            min={0.1}
            value={String(repairTimeBudgetSecs ?? lastTimeBudgetSecs)}
            onChange={(text) => { const v = Number(text); setLastTimeBudgetSecs(v); setRepairTimeBudgetSecs(v); }}
          />
        </div>
      </div>
      <div style={styles.presetActions}>
        <SaveIconButton title={m["quality.preset.save"]()} onClick={() => setSaveDialogOpen(true)} />
        <LoadIconButton title={m["quality.preset.load"]()} onClick={() => presetInputRef.current?.click()} />
      </div>
      <input
        ref={presetInputRef}
        type="file"
        name="quality-preset-file"
        accept={qualityPresetFileAccept(navigator)}
        style={{ display: "none" }}
        onChange={handlePresetFileChange}
      />
      {saveDialogOpen && (
        <FileNameModal
          defaultBaseName={timestampedBaseName("maze-quality")}
          extension={QUALITY_PRESET_FILE_EXTENSION}
          rememberKey="quality"
          onSaveInPlace={(fileName) => { setSaveDialogOpen(false); void saveJsonInPlace("quality", serializeQualityPreset(useMazeStore.getState()), fileName, QUALITY_PRESET_FILE_EXTENSION); }}
          onConfirm={(fileName) => { setSaveDialogOpen(false); downloadQualityPresetFile(useMazeStore.getState(), fileName); }}
          onCancel={() => setSaveDialogOpen(false)}
        />
      )}
      {skippedIds && (
        <AlertModal
          message={m["quality.preset.skipped_ids"]({ ids: skippedIds.join(", ") })}
          onClose={() => setSkippedIds(null)}
        />
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    gap: spacing.itemGap,
    paddingBottom: spacing.itemGap,
  },
  presetActions: {
    position: "absolute",
    top: inset.panelInsetY,
    right: inset.panelInsetX,
    display: "flex",
    gap: spacing.itemGap,
  },
  empty: {
    ...disabled(typography.body),
  },
  hint: {
    ...disabled(typography.body),
  },
  limitsBlock: {
    display: "flex",
    flexDirection: "column",
    gap: spacing.itemGap,
    marginTop: spacing.itemGap,
  },
  limitRow: {
    display: "flex",
    alignItems: "center",
    gap: spacing.itemGap,
  },
  limitLabel: {
    ...muted(typography.body),
    flex: 1,
  },
  limitInput: {
    ...sharedStyles.inputSm,
    width: 60,
  },
};
