const fs = require('fs');
const path = require('path');

const statePath = path.join(__dirname, 'antiban_state.json');

try {
  const raw = fs.readFileSync(statePath, 'utf8');
  let data = JSON.parse(raw);

  // Reset risk-related fields
  data.riskScore = 0;
  data.disconnects = 0;
  data.failedMessages = 0;
  data.consecutiveFailures = 0;
  data.httpErrors = [];
  data.paused = false;
  data.pausedAt = null;
  data.pauseUntil = null;
  data.pauseReason = null;
  data.lastRiskDecay = Date.now();
  data.lastHandshakePenaltyAt = null;
  data.probeFailCount = 0;
  data.probeStatus = 'idle';
  data.riskHistory = [];

  fs.writeFileSync(statePath, JSON.stringify(data, null, 2));
  console.log('✅ Risk score reset successfully!');
  console.log(`   riskScore → 0`);
  console.log(`   paused → false`);
  console.log(`   disconnects → 0`);
  console.log(`   httpErrors → []`);
  console.log(`   riskHistory → []`);
} catch (err) {
  console.error('❌ Error:', err.message);
  process.exit(1);
}
