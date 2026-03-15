/**
 * Update Logger Module
 * Mencatat setiap perubahan/update secara otomatis
 *
 * Setiap update akan tercatat dengan:
 * - ID unik
 * - Versi
 * - Tipe update (major/minor/patch/hotfix)
 * - Timestamp
 * - Author
 * - Deskripsi
 * - List perubahan
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const UPDATE_LOG_PATH = path.join(__dirname, 'update_log.json');

// ===============================
// COLORS (untuk terminal output)
// ===============================
const colors = {
    reset: '\x1b[0m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    red: '\x1b[31m',
    cyan: '\x1b[36m',
    gray: '\x1b[90m',
    bold: '\x1b[1m'
};

// ===============================
// UTILITIES
// ===============================

/**
 * Load update log dari file
 */
function loadUpdateLog() {
    try {
        const data = fs.readFileSync(UPDATE_LOG_PATH, 'utf8');
        return JSON.parse(data);
    } catch (error) {
        // Jika file tidak ada, buat baru
        const initialLog = {
            meta: {
                project: 'Bot Angkatan',
                created: new Date().toISOString().split('T')[0],
                format_version: '1.0'
            },
            updates: []
        };
        saveUpdateLog(initialLog);
        return initialLog;
    }
}

/**
 * Simpan update log ke file
 */
function saveUpdateLog(log) {
    fs.writeFileSync(UPDATE_LOG_PATH, JSON.stringify(log, null, 2) + '\n');
}

/**
 * Generate ID baru untuk update
 */
function generateNextId(log) {
    if (log.updates.length === 0) return 1;
    const maxId = Math.max(...log.updates.map(u => u.id));
    return maxId + 1;
}

/**
 * Get current author (dari sistem atau environment)
 */
function getCurrentAuthor() {
    return process.env.UPDATE_AUTHOR ||
           process.env.USER ||
           os.userInfo().username ||
           'unknown';
}

// ===============================
// MAIN FUNCTIONS
// ===============================

/**
 * Log update baru
 * @param {Object} options - Opsi update
 * @param {string} options.version - Versi baru
 * @param {string} options.type - Tipe update (major/minor/patch/hotfix)
 * @param {string} options.description - Deskripsi singkat
 * @param {string[]} options.changes - Array perubahan
 * @param {string} [options.author] - Author (opsional)
 */
function logUpdate(options) {
    const { version, type, description, changes = [], author } = options;

    const log = loadUpdateLog();
    const now = new Date();

    const newUpdate = {
        id: generateNextId(log),
        version: version,
        type: type,
        date: now.toISOString().split('T')[0],
        timestamp: now.toISOString(),
        author: author || getCurrentAuthor(),
        description: description,
        changes: changes
    };

    // Tambahkan di awal array (terbaru di atas)
    log.updates.unshift(newUpdate);

    saveUpdateLog(log);

    console.log(`${colors.green}✓${colors.reset} Update logged: v${version} (${type})`);

    return newUpdate;
}

/**
 * Get semua updates
 */
function getAllUpdates() {
    const log = loadUpdateLog();
    return log.updates;
}

/**
 * Get update by version
 */
function getUpdateByVersion(version) {
    const log = loadUpdateLog();
    return log.updates.find(u => u.version === version);
}

/**
 * Get update terakhir
 */
function getLatestUpdate() {
    const log = loadUpdateLog();
    return log.updates[0] || null;
}

/**
 * Get updates by type
 */
function getUpdatesByType(type) {
    const log = loadUpdateLog();
    return log.updates.filter(u => u.type === type);
}

/**
 * Get updates dalam rentang tanggal
 */
function getUpdatesByDateRange(startDate, endDate) {
    const log = loadUpdateLog();
    const start = new Date(startDate);
    const end = new Date(endDate);

    return log.updates.filter(u => {
        const updateDate = new Date(u.date);
        return updateDate >= start && updateDate <= end;
    });
}

/**
 * Get statistik update
 */
function getUpdateStats() {
    const log = loadUpdateLog();
    const updates = log.updates;

    const stats = {
        total: updates.length,
        byType: {
            major: updates.filter(u => u.type === 'major').length,
            minor: updates.filter(u => u.type === 'minor').length,
            patch: updates.filter(u => u.type === 'patch').length,
            hotfix: updates.filter(u => u.type === 'hotfix').length
        },
        lastUpdate: updates[0] || null,
        authors: [...new Set(updates.map(u => u.author))]
    };

    return stats;
}

/**
 * Format update untuk display di terminal
 */
function formatUpdateForTerminal(update, detailed = false) {
    let output = '';

    output += `${colors.cyan}[v${update.version}]${colors.reset} `;
    output += `${colors.yellow}${update.type}${colors.reset} - `;
    output += `${update.date} by ${colors.gray}${update.author}${colors.reset}\n`;
    output += `  ${update.description}\n`;

    if (detailed && update.changes.length > 0) {
        update.changes.forEach(change => {
            output += `  ${colors.gray}•${colors.reset} ${change}\n`;
        });
    }

    return output;
}

/**
 * Format update untuk WhatsApp message
 */
function formatUpdateForWA(update, detailed = false) {
    let message = `*Update v${update.version}* (${update.type})\n`;
    message += `Tanggal: ${update.date}\n`;
    message += `By: ${update.author}\n\n`;
    message += `${update.description}\n`;

    if (detailed && update.changes.length > 0) {
        message += '\n*Perubahan:*\n';
        update.changes.forEach(change => {
            message += `• ${change}\n`;
        });
    }

    return message;
}

/**
 * Print update history ke terminal
 */
function printUpdateHistory(limit = 10) {
    const log = loadUpdateLog();
    const updates = log.updates.slice(0, limit);

    console.log(`\n${colors.bold}=== Update History (Last ${limit}) ===${colors.reset}\n`);

    if (updates.length === 0) {
        console.log(`${colors.gray}No updates recorded yet.${colors.reset}`);
        return;
    }

    updates.forEach((update, index) => {
        console.log(formatUpdateForTerminal(update, true));
    });

    const stats = getUpdateStats();
    console.log(`${colors.gray}---${colors.reset}`);
    console.log(`Total updates: ${stats.total}`);
    console.log(`Major: ${stats.byType.major} | Minor: ${stats.byType.minor} | Patch: ${stats.byType.patch} | Hotfix: ${stats.byType.hotfix}`);
}

/**
 * Quick log - log update dengan format sederhana
 * @param {string} version - Versi
 * @param {string} type - Tipe (major/minor/patch/hotfix)
 * @param {string} description - Deskripsi singkat
 */
function quickLog(version, type, description) {
    return logUpdate({
        version,
        type,
        description,
        changes: []
    });
}

/**
 * Add change to existing update
 */
function addChangeToUpdate(version, change) {
    const log = loadUpdateLog();
    const update = log.updates.find(u => u.version === version);

    if (!update) {
        console.log(`${colors.red}✗${colors.reset} Version ${version} not found`);
        return false;
    }

    update.changes.push(change);
    saveUpdateLog(log);

    console.log(`${colors.green}✓${colors.reset} Change added to v${version}`);
    return true;
}

// ===============================
// EXPORTS
// ===============================
module.exports = {
    // Core functions
    logUpdate,
    quickLog,
    addChangeToUpdate,

    // Query functions
    getAllUpdates,
    getUpdateByVersion,
    getLatestUpdate,
    getUpdatesByType,
    getUpdatesByDateRange,
    getUpdateStats,

    // Format functions
    formatUpdateForTerminal,
    formatUpdateForWA,
    printUpdateHistory,

    // Low-level
    loadUpdateLog,
    saveUpdateLog
};
