import { installAltMenuGuard } from "./keyboard/altMenuGuard";
import React, { useEffect, useRef, useState } from "react";
import { Application } from "pixi.js";
import { MazeScene } from "./pixi/MazeScene";
import { zoneEditActive } from "./store/fieldEditTarget";
import { loadMsdfFont } from "./pixi/renderers/msdfFont";
import { FeaturesPanel } from "./components/FeaturesPanel";
import { MirrorPanel } from "./components/features/MirrorPanel";
import { QualityCanvas } from "./components/features/QualityCanvas";
import { ScenarioCanvas } from "./components/features/ScenarioCanvas";
import { DebugPanel } from "./components/DebugPanel";
import { HoverInfoPanel } from "./components/HoverInfoPanel";
import { NoExportRendererHint } from "./components/NoExportRendererHint";
import { FloorSwitcher } from "./components/FloorSwitcher";
import { CompositionSwitcher } from "./components/CompositionSwitcher";
import { SIDE_PANEL_SLOT_ID } from "./components/SidePanel";
import { NotificationHost } from "./components/notifications/NotificationHost";
import { Announcer } from "./components/Announcer";
import { LoadingScreen } from "./components/LoadingScreen";
import { BackgroundActivityStack } from "./components/BackgroundActivityStack";
import { LocalFontPermissionDialog } from "./components/dialogs/LocalFontPermissionDialog";
import { GenerationProgressOverlay } from "./components/GenerationProgressOverlay";
import { useMazeStore } from "./store/mazeStore";
import type { FeatureId } from "./store/mazeStore";
import { ui } from "./styles/theme";
import { canvas } from "./domain/colorTokens";
import { useLocale } from "./i18n/useLocale";
import { setViewportScaleGetter, setPhysicalZoomApplier, setCellFocusApplier, setSheetBoxGetter } from "./pixi/viewportScaleBridge";
import { setColorSampler } from "./pixi/colorSampleBridge";
import * as m from "~/paraglide/messages";

const PANEL_WIDTH = 260;

/** Feature cards the floor switcher stays hidden for (GitHub issue #336): "Basic configuration"
 *  (tessellation is floor-independent), "Floors" (configures the floor set itself), and "Quality
 *  control" (spans the whole maze, not scoped to one floor). */
const FLOOR_SWITCHER_HIDDEN_CARDS: ReadonlySet<FeatureId> = new Set(["basic_config", "quality", "scenario_map"]);

export function App() {
  useLocale(); // re-render entire tree on locale change
  const canvasRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<MazeScene | null>(null);
  const [ready, setReady] = useState(false);
  const [loadingStage, setLoadingStage] = useState<"graphics" | "fonts">("graphics");
  const [loadingLeaving, setLoadingLeaving] = useState(false);
  const loadRegistry = useMazeStore((s) => s.loadRegistry);
  const debugMode = useMazeStore((s) => s.debugMode);
  const debugArena = useMazeStore((s) => s.debugArena);
  const openCard = useMazeStore((s) => s.openCard);
  const generationOpen = openCard === "generation";
  const qualityOpen = openCard === "quality";
  const scenarioOpen = openCard === "scenario_map";
  // Quality control and the scenario map draw their own view in place of the maze canvas.
  const mazeCanvasHidden = qualityOpen || scenarioOpen;
  const floorCount = useMazeStore((s) => s.floors.length);
  const compositionCount = useMazeStore((s) => s.compositions.length);
  // The Compositions and Image Export cards scope the canvas by composition (GitHub issues #1105, #1120), so the floor switcher gives way to the composition one.
  const exportOpen = openCard === "compositions" || openCard === "image_export";
  const showFloorSwitcher = floorCount > 1 && !exportOpen && !FLOOR_SWITCHER_HIDDEN_CARDS.has(openCard);
  const showCompositionSwitcher = exportOpen && compositionCount > 1;
  // Select only the two flags: the whole floor field object changes on every cell edit and would re-render the app.
  const fieldEditMode = useMazeStore((s) => s.floorFields[s.activeFloorId].fieldEditMode);
  const fieldPrimitive = useMazeStore((s) => s.floorFields[s.activeFloorId].fieldPrimitive);
  const zoneEditing = useMazeStore((s) => zoneEditActive(s));
  const showMirrorPanel = ((openCard === "field_setup" && fieldEditMode === "custom") || zoneEditing)
    && fieldPrimitive === "mirror";

  useEffect(() => {
    loadRegistry();
  }, [loadRegistry]);

  useEffect(() => installAltMenuGuard(), []);

  // Pixi's own `resizeTo` keeps `app.screen` in sync with the canvas div's real size, but nothing
  // re-notifies screen-space overlays (ExportFrameOverlay's print/digital export frame) when that
  // happens without an accompanying pan/zoom/store change — e.g. a side panel opening/closing or
  // DevTools toggling shrinks the canvas div, and the frame keeps drawing against the stale size
  // until some unrelated store update happens to trigger a redraw. This observer catches every
  // real size change directly and pushes it through immediately.
  useEffect(() => {
    if (!canvasRef.current) return;
    const observer = new ResizeObserver(() => {
      sceneRef.current?.notifyScreenResized();
    });
    observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!canvasRef.current || sceneRef.current) return;

    let cancelled = false;
    const app = new Application();

    app
      // Render at the display's physical pixel density (e.g. 2 on Retina); at the default
      // resolution of 1 the browser upscales the canvas and the maze looks blurry. At density 2+
      // edges are already smooth, so MSAA (which multiplies framebuffer memory and bandwidth) is
      // only enabled below it. `autoStart: false`: `MazeScene`'s `RenderScheduler` renders on
      // demand instead of every ticker frame (GitHub issue #738).
      .init({
        resizeTo: canvasRef.current,
        background: canvas.stage.background,
        antialias: (window.devicePixelRatio || 1) < 2,
        resolution: window.devicePixelRatio || 1,
        autoDensity: true,
        autoStart: false,
      })
      // The default MSDF label font (GitHub issue #352, ~150 KB for both weights) is a one-time load,
      // fetched in parallel with the WebGL context init above; browser HTTP caching makes every
      // later page load free. Blocking `setReady` on it avoids a flash of missing labels. Other MSDF
      // fonts load on demand (issue #982).
      .then(() => {
        setLoadingStage("fonts");
        return loadMsdfFont();
      })
      .then(() => {
        if (cancelled) { app.destroy(); return; }
        canvasRef.current!.appendChild(app.canvas);
        sceneRef.current = new MazeScene(app);
        setViewportScaleGetter(() => sceneRef.current?.getViewportScale() ?? 1);
        setPhysicalZoomApplier((scale) => sceneRef.current?.applyPrintPhysicalZoom(scale));
        setCellFocusApplier((point) => sceneRef.current?.focusCell(point));
        setSheetBoxGetter(() => sceneRef.current?.getSheetWorldBox() ?? null);
        setColorSampler({
          canvas: app.canvas,
          sampleAt: (clientX, clientY) => sceneRef.current?.sampleColorAt(clientX, clientY) ?? null,
          sampleRegion: (clientX, clientY, radiusPx) => sceneRef.current?.sampleRegionAt(clientX, clientY, radiusPx) ?? null,
        });
        setReady(true);
        setLoadingLeaving(true);
      })
      .catch((err) => {
        // A failed WebGL init or MSDF-font fetch would otherwise leave the app stuck on the
        // loading screen with a silent unhandled rejection — surface it to the console at least.
        if (!cancelled) console.error("Canvas init failed", err);
      });

    return () => {
      cancelled = true;
      setViewportScaleGetter(null);
      setPhysicalZoomApplier(null);
      setCellFocusApplier(null);
      setSheetBoxGetter(null);
      setColorSampler(null);
      sceneRef.current?.destroy();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!loadingLeaving) return;
    const timer = window.setTimeout(() => setLoadingLeaving(false), 220);
    return () => window.clearTimeout(timer);
  }, [loadingLeaving]);

  return (
    <div style={styles.root}>
      <div style={styles.panel}>
        <FeaturesPanel
          onRefit={() => sceneRef.current?.refit()}
          onExportPng={(settings) => sceneRef.current?.exportPng(settings) ?? Promise.resolve(null)}
          onFocusTeleportConnector={(points) => sceneRef.current?.focusTeleportConnector(points)}
        />
      </div>
      <div style={styles.canvasColumn}>
        <div ref={canvasRef} style={{ ...styles.canvas, display: mazeCanvasHidden ? "none" : undefined }} />
        {qualityOpen && <QualityCanvas />}
        {scenarioOpen && <ScenarioCanvas />}
        {!mazeCanvasHidden && <HoverInfoPanel scene={ready ? sceneRef.current : null} />}
        {!mazeCanvasHidden && <NoExportRendererHint />}
        {showFloorSwitcher && <FloorSwitcher />}
        {showCompositionSwitcher && <CompositionSwitcher />}
        <BackgroundActivityStack />
      </div>
      {generationOpen && debugMode && debugArena && <DebugPanel />}
      {showMirrorPanel && <MirrorPanel />}
      {/* Portal target for `SidePanel` (GitHub issue #237) — split-node management panels
       * (post-edit, preset, pattern editor) render here regardless of where in the component tree
       * they're triggered from, so they always dock beside the canvas, never inside the left
       * features panel. */}
      <div id={SIDE_PANEL_SLOT_ID} style={styles.sidePanelSlot} />
      {(!ready || loadingLeaving) && <LoadingScreen status={m[loadingStage === "graphics" ? "loading.graphics" : "loading.fonts"]()} leaving={loadingLeaving} />}
      <GenerationProgressOverlay />
      {/* Toast channel (GitHub issue #767) — portals itself to the end of `body`, above modals,
       * anchored to the canvas column's top-left corner. */}
      <LocalFontPermissionDialog />
      <NotificationHost canvasLeft={PANEL_WIDTH} />
      <Announcer />
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: { display: "flex", width: "100%", height: "100%" },
  panel: {
    width: PANEL_WIDTH,
    minWidth: PANEL_WIDTH,
    background: ui.bg.panel,
    borderRight: `1px solid ${ui.border.default}`,
    display: "flex",
    flexDirection: "column",
    overflowY: "auto",
  },
  canvasColumn: { flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", position: "relative" },
  // `position: relative` so a `SidePanel` in overlay mode (`ColorPickerPanel`, GitHub issue #499)
  // can cover the slot's currently-shown panel via `inset: 0`. Zero-size when empty (`display:
  // contents` would drop the positioning context, so keep it a plain block).
  sidePanelSlot: { position: "relative" },
  canvas: { flex: 1, overflow: "hidden" },
};
