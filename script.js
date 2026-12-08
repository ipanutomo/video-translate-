// ========== STATE ==========
let segments = [];
let videoFile = null;
let audioFile = null;
let videoURL = null;
let audioURL = null;
let isAudioMode = false;
let overlayMode = 'both';
let currentSegId = null;
let segCounter = 0;
let isProcessing = false;

// ========== SOURCE LANGUAGE ==========
function getSourceLanguage() {
  return localStorage.getItem('sourceLanguage') || 'zh';
}
function setSourceLanguage(val) {
  localStorage.setItem('sourceLanguage', val);
}

// ========== JSON DISPLAY MODE ==========
let jsonDisplayMode = 'original_first';

function setJsonDisplayMode(mode) {
  jsonDisplayMode = mode;
  const btnAB = document.getElementById('jsonSwitchAB');
  const btnBA = document.getElementById('jsonSwitchBA');
  if (mode === 'original_first') {
    btnAB.className = 'json-switch-btn text-[11px] px-3 py-1 rounded-full border border-[#3b82f6] bg-[#1e3a5f] text-blue-300 font-semibold transition-all cursor-pointer';
    btnBA.className = 'json-switch-btn text-[11px] px-3 py-1 rounded-full border border-[#3b465c] bg-transparent text-gray-400 font-semibold transition-all cursor-pointer';
  } else {
    btnAB.className = 'json-switch-btn text-[11px] px-3 py-1 rounded-full border border-[#3b465c] bg-transparent text-gray-400 font-semibold transition-all cursor-pointer';
    btnBA.className = 'json-switch-btn text-[11px] px-3 py-1 rounded-full border border-[#a78bfa] bg-[#2e1065] text-purple-300 font-semibold transition-all cursor-pointer';
  }
  updateJSONPreview();
}

// ========== PERFORMANCE OPTIMIZATION ==========
let renderTimeout = null;
let isRendering = false;
let pendingRender = false;

let pendingPromptText = '';

const video = document.getElementById('videoPlayer');
const overlayText = document.getElementById('overlayText');
const timeDisplay = document.getElementById('timeDisplay');
const playIcon = document.getElementById('playIcon');
const segmentListEl = document.getElementById('segmentList');
const timelineEl = document.getElementById('timelineContainer');
const segCountEl = document.getElementById('segCount');
const statusEl = document.getElementById('translationStatus');
const modeIndicator = document.getElementById('modeIndicator');
const modeText = document.getElementById('modeText');

// ========== AUTOSAVE ==========
function autosave() {
  try {
    const data = { segments, overlayMode, segCounter };
    localStorage.setItem('subtitleEditorProject', JSON.stringify(data));
  } catch (e) {}
}

// ========== VIDEO ==========
function loadVideo(e) {
  const file = e.target.files[0];
  if (!file) return;
  videoFile = file;
  audioFile = null;
  isAudioMode = false;
  if (videoURL) URL.revokeObjectURL(videoURL);
  videoURL = URL.createObjectURL(file);
  video.src = videoURL;
  video.load();
  showModeIndicator('video', file.name);
  video.onloadedmetadata = () => {
    timeDisplay.textContent = formatTime(0) + ' / ' + formatTime(video.duration);
    updateVideoDuration();
    const estSizeMB = (video.duration / 60) * 1.5;
    if (estSizeMB > 24) {
      setStatus(`⚠️ Video panjang (${Math.round(video.duration/60)} menit). Estimasi audio ~${Math.round(estSizeMB)} MB. Mungkin perlu kompresi ekstra.`, 'error');
    } else {
      setStatus(`✅ Video siap diproses. Estimasi audio ~${Math.round(estSizeMB)} MB.`, 'success');
    }
  };
  autosave();
}

// ========== LOAD AUDIO ==========
function loadAudio(e) {
  const file = e.target.files[0];
  if (!file) return;
  const validTypes = ['audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/ogg'];
  if (!validTypes.includes(file.type) && !file.name.match(/\.(mp3|wav|m4a|aac|ogg)$/i)) {
    alert('❌ Silakan upload file audio (MP3, WAV, M4A, AAC, OGG)');
    return;
  }
  const sizeMB = file.size / (1024 * 1024);
  if (sizeMB > 25) {
    alert(`❌ File terlalu besar (${sizeMB.toFixed(1)} MB). Maks 25 MB.`);
    return;
  }
  audioFile = file;
  videoFile = null;
  isAudioMode = true;
  if (audioURL) URL.revokeObjectURL(audioURL);
  audioURL = URL.createObjectURL(file);
  video.src = audioURL;
  video.load();
  showModeIndicator('audio', file.name);
  video.onloadedmetadata = () => {
    timeDisplay.textContent = formatTime(0) + ' / ' + formatTime(video.duration);
    updateVideoDuration();
    setStatus(`✅ Audio "${file.name}" dimuat (${sizeMB.toFixed(2)} MB)`, 'success');
  };
  if (segments.length > 0) {
    if (confirm('⚠️ Ini akan menghapus segmen yang ada. Lanjutkan?')) {
      segments = [];
      segCounter = 0;
      renderAll();
    }
  }
  autosave();
}

function showModeIndicator(mode, filename) {
  modeIndicator.classList.remove('hidden', 'mode-audio', 'mode-video');
  if (mode === 'audio') {
    modeIndicator.classList.add('mode-audio');
    modeText.textContent = `🎵 Audio: ${filename}`;
  } else if (mode === 'video') {
    modeIndicator.classList.add('mode-video');
    modeText.textContent = `🎬 Video: ${filename}`;
  }
}

function togglePlay() {
  if (video.paused) video.play(); else video.pause();
}
video.onplay = () => playIcon.className = 'fas fa-pause';
video.onpause = () => playIcon.className = 'fas fa-play';
video.ontimeupdate = () => {
  timeDisplay.textContent = formatTime(video.currentTime) + ' / ' + formatTime(video.duration);
  updateOverlay();
  updateTimelineHighlight();
};
function setSpeed(val) { video.playbackRate = parseFloat(val); }
function setCurrentTime() {
  const seg = segments.find(s => s.id === currentSegId);
  if (seg) video.currentTime = seg.start;
}

function formatTime(t) {
  if (!t || isNaN(t)) return '00:00';
  const m = Math.floor(t/60);
  const s = Math.floor(t%60);
  return String(m).padStart(2,'0')+':'+String(s).padStart(2,'0');
}

function parseTimeInput(str) {
  const parts = str.split(':');
  if (parts.length === 2) return parseFloat(parts[0])*60 + parseFloat(parts[1]);
  return parseFloat(str) || 0;
}

// ========== OVERLAY ==========
function setOverlay(mode) { overlayMode = mode; updateOverlay(); }
function updateOverlay() {
  const ct = video.currentTime;
  let seg = segments.find(s => ct >= s.start && ct < s.end);
  if (!seg) { overlayText.textContent = ''; return; }
  let parts = [];
  if (overlayMode === 'original' || overlayMode === 'both') parts.push(seg.original || '');
  if (overlayMode === 'translation' || overlayMode === 'both') parts.push(seg.translation || '');
  overlayText.textContent = parts.filter(p => p).join(' | ') || '[Teks kosong]';
}

// ========== SEGMENT CRUD ==========
function addSegment(start, end, original, translation) {
  const id = ++segCounter;
  const seg = {
    id,
    start: start !== undefined ? start : (video.currentTime || 0),
    end: end !== undefined ? end : (video.currentTime || 0) + 3,
    original: original || '',
    translation: translation || '',
    selected: false
  };
  segments.push(seg);
  renderAll();
  autosave();
  return seg;
}

function deleteSelected() {
  segments = segments.filter(s => !s.selected);
  if (segments.length === 0) segCounter = 0;
  renderAll();
  autosave();
}

function splitSegment() {
  const time = video.currentTime;
  const idx = segments.findIndex(s => time > s.start && time < s.end);
  if (idx === -1) return alert('Posisi video harus berada di dalam segmen untuk split.');
  const seg = segments[idx];
  const newSeg = { id: ++segCounter, start: time, end: seg.end, original: seg.original || '', translation: seg.translation || '', selected: false };
  seg.end = time;
  segments.splice(idx+1, 0, newSeg);
  renderAll();
  autosave();
}

function mergeSegments() {
  const selected = segments.filter(s => s.selected);
  if (selected.length < 2) return alert('Pilih minimal 2 segmen untuk merge.');
  const sorted = [...selected].sort((a,b) => a.start - b.start);
  const first = sorted[0];
  const last = sorted[sorted.length-1];
  const merged = { id: ++segCounter, start: first.start, end: last.end, original: sorted.map(s => s.original).filter(t=>t).join(' '), translation: sorted.map(s => s.translation).filter(t=>t).join(' '), selected: false };
  const ids = new Set(sorted.map(s => s.id));
  segments = segments.filter(s => !ids.has(s.id));
  segments.push(merged);
  renderAll();
  autosave();
}

function toggleSelectSegment(id) {
  const seg = segments.find(s => s.id === id);
  if (seg) seg.selected = !seg.selected;
  renderAll();
}

function selectAllSegments(val) {
  segments.forEach(s => s.selected = val);
  renderAll();
}



function updateText(id, field, value) {
  const seg = segments.find(s => s.id === id);
  if (seg) { seg[field] = value; autosave(); updateSegmentInput(id, field, value); }
}

function updateTime(id, field, value) {
  const seg = segments.find(s => s.id === id);
  if (seg) {
    const t = parseTimeInput(value);
    if (!isNaN(t) && t >= 0) {
      seg[field] = t;
      if (seg.start >= seg.end) seg.end = seg.start + 1;
      autosave();
      renderTimeline();
      updateOverlay();
      updateSegmentTimeDisplay(id, field, seg[field]);
    }
  }
}

function updateSegmentInput(id, field, value) {
  const rows = segmentListEl.querySelectorAll('.segment-row');
  for (const row of rows) {
    if (row.dataset.id == id) {
      const input = row.querySelector(`.seg-${field}`);
      if (input && input.value !== value) input.value = value;
      break;
    }
  }
}

function updateSegmentTimeDisplay(id, field, value) {
  const rows = segmentListEl.querySelectorAll('.segment-row');
  for (const row of rows) {
    if (row.dataset.id == id) {
      const input = row.querySelector(`.seg-${field}`);
      if (input) { const formatted = formatTime(value); if (input.value !== formatted) input.value = formatted; }
      break;
    }
  }
}

function setCurrentSeg(id) {
  currentSegId = id;
  const seg = segments.find(s => s.id === id);
  if (seg) video.currentTime = seg.start;
  renderAll();
  updateActiveSegLabel();
}

// ========== ACTIVE SEGMENT BAR ==========
let lastActiveSegId = null;

function jumpToActiveSegment() {
  if (!currentSegId) return;
  const seg = segments.find(s => s.id === currentSegId);
  if (!seg) return;
  video.currentTime = seg.start;
  const row = segmentListEl.querySelector(`.segment-row[data-id="${currentSegId}"]`);
  if (row) {
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function focusActiveTranslation() {
  if (!currentSegId) return;
  const row = segmentListEl.querySelector(`.segment-row[data-id="${currentSegId}"]`);
  if (!row) return;
  const input = row.querySelector('.seg-translation');
  if (input) {
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => input.focus(), 250);
  }
}

function updateActiveSegLabel() {
  const labelEl = document.getElementById('activeSegLabel');
  const btnEl = document.getElementById('activeSegBtn');
  if (!labelEl || !btnEl) return;

  if (lastActiveSegId === currentSegId) return;
  lastActiveSegId = currentSegId;

  if (!currentSegId) {
    labelEl.textContent = 'Tidak ada segmen aktif';
    btnEl.classList.add('opacity-60');
    return;
  }
  const seg = segments.find(s => s.id === currentSegId);
  if (!seg) {
    labelEl.textContent = 'Tidak ada segmen aktif';
    btnEl.classList.add('opacity-60');
    return;
  }
  btnEl.classList.remove('opacity-60');
  labelEl.textContent = `Segmen #${seg.id} — ${formatTime(seg.start)} → ${formatTime(seg.end)}`;
}

// ========== SELECT EMPTY/ERROR TRANSLATIONS ==========
function selectEmptyTranslations() {
  const emptyOrErrorSegs = segments.filter(seg => {
    const isTranslationEmpty = !seg.translation || seg.translation.trim() === '';
    const isTranslationError = seg.translation && (
      seg.translation.startsWith('[Error:') ||
      seg.translation === '[Teks kosong]'
    );
    return isTranslationEmpty || isTranslationError;
  });
  
  if (emptyOrErrorSegs.length === 0) {
    setStatus('Tidak ada segmen dengan terjemahan kosong/error.', 'info');
    return;
  }
  
  segments.forEach(s => s.selected = false);
  emptyOrErrorSegs.forEach(seg => seg.selected = true);
  renderAll();
  setStatus(`${emptyOrErrorSegs.length} segmen kosong/error berhasil dipilih.`, 'success');
}

// ========== COPY FUNCTION ==========
function copyText(id, field) {
  const seg = segments.find(s => s.id === id);
  if (!seg) return;
  const text = seg[field] || '';
  if (!text) {
    const btn = document.querySelector(`.copy-btn[data-id="${id}"][data-field="${field}"]`);
    if (btn) { btn.textContent = '📭'; setTimeout(() => { btn.innerHTML = '<i class="fas fa-copy"></i>'; }, 1000); }
    return;
  }
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.querySelector(`.copy-btn[data-id="${id}"][data-field="${field}"]`);
    if (btn) { btn.innerHTML = '✅'; btn.classList.add('copied'); setTimeout(() => { btn.innerHTML = '<i class="fas fa-copy"></i>'; btn.classList.remove('copied'); }, 1500); }
  }).catch(() => {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    const btn = document.querySelector(`.copy-btn[data-id="${id}"][data-field="${field}"]`);
    if (btn) { btn.innerHTML = '✅'; setTimeout(() => { btn.innerHTML = '<i class="fas fa-copy"></i>'; }, 1500); }
  });
}

// ========== COPY JSON ==========
function copyJSON() {
  if (segments.length === 0) { alert('Tidak ada segmen untuk diekspor.'); return; }
  const jsonData = segments.map(seg => ({ start: seg.start, end: seg.end, text: seg.original || '' }));
  const jsonString = JSON.stringify(jsonData, null, 2);
  document.getElementById('jsonPreview').textContent = jsonString;
  document.getElementById('jsonPreview').className = 'json-preview text-green-300';
  navigator.clipboard.writeText(jsonString).then(() => {
    const btn = document.querySelector('[onclick="copyJSON()"]');
    if (btn) {
      const originalText = btn.innerHTML;
      btn.innerHTML = '<i class="fas fa-check mr-1"></i> Copied!';
      btn.classList.add('btn-success'); btn.classList.remove('btn-outline');
      setTimeout(() => { btn.innerHTML = originalText; btn.classList.remove('btn-success'); btn.classList.add('btn-outline'); }, 2000);
    }
  }).catch(() => {
    const textarea = document.createElement('textarea');
    textarea.value = jsonString;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    alert('✅ JSON berhasil dicopy!');
  });
}

// ========== COPY JSON + PROMPT ==========
function copyJSONWithPrompt() {
  if (segments.length === 0) {
    alert('Tidak ada segmen untuk diekspor. Silakan buat segmen terlebih dahulu.');
    return;
  }

  const jsonData = segments.map(seg => ({
    start: seg.start,
    end: seg.end,
    text: seg.original || ''
  }));
  const jsonString = JSON.stringify(jsonData, null, 2);

  const promptText = 
`Halo! Saya punya data subtitle dalam format JSON yang perlu kamu bantu proses. Berikut instruksinya:

1. 🇮🇩 TERJEMAHKAN ke bahasa Indonesia yang natural dan mudah dipahami (bukan terjemahan kaku). dari teks asli.

2. 📋 TETAP GUNAKAN FORMAT JSON INI persis seperti strukturnya:
   [{ "start": ..., "end": ..., "text": "terjemahan di sini" }]
   Jangan ubah nilai "start" dan "end". Hanya ganti nilai "text" dengan terjemahan Indonesia.

3. 🎬 INI UNTUK SUBTITLE VIDEO — jadi:
   - Kalimat harus singkat, jelas, dan mudah dibaca cepat
   - Gunakan bahasa percakapan sehari-hari, bukan bahasa buku
   - Boleh sedikit disesuaikan agar terasa natural di telinga penonton Indonesia

4. 🔒 SENSOR kalimat yang mengandung konten sensitif seperti:
   - Kata-kata kasar / makian
   - Konten dewasa / seksual
   - Ujaran kebencian / SARA
   Ganti bagian yang disensor dengan: [***]

5. 📝 SETELAH JSON selesai, buatkan juga:
   - JUDUL konten yang menarik (tanpa spoiler)
   - DESKRIPSI singkat 2-3 kalimat (tanpa spoiler, bikin penasaran)
   - 4 TAGAR relevan (format: #tagar)

Format output yang diharapkan:
\`\`\`json
[ ... array JSON hasil terjemahan ... ]
\`\`\`

**Judul:** 
[Judul... (bisa dicopy)]
**Deskripsi:** 
[Deskripsi... (bisa dicopy)]
[Tagar #... #... #... #SubIndonesia (bisa dicopy)]

---
Berikut data JSON subtitle yang perlu diproses:

${jsonString}`;

  pendingPromptText = promptText;
  document.getElementById('promptModalPreview').textContent = promptText;
  document.getElementById('promptCopyStatus').textContent = '';
  document.getElementById('promptModal').classList.remove('hidden');
}

function confirmCopyWithPrompt() {
  if (!pendingPromptText) return;

  const btn = document.getElementById('confirmCopyBtn');
  const statusEl = document.getElementById('promptCopyStatus');

  const doCopy = (text) => {
    btn.innerHTML = '<i class="fas fa-check mr-1"></i> Berhasil Dicopy!';
    btn.classList.add('btn-success');
    btn.classList.remove('btn-purple');
    statusEl.textContent = '✅ Prompt + JSON berhasil dicopy! Sekarang buka Claude/ChatGPT dan paste.';
    statusEl.style.color = '#6ee7b7';
    setTimeout(() => {
      btn.innerHTML = '<i class="fas fa-copy mr-1"></i> Copy ke Clipboard';
      btn.classList.remove('btn-success');
      btn.classList.add('btn-purple');
    }, 3000);
  };

  navigator.clipboard.writeText(pendingPromptText).then(() => {
    doCopy(pendingPromptText);
  }).catch(() => {
    const textarea = document.createElement('textarea');
    textarea.value = pendingPromptText;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      document.execCommand('copy');
      doCopy(pendingPromptText);
    } catch (e) {
      statusEl.textContent = '❌ Gagal copy otomatis. Silakan select semua teks di atas dan copy manual (Ctrl+A, Ctrl+C).';
      statusEl.style.color = '#fca5a5';
    }
    document.body.removeChild(textarea);
  });
}

function closePromptModal() {
  document.getElementById('promptModal').classList.add('hidden');
  pendingPromptText = '';
}

document.getElementById('promptModal').addEventListener('click', function(e) {
  if (e.target === this) closePromptModal();
});

// ========== RENDER (OPTIMIZED) ==========
function renderAll() {
  clearTimeout(renderTimeout);
  renderTimeout = setTimeout(() => {
    if (isRendering) { pendingRender = true; return; }
    isRendering = true;
    try {
      renderSegmentList();
      renderTimeline();
      segCountEl.textContent = segments.length + ' segmen';
      updateOverlay();
      updateJSONPreview();
      updateActiveSegLabel();
    } catch (e) { console.warn('Render error:', e); }
    finally {
      isRendering = false;
      if (pendingRender) { pendingRender = false; renderAll(); }
    }
  }, 50);
}

function updateJSONPreview() {
  const previewEl = document.getElementById('jsonPreview');
  if (segments.length === 0) { previewEl.textContent = '[ Belum ada segmen ]'; previewEl.className = 'json-preview text-gray-400'; return; }
  if (jsonDisplayMode === 'translation_first') {
    const jsonData = segments.map(seg => ({ start: seg.start, end: seg.end, text: seg.translation || '' }));
    previewEl.textContent = JSON.stringify(jsonData, null, 2);
    previewEl.className = 'json-preview text-purple-300';
  } else {
    const jsonData = segments.map(seg => ({ start: seg.start, end: seg.end, text: seg.original || '' }));
    previewEl.textContent = JSON.stringify(jsonData, null, 2);
    previewEl.className = 'json-preview text-green-300';
  }
}

// ========== RENDER SEGMENT LIST ==========
function renderSegmentList() {
  const fragment = document.createDocumentFragment();
  if (segments.length === 0) {
    const emptyMsg = document.createElement('div');
    emptyMsg.className = 'text-gray-500 text-sm p-2';
    emptyMsg.textContent = 'Belum ada segmen. Tambahkan segmen.';
    fragment.appendChild(emptyMsg);
  } else {
    segments.forEach(seg => {
      const div = document.createElement('div');
      div.className = `segment-row ${currentSegId === seg.id ? 'active-seg' : ''} ${seg._processing ? 'processing' : ''}`;
      div.dataset.id = seg.id;
      div.innerHTML = `
        <div class="flex flex-wrap items-center gap-1 text-xs">
          <input type="checkbox" ${seg.selected?'checked':''} class="seg-checkbox w-4 h-4 accent-blue-500">
          <span class="text-gray-400 text-[10px]">#${seg.id}</span>
          <div class="time-input"><input type="text" value="${formatTime(seg.start)}" class="seg-start text-[10px] p-0 px-1" /></div>
          <span class="text-gray-500">→</span>
          <div class="time-input"><input type="text" value="${formatTime(seg.end)}" class="seg-end text-[10px] p-0 px-1" /></div>
          
          ${seg._processing ? '<span class="spinner" style="width:12px;height:12px;"></span>' : ''}
        </div>
        <div class="grid grid-cols-2 gap-1 mt-1">
          <div class="flex items-center gap-1">
            <input type="text" placeholder="Original (Cina)" value="${escHtml(seg.original)}" class="seg-original text-xs flex-1">
            <button class="copy-btn seg-copy-original" data-field="original"><i class="fas fa-copy"></i></button>
          </div>
          <div class="flex items-center gap-1">
            <input type="text" placeholder="Translation (Indonesia)" value="${escHtml(seg.translation)}" class="seg-translation text-xs flex-1">
            <button class="copy-btn seg-copy-translation" data-field="translation"><i class="fas fa-copy"></i></button>
          </div>
        </div>
      `;
      div.addEventListener('click', (e) => { if (!e.target.closest('input') && !e.target.closest('button')) setCurrentSeg(seg.id); });
      div.querySelector('.seg-checkbox').addEventListener('change', (e) => { e.stopPropagation(); toggleSelectSegment(seg.id); });
      div.querySelector('.seg-start').addEventListener('change', function() { updateTime(seg.id, 'start', this.value); });
      div.querySelector('.seg-end').addEventListener('change', function() { updateTime(seg.id, 'end', this.value); });
      div.querySelector('.seg-original').addEventListener('change', function() { updateText(seg.id, 'original', this.value); });
      div.querySelector('.seg-translation').addEventListener('change', function() { updateText(seg.id, 'translation', this.value); });
      
      div.querySelector('.seg-copy-original').addEventListener('click', (e) => { e.stopPropagation(); copyText(seg.id, 'original'); });
      div.querySelector('.seg-copy-translation').addEventListener('click', (e) => { e.stopPropagation(); copyText(seg.id, 'translation'); });
      fragment.appendChild(div);
    });
  }
  segmentListEl.innerHTML = '';
  segmentListEl.appendChild(fragment);
}

// ========== RENDER TIMELINE ==========
function renderTimeline() {
  if (!video.duration) { timelineEl.innerHTML = ''; return; }
  const fragment = document.createDocumentFragment();
  const total = video.duration || 1;
  if (segments.length === 0) {
    const emptyMsg = document.createElement('span');
    emptyMsg.className = 'text-gray-500 text-xs';
    emptyMsg.textContent = 'Tidak ada segmen';
    fragment.appendChild(emptyMsg);
  } else {
    segments.forEach(seg => {
      const left = (seg.start / total) * 100;
      const width = ((seg.end - seg.start) / total) * 100;
      const active = currentSegId === seg.id ? 'active' : '';
      const div = document.createElement('div');
      div.className = `segment-block ${active}`;
      div.style.marginLeft = `${left}%`;
      div.style.width = `${Math.max(width,2)}%`;
      div.textContent = formatTime(seg.start);
      div.addEventListener('click', () => setCurrentSeg(seg.id));
      fragment.appendChild(div);
    });
  }
  timelineEl.innerHTML = '';
  timelineEl.appendChild(fragment);
}

function updateTimelineHighlight() {
  const blocks = timelineEl.querySelectorAll('.segment-block');
  blocks.forEach(block => block.classList.remove('active'));
  const ct = video.currentTime;
  const seg = segments.find(s => ct >= s.start && ct < s.end);
  if (seg) {
    currentSegId = seg.id;
    const blocks2 = timelineEl.querySelectorAll('.segment-block');
    blocks2.forEach((block, index) => { if (segments[index] && segments[index].id === seg.id) block.classList.add('active'); });
    const rows = segmentListEl.querySelectorAll('.segment-row');
    rows.forEach(row => { row.classList.toggle('active-seg', row.dataset.id == seg.id); });
  } else {
    currentSegId = null;
  }
  updateActiveSegLabel();
}
function escHtml(str) {
  if (!str) return '';
  return str.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ========== EKSTRAK AUDIO ==========
async function extractAudioOptimized(start, end) {
  return new Promise(async (resolve, reject) => {
    try {
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const response = await fetch(videoURL);
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      const sampleRate = audioBuffer.sampleRate;
      const startSample = Math.floor(start * sampleRate);
      const endSample = Math.floor(end * sampleRate);
      const length = endSample - startSample;
      if (length <= 0) throw new Error('Durasi segmen tidak valid');
      const channels = audioBuffer.numberOfChannels;
      const monoBuffer = audioContext.createBuffer(1, length, sampleRate);
      const monoData = monoBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        let sum = 0;
        for (let ch = 0; ch < channels; ch++) {
          const data = audioBuffer.getChannelData(ch);
          const idx = startSample + i;
          sum += data[Math.min(idx, data.length - 1)] || 0;
        }
        monoData[i] = sum / channels;
      }
      const targetRate = 16000;
      const ratio = sampleRate / targetRate;
      const newLength = Math.floor(length / ratio);
      const downsampledBuffer = audioContext.createBuffer(1, newLength, targetRate);
      const downsampledData = downsampledBuffer.getChannelData(0);
      for (let i = 0; i < newLength; i++) {
        const srcIdx = Math.floor(i * ratio);
        downsampledData[i] = monoData[Math.min(srcIdx, monoData.length - 1)] || 0;
      }
      const wavBlob = bufferToWav(downsampledBuffer);
      await audioContext.close();
      resolve(wavBlob);
    } catch (error) { reject(new Error(`Gagal ekstrak audio: ${error.message}`)); }
  });
}

async function extractAudioFromFile(file, start, end) {
  return new Promise(async (resolve, reject) => {
    try {
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const arrayBuffer = await file.arrayBuffer();
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      const sampleRate = audioBuffer.sampleRate;
      const startSample = Math.floor(start * sampleRate);
      const endSample = Math.floor(end * sampleRate);
      const length = endSample - startSample;
      if (length <= 0) throw new Error('Durasi segmen tidak valid');
      const channels = audioBuffer.numberOfChannels;
      const newBuffer = audioContext.createBuffer(channels, length, sampleRate);
      for (let ch = 0; ch < channels; ch++) {
        const channelData = audioBuffer.getChannelData(ch);
        const newChannelData = newBuffer.getChannelData(ch);
        for (let i = 0; i < length; i++) { if (startSample + i < channelData.length) newChannelData[i] = channelData[startSample + i]; }
      }
      const monoBuffer = audioContext.createBuffer(1, length, sampleRate);
      const monoData = monoBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        let sum = 0;
        for (let ch = 0; ch < channels; ch++) sum += newBuffer.getChannelData(ch)[i] || 0;
        monoData[i] = sum / channels;
      }
      const targetRate = 16000;
      const ratio = sampleRate / targetRate;
      const newLength2 = Math.floor(length / ratio);
      const downsampledBuffer = audioContext.createBuffer(1, newLength2, targetRate);
      const downsampledData = downsampledBuffer.getChannelData(0);
      for (let i = 0; i < newLength2; i++) {
        const srcIdx = Math.floor(i * ratio);
        downsampledData[i] = monoData[Math.min(srcIdx, monoData.length - 1)] || 0;
      }
      const wavBlob = bufferToWav(downsampledBuffer);
      await audioContext.close();
      resolve(wavBlob);
    } catch (error) { reject(new Error(`Gagal ekstrak audio: ${error.message}`)); }
  });
}

function bufferToWav(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1;
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const samples = buffer.length;
  const dataSize = samples * blockAlign;
  const headerSize = 44;
  const totalSize = headerSize + dataSize;
  const wav = new ArrayBuffer(totalSize);
  const view = new DataView(wav);
  writeString(view, 0, 'RIFF');
  view.setUint32(4, totalSize - 8, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < samples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i] || 0));
      const intSample = Math.floor(sample * 32767);
      view.setInt16(offset, intSample, true);
      offset += 2;
    }
  }
  return new Blob([wav], { type: 'audio/wav' });
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
}

// ========== TRANSCRIPTION ==========
async function transcribeSelected() {
  if (isProcessing) return;
  if (!videoFile && !audioFile) return alert('Upload video atau audio terlebih dahulu.');
  const selected = segments.filter(s => s.selected);
  if (selected.length === 0) { alert('Pilih segmen yang akan ditranskripsi (centang checkbox).'); return; }
  const key = document.getElementById('transcribeApiKey').value.trim();
  if (!key) return alert('Masukkan Groq API Key untuk transkripsi.');
  isProcessing = true;
  let successCount = 0; let failCount = 0;
  for (let seg of selected) {
    seg._processing = true; renderAll();
    try {
      let audioBlob;
      if (isAudioMode && audioFile) audioBlob = await extractAudioFromFile(audioFile, seg.start, seg.end);
      else if (videoFile) audioBlob = await extractAudioOptimized(seg.start, seg.end);
      else throw new Error('Tidak ada file audio atau video.');
      const transcribed = await transcribeAudio(audioBlob, key);
      seg.original = transcribed; seg._processing = false; successCount++; renderAll();
    } catch (error) { seg._processing = false; seg.original = `[Error: ${error.message}]`; failCount++; renderAll(); }
    await sleep(300);
  }
  isProcessing = false;
  setStatus(`✅ Transkripsi selesai: ${successCount} berhasil, ${failCount} gagal.`, successCount > 0 ? 'success' : 'error');
  autosave();
}

async function transcribeAudio(audioBlob, apiKey) {
  const formData = new FormData();
  formData.append('file', audioBlob, 'segment.wav');
  formData.append('model', 'whisper-large-v3');
  formData.append('language', getSourceLanguage());
  formData.append('response_format', 'text');
  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { 'Authorization': `Bearer ${apiKey}` }, body: formData });
  if (!response.ok) { const err = await response.text(); throw new Error(`Groq API error: ${response.status} - ${err}`); }
  return (await response.text()).trim();
}

// ========== AI RE-SPLIT SELECTED SEGMENTS ==========
async function aiReSplitSelected() {
  if (isProcessing) return;
  if (!videoFile && !audioFile) return alert('Upload video atau audio terlebih dahulu.');

  const selected = segments.filter(s => s.selected);
  if (selected.length === 0) return alert('Pilih segmen yang akan di-split (centang checkbox).');

  const emptySegs = selected.filter(s => !s.original || s.original.trim() === '');
  if (emptySegs.length > 0) {
    if (!confirm(`⚠️ ${emptySegs.length} segmen tidak punya teks original. Tetap lanjutkan? (Re-Split akan menggunakan audio)`)) return;
  }

  const key = document.getElementById('transcribeApiKey').value.trim();
  if (!key) return alert('Masukkan Groq API Key untuk AI Re-Split.');

  if (!window.AudioContext && !window.webkitAudioContext) {
    alert('Browser Anda tidak mendukung AudioContext. Gunakan Chrome/Edge terbaru.');
    return;
  }

  isProcessing = true;
  const btn = document.getElementById('aiReSplitAudioBtn');
  btn.disabled = true;
  const progressEl = document.getElementById('aiReSplitProgress');
  progressEl.classList.remove('hidden');

  let totalAdded = 0;
  let failCount = 0;
  let successCount = 0;

  for (let i = 0; i < selected.length; i++) {
    const seg = selected[i];
    const duration = seg.end - seg.start;

    progressEl.innerHTML = `⏳ Memproses segmen #${seg.id} (${i+1}/${selected.length}) — durasi ${duration.toFixed(1)}s...`;
    progressEl.className = 'text-xs mb-2 status-bar status-progress';

    seg._processing = true;
    renderAll();

    try {
      let audioBlob;
      if (isAudioMode && audioFile) {
        audioBlob = await extractAudioFromFile(audioFile, seg.start, seg.end);
      } else if (videoFile) {
        audioBlob = await extractAudioOptimized(seg.start, seg.end);
      } else {
        throw new Error('Tidak ada file audio atau video.');
      }

      const formData = new FormData();
      formData.append('file', audioBlob, 'resplit.wav');
      formData.append('model', 'whisper-large-v3');
      formData.append('language', getSourceLanguage());
      formData.append('response_format', 'verbose_json');
      formData.append('timestamp_granularities[]', 'segment');

      const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${key}` },
        body: formData
      });

      if (!response.ok) {
        let errMsg = '';
        try {
          const errJson = await response.json();
          errMsg = errJson.error?.message || errJson.error || JSON.stringify(errJson);
        } catch {
          errMsg = await response.text();
        }
        throw new Error(`Groq API error (${response.status}): ${errMsg}`);
      }

      const result = await response.json();

      let subSegs = [];
      if (result.segments && result.segments.length > 0) {
        subSegs = result.segments
          .map(s => ({ text: s.text?.trim() || '', start: s.start, end: s.end }))
          .filter(s => s.text.length > 0);
      } else if (result.text && result.text.trim()) {
        subSegs = [{ text: result.text.trim(), start: 0, end: duration }];
      }

      if (subSegs.length === 0) {
        throw new Error('Whisper tidak mengembalikan teks apapun.');
      }

      if (subSegs.length <= 1) {
        seg.original = subSegs[0].text;
        seg._processing = false;
        successCount++;
        progressEl.innerHTML = `⚠️ Segmen #${seg.id} tidak bisa dipecah (Whisper deteksi hanya 1 segmen). Teks diperbarui.`;
        progressEl.className = 'text-xs mb-2 status-bar status-info';
        renderAll();
        await sleep(300);
        continue;
      }

      const newSegs = subSegs.map(s => ({
        id: ++segCounter,
        start: Math.max(seg.start, seg.start + s.start),
        end: Math.min(seg.end, seg.start + s.end),
        original: s.text,
        translation: '',
        selected: false,
        _processing: false
      }));

      for (let j = 0; j < newSegs.length - 1; j++) {
        if (newSegs[j].end > newSegs[j+1].start) {
          newSegs[j].end = newSegs[j+1].start;
        }
        if (newSegs[j].end <= newSegs[j].start) {
          newSegs[j].end = newSegs[j].start + 0.1;
        }
      }
      newSegs[newSegs.length - 1].end = seg.end;

      const validSegs = newSegs.filter(s => (s.end - s.start) > 0.05 && s.original.trim().length > 0);

      if (validSegs.length <= 1) {
        seg.original = validSegs[0]?.original || subSegs[0].text;
        seg._processing = false;
        successCount++;
        progressEl.innerHTML = `⚠️ Segmen #${seg.id} tidak bisa dipecah (hanya ${validSegs.length} segmen valid).`;
        progressEl.className = 'text-xs mb-2 status-bar status-info';
        renderAll();
        await sleep(300);
        continue;
      }

      const segIdx = segments.findIndex(s => s.id === seg.id);
      if (segIdx !== -1) {
        segments.splice(segIdx, 1, ...validSegs);
      }

      totalAdded += validSegs.length - 1;
      successCount++;
      progressEl.innerHTML = `✅ Segmen #${seg.id} dipecah jadi ${validSegs.length} sub-segmen.`;
      progressEl.className = 'text-xs mb-2 status-bar status-success';
      renderAll();

    } catch (error) {
      seg._processing = false;
      failCount++;
      progressEl.innerHTML = `❌ Segmen #${seg.id} gagal: ${error.message}`;
      progressEl.className = 'text-xs mb-2 status-bar status-error';
      seg.original = seg.original || `[Error: ${error.message}]`;
      renderAll();
    }

    await sleep(400);
  }

  isProcessing = false;
  btn.disabled = false;
  autosave();

  const finalMsg = failCount === 0
    ? `✅ AI Re-Split selesai! ${successCount} segmen diproses, +${totalAdded} segmen baru.`
    : `⚠️ Selesai: ${successCount} berhasil, ${failCount} gagal, +${totalAdded} segmen baru.`;
  progressEl.innerHTML = finalMsg;
  progressEl.className = `text-xs mb-2 status-bar ${failCount === 0 ? 'status-success' : 'status-error'}`;
  setStatus(finalMsg, failCount === 0 ? 'success' : 'error');
}

// ========== AI RE-SPLIT BY TEXT (LLM) ==========
async function aiReSplitByText() {
  if (isProcessing) return;

  const selected = segments.filter(s => s.selected);
  if (selected.length === 0) return alert('Pilih segmen yang akan di-split (centang checkbox).');

  const emptySegs = selected.filter(s => !s.original || s.original.trim() === '');
  if (emptySegs.length > 0) {
    return alert(`❌ ${emptySegs.length} segmen tidak punya teks original. Lakukan transkripsi dulu.`);
  }

  const groqKey = document.getElementById('transcribeApiKey').value.trim();
  if (!groqKey) {
    return alert('Masukkan Groq API Key di kolom Transkripsi untuk AI Re-Split by Text.');
  }

  setStatus('🔧 Re-Split by Text menggunakan Groq (LLM)', 'info');

  isProcessing = true;
  const btn = document.getElementById('aiReSplitTextBtn');
  btn.disabled = true;
  const progressEl = document.getElementById('aiReSplitProgress');
  progressEl.classList.remove('hidden');

  let totalAdded = 0;
  let failCount = 0;
  let successCount = 0;

  for (let i = 0; i < selected.length; i++) {
    const seg = selected[i];
    const duration = seg.end - seg.start;

    progressEl.innerHTML = `⏳ [Text] Memproses segmen #${seg.id} (${i+1}/${selected.length})...`;
    progressEl.className = 'text-xs mb-2 status-bar status-progress';

    seg._processing = true;
    renderAll();

    try {
      const prompt = `Kamu adalah tool untuk memecah subtitle. Teks berikut adalah subtitle dari satu segmen video yang terlalu panjang dan berisi beberapa kalimat atau dialog.

Pecahkan teks ini menjadi kalimat-kalimat terpisah yang natural. Setiap kalimat harus bermakna lengkap.

Kembalikan HANYA array JSON, tidak ada teks lain sama sekali, tidak ada markdown, tidak ada penjelasan. Format:
["kalimat 1", "kalimat 2", "kalimat 3"]

Teks yang dipecah:
${seg.original}`;

      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${groqKey}`
        },
        body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
        max_tokens: 1024,
        stream: false
        })
      });

      if (!response.ok) {
        let errMsg = '';
        try {
          const errJson = await response.json();
          errMsg = errJson.error?.message || errJson.error || JSON.stringify(errJson);
        } catch {
          errMsg = await response.text();
        }
        throw new Error(`Groq API error (${response.status}): ${errMsg}`);
      }

      const data = await response.json();

let rawText = data?.choices?.[0]?.message?.content?.trim() || '';

// FIX 1: strip <think>...</think> block (Llama reasoning mode)
rawText = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

if (!rawText) {
  throw new Error('Response AI kosong (tidak ada content).');
}

let cleanText = rawText;
cleanText = cleanText.replace(/```json\s*/gi, '');
cleanText = cleanText.replace(/```\s*/g, '');
cleanText = cleanText.trim();

// FIX 2: ambil array JSON yang paling dalam (hindari false match)
const arrayMatch = cleanText.match(/(\[[\s\S]*?\])/);
if (arrayMatch) {
  cleanText = arrayMatch[0];
}

let sentences = [];
try {
  sentences = JSON.parse(cleanText);
  if (!Array.isArray(sentences)) throw new Error('Response bukan array');
  sentences = sentences.map(s => String(s).trim()).filter(s => s.length > 0);
} catch (e) {
  // FIX 3: fallback — pecah per baris atau per tanda baca
  const byNewline = rawText.split(/[\n\r]+/).map(s => s.replace(/^["'\d\.\-\s]+/, '').replace(/["',]+$/, '').trim()).filter(s => s.length > 3);
  if (byNewline.length > 1) {
    sentences = byNewline;
  } else {
    // last resort: pecah per tanda baca kalimat
    const byPunct = seg.original.split(/(?<=[。！？\.!?])\s+/).filter(s => s.trim().length > 0);
    if (byPunct.length > 1) {
      sentences = byPunct;
    } else {
      throw new Error(`AI tidak mengembalikan format valid. Raw: ${rawText.slice(0, 120)}`);
    }
  }
}

    if (sentences.length === 0) {
      throw new Error('AI mengembalikan array kosong.');
    }

    if (sentences.length <= 1) {
      seg.original = sentences[0] || seg.original;
      seg._processing = false;
      successCount++;
      progressEl.innerHTML = `⚠️ Segmen #${seg.id} tidak bisa dipecah (AI deteksi hanya 1 kalimat).`;
      progressEl.className = 'text-xs mb-2 status-bar status-info';
      renderAll();
      await sleep(300);
      continue;
    }

    const totalChars = sentences.reduce((sum, s) => sum + s.length, 0);

    let cursor = seg.start;
    const newSegs = sentences.map((sentence, idx) => {
      const ratio = sentence.length / totalChars;
      const segDuration = duration * ratio;
      let start = cursor;
      let end = idx === sentences.length - 1 ? seg.end : Math.min(cursor + segDuration, seg.end);

      if (end <= start) {
        end = start + 0.1;
      }

      const result = {
        id: ++segCounter,
        start: parseFloat(start.toFixed(3)),
        end: parseFloat(end.toFixed(3)),
        original: sentence,
        translation: '',
        selected: false,
        _processing: false
      };
      cursor = end;
      return result;
    });

    if (newSegs.length > 0) {
      newSegs[newSegs.length - 1].end = parseFloat(seg.end.toFixed(3));
    }

    const validSegs = newSegs.filter(s => (s.end - s.start) > 0.05 && s.original.trim().length > 0);

    if (validSegs.length <= 1) {
      seg.original = validSegs[0]?.original || sentences[0];
      seg._processing = false;
      successCount++;
      progressEl.innerHTML = `⚠️ Segmen #${seg.id} tidak bisa dipecah (hanya ${validSegs.length} segmen valid).`;
      progressEl.className = 'text-xs mb-2 status-bar status-info';
      renderAll();
      await sleep(300);
      continue;
    }

    const segIdx = segments.findIndex(s => s.id === seg.id);
    if (segIdx !== -1) {
      segments.splice(segIdx, 1, ...validSegs);
    }

    totalAdded += validSegs.length - 1;
    successCount++;
    progressEl.innerHTML = `✅ Segmen #${seg.id} dipecah jadi ${validSegs.length} kalimat (proporsional).`;
    progressEl.className = 'text-xs mb-2 status-bar status-success';
    renderAll();

  } catch (error) {
    seg._processing = false;
    failCount++;
    const errorMsg = error.message || 'Unknown error';
    progressEl.innerHTML = `❌ Segmen #${seg.id} gagal: ${errorMsg}`;
    progressEl.className = 'text-xs mb-2 status-bar status-error';
    seg.original = seg.original || `[Error: ${errorMsg}]`;
    renderAll();
  }

  await sleep(400);
}

isProcessing = false;
btn.disabled = false;
autosave();

const finalMsg = failCount === 0
  ? `✅ Re-Split by Text selesai! ${successCount} segmen diproses, +${totalAdded} segmen baru.`
  : `⚠️ Selesai: ${successCount} berhasil, ${failCount} gagal, +${totalAdded} segmen baru.`;
progressEl.innerHTML = finalMsg;
progressEl.className = `text-xs mb-2 status-bar ${failCount === 0 ? 'status-success' : 'status-error'}`;
setStatus(finalMsg, failCount === 0 ? 'success' : 'error');
}

// ========== AUTO TRANSCRIBE FULL ==========
async function autoTranscribeFull() {
if (isProcessing) return;
if (!videoFile && !audioFile) return alert('📹 Upload video ATAU audio terlebih dahulu!');
const key = document.getElementById('transcribeApiKey').value.trim();
if (!key) return alert('🔑 Masukkan Groq API Key untuk transkripsi.');
if (!('AudioDecoder' in window) || !('VideoDecoder' in window)) { alert('⚠️ Browser Anda tidak mendukung WebCodecs. Gunakan Chrome/Edge terbaru.'); return; }
if (segments.length > 0) { if (!confirm(`⚠️ Ini akan MENIMPA ${segments.length} segmen yang ada. Lanjutkan?`)) return; }
isProcessing = true;
document.getElementById('autoTranscribeBtn').disabled = true;
const progressEl = document.getElementById('autoProgress');
progressEl.classList.remove('hidden');
try {
  let audioBlob; let fileExtension = 'wav';
  if (isAudioMode && audioFile) {
    progressEl.innerHTML = '⏳ 1/2: Menggunakan file audio langsung...';
    progressEl.className = 'text-xs mt-1 status-bar status-progress';
    audioBlob = audioFile;
    const ext = audioFile.name.split('.').pop().toLowerCase();
    fileExtension = ['mp3','wav','m4a','aac','ogg'].includes(ext) ? ext : 'wav';
  } else if (videoFile) {
    progressEl.innerHTML = '⏳ 1/3: Mengekstrak & mengoptimasi audio (mono + 16kHz)...';
    progressEl.className = 'text-xs mt-1 status-bar status-progress';
    audioBlob = await extractAudioOptimized(0, video.duration);
    fileExtension = 'wav';
    const sizeMB = audioBlob.size / (1024 * 1024);
    progressEl.innerHTML = `⏳ Audio ${sizeMB.toFixed(2)} MB (optimal)`;
  } else { throw new Error('Tidak ada file video atau audio yang dimuat.'); }
  const sizeMB = audioBlob.size / (1024 * 1024);
  if (sizeMB > 25) throw new Error(`❌ Audio terlalu besar (${sizeMB.toFixed(1)} MB). Maks 25 MB.`);
  progressEl.innerHTML = `⏳ 2/2: Mentranskripsi audio (${sizeMB.toFixed(2)} MB)...`;
  const result = await transcribeFullAudio(audioBlob, key, fileExtension);
  segments = []; segCounter = 0;
  if (result.segments && result.segments.length > 0) {
    result.segments.forEach((seg) => { const text = seg.text?.trim() || ''; if (text.length > 0) addSegment(seg.start, seg.end, text, ''); });
    const count = segments.length;
    progressEl.innerHTML = `✅ Selesai! ${count} segmen berhasil dibuat.`;
    progressEl.className = 'text-xs mt-1 status-bar status-success';
    setStatus(`✅ Auto-split sukses! ${count} segmen siap diedit.`, 'success');
  } else if (result.words && result.words.length > 0) {
    progressEl.innerHTML = '⚠️ Tidak ada segments, mencoba grouping dari words...';
    let currentSeg = null;
    result.words.forEach((word, i) => {
      const wordText = word.word?.trim() || '';
      if (!wordText) return;
      if (!currentSeg) currentSeg = { start: word.start, end: word.end, text: wordText };
      else { currentSeg.text += ' ' + wordText; currentSeg.end = word.end; }
      const isPunctuation = ['.', '!', '?', '。', '！', '？'].some(p => wordText.includes(p));
      const isLongEnough = currentSeg.text.split(' ').length >= 10;
      if (isPunctuation || isLongEnough || i === result.words.length - 1) { addSegment(currentSeg.start, currentSeg.end, currentSeg.text.trim(), ''); currentSeg = null; }
    });
    const count = segments.length;
    progressEl.innerHTML = `✅ Selesai! ${count} segmen dari grouping words.`;
    progressEl.className = 'text-xs mt-1 status-bar status-success';
    setStatus(`✅ Auto-split sukses! ${count} segmen dari words.`, 'success');
  } else if (result.text) {
    progressEl.innerHTML = '⚠️ Tidak ada timestamp, membuat 1 segmen full video.';
    progressEl.className = 'text-xs mt-1 status-bar status-error';
    addSegment(0, video.duration || 30, result.text.trim(), '');
    setStatus('⚠️ Hanya 1 segmen (Whisper tidak mengembalikan timestamp)', 'error');
  } else { throw new Error('Tidak ada data dari Whisper'); }
  renderAll(); autosave();
} catch (error) {
  progressEl.innerHTML = `❌ Gagal: ${error.message}`;
  progressEl.className = 'text-xs mt-1 status-bar status-error';
  setStatus(`❌ Error: ${error.message}`, 'error');
}
isProcessing = false;
document.getElementById('autoTranscribeBtn').disabled = false;
}

async function transcribeFullAudio(audioBlob, apiKey, fileExtension = 'wav') {
const fileSizeMB = audioBlob.size / (1024 * 1024);
if (fileSizeMB > 25) throw new Error(`File audio terlalu besar (${fileSizeMB.toFixed(1)} MB). Maks 25 MB.`);
const formData = new FormData();
formData.append('file', audioBlob, `full_video.${fileExtension}`);
formData.append('model', 'whisper-large-v3');
formData.append('language', getSourceLanguage());
formData.append('response_format', 'verbose_json');
formData.append('timestamp_granularities[]', 'segment');
const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { 'Authorization': `Bearer ${apiKey}` }, body: formData });
if (!response.ok) {
  let errMsg = '';
  try { const errJson = await response.json(); errMsg = errJson.error?.message || JSON.stringify(errJson); } catch { errMsg = await response.text(); }
  throw new Error(`Groq API error (${response.status}): ${errMsg}`);
}
return await response.json();
}

function updateVideoDuration() {
const dur = document.getElementById('videoDurationDisplay');
if (video.duration && !isNaN(video.duration)) dur.textContent = formatTime(video.duration) + ` (${video.duration.toFixed(1)} detik)`;
else dur.textContent = '-';
}

// ========== TRANSLATION API ==========
async function translateSelected() {
if (isProcessing) return;
const selected = segments.filter(s => s.selected);
if (selected.length === 0) { setStatus('Pilih segmen yang akan diterjemahkan.', 'error'); return; }
const api = document.getElementById('translateApiSelect').value;
const key = document.getElementById('translateApiKey').value.trim();
if (!key) { setStatus('Masukkan API Key terjemahan.', 'error'); return; }
isProcessing = true;
document.getElementById('translateBtn').disabled = true;
setStatus('⏳ Menerjemahkan...', 'info');
let successCount = 0; let failCount = 0;
const BATCH_SIZE = 3;
for (let i = 0; i < selected.length; i += BATCH_SIZE) {
  const batch = selected.slice(i, i + BATCH_SIZE);
  for (let seg of batch) {
    if (!seg.original || seg.original.trim() === '') { seg.translation = '[Teks kosong]'; continue; }
    try {
      const translated = await callTranslationAPI(api, key, seg.original);
      seg.translation = translated; successCount++;
      updateSegmentInput(seg.id, 'translation', translated);
    } catch (error) { failCount++; seg.translation = `[Error: ${error.message}]`; updateSegmentInput(seg.id, 'translation', `[Error: ${error.message}]`); }
    await sleep(200);
  }
  renderTimeline(); updateOverlay(); segCountEl.textContent = segments.length + ' segmen'; updateJSONPreview();
  setStatus(`⏳ Menerjemahkan... ${successCount + failCount}/${selected.length}`, 'info');
}
isProcessing = false;
document.getElementById('translateBtn').disabled = false;
setStatus(`✅ Selesai: ${successCount} berhasil, ${failCount} gagal.`, successCount > 0 ? 'success' : 'error');
autosave();
}

async function callTranslationAPI(api, key, text) {
const prompt = `Terjemahkan teks bahasa Cina berikut ke bahasa Indonesia untuk subtitle secara LENGKAP dan UTUH. JANGAN merangkum, JANGAN memotong, JANGAN menghilangkan bagian mana pun. Keluarkan HANYA terjemahan, tanpa penjelasan tambahan.\n\nTeks: ${text}`;
let url, body, headers;
switch (api) {
  case 'qwen': {
    url = 'https://api.groq.com/openai/v1/chat/completions';
    body = { model: 'qwen/qwen3.8-27b', messages: [{ role: 'system', content: `Kamu adalah penerjemah profesional subtitle Cina ke Indonesia.\nAturan ketat:\n- Terjemahkan secara LENGKAP dan NATURAL\n- Gunakan bahasa Indonesia yang santai dan mudah dipahami\n- Jangan terlalu formal\n- Jangan menambah atau mengurangi makna\n- Jangan berikan penjelasan, hanya terjemahan saja` }, { role: 'user', content: prompt }], temperature: 0.2, max_tokens: 1024 };
    headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` };
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!response.ok) { const err = await response.text(); throw new Error(`Qwen (Groq) API error: ${response.status} - ${err}`); }
    const data = await response.json();
    return data?.choices?.[0]?.message?.content?.trim() || '';
  }
  case 'groq': {
    url = 'https://api.groq.com/openai/v1/chat/completions';
    body = { model: 'llama-3.3-70b-versatile', messages: [{ role: 'system', content: 'Kamu adalah penerjemah bahasa Cina ke Indonesia. Berikan hanya terjemahan.' }, { role: 'user', content: prompt }], temperature: 0.3, max_tokens: 1024 };
    headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` };
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!response.ok) { const err = await response.text(); throw new Error(`Groq API error: ${response.status} - ${err}`); }
    const data = await response.json();
    return data?.choices?.[0]?.message?.content?.trim() || '';
  }
  case 'openrouter': {
    url = 'https://openrouter.ai/api/v1/chat/completions';
    body = { model: 'google/gemini-2.0-flash', messages: [{ role: 'system', content: 'Kamu adalah penerjemah bahasa Cina ke Indonesia. Berikan hanya terjemahan.' }, { role: 'user', content: prompt }], temperature: 0.3, max_tokens: 1024 };
    headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}`, 'HTTP-Referer': window.location.href, 'X-Title': 'Local Subtitle Editor' };
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!response.ok) { const err = await response.text(); throw new Error(`OpenRouter API error: ${response.status} - ${err}`); }
    const data = await response.json();
    return data?.choices?.[0]?.message?.content?.trim() || '';
  }
  default: throw new Error('API tidak dikenal');
}
}

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function setStatus(msg, type = 'info') {
statusEl.textContent = msg;
statusEl.className = `text-xs mt-2 status-bar status-${type}`;
if (!msg) statusEl.className = 'text-xs mt-2';
}

// ========== EXPORT SRT ==========
function exportSRT(type) {
if (segments.length === 0) return alert('Tidak ada segmen.');
let srt = ''; let idx = 1;
segments.forEach(seg => {
  const text = type === 'original' ? seg.original : seg.translation;
  if (!text || text.trim() === '') return;
  srt += `${idx}\n${formatTimeSRT(seg.start)} --> ${formatTimeSRT(seg.end)}\n${text.trim()}\n\n`;
  idx++;
});
if (!srt) return alert('Tidak ada teks untuk diekspor.');
const blob = new Blob([srt], {type: 'text/plain;charset=utf-8'});
const a = document.createElement('a');
a.href = URL.createObjectURL(blob);
a.download = `subtitle_${type}.srt`;
a.click();
}

function formatTimeSRT(t) {
const h = Math.floor(t/3600);
const m = Math.floor((t%3600)/60);
const s = Math.floor(t%60);
const ms = Math.floor((t%1)*1000);
return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')},${String(ms).padStart(3,'0')}`;
}

// ========== IMPORT SRT ==========
function importSRT() {
const input = document.createElement('input');
input.type = 'file'; input.accept = '.srt,.txt';
input.onchange = (e) => {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => { parseSRT(ev.target.result); };
  reader.readAsText(file);
};
input.click();
}

function parseSRT(text) {
const blocks = text.trim().split(/\n\s*\n/);
segments = []; segCounter = 0;
blocks.forEach(block => {
  const lines = block.split('\n').filter(l => l.trim());
  if (lines.length < 3) return;
  const timeLine = lines.find(l => l.includes('-->'));
  if (!timeLine) return;
  const times = timeLine.split('-->').map(t => t.trim());
  const start = parseSRTTime(times[0]); const end = parseSRTTime(times[1]);
  const textContent = lines.slice(lines.indexOf(timeLine)+1).join(' ');
  if (!isNaN(start) && !isNaN(end)) addSegment(start, end, textContent, '');
});
renderAll(); autosave();
}

function parseSRTTime(str) {
const parts = str.replace(',', '.').split(':');
if (parts.length === 3) return parseFloat(parts[0])*3600 + parseFloat(parts[1])*60 + parseFloat(parts[2]);
return NaN;
}

// ========== SAVE / LOAD PROJECT ==========
function saveProject() {
try {
  const data = { segments, overlayMode, segCounter };
  localStorage.setItem('subtitleEditorProject', JSON.stringify(data));
  alert('✅ Project tersimpan di localStorage.');
} catch (e) { alert('❌ Gagal menyimpan project: ' + e.message); }
}

function loadProject() {
const raw = localStorage.getItem('subtitleEditorProject');
if (!raw) return alert('Tidak ada project tersimpan.');
try {
  const data = JSON.parse(raw);
  segments = data.segments || [];
  overlayMode = data.overlayMode || 'both';
  segCounter = data.segCounter || 0;
  renderAll(); autosave();
  alert('✅ Project dimuat.');
} catch(e) { alert('❌ Gagal load project: ' + e.message); }
}

// ========== TAB SWITCH ==========
function switchTab(tab) {
document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
document.querySelector(`.tab-btn[data-tab="${tab}"]`).classList.add('active');
document.getElementById('step1Panel').classList.toggle('hidden', tab !== 'step1');
document.getElementById('step2Panel').classList.toggle('hidden', tab !== 'step2');
}

// ========== INIT ==========
(function init() {
const raw = localStorage.getItem('subtitleEditorProject');
if (raw) {
  try {
    const data = JSON.parse(raw);
    segments = data.segments || [];
    overlayMode = data.overlayMode || 'both';
    segCounter = data.segCounter || 0;
    renderAll();
  } catch(e) {}
}
if (segments.length === 0) {
  addSegment(0, 5, '你好，世界', 'Halo dunia');
  addSegment(6, 10, '这是一个测试', 'Ini adalah tes');
  renderAll();
}
updateVideoDuration();

// Restore saved source language
const savedLang = localStorage.getItem('sourceLanguage');
if (savedLang) {
  const langSelect = document.getElementById('sourceLanguageSelect');
  if (langSelect) langSelect.value = savedLang;
}

const savedTranscribeKey = localStorage.getItem('transcribeApiKey');
if (savedTranscribeKey) document.getElementById('transcribeApiKey').value = savedTranscribeKey;
document.getElementById('transcribeApiKey').addEventListener('change', function() { localStorage.setItem('transcribeApiKey', this.value); });
const savedTranslateKey = localStorage.getItem('translateApiKey');
if (savedTranslateKey) document.getElementById('translateApiKey').value = savedTranslateKey;
document.getElementById('translateApiKey').addEventListener('change', function() { localStorage.setItem('translateApiKey', this.value); });
console.log('✅ App loaded with', segments.length, 'segments');
})();