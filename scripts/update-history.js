#!/usr/bin/env node

/**
 * Update History Viewer
 * Menampilkan history update dari update_log.json
 *
 * Usage:
 *   node scripts/update-history.js           # Show last 10 updates
 *   node scripts/update-history.js --all     # Show all updates
 *   node scripts/update-history.js --stats   # Show statistics
 *   node scripts/update-history.js -v 2.0.0  # Show specific version
 */

const updateLogger = require('../updateLogger');

const colors = {
    reset: '\x1b[0m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    red: '\x1b[31m',
    cyan: '\x1b[36m',
    gray: '\x1b[90m',
    bold: '\x1b[1m'
};

function printHelp() {
    console.log(`
${colors.bold}Update History Viewer${colors.reset}

Usage:
  node scripts/update-history.js [options]

Options:
  ${colors.cyan}--all${colors.reset}          Show all updates
  ${colors.cyan}--stats${colors.reset}        Show update statistics
  ${colors.cyan}-v, --version${colors.reset}  Show specific version (e.g., -v 2.0.0)
  ${colors.cyan}-n, --limit${colors.reset}    Limit number of updates (default: 10)
  ${colors.cyan}--type${colors.reset}         Filter by type (major/minor/patch/hotfix)
  ${colors.cyan}--json${colors.reset}         Output as JSON
  ${colors.cyan}--help${colors.reset}         Show this help

Examples:
  node scripts/update-history.js --all
  node scripts/update-history.js -v 2.0.0
  node scripts/update-history.js --type major
  node scripts/update-history.js -n 5
`);
}

function printStats() {
    const stats = updateLogger.getUpdateStats();

    console.log(`\n${colors.bold}=== Update Statistics ===${colors.reset}\n`);
    console.log(`Total Updates    : ${colors.cyan}${stats.total}${colors.reset}`);
    console.log(`Major Releases   : ${colors.green}${stats.byType.major}${colors.reset}`);
    console.log(`Minor Releases   : ${colors.yellow}${stats.byType.minor}${colors.reset}`);
    console.log(`Patch Releases   : ${colors.gray}${stats.byType.patch}${colors.reset}`);
    console.log(`Hotfixes         : ${colors.red}${stats.byType.hotfix}${colors.reset}`);
    console.log(`Contributors     : ${stats.authors.join(', ')}`);

    if (stats.lastUpdate) {
        console.log(`\n${colors.bold}Latest Update:${colors.reset}`);
        console.log(`  Version: v${stats.lastUpdate.version}`);
        console.log(`  Date   : ${stats.lastUpdate.date}`);
        console.log(`  Type   : ${stats.lastUpdate.type}`);
        console.log(`  Desc   : ${stats.lastUpdate.description}`);
    }

    console.log('');
}

function printVersion(version) {
    const update = updateLogger.getUpdateByVersion(version);

    if (!update) {
        console.log(`${colors.red}Version ${version} not found.${colors.reset}`);
        return;
    }

    console.log(`\n${colors.bold}=== Update v${update.version} ===${colors.reset}\n`);
    console.log(`Type        : ${update.type}`);
    console.log(`Date        : ${update.date}`);
    console.log(`Timestamp   : ${update.timestamp}`);
    console.log(`Author      : ${update.author}`);
    console.log(`Description : ${update.description}`);

    if (update.changes.length > 0) {
        console.log(`\n${colors.bold}Changes:${colors.reset}`);
        update.changes.forEach((change, i) => {
            console.log(`  ${i + 1}. ${change}`);
        });
    }

    console.log('');
}

function printUpdates(updates, asJson = false) {
    if (asJson) {
        console.log(JSON.stringify(updates, null, 2));
        return;
    }

    console.log(`\n${colors.bold}=== Update History ===${colors.reset}\n`);

    if (updates.length === 0) {
        console.log(`${colors.gray}No updates found.${colors.reset}`);
        return;
    }

    updates.forEach((update) => {
        console.log(updateLogger.formatUpdateForTerminal(update, true));
    });

    console.log(`${colors.gray}Showing ${updates.length} update(s)${colors.reset}\n`);
}

function main() {
    const args = process.argv.slice(2);

    // Parse arguments
    if (args.includes('--help') || args.includes('-h')) {
        printHelp();
        return;
    }

    if (args.includes('--stats')) {
        printStats();
        return;
    }

    // Check for specific version
    const versionIndex = args.findIndex(a => a === '-v' || a === '--version');
    if (versionIndex !== -1 && args[versionIndex + 1]) {
        printVersion(args[versionIndex + 1]);
        return;
    }

    // Get all updates
    let updates = updateLogger.getAllUpdates();

    // Filter by type
    const typeIndex = args.findIndex(a => a === '--type');
    if (typeIndex !== -1 && args[typeIndex + 1]) {
        const type = args[typeIndex + 1];
        updates = updates.filter(u => u.type === type);
    }

    // Limit
    const limitIndex = args.findIndex(a => a === '-n' || a === '--limit');
    const showAll = args.includes('--all');
    let limit = 10;

    if (showAll) {
        limit = updates.length;
    } else if (limitIndex !== -1 && args[limitIndex + 1]) {
        limit = parseInt(args[limitIndex + 1]) || 10;
    }

    updates = updates.slice(0, limit);

    // Output
    const asJson = args.includes('--json');
    printUpdates(updates, asJson);
}

main();
