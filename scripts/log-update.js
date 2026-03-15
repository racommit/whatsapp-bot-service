#!/usr/bin/env node

/**
 * Quick Update Logger
 * Mencatat update tanpa bump versi
 * Berguna untuk dokumentasi perubahan kecil
 *
 * Usage:
 *   node scripts/log-update.js                    # Interactive mode
 *   node scripts/log-update.js -d "Fix bug X"    # Quick log with description
 *   node scripts/log-update.js --add 2.0.0 "New change"  # Add change to existing version
 */

const readline = require('readline');
const updateLogger = require('../updateLogger');
const { VERSION } = require('../version');

const colors = {
    reset: '\x1b[0m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    red: '\x1b[31m',
    cyan: '\x1b[36m',
    gray: '\x1b[90m',
    bold: '\x1b[1m'
};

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

function printHelp() {
    console.log(`
${colors.bold}Quick Update Logger${colors.reset}

Usage:
  node scripts/log-update.js                       Interactive mode
  node scripts/log-update.js -d "Fix bug X"       Quick log
  node scripts/log-update.js --add 2.0.0 "Text"   Add change to existing version

Options:
  ${colors.cyan}-d, --desc${colors.reset}     Quick log dengan deskripsi
  ${colors.cyan}-t, --type${colors.reset}     Tipe update (patch/minor/major/hotfix), default: patch
  ${colors.cyan}--add${colors.reset}          Tambah change ke versi yang sudah ada
  ${colors.cyan}--help${colors.reset}         Show this help

Examples:
  node scripts/log-update.js -d "Fixed typo in message"
  node scripts/log-update.js -d "Added new badge" -t minor
  node scripts/log-update.js --add 2.0.0 "Updated badge icons"
`);
}

async function interactiveMode() {
    console.log(`\n${colors.bold}=== Log Update ===${colors.reset}`);
    console.log(`Current version: ${colors.cyan}${VERSION.current}${colors.reset}\n`);

    // Type
    console.log('Tipe update:');
    console.log('  1. patch  - Bug fix / perbaikan kecil');
    console.log('  2. minor  - Fitur baru');
    console.log('  3. major  - Breaking change');
    console.log('  4. hotfix - Perbaikan urgent');

    const typeChoice = await prompt('\nPilih tipe (1-4, default: 1): ');
    const typeMap = { '1': 'patch', '2': 'minor', '3': 'major', '4': 'hotfix' };
    const type = typeMap[typeChoice] || 'patch';

    // Description
    const description = await prompt('Deskripsi update: ');
    if (!description) {
        console.log(`${colors.red}Deskripsi tidak boleh kosong!${colors.reset}`);
        process.exit(1);
    }

    // Changes
    const changesInput = await prompt('List perubahan (pisahkan dengan koma, Enter untuk skip): ');
    const changes = changesInput ? changesInput.split(',').map(c => c.trim()).filter(c => c) : [];

    // Confirm
    console.log(`\n${colors.yellow}Preview:${colors.reset}`);
    console.log(`  Version : ${VERSION.current}`);
    console.log(`  Type    : ${type}`);
    console.log(`  Desc    : ${description}`);
    if (changes.length > 0) {
        console.log(`  Changes : ${changes.join(', ')}`);
    }

    const confirm = await prompt('\nSimpan update ini? (y/n): ');
    if (confirm.toLowerCase() !== 'y') {
        console.log(`${colors.yellow}Dibatalkan.${colors.reset}`);
        process.exit(0);
    }

    // Log
    updateLogger.logUpdate({
        version: VERSION.current,
        type: type,
        description: description,
        changes: changes
    });

    console.log(`\n${colors.green}Update berhasil dicatat!${colors.reset}`);
    console.log(`Lihat history: npm run update:history\n`);
}

async function quickLog(description, type = 'patch') {
    updateLogger.logUpdate({
        version: VERSION.current,
        type: type,
        description: description,
        changes: []
    });

    console.log(`\n${colors.green}Update logged:${colors.reset} v${VERSION.current} (${type})`);
    console.log(`Description: ${description}\n`);
}

async function addChange(version, change) {
    const success = updateLogger.addChangeToUpdate(version, change);
    if (success) {
        console.log(`\n${colors.green}Change added to v${version}${colors.reset}\n`);
    }
}

async function main() {
    const args = process.argv.slice(2);

    // Help
    if (args.includes('--help') || args.includes('-h')) {
        printHelp();
        return;
    }

    // Add change to existing version
    const addIndex = args.indexOf('--add');
    if (addIndex !== -1) {
        const version = args[addIndex + 1];
        const change = args[addIndex + 2];
        if (!version || !change) {
            console.log(`${colors.red}Usage: --add <version> <change>${colors.reset}`);
            process.exit(1);
        }
        await addChange(version, change);
        return;
    }

    // Quick log with description
    const descIndex = args.findIndex(a => a === '-d' || a === '--desc');
    if (descIndex !== -1) {
        const desc = args[descIndex + 1];
        if (!desc) {
            console.log(`${colors.red}Deskripsi diperlukan!${colors.reset}`);
            process.exit(1);
        }

        const typeIndex = args.findIndex(a => a === '-t' || a === '--type');
        const type = typeIndex !== -1 ? args[typeIndex + 1] : 'patch';

        await quickLog(desc, type);
        return;
    }

    // Interactive mode
    await interactiveMode();
}

main();
