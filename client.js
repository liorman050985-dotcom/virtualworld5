// Simple text wrap and speech bubble drawing
function wrapText(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width <= maxWidth || !line) {
      line = test;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3); // cap lines
}

function drawSpeechBubble(x, y, text, zoom) {
  const pad = 6 / zoom;
  const maxWidth = 180 / zoom;
  ctx.font = `${13/zoom}px system-ui, Arial`;
  const lines = wrapText(ctx, text, maxWidth);
  const lineHeight = 16 / zoom;
  const width = Math.min(maxWidth, Math.max(...lines.map(l => ctx.measureText(l).width), 40/zoom));
  const height = lines.length * lineHeight + pad*2;
  const rx = x - width/2 - pad;
  const ry = y - height - 12/zoom;

  // Bubble box
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 1.5 / zoom;
  roundedRect(ctx, rx, ry, width + pad*2, height, 8/zoom);
  ctx.fill();
  ctx.stroke();
  // Tail
  ctx.beginPath();
  ctx.moveTo(x - 6/zoom, y - 12/zoom);
  ctx.lineTo(x + 0, y - 4/zoom);
  ctx.lineTo(x + 6/zoom, y - 12/zoom);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Text
  ctx.fillStyle = '#111';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, ry + pad + lineHeight/2 + i*lineHeight);
  }
  ctx.restore();
}

const socket = io();

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const onlineEl = document.getElementById('online');
const nameInput = document.getElementById('name');
const saveNameBtn = document.getElementById('saveName');
const chatEl = document.getElementById('chat');
const chatToggleBtn = document.getElementById('chatToggle');
const messagesEl = document.getElementById('messages');
const emojiBtn = document.getElementById('emojiBtn');
const emojiPanel = document.getElementById('emojiPanel');
const bagBtn = document.getElementById('bagBtn');
const bagPanel = document.getElementById('bagPanel');

let myId = null;
let world = { width: 2000, height: 2000 };
const players = {}; // id -> { id, x, y, name, color }

// Camera & player visuals
const CAMERA = { zoom: 1 };
const PLAYER_SCALE = 1.35; // make player a bit bigger
const SMOOTHING = 14; // higher = snappier

// For orientation and smoother visuals
const lastPos = {}; // id -> {x,y}
const lastAngle = {}; // id -> rad
const walkPhase = {}; // id -> phase for walk cycle
let lastTime = performance.now();
// Click-to-move target (world coords)
let currentTarget = null;
// Chat bubbles per player
const bubbles = {}; // id -> { text, ts }
// Smoothed render positions
const renderPos = {}; // id -> {x,y}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// Click-to-move: set a destination on click, keep moving until arrival
canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;
  const me = players[myId];
  if (!me) return;
  // Screen -> world with zoomed camera centered on me
  const wx = (me.x) + (sx - canvas.width/2) / CAMERA.zoom;
  const wy = (me.y) + (sy - canvas.height/2) / CAMERA.zoom;
  currentTarget = {
    x: Math.max(0, Math.min(world.width, wx)),
    y: Math.max(0, Math.min(world.height, wy))
  };
});
// Right-click cancels target
canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); currentTarget = null; });

// Send movement toward target at 30fps while a target exists
setInterval(() => {
  const me = players[myId];
  if (!me || !currentTarget) return;
  const dx = currentTarget.x - me.x;
  const dy = currentTarget.y - me.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 3) { currentTarget = null; return; }
  socket.emit('player:moveTo', currentTarget);
}, 33);

// Chat UI
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');

// Emoji picker
const EMOJIS = ['🙂','😂','😍','👍','🔥','❤️','🎉','✨','😎','🤔','🙏','👏','😴','🤖','🐱','⚽','🎮','🎵','🍕','🍔','🍟','🍩','🍓','☕','🌙','🌧️','🌈','🚀','📷','💡','🧠'];
function renderEmojiPanel() {
  emojiPanel.innerHTML = '';
  EMOJIS.forEach(ch => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emojiItem';
    b.textContent = ch;
    b.addEventListener('click', () => {
      insertAtCursor(chatInput, ch);
      closeEmojiPanel();
    });
    emojiPanel.appendChild(b);
  });
}
function openEmojiPanel() {
  if (!emojiPanel.classList.contains('open')) {
    renderEmojiPanel();
    emojiPanel.classList.add('open');
    emojiPanel.setAttribute('aria-hidden', 'false');
  }
}
function closeEmojiPanel() {
  emojiPanel.classList.remove('open');
  emojiPanel.setAttribute('aria-hidden', 'true');
}
function toggleEmojiPanel() {
  if (emojiPanel.classList.contains('open')) closeEmojiPanel(); else openEmojiPanel();
}
function insertAtCursor(input, text) {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const v = input.value;
  input.value = v.slice(0, start) + text + v.slice(end);
  const pos = start + text.length;
  input.setSelectionRange(pos, pos);
  input.focus();
}
emojiBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleEmojiPanel(); });
document.addEventListener('click', (e) => {
  if (!emojiPanel.contains(e.target) && e.target !== emojiBtn) closeEmojiPanel();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeEmojiPanel(); });

// Bag / Inventory UI next to emoji button — modal window with close button
const STARTER_ITEMS = [
  { key: 'WoodenStick', name: 'מקל עץ', type: 'tool', icon: '🪵' },
  { key: 'Apple', name: 'תפוח', type: 'tool', icon: '🍎' },
  { key: 'StarterShirt', name: 'חולצת התחלה', type: 'clothes-shirt', icon: '👕' },
  { key: 'StarterPants', name: 'מכנס התחלה', type: 'clothes-pants', icon: '👖' },
  { key: 'StarterHat', name: 'כובע', type: 'tool', icon: '🧢' },
];
const inventory = [];
function addSystemMessage(text) {
  const div = document.createElement('div');
  div.className = 'msg system';
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}
function positionBagPanel() {
  // מרכזי: אין מיקום יחסי, המודאל ממורכז ע"י Flex על #bagPanel.
  if (bagPanel) { bagPanel.style.left = ''; bagPanel.style.top = ''; }
}
function renderBagPanel() {
  bagPanel.innerHTML = '';
  const win = document.createElement('div');
  win.className = 'bagWindow';
  const header = document.createElement('div');
  header.className = 'bagHeader';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = 'תיק — פריטי התחלה';
  const close = document.createElement('button');
  close.className = 'closeBtn';
  close.type = 'button';
  close.textContent = '✕';
  close.addEventListener('click', () => closeBagPanel());
  header.appendChild(title); header.appendChild(close);
  const body = document.createElement('div');
  body.className = 'bagBody';
  const grid = document.createElement('div');
  grid.className = 'bagGrid';
  STARTER_ITEMS.forEach(item => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'bagCell';
    const icon = document.createElement('div'); icon.className = 'icon'; icon.textContent = item.icon || '🎒';
    const name = document.createElement('div'); name.className = 'name'; name.textContent = item.name;
    cell.appendChild(icon); cell.appendChild(name);
    cell.addEventListener('click', () => {
      if (item.type === 'tool') {
        inventory.push(item.key);
        addSystemMessage('נוסף לתיק: ' + item.name);
      } else if (item.type === 'clothes-shirt') {
        addSystemMessage('לבשת: חולצת התחלה');
      } else if (item.type === 'clothes-pants') {
        addSystemMessage('לבשת: מכנס התחלה');
      }
    });
    grid.appendChild(cell);
  });
  body.appendChild(grid);
  win.appendChild(header); win.appendChild(body);
  bagPanel.appendChild(win);
}
function openBagPanel() {
  if (!bagPanel.classList.contains('open')) {
    renderBagPanel();
    bagPanel.classList.add('open');
    bagPanel.setAttribute('aria-hidden', 'false');
  }
}
function closeBagPanel() {
  bagPanel.classList.remove('open');
  bagPanel.setAttribute('aria-hidden', 'true');
}
function toggleBagPanel() {
  if (bagPanel.classList.contains('open')) closeBagPanel(); else openBagPanel();
}
if (bagBtn) {
  bagBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleBagPanel(); });
}
document.addEventListener('click', (e) => {
  if (bagPanel && !bagPanel.contains(e.target) && e.target !== bagBtn) closeBagPanel();
});

// Toggle history overlay
chatToggleBtn.addEventListener('click', () => {
  const open = chatEl.classList.toggle('history-open');
  chatToggleBtn.setAttribute('aria-expanded', String(open));
  chatToggleBtn.textContent = open ? 'סגור היסטוריה' : 'הצג היסטוריה';
  if (open) {
    // scroll to bottom when opening
    messagesEl.scrollTop = messagesEl.scrollHeight;
    messagesEl.setAttribute('aria-hidden', 'false');
  } else {
    messagesEl.setAttribute('aria-hidden', 'true');
  }
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (text) socket.emit('chat:message', text);
  chatInput.value = '';
});

socket.on('chat:message', (m) => {
  const div = document.createElement('div');
  div.className = 'msg';
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = m.name + ':';
  const text = document.createElement('span');
  text.textContent = ' ' + m.text;
  div.appendChild(name);
  div.appendChild(text);
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  // show bubble above the speaking player for a few seconds
  bubbles[m.id] = { text: String(m.text || '').slice(0, 200), ts: Date.now() };
});

saveNameBtn.addEventListener('click', () => {
  const n = nameInput.value.trim() || 'שחקן';
  socket.emit('player:updateName', n);
});

// Socket events
socket.on('connect', () => {
  statusEl.textContent = 'מחובר';
});

socket.on('disconnect', () => {
  statusEl.textContent = 'מנותק';
  if (onlineEl) onlineEl.textContent = 'מחוברים: 0';
});

socket.on('init', (state) => {
  myId = state.id;
  world = state.world;
  Object.keys(state.players).forEach((id) => {
    players[id] = state.players[id];
    lastPos[id] = { x: players[id].x, y: players[id].y };
    renderPos[id] = { x: players[id].x, y: players[id].y };
    lastAngle[id] = 0;
    walkPhase[id] = 0;
  });
  statusEl.textContent = 'מחובר';
  if (onlineEl) onlineEl.textContent = 'מחוברים: ' + Object.keys(players).length;
});

socket.on('player:join', (p) => { 
  players[p.id] = p; 
  lastPos[p.id] = { x: p.x, y: p.y };
  renderPos[p.id] = { x: p.x, y: p.y };
  lastAngle[p.id] = 0;
  walkPhase[p.id] = 0;
  if (onlineEl) onlineEl.textContent = 'מחוברים: ' + Object.keys(players).length;
});
socket.on('player:update', (p) => { players[p.id] = p; });
socket.on('player:leave', (id) => { 
  delete players[id]; 
  delete lastPos[id]; 
  delete renderPos[id];
  delete lastAngle[id]; 
  delete walkPhase[id];
  if (onlineEl) onlineEl.textContent = 'מחוברים: ' + Object.keys(players).length;
});

// Drawing helpers for a simple humanoid sprite
function roundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.abs(w)/2, Math.abs(h)/2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawHumanoid(x, y, isMe, color, phase, amp, scale = 1) {
  const s = scale;
  // Shadow
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.ellipse(x, y + 14*s, 14*s, 6*s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Bobbing while walking
  const bob = Math.sin(phase * 2) * 1.5 * amp * s;

  ctx.save();
  ctx.translate(x, y + bob);

  // Torso (fixed orientation)
  ctx.fillStyle = color || '#6cf';
  ctx.strokeStyle = isMe ? '#fff' : '#222';
  ctx.lineWidth = (isMe ? 2.5 : 1.5) * s;
  roundedRect(ctx, -10*s, -8*s, 20*s, 18*s, 5*s);
  ctx.fill();
  ctx.stroke();

  // Head
  ctx.beginPath();
  ctx.fillStyle = '#ddd';
  ctx.strokeStyle = isMe ? '#fff' : '#222';
  ctx.lineWidth = (isMe ? 2 : 1.2) * s;
  ctx.arc(0, -16*s, 7*s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Hair (simple cap + fringe)
  ctx.fillStyle = '#3a2a1a';
  ctx.beginPath();
  ctx.arc(0, -17*s, 7*s, Math.PI, 0);
  ctx.fill();
  ctx.lineWidth = 1.5*s;
  ctx.strokeStyle = '#2a1d12';
  ctx.beginPath(); ctx.moveTo(-3*s, -16*s); ctx.lineTo(-1*s, -14*s); ctx.stroke();
  ctx.beginPath(); ctx.moveTo( 0*s, -16*s); ctx.lineTo( 0*s, -14*s); ctx.stroke();
  ctx.beginPath(); ctx.moveTo( 3*s, -16*s); ctx.lineTo( 1*s, -14*s); ctx.stroke();

  // Eyes
  ctx.fillStyle = '#111';
  ctx.beginPath(); ctx.arc(-2.5*s, -17*s, 1.2*s, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc( 2.5*s, -17*s, 1.2*s, 0, Math.PI * 2); ctx.fill();

  // Arms swing (opposite to legs)
  const armSwing = Math.sin(phase + Math.PI) * 4 * amp * s;
  ctx.lineWidth = 3*s;
  ctx.strokeStyle = '#ccc';
  ctx.beginPath(); ctx.moveTo(-10*s, -2*s); ctx.lineTo(-16*s, -0 + armSwing); ctx.stroke();
  ctx.beginPath(); ctx.moveTo( 10*s, -2*s); ctx.lineTo( 16*s, -0 - armSwing); ctx.stroke();

  // Legs walking animation
  const leftAng = Math.sin(phase) * 0.5 * amp;
  const rightAng = Math.sin(phase + Math.PI) * 0.5 * amp;
  ctx.lineWidth = 4*s;
  ctx.strokeStyle = '#bbb';
  // Left leg
  ctx.save();
  ctx.translate(-5*s, 10*s);
  ctx.rotate(leftAng);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, (8 + amp * 2) * s); ctx.stroke();
  ctx.restore();
  // Right leg
  ctx.save();
  ctx.translate(5*s, 10*s);
  ctx.rotate(rightAng);
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, (8 + amp * 2) * s); ctx.stroke();
  ctx.restore();

  ctx.restore();
}

// Rendering
function draw() {
  requestAnimationFrame(draw);
  const now = performance.now();
  const dt = (now - (lastTime || now)) / 1000;
  lastTime = now;
  const me = players[myId];
  const rme = me ? (renderPos[myId] || { x: me.x, y: me.y }) : null;
  const cx = rme ? rme.x : world.width / 2;
  const cy = rme ? rme.y : world.height / 2;

  // Clear
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Camera transform (world -> screen)
  const zoom = CAMERA.zoom;
  const viewW = canvas.width / zoom;
  const viewH = canvas.height / zoom;
  const left = cx - viewW / 2;
  const top = cy - viewH / 2;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -cy);

  // Floor: checkerboard tiles for a "virtual world" look
  const TILE = 64;
  const startX = Math.floor(left / TILE) * TILE;
  const startY = Math.floor(top / TILE) * TILE;
  const endX = left + viewW + TILE;
  const endY = top + viewH + TILE;
  for (let x = startX; x < endX; x += TILE) {
    for (let y = startY; y < endY; y += TILE) {
      const ix = Math.floor(x / TILE);
      const iy = Math.floor(y / TILE);
      ctx.fillStyle = (ix + iy) % 2 === 0 ? '#1a1d22' : '#16191e';
      ctx.fillRect(x, y, TILE, TILE);
    }
  }

  // World bounds with glow
  ctx.save();
  ctx.strokeStyle = 'rgba(120,160,255,0.35)';
  ctx.lineWidth = 8 / zoom; // keep roughly constant on screen
  ctx.shadowColor = 'rgba(80,120,255,0.4)';
  ctx.shadowBlur = 12 / zoom;
  ctx.strokeRect(0, 0, world.width, world.height);
  ctx.restore();

  // Target marker (only my client knows it)
  if (currentTarget) {
    const t = performance.now() * 0.003;
    const r = 12 + Math.sin(t) * 3;
    ctx.save();
    ctx.strokeStyle = 'rgba(120,200,255,0.9)';
    ctx.lineWidth = 2 / zoom;
    ctx.beginPath(); ctx.arc(currentTarget.x, currentTarget.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(currentTarget.x - r - 4, currentTarget.y); ctx.lineTo(currentTarget.x + r + 4, currentTarget.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(currentTarget.x, currentTarget.y - r - 4); ctx.lineTo(currentTarget.x, currentTarget.y + r + 4); ctx.stroke();
    ctx.restore();
  }

  // Draw players
  for (const id in players) {
    const p = players[id];

    // Smooth render position towards latest server position
    const rp = renderPos[id] || { x: p.x, y: p.y };
    const alpha = 1 - Math.exp(-SMOOTHING * dt);
    rp.x += (p.x - rp.x) * alpha;
    rp.y += (p.y - rp.y) * alpha;
    renderPos[id] = rp;

    // Movement for animation based on smoothed motion
    const lp = lastPos[id] || { x: rp.x, y: rp.y };
    const vx = rp.x - lp.x;
    const vy = rp.y - lp.y;
    const speed = Math.hypot(vx, vy);
    const moving = speed > 0.01;
    const freq = moving ? 6 * (0.6 + Math.min(speed * 60, 6) / 6) : 0; // scale a bit
    walkPhase[id] = (walkPhase[id] || 0) + freq * dt;
    const phase = walkPhase[id] || 0;
    const amp = moving ? Math.min(speed * 8, 1) : 0; // from smoothed px/frame to amplitude

    drawHumanoid(rp.x, rp.y, id === myId, p.color, phase, amp, PLAYER_SCALE);

    // Name label
    ctx.font = `${14/zoom}px system-ui, Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = '#eee';
    ctx.fillText(p.name || 'שחקן', rp.x, rp.y - 26 * PLAYER_SCALE);

    // Speech bubble if any
    const b = bubbles[id];
    if (b && now - b.ts < 4500) {
      drawSpeechBubble(rp.x, rp.y - 36 * PLAYER_SCALE, b.text, zoom);
    }

    // Save last smoothed pos for next frame
    lastPos[id] = { x: rp.x, y: rp.y };
  }

  ctx.restore();

  // Subtle vignette light to add depth (screen space)
  const grd = ctx.createRadialGradient(canvas.width/2, canvas.height/2, 50, canvas.width/2, canvas.height/2, Math.max(canvas.width, canvas.height)/1.15);
  grd.addColorStop(0, 'rgba(255,255,255,0.05)');
  grd.addColorStop(1, 'rgba(0,0,0,0.45)');
  ctx.fillStyle = grd;
  ctx.fillRect(0,0,canvas.width,canvas.height);
}
requestAnimationFrame(draw);

// Mouse wheel zoom in/out
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const factor = e.deltaY > 0 ? 0.9 : 1.1;
  const newZoom = Math.max(0.5, Math.min(3, CAMERA.zoom * factor));
  CAMERA.zoom = parseFloat(newZoom.toFixed(3));
}, { passive: false });
