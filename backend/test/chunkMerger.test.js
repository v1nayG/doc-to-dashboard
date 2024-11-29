const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeBatchDashboards } = require('../services/chunkMerger');

test('mergeBatchDashboards combines multiple file dashboards into one unified dashboard', () => {
    const pdfDash = {
        document_type: 'Financial Report',
        title: 'Q1 Financial Overview',
        summary: 'PDF shows revenue reached $1.2M.',
        kpis: [{ label: 'Total Revenue', value: '1200000', unit: '$', trend: 'up' }],
        charts: [{ id: 'chart_1', type: 'bar', title: 'Monthly Revenue', data: [{ label: 'Jan', value: 400 }] }],
        tables: [{ title: 'Summary', headers: ['Month', 'Rev'], rows: [['Jan', '400']] }]
    };
    const csvDash = {
        document_type: 'Sales Report',
        title: 'Regional Sales CSV',
        summary: 'CSV tracks 3 regions led by North.',
        kpis: [
            { label: 'Total Revenue', value: '1200000', unit: '$', trend: 'neutral' },
            { label: 'Orders', value: '320', unit: '', trend: 'up' }
        ],
        charts: [
            { id: 'chart_1', type: 'bar', title: 'Monthly Revenue', data: [{ label: 'Feb', value: 500 }] },
            { id: 'chart_2', type: 'pie', title: 'Sales by Region', data: [{ label: 'North', value: 210 }] }
        ],
        tables: [{ title: 'Summary', headers: ['Month', 'Rev'], rows: [['Feb', '500']] }]
    };

    const merged = mergeBatchDashboards(
        [pdfDash, csvDash],
        ['report.pdf', 'deck.pptx', 'sales.csv', 'metrics.xlsx']
    );

    assert.equal(merged.document_type, 'Combined Analysis');
    assert.equal(merged.title, 'Q1 Financial Overview (4 files)');
    assert.match(merged.summary, /PDF shows revenue/);
    assert.match(merged.summary, /CSV tracks 3 regions/);
    assert.equal(merged.kpis.length, 2);
    assert.equal(merged.charts.length, 2);
    assert.equal(merged.charts[0].data.length, 2);
    assert.equal(merged.tables[0].rows.length, 2);
    assert.deepEqual(merged.sourceFiles, ['report.pdf', 'deck.pptx', 'sales.csv', 'metrics.xlsx']);
});
