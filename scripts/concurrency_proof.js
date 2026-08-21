/**
 * CONCURRENCY PROOF SCRIPT FOR CRAFTCHECK (MIC STAGE 2 TASK)
 * Tests 100+ simultaneous registration and check-in requests.
 * Proves:
 * 1. Exactly N registrations succeed when N = event capacity (Capacity Limit).
 * 2. Exactly 1 check-in succeeds for a given QR registration (Duplicate Prevention).
 */

const http = require('http');

const PORT = 5000;
const BASE_URL = `http://localhost:${PORT}`;

function makePostRequest(path, data, role = 'organizer') {
  return new Promise((resolve) => {
    const payload = JSON.stringify(data);
    const req = http.request(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-User-Role': role,
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });
    req.on('error', (err) => resolve({ status: 500, data: { error: err.message } }));
    req.write(payload);
    req.end();
  });
}

async function runConcurrencyTest() {
  console.log("===============================================================================");
  console.log("🔥 CRAFTCHECK CONCURRENCY PROOF TEST (100+ SIMULTANEOUS REQUESTS)");
  console.log("===============================================================================");

  const eventId = `proof_evt_${Date.now()}`;
  const capacity = 10; // Test event with capacity limit of 10

  // 1. Create Test Event (Requires Organizer Role)
  console.log(`\n1️⃣ Creating Test Event [Capacity: ${capacity}]...`);
  await makePostRequest('/api/events', {
    id: eventId,
    name: "Minecraft Concurrency Championship 2026",
    date: "2026-08-25",
    location: "Main Stage",
    capacity: capacity
  }, 'organizer');

  // 2. Fire 100 SIMULTANEOUS Registration Requests to test capacity lock
  console.log(`\n2️⃣ Firing 100 SIMULTANEOUS Registration Requests at Event [Capacity: ${capacity}]...`);
  const regPromises = [];
  for (let i = 1; i <= 100; i++) {
    regPromises.push(makePostRequest('/api/register', {
      event_id: eventId,
      attendee_name: `Craft Gamer #${i}`,
      attendee_email: `gamer_${i}_${Date.now()}@craftcheck.com`
    }, 'attendee'));
  }

  const regResults = await Promise.all(regPromises);
  const regSuccesses = regResults.filter(r => r.status === 200);
  const regFailures = regResults.filter(r => r.status === 400);

  console.log(`   ✅ Successful Registrations: ${regSuccesses.length} / 100`);
  console.log(`   ❌ Cleanly Rejected (Capacity Reached): ${regFailures.length} / 100`);
  
  if (regSuccesses.length === capacity) {
    console.log(`   🎉 PROOF VERIFIED: Registration Capacity limit (${capacity}) STRICTLY ENFORCED! Zero overbooking!`);
  } else {
    console.error(`   ❌ CAPACITY RACE CONDITION DETECTED! Expected ${capacity}, got ${regSuccesses.length}`);
  }

  // 3. Test 100 SIMULTANEOUS Check-In Scans for the SAME registration
  const firstReg = regSuccesses[0].data.registration;
  console.log(`\n3️⃣ Firing 100 SIMULTANEOUS Check-In Scans for Registration ID: [${firstReg.id}]...`);
  
  const checkinPromises = [];
  for (let i = 1; i <= 100; i++) {
    checkinPromises.push(makePostRequest('/api/checkin', {
      event_id: eventId,
      qrToken: firstReg.qrToken,
      scanner_id: `Scanner-Gate-${(i % 5) + 1}`
    }, 'organizer'));
  }

  const checkinResults = await Promise.all(checkinPromises);
  const checkinSuccesses = checkinResults.filter(r => r.status === 200);
  const checkinDuplicates = checkinResults.filter(r => r.status === 409);
  const checkinErrors = checkinResults.filter(r => r.status !== 200 && r.status !== 409);

  console.log(`   ✅ Successful Check-Ins: ${checkinSuccesses.length}`);
  console.log(`   🛡️ Duplicate Scans Blocked (409 Conflict): ${checkinDuplicates.length}`);
  console.log(`   ⚠️ Other Errors: ${checkinErrors.length}`);

  if (checkinSuccesses.length === 1 && checkinDuplicates.length === 99) {
    console.log(`\n===============================================================================`);
    console.log(`🏆 PROOF SUCCESSFUL: EXACTLY 1 CHECK-IN SUCCEEDED, 99 DUPLICATES ATOMICALLY REJECTED!`);
    console.log(`Sample Rejection Message: "${checkinDuplicates[0].data.reason}"`);
    console.log(`===============================================================================\n`);
  } else {
    console.error(`❌ DUPLICATE CHECK-IN FAILURE! Check-ins: ${checkinSuccesses.length}`);
  }
}

runConcurrencyTest();
