const fetch = require('node-fetch');
const API_BASE_URL = process.env.API_BASE_URL || 'https://api.vendista.ru:99';

function addQueryParam(query, name, value) {
    if (value !== undefined && value !== null && value !== "") {
        query.push(`${name}=${encodeURIComponent(value)}`);
    }
}

async function fetchApiData(url, errorMessagePrefix) {
    try {
        const response = await fetch(url);
        if (!response.ok) {
            const errorText = await response.text();
            console.error(`API Error (${errorMessagePrefix}): Status ${response.status}, Body: ${errorText}`);
            throw new Error(`${errorMessagePrefix}: ${response.status} - ${errorText.slice(0, 200)}`);
        }
        return response.json();
    } catch (e) {
        console.error(`Exception in fetchApiData (${errorMessagePrefix}):`, e);
        throw e;
    }
}

// Build ISO 8601 without offset, e.g. 2025-10-04T00:00:00
function buildDateTimeWithOffset(datePart, timePart) {
    if (!datePart) return null;
    // If already includes time component (and possibly timezone) pass-through
    if (/T\d{2}:\d{2}/.test(String(datePart))) return String(datePart);
    const t = timePart || '00:00:00';
    // Return date and time without any timezone offset
    return `${datePart}T${t}`;
}

module.exports = {
    addQueryParam,
    fetchApiData,
    API_BASE_URL,
    buildDateTimeWithOffset,
};