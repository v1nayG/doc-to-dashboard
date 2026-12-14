const { generateWithFallback } = require('../aiProviders');
const { sanitizeName } = require('./tmdlBuilderHelpers');

function validateAiMeasure(measure, tableColumnMap) {
  if (!measure || typeof measure !== 'object') return false;
  const tbl = String(measure.tableName || '').trim();
  const expr = String(measure.expression || '').trim();
  const rawName = String(measure.name || '').trim();
  if (!tbl || !expr || !rawName || !tableColumnMap.has(tbl)) return false;
  if (expr.length > 350 || /[\r\n]/.test(expr)) return false;

  const safeName = sanitizeName(rawName, 'AI_Metric', 34);
  if (expr.includes(`[${rawName}]`) || expr.includes(`[${safeName}]`)) return false; // prevent self-reference cycles

  // Balanced parentheses check
  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    if (depth < 0) return false;
  }
  if (depth !== 0) return false;

  // Verify every 'Table'[Column] reference exists in the model
  const colSet = tableColumnMap.get(tbl);
  const refs = [...expr.matchAll(/'([^']+)'\[([^\]]+)\]/g)];
  if (refs.length === 0) return false;
  for (const [, refTable, refCol] of refs) {
    const targetCols = tableColumnMap.get(refTable);
    if (!targetCols || !targetCols.has(refCol)) {
      if (refTable !== tbl || !colSet.has(refCol)) return false;
    }
  }
  return true;
}

/**
 * Uses the configured multi-provider AI router to propose semantic cross-table links
 * and domain-specific DAX measures from compact table schemas + 3 sample rows.
 * Never throws; degrades gracefully to empty suggestions if AI is disabled/unavailable.
 */
async function enhancePipelineWithAI({ title, profiledTables, charts = [] }) {
  if (!Array.isArray(profiledTables) || profiledTables.length === 0) {
    return { suggestedLinks: [], customMeasures: [], aiUsed: false };
  }

  const tableColumnMap = new Map(
    profiledTables.map((t) => [t.tableName, new Set(t.columns.map((c) => c.colName))])
  );

  const schemaSummary = profiledTables.map((t) => ({
    tableName: t.tableName,
    title: t.displayTitle,
    columns: t.columns.map((c) => ({ name: c.colName, type: c.daxType })),
    sampleRows: t.rows.slice(0, 3),
  }));

  const chartTitles = charts.slice(0, 6).map((c) => c.title).filter(Boolean);

  const systemPrompt =
    'You are a Power BI Semantic Model & DAX Architect. Given compact table schemas and sample rows, return strict JSON with:\n' +
    '1. "suggestedLinks": up to 3 semantic join candidates [{ "fromTable", "fromColumn", "toTable", "toColumn", "reason" }] only when two tables share a logical key.\n' +
    '2. "customMeasures": up to 3 useful business DAX measures [{ "name", "tableName", "expression", "formatString", "description }] using exact \'TableName\'[ColumnName] syntax and standard DAX (SUM, AVERAGE, DIVIDE, CALCULATE, COUNTROWS).\n' +
    'Never invent table or column names that are not in the provided schema.';

  const userPrompt = JSON.stringify({
    reportTitle: title,
    chartTitles,
    tables: schemaSummary,
  });

  try {
    const result = await generateWithFallback(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      { responseFormat: 'json', temperature: 0.1, maxTokens: 900 }
    );

    const parsed = JSON.parse(result.content);
    const suggestedLinks = (Array.isArray(parsed?.suggestedLinks) ? parsed.suggestedLinks : []).filter(
      (l) =>
        l &&
        tableColumnMap.has(l.fromTable) &&
        tableColumnMap.has(l.toTable) &&
        tableColumnMap.get(l.fromTable).has(l.fromColumn) &&
        tableColumnMap.get(l.toTable).has(l.toColumn)
    );

    const customMeasures = (Array.isArray(parsed?.customMeasures) ? parsed.customMeasures : [])
      .filter((m) => validateAiMeasure(m, tableColumnMap))
      .slice(0, 3);

    return {
      suggestedLinks,
      customMeasures,
      aiUsed: true,
      provider: result.provider,
      model: result.model,
    };
  } catch (err) {
    console.warn('[PowerBI AI Enhancer] Skipped AI suggestions:', err.message);
    return { suggestedLinks: [], customMeasures: [], aiUsed: false };
  }
}

module.exports = {
  enhancePipelineWithAI,
  validateAiMeasure,
};
