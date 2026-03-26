document.addEventListener('DOMContentLoaded', () => {
    const startBtn = document.getElementById('startSpeedTestBtn');
    const pingResultEl = document.getElementById('pingResult');
    const downloadResultEl = document.getElementById('downloadResult');
    const uploadResultEl = document.getElementById('uploadResult');

    if (!startBtn) return;

    const resetUI = () => {
        pingResultEl.textContent = '-';
        downloadResultEl.textContent = '-';
        uploadResultEl.textContent = '-';
        startBtn.disabled = false;
        startBtn.textContent = 'Начать тест';
    };

    const measurePing = async () => {
        pingResultEl.textContent = 'измерение...';
        const startTime = Date.now();
        try {
            await fetch('/api/speedtest/ping', { cache: 'no-store' });
            const latency = Date.now() - startTime;
            pingResultEl.textContent = latency;
            return latency;
        } catch (e) {
            pingResultEl.textContent = 'ошибка';
            return null;
        }
    };

    const measureDownloadSpeed = async () => {
        downloadResultEl.textContent = 'измерение...';
        const startTime = Date.now();
        try {
            const response = await fetch('/api/speedtest/download', { cache: 'no-store' });
            const blob = await response.blob();
            const endTime = Date.now();
            const durationInSeconds = (endTime - startTime) / 1000;
            const sizeInBits = blob.size * 8;
            const speedMbps = (sizeInBits / durationInSeconds / 1000 / 1000).toFixed(2);
            downloadResultEl.textContent = speedMbps;
            return speedMbps;
        } catch (e) {
            downloadResultEl.textContent = 'ошибка';
            return null;
        }
    };

    const measureUploadSpeed = async () => {
        uploadResultEl.textContent = 'измерение...';
        const payloadSizeMB = 5;
        const payloadSizeBytes = payloadSizeMB * 1024 * 1024;
        // Create a blob of zeros instead of using crypto.getRandomValues to avoid quota limits.
        const data = new Blob([new Uint8Array(payloadSizeBytes)], {type: 'application/octet-stream'});

        const startTime = Date.now();
        try {
            await fetch('/api/speedtest/upload', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/octet-stream'
                },
                body: data
            });
            const endTime = Date.now();
            const durationInSeconds = (endTime - startTime) / 1000;
            const sizeInBits = payloadSizeBytes * 8;
            const speedMbps = (sizeInBits / durationInSeconds / 1000 / 1000).toFixed(2);
            uploadResultEl.textContent = speedMbps;
            return speedMbps;
        } catch (e) {
            uploadResultEl.textContent = 'ошибка';
            return null;
        }
    };

    startBtn.addEventListener('click', async () => {
        resetUI();
        startBtn.disabled = true;
        startBtn.textContent = 'Тестирование...';

        await measurePing();
        await measureDownloadSpeed();
        await measureUploadSpeed();

        startBtn.disabled = false;
        startBtn.textContent = 'Начать заново';
    });
});
