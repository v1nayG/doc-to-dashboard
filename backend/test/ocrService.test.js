const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const JSZip = require('jszip');
const { extractText, extractImageText } = require('../services/ocrService');

test('extractText parses PPTX slides in numeric order with page locators', async () => {
    const zip = new JSZip();
    zip.file(
        'ppt/slides/slide2.xml',
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Q2 Revenue &amp; Margin $2.4M</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
    );
    zip.file(
        'ppt/slides/slide1.xml',
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Executive Summary Q1-Q2</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>'
    );

    const filePath = path.join(os.tmpdir(), `test-${Date.now()}.pptx`);
    fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));

    try {
        const { text } = await extractText(filePath, 'deck.pptx');
        assert.match(text, /\[\[PAGE 1\]\]\nExecutive Summary Q1-Q2/);
        assert.match(text, /\[\[PAGE 2\]\]\nQ2 Revenue & Margin \$2\.4M/);
        assert.ok(text.indexOf('[[PAGE 1]]') < text.indexOf('[[PAGE 2]]'));
    } finally {
        fs.unlinkSync(filePath);
    }
});

test('extractText parses DOCX documents via mammoth', async () => {
    const zip = new JSZip();
    zip.file(
        '[Content_Types].xml',
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    );
    zip.file(
        '_rels/.rels',
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    );
    zip.file(
        'word/document.xml',
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Annual Financial Report 2025 Total Sales 980000</w:t></w:r></w:p></w:body></w:document>'
    );

    const filePath = path.join(os.tmpdir(), `test-${Date.now()}.docx`);
    fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer' }));

    try {
        const { text } = await extractText(filePath, 'report.docx');
        assert.match(text, /Annual Financial Report 2025 Total Sales 980000/);
    } finally {
        fs.unlinkSync(filePath);
    }
});

test('extractImageText is exported for image OCR', () => {
    assert.equal(typeof extractImageText, 'function');
});
