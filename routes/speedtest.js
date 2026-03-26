const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

// Endpoint for Ping
router.get('/ping', (req, res) => {
    res.status(200).send('pong');
});

// Generate a large file for download test if it doesn't exist
const downloadFilePath = path.join(__dirname, '..', 'public', 'speedtest_download.dat');
const downloadFileSizeMB = 10;
const downloadFileSizeBytes = downloadFileSizeMB * 1024 * 1024;

if (!fs.existsSync(downloadFilePath)) {
    const randomData = crypto.randomBytes(downloadFileSizeBytes);
    fs.writeFileSync(downloadFilePath, randomData);
}

// Endpoint for Download Test
router.get('/download', (req, res) => {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', downloadFileSizeBytes);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const stream = fs.createReadStream(downloadFilePath);
    stream.pipe(res);
});

// Endpoint for Upload Test
router.post('/upload', (req, res) => {
    let byteCount = 0;
    req.on('data', chunk => {
        byteCount += chunk.length;
    });
    req.on('end', () => {
        res.status(200).json({ receivedBytes: byteCount });
    });
    req.on('error', (err) => {
        console.error('Upload error:', err);
        res.status(500).send('Upload failed');
    });
});

module.exports = router;
