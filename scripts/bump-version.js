#!/usr/bin/env node

/**
 * Version Bump Script
 * Otomatis update versi di semua file yang relevan
 *
 * Usage:
 *   node scripts/bump-version.js patch   # 2.0.0 -> 2.0.1
 *   node scripts/bump-version.js minor   # 2.0.0 -> 2.1.0
 *   node scripts/bump-version.js major   # 2.0.0 -> 3.0.0
 *   node scripts/bump-version.js 2.1.5   # Set ke versi spesifik
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

// Paths
const ROOT_DIR = path.join(__dirname, '..');
const PACKAGE_PATH = path.join(ROOT_DIR, 'package.json');
const VERSION_PATH = path.join(ROOT_DIR, 'version.js');
const CHANGELOG_PATH = path.join(ROOT_DIR, 'CHANGELOG.md');

// Update Logger
const updateLogger = require('../updateLogger');

// Colors for terminal
const colors = {
    reset: '\x1b[0m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    red: '\x1b[31m',
    cyan: '\x1b[36m',
    bold: '\x1b[1m'
};

function log(message, color = 'reset') {
    console.log(`${colors[color]}${message}${colors.reset}`);
}

function logStep(step, message) {
    console.log(`${colors.cyan}[${step}]${colors.reset} ${message}`);
}

function logSuccess(message) {
    console.log(`${colors.green}✓${colors.reset} ${message}`);
}

function logError(message) {
    console.log(`${colors.red}✗${colors.reset} ${message}`);
}

/**
 * Parse versi dari string
 */
function parseVersion(versionStr) {
    const match = versionStr.match(/^(\d+)\.(\d+)\.(\d+)$/);
    if (!match) return null;
    return {
        major: parseInt(match[1]),
        minor: parseInt(match[2]),
        patch: parseInt(match[3])
    };
}

/**
 * Bump versi berdasarkan tipe
 */
function bumpVersion(currentVersion, bumpType) {
    const version = parseVersion(currentVersion);
    if (!version) {
        throw new Error(`Invalid version format: ${currentVersion}`);
    }

    switch (bumpType) {
        case 'major':
            version.major++;
            version.minor = 0;
            version.patch = 0;
            break;
        case 'minor':
            version.minor++;
            version.patch = 0;
            break;
        case 'patch':
            version.patch++;
            break;
        default:
            // Jika bukan tipe, cek apakah versi spesifik
            const specificVersion = parseVersion(bumpType);
            if (specificVersion) {
                return bumpType;
            }
            throw new Error(`Invalid bump type: ${bumpType}`);
    }

    return `${version.major}.${version.minor}.${version.patch}`;
}

/**
 * Baca package.json
 */
function readPackageJson() {
    const content = fs.readFileSync(PACKAGE_PATH, 'utf8');
    return JSON.parse(content);
}

/**
 * Update package.json
 */
function updatePackageJson(newVersion) {
    const pkg = readPackageJson();
    const oldVersion = pkg.version;
    pkg.version = newVersion;
    fs.writeFileSync(PACKAGE_PATH, JSON.stringify(pkg, null, 2) + '\n');
    return oldVersion;
}

/**
 * Update version.js
 */
function updateVersionJs(newVersion, codename) {
    let content = fs.readFileSync(VERSION_PATH, 'utf8');

    // Update current version
    content = content.replace(
        /current: '[^']+'/,
        `current: '${newVersion}'`
    );

    // Update release date
    const today = new Date().toISOString().split('T')[0];
    content = content.replace(
        /releaseDate: '[^']+'/,
        `releaseDate: '${today}'`
    );

    // Update codename if provided
    if (codename) {
        content = content.replace(
            /codename: '[^']+'/,
            `codename: '${codename}'`
        );
    }

    // Increment build number
    const buildMatch = content.match(/build: (\d+)/);
    if (buildMatch) {
        const newBuild = parseInt(buildMatch[1]) + 1;
        content = content.replace(/build: \d+/, `build: ${newBuild}`);
    }

    fs.writeFileSync(VERSION_PATH, content);
    return today;
}

/**
 * Generate changelog entry template
 */
function generateChangelogEntry(version, date, bumpType) {
    const typeLabel = {
        'major': 'Major Release',
        'minor': 'Feature Release',
        'patch': 'Patch Release'
    };

    return `
## [${version}] - ${date}

### Codename: (tambahkan codename)

${typeLabel[bumpType] || 'Release'}

### Added
-

### Changed
-

### Fixed
-

---
`;
}

/**
 * Update CHANGELOG.md
 */
function updateChangelog(newVersion, date, bumpType) {
    let content = fs.readFileSync(CHANGELOG_PATH, 'utf8');

    // Cari posisi setelah "## [Unreleased]" section
    const unreleasedMatch = content.match(/## \[Unreleased\][\s\S]*?(?=\n---\n)/);
    if (unreleasedMatch) {
        const insertPos = content.indexOf('---', unreleasedMatch.index + unreleasedMatch[0].length) + 4;
        const newEntry = generateChangelogEntry(newVersion, date, bumpType);
        content = content.slice(0, insertPos) + newEntry + content.slice(insertPos);
    }

    // Update version history table
    const tableMatch = content.match(/\| Version \| Date \| Codename \| Type \|\n\|[-\s|]+\|\n/);
    if (tableMatch) {
        const tableEnd = tableMatch.index + tableMatch[0].length;
        const newRow = `| ${newVersion} | ${date} | (codename) | ${bumpType.charAt(0).toUpperCase() + bumpType.slice(1)} |\n`;
        content = content.slice(0, tableEnd) + newRow + content.slice(tableEnd);
    }

    fs.writeFileSync(CHANGELOG_PATH, content);
}

/**
 * Prompt user untuk input
 */
function prompt(question) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });

    return new Promise(resolve => {
        rl.question(question, answer => {
            rl.close();
            resolve(answer.trim());
        });
    });
}

/**
 * Main function
 */
async function main() {
    console.log('\n' + colors.bold + '=== Version Bump Script ===' + colors.reset + '\n');

    const bumpType = process.argv[2];

    if (!bumpType) {
        log('Usage: node scripts/bump-version.js <patch|minor|major|x.y.z>', 'yellow');
        log('');
        log('Examples:');
        log('  node scripts/bump-version.js patch   # Bug fix');
        log('  node scripts/bump-version.js minor   # New feature');
        log('  node scripts/bump-version.js major   # Breaking change');
        log('  node scripts/bump-version.js 2.1.5   # Specific version');
        process.exit(1);
    }

    try {
        // Get current version
        const pkg = readPackageJson();
        const currentVersion = pkg.version;
        logStep('1', `Current version: ${colors.yellow}${currentVersion}${colors.reset}`);

        // Calculate new version
        const newVersion = bumpVersion(currentVersion, bumpType);
        logStep('2', `New version: ${colors.green}${newVersion}${colors.reset}`);

        // Confirm
        const confirm = await prompt(`\nProceed with version bump? (y/n): `);
        if (confirm.toLowerCase() !== 'y') {
            log('\nAborted.', 'yellow');
            process.exit(0);
        }

        // Get codename for major/minor updates
        let codename = null;
        if (bumpType === 'major' || bumpType === 'minor') {
            codename = await prompt('Enter codename (optional, press Enter to skip): ');
        }

        // Get description untuk update log
        const description = await prompt('Deskripsi update (wajib): ');
        if (!description) {
            logError('Deskripsi tidak boleh kosong!');
            process.exit(1);
        }

        // Get perubahan (opsional, pisahkan dengan koma)
        const changesInput = await prompt('List perubahan (pisahkan dengan koma, atau Enter untuk skip): ');
        const changes = changesInput ? changesInput.split(',').map(c => c.trim()).filter(c => c) : [];

        console.log('');

        // Update package.json
        updatePackageJson(newVersion);
        logSuccess('Updated package.json');

        // Update version.js
        const releaseDate = updateVersionJs(newVersion, codename);
        logSuccess('Updated version.js');

        // Update CHANGELOG.md
        updateChangelog(newVersion, releaseDate, bumpType);
        logSuccess('Updated CHANGELOG.md');

        // Log update ke update_log.json
        updateLogger.logUpdate({
            version: newVersion,
            type: bumpType,
            description: description,
            changes: changes
        });
        logSuccess('Logged to update_log.json');

        console.log('');
        log('=== Version Bump Complete! ===', 'green');
        log(`${currentVersion} → ${newVersion}`, 'cyan');
        console.log('');

        // Show update summary
        log('Update tercatat:', 'cyan');
        log(`  Version : ${newVersion}`);
        log(`  Type    : ${bumpType}`);
        log(`  Desc    : ${description}`);
        if (changes.length > 0) {
            log(`  Changes : ${changes.length} item(s)`);
        }
        console.log('');

        log('Next steps:', 'yellow');
        log('1. Edit CHANGELOG.md - tambahkan detail perubahan');
        log('2. Edit version.js - tambahkan entry di VERSION_HISTORY');
        log('3. Run: npm run version:check');
        log('4. Commit changes dengan message: "chore: bump version to ' + newVersion + '"');
        log('');
        log('Lihat update history: node scripts/update-history.js', 'gray');
        console.log('');

    } catch (error) {
        logError(`Error: ${error.message}`);
        process.exit(1);
    }
}

main();
