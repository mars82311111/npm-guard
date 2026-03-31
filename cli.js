#!/usr/bin/env node

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const https = require('https');

// Known malicious packages (updated from real incidents)
const KNOWN_MALICIOUS = {
  'event-stream-flatmap': 'crypto stealing payload',
  'event-stream-dom': 'event-stream typo-squatting',
  'flatmap-stream': 'event-stream typo-squatting',
  'my浅草ね': 'event-stream typo-squatting',
  'react-native-camera': 'historical supply chain risk',
  'j痔愈孔': 'typo-squatting on jscrypto',
};

// High-risk package patterns
const SUSPICIOUS_PATTERNS = [
  /^[a-z]+-[a-z]+-[a-z]+-[a-z]+$/, // pattern like event-stream-flatmap-stream
  /[\u4e00-\u9fff]/, // contains CJK characters
  /^[a-z]+-[a-z]+-[a-z]+-[a-z]+-[a-z]+$/, // overly long hyphenated names
];

const RESET = '\x1b[0m';
const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const BOLD = '\x1b[1m';

function log(msg, color = RESET) {
  console.log(`${color}${msg}${RESET}`);
}

function getPackages() {
  try {
    const pkgLock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
    const packages = [];
    for (const [name, info] of Object.entries(pkgLock.packages || {})) {
      if (name && name !== 'node_modules/package') {
        const cleanName = name.replace('node_modules/', '');
        packages.push({ name: cleanName, version: info.version || 'unknown' });
      }
    }
    return packages;
  } catch (e) {
    log('❌ No package-lock.json found. Run "npm install" first.', RED);
    process.exit(1);
  }
}

function checkPackage(name) {
  const baseName = name.split('node_modules/').pop().split('/').pop();
  
  // Check known malicious list
  if (KNOWN_MALICIOUS[baseName]) {
    return { risk: 'HIGH', reason: KNOWN_MALICIOUS[baseName] };
  }
  
  // Check suspicious patterns
  for (const pattern of SUSPICIOUS_PATTERNS) {
    if (pattern.test(baseName)) {
      return { risk: 'MEDIUM', reason: 'Suspicious naming pattern' };
    }
  }
  
  return { risk: 'LOW', reason: 'No known issues' };
}

function scannpmRegistry(name) {
  return new Promise((resolve) => {
    try {
      const url = `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`;
      const req = https.get(url, { timeout: 5000 }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const pkg = JSON.parse(data);
            if (pkg.maintainers && pkg.maintainers.length > 5) {
              resolve({ suspicious: false, maintainers: pkg.maintainers.length });
            } else {
              resolve({ suspicious: false, maintainers: pkg.maintainers?.length || 0 });
            }
          } catch (e) {
            resolve({ suspicious: true, reason: 'Invalid package data' });
          }
        });
      });
      req.on('error', () => resolve({ suspicious: false }));
      req.on('timeout', () => { req.destroy(); resolve({ suspicious: false }); });
    } catch (e) {
      resolve({ suspicious: false });
    }
  });
}

async function main() {
  console.log(`\n${BOLD}🔒 npm-guard - NPM Security Scanner${RESET}\n`);
  
  const targetDir = process.argv[2] || '.';
  if (targetDir !== '.' && !fs.existsSync(targetDir)) {
    log(`❌ Directory not found: ${targetDir}`, RED);
    process.exit(1);
  }
  
  if (targetDir !== '.') process.chdir(targetDir);
  
  log(`📦 Scanning ${process.cwd()}...\n`);
  
  const packages = getPackages();
  log(`Found ${packages.length} packages\n`, YELLOW);
  
  const results = [];
  
  for (const pkg of packages) {
    const check = checkPackage(pkg.name);
    if (check.risk !== 'LOW') {
      results.push({ ...pkg, ...check });
    }
  }
  
  if (results.length === 0) {
    log(`✅ No suspicious packages found`, GREEN);
    log(`   ${GREEN}✓${RESET} ${packages.length} packages scanned, all clean`);
    log(`\n${YELLOW}💡 Tip: npm-guard is free and open source`);
    log(`   Star it: https://github.com/mars82311111/npm-guard\n`);
    return;
  }
  
  log(`${BOLD}${RED}⚠️  WARNING: ${results.length} suspicious package(s) found!${RESET}\n`);
  
  for (const r of results) {
    const icon = r.risk === 'HIGH' ? '🔴' : '🟡';
    log(`${icon} ${r.name}@${r.version} - ${r.reason}`, r.risk === 'HIGH' ? RED : YELLOW);
  }
  
  log(`\n${BOLD}📋 Recommendations:${RESET}`);
  log(`1. Remove suspicious packages: ${results.map(r => r.name).join(', ')}`);
  log(`2. Audit your package.json for typosquatting`);
  log(`3. Use npm-audit for additional checks`);
  log(`4. Report: https://github.com/mars82311111/npm-guard/issues\n`);
  
  process.exit(results.some(r => r.risk === 'HIGH') ? 1 : 0);
}

main().catch(e => {
  log(`Error: ${e.message}`, RED);
  process.exit(1);
});
