#!/usr/bin/env node

/**
 * Version Check Script
 * Verifikasi bahwa semua file memiliki versi yang konsisten
 *
 * Usage: node scripts/version-check.js
 */

const fs = require('fs');
const path = require('path');

// Paths
const ROOT_DIR = path.join(__dirname, '..');
const PACKAGE_PATH = path.join(ROOT_DIR, 'package.json');
const VERSION_PATH = path.join(ROOT_DIR, 'version.js');
const CHANGELOG_PATH = path.join(ROOT_DIR, 'CHANGELOG.md');

// Colors
const colors = {
    reset: '\x1b[0m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    red: '\x1b[31m',
    cyan: '\x1b[36m',
    bold: '\x1b[1m'
};

let hasErrors = false;

function log(message, color = 'reset') {
    console.log(`${colors[color]}${message}${colors.reset}`);
}

function checkPass(message) {
    console.log(`${colors.green}✓${colors.reset} ${message}`);
}

function checkFail(message) {
    console.log(`${colors.red}✗${colors.reset} ${message}`);
    hasErrors = true;
}

function checkWarn(message) {
    console.log(`${colors.yellow}⚠${colors.reset} ${message}`);
}

/**
 * Get version from package.json
 */
function getPackageVersion() {
    try {
        const pkg = JSON.parse(fs.readFileSync(PACKAGE_PATH, 'utf8'));
        return pkg.version;
    } catch (e) {
        return null;
    }
}

/**
 * Get version from version.js
 */
function getVersionJsVersion() {
    try {
        const content = fs.readFileSync(VERSION_PATH, 'utf8');
        const match = content.match(/current: '([^']+)'/);
        return match ? match[1] : null;
    } catch (e) {
        return null;
    }
}

/**
 * Get versions from CHANGELOG.md
 */
function getChangelogVersions() {
    try {
        const content = fs.readFileSync(CHANGELOG_PATH, 'utf8');
        const versions = [];
        const regex = /## \[(\d+\.\d+\.\d+)\]/g;
        let match;
        while ((match = regex.exec(content)) !== null) {
            versions.push(match[1]);
        }
        return versions;
    } catch (e) {
        return [];
    }
}

/**
 * Check version.js has VERSION_HISTORY entry
 */
function checkVersionHistory(version) {
    try {
        const content = fs.readFileSync(VERSION_PATH, 'utf8');
        return content.includes(`'${version}':`);
    } catch (e) {
        return false;
    }
}

/**
 * Main check function
 */
function main() {
    console.log('\n' + colors.bold + '=== Version Consistency Check ===' + colors.reset + '\n');

    // Check package.json exists
    if (!fs.existsSync(PACKAGE_PATH)) {
        checkFail('package.json not found');
        process.exit(1);
    }
    checkPass('package.json exists');

    // Check version.js exists
    if (!fs.existsSync(VERSION_PATH)) {
        checkFail('version.js not found');
    } else {
        checkPass('version.js exists');
    }

    // Check CHANGELOG.md exists
    if (!fs.existsSync(CHANGELOG_PATH)) {
        checkFail('CHANGELOG.md not found');
    } else {
        checkPass('CHANGELOG.md exists');
    }

    console.log('');

    // Get versions from all sources
    const pkgVersion = getPackageVersion();
    const versionJsVersion = getVersionJsVersion();
    const changelogVersions = getChangelogVersions();

    log(`package.json version: ${colors.cyan}${pkgVersion || 'N/A'}${colors.reset}`);
    log(`version.js version: ${colors.cyan}${versionJsVersion || 'N/A'}${colors.reset}`);
    log(`CHANGELOG.md versions: ${colors.cyan}${changelogVersions.join(', ') || 'N/A'}${colors.reset}`);

    console.log('');

    // Check consistency
    if (pkgVersion && versionJsVersion) {
        if (pkgVersion === versionJsVersion) {
            checkPass(`package.json and version.js versions match (${pkgVersion})`);
        } else {
            checkFail(`Version mismatch: package.json=${pkgVersion}, version.js=${versionJsVersion}`);
        }
    }

    // Check CHANGELOG has current version
    if (pkgVersion && changelogVersions.length > 0) {
        if (changelogVersions.includes(pkgVersion)) {
            checkPass(`CHANGELOG.md contains entry for ${pkgVersion}`);
        } else {
            checkFail(`CHANGELOG.md missing entry for ${pkgVersion}`);
        }
    }

    // Check VERSION_HISTORY has current version
    if (pkgVersion && fs.existsSync(VERSION_PATH)) {
        if (checkVersionHistory(pkgVersion)) {
            checkPass(`version.js VERSION_HISTORY contains ${pkgVersion}`);
        } else {
            checkFail(`version.js VERSION_HISTORY missing entry for ${pkgVersion}`);
        }
    }

    console.log('');

    // Summary
    if (hasErrors) {
        log('=== Check Failed ===', 'red');
        log('Please fix the issues above before proceeding.', 'yellow');
        process.exit(1);
    } else {
        log('=== All Checks Passed ===', 'green');
        log(`Current version: ${pkgVersion}`, 'cyan');
        process.exit(0);
    }
}

main();
