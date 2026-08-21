const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const { db, hashPassword } = require('./database');
const { generateAIInsights } = require('./ai_service');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-User-Role']
}));
app.options('*', cors());
app.use(express.json());

app.get('/', (req, res) => {
  res.json({
    status: "ONLINE",
    message: "⛏️ CraftCheck Concurrency API Server Active on Render Cloud",
    endpoints: "/api/events, /api/auth/login, /api/auth/signup"
  });
});

// Fallback middleware: Auto-prefix /api if client omits it in request URL
app.use((req, res, next) => {
  if (req.path === '/') return next();
  if (!req.path.startsWith('/api')) {
    req.url = '/api' + req.url;
  }
  next();
});

const QR_SECRET = "MIMC_SECRET_CRAFTCHECK_KEY_2026";

function validateEmail(email) {
  const re = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return re.test(String(email).toLowerCase());
}

function validatePassword(password) {
  return password && password.length >= 6;
}

function requireOrganizerRole(req, res, next) {
  const role = req.headers['x-user-role'];
  if (role !== 'organizer') {
    return res.status(403).json({ 
      error: "ACCESS DENIED: Role 'organizer' required to perform this action. Attendees cannot perform organizer actions!" 
    });
  }
  next();
}

/**
 * Format SQLite UTC timestamps into accurate local 12-hour time strings (Asia/Kolkata / IST)
 */
function formatLocalTimeString(dateStr) {
  if (!dateStr) return 'earlier';
  let isoStr = dateStr.toString().trim();
  if (!isoStr.includes('T')) {
    isoStr = isoStr.replace(' ', 'T');
  }
  if (!isoStr.endsWith('Z') && !isoStr.includes('+')) {
    isoStr += 'Z';
  }
  const dateObj = new Date(isoStr);
  if (isNaN(dateObj.getTime())) return dateStr;

  // Add IST offset (+5 hours 30 minutes = +19,800,000 milliseconds)
  const istDate = new Date(dateObj.getTime() + (5.5 * 60 * 60 * 1000));
  let hours = istDate.getUTCHours();
  const minutes = istDate.getUTCMinutes().toString().padStart(2, '0');
  const seconds = istDate.getUTCSeconds().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;

  return `${hours}:${minutes}:${seconds} ${ampm} IST`;
}

/**
 * Seed initial sample events if none exist
 */
db.serialize(() => {
  db.get(`SELECT COUNT(*) as count FROM events`, (err, row) => {
    if (row && row.count === 0) {
      const stmt = db.prepare(`
        INSERT INTO events (id, name, date, location, capacity, poster_url, description, prerequisites, contact_no)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      stmt.run(
        'evt_1',
        'Minecraft Coding Hackathon 2026',
        'Aug 25, 2026 at 5:00 PM',
        'Main Auditorium, Block A',
        50,
        'https://images.unsplash.com/photo-1542751371-adc38448a05e?q=80&w=600&auto=format&fit=crop',
        'Compete in team building, crafting algorithms, and deploying real-time game bots!',
        'Laptop required, basic programming knowledge, enthusiasm for gaming.',
        '+91 9876543210'
      );

      stmt.run(
        'evt_2',
        'Redstone AI & Robotics Expo',
        'Aug 26, 2026 at 2:00 PM',
        'Tech Innovation Lab 1',
        30,
        'https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=600&auto=format&fit=crop',
        'Explore redstone circuit automation, microcontroller sensor integration, and AI models.',
        'Interest in electronics and robotics. No prior hardware experience needed.',
        '+91 9123456789'
      );

      stmt.run(
        'evt_3',
        'Netherite Game Dev Summit',
        'Aug 27, 2026 at 10:00 AM',
        'Grand Conference Center',
        100,
        'https://images.unsplash.com/photo-1511512578047-dfb367046420?q=80&w=600&auto=format&fit=crop',
        'Learn 3D game physics, shader programming, and multiplayer netcode architecture.',
        'Unity/Unreal or Flutter basics recommended.',
        '+91 9988776655'
      );

      stmt.finalize();
    }
  });
});

function generateDynamicQRToken(registrationId, timestamp = Date.now()) {
  const timeWindow = Math.floor(timestamp / (15 * 1000));
  const hmac = crypto.createHmac('sha256', QR_SECRET);
  hmac.update(`${registrationId}:${timeWindow}`);
  return `${registrationId}:${timeWindow}:${hmac.digest('hex').substring(0, 8)}`;
}

function validateDynamicQRToken(token) {
  if (!token || !token.includes(':')) return { valid: false, reason: "Malformed QR Token" };
  
  const parts = token.split(':');
  if (parts.length !== 3) return { valid: false, reason: "Invalid Token Structure" };
  
  const [regId, tokenWindowStr, hash] = parts;
  const tokenWindow = parseInt(tokenWindowStr, 10);
  const currentWindow = Math.floor(Date.now() / (15 * 1000));
  
  if (Math.abs(currentWindow - tokenWindow) > 1) {
    return { 
      valid: false, 
      registrationId: regId,
      reason: "EXPIRED / SCREENSHOT DETECTED: QR code timestamp has expired. Please show live QR code." 
    };
  }

  const hmac = crypto.createHmac('sha256', QR_SECRET);
  hmac.update(`${regId}:${tokenWindowStr}`);
  const expectedHash = hmac.digest('hex').substring(0, 8);

  if (hash !== expectedHash) {
    return { valid: false, registrationId: regId, reason: "INVALID SIGNATURE: QR Code tampered" };
  }

  return { valid: true, registrationId: regId };
}

// ----------------------------------------------------
// AUTHENTICATION ENDPOINTS
// ----------------------------------------------------

app.post('/api/auth/signup', (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({ error: "Name, email, and password are required" });
  }

  if (!validateEmail(email)) {
    return res.status(400).json({ error: "Invalid email format." });
  }

  if (!validatePassword(password)) {
    return res.status(400).json({ error: "Password must be at least 6 characters long." });
  }

  const passHash = hashPassword(password);
  const userId = `usr_${Date.now()}`;

  db.run(
    `INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, 'attendee')`,
    [userId, name, email.toLowerCase().trim(), passHash],
    function(err) {
      if (err) {
        if (err.message.includes("UNIQUE constraint failed")) {
          return res.status(400).json({ error: "An account with this email already exists." });
        }
        return res.status(500).json({ error: err.message });
      }

      return res.json({
        success: true,
        user: { id: userId, name, email: email.toLowerCase().trim(), role: 'attendee' }
      });
    }
  );
});

app.post('/api/auth/login', (req, res) => {
  const { email, password, role } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  const cleanEmail = email.toLowerCase().trim();
  const passHash = hashPassword(password);

  if (role === 'organizer') {
    const allowedOrganizers = ['pasari@gmail.com', 'darsh@gmail.com'];
    if (!allowedOrganizers.includes(cleanEmail)) {
      return res.status(403).json({ 
        error: "ACCESS DENIED: Unauthorized Organizer account! Only authorized Organizers (pasari@gmail.com or darsh@gmail.com) can log in as Organizer." 
      });
    }
  }

  db.get(
    `SELECT * FROM users WHERE email = ? AND password_hash = ?`,
    [cleanEmail, passHash],
    (err, user) => {
      if (err) return res.status(500).json({ error: err.message });

      if (!user) {
        return res.status(401).json({ error: "Invalid email or password." });
      }

      return res.json({
        success: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role
        }
      });
    }
  );
});

// ----------------------------------------------------
// EVENT ENDPOINTS
// ----------------------------------------------------

app.get('/api/events', (req, res) => {
  const query = `
    SELECT e.*, 
           COUNT(r.id) as registered_count,
           (e.capacity - COUNT(r.id)) as available_seats
    FROM events e
    LEFT JOIN registrations r ON e.id = r.event_id
    GROUP BY e.id
    ORDER BY e.created_at DESC
  `;

  db.all(query, [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ events: rows });
  });
});

app.post('/api/events', requireOrganizerRole, (req, res) => {
  const { name, date, location, capacity, poster_url, description, prerequisites, contact_no } = req.body;
  const eventId = `evt_${Date.now()}`;
  
  if (!name || !capacity) {
    return res.status(400).json({ error: "Event name and capacity are required" });
  }

  const query = `
    INSERT INTO events (id, name, date, location, capacity, poster_url, description, prerequisites, contact_no) 
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  db.run(
    query, 
    [
      eventId, 
      name, 
      date || 'Aug 25, 2026 at 5:00 PM', 
      location || 'Main Auditorium', 
      parseInt(capacity, 10),
      poster_url || '',
      description || '',
      prerequisites || '',
      contact_no || ''
    ], 
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ 
        success: true, 
        event: { 
          id: eventId, name, date, location, capacity: parseInt(capacity, 10),
          poster_url, description, prerequisites, contact_no
        } 
      });
    }
  );
});

app.delete('/api/events/:id', requireOrganizerRole, (req, res) => {
  const eventId = req.params.id;

  db.serialize(() => {
    db.run(`DELETE FROM checkins WHERE event_id = ?`, [eventId]);
    db.run(`DELETE FROM registrations WHERE event_id = ?`, [eventId]);
    db.run(`DELETE FROM events WHERE id = ?`, [eventId], function(err) {
      if (err) return res.status(500).json({ error: err.message });
      return res.json({ success: true, message: "Event deleted successfully." });
    });
  });
});

// ----------------------------------------------------
// DISTINCT USER REGISTRATIONS
// ----------------------------------------------------
app.get('/api/registrations/user/:email', (req, res) => {
  const email = req.params.email.toLowerCase().trim();

  const query = `
    SELECT r.id as registration_id, r.attendee_name, r.attendee_email, r.registered_at,
           e.id as event_id, e.name as event_name, e.date as event_date, 
           e.location as event_location, e.capacity, e.poster_url, 
           e.description, e.prerequisites, e.contact_no,
           CASE WHEN c.id IS NOT NULL THEN 1 ELSE 0 END as checked_in
    FROM registrations r
    JOIN events e ON r.event_id = e.id
    LEFT JOIN checkins c ON r.id = c.registration_id AND r.event_id = c.event_id
    WHERE r.attendee_email = ?
    ORDER BY r.registered_at DESC
  `;

  db.all(query, [email], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });

    const passes = (rows || []).map(r => ({
      registration_id: r.registration_id,
      attendee_name: r.attendee_name,
      attendee_email: r.attendee_email,
      registered_at: r.registered_at,
      checked_in: Boolean(r.checked_in),
      qrToken: generateDynamicQRToken(r.registration_id),
      event: {
        id: r.event_id,
        name: r.event_name,
        date: r.event_date,
        location: r.event_location,
        capacity: r.capacity,
        poster_url: r.poster_url,
        description: r.description,
        prerequisites: r.prerequisites,
        contact_no: r.contact_no
      }
    }));

    res.json({ passes });
  });
});

// ----------------------------------------------------
// ATOMIC REGISTRATION
// ----------------------------------------------------
app.post('/api/register', (req, res) => {
  const { event_id, attendee_name, attendee_email } = req.body;

  if (!event_id || !attendee_name || !attendee_email) {
    return res.status(400).json({ error: "Missing required registration details" });
  }

  const cleanEmail = attendee_email.toLowerCase().trim();
  const regId = `reg_${Date.now()}_${Math.floor(Math.random()*100000)}`;

  const atomicInsertSql = `
    INSERT INTO registrations (id, event_id, attendee_name, attendee_email)
    SELECT ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM registrations WHERE event_id = ?) < (SELECT capacity FROM events WHERE id = ?);
  `;

  db.run(
    atomicInsertSql,
    [regId, event_id, attendee_name, cleanEmail, event_id, event_id],
    function(err) {
      if (err) {
        if (err.message.includes("UNIQUE constraint failed")) {
          return res.status(400).json({ error: "You are already registered for this event!" });
        }
        return res.status(500).json({ error: err.message });
      }

      if (this.changes === 0) {
        return db.get(`SELECT capacity FROM events WHERE id = ?`, [event_id], (err2, ev) => {
          if (!ev) return res.status(404).json({ error: "Event not found" });
          return res.status(400).json({ 
            error: `EVENT FULL: Capacity limit of ${ev.capacity} attendees reached!` 
          });
        });
      }

      const qrToken = generateDynamicQRToken(regId);
      return res.json({
        success: true,
        registration: {
          id: regId,
          event_id,
          attendee_name,
          attendee_email: cleanEmail,
          qrToken
        }
      });
    }
  );
});

app.get('/api/qr/token/:registration_id', (req, res) => {
  const regId = req.params.registration_id;
  const qrToken = generateDynamicQRToken(regId);
  const now = Date.now();
  const timeRemainingInWindow = 15 - Math.floor((now % 15000) / 1000);
  res.json({ registration_id: regId, qrToken, expiresInSeconds: timeRemainingInWindow });
});

// ----------------------------------------------------
// ATOMIC SCAN CHECK-IN (Accurate Local Time Formatting)
// ----------------------------------------------------
app.post('/api/checkin', requireOrganizerRole, (req, res) => {
  const { event_id, qrToken, scanner_id } = req.body;
  const station = scanner_id || 'Station-1';

  const validation = validateDynamicQRToken(qrToken);
  if (!validation.valid) {
    return res.status(400).json({ 
      success: false, 
      status: "REJECTED", 
      reason: validation.reason 
    });
  }

  const registrationId = validation.registrationId;

  db.get(`SELECT * FROM registrations WHERE id = ? AND event_id = ?`, [registrationId, event_id], (err, reg) => {
    if (err || !reg) {
      return db.get(
        `SELECT r.*, e.name as event_name, e.id as target_event_id 
         FROM registrations r 
         JOIN events e ON r.event_id = e.id 
         WHERE r.id = ?`,
        [registrationId],
        (err2, altReg) => {
          if (altReg) {
            return res.status(400).json({
              success: false,
              status: "WRONG_EVENT",
              reason: `⚠️ WRONG EVENT: Ticket is valid for '${altReg.event_name}', but you have another event selected in your dashboard dropdown!`,
              target_event_id: altReg.target_event_id,
              target_event_name: altReg.event_name,
              attendee_name: altReg.attendee_name
            });
          }
          return res.status(404).json({
            success: false,
            status: "REJECTED",
            reason: "Invalid ticket registration: Ticket not found in system database."
          });
        }
      );
    }

    const checkinId = `chk_${Date.now()}_${Math.floor(Math.random()*100000)}`;
    const nowIso = new Date().toISOString();

    db.run(
      `INSERT INTO checkins (id, event_id, registration_id, attendee_name, scanner_id, checked_in_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [checkinId, event_id, registrationId, reg.attendee_name, station, nowIso],
      function(err2) {
        if (err2) {
          if (err2.message.includes("UNIQUE constraint failed")) {
            return db.get(
              `SELECT checked_in_at, scanner_id FROM checkins WHERE event_id = ? AND registration_id = ?`,
              [event_id, registrationId],
              (err3, prevScan) => {
                const prevTime = prevScan ? formatLocalTimeString(prevScan.checked_in_at) : 'earlier';
                const prevStation = prevScan ? prevScan.scanner_id : 'Station-1';
                return res.status(409).json({
                  success: false,
                  status: "DUPLICATE_REJECTED",
                  reason: `DUPLICATE ENTRY: Already checked in at ${prevTime} via ${prevStation}!`,
                  attendee_name: reg.attendee_name
                });
              }
            );
          }
          return res.status(500).json({ success: false, status: "REJECTED", reason: err2.message });
        }

        return res.json({
          success: true,
          status: "SUCCESS",
          message: `Checked in successfully! Welcome, ${reg.attendee_name}.`,
          attendee_name: reg.attendee_name,
          checked_in_at: nowIso,
          scanner_id: station
        });
      }
    );
  });
});

// ----------------------------------------------------
// OFFLINE SYNC ENDPOINT
// ----------------------------------------------------
app.post('/api/checkin/sync', requireOrganizerRole, (req, res) => {
  const { offline_scans } = req.body;

  if (!Array.isArray(offline_scans) || offline_scans.length === 0) {
    return res.json({ synced: 0, results: [] });
  }

  const results = [];
  let processed = 0;

  offline_scans.forEach((scan) => {
    const checkinId = `chk_off_${Date.now()}_${Math.floor(Math.random()*100000)}`;
    const nowIso = scan.scanned_at || new Date().toISOString();

    db.run(
      `INSERT INTO checkins (id, event_id, registration_id, attendee_name, scanner_id, checked_in_at, is_offline) VALUES (?, ?, ?, ?, ?, ?, 1)`,
      [checkinId, scan.event_id, scan.registration_id, scan.attendee_name || 'Attendee', scan.scanner_id || 'OfflineStation', nowIso],
      function(err) {
        if (err && err.message.includes("UNIQUE constraint failed")) {
          results.push({ registration_id: scan.registration_id, status: "COLLISION_REJECTED", reason: "Already checked in online" });
        } else if (err) {
          results.push({ registration_id: scan.registration_id, status: "ERROR", reason: err.message });
        } else {
          results.push({ registration_id: scan.registration_id, status: "SYNCED" });
        }
        processed++;
        if (processed === offline_scans.length) {
          res.json({ success: true, processedCount: processed, results });
        }
      }
    );
  });
});

// ----------------------------------------------------
// LIVE DASHBOARD STATS
// ----------------------------------------------------
app.get('/api/dashboard/stats/:event_id', (req, res) => {
  const eventId = req.params.event_id;

  db.get(`SELECT * FROM events WHERE id = ?`, [eventId], (err, event) => {
    if (err || !event) return res.status(404).json({ error: "Event not found" });

    db.all(`SELECT * FROM registrations WHERE event_id = ?`, [eventId], (err2, regs) => {
      db.all(`SELECT * FROM checkins WHERE event_id = ? ORDER BY checked_in_at DESC`, [eventId], (err3, checkins) => {
        const totalRegistered = regs ? regs.length : 0;
        const totalCheckedIn = checkins ? checkins.length : 0;
        const spotsRemaining = Math.max(0, event.capacity - totalRegistered);
        const noShowCount = Math.max(0, totalRegistered - totalCheckedIn);
        const noShowPercent = totalRegistered > 0 ? ((noShowCount / totalRegistered) * 100).toFixed(1) : 0;

        res.json({
          event,
          totalRegistered,
          totalCheckedIn,
          spotsRemaining,
          noShowPercent,
          checkins: (checkins || []).map(c => ({
            ...c,
            checked_in_at_local: formatLocalTimeString(c.checked_in_at)
          })),
          registrations: regs || []
        });
      });
    });
  });
});

// ----------------------------------------------------
// AI INSIGHTS ENDPOINT
// ----------------------------------------------------
app.post('/api/ai/insights', requireOrganizerRole, (req, res) => {
  const { event_id, question } = req.body;

  db.get(`SELECT * FROM events WHERE id = ?`, [event_id], (err, event) => {
    const capacity = event ? event.capacity : 100;
    const eventName = event ? event.name : "Club Event";
    
    db.all(`SELECT * FROM registrations WHERE event_id = ? ORDER BY registered_at DESC`, [event_id], (err2, regs) => {
      db.all(`SELECT * FROM checkins WHERE event_id = ? ORDER BY checked_in_at DESC`, [event_id], (err3, checkins) => {
        const totalRegistered = regs ? regs.length : 0;
        const totalCheckedIn = checkins ? checkins.length : 0;
        const spotsRemaining = Math.max(0, capacity - totalRegistered);
        const noShowCount = Math.max(0, totalRegistered - totalCheckedIn);
        const noShowPercent = totalRegistered > 0 ? ((noShowCount / totalRegistered) * 100).toFixed(1) : "0.0";

        const aiResponse = generateAIInsights(question, {
          eventName,
          totalRegistered,
          totalCheckedIn,
          capacity,
          spotsRemaining,
          noShowPercent,
          peakHour: "6:00 PM - 7:00 PM",
          recentCheckins: checkins || [],
          recentRegistrations: regs || []
        });

        res.json(aiResponse);
      });
    });
  });
});

// ----------------------------------------------------
// DISTINCT EVENT EXPORT DATA TO CSV
// ----------------------------------------------------
app.get('/api/export/csv/:event_id', (req, res) => {
  const eventId = req.params.event_id;

  db.get(`SELECT * FROM events WHERE id = ?`, [eventId], (err, event) => {
    if (err || !event) return res.status(404).send("Event not found");

    db.all(
      `SELECT r.id as registration_id, r.attendee_name, r.attendee_email, r.registered_at, 
              c.checked_in_at, c.scanner_id,
              CASE WHEN c.id IS NOT NULL THEN 'CHECKED IN' ELSE 'NOT CHECKED IN' END as status
       FROM registrations r
       LEFT JOIN checkins c ON r.id = c.registration_id AND r.event_id = c.event_id
       WHERE r.event_id = ?
       ORDER BY r.registered_at ASC`,
      [eventId],
      (err2, rows) => {
        if (err2) return res.status(500).send("Error exporting data");

        const registeredCount = rows ? rows.length : 0;
        const checkedInCount = (rows || []).filter(r => r.status === 'CHECKED IN').length;

        let csv = `=======================================================\n`;
        csv += `CRAFTCHECK EVENT ATTENDANCE REPORT\n`;
        csv += `Event Name: "${event.name}"\n`;
        csv += `Event ID: "${event.id}"\n`;
        csv += `Date & Time: "${event.date}"\n`;
        csv += `Location: "${event.location}"\n`;
        csv += `Total Registered: ${registeredCount} / ${event.capacity}\n`;
        csv += `Total Checked-In: ${checkedInCount}\n`;
        csv += `Report Generated At: "${new Date().toLocaleString()}"\n`;
        csv += `=======================================================\n\n`;

        csv += `Registration ID,Attendee Name,Email,Registered At,Status,Checked-In Time,Scanner Station\n`;
        
        (rows || []).forEach(r => {
          const localTime = r.checked_in_at ? formatLocalTimeString(r.checked_in_at) : 'N/A';
          csv += `"${r.registration_id}","${r.attendee_name}","${r.attendee_email}","${r.registered_at}","${r.status}","${localTime}","${r.scanner_id || 'N/A'}"\n`;
        });

        const safeFilename = event.name.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename=craftcheck_${safeFilename}_export.csv`);
        res.send(csv);
      }
    );
  });
});

// Start Server
app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`⛏️  CraftCheck Backend running on http://localhost:${PORT}`);
  console.log(`⚡ Concurrency WAL SQLite Engine Active`);
  console.log(`🔒 Dynamic 15s Anti-Screenshot Rotating QR System Online`);
  console.log(`🛡️  Role-Based Auth & Authorized Organizers Enforced`);
  console.log(`=======================================================`);
});
