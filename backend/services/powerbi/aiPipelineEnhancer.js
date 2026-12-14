const { generateWithFallback } = require('../aiProviders');
const { sanitizeName } = require('./tmdlBuilderHelpers');

const ALLOWED_FILTER_OPS = new Set(['equals', 'not_equals', 'contains', 'not_contains', 'gt', 'lt', 'gte', 'lte', 'not_empty']);

function validateAiMeasure(measure, tableColumnMap) {
  if (!measure || typeof measure !== 'object') return false;
  const tbl = String(measure.tableName || '').trim();
  const expr = String(measure.expression || '').trim();
  const rawName = String(measure.name || '').trim();
  if (!tbl || !expr || !rawName || !tableColumnMap.has(tbl)) return false;
  if (expr.length > 350 || /[\r\n]/.test(expr)) return false;

  const safeName = sanitizeName(rawName, 'AI_Metric', 34);
  if (expr.includes(`[${rawName}]`) || expr.includes(`[${safeName}]`)) return false;

  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    if (depth < 0) return false;
  }
  if (depth !== 0) return false;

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

function validateCleaningRules(rawRules, tableColumnMap) {
  const safe = { renameColumns: [], fillNulls: [], filterRows: [], roundDecimals: [] };
  if (!rawRules || typeof rawRules !== 'object') return safe;

  const hasCol = (tbl, col) => {
    const set = tableColumnMap.get(String(tbl || '').trim());
    return Boolean(set && set.has(String(col || '').trim()));
  };

  for (const r of Array.isArray(rawRules.renameColumns) ? rawRules.renameColumns : []) {
    if (hasCol(r?.tableName, r?.fromColumn) && String(r?.toColumn || '').trim()) {
      safe.renameColumns.push({
        tableName: String(r.tableName).trim(),
        fromColumn: String(r.fromColumn).trim(),
        toColumn: String(r.toColumn).trim().slice(0, 40),
      });
    }
  }
  for (const r of Array.isArray(rawRules.fillNulls) ? rawRules.fillNulls : []) {
    if (hasCol(r?.tableName, r?.column) && r?.value !== undefined && r?.value !== null) {
      safe.fillNulls.push({
        tableName: String(r.tableName).trim(),
        column: String(r.column).trim(),
        value: typeof r.value === 'number' ? r.value : String(r.value).slice(0, 100),
      });
    }
  }
  for (const r of Array.isArray(rawRules.filterRows) ? rawRules.filterRows : []) {
    if (hasCol(r?.tableName, r?.column) && ALLOWED_FILTER_OPS.has(r?.operator)) {
      safe.filterRows.push({
        tableName: String(r.tableName).trim(),
        column: String(r.column).trim(),
        operator: r.operator,
        value: r?.value !== undefined && r?.value !== null ? String(r.value).slice(0, 100) : '',
      });
    }
  }
  for (const r of Array.isArray(rawRules.roundDecimals) ? rawRules.roundDecimals : []) {
    if (hasCol(r?.tableName, r?.column)) {
      safe.roundDecimals.push({
        tableName: String(r.tableName).trim(),
        column: String(r.column).trim(),
        decimals: Math.min(6, Math.max(0, Number.parseInt(r.decimals, 10) || 0)),
      });
    }
  }
  return safe;
}

/**
 * Translates optional user prompts (or auto-enhancement) into strictly validated
 * cleaning rules, semantic join candidates, and custom DAX measures.
 */
async function enhancePipelineWithAI({ title, profiledTables, charts = [], aiStage = 'all', stagePrompts = {} }) {
  const emptyResult = {
    customCleaningRules: { renameColumns: [], fillNulls: [], filterRows: [], roundDecimals: [] },
    suggestedLinks: [],
    customMeasures: [],
    aiUsed: false,
  };
  if (!Array.isArray(profiledTables) || profiledTables.length === 0) {
    return emptyResult;
  }

  const tableColumnMap = new Map(
    profiledTables.map((t) => [t.tableName, new Set(t.columns.map((c) => c.colName))])
  );

  const schemaSummary = profiledTables.map((t) => ({
    tableName: t.tableName,
    title: t.displayTitle,
    columns: t.columns.map((c) => ({ name: c.colName, type: c.daxType, nullCount: c.nullCount })),
    sampleRows: t.rows.slice(0, 3),
  }));

  const chartTitles = charts.slice(0, 6).map((c) => c.title).filter(Boolean);
  const cleanPrompt = typeof stagePrompts?.clean === 'string' ? stagePrompts.clean.trim().slice(0, 400) : '';
  const relPrompt = typeof stagePrompts?.relationships === 'string' ? stagePrompts.relationships.trim().slice(0, 400) : '';
  const daxPrompt = typeof stagePrompts?.dax === 'string' ? stagePrompts.dax.trim().slice(0, 400) : '';

  const instructions = ['You are a Power BI Semantic Model & Data Engineering Architect.'];
  if (aiStage === 'clean' || aiStage === 'all') {
    instructions.push(
      '- "customCleaningRules": { "renameColumns": [{ "tableName", "fromColumn", "toColumn" }], "fillNulls": [{ "tableName", "column", "value" }], "filterRows": [{ "tableName", "column", "operator": "equals|not_equals|contains|not_contains|gt|lt|gte|lte|not_empty", "value" }], "roundDecimals": [{ "tableName", "column", "decimals" }] }.'
    );
  }
  if (aiStage === 'relationships' || aiStage === 'all') {
    instructions.push(
      '- "suggestedLinks": up to 4 semantic join candidates [{ "fromTable", "fromColumn", "toTable", "toColumn", "reason" }].'
    );
  }
  if (aiStage === 'dax' || aiStage === 'all') {
    instructions.push(
      '- "customMeasures": up to 4 business DAX measures [{ "name", "tableName", "expression", "formatString", "description" }] using exact \'TableName\'[ColumnName] syntax and standard DAX (SUM, AVERAGE, DIVIDE, CALCULATE, COUNTROWS).'
    );
  }
  instructions.push(
    'Honor explicit user instructions first. Never invent table or column names absent from the schema. Return valid JSON only.'
  );

  const userPayload = {
    reportTitle: title,
    requestedStage: aiStage,
    userInstructions: {
      cleaning: cleanPrompt || (aiStage === 'clean' ? 'Suggest helpful column renames or null fills' : 'None specified'),
      relationships: relPrompt || (aiStage === 'relationships' ? 'Suggest semantic links across tables' : 'None specified'),
      dax: daxPrompt || (aiStage === 'dax' ? 'Suggest useful business DAX KPIs' : 'None specified'),
    },
    chartTitles,
    tables: schemaSummary,
  };

  try {
    const result = await generateWithFallback(
      [
        { role: 'system', content: instructions.join('\n') },
        { role: 'user', content: JSON.stringify(userPayload) },
      ],
      { responseFormat: 'json', temperature: 0.1, maxTokens: 1100 }
    );

    const parsed = JSON.parse(result.content);
    const customCleaningRules =
      aiStage === 'clean' || aiStage === 'all'
        ? validateCleaningRules(parsed?.customCleaningRules, tableColumnMap)
        : emptyResult.customCleaningRules;

    const suggestedLinks =
      aiStage === 'relationships' || aiStage === 'all'
        ? (Array.isArray(parsed?.suggestedLinks) ? parsed.suggestedLinks : []).filter(
            (l) =>
              l &&
              tableColumnMap.has(l.fromTable) &&
              tableColumnMap.has(l.toTable) &&
              tableColumnMap.get(l.fromTable).has(l.fromColumn) &&
              tableColumnMap.get(l.toTable).has(l.toColumn)
          )
        : [];

    const customMeasures =
      aiStage === 'dax' || aiStage === 'all'
        ? (Array.isArray(parsed?.customMeasures) ? parsed.customMeasures : [])
            .filter((m) => validateAiMeasure(m, tableColumnMap))
            .slice(0, 4)
        : [];

    return {
      customCleaningRules,
      suggestedLinks,
      customMeasures,
      aiUsed: true,
      provider: result.provider,
      model: result.model,
    };
  } catch (err) {
    console.warn('[PowerBI AI Enhancer] Skipped AI suggestions:', err.message);
    return emptyResult;
  }
}

module.exports = {
  enhancePipelineWithAI,
  validateAiMeasure,
  validateCleaningRules,
};
