import type powerbi from "powerbi-visuals-api";
import { DataPoint, PALETTE, formatCompact, toNumeric } from "./chartMath";
import { renderDocDashChart } from "./renderers";

type IVisual = powerbi.extensibility.visual.IVisual;
type VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
type VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
type IVisualHost = powerbi.extensibility.visual.IVisualHost;
type ISelectionManager = powerbi.extensibility.ISelectionManager;

interface ChartSettings {
  chartType: string;
  accentColor: string;
  showValues: boolean;
  anchorZero: boolean;
}

const CHART_TYPE_OPTIONS: { value: string; displayName: string }[] = [
  { value: "bar", displayName: "Clustered Column" },
  { value: "horizontal_bar", displayName: "Clustered Bar" },
  { value: "line", displayName: "Line Chart" },
  { value: "area", displayName: "Area Chart" },
  { value: "step_line", displayName: "Step Area / Line" },
  { value: "combo", displayName: "Line & Clustered Column" },
  { value: "ribbon", displayName: "Ribbon Chart" },
  { value: "stream", displayName: "Symmetric Stream Flow" },
  { value: "control_band", displayName: "Control Band (Mean +- Sigma)" },
  { value: "stacked_100", displayName: "100% Stacked Bar" },
  { value: "waterfall", displayName: "Waterfall Chart" },
  { value: "lollipop", displayName: "Lollipop Chart" },
  { value: "dot_plot", displayName: "Cleveland Dot Plot" },
  { value: "dumbbell", displayName: "Dumbbell Gap Chart" },
  { value: "slope", displayName: "Slope Variance Chart" },
  { value: "bullet", displayName: "Bullet Chart" },
  { value: "butterfly", displayName: "Butterfly Diverging" },
  { value: "pareto", displayName: "Pareto 80/20 Chart" },
  { value: "histogram", displayName: "Histogram Distribution" },
  { value: "box_plot", displayName: "Box & Whisker Plot" },
  { value: "scatter", displayName: "Scatter / Bubble Plot" },
  { value: "gantt", displayName: "Gantt / Span Timeline" },
  { value: "pie", displayName: "Pie Chart" },
  { value: "donut", displayName: "Donut Chart" },
  { value: "semi_donut", displayName: "Semi-Donut Chart" },
  { value: "nightingale", displayName: "Polar Rose (Nightingale)" },
  { value: "waffle", displayName: "Waffle 10x10 Grid" },
  { value: "mekko", displayName: "Marimekko Mosaic" },
  { value: "funnel", displayName: "Funnel Chart" },
  { value: "treemap", displayName: "Treemap" },
  { value: "sunburst", displayName: "Sunburst Chart" },
  { value: "radar", displayName: "Radar / Web Chart" },
  { value: "gauge", displayName: "Gauge Meter" },
  { value: "heatmap", displayName: "Heatmap Matrix" },
  { value: "word_cloud", displayName: "Word Cloud" },
  { value: "bump", displayName: "Rank Leaderboard" },
  { value: "decomposition_tree", displayName: "Decomposition Tree" },
  { value: "sankey", displayName: "Sankey Flow Diagram" },
  { value: "network", displayName: "Network Graph" },
  { value: "kpi_spark", displayName: "KPI Sparkline" },
  { value: "kpi_cards", displayName: "Multi-Row KPI Cards" },
  { value: "table", displayName: "Data Table" },
];

export class DocDashVisual implements IVisual {
  private readonly host: IVisualHost;
  private readonly selectionManager: ISelectionManager;
  private readonly root: HTMLElement;
  private readonly headerEl: HTMLElement;
  private readonly canvasEl: HTMLElement;
  private currentSettings: ChartSettings = {
    chartType: "bar",
    accentColor: "#2563EB",
    showValues: false,
    anchorZero: true,
  };

  constructor(options?: VisualConstructorOptions) {
    if (!options) {
      throw new Error("VisualConstructorOptions is required");
    }
    this.host = options.host;
    this.selectionManager = this.host.createSelectionManager();

    this.root = document.createElement("div");
    this.root.className = "docdash-pbi-root";

    this.headerEl = document.createElement("div");
    this.headerEl.className = "docdash-pbi-header";

    this.canvasEl = document.createElement("div");
    this.canvasEl.style.flex = "1";
    this.canvasEl.style.minHeight = "0";

    this.root.appendChild(this.headerEl);
    this.root.appendChild(this.canvasEl);
    options.element.appendChild(this.root);

    this.root.addEventListener("click", () => {
      this.selectionManager.clear().catch(() => {});
    });
  }

  private readSettings(dataView?: powerbi.DataView): ChartSettings {
    const objs = dataView?.metadata?.objects;
    const cfg = objs?.chartConfig as Record<string, unknown> | undefined;
    const chartType = typeof cfg?.chartType === "string" && cfg.chartType ? cfg.chartType : "bar";
    const fillObj = cfg?.accentColor as { solid?: { color?: string } } | undefined;
    const accentColor = fillObj?.solid?.color || "#2563EB";
    const showValues = typeof cfg?.showValues === "boolean" ? cfg.showValues : false;
    const anchorZero = typeof cfg?.anchorZero === "boolean" ? cfg.anchorZero : true;
    return { chartType, accentColor, showValues, anchorZero };
  }

  public update(options: VisualUpdateOptions): void {
    try {
      const vw = Math.max(160, Math.floor(options.viewport?.width || 400));
      const vh = Math.max(120, Math.floor(options.viewport?.height || 300));
      this.root.style.width = `${vw}px`;
      this.root.style.height = `${vh}px`;

      const dataView = options.dataViews?.[0];
      this.currentSettings = this.readSettings(dataView);
      const categorical = dataView?.categorical;
      const categoryCol = categorical?.categories?.[0];
      const measureCol = categorical?.values?.[0];
      const targetCol = categorical?.values?.[1];

      if (!categoryCol || !measureCol || !categoryCol.values.length) {
        this.headerEl.innerHTML = "";
        this.canvasEl.innerHTML =
          '<div class="docdash-pbi-empty">Drop a <b>Category</b> and <b>Values</b> column from the Data pane to render DocDash charts.</div>';
        return;
      }

      const measureName = measureCol.source?.displayName || "Value";
      const targetName = targetCol?.source?.displayName;
      const modeLabel = CHART_TYPE_OPTIONS.find((o) => o.value === this.currentSettings.chartType)?.displayName || this.currentSettings.chartType;

      this.headerEl.innerHTML = "";
      const metaSpan = document.createElement("span");
      metaSpan.textContent = `${measureName}${targetName ? ` vs ${targetName}` : ""}`;
      const badgeSpan = document.createElement("span");
      badgeSpan.className = "docdash-pbi-badge";
      badgeSpan.textContent = modeLabel;
      this.headerEl.appendChild(metaSpan);
      this.headerEl.appendChild(badgeSpan);

      const points: DataPoint[] = categoryCol.values.map((rawLabel, i) => {
        const selectionId = this.host
          .createSelectionIdBuilder()
          .withCategory(categoryCol, i)
          .createSelectionId();
        const rawVal = measureCol.values[i];
        const rawTarget = targetCol?.values?.[i];
        const highlightRaw = measureCol.highlights?.[i];
        return {
          index: i + 1,
          label: String(rawLabel ?? `Item ${i + 1}`),
          value: toNumeric(rawVal),
          target: rawTarget !== undefined && rawTarget !== null ? toNumeric(rawTarget) : undefined,
          highlight: highlightRaw !== undefined && highlightRaw !== null ? toNumeric(highlightRaw) : undefined,
          color: PALETTE[i % PALETTE.length],
          selectionId,
        };
      });

      const headerHeight = this.headerEl.offsetHeight || 22;
      const width = Math.max(160, vw);
      const height = Math.max(100, vh - headerHeight);

      renderDocDashChart(this.canvasEl, {
        chartType: this.currentSettings.chartType,
        data: points,
        width,
        height,
        accentColor: this.currentSettings.accentColor,
        showValues: this.currentSettings.showValues,
        anchorZero: this.currentSettings.anchorZero,
        measureName,
        targetName,
        onHover: (evt, point, extra) => {
          const items: powerbi.extensibility.VisualTooltipDataItem[] = [
            { displayName: point.label, value: formatCompact(point.value), header: measureName },
          ];
          if (point.target !== undefined && targetName) {
            items.push({ displayName: targetName, value: formatCompact(point.target) });
          }
          if (extra) {
            items.push({ displayName: "Detail", value: extra });
          }
          this.host.tooltipService.show({
            coordinates: [evt.clientX, evt.clientY],
            isTouchEvent: false,
            dataItems: items,
            identities: point.selectionId ? [point.selectionId] : [],
          });
        },
        onLeave: () => {
          this.host.tooltipService.hide({ immediately: true, isTouchEvent: false });
        },
        onSelect: (evt, point) => {
          evt.stopPropagation();
          if (point.selectionId) {
            this.selectionManager.select(point.selectionId, evt.ctrlKey || evt.metaKey).catch(() => {});
          }
        },
      });
    } catch (err) {
      this.canvasEl.innerHTML = `<div class="docdash-pbi-empty">Render error: ${String(err)}</div>`;
    }
  }

  public getFormattingModel(): powerbi.visuals.FormattingModel {
    const selectedTypeItem =
      CHART_TYPE_OPTIONS.find((opt) => opt.value === this.currentSettings.chartType) || CHART_TYPE_OPTIONS[0];

    const chartCard: powerbi.visuals.FormattingCard = {
      uid: "chartConfig_card",
      displayName: "Chart Display",
      groups: [
        {
          uid: "chartConfig_group",
          displayName: "DocDash Visual Settings",
          slices: [
            {
              uid: "chartConfig_chartType",
              displayName: "Visual Type",
              control: {
                type: "Dropdown" as powerbi.visuals.FormattingComponent.Dropdown,
                properties: {
                  descriptor: { objectName: "chartConfig", propertyName: "chartType" },
                  value: selectedTypeItem,
                  items: CHART_TYPE_OPTIONS,
                },
              },
            },
            {
              uid: "chartConfig_accentColor",
              displayName: "Accent Color",
              control: {
                type: "ColorPicker" as powerbi.visuals.FormattingComponent.ColorPicker,
                properties: {
                  descriptor: { objectName: "chartConfig", propertyName: "accentColor" },
                  value: { value: this.currentSettings.accentColor },
                },
              },
            },
            {
              uid: "chartConfig_showValues",
              displayName: "Show Data Labels",
              control: {
                type: "ToggleSwitch" as powerbi.visuals.FormattingComponent.ToggleSwitch,
                properties: {
                  descriptor: { objectName: "chartConfig", propertyName: "showValues" },
                  value: this.currentSettings.showValues,
                },
              },
            },
            {
              uid: "chartConfig_anchorZero",
              displayName: "Zero Baseline",
              control: {
                type: "ToggleSwitch" as powerbi.visuals.FormattingComponent.ToggleSwitch,
                properties: {
                  descriptor: { objectName: "chartConfig", propertyName: "anchorZero" },
                  value: this.currentSettings.anchorZero,
                },
              },
            },
          ],
        },
      ],
    };

    return { cards: [chartCard] };
  }
}
