// Aether Notes v2 — finished product
// Rich text, folders, dictation, voice notes, proper PWA install, auto Google Drive backup

const DB_KEY = 'aether_notes_v2';
const FOLDERS_KEY = 'aether_folders_v2';
const DRIVE_CLIENT_KEY = 'aether_drive_client';
const DRIVE_FILE_NAME = 'aether-notes-backup.json';

let notes = [];
let folders = [];
let currentNoteId = null;
let activeFolder = 'all';
let recognition = null;
let isDictating = false;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let deferredPrompt = null;
let driveToken = null;
let driveFileId = null;
let syncTimer = null;

// ---------- Persistence ----------
function loadData() {
  try {
    notes = JSON.parse(localStorage.getItem(DB_KEY) || '[]');
    folders = JSON.parse(localStorage.getItem(FOLDERS_KEY) || '[{"id":"inbox","name":"Inbox"}]');
  } catch (e) {
    notes = [];
    folders = [{ id: 'inbox', name: 'Inbox' }];
  }
  if (!folders.find(f => f.id === 'inbox')) folders.unshift({ id: 'inbox', name: 'Inbox' });
  renderFolders();
  renderChips();
  renderList();
}

function saveData() {
  localStorage.setItem(DB_KEY, JSON.stringify(notes));
  localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders));
  scheduleDriveSync();
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ---------- Rendering ----------
function renderList(filter = '') {
  const list = document.getElementById('notesList');
  const q = filter.toLowerCase().trim();

  let filtered = notes.filter(n => {
    if (activeFolder !== 'all' && n.folderId !== activeFolder) return false;
    if (!q) return true;
    const transcripts = (n.voiceNotes || []).map(v => v.transcript || '').join(' ');
    const text = (n.title || '') + ' ' + (n.content || '').replace(/<[^>]+>/g, ' ') + ' ' + transcripts;
    return text.toLowerCase().includes(q);
  });

  filtered.sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return (b.updated || 0) - (a.updated || 0);
  });

  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty"><h2>No notes</h2><p>Tap + to capture a thought.</p></div>`;
    return;
  }

  list.innerHTML = filtered.map(n => {
    const plain = (n.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return `
      <div class="note-card ${n.pinned ? 'pinned' : ''}" data-id="${n.id}">
        <h3>${escapeHtml(n.title || 'Untitled')}</h3>
        <div class="preview">${escapeHtml(plain.slice(0, 140) || 'No content')}</div>
        <div class="note-meta">
          <span>${n.voiceNotes?.length ? '🎙️ ' + n.voiceNotes.length : ''}</span>
          <span>${formatDate(n.updated)}</span>
        </div>
      </div>`;
  }).join('');

  list.querySelectorAll('.note-card').forEach(card => {
    card.addEventListener('click', () => openNote(card.dataset.id));
  });
}

function renderChips() {
  const el = document.getElementById('folderChips');
  const chips = [{ id: 'all', name: 'All' }, ...folders];
  el.innerHTML = chips.map(f =>
    `<button class="chip ${activeFolder === f.id ? 'active' : ''}" data-id="${f.id}">${escapeHtml(f.name)}</button>`
  ).join('');
  el.querySelectorAll('.chip').forEach(btn => {
    btn.addEventListener('click', () => {
      activeFolder = btn.dataset.id;
      renderChips();
      renderList(document.getElementById('search').value);
    });
  });
}

function renderFolders() {
  const el = document.getElementById('foldersList');
  el.innerHTML = folders.map(f =>
    `<div class="folder-item ${activeFolder === f.id ? 'active' : ''}" data-id="${f.id}">
       <span>${escapeHtml(f.name)}</span>
       <span>${notes.filter(n => n.folderId === f.id).length}</span>
     </div>`
  ).join('');
  el.querySelectorAll('.folder-item').forEach(item => {
    item.addEventListener('click', () => {
      activeFolder = item.dataset.id;
      document.getElementById('foldersPanel').classList.remove('open');
      renderChips();
      renderList(document.getElementById('search').value);
    });
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
}

function formatDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---------- Notes ----------
function createNote() {
  const folderId = activeFolder === 'all' ? 'inbox' : activeFolder;
  const note = {
    id: uid(),
    title: '',
    content: '',
    folderId,
    pinned: false,
    created: Date.now(),
    updated: Date.now(),
    voiceNotes: []
  };
  notes.unshift(note);
  saveData();
  openNote(note.id);
}

function openNote(id) {
  currentNoteId = id;
  const note = notes.find(n => n.id === id);
  if (!note) return;
  document.getElementById('noteTitle').value = note.title || '';
  document.getElementById('noteContent').innerHTML = note.content || '';
  document.getElementById('pinBtn').classList.toggle('active', !!note.pinned);
  renderVoiceNotes(note);
  document.getElementById('editor').classList.add('open');
  document.getElementById('noteContent').focus();
}

function closeEditor() {
  saveCurrentNote();
  document.getElementById('editor').classList.remove('open');
  currentNoteId = null;
  renderList(document.getElementById('search').value);
  renderChips();
}

function saveCurrentNote() {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  if (!note) return;
  note.title = document.getElementById('noteTitle').value.trim();
  note.content = document.getElementById('noteContent').innerHTML;
  note.updated = Date.now();
  saveData();
}

function deleteCurrentNote() {
  if (!currentNoteId || !confirm('Delete this note?')) return;
  notes = notes.filter(n => n.id !== currentNoteId);
  saveData();
  closeEditor();
}

function togglePin() {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  note.pinned = !note.pinned;
  document.getElementById('pinBtn').classList.toggle('active', note.pinned);
  saveData();
}

// ---------- Folders ----------
function openFolderModal() {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  const sel = document.getElementById('folderSelect');
  sel.innerHTML = folders.map(f =>
    `<option value="${f.id}" ${f.id === note.folderId ? 'selected' : ''}>${escapeHtml(f.name)}</option>`
  ).join('');
  document.getElementById('folderModal').classList.add('open');
}

function saveFolderChoice() {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  note.folderId = document.getElementById('folderSelect').value;
  saveData();
  document.getElementById('folderModal').classList.remove('open');
}

function newFolder() {
  const name = prompt('Folder name');
  if (!name?.trim()) return;
  folders.push({ id: uid(), name: name.trim() });
  saveData();
  renderFolders();
  renderChips();
}

// ---------- Rich text ----------
document.querySelectorAll('.format-toolbar button').forEach(btn => {
  btn.addEventListener('click', () => {
    const cmd = btn.dataset.cmd;
    const val = btn.dataset.value || null;
    document.execCommand(cmd, false, val);
    document.getElementById('noteContent').focus();
    saveCurrentNote();
  });
});

// ---------- Dictation ----------
function initSpeech() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  recognition = new SR();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  recognition.onresult = (e) => {
    let final = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) final += e.results[i][0].transcript + ' ';
    }
    if (final) {
      const el = document.getElementById('noteContent');
      el.focus();
      document.execCommand('insertText', false, final);
      saveCurrentNote();
    }
  };
  recognition.onerror = () => stopDictation();
  recognition.onend = () => { if (isDictating) recognition.start(); };
}

function toggleDictation() {
  if (!recognition) {
    alert('Dictation needs Chrome.');
    return;
  }
  if (isDictating) stopDictation();
  else startDictation();
}

function startDictation() {
  isDictating = true;
  document.getElementById('dictateBtn').classList.add('listening');
  document.getElementById('dictateBtn').textContent = '⏹️ Stop';
  recognition.start();
}

function stopDictation() {
  isDictating = false;
  document.getElementById('dictateBtn').classList.remove('listening');
  document.getElementById('dictateBtn').textContent = '🎙️ Dictate';
  if (recognition) recognition.stop();
  saveCurrentNote();
}

// ---------- Voice notes ----------
async function toggleRecord() {
  if (isRecording) stopRecording();
  else await startRecording();
}

let currentTranscript = '';
let voiceRecognition = null;
let audioContext = null;
let analyser = null;
let levelAnim = null;

function showLevelMeter() {
  let meter = document.getElementById('levelMeter');
  if (!meter) {
    const section = document.getElementById('voiceSection');
    if (!section) return;
    meter = document.createElement('div');
    meter.id = 'levelMeter';
    meter.className = 'level-meter';
    meter.innerHTML = '<div class="level-bar" id="levelBar"></div>';
    section.insertBefore(meter, section.firstChild);
  }
  meter.classList.add('active');
}

function hideLevelMeter() {
  const meter = document.getElementById('levelMeter');
  if (meter) meter.classList.remove('active');
  if (levelAnim) cancelAnimationFrame(levelAnim);
  levelAnim = null;
}

function startLevelMonitor(stream) {
  try {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioContext.createMediaStreamSource(stream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const bar = document.getElementById('levelBar');
    function tick() {
      if (!isRecording) return;
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length;
      const pct = Math.min(100, Math.round(avg * 1.4));
      if (bar) bar.style.width = pct + '%';
      levelAnim = requestAnimationFrame(tick);
    }
    tick();
  } catch (e) {
    console.warn('Level meter failed', e);
  }
}

async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    currentTranscript = '';
    showLevelMeter();
    startLevelMonitor(stream);

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      voiceRecognition = new SR();
      voiceRecognition.continuous = true;
      voiceRecognition.interimResults = true;
      voiceRecognition.lang = 'en-US';
      voiceRecognition.onresult = (e) => {
        let final = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) final += e.results[i][0].transcript + ' ';
        }
        if (final) currentTranscript += final;
      };
      voiceRecognition.onerror = () => {};
      voiceRecognition.onend = () => {
        if (isRecording && voiceRecognition) {
          try { voiceRecognition.start(); } catch (e) {}
        }
      };
      try { voiceRecognition.start(); } catch (e) {}
    }

    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) audioChunks.push(e.data);
    };
    mediaRecorder.onstop = () => {
      hideLevelMeter();
      if (voiceRecognition) {
        try { voiceRecognition.stop(); } catch (e) {}
        voiceRecognition = null;
      }
      if (audioContext) {
        try { audioContext.close(); } catch (e) {}
        audioContext = null;
      }
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.onloadend = () => {
        const note = notes.find(n => n.id === currentNoteId);
        if (!note) return;
        if (!note.voiceNotes) note.voiceNotes = [];
        note.voiceNotes.push({
          id: uid(),
          data: reader.result,
          transcript: currentTranscript.trim(),
          created: Date.now()
        });
        saveData();
        renderVoiceNotes(note);
      };
      reader.readAsDataURL(blob);
      stream.getTracks().forEach(t => t.stop());
    };
    mediaRecorder.start(250);
    isRecording = true;
    document.getElementById('recordBtn').textContent = '⏹️ Stop';
    document.getElementById('recordBtn').classList.add('listening');
  } catch (err) {
    hideLevelMeter();
    alert('Microphone permission required.');
  }
}

function stopRecording() {
  if (mediaRecorder && isRecording) {
    mediaRecorder.stop();
    isRecording = false;
    document.getElementById('recordBtn').textContent = '🔴 Voice';
    document.getElementById('recordBtn').classList.remove('listening');
  }
}

function renderVoiceNotes(note) {
  const list = document.getElementById('voiceList');
  if (!note.voiceNotes?.length) {
    list.innerHTML = '<p style="color:var(--muted);font-size:14px;">No voice notes yet.</p>';
    return;
  }
  list.innerHTML = note.voiceNotes.map(v => `
    <div class="voice-item">
      <div class="voice-main">
        <audio controls src="${v.data}"></audio>
        ${v.transcript ? `<div class="transcript">${escapeHtml(v.transcript)}</div>` : '<div class="transcript" style="color:var(--muted);font-style:italic;">No transcript captured</div>'}
      </div>
      <button data-id="${v.id}">Delete</button>
    </div>
  `).join('');
  list.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      note.voiceNotes = note.voiceNotes.filter(x => x.id !== btn.dataset.id);
      saveData();
      renderVoiceNotes(note);
    });
  });
}

// ---------- Google Drive auto-sync ----------
function getClientId() {
  return localStorage.getItem(DRIVE_CLIENT_KEY) || '';
}

function setClientId(id) {
  localStorage.setItem(DRIVE_CLIENT_KEY, id.trim());
}

async function initDriveAuth() {
  const clientId = getClientId();
  if (!clientId || !window.google) {
    document.getElementById('driveStatus').textContent = 'Not connected';
    return;
  }
  try {
    const tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (resp) => {
        if (resp.error) {
          document.getElementById('driveStatus').textContent = 'Auth failed';
          return;
        }
        driveToken = resp.access_token;
        document.getElementById('driveStatus').textContent = 'Connected — syncing…';
        findOrCreateDriveFile().then(() => syncToDrive());
      }
    });
    tokenClient.requestAccessToken({ prompt: '' });
  } catch (e) {
    console.warn(e);
  }
}

async function findOrCreateDriveFile() {
  if (!driveToken) return;
  const q = `name='${DRIVE_FILE_NAME}' and trashed=false`;
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&spaces=drive&fields=files(id,name)`, {
    headers: { Authorization: `Bearer ${driveToken}` }
  });
  const data = await res.json();
  if (data.files?.length) {
    driveFileId = data.files[0].id;
  } else {
    const meta = { name: DRIVE_FILE_NAME, mimeType: 'application/json' };
    const create = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driveToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(meta)
    });
    const created = await create.json();
    driveFileId = created.id;
  }
}

async function syncToDrive() {
  if (!driveToken || !driveFileId) return;
  const payload = JSON.stringify({ notes, folders, exported: Date.now() }, null, 2);
  const boundary = 'aether';
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
    JSON.stringify({ name: DRIVE_FILE_NAME }) +
    `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
    payload +
    `\r\n--${boundary}--`;

  await fetch(`https://www.googleapis.com/upload/drive/v3/files/${driveFileId}?uploadType=multipart`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${driveToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`
    },
    body
  });
  document.getElementById('driveStatus').textContent = 'Synced ' + new Date().toLocaleTimeString();
}

function scheduleDriveSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    if (driveToken && driveFileId) syncToDrive();
  }, 2500);
}

function openDriveModal() {
  document.getElementById('clientIdInput').value = getClientId();
  document.getElementById('driveModal').classList.add('open');
}

function connectDrive() {
  const id = document.getElementById('clientIdInput').value.trim();
  if (!id) {
    alert('Enter your Google OAuth Client ID');
    return;
  }
  setClientId(id);
  document.getElementById('driveModal').classList.remove('open');
  initDriveAuth();
}

// ---------- PWA Install ----------
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  document.getElementById('installBanner').hidden = false;
});

document.getElementById('installBtn').addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  if (outcome === 'accepted') document.getElementById('installBanner').hidden = true;
  deferredPrompt = null;
});

document.getElementById('dismissInstall').addEventListener('click', () => {
  document.getElementById('installBanner').hidden = true;
});

// ---------- Themes ----------
const THEMES = ['ocean', 'forest', 'sunset', 'rose', 'slate', 'midnight'];
const THEME_KEY = 'aether_theme';

function applyTheme(name) {
  document.body.className = name === 'ocean' ? '' : 'theme-' + name;
  localStorage.setItem(THEME_KEY, name);
}

function cycleTheme() {
  const current = localStorage.getItem(THEME_KEY) || 'ocean';
  const idx = THEMES.indexOf(current);
  const next = THEMES[(idx + 1) % THEMES.length];
  applyTheme(next);
}

applyTheme(localStorage.getItem(THEME_KEY) || 'ocean');

// ---------- Events ----------
document.getElementById('newNoteBtn').addEventListener('click', createNote);
document.getElementById('backBtn').addEventListener('click', closeEditor);
document.getElementById('deleteBtn').addEventListener('click', deleteCurrentNote);
document.getElementById('pinBtn').addEventListener('click', togglePin);
document.getElementById('folderBtn').addEventListener('click', openFolderModal);
document.getElementById('closeFolderModal').addEventListener('click', () => {
  document.getElementById('folderModal').classList.remove('open');
});
document.getElementById('saveFolder').addEventListener('click', saveFolderChoice);
document.getElementById('foldersToggle').addEventListener('click', () => {
  document.getElementById('foldersPanel').classList.add('open');
});
document.getElementById('closeFolders').addEventListener('click', () => {
  document.getElementById('foldersPanel').classList.remove('open');
});
document.getElementById('newFolderBtn').addEventListener('click', newFolder);
document.getElementById('themeBtn').addEventListener('click', cycleTheme);
document.getElementById('driveBtn').addEventListener('click', openDriveModal);
document.getElementById('closeDrive').addEventListener('click', () => {
  document.getElementById('driveModal').classList.remove('open');
});
document.getElementById('connectDrive').addEventListener('click', connectDrive);
document.getElementById('dictateBtn').addEventListener('click', toggleDictation);
document.getElementById('recordBtn').addEventListener('click', toggleRecord);
document.getElementById('search').addEventListener('input', (e) => renderList(e.target.value));
document.getElementById('noteTitle').addEventListener('input', saveCurrentNote);
document.getElementById('noteContent').addEventListener('input', saveCurrentNote);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveCurrentNote();
});

// ---------- Init ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

initSpeech();
loadData();

if (notes.length === 0) {
  notes.push({
    id: uid(),
    title: 'Welcome to Aether',
    content: '<p>Your single repository for every thought.</p><ul><li>Rich text — bold, italic, bullets</li><li>Folders to organize</li><li>Dictate or record voice notes</li><li>Automatic Google Drive backup</li></ul><p>Tap the cloud icon to connect Drive once. After that, every change syncs automatically.</p>',
    folderId: 'inbox',
    pinned: true,
    created: Date.now(),
    updated: Date.now(),
    voiceNotes: []
  });
  saveData();
  renderList();
}

// Try silent Drive reconnect if client ID already saved
if (getClientId()) {
  window.addEventListener('load', () => setTimeout(initDriveAuth, 800));
}
