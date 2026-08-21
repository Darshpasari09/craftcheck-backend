const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const crypto = require('crypto');

const dbPath = path.join(__dirname, 'craftcheck.db');
const db = new sqlite3.Database(dbPath);

/**
 * Password hashing helper using SHA-256 with salt
 */
function hashPassword(password) {
  const salt = "CRAFTCHECK_SECURE_SALT_2026";
  return crypto.createHash('sha256').update(password + salt).digest('hex');
}

// Enable WAL mode for high performance & safe concurrency locks
db.serialize(() => {
  db.run("PRAGMA journal_mode = WAL;");
  db.run("PRAGMA foreign_keys = ON;");

  // 1. Users Table (Authentication & Security)
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `, () => {
    // Seed the 2 specific authorized Organizer accounts
    const organizer1Hash = hashPassword("pasari@123");
    const organizer2Hash = hashPassword("darsh@123");

    db.run(
      `INSERT OR IGNORE INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
      ['org_pasari', 'Pasari Admin', 'pasari@gmail.com', organizer1Hash, 'organizer']
    );
    db.run(
      `INSERT OR IGNORE INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
      ['org_darsh', 'Darsh Admin', 'darsh@gmail.com', organizer2Hash, 'organizer']
    );
  });

  // 2. Events Table (Rich Club Event Schema)
  db.run(`
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      date TEXT NOT NULL,
      location TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      poster_url TEXT DEFAULT '',
      description TEXT DEFAULT '',
      prerequisites TEXT DEFAULT '',
      contact_no TEXT DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Migrate existing events table if needed (add missing columns safely)
  const columnsToAdd = [
    { name: 'poster_url', type: "TEXT DEFAULT ''" },
    { name: 'description', type: "TEXT DEFAULT ''" },
    { name: 'prerequisites', type: "TEXT DEFAULT ''" },
    { name: 'contact_no', type: "TEXT DEFAULT ''" },
  ];

  columnsToAdd.forEach((col) => {
    db.run(`ALTER TABLE events ADD COLUMN ${col.name} ${col.type}`, (err) => {
      // Ignore if column already exists
    });
  });

  // 3. Registrations Table
  db.run(`
    CREATE TABLE IF NOT EXISTS registrations (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      attendee_name TEXT NOT NULL,
      attendee_email TEXT NOT NULL,
      registered_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (event_id) REFERENCES events(id),
      UNIQUE(event_id, attendee_email)
    )
  `);

  // 4. Check-Ins Table
  db.run(`
    CREATE TABLE IF NOT EXISTS checkins (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      registration_id TEXT NOT NULL,
      attendee_name TEXT NOT NULL,
      scanner_id TEXT DEFAULT 'Station-1',
      checked_in_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      is_offline INTEGER DEFAULT 0,
      FOREIGN KEY (event_id) REFERENCES events(id),
      UNIQUE(event_id, registration_id)
    )
  `);
});

module.exports = { db, hashPassword };
