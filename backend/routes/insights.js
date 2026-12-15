const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/authMiddleware');
const { chatLimiter } = require('../middleware/rateLimiter');
const { requireDatabase } = require('../controllers/chatController');
const {
    analyze, buildGraph, search, usage, exportPowerBi, exportPowerBiCustomVisual, previewPowerBi,
    startPowerBiExportJob, getPowerBiExportJobStatus, downloadPowerBiExport,
} = require('../controllers/insightsController');
const { getJob } = require('../controllers/uploadController');

router.use(requireDatabase, protect);
router.post('/graph', chatLimiter, buildGraph);
router.post('/analysis', analyze);
router.get('/search', search);
router.get('/usage/me', usage);
router.get('/jobs/:id', getJob);
router.post('/export/powerbi', exportPowerBi);
router.post('/export/powerbi/preview', previewPowerBi);
router.get('/export/powerbi/visual', exportPowerBiCustomVisual);
router.post('/export/powerbi/jobs', startPowerBiExportJob);
router.get('/export/powerbi/jobs/:id', getPowerBiExportJobStatus);
router.get('/export/powerbi/jobs/:id/download', downloadPowerBiExport);

module.exports = router;
