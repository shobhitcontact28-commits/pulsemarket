const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, 'forecast.db'));

function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS markets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      question TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      declared_result TEXT
    );

    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      department TEXT NOT NULL,
      current_streak INTEGER NOT NULL DEFAULT 0,
      correct_predictions INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      market_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      vote TEXT NOT NULL,
      comment TEXT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (market_id) REFERENCES markets(id),
      FOREIGN KEY (user_id) REFERENCES users(user_id)
    );

    CREATE TABLE IF NOT EXISTS winners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      market_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      reward TEXT NOT NULL,
      FOREIGN KEY (market_id) REFERENCES markets(id),
      FOREIGN KEY (user_id) REFERENCES users(user_id)
    );
  `);

  // Add streak columns to existing users table if upgrading
  try {
    db.exec(`ALTER TABLE users ADD COLUMN current_streak INTEGER NOT NULL DEFAULT 0`);
  } catch (e) { /* already exists */ }
  try {
    db.exec(`ALTER TABLE users ADD COLUMN correct_predictions INTEGER NOT NULL DEFAULT 0`);
  } catch (e) { /* already exists */ }

  // Seed default markets if not already present
  const count = db.prepare('SELECT COUNT(*) as cnt FROM markets').get();
  if (count.cnt === 0) {
    const insert = db.prepare('INSERT INTO markets (category, question, status) VALUES (?, ?, ?)');
    insert.run('Sales', 'Will sales exceed $50M this quarter?', 'OPEN');
    insert.run('Product', 'Will the mobile app launch before July 30?', 'OPEN');
    insert.run('Operations', 'Will customer churn fall below 5% this quarter?', 'OPEN');
  }
}

module.exports = { db, initializeDatabase };
