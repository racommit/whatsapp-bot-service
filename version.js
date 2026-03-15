/**
 * Version Management Module
 * Bot Angkatan - Professional Versioning System
 *
 * Module ini menyimpan informasi versi dan history perubahan.
 * Setiap update WAJIB dicatat di sini.
 */

const VERSION = {
    // Versi saat ini (Semantic Versioning: MAJOR.MINOR.PATCH)
    current: '2.2.0',

    // Tanggal rilis versi ini
    releaseDate: '2026-03-11',

    // Codename (opsional, untuk versi major)
    codename: 'Perbaikan fitur pengirim ucapan terimakasih',

    // Build number (auto-increment setiap deployment)
    build: 5,

    // Environment
    env: process.env.NODE_ENV || 'development'
};

/**
 * History semua versi
 * Format: version -> { date, codename, changes[] }
 */
const VERSION_HISTORY = {
    '2.0.0': {
        date: '2026-01-31',
        codename: 'Baileys Migration',
        type: 'major',
        changes: [
            '[BREAKING] Migrasi dari whatsapp-web.js ke Baileys',
            '[NEW] Koneksi lebih stabil dan cepat',
            '[NEW] Multi-device support native',
            '[NEW] Auto-reconnect yang lebih reliable',
            '[IMPROVED] Memory usage lebih efisien',
            '[IMPROVED] Rate limiting yang lebih baik'
        ]
    },
    '1.0.0': {
        date: '2026-01-29',
        codename: 'Initial Release',
        type: 'major',
        changes: [
            '[NEW] Bot WhatsApp pertama dengan whatsapp-web.js',
            '[NEW] Fitur iuran tracking',
            '[NEW] Report generation',
            '[NEW] Badge system',
            '[NEW] Smart engagement',
            '[NEW] Group activity tracking'
        ]
    }
};

/**
 * Mendapatkan info versi lengkap
 */
function getVersionInfo() {
    return {
        version: VERSION.current,
        fullVersion: `v${VERSION.current}-build.${VERSION.build}`,
        releaseDate: VERSION.releaseDate,
        codename: VERSION.codename,
        environment: VERSION.env
    };
}

/**
 * Mendapatkan string versi untuk display
 */
function getVersionString() {
    return `Bot Angkatan v${VERSION.current} (${VERSION.codename})`;
}

/**
 * Mendapatkan banner versi untuk startup
 */
function getVersionBanner() {
    const info = getVersionInfo();
    return `
╔══════════════════════════════════════════════════════╗
║           BOT ANGKATAN - WHATSAPP BOT                ║
╠══════════════════════════════════════════════════════╣
║  Version  : ${info.fullVersion.padEnd(40)}║
║  Codename : ${info.codename.padEnd(40)}║
║  Released : ${info.releaseDate.padEnd(40)}║
║  Env      : ${info.environment.padEnd(40)}║
╚══════════════════════════════════════════════════════╝
`;
}

/**
 * Mendapatkan changelog untuk versi tertentu
 */
function getChangelog(version = null) {
    if (version) {
        return VERSION_HISTORY[version] || null;
    }
    return VERSION_HISTORY;
}

/**
 * Mendapatkan daftar semua versi
 */
function getAllVersions() {
    return Object.keys(VERSION_HISTORY).sort((a, b) => {
        const [aMajor, aMinor, aPatch] = a.split('.').map(Number);
        const [bMajor, bMinor, bPatch] = b.split('.').map(Number);
        if (bMajor !== aMajor) return bMajor - aMajor;
        if (bMinor !== aMinor) return bMinor - aMinor;
        return bPatch - aPatch;
    });
}

/**
 * Cek apakah versi lebih baru dari versi lain
 */
function isNewerThan(version1, version2) {
    const [major1, minor1, patch1] = version1.split('.').map(Number);
    const [major2, minor2, patch2] = version2.split('.').map(Number);

    if (major1 !== major2) return major1 > major2;
    if (minor1 !== minor2) return minor1 > minor2;
    return patch1 > patch2;
}

/**
 * Format changelog untuk WhatsApp message
 */
function formatChangelogForWA(version = null) {
    const targetVersion = version || VERSION.current;
    const changelog = VERSION_HISTORY[targetVersion];

    if (!changelog) {
        return `Versi ${targetVersion} tidak ditemukan.`;
    }

    let message = `*Changelog v${targetVersion}*\n`;
    message += `_${changelog.codename}_\n`;
    message += `Tanggal: ${changelog.date}\n\n`;

    changelog.changes.forEach(change => {
        message += `${change}\n`;
    });

    return message;
}

// Export untuk digunakan di module lain
module.exports = {
    VERSION,
    VERSION_HISTORY,
    getVersionInfo,
    getVersionString,
    getVersionBanner,
    getChangelog,
    getAllVersions,
    isNewerThan,
    formatChangelogForWA
};
