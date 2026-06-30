'use strict';

const CAPTURE_INTERVAL_MS = 3000;
const WS_URL = `ws://${location.host}/ws`;

// Per-emotion HSL hue + saturation for CSS variable theming
const EMOTION_THEME = {
  happy:    { hue: 45,  sat: '100%', label: 'Happy',    emoji: '😄' },
  sad:      { hue: 210, sat: '70%',  label: 'Sad',      emoji: '😢' },
  angry:    { hue: 0,   sat: '75%',  label: 'Angry',    emoji: '😠' },
  surprise: { hue: 280, sat: '70%',  label: 'Surprised',emoji: '😲' },
  fear:     { hue: 185, sat: '65%',  label: 'Fearful',  emoji: '😨' },
  disgust:  { hue: 145, sat: '60%',  label: 'Disgusted',emoji: '🤢' },
  neutral:  { hue: 220, sat: '20%',  label: 'Neutral',  emoji: '😐' },
  disgusted:{ hue: 145, sat: '60%',  label: 'Disgusted',emoji: '🤢' },
  fearful:  { hue: 185, sat: '65%',  label: 'Fearful',  emoji: '😨' },
};

// ── DOM refs ──
const video          = document.getElementById('webcam');
const canvas         = document.getElementById('capture');
const ctx            = canvas.getContext('2d');
const statusDot      = document.getElementById('status-dot');
const statusText     = document.getElementById('status-text');
const noFaceMsg      = document.getElementById('no-face');
const emotionPill    = document.getElementById('emotion-pill');
const emotionEmoji   = document.getElementById('emotion-emoji');
const emotionLabel   = document.getElementById('emotion-label');
const barsContainer  = document.getElementById('emotion-bars');
const albumArt       = document.getElementById('album-art');
const artGlow        = document.getElementById('art-glow');
const artPlaceholder = document.getElementById('art-placeholder');
const trackName      = document.getElementById('track-name');
const trackArtist    = document.getElementById('track-artist');
const spotifyLink    = document.getElementById('spotify-link');
const audioPlayer    = document.getElementById('audio-player');
const progressFill   = document.getElementById('progress-bar');
const progressThumb  = document.getElementById('progress-thumb');
const progressTrack  = document.getElementById('progress-track');
const timeCurrent    = document.getElementById('time-current');
const timeTotal      = document.getElementById('time-total');
const waveform       = document.getElementById('waveform');
const queueEl        = document.getElementById('queue');
const queueCount     = document.getElementById('queue-count');
const btnPlay        = document.getElementById('btn-play');
const iconPlay       = document.getElementById('icon-play');
const iconPause      = document.getElementById('icon-pause');
const btnNext        = document.getElementById('btn-next');
const btnPrev        = document.getElementById('btn-prev');
const volumeSlider   = document.getElementById('volume');
const btnLock        = document.getElementById('btn-lock');

// ── State ──
let tracks = [];
let currentIndex = 0;
let ws = null;
let captureTimer = null;
let isLocked = false;

// ── Volume ──
audioPlayer.volume = parseFloat(volumeSlider.value);
volumeSlider.addEventListener('input', () => {
  audioPlayer.volume = parseFloat(volumeSlider.value);
});

// ── Emotion theming ──
function applyTheme(emotion) {
  const theme = EMOTION_THEME[emotion] ?? EMOTION_THEME.neutral;
  document.documentElement.style.setProperty('--hue', theme.hue);
  document.documentElement.style.setProperty('--sat', theme.sat);
  // rebuild compound vars
  document.documentElement.style.setProperty('--accent',      `hsl(${theme.hue}, ${theme.sat}, 58%)`);
  document.documentElement.style.setProperty('--accent-dim',  `hsla(${theme.hue}, ${theme.sat}, 58%, 0.18)`);
  document.documentElement.style.setProperty('--accent-glow', `hsla(${theme.hue}, 80%, 50%, 0.35)`);
  document.documentElement.style.setProperty('--blob-a',      `hsl(${theme.hue}, 80%, 40%)`);
  document.documentElement.style.setProperty('--blob-b',      `hsl(${theme.hue + 40}, 70%, 35%)`);
}

// ── Webcam ──
async function startWebcam() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    video.srcObject = stream;
  } catch {
    alert('Webcam access denied. Please allow camera access and reload.');
  }
}

// ── Capture loop (self-scheduling so isLocked is checked every tick) ──
function captureLoop() {
  if (!isLocked && ws && ws.readyState === WebSocket.OPEN) {
    canvas.width  = 320;
    canvas.height = 240;
    ctx.drawImage(video, 0, 0, 320, 240);
    ws.send(canvas.toDataURL('image/jpeg', 0.6));
  }
  captureTimer = setTimeout(captureLoop, CAPTURE_INTERVAL_MS);
}

// ── WebSocket ──
function connectWS() {
  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    statusDot.className = 'status-dot live';
    statusText.textContent = 'Live';
    if (captureTimer === null) captureLoop();
  };

  ws.onclose = () => {
    statusDot.className = 'status-dot off';
    statusText.textContent = 'Disconnected';
    setTimeout(connectWS, 3000);
  };

  ws.onerror = () => ws.close();

  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (!isLocked) {
      updateEmotionUI(msg.emotion, msg.scores, msg.face_detected);
      if (msg.emotion_changed && msg.tracks?.length > 0) loadQueue(msg.tracks);
    }
  };
}

// ── Emotion UI ──
function updateEmotionUI(emotion, scores, faceDetected) {
  noFaceMsg.style.display = faceDetected ? 'none' : 'flex';

  const theme = EMOTION_THEME[emotion] ?? EMOTION_THEME.neutral;
  emotionEmoji.textContent = theme.emoji;
  emotionLabel.textContent = theme.label;
  applyTheme(emotion);

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]).slice(0, 5);
  barsContainer.innerHTML = sorted.map(([name, pct]) => {
    const t = EMOTION_THEME[name] ?? EMOTION_THEME.neutral;
    return `
      <div class="bar-row">
        <span class="bar-name">${t.label ?? name}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <span class="bar-pct">${pct.toFixed(0)}%</span>
      </div>`;
  }).join('');
}

// ── Queue ──
function loadQueue(newTracks) {
  tracks = newTracks;
  currentIndex = 0;
  renderQueue();
  playTrack(0);
}

function renderQueue() {
  queueCount.textContent = tracks.length;
  queueEl.innerHTML = tracks.map((t, i) => `
    <li class="${i === currentIndex ? 'active' : ''}" data-index="${i}">
      <img src="${t.album_art}" alt="" onerror="this.style.display='none'" loading="lazy" />
      <div class="q-info">
        <div class="q-name">${escHtml(t.name)}</div>
        <div class="q-artist">${escHtml(t.artist)}</div>
      </div>
      <span class="q-num">${i + 1}</span>
    </li>`).join('');

  queueEl.querySelectorAll('li').forEach(li =>
    li.addEventListener('click', () => playTrack(+li.dataset.index))
  );
}

function playTrack(index) {
  if (index < 0 || index >= tracks.length) return;
  currentIndex = index;
  const t = tracks[index];

  audioPlayer.src = t.preview_url;
  audioPlayer.play().catch(() => {});

  trackName.textContent   = t.name;
  trackArtist.textContent = t.artist;

  if (t.album_art) {
    albumArt.src = t.album_art;
    albumArt.style.opacity = '1';
    artPlaceholder.style.display = 'none';
    // Glow colour from album art (use CSS accent as proxy)
    artGlow.style.opacity = '1';
  } else {
    albumArt.src = '';
    albumArt.style.opacity = '0';
    artPlaceholder.style.display = 'flex';
    artGlow.style.opacity = '0';
  }

  if (t.spotify_url) {
    spotifyLink.href = t.spotify_url;
    spotifyLink.style.display = 'inline-flex';
  } else {
    spotifyLink.style.display = 'none';
  }

  setPlaying(true);
  renderQueue();
}

// ── Audio events ──
audioPlayer.addEventListener('ended', () => {
  playTrack((currentIndex + 1) % Math.max(tracks.length, 1));
});

audioPlayer.addEventListener('timeupdate', () => {
  if (!audioPlayer.duration) return;
  const pct = audioPlayer.currentTime / audioPlayer.duration;
  progressFill.style.width = `${pct * 100}%`;
  progressThumb.style.left = `${pct * 100}%`;
  timeCurrent.textContent = fmt(audioPlayer.currentTime);
  timeTotal.textContent   = fmt(audioPlayer.duration);
});

audioPlayer.addEventListener('pause', () => setPlaying(false));
audioPlayer.addEventListener('play',  () => setPlaying(true));

function setPlaying(playing) {
  iconPlay.style.display  = playing ? 'none' : 'block';
  iconPause.style.display = playing ? 'block' : 'none';
  waveform.classList.toggle('paused', !playing);
}

btnPlay.addEventListener('click', () => {
  if (audioPlayer.paused) audioPlayer.play().catch(() => {});
  else audioPlayer.pause();
});

btnNext.addEventListener('click', () =>
  playTrack((currentIndex + 1) % Math.max(tracks.length, 1))
);

btnPrev.addEventListener('click', () => {
  if (audioPlayer.currentTime > 3) audioPlayer.currentTime = 0;
  else playTrack((currentIndex - 1 + tracks.length) % Math.max(tracks.length, 1));
});

// Progress click to seek
progressTrack.addEventListener('click', (e) => {
  if (!audioPlayer.duration) return;
  const rect = progressTrack.getBoundingClientRect();
  audioPlayer.currentTime = ((e.clientX - rect.left) / rect.width) * audioPlayer.duration;
});

// ── Utilities ──
function fmt(s) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, '0');
  return `${m}:${sec}`;
}

function escHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Lock toggle ──
btnLock.addEventListener('click', () => {
  isLocked = !isLocked;
  btnLock.classList.toggle('locked', isLocked);
  btnLock.textContent       = isLocked ? '🔒 Emotion Locked' : '🔓 Lock Emotion';
  emotionPill.style.outline = isLocked ? '2px solid var(--accent)' : 'none';

  if (!isLocked) {
    fetch('/reset', { method: 'POST' }).catch(() => {});
  }
});

// ── Boot ──
applyTheme('neutral');
startWebcam().then(connectWS);
