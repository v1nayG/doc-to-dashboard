const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const JSZip = require('jszip');

const { createCsvRowParser, createCsvSource } = require('../services/powerbi/datasets/csvSource');
const { createJsonSource, flattenRecord } = require('../services/powerbi/datasets/jsonSource');
const { createXlsxSource, serialToIsoDate } = require('../services/powerbi/datasets/xlsxSource');
const { createMcpSource, assertAllowedMcpUrl, parseSseJson, isPrivateAddress } = require('../services/powerbi/datasets/mcpSource');
const { openDatasetSources } = require('../services/powerbi/datasets');
const { persistUploadedDataset, resolveStoredDataset, isTabularUpload } = require('../services/powerbi/datasetRegistry');
const { stageDatasetTable, csvCell } = require('../services/powerbi/dataStaging');
const { buildSemanticModel, DATA_FOLDER_PARAMETER } = require('../services/powerbi/tmdlBuilder');
const { buildDimCalendar } = require('../services/powerbi/relationshipDetector');
const {
  buildPowerBiProject,
  exportPowerBiProjectToFile,
  exportPowerBiProjectBuffer,
  previewPowerBiPipeline,
  DATA_DIR_NAME,
  LAUNCHER_NAME,
} = require('../services/powerbi/pbipPackager');
const { enqueuePowerBiExport, getPowerBiExportJob, openExportArtifact } = require('../services/powerbi/exportJobs');

let tmpRoot;
before(async () => {
  tmpRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'docdash-pbi-test-'));
  process.env.DATASET_STORE_DIR = path.join(tmpRoot, 'datasets');
  process.env.POWERBI_EXPORT_DIR = path.join(tmpRoot, 'exports');
});
after(async () => {
  await fs.promises.rm(tmpRoot, { recursive: true, force: true });
});

const writeCsv = async (name, lines) => {
  const file = path.join(tmpRoot, name);
  await fs.promises.writeFile(file, lines.join('\r\n'), 'utf8');
  return file;
};

const collect = async (source) => {
  const { headers, rows } = await source.open();
  const out = [];
  for await (const row of rows) out.push(row);
  return { headers, rows: out };
};

async function writeLargeCsv(name, rowCount) {
  const file = path.join(tmpRoot, name);
  const stream = fs.createWriteStream(file);
  stream.write('\ufeffOrderDate,Region,Amount,Units,Notes\r\n');
  const regions = ['NA', 'EMEA', 'APAC', 'LATAM'];
  for (let i = 0; i < rowCount; i += 1) {
    const date = new Date(Date.UTC(2022, 0, 1) + (i % 900) * 86400000).toISOString().slice(0, 10);
    const notes = i % 500 === 0 ? '"multi, line ""quoted"" note"' : '';
    const amount = i === 8 ? 'not-a-number' : `$${(i * 1.25).toFixed(2)}`;
    if (!stream.write(`${date},${regions[i % 4]},${amount},${i % 13},${notes}\r\n`)) {
      await new Promise((resolve) => stream.once('drain', resolve));
    }
  }
  stream.end();
  await new Promise((resolve) => stream.on('finish', resolve));
  return file;
}

describe('Streaming CSV connector', () => {
  it('parses quoted fields, escaped quotes, embedded newlines, CRLF and BOM across chunk boundaries', () => {
    const text = '\ufeffa,b,c\r\n1,"x, y","he said ""hi"""\r\n2,"multi\nline",3\n';
    const expected = [
      ['a', 'b', 'c'],
      ['1', 'x, y', 'he said "hi"'],
      ['2', 'multi\nline', '3'],
    ];
    for (const chunkSize of [1, 2, 3, 5, 7, 1000]) {
      const parser = createCsvRowParser();
      const rows = [];
      for (let i = 0; i < text.length; i += chunkSize) rows.push(...parser.push(text.slice(i, i + chunkSize)));
      rows.push(...parser.finish());
      assert.deepEqual(rows, expected, `chunk size ${chunkSize}`);
    }
  });

  it('streams a file with header detection and skips blank lines', async () => {
    const file = await writeCsv('small.csv', ['', 'Region,Sales', 'NA,10', '', 'EMEA,20', '']);
    const { headers, rows } = await collect(createCsvSource({ filePath: file, name: 'Small' }));
    assert.deepEqual(headers, ['Region', 'Sales']);
    assert.deepEqual(rows, [['NA', '10'], ['EMEA', '20']]);
  });
});

describe('JSON / NDJSON connector', () => {
  it('flattens nested records into a stable column union and streams NDJSON line by line', async () => {
    assert.deepEqual(flattenRecord({ a: 1, b: { c: 2, d: [1, 2] } }), { a: 1, 'b.c': 2, 'b.d': '[1,2]' });

    const file = path.join(tmpRoot, 'events.ndjson');
    await fs.promises.writeFile(file, '{"id":1,"meta":{"region":"NA"}}\n\n{"id":2,"amount":5}\n', 'utf8');
    const { headers, rows } = await collect(createJsonSource({ filePath: file, name: 'Events' }));
    assert.deepEqual(headers, ['id', 'meta.region', 'amount']);
    assert.deepEqual(rows, [[1, 'NA', ''], [2, '', 5]]);

    const wrapped = path.join(tmpRoot, 'wrapped.json');
    await fs.promises.writeFile(wrapped, JSON.stringify({ status: 'ok', data: [{ k: 'a' }, { k: 'b' }] }), 'utf8');
    const parsed = await collect(createJsonSource({ filePath: wrapped, name: 'Wrapped' }));
    assert.deepEqual(parsed.rows, [['a'], ['b']]);
  });
});

describe('XLSX connector', () => {
  it('reads date-formatted cells as calendar dates regardless of server timezone', async () => {
    const xlsx = require('xlsx');
    const sheet = xlsx.utils.aoa_to_sheet([['When', 'Amount'], [45296, 10], [45297, 20]]);
    sheet.B1.v = 'Amount';
    for (const addr of ['A2', 'A3']) {
      sheet[addr].t = 'n';
      sheet[addr].z = 'yyyy-mm-dd';
    }
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, sheet, 'Data');
    const file = path.join(tmpRoot, 'dates.xlsx');
    xlsx.writeFile(workbook, file, { cellDates: false });

    assert.equal(serialToIsoDate(45296), '2024-01-05');
    const { headers, rows } = await collect(createXlsxSource({ filePath: file, name: 'Dates', sheetName: 'Data' }));
    assert.deepEqual(headers, ['When', 'Amount']);
    assert.deepEqual(rows, [['2024-01-05', 10], ['2024-01-06', 20]]);
  });
});

describe('Generic MCP connector', () => {
  let server;
  let baseUrl;
  const calls = [];

  before(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        const msg = JSON.parse(body);
        calls.push({ method: msg.method, headers: req.headers, params: msg.params });
        if (!msg.id) {
          res.writeHead(202).end();
          return;
        }
        if (msg.method === 'initialize') {
          res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 'sess-1' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'fake' } } }));
          return;
        }
        if (msg.method === 'tools/call') {
          const { name, arguments: args } = msg.params;
          if (name === 'cursor_tool') {
            const page = args.cursor === 'p2' ? 2 : args.cursor === 'p3' ? 3 : 1;
            const payload = {
              records: Array.from({ length: 2 }, (_, i) => ({ id: (page - 1) * 2 + i + 1, region: page % 2 ? 'NA' : 'EMEA' })),
              paging: { next: page < 3 ? `p${page + 1}` : null },
            };
            // Page 2 streams back as SSE to cover both transports.
            if (page === 2) {
              res.writeHead(200, { 'content-type': 'text/event-stream' });
              res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } })}\n\n`);
              return;
            }
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { structuredContent: payload } }));
            return;
          }
          if (name === 'offset_tool') {
            const total = 7;
            const rows = Array.from({ length: Math.max(0, Math.min(args.limit, total - args.offset)) }, (_, i) => ({ n: args.offset + i }));
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify(rows) }] } }));
            return;
          }
          if (name === 'broken_tool') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: 'boom' }] } }));
            return;
          }
          if (name === 'redirect_tool') {
            res.writeHead(307, { location: 'http://169.254.169.254/latest/meta-data/' });
            res.end();
            return;
          }
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } }));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/mcp`;
  });
  after(() => new Promise((resolve) => server.close(resolve)));

  it('refuses hosts outside MCP_ALLOWED_HOSTS, private destinations under wildcard, and metadata endpoints', () => {
    assert.throws(() => assertAllowedMcpUrl('http://127.0.0.1/mcp', ''), /disabled|not allowed/);
    assert.throws(() => assertAllowedMcpUrl('http://evil.example/mcp', 'data.corp.local'), /not in MCP_ALLOWED_HOSTS/);
    assert.throws(() => assertAllowedMcpUrl('http://169.254.169.254/latest', '*'), /not allowed/);
    assert.throws(() => assertAllowedMcpUrl('http://10.0.0.5/mcp', '*'), /not allowed/);
    assert.throws(() => assertAllowedMcpUrl('http://[::ffff:127.0.0.1]/mcp', '*'), /not allowed/);
    assert.throws(() => assertAllowedMcpUrl('ftp://data.corp.local/mcp', '*'), /http or https/);
    assert.ok(assertAllowedMcpUrl('https://api.data.corp.local/mcp', 'data.corp.local'));
    assert.ok(assertAllowedMcpUrl('http://10.0.0.5/mcp', '10.0.0.5'), 'explicit allowlist entries may be private');
    assert.equal(isPrivateAddress('192.168.1.10'), true);
    assert.equal(isPrivateAddress('fd12::1'), true);
    assert.equal(isPrivateAddress('8.8.8.8'), false);
    assert.deepEqual(parseSseJson('data: {"a":1}\n\n: keepalive\n\ndata: not-json\n\n'), [{ a: 1 }]);
  });

  it('does not follow redirects issued by an allowed MCP server', async () => {
    const source = createMcpSource({ url: baseUrl, tool: 'redirect_tool' }, { allowedHosts: '127.0.0.1' });
    await assert.rejects(collect(source), /redirect/);
  });

  it('initializes a session, follows cursor pagination across JSON and SSE replies, and forwards auth headers', async () => {
    calls.length = 0;
    const source = createMcpSource(
      {
        url: baseUrl,
        tool: 'cursor_tool',
        headers: { authorization: 'Bearer secret' },
        rowsPath: 'records',
        pagination: { mode: 'cursor', cursorArgument: 'cursor', cursorPath: 'paging.next' },
      },
      { allowedHosts: '127.0.0.1' }
    );
    const { headers, rows } = await collect(source);
    assert.deepEqual(headers, ['id', 'region']);
    assert.deepEqual(rows.map((r) => r[0]), [1, 2, 3, 4, 5, 6]);
    assert.equal(calls[0].method, 'initialize');
    assert.equal(calls[1].method, 'notifications/initialized');
    const toolCalls = calls.filter((c) => c.method === 'tools/call');
    assert.equal(toolCalls.length, 3);
    assert.ok(toolCalls.every((c) => c.headers.authorization === 'Bearer secret'));
    assert.equal(toolCalls[2].headers['mcp-session-id'], 'sess-1');
    assert.equal(toolCalls[1].params.arguments.cursor, 'p2');
  });

  it('supports offset pagination with maxRows caps and surfaces tool errors', async () => {
    const offsetSource = createMcpSource(
      { url: baseUrl, tool: 'offset_tool', pagination: { mode: 'offset', pageSize: 3 } },
      { allowedHosts: '127.0.0.1' }
    );
    const all = await collect(offsetSource);
    assert.deepEqual(all.rows.map((r) => r[0]), [0, 1, 2, 3, 4, 5, 6]);

    const capped = createMcpSource(
      { url: baseUrl, tool: 'offset_tool', pagination: { mode: 'offset', pageSize: 3, maxRows: 4 } },
      { allowedHosts: '127.0.0.1' }
    );
    assert.equal((await collect(capped)).rows.length, 4);

    const broken = createMcpSource({ url: baseUrl, tool: 'broken_tool' }, { allowedHosts: '127.0.0.1' });
    await assert.rejects(collect(broken), /MCP tool reported an error: boom/);
  });
});

describe('Dataset registry', () => {
  it('persists tabular uploads per user and only resolves them for the owner by id', async () => {
    const upload = await writeCsv('upload.csv', ['Region,Sales', 'NA,1']);
    assert.equal(isTabularUpload('report.pdf'), false);
    const descriptor = await persistUploadedDataset({ userId: 'user-a', filePath: upload, originalName: 'sales.csv', size: 20 });
    assert.equal(descriptor.kind, 'file');
    assert.equal(descriptor.format, 'csv');
    assert.ok(await resolveStoredDataset({ userId: 'user-a', id: descriptor.id }));
    assert.equal(await resolveStoredDataset({ userId: 'user-b', id: descriptor.id }), null);
    assert.equal(await resolveStoredDataset({ userId: 'user-a', id: '../../etc/passwd' }), null);

    const { sources, skipped } = await openDatasetSources({
      userId: 'user-b',
      dashboard: { datasetSources: [descriptor] },
      pipelineConfig: { datasetSources: [{ kind: 'file', id: descriptor.id, path: upload }] },
    });
    assert.equal(sources.length, 0);
    assert.equal(skipped.length, 1);
  });
});

describe('Streaming data staging', () => {
  it('keeps small sources inline and streams large sources to a typed CSV data file with bounded memory', async () => {
    const small = await writeCsv('inline.csv', ['Region,Sales', 'US,"$1,200"', 'EMEA,900']);
    const inline = await stageDatasetTable({
      source: createCsvSource({ filePath: small, name: 'Inline Table' }),
      tablePrefix: 'Dataset_1',
      usedTableNames: new Set(),
      workDir: path.join(tmpRoot, 'stage-small'),
    });
    assert.equal(inline.isFileBacked, false);
    assert.equal(inline.rowCount, 2);
    assert.deepEqual(inline.rows, [['US', 1200], ['EMEA', 900]]);

    const rowCount = 60000;
    const big = await writeLargeCsv('big.csv', rowCount);
    const workDir = path.join(tmpRoot, 'stage-big');
    const progress = [];
    const staged = await stageDatasetTable({
      source: createCsvSource({ filePath: big, name: 'Sales Fact' }),
      tablePrefix: 'Dataset_1',
      usedTableNames: new Set(),
      workDir,
      customRules: {
        fillNulls: [{ tableName: 'Sales_Fact', column: 'Notes', value: 'n/a' }],
        filterRows: [{ tableName: 'Sales_Fact', column: 'Region', operator: 'not_equals', value: 'LATAM' }],
        renameColumns: [{ tableName: 'Sales_Fact', fromColumn: 'Amount', toColumn: 'Revenue' }],
      },
      limits: { inlineRowLimit: 1000, sampleRows: 2000, dedupMaxRows: 5000 },
      onProgress: (p) => progress.push(p),
    });

    assert.equal(staged.isFileBacked, true);
    assert.equal(staged.rowCount, rowCount * 3 / 4);
    assert.ok(progress.length > 0);
    assert.deepEqual(staged.columns.map((c) => `${c.colName}:${c.daxType}`), [
      'OrderDate:DATETIME', 'Region:STRING', 'Revenue:DOUBLE', 'Units:INTEGER', 'Notes:STRING',
    ]);
    assert.ok(staged.cleaningLog.some((l) => /did not match the inferred column type/.test(l)));
    assert.ok(staged.cleaningLog.some((l) => /Duplicate detection stopped/.test(l)));
    assert.deepEqual(staged.dateRanges.OrderDate, { min: '2022-01-01', max: '2024-06-17' });
    assert.ok(staged.rows.length <= 200);

    const content = await fs.promises.readFile(staged.dataFile, 'utf8');
    const lines = content.split('\r\n').filter(Boolean);
    assert.equal(lines[0], '\ufeffOrderDate,Region,Revenue,Units,Notes');
    assert.equal(lines.length - 1, staged.rowCount);
    assert.ok(!lines.some((l) => l.includes(',LATAM,')));
    assert.ok(lines.some((l) => l.endsWith(',n/a')));
    assert.ok(lines.some((l) => l.includes('"multi, line ""quoted"" note"')));
    assert.ok(!content.includes('not-a-number'));
    assert.equal(csvCell('a"b'), '"a""b"');

    // Region repeats across the file even though a tiny sample could look unique.
    const regionCol = staged.columns.find((c) => c.colName === 'Region');
    assert.equal(regionCol.isUniqueFull, false);
    assert.equal(regionCol.isKeyCandidate, false);
  });

  it('releases the source stream when truncated by a row cap', async () => {
    const big = await writeLargeCsv('truncate.csv', 20000);
    const source = createCsvSource({ filePath: big, name: 'Truncate' });
    const originalOpen = source.open.bind(source);
    let stream;
    source.open = async () => {
      const originalCreate = fs.createReadStream;
      fs.createReadStream = (...args) => {
        stream = originalCreate(...args);
        return stream;
      };
      try {
        return await originalOpen();
      } finally {
        fs.createReadStream = originalCreate;
      }
    };
    const staged = await stageDatasetTable({
      source,
      tablePrefix: 'Dataset_1',
      usedTableNames: new Set(),
      workDir: path.join(tmpRoot, 'stage-truncate'),
      limits: { inlineRowLimit: 100, sampleRows: 50, maxRows: 500 },
    });
    assert.equal(staged.rowCount, 500);
    assert.ok(staged.cleaningLog.some((l) => /Stopped after 500 rows/.test(l)));
    assert.equal(stream.destroyed, true);
    assert.equal(staged.columns[0].isUniqueFull, false, 'truncated scans never prove uniqueness');
  });

  it('builds file-backed TMDL partitions, the data-folder parameter, and a calendar from streamed ranges', async () => {
    const big = await writeLargeCsv('model.csv', 3000);
    const staged = await stageDatasetTable({
      source: createCsvSource({ filePath: big, name: 'Regional Summary' }),
      tablePrefix: 'Dataset_1',
      usedTableNames: new Set(),
      workDir: path.join(tmpRoot, 'stage-model'),
      limits: { inlineRowLimit: 500 },
    });

    const dashboard = {
      title: 'Model Test',
      kpis: [],
      charts: [],
      tables: [{ title: 'Regional Summary', headers: ['Region', 'Deals'], rows: [['NA', 1], ['EMEA', 2]] }],
    };
    const { files, modelMeta } = buildSemanticModel(dashboard, {}, { stagedTables: [staged] });

    // Inline table keeps the original name; the streamed table is renamed on collision and its M regenerated.
    assert.ok(modelMeta.tableNames.includes('Regional_Summary'));
    const streamed = modelMeta.tableMeta.find((t) => t.isFileBacked);
    assert.equal(streamed.tableName, 'Regional_Summary_2');
    const tmdl = files[`definition/tables/${streamed.tableName}.tmdl`];
    assert.ok(tmdl.includes(`partition ${streamed.tableName} = m`));
    assert.ok(tmdl.includes(`Csv.Document(File.Contents(${DATA_FOLDER_PARAMETER} & "\\Regional_Summary.csv")`));
    assert.ok(tmdl.includes('Table.TransformColumnTypes'));
    assert.ok(!tmdl.includes('DATATABLE'));
    // Import partitions bind by query column name; calculated tables keep the DAX [Col] form.
    assert.ok(tmdl.includes('\t\tsourceColumn: Region\n'));
    assert.ok(!tmdl.includes('sourceColumn: [Region]'));
    assert.ok(files['definition/tables/Regional_Summary.tmdl'].includes('sourceColumn: [Region]'));
    assert.ok(files['definition/expressions.tmdl'].includes(`expression ${DATA_FOLDER_PARAMETER} = "C:\\DocDashData" meta [IsParameterQuery=true`));
    assert.ok(files['definition/model.tmdl'].includes(`ref expression ${DATA_FOLDER_PARAMETER}`));
    assert.equal(modelMeta.dataFiles.length, 1);
    assert.equal(modelMeta.profilingSummary.totalRows, 3000 + 2);

    const cal = buildDimCalendar([{ columns: [{ isDate: true }], rows: [], dateRanges: { OrderDate: { min: '2022-01-01', max: '2024-06-18' } } }]);
    assert.equal(cal.rows[0][0], '2022-01-01');
    assert.equal(cal.rows[cal.rows.length - 1][0], '2024-06-18');
    assert.equal(cal.rowCount, 900);
    assert.ok(modelMeta.relationships.some((r) => r.fromTable === streamed.tableName && r.toTable === 'Dim_Calendar'));

    // A streamed table whose key only *looks* unique in the sample must never become the one-side.
    const dimTable = { title: 'Region Owners', headers: ['Region', 'Owner'], rows: [['NA', 'A'], ['EMEA', 'B'], ['APAC', 'C'], ['LATAM', 'D']] };
    const factSampleUnique = {
      ...staged,
      tableName: 'Fact_Sampled',
      rows: [['2022-01-01', 'NA', 1, 1, ''], ['2022-01-02', 'EMEA', 2, 2, ''], ['2022-01-03', 'APAC', 3, 3, '']],
      columns: staged.columns.map((c) => ({ ...c, isUniqueFull: false })),
    };
    const withDim = buildSemanticModel({ title: 'Rel', kpis: [], charts: [], tables: [dimTable] }, {}, { stagedTables: [factSampleUnique] });
    const regionRel = withDim.modelMeta.relationships.find((r) => r.fromColumn === 'Region' || r.toColumn === 'Region');
    assert.ok(regionRel, 'relationship to the inline dimension still detected');
    assert.equal(regionRel.toTable, 'Region_Owners');
    assert.equal(regionRel.fromTable, 'Fact_Sampled');
    assert.equal(regionRel.cardinality, 'manyToOne');
  });
});

describe('Streamed export and job queue', () => {
  it('bundles staged data files, launcher scripts and README into the ZIP written to disk', async () => {
    const big = await writeLargeCsv('export.csv', 4000);
    const descriptor = await persistUploadedDataset({ userId: 'owner-1', filePath: big, originalName: 'Export Sales.csv', size: 1 });
    const dashboard = {
      title: 'Export Test',
      kpis: [{ label: 'Total', value: '$5', trend: 'up' }],
      charts: [{ title: 'Trend', type: 'bar', data: [{ label: 'A', value: 1 }] }],
      tables: [],
      datasetSources: [descriptor],
    };

    const outputPath = path.join(tmpRoot, 'out', 'export.zip');
    const result = await exportPowerBiProjectToFile({
      dashboard,
      userId: 'owner-1',
      mode: 'native',
      pipelineConfig: { stagingLimits: { inlineRowLimit: 100 } },
      outputPath,
    });
    assert.equal(result.datasets.staged, 1);
    assert.equal(result.meta.fileBackedTableCount, 1);
    assert.ok(result.size > 0);

    const zip = await JSZip.loadAsync(await fs.promises.readFile(outputPath));
    const names = Object.keys(zip.files);
    const dataEntry = names.find((n) => n.includes(`/${DATA_DIR_NAME}/`) && n.endsWith('.csv'));
    assert.ok(dataEntry, 'staged CSV is bundled');
    assert.ok(names.some((n) => n.endsWith(`/${LAUNCHER_NAME}`)));
    assert.ok(names.some((n) => n.endsWith('/Open-In-Power-BI.ps1')));
    const csvText = await zip.file(dataEntry).async('string');
    assert.equal(csvText.split('\r\n').filter(Boolean).length - 1, 4000);
    const readme = await zip.file(names.find((n) => n.endsWith('README_POWER_BI.txt'))).async('string');
    assert.ok(readme.includes(LAUNCHER_NAME));
    const ps1 = await zip.file(names.find((n) => n.endsWith('.ps1'))).async('string');
    assert.ok(ps1.includes(`expression ${DATA_FOLDER_PARAMETER} = `));

    // Preview samples the source without writing files and reports estimates.
    const preview = await previewPowerBiPipeline({ dashboard, userId: 'owner-1', pipelineConfig: { stagingLimits: { sampleRows: 100 } } });
    const sampled = preview.tables.find((t) => t.sourceKind === 'file');
    assert.equal(sampled.rowCountIsEstimate, true);
    assert.equal(preview.datasets.attached, 1);

    // Buffer path still works for small inline-only projects.
    const buffered = await exportPowerBiProjectBuffer({ dashboard: { ...dashboard, datasetSources: [] }, mode: 'native' });
    assert.ok(buffered.buffer.length > 0);
  });

  it('runs exports as owner-scoped background jobs with downloadable artifacts', async () => {
    const dashboard = { title: 'Job Test', kpis: [], charts: [], tables: [{ title: 'T', headers: ['A'], rows: [['x']] }] };
    const job = enqueuePowerBiExport({ ownerId: 'owner-2', dashboard, mode: 'native', chartTypes: {}, pipelineConfig: {} });
    assert.ok(['queued', 'running'].includes(job.status));

    let status = getPowerBiExportJob(job.id, 'owner-2');
    for (let i = 0; i < 200 && status.status !== 'completed' && status.status !== 'failed'; i += 1) {
      await new Promise((r) => setTimeout(r, 25));
      status = getPowerBiExportJob(job.id, 'owner-2');
    }
    assert.equal(status.status, 'completed', status.error || '');
    assert.equal(status.result.filename, 'Job_Test.pbip.zip');

    assert.equal(getPowerBiExportJob(job.id, 'someone-else'), null);
    assert.equal(openExportArtifact(job.id, 'someone-else'), null);
    const artifact = openExportArtifact(job.id, 'owner-2');
    assert.ok(artifact && fs.existsSync(artifact.filePath));
    assert.equal(artifact.size, status.result.size);
  });
});
