// Aether Notes — Best-of-the-best notes app
// Features: quick capture, typing, dictation, voice notes, tags, search, pin, offline, export for Google Drive

const DB_KEY = 'aether_notes_v1';

let notes = [];
let currentNoteId = null;
let recognition = null;
let isDictating = false;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

// ---------- Persistence ----------
function loadNotes() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    notes = raw ? JSON.parse(raw) : [];
  } catch (e) {
    notes = [];
  }
  renderList();
}

function saveNotes() {
  localStorage.setItem(DB_KEY, JSON.stringify(notes));
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- Rendering ----------
function renderList(filter = '') {
  const list = document.getElementById('notesList');
  const q = filter.toLowerCase().trim();

  let filtered = notes;
  if (q) {
    filtered = notes.filter(n =>
      (n.title || '').toLowerCase().includes(q) ||
      (n.content || '').toLowerCase().includes(q) ||
      (n.tags || []).some(t => t.toLowerCase().includes(q))
    );
  }

  // Sort: pinned first, then by updated
  filtered.sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return (b.updated || 0) - (a.updated || 0);
  });

  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty"><h2>No notes yet</h2><p>Tap + to capture your first thought.</p></div>`;
    return;
  }

  list.innerHTML = filtered.map(n => `
    <div class="note-card ${n.pinned ? 'pinned' : ''}" data-id="${n.id}">
      <h3>${escapeHtml(n.title || 'Untitled')}</h3>
      <p>${escapeHtml((n.content || '').slice(0, 180)) || 'No content'}</p>
      ${(n.tags && n.tags.length) ? `<div class="tags">${n.tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      <div class="note-meta">
        <span>${n.voiceNotes && n.voiceNotes.length ? '🎙️ ' + n.voiceNotes.length : ''}</span>
        <span>${formatDate(n.updated)}</span>
      </div>
    </div>
  `).join('');

  list.querySelectorAll('.note-card').forEach(card => {
    card.addEventListener('click', () => openNote(card.dataset.id));
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---------- Note CRUD ----------
function createNote() {
  const note = {
    id: uid(),
    title: '',
    content: '',
    tags: [],
    pinned: false,
    created: Date.now(),
    updated: Date.now(),
    voiceNotes: []
  };
  notes.unshift(note);
  saveNotes();
  openNote(note.id);
}

function openNote(id) {
  currentNoteId = id;
  const note = notes.find(n => n.id === id);
  if (!note) return;

  document.getElementById('noteTitle').value = note.title || '';
  document.getElementById('noteContent').value = note.content || '';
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
}

function saveCurrentNote() {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  if (!note) return;
  note.title = document.getElementById('noteTitle').value.trim();
  note.content = document.getElementById('noteContent').value;
  note.updated = Date.now();
  saveNotes();
}

function deleteCurrentNote() {
  if (!currentNoteId) return;
  if (!confirm('Delete this note permanently?')) return;
  notes = notes.filter(n => n.id !== currentNoteId);
  saveNotes();
  closeEditor();
}

function togglePin() {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  if (!note) return;
  note.pinned = !note.pinned;
  document.getElementById('pinBtn').classList.toggle('active', note.pinned);
  saveNotes();
}

// ---------- Tags ----------
function openTagsModal() {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  renderCurrentTags(note);
  document.getElementById('tagsModal').classList.add('open');
  document.getElementById('tagInput').focus();
}

function renderCurrentTags(note) {
  const container = document.getElementById('currentTags');
  container.innerHTML = (note.tags || []).map((t, i) =>
    `<span class="tag" style="cursor:pointer;" data-i="${i}">${escapeHtml(t)} ✕</span>`
  ).join('');
  container.querySelectorAll('.tag').forEach(el => {
    el.addEventListener('click', () => {
      note.tags.splice(+el.dataset.i, 1);
      renderCurrentTags(note);
      saveNotes();
    });
  });
}

function addTag(value) {
  if (!currentNoteId || !value.trim()) return;
  const note = notes.find(n => n.id === currentNoteId);
  const tag = value.trim().toLowerCase();
  if (!note.tags) note.tags = [];
  if (!note.tags.includes(tag)) {
    note.tags.push(tag);
    renderCurrentTags(note);
    saveNotes();
  }
  document.getElementById('tagInput').value = '';
}

// ---------- Dictation (Speech-to-Text) ----------
function initSpeech() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    console.warn('Speech Recognition not supported');
    return;
  }
  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';

  recognition.onresult = (e) => {
    let final = '';
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const transcript = e.results[i][0].transcript;
      if (e.results[i].isFinal) final += transcript + ' ';
      else interim += transcript;
    }
    const ta = document.getElementById('noteContent');
    if (final) {
      ta.value += final;
      saveCurrentNote();
    }
  };

  recognition.onerror = (e) => {
    console.error(e);
    stopDictation();
  };

  recognition.onend = () => {
    if (isDictating) recognition.start();
  };
}

function toggleDictation() {
  if (!recognition) {
    alert('Dictation not supported in this browser. Try Chrome.');
    return;
  }
  if (isDictating) stopDictation();
  else startDictation();
}

function startDictation() {
  isDictating = true;
  document.getElementById('dictateBtn').classList.add('listening');
  document.getElementById('dictateBtn').textContent = '⏹️ Stop Dictating';
  recognition.start();
}

function stopDictation() {
  isDictating = false;
  document.getElementById('dictateBtn').classList.remove('listening');
  document.getElementById('dictateBtn').textContent = '🎙️ Dictate';
  if (recognition) recognition.stop();
  saveCurrentNote();
}

// ---------- Voice Notes (Audio Recording) ----------
async function toggleRecord() {
  if (isRecording) stopRecording();
  else await startRecording();
}

async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (e) => audioChunks.push(e.data);
    mediaRecorder.onstop = () => {
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      const reader = new FileReader();
      reader.onloadend = () => {
        const note = notes.find(n => n.id === currentNoteId);
        if (!note) return;
        if (!note.voiceNotes) note.voiceNotes = [];
        note.voiceNotes.push({
          id: uid(),
          data: reader.result,
          created: Date.now()
        });
        saveNotes();
        renderVoiceNotes(note);
      };
      reader.readAsDataURL(blob);
      stream.getTracks().forEach(t => t.stop());
    };
    mediaRecorder.start();
    isRecording = true;
    document.getElementById('recordBtn').textContent = '⏹️ Stop Recording';
    document.getElementById('recordBtn').classList.add('listening');
  } catch (err) {
    alert('Microphone permission required for voice notes.');
  }
}

function stopRecording() {
  if (mediaRecorder && isRecording) {
    mediaRecorder.stop();
    isRecording = false;
    document.getElementById('recordBtn').textContent = '🔴 Record Voice';
    document.getElementById('recordBtn').classList.remove('listening');
  }
}

function renderVoiceNotes(note) {
  const list = document.getElementById('voiceList');
  if (!note.voiceNotes || note.voiceNotes.length === 0) {
    list.innerHTML = '<p style="color:var(--muted);font-size:14px;">No voice notes yet.</p>';
    return;
  }
  list.innerHTML = note.voiceNotes.map(v => `
    <div class="voice-item">
      <audio controls src="${v.data}"></audio>
      <button data-id="${v.id}">Delete</button>
    </div>
  `).join('');

  list.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      note.voiceNotes = note.voiceNotes.filter(x => x.id !== btn.dataset.id);
      saveNotes();
      renderVoiceNotes(note);
    });
  });
}

// ---------- Export (for Google Drive) ----------
function exportAll() {
  const data = JSON.stringify(notes, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `aether-notes-backup-${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  alert('Backup downloaded. Upload this file to Google Drive to keep your single repository safe.');
}

function exportCurrent() {
  if (!currentNoteId) return;
  const note = notes.find(n => n.id === currentNoteId);
  const md = `# ${note.title || 'Untitled'}\n\n${note.content || ''}\n\nTags: ${(note.tags || []).join(', ')}\n`;
  const blob = new Blob([md], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(note.title || 'note').replace(/[^a-z0-9]/gi, '_')}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- Events ----------
document.getElementById('newNoteBtn').addEventListener('click', createNote);
document.getElementById('backBtn').addEventListener('click', closeEditor);
document.getElementById('deleteBtn').addEventListener('click', deleteCurrentNote);
document.getElementById('pinBtn').addEventListener('click', togglePin);
document.getElementById('tagsBtn').addEventListener('click', openTagsModal);
document.getElementById('closeTags').addEventListener('click', () => {
  document.getElementById('tagsModal').classList.remove('open');
});
document.getElementById('tagInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addTag(e.target.value);
});
document.getElementById('dictateBtn').addEventListener('click', toggleDictation);
document.getElementById('recordBtn').addEventListener('click', toggleRecord);
document.getElementById('exportBtn').addEventListener('click', () => {
  if (currentNoteId) exportCurrent();
  else exportAll();
});

document.getElementById('search').addEventListener('input', (e) => renderList(e.target.value));

document.getElementById('noteTitle').addEventListener('input', saveCurrentNote);
document.getElementById('noteContent').addEventListener('input', saveCurrentNote);

// Auto-save on visibility change
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveCurrentNote();
});

// ---------- Init ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

initSpeech();
loadNotes();

// Sample note on first run
if (notes.length === 0) {
  notes.push({
    id: uid(),
    title: 'Welcome to Aether Notes',
    content: 'This is your single repository for all notes.\n\n• Type freely\n• Tap Dictate to speak (speech-to-text)\n• Record Voice Notes that stay attached\n• Use tags and search\n• Export backups and upload them to Google Drive\n\nEverything stays on your device until you choose to export.',
    tags: ['welcome'],
    pinned: true,
    created: Date.now(),
    updated: Date.now(),
    voiceNotes: []
  });
  saveNotes();
  renderList();
}
