// ═══════════════════════════════════════════════════════════════════════════
//  PULSEMARKET — script.js
// ═══════════════════════════════════════════════════════════════════════════

// ── PERKS PER MARKET (participation incentives, new users only) ──────────────
const MARKET_PERKS = {
  1: 'You earned a perk: Free Coffee ☕',
  2: 'You earned a perk: Free meal at Subway 🥪',
  3: 'You earned a perk: 40% discount on Uber 🚗'
};

// ── UTILITIES ────────────────────────────────────────────────────────────────

function generateUID() {
  return 'UF-' + Math.floor(10000 + Math.random() * 90000);
}

function toast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function streakTitle(streak, correct) {
  if (correct >= 10 || streak >= 10) return { title: 'Master Forecaster', icon: '🏆', cls: 'master' };
  if (correct >= 5  || streak >= 5)  return { title: 'Gold Forecaster',   icon: '🥇', cls: 'gold' };
  return null;
}

// ── SCREEN ROUTER ─────────────────────────────────────────────────────────────

const SCREENS = ['landing', 'register', 'change', 'vote', 'success'];

function showScreen(name) {
  SCREENS.forEach(s => {
    const el = document.getElementById(`screen-${s}`);
    if (el) el.classList.toggle('active', s === name);
  });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// ── STATE ─────────────────────────────────────────────────────────────────────

let currentUserId   = null;
let currentUserData = null;
let pendingVotes    = {};
let pendingUID      = null;
let isNewUser       = false; // tracks if this session is a new registration

// Tracks which market IDs the user has already seen a perk notification for
// (so it only shows once per vote selection per market per session)
let perkShownFor    = new Set();

// ── BACK BUTTONS ─────────────────────────────────────────────────────────────

document.querySelectorAll('.back-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.target || 'landing';
    if (target === 'landing') resetSessionState();
    showScreen(target);
  });
});

function resetSessionState() {
  currentUserId   = null;
  currentUserData = null;
  pendingVotes    = {};
  pendingUID      = null;
  isNewUser       = false;
  perkShownFor    = new Set();
  document.getElementById('header-uid').style.visibility = 'hidden';
  document.getElementById('header-uid').innerHTML = '<span>ID</span> —';
  document.getElementById('input-name').value = '';
  document.getElementById('input-dept').value = '';
  document.getElementById('change-uid-input').value = '';
  document.getElementById('change-user-info').style.display = 'none';
  document.getElementById('change-error').style.display = 'none';
  // Reset copy button state
  const copyBtn = document.getElementById('uid-copy-btn');
  if (copyBtn) { copyBtn.textContent = 'Copy'; copyBtn.classList.remove('copied'); }
  const hint = document.getElementById('uid-copy-confirm');
  if (hint) hint.textContent = '📋 Save this ID — you\'ll need it to edit predictions later.';
}

function updateHeaderUID(uid) {
  const el = document.getElementById('header-uid');
  el.style.visibility = 'visible';
  el.innerHTML = `<span>ID</span> ${uid}`;
}

// ── COPY ID BUTTON ────────────────────────────────────────────────────────────

document.getElementById('uid-copy-btn').addEventListener('click', () => {
  const uid = document.getElementById('register-uid-display').textContent.trim();
  if (!uid || uid === 'UF-00000') return;

  navigator.clipboard.writeText(uid).then(() => {
    const btn  = document.getElementById('uid-copy-btn');
    const hint = document.getElementById('uid-copy-confirm');
    btn.textContent = 'Copied!';
    btn.classList.add('copied');
    hint.textContent = '✓ ID copied to clipboard.';
    hint.classList.add('copied-hint');
    setTimeout(() => {
      btn.textContent = 'Copy';
      btn.classList.remove('copied');
      hint.textContent = '📋 Save this ID — you\'ll need it to edit predictions later.';
      hint.classList.remove('copied-hint');
    }, 2500);
  }).catch(() => {
    // Fallback for browsers without clipboard API
    const ta = document.createElement('textarea');
    ta.value = uid;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    toast('ID copied to clipboard.', 'success');
  });
});

// ── SCREEN 1: LANDING ─────────────────────────────────────────────────────────

document.getElementById('btn-new-user').addEventListener('click', () => {
  pendingUID = generateUID();
  document.getElementById('register-uid-display').textContent = pendingUID;
  showScreen('register');
});

document.getElementById('btn-change-opinion').addEventListener('click', () => {
  showScreen('change');
});

// ── SCREEN 2: REGISTER ────────────────────────────────────────────────────────

document.getElementById('register-submit-btn').addEventListener('click', async () => {
  const uid  = pendingUID;
  const name = document.getElementById('input-name').value.trim();
  const dept = document.getElementById('input-dept').value;

  if (!name) { toast('Please enter your name.', 'error'); return; }
  if (!dept)  { toast('Please select a department.', 'error'); return; }

  const btn = document.getElementById('register-submit-btn');
  btn.disabled = true;
  btn.textContent = 'Saving…';

  try {
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: uid, name, department: dept })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    currentUserId   = uid;
    currentUserData = data.user;
    isNewUser       = true;  // mark as new user for perk notifications
    updateHeaderUID(uid);
    await enterVotingScreen('new');
  } catch (err) {
    toast(err.message || 'Registration failed.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Continue to Predictions →';
  }
});

// ── SCREEN 3: CHANGE OPINION ──────────────────────────────────────────────────

document.getElementById('change-load-btn').addEventListener('click', async () => {
  const rawUid  = document.getElementById('change-uid-input').value.trim().toUpperCase();
  const errBox  = document.getElementById('change-error');
  const infoBox = document.getElementById('change-user-info');

  errBox.style.display  = 'none';
  infoBox.style.display = 'none';

  if (!rawUid) { toast('Please enter your User ID.', 'error'); return; }

  const btn = document.getElementById('change-load-btn');
  btn.disabled = true;
  btn.textContent = 'Looking up…';

  try {
    const res = await fetch(`/api/users/${rawUid}`);
    if (!res.ok) { errBox.style.display = 'block'; return; }
    const user = await res.json();

    const rank = streakTitle(user.current_streak, user.correct_predictions);
    const rankBadge = rank
      ? `<span class="inline-badge ${rank.cls}">${rank.icon} ${rank.title}</span>`
      : '';

    infoBox.style.display = 'block';
    infoBox.innerHTML = `
      <strong>${user.name}</strong>
      <span style="color:var(--text-muted);margin-left:0.5rem;">${user.department}</span>
      <span style="font-family:'DM Mono',monospace;font-size:0.72rem;color:var(--accent);margin-left:0.5rem;">${rawUid}</span>
      ${rankBadge}
    `;

    currentUserId   = rawUid;
    currentUserData = user;
    isNewUser       = false; // returning user — no perks
    updateHeaderUID(rawUid);
    await enterVotingScreen('change');
  } catch (e) {
    toast('Could not load user. Check server connection.', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Load My Predictions →';
  }
});

// ── SCREEN 4: VOTING ─────────────────────────────────────────────────────────

async function enterVotingScreen(mode) {
  pendingVotes = {};
  perkShownFor = new Set();
  showScreen('vote');

  const chip  = document.getElementById('voting-as-chip');
  const label = document.getElementById('vote-screen-label');
  const rank  = currentUserData
    ? streakTitle(currentUserData.current_streak, currentUserData.correct_predictions)
    : null;

  if (mode === 'change') {
    label.textContent = 'Update Your Predictions';
    chip.innerHTML = `
      <span class="chip-label">Voting as</span>
      <span class="chip-name">${currentUserData.name}</span>
      <span class="chip-uid">${currentUserId}</span>
      ${rank ? `<span class="chip-badge ${rank.cls}">${rank.icon} ${rank.title}</span>` : ''}
    `;
    chip.style.display = 'flex';
  } else {
    label.textContent = 'Q3 2025 Predictions';
    chip.innerHTML = `
      <span class="chip-label">Your ID</span>
      <span class="chip-uid">${currentUserId}</span>
    `;
    chip.style.display = 'flex';
  }

  document.getElementById('global-submit-zone').style.display = 'none';
  await loadMarkets();
}

async function loadMarkets() {
  const container = document.getElementById('markets-container');
  container.innerHTML = `<div class="loading-state"><div class="spinner"></div><br>Loading markets…</div>`;

  try {
    const res = await fetch('/api/markets');
    const markets = await res.json();

    const voteResults = await Promise.all(
      markets.map(m =>
        fetch(`/api/markets/${m.id}/myvote/${currentUserId}`)
          .then(r => r.json())
          .then(v => ({ marketId: m.id, vote: v.vote, comment: v.comment }))
          .catch(() => ({ marketId: m.id, vote: null, comment: null }))
      )
    );
    const savedVoteMap = {};
    voteResults.forEach(v => { savedVoteMap[v.marketId] = v; });

    container.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'markets-grid';

    markets.forEach(market => {
      const saved = savedVoteMap[market.id];
      if (saved?.vote && !pendingVotes[market.id]) {
        pendingVotes[market.id] = { vote: saved.vote, comment: saved.comment || '' };
      }
      grid.appendChild(buildMarketCard(market, saved));
    });

    container.appendChild(grid);
    updateSubmitZone();
  } catch (e) {
    container.innerHTML = `<div class="loading-state" style="color:var(--no);">Failed to load markets.</div>`;
  }
}

// ── BUILD MARKET CARD ─────────────────────────────────────────────────────────

function buildMarketCard(market, savedVote) {
  const card = document.createElement('div');
  const isLocked   = market.status === 'LOCKED';
  const isClosed   = market.status === 'CLOSED';
  const isDisabled = isLocked || isClosed;

  card.className = `market-card${isClosed ? ' closed' : ''}${isLocked ? ' locked' : ''}`;
  card.dataset.marketId = market.id;

  const catClass   = market.category.toLowerCase();
  const activeVote = pendingVotes[market.id]?.vote || savedVote?.vote || null;
  const yesActive  = activeVote === 'YES' ? 'active' : '';
  const noActive   = activeVote === 'NO'  ? 'active' : '';

  const savedTag = savedVote?.vote
    ? `<span class="my-vote-tag ${savedVote.vote.toLowerCase()}">saved: ${savedVote.vote}</span>`
    : '';

  let statusBadgeClass = 'status-open';
  let statusLabel = 'OPEN';
  if (isLocked) { statusBadgeClass = 'status-locked'; statusLabel = 'LOCKED'; }
  if (isClosed) { statusBadgeClass = 'status-closed'; statusLabel = 'RESOLVED'; }

  const votingSection = isDisabled ? `
    <div class="locked-message">
      ${isLocked ? '🔒 Predictions for this event are now locked. Results will be announced soon.' : ''}
      ${isClosed ? buildResultBanner(market) : ''}
    </div>
  ` : `
    <div class="vote-row">
      <button class="vote-btn yes ${yesActive}" data-market="${market.id}" data-vote="YES">✓ YES</button>
      <button class="vote-btn no  ${noActive}"  data-market="${market.id}" data-vote="NO">✗ NO</button>
    </div>
    <div class="perk-notification" id="perk-${market.id}" style="display:none;"></div>
    <button class="comment-toggle" data-market="${market.id}">+ Add a comment</button>
    <div class="comment-area" id="comment-area-${market.id}">
      <textarea id="comment-${market.id}" placeholder="Why do you think this will happen?">${pendingVotes[market.id]?.comment || savedVote?.comment || ''}</textarea>
    </div>
    ${activeVote
      ? `<div class="pending-indicator" id="pending-${market.id}">Queued: <strong>${activeVote}</strong> — submit below</div>`
      : `<div class="pending-indicator empty" id="pending-${market.id}">No vote selected yet</div>`}
  `;

  card.innerHTML = `
    <div class="card-accent-bar ${catClass}"></div>
    <div class="card-body">
      <div class="card-meta">
        <span class="card-category">${market.category}</span>
        <span class="status-badge ${statusBadgeClass}">${statusLabel}</span>
      </div>
      <div class="card-question">${market.question} ${savedTag}</div>
      <div class="sentiment">
        <div class="sentiment-labels">
          <span>YES <span class="yes-pct">${market.yesPct}%</span></span>
          <span>NO <span class="no-pct">${market.noPct}%</span></span>
        </div>
        <div class="sentiment-track">
          <div class="sentiment-fill-yes" style="width:${market.yesPct}%"></div>
        </div>
        <div class="total-votes">${market.totalVotes} vote${market.totalVotes !== 1 ? 's' : ''}</div>
      </div>
      ${votingSection}
    </div>
  `;

  if (!isDisabled) {
    card.querySelectorAll('.vote-btn').forEach(btn => {
      btn.addEventListener('click', () => handleVoteSelect(market.id, btn.dataset.vote, card));
    });
    card.querySelector('.comment-toggle').addEventListener('click', () => {
      document.getElementById(`comment-area-${market.id}`).classList.toggle('open');
    });
  }

  return card;
}

function buildResultBanner(market) {
  let cls = '', label = '';
  if (market.declared_result === 'YES WON') { cls = 'yes-won'; label = '✓ YES WON'; }
  else if (market.declared_result === 'NO WON') { cls = 'no-won'; label = '✗ NO WON'; }
  else if (market.declared_result === 'TIE')    { cls = 'tie';    label = '⟺ TIE'; }
  return `<div class="result-banner">
    <div class="result-label">Declared Result</div>
    <div class="result-value ${cls}">${label}</div>
  </div>`;
}

// ── VOTE SELECT + PERK NOTIFICATION ──────────────────────────────────────────

function handleVoteSelect(marketId, vote, card) {
  const comment = document.getElementById(`comment-${marketId}`)?.value?.trim() || '';
  const wasFirstVote = !pendingVotes[marketId]; // true if this is the first selection

  pendingVotes[marketId] = { vote, comment };

  // Update button active states
  card.querySelectorAll('.vote-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.vote === vote);
  });

  // Update per-card queued indicator
  const indicator = document.getElementById(`pending-${marketId}`);
  if (indicator) {
    indicator.className = 'pending-indicator';
    indicator.innerHTML = `Queued: <strong>${vote}</strong> — submit below`;
  }

  // Show perk notification for NEW users only, on first vote selection per market
  if (isNewUser && wasFirstVote && !perkShownFor.has(marketId)) {
    const perkMsg = MARKET_PERKS[marketId];
    if (perkMsg) {
      const perkEl = document.getElementById(`perk-${marketId}`);
      if (perkEl) {
        perkEl.textContent = perkMsg;
        perkEl.style.display = 'block';
        perkEl.classList.add('perk-animate');
        perkShownFor.add(marketId);
      }
    }
  }

  updateSubmitZone();
}

// ── SUBMIT ZONE ───────────────────────────────────────────────────────────────

function updateSubmitZone() {
  const zone    = document.getElementById('global-submit-zone');
  const badge   = document.getElementById('submit-count-badge');
  const summary = document.getElementById('submit-summary');

  const entries = Object.entries(pendingVotes);
  const count   = entries.length;

  badge.textContent  = count;
  zone.style.display = count > 0 ? 'block' : 'none';
  if (count === 0) return;

  const lines = entries.map(([mid, {vote}]) => {
    const card = document.querySelector(`.market-card[data-market-id="${mid}"]`);
    const cat  = card?.querySelector('.card-category')?.textContent || `Market ${mid}`;
    return `<span class="summary-item"><span class="summary-cat">${cat}</span><span class="summary-vote ${vote.toLowerCase()}">${vote}</span></span>`;
  }).join('');

  summary.innerHTML = lines;
}

// ── GLOBAL SUBMIT ─────────────────────────────────────────────────────────────

document.getElementById('global-submit-btn').addEventListener('click', async () => {
  const entries = Object.entries(pendingVotes);
  if (entries.length === 0) { toast('Select at least one prediction.', 'error'); return; }

  const btn = document.getElementById('global-submit-btn');
  btn.disabled = true;
  btn.textContent = 'Submitting…';

  // Capture latest comment values
  entries.forEach(([mid]) => {
    const commentEl = document.getElementById(`comment-${mid}`);
    if (commentEl) pendingVotes[mid].comment = commentEl.value.trim();
  });

  try {
    for (const [marketId, { vote, comment }] of entries) {
      const res = await fetch('/api/predictions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          market_id: parseInt(marketId),
          user_id: currentUserId,
          vote,
          comment: comment || null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed for market ${marketId}`);
    }

    // Refresh user data to get updated streak after submission
    try {
      const uRes = await fetch(`/api/users/${currentUserId}`);
      if (uRes.ok) currentUserData = await uRes.json();
    } catch (e) { /* non-fatal */ }

    showSuccessScreen(entries.length);
  } catch (err) {
    toast(err.message || 'Submission failed. Please try again.', 'error');
    btn.disabled = false;
    btn.innerHTML = `Submit Predictions <span class="submit-count-badge" id="submit-count-badge">${entries.length}</span>`;
  }
});

// ── SCREEN 5: SUCCESS ─────────────────────────────────────────────────────────

function showSuccessScreen(count) {
  const name = currentUserData?.name || 'User';
  document.getElementById('success-sub').textContent =
    `${count} prediction${count !== 1 ? 's' : ''} recorded for ${name}.`;

  // Streak / rank reveal
  const streakEl = document.getElementById('streak-reveal');
  const rank = currentUserData
    ? streakTitle(currentUserData.current_streak, currentUserData.correct_predictions)
    : null;

  if (rank) {
    streakEl.style.display = 'block';
    streakEl.innerHTML = `
      <div class="streak-icon">${rank.icon}</div>
      <div class="streak-text">
        <div class="streak-title">${rank.title}</div>
        <div class="streak-sub">You've reached this rank with ${currentUserData.correct_predictions} correct prediction${currentUserData.correct_predictions !== 1 ? 's' : ''}!</div>
      </div>
    `;
  } else {
    streakEl.style.display = 'none';
  }

  showScreen('success');

  const bar = document.getElementById('success-bar');
  bar.style.width = '0%';
  void bar.offsetWidth;
  bar.style.transition = 'width 3s linear';
  bar.style.width = '100%';

  setTimeout(() => window.location.reload(), 3200);
}

// ── INIT ─────────────────────────────────────────────────────────────────────
showScreen('landing');
