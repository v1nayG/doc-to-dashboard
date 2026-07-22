/**
 * aiService.js — AI Brain for DocDash
 *
 * Combines:
 *   1. Multi-provider & multi-model fallback via aiProviders.js (OpenRouter free pool -> Groq -> Gemini -> OpenAI)
 *   2. Parallel section processing + chunkMerger for large documents (>8,000 chars)
 *   3. RAG chunk filtering (ragService.js) for extracting dense financial/analytics data
 */

const { generateWithFallback } = require('./aiProviders');
const { buildRagContext } = require('./ragService');
const { mergeDashboards } = require('./chunkMerger');

const PARALLEL_THRESHOLD = 8000;
const MAX_SECTION_CHARS = 8000;
const MAX_PARALLEL_SECTIONS = 4;

const DASHBOARD_PROMPT = `
You are a data extraction and dashboard generation expert.

Analyze this document carefully and extract ALL meaningful numerical data.
Return a valid JSON object with EXACTLY this structure:

{
  "document_type": "Invoice | Financial Report | Bank Statement | Survey | Sales Report | Research Paper | Other",
  "title": "A short descriptive title for this document",
  "summary": "2-3 sentence summary of what this document contains and key insights",
  "kpis": [
    { "label": "KPI Name", "value": "123", "unit": "₹ or % or units or empty string", "trend": "up | down | neutral" }
  ],
  "charts": [
    {
      "id": "chart_1",
      "type": "bar | line | pie | area",
      "title": "Chart Title",
      "description": "What this chart shows",
      "data": [
        { "label": "Label", "value": 123 }
      ]
    }
  ],
  "tables": [
    {
      "title": "Table Title",
      "headers": ["Column1", "Column2", "Column3"],
      "rows": [["value1", "value2", "value3"]]
    }
  ]
}

For Bank Statements specifically, include:
- KPIs: Total Spent, Total Received, Net Balance, Largest Transaction, Total Transactions, Avg Transaction Value
- Charts:
  1. Monthly Spending — bar chart grouped by month
  2. Top 10 Merchants by spend — bar chart
  3. Credit vs Debit — pie chart with 2 slices only
  4. Monthly Income vs Spending — area or line chart
- Tables:
  1. Top 20 largest transactions (Date, Description, Amount, Type)
  2. Monthly Summary (Month, Total Spent, Total Received, Net)

Rules:
- Extract ALL transactions visible in the text
- Use ₹ as currency unit for Indian documents
- All "value" fields in chart data arrays MUST be numbers, not strings
- Include at least 4 charts and 2 tables for bank statements
- Return ONLY valid JSON — no markdown, no backticks, no explanation
`;

const parseDashboardResponse = content => {
  const raw = content
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const result = JSON.parse(raw);
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('AI response must be a dashboard object');
  }
  if (!Array.isArray(result.kpis) || !Array.isArray(result.charts) || !Array.isArray(result.tables)) {
    throw new Error('AI response is missing dashboard sections');
  }
  return result;
};

const splitIntoSections = (text, maxChars = MAX_SECTION_CHARS, maxSections = MAX_PARALLEL_SECTIONS) => {
  if (text.length <= maxChars) return [text];

  const sections = [];
  let start = 0;

  while (start < text.length && sections.length < maxSections) {
    let end = start + maxChars;

    if (end < text.length) {
      const paraBreak = text.lastIndexOf('\n\n', end);
      const lineBreak = text.lastIndexOf('\n', end);
      const breakAt = paraBreak > start + maxChars * 0.5 ? paraBreak :
                      lineBreak > start + maxChars * 0.5 ? lineBreak : end;
      end = breakAt;
    }

    const section = text.substring(start, Math.min(end, text.length)).trim();
    if (section.length > 50) sections.push(section);
    start = end;
  }

  if (start < text.length && sections.length > 0) {
    sections[sections.length - 1] += '\n\n' + text.substring(start).trim();
  }

  return sections;
};

const callDashboardAI = async (userContent) => {
  const result = await generateWithFallback([
    { role: 'system', content: DASHBOARD_PROMPT },
    { role: 'user', content: userContent }
  ], {
    maxTokens: 8192,
    temperature: 0.1,
    validate: parseDashboardResponse
  });
  return {
    ...parseDashboardResponse(result.content),
    aiProvider: result.provider,
    aiModel: result.model
  };
};

const processDocument = async (text, fileName) => {
  const startTime = Date.now();
  console.log(`\n📄 [DocDash] Processing "${fileName}" (${text.length} chars)`);

  try {
    if (text.length <= PARALLEL_THRESHOLD) {
      const { context, stats } = buildRagContext(text, fileName);
      const userContent = `Analyze this document and extract dashboard data.\n\nFile: ${fileName}\n\nDocument content:\n${context}`;
      const result = await callDashboardAI(userContent);
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`✅ Done in ${elapsed}s | provider=${result.aiProvider} (${result.aiModel}) | RAG: ${stats.ragUsed ? `${stats.retrievedChunks}/${stats.totalChunks} chunks` : 'full text'}`);
      return result;
    }

    const sections = splitIntoSections(text);
    console.log(`[Route] Large document → parallel path (${sections.length} sections)`);

    const sectionPromises = sections.map(async (section, i) => {
      const { context } = buildRagContext(section, fileName, { chunkSize: 1200, topK: 5 });
      const userContent = `Analyze this document section and extract ALL data for a dashboard.\n\nFile: ${fileName} (Part ${i + 1} of ${sections.length})\n\nContent:\n${context}`;
      return callDashboardAI(userContent);
    });

    const settledResults = await Promise.allSettled(sectionPromises);
    const { dashboard, failedSections, totalSections } = mergeDashboards(settledResults, fileName);
    const firstSucceeded = settledResults.find(r => r.status === 'fulfilled')?.value;
    if (firstSucceeded) {
      dashboard.aiProvider = firstSucceeded.aiProvider;
      dashboard.aiModel = firstSucceeded.aiModel;
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`✅ Done in ${elapsed}s | ${totalSections - failedSections}/${totalSections} sections succeeded`);
    return dashboard;
  } catch (error) {
    console.error('AI dashboard extraction failed:', error.message);
    throw new Error(`AI processing failed: ${error.message}`);
  }
};

const extractDashboardData = processDocument;

module.exports = { extractDashboardData, processDocument, parseDashboardResponse };
