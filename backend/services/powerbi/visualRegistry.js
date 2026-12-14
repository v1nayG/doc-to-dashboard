const CUSTOM_VISUAL_GUID = 'docdashUniversal8F4C2A9B1E7D';
const CUSTOM_VISUAL_VERSION = '1.0.0.0';

/**
 * Unified mapping for all 42 DocDash visualization IDs -> native Power BI visual types
 * and/or the bundled DocDash Universal TypeScript custom visual (.pbiviz).
 *
 * Native visual types and role contracts match Microsoft's official PBIR schema:
 * - clusteredColumnChart / clusteredBarChart / lineChart / areaChart / pieChart /
 *   donutChart / funnel / waterfallChart / ribbonChart -> Category + Y
 * - treemap -> Group + Values
 * - gauge -> Y
 * - scatterChart -> Category + X + Y
 * - card -> Values
 * - tableEx -> Values
 */
const VISUAL_MAPPINGS = {
  bar:               { nativeType: 'clusteredColumnChart', preferCustom: false },
  horizontal_bar:    { nativeType: 'clusteredBarChart',    preferCustom: false },
  line:              { nativeType: 'lineChart',            preferCustom: false },
  area:              { nativeType: 'areaChart',            preferCustom: false },
  step_line:         { nativeType: 'lineChart',            preferCustom: true },
  combo:             { nativeType: 'clusteredColumnChart', preferCustom: true },
  ribbon:            { nativeType: 'ribbonChart',          preferCustom: false },
  stream:            { nativeType: 'areaChart',            preferCustom: true },
  control_band:      { nativeType: 'lineChart',            preferCustom: true },
  stacked_100:       { nativeType: 'clusteredBarChart',    preferCustom: true },
  waterfall:         { nativeType: 'waterfallChart',       preferCustom: false },
  lollipop:          { nativeType: 'clusteredColumnChart', preferCustom: true },
  dot_plot:          { nativeType: 'scatterChart',         preferCustom: true },
  dumbbell:          { nativeType: 'clusteredBarChart',    preferCustom: true },
  slope:             { nativeType: 'lineChart',            preferCustom: true },
  bullet:            { nativeType: 'clusteredBarChart',    preferCustom: true },
  butterfly:         { nativeType: 'clusteredBarChart',    preferCustom: true },
  pareto:            { nativeType: 'clusteredColumnChart', preferCustom: true },
  histogram:         { nativeType: 'clusteredColumnChart', preferCustom: true },
  box_plot:          { nativeType: 'clusteredColumnChart', preferCustom: true },
  scatter:           { nativeType: 'scatterChart',         preferCustom: false },
  gantt:             { nativeType: 'clusteredBarChart',    preferCustom: true },
  pie:               { nativeType: 'pieChart',             preferCustom: false },
  donut:             { nativeType: 'donutChart',           preferCustom: false },
  semi_donut:        { nativeType: 'donutChart',           preferCustom: true },
  nightingale:       { nativeType: 'pieChart',             preferCustom: true },
  waffle:            { nativeType: 'treemap',              preferCustom: true },
  mekko:             { nativeType: 'treemap',              preferCustom: true },
  funnel:            { nativeType: 'funnel',               preferCustom: false },
  treemap:           { nativeType: 'treemap',              preferCustom: false },
  sunburst:          { nativeType: 'donutChart',           preferCustom: true },
  radar:             { nativeType: 'lineChart',            preferCustom: true },
  gauge:             { nativeType: 'gauge',                preferCustom: false },
  heatmap:           { nativeType: 'treemap',              preferCustom: true },
  word_cloud:        { nativeType: 'treemap',              preferCustom: true },
  bump:              { nativeType: 'clusteredBarChart',    preferCustom: true },
  decomposition_tree:{ nativeType: 'treemap',              preferCustom: true },
  sankey:            { nativeType: 'funnel',               preferCustom: true },
  network:           { nativeType: 'scatterChart',         preferCustom: true },
  kpi_spark:         { nativeType: 'lineChart',            preferCustom: true },
  kpi_cards:         { nativeType: 'multiRowCard',         preferCustom: false },
  table:             { nativeType: 'tableEx',              preferCustom: false },
};

/**
 * Resolves how a DocDash chart should be emitted in PBIR based on export mode.
 * @param {string} visualId
 * @param {'hybrid'|'native'|'custom'} mode
 */
function resolvePowerBiVisual(visualId, mode = 'hybrid') {
  const normalizedId = VISUAL_MAPPINGS[visualId] ? visualId : 'bar';
  const entry = VISUAL_MAPPINGS[normalizedId];
  const useCustom = mode === 'custom' || (mode === 'hybrid' && entry.preferCustom);
  return {
    docdashType: normalizedId,
    useCustom,
    visualType: useCustom ? CUSTOM_VISUAL_GUID : entry.nativeType,
    nativeFallbackType: entry.nativeType,
  };
}

module.exports = {
  CUSTOM_VISUAL_GUID,
  CUSTOM_VISUAL_VERSION,
  VISUAL_MAPPINGS,
  resolvePowerBiVisual,
};
