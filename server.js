const express = require('express');
const path = require('path');
const { db, initializeDatabase } = require('./database');

const app = express();
const PORT = 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

initializeDatabase();

// ─── MARKETS ─────────────────────────────────────────────────────────────────

app.get('/api/markets', (req, res) => {
  const markets = db.prepare('SELECT * FROM markets').all();

  const result = markets.map(market => {
    const latestVotes = db.prepare(`
      SELECT p.user_id, p.vote
      FROM predictions p
      INNER JOIN (
        SELECT user_id, MAX(timestamp) as max_ts
        FROM predictions WHERE market_id = ?
        GROUP BY user_id
      ) latest ON p.user_id = latest.user_id AND p.timestamp = latest.max_ts
      WHERE p.market_id = ?
    `).all(market.id, market.id);

    const totalVotes = latestVotes.length;
    const yesVotes   = latestVotes.filter(v => v.vote === 'YES').length;
    const noVotes    = latestVotes.filter(v => v.vote === 'NO').length;
    const yesPct     = totalVotes > 0 ? Math.round((yesVotes / totalVotes) * 100) : 0;
    const noPct      = totalVotes > 0 ? Math.round((noVotes  / totalVotes) * 100) : 0;

    return { ...market, totalVotes, yesVotes, noVotes, yesPct, noPct };
  });

  res.json(result);
});

// ─── USERS ────────────────────────────────────────────────────────────────────

app.post('/api/users', (req, res) => {
  const { user_id, name, department } = req.body;
  if (!user_id || !name || !department)
    return res.status(400).json({ error: 'user_id, name, and department are required.' });

  const existing = db.prepare('SELECT * FROM users WHERE user_id = ?').get(user_id);
  if (existing) {
    db.prepare('UPDATE users SET name = ?, department = ? WHERE user_id = ?').run(name, department, user_id);
    return res.json({ message: 'User updated.', user: { ...existing, name, department } });
  }

  db.prepare('INSERT INTO users (user_id, name, department) VALUES (?, ?, ?)').run(user_id, name, department);
  res.json({ message: 'User registered.', user: { user_id, name, department, current_streak: 0, correct_predictions: 0 } });
});

app.get('/api/users/:user_id', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(req.params.user_id);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  res.json(user);
});

// GET top forecasters (streak >= 5)
app.get('/api/forecasters', (req, res) => {
  const { department } = req.query;
  let rows = db.prepare(
    `SELECT * FROM users WHERE current_streak >= 5 ORDER BY current_streak DESC, correct_predictions DESC`
  ).all();
  if (department && department !== 'all') {
    rows = rows.filter(u => u.department === department);
  }
  res.json(rows);
});

// ─── PREDICTIONS ──────────────────────────────────────────────────────────────

app.post('/api/predictions', (req, res) => {
  const { market_id, user_id, vote, comment } = req.body;

  if (!market_id || !user_id || !vote)
    return res.status(400).json({ error: 'market_id, user_id, and vote are required.' });
  if (!['YES', 'NO'].includes(vote))
    return res.status(400).json({ error: 'vote must be YES or NO.' });

  const market = db.prepare('SELECT * FROM markets WHERE id = ?').get(market_id);
  if (!market) return res.status(404).json({ error: 'Market not found.' });
  if (market.status === 'CLOSED') return res.status(400).json({ error: 'This market is closed.' });
  if (market.status === 'LOCKED') return res.status(400).json({ error: 'Predictions for this event are now locked.' });

  const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(user_id);
  if (!user) return res.status(404).json({ error: 'User not found. Please register first.' });

  db.prepare('INSERT INTO predictions (market_id, user_id, vote, comment) VALUES (?, ?, ?, ?)')
    .run(market_id, user_id, vote, comment || null);

  res.json({ message: 'Prediction submitted successfully.' });
});

app.get('/api/markets/:market_id/predictions', (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, u.name, u.department
    FROM predictions p
    INNER JOIN (
      SELECT user_id, MAX(timestamp) as max_ts
      FROM predictions WHERE market_id = ?
      GROUP BY user_id
    ) latest ON p.user_id = latest.user_id AND p.timestamp = latest.max_ts
    JOIN users u ON p.user_id = u.user_id
    WHERE p.market_id = ?
    ORDER BY p.timestamp DESC
  `).all(req.params.market_id, req.params.market_id);
  res.json(rows);
});

app.get('/api/markets/:market_id/myvote/:user_id', (req, res) => {
  const row = db.prepare(`
    SELECT vote, comment FROM predictions
    WHERE market_id = ? AND user_id = ?
    ORDER BY timestamp DESC LIMIT 1
  `).get(req.params.market_id, req.params.user_id);
  if (!row) return res.json({ vote: null });
  res.json(row);
});

// ─── ADMIN ────────────────────────────────────────────────────────────────────

app.get('/api/admin/markets', (req, res) => {
  res.json(db.prepare('SELECT * FROM markets').all());
});

// Lock / unlock a market
app.post('/api/admin/lock', (req, res) => {
  const { market_id } = req.body;
  if (!market_id) return res.status(400).json({ error: 'market_id is required.' });

  const market = db.prepare('SELECT * FROM markets WHERE id = ?').get(market_id);
  if (!market) return res.status(404).json({ error: 'Market not found.' });
  if (market.status === 'CLOSED') return res.status(400).json({ error: 'Market is already closed.' });

  const newStatus = market.status === 'LOCKED' ? 'OPEN' : 'LOCKED';
  db.prepare('UPDATE markets SET status = ? WHERE id = ?').run(newStatus, market_id);
  res.json({ message: `Market ${newStatus === 'LOCKED' ? 'locked' : 'unlocked'}.`, status: newStatus });
});

// Declare result — winners tracked for streaks only, no reward labels
app.post('/api/admin/declare', (req, res) => {
  const { market_id, result } = req.body;
  if (!market_id || !result) return res.status(400).json({ error: 'market_id and result are required.' });
  if (!['YES WON', 'NO WON', 'TIE'].includes(result))
    return res.status(400).json({ error: 'result must be YES WON, NO WON, or TIE.' });

  const market = db.prepare('SELECT * FROM markets WHERE id = ?').get(market_id);
  if (!market) return res.status(404).json({ error: 'Market not found.' });

  db.prepare('UPDATE markets SET status = ?, declared_result = ? WHERE id = ?')
    .run('CLOSED', result, market_id);

  db.prepare('DELETE FROM winners WHERE market_id = ?').run(market_id);

  if (result !== 'TIE') {
    const winningVote = result === 'YES WON' ? 'YES' : 'NO';

    const latestVotes = db.prepare(`
      SELECT p.user_id, p.vote
      FROM predictions p
      INNER JOIN (
        SELECT user_id, MAX(timestamp) as max_ts
        FROM predictions WHERE market_id = ?
        GROUP BY user_id
      ) latest ON p.user_id = latest.user_id AND p.timestamp = latest.max_ts
      WHERE p.market_id = ?
    `).all(market_id, market_id);

    // winners table: reward column kept in schema but stored as empty string
    const insertWinner = db.prepare('INSERT INTO winners (market_id, user_id, reward) VALUES (?, ?, ?)');
    const updateStreak = db.prepare(`
      UPDATE users SET current_streak = current_streak + 1,
                       correct_predictions = correct_predictions + 1
      WHERE user_id = ?
    `);
    const resetStreak = db.prepare('UPDATE users SET current_streak = 0 WHERE user_id = ?');

    db.transaction(() => {
      for (const v of latestVotes) {
        if (v.vote === winningVote) {
          insertWinner.run(parseInt(market_id), v.user_id, '');  // no reward label
          updateStreak.run(v.user_id);
        } else {
          resetStreak.run(v.user_id);
        }
      }
    })();
  }

  res.json({ message: `Market declared: ${result}` });
});

// Winners for a market — returns name + department only
app.get('/api/admin/winners/:market_id', (req, res) => {
  const rows = db.prepare(`
    SELECT w.market_id, w.user_id, u.name, u.department
    FROM winners w JOIN users u ON w.user_id = u.user_id
    WHERE w.market_id = ?
    ORDER BY u.name ASC
  `).all(req.params.market_id);
  res.json(rows);
});

// ─── RESET ────────────────────────────────────────────────────────────────────

app.get('/reset', (req, res) => {
  db.prepare('DELETE FROM predictions').run();
  db.prepare('DELETE FROM winners').run();
  db.prepare("UPDATE markets SET status = 'OPEN', declared_result = NULL").run();
  db.prepare("UPDATE users SET current_streak = 0, correct_predictions = 0").run();
  res.json({ message: 'System reset successfully' });
});

// ─── ROUTES ───────────────────────────────────────────────────────────────────

app.get('/admin',     (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/dashboard', (req, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));

app.listen(PORT, () => {
  console.log(`\n🚀 PulseMarket running at http://localhost:${PORT}`);
  console.log(`🔧 Admin panel at http://localhost:${PORT}/admin`);
  console.log(`📊 Insights dashboard at http://localhost:${PORT}/dashboard`);
  console.log(`♻️  Reset system at http://localhost:${PORT}/reset\n`);
});
