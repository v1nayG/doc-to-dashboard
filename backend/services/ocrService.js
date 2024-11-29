const xlsx = require('xlsx');
const csvtojson = require('csvtojson');
const mammoth = require('mammoth');
const JSZip = require('jszip');
const Tesseract = require('tesseract.js');
const os = require('os');
const fs = require('fs');
const path = require('path');

const decodeXmlEntities = (value) => value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

/**
 * Extract text from a Word (.docx) document using mammoth
 */
const extractDocxText = async (filePath) => {
    const result = await mammoth.extractRawText({ path: filePath });
    return (result.value || '').trim();
};

/**
 * Extract slide-by-slide text from a PowerPoint (.pptx) archive
 */
const extractPptxText = async (filePath) => {
    const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
    const slideEntries = Object.keys(zip.files)
        .map(name => {
            const match = name.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
            return match ? { name, slideNum: Number.parseInt(match[1], 10) } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.slideNum - b.slideNum);

    let fullText = '';
    for (const entry of slideEntries) {
        const xml = await zip.files[entry.name].async('string');
        const parts = [...xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)]
            .map(m => decodeXmlEntities(m[1]).trim())
            .filter(Boolean);
        if (parts.length) {
            fullText += `[[PAGE ${entry.slideNum}]]\n${parts.join(' ')}\n`;
        }
    }
    return fullText.trim();
};

/**
 * Extract text from an image (.png, .jpg, .jpeg, .webp) using Tesseract OCR
 */
const extractImageText = async (filePath) => {
    const result = await Tesseract.recognize(filePath, 'eng', {
        cachePath: os.tmpdir(),
    });
    return (result?.data?.text || '').trim();
};

/**
 * Extract text from a PDF using pdfjs-dist (already installed)
 */
const extractPdfText = async (filePath, password) => {
    const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const data = new Uint8Array(fs.readFileSync(filePath));
    const doc = await pdfjsLib.getDocument({ 
        data,
        password: password || undefined
    }).promise;

    let fullText = '';
    for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const pageText = content.items.map(item => item.str).join(' ');
        fullText += `[[PAGE ${i}]]\n${pageText}\n`;
    }
    return fullText;
};

/**
 * Determine file type and extract text locally before sending it to the AI provider.
 * Returns { text }
 */
const extractText = async (filePath, originalName, password) => {
    const ext = path.extname(originalName).toLowerCase();

    // PDFs → parse text locally using pdfjs-dist
    if (ext === '.pdf') {
        const text = await extractPdfText(filePath, password);

        if (!text || text.trim().length < 20) {
            throw new Error(
                'This PDF appears to be scanned/image-based and contains no extractable text. ' +
                'Please upload a text-based PDF, or try converting it to a text format first.'
            );
        }
        return { text };
    }

    // Word (.docx) → extract text locally using mammoth
    if (ext === '.docx') {
        const text = await extractDocxText(filePath);
        if (!text || text.length < 20) {
            throw new Error('Could not extract readable text from this Word document.');
        }
        return { text };
    }

    // PowerPoint (.pptx) → extract slide text locally using JSZip
    if (ext === '.pptx') {
        const text = await extractPptxText(filePath);
        if (!text || text.length < 20) {
            throw new Error('Could not extract readable text from this PowerPoint presentation.');
        }
        return { text };
    }

    // Images → extract text locally via Tesseract OCR
    if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
        const text = await extractImageText(filePath);
        if (!text || text.length < 20) {
            throw new Error(
                'Could not extract readable text from this image. ' +
                'Please upload a clearer image with legible text or numbers.'
            );
        }
        return { text };
    }

    // Excel → parse to CSV text
    if (ext === '.xlsx' || ext === '.xls') {
        const workbook = xlsx.readFile(filePath);
        let fullText = '';
        workbook.SheetNames.forEach((sheetName) => {
            const sheet = workbook.Sheets[sheetName];
            const csvData = xlsx.utils.sheet_to_csv(sheet);
            fullText += `Sheet: ${sheetName}\n${csvData}\n\n`;
        });
        return { text: fullText };
    }

    // CSV → parse to JSON text
    if (ext === '.csv') {
        const jsonArray = await csvtojson().fromFile(filePath);
        return { text: JSON.stringify(jsonArray, null, 2) };
    }

    if (ext === '.txt') {
        return { text: fs.readFileSync(filePath, 'utf8') };
    }

    if (ext === '.json') {
        const content = fs.readFileSync(filePath, 'utf8');
        return { text: JSON.stringify(JSON.parse(content), null, 2) };
    }

    throw new Error(`Unsupported file type: ${ext}. Supported: PDF, DOCX, PPTX, XLSX, XLS, CSV, TXT, JSON, PNG, JPG, WEBP`);
};

module.exports = { extractText, extractDocxText, extractPptxText, extractImageText };
