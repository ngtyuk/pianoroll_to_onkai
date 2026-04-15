// ============================================================
// Piano Roll to Onkai
// ============================================================

// --- Constants ---
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const CELL_WIDTH = 30;
const CELL_HEIGHT = 16;
const TOTAL_KEYS = 88;
const RULER_HEIGHT = 24;
const TRACK_COLORS = [
    '#42a5f5', '#66bb6a', '#ffa726', '#ab47bc',
    '#26c6da', '#ec407a', '#ff7043', '#78909c'
];

// --- Frequency Array ---
const frequencies = [0];
for (let i = 1; i <= TOTAL_KEYS; i++) {
    frequencies.push(parseFloat((27.5 * Math.pow(2, (i - 1) / 12)).toFixed(3)));
}

// --- Note Utility Functions ---
function getNoteName(index) {
    if (index === 0) return '---';
    const semi = index - 1;
    const notePos = (9 + semi) % 12;
    const octave = Math.floor((9 + semi) / 12);
    return NOTE_NAMES[notePos] + octave;
}

function getNotePosition(index) {
    return (9 + (index - 1)) % 12;
}

function isBlackKey(index) {
    return [1, 3, 6, 8, 10].includes(getNotePosition(index));
}

// --- State ---
let tracks = [{ name: 'Track 1', notes: [], color: TRACK_COLORS[0] }];
let activeTrackIndex = 0;
let measures = 4;
let bpm = 120;
let isPlaying = false;
let playheadPosition = -1;
let cursorPosition = 0;

// Drawing state
let isDrawing = false;
let isErasing = false;
let drawStartCol = -1;
let drawPitch = -1;
let drawCurrentCol = -1;

// Hover state
let hoverCol = -1;
let hoverPitch = -1;

// Audio state
let audioContext = null;
let scheduledNodes = [];
let playbackStartTime = 0;
let animationFrameId = null;

// --- DOM References ---
let canvas, ctx, gridWrapper, pianoKeysContainer;

function activeTrack() {
    return tracks[activeTrackIndex];
}

// ============================================================
// Initialization
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
    canvas = document.getElementById('grid-canvas');
    ctx = canvas.getContext('2d');
    gridWrapper = document.getElementById('grid-wrapper');
    pianoKeysContainer = document.getElementById('piano-keys');

    buildPianoKeys();
    buildTrackTabs();
    updateCanvasSize();
    setupEventListeners();
    render();

    requestAnimationFrame(() => {
        const c4Row = TOTAL_KEYS - 40;
        const target = c4Row * CELL_HEIGHT + RULER_HEIGHT - gridWrapper.clientHeight / 2;
        gridWrapper.scrollTop = Math.max(0, target);
        pianoKeysContainer.scrollTop = gridWrapper.scrollTop;
    });
});

function buildPianoKeys() {
    const spacer = document.createElement('div');
    spacer.style.height = RULER_HEIGHT + 'px';
    spacer.style.borderBottom = '1px solid #3a3a5a';
    pianoKeysContainer.appendChild(spacer);

    for (let i = TOTAL_KEYS; i >= 1; i--) {
        const key = document.createElement('div');
        key.className = 'piano-key ' + (isBlackKey(i) ? 'black' : 'white');
        if (getNotePosition(i) === 0) key.classList.add('c-note');
        key.textContent = getNoteName(i);
        key.style.height = CELL_HEIGHT + 'px';
        key.style.lineHeight = CELL_HEIGHT + 'px';
        key.dataset.pitch = i;
        key.addEventListener('mousedown', () => previewNote(i));
        pianoKeysContainer.appendChild(key);
    }
}

function updateCanvasSize() {
    const dpr = window.devicePixelRatio || 1;
    const totalCols = measures * 16;
    const logicalW = totalCols * CELL_WIDTH;
    const logicalH = RULER_HEIGHT + TOTAL_KEYS * CELL_HEIGHT;

    canvas.width = logicalW * dpr;
    canvas.height = logicalH * dpr;
    canvas.style.width = logicalW + 'px';
    canvas.style.height = logicalH + 'px';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// ============================================================
// Track Management
// ============================================================
function buildTrackTabs() {
    const container = document.getElementById('track-tabs');
    container.innerHTML = '';

    tracks.forEach((track, idx) => {
        const tab = document.createElement('div');
        tab.className = 'track-tab' + (idx === activeTrackIndex ? ' active' : '');
        tab.style.color = track.color;

        const dot = document.createElement('span');
        dot.className = 'track-dot';
        dot.style.backgroundColor = track.color;

        const name = document.createElement('span');
        name.textContent = track.name;

        tab.appendChild(dot);
        tab.appendChild(name);

        if (tracks.length > 1) {
            const del = document.createElement('span');
            del.className = 'track-delete';
            del.textContent = '\u00d7';
            del.addEventListener('click', (e) => {
                e.stopPropagation();
                removeTrack(idx);
            });
            tab.appendChild(del);
        }

        tab.addEventListener('click', () => selectTrack(idx));
        container.appendChild(tab);
    });
}

function addTrack() {
    if (tracks.length >= TRACK_COLORS.length) return;
    tracks.push({
        name: 'Track ' + (tracks.length + 1),
        notes: [],
        color: TRACK_COLORS[tracks.length]
    });
    activeTrackIndex = tracks.length - 1;
    buildTrackTabs();
    render();
}

function removeTrack(idx) {
    if (tracks.length <= 1) return;
    tracks.splice(idx, 1);
    if (activeTrackIndex >= tracks.length) {
        activeTrackIndex = tracks.length - 1;
    }
    buildTrackTabs();
    render();
}

function selectTrack(idx) {
    activeTrackIndex = idx;
    buildTrackTabs();
    render();
}

// ============================================================
// Event Listeners
// ============================================================
function setupEventListeners() {
    gridWrapper.addEventListener('scroll', () => {
        pianoKeysContainer.scrollTop = gridWrapper.scrollTop;
    });

    canvas.addEventListener('mousedown', handleMouseDown);
    canvas.addEventListener('mousemove', handleCanvasMouseMove);
    canvas.addEventListener('mouseup', handleMouseUp);
    canvas.addEventListener('mouseleave', handleMouseLeave);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    document.getElementById('btn-play').addEventListener('click', play);
    document.getElementById('btn-stop').addEventListener('click', stop);

    document.getElementById('bpm-input').addEventListener('change', (e) => {
        bpm = Math.max(20, Math.min(300, parseInt(e.target.value) || 120));
        e.target.value = bpm;
    });

    document.getElementById('measures-input').addEventListener('change', (e) => {
        measures = Math.max(1, Math.min(64, parseInt(e.target.value) || 4));
        e.target.value = measures;
        cursorPosition = Math.min(cursorPosition, measures * 16 - 1);
        updateCanvasSize();
        render();
    });

    document.getElementById('btn-export').addEventListener('click', exportData);
    document.getElementById('btn-copy').addEventListener('click', copyToClipboard);
    document.getElementById('btn-close-export').addEventListener('click', closeExport);
    document.getElementById('btn-clear').addEventListener('click', clearAll);
    document.getElementById('btn-add-track').addEventListener('click', addTrack);

    document.addEventListener('keydown', handleKeyDown);
}

function handleKeyDown(e) {
    if (e.target.tagName === 'INPUT') return;

    switch (e.code) {
        case 'Space':
            e.preventDefault();
            isPlaying ? stop() : play();
            break;
        case 'ArrowLeft':
            e.preventDefault();
            if (!isPlaying) {
                cursorPosition = Math.max(0, cursorPosition - (e.shiftKey ? 4 : 1));
                scrollToCursor();
                render();
            }
            break;
        case 'ArrowRight':
            e.preventDefault();
            if (!isPlaying) {
                cursorPosition = Math.min(measures * 16 - 1, cursorPosition + (e.shiftKey ? 4 : 1));
                scrollToCursor();
                render();
            }
            break;
    }
}

function scrollToCursor() {
    const px = cursorPosition * CELL_WIDTH;
    const scrollLeft = gridWrapper.scrollLeft;
    const visibleW = gridWrapper.clientWidth;

    if (px < scrollLeft + 30) {
        gridWrapper.scrollLeft = Math.max(0, px - 30);
    } else if (px > scrollLeft + visibleW - 30) {
        gridWrapper.scrollLeft = px - visibleW + 30;
    }
}

// ============================================================
// Mouse Handlers
// ============================================================
function getGridPosition(e) {
    const col = Math.floor(e.offsetX / CELL_WIDTH);
    const row = Math.floor((e.offsetY - RULER_HEIGHT) / CELL_HEIGHT);
    const pitch = TOTAL_KEYS - row;
    return { col, pitch };
}

function findNoteAt(col, pitch) {
    return activeTrack().notes.find(n =>
        n.pitch === pitch && col >= n.start && col < n.start + n.duration
    );
}

function handleMouseDown(e) {
    e.preventDefault();
    const { col, pitch } = getGridPosition(e);

    // Click on ruler → set cursor position
    if (e.offsetY < RULER_HEIGHT) {
        if (col >= 0 && col < measures * 16) {
            if (isPlaying) stop();
            cursorPosition = col;
            render();
        }
        return;
    }

    if (pitch < 1 || pitch > TOTAL_KEYS) return;
    if (col < 0 || col >= measures * 16) return;

    const existing = findNoteAt(col, pitch);

    if (e.button === 2) {
        const anyNote = activeTrack().notes.find(n => col >= n.start && col < n.start + n.duration);
        if (anyNote) {
            activeTrack().notes = activeTrack().notes.filter(n => n !== anyNote);
            isErasing = true;
            render();
        }
        return;
    }

    if (existing) {
        activeTrack().notes = activeTrack().notes.filter(n => n !== existing);
        isErasing = true;
        render();
    } else {
        isDrawing = true;
        drawStartCol = col;
        drawPitch = pitch;
        drawCurrentCol = col;
        render();
    }
}

function handleCanvasMouseMove(e) {
    const { col, pitch } = getGridPosition(e);

    if (col !== hoverCol || pitch !== hoverPitch) {
        hoverCol = col;
        hoverPitch = pitch;
        updateHoverHighlight(pitch);
        updateInfoDisplay(col, pitch);
        if (!isDrawing && !isErasing) render();
    }

    if (isDrawing) {
        drawCurrentCol = Math.max(0, Math.min(measures * 16 - 1, col));
        render();
    } else if (isErasing) {
        const existing = findNoteAt(col, pitch);
        if (existing) {
            activeTrack().notes = activeTrack().notes.filter(n => n !== existing);
            render();
        }
    }
}

function handleMouseUp() {
    if (isDrawing) {
        const startCol = Math.min(drawStartCol, drawCurrentCol);
        const endCol = Math.max(drawStartCol, drawCurrentCol);
        const duration = endCol - startCol + 1;

        // Remove overlapping notes within this track (monophonic per track)
        activeTrack().notes = activeTrack().notes.filter(n => {
            const nEnd = n.start + n.duration;
            return nEnd <= startCol || n.start >= startCol + duration;
        });

        activeTrack().notes.push({ pitch: drawPitch, start: startCol, duration: duration });
        previewNote(drawPitch, 0.2);

        isDrawing = false;
        drawStartCol = -1;
        drawPitch = -1;
        drawCurrentCol = -1;
        render();
    }
    isErasing = false;
}

function handleMouseLeave() {
    hoverCol = -1;
    hoverPitch = -1;
    updateHoverHighlight(-1);
    document.getElementById('info-display').textContent = '';

    if (isDrawing) handleMouseUp();
    isErasing = false;
    render();
}

function updateHoverHighlight(pitch) {
    pianoKeysContainer.querySelectorAll('.piano-key.hover').forEach(k => k.classList.remove('hover'));
    if (pitch >= 1 && pitch <= TOTAL_KEYS) {
        const key = pianoKeysContainer.querySelector(`[data-pitch="${pitch}"]`);
        if (key) key.classList.add('hover');
    }
}

function updateInfoDisplay(col, pitch) {
    const info = document.getElementById('info-display');
    if (pitch >= 1 && pitch <= TOTAL_KEYS && col >= 0 && col < measures * 16) {
        const measure = Math.floor(col / 16) + 1;
        const beat = Math.floor((col % 16) / 4) + 1;
        const sub = (col % 4) + 1;
        info.textContent = `${getNoteName(pitch)} (Index: ${pitch}) | 小節${measure} 拍${beat}.${sub}`;
    } else {
        info.textContent = '';
    }
}

// ============================================================
// Canvas Rendering
// ============================================================
function render() {
    const totalCols = measures * 16;
    ctx.clearRect(0, 0, totalCols * CELL_WIDTH, RULER_HEIGHT + TOTAL_KEYS * CELL_HEIGHT);

    drawGridBackground(totalCols);
    drawGridLines(totalCols);
    drawHoverHighlight();
    drawAllNotes();

    if (isDrawing) drawPreviewNote();

    drawRuler(totalCols);
    drawCursor();
    if (isPlaying && playheadPosition >= 0) drawPlayhead();
}

function drawRuler(totalCols) {
    const w = totalCols * CELL_WIDTH;

    ctx.fillStyle = '#16162a';
    ctx.fillRect(0, 0, w, RULER_HEIGHT);

    for (let col = 0; col < totalCols; col++) {
        const x = col * CELL_WIDTH;
        if (col % 16 === 0) {
            ctx.fillStyle = '#ddd';
            ctx.font = 'bold 11px monospace';
            ctx.fillText(String(col / 16 + 1), x + 4, 16);
        } else if (col % 4 === 0) {
            ctx.fillStyle = '#666';
            ctx.font = '9px monospace';
            ctx.fillText('.', x + CELL_WIDTH / 2 - 2, 16);
        }
    }

    ctx.strokeStyle = '#3a3a5a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, RULER_HEIGHT - 0.5);
    ctx.lineTo(w, RULER_HEIGHT - 0.5);
    ctx.stroke();
}

function drawCursor() {
    const x = cursorPosition * CELL_WIDTH;
    const gridBottom = RULER_HEIGHT + TOTAL_KEYS * CELL_HEIGHT;

    // Dashed line through grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, RULER_HEIGHT);
    ctx.lineTo(x, gridBottom);
    ctx.stroke();
    ctx.setLineDash([]);

    // Triangle marker in ruler
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.beginPath();
    ctx.moveTo(x - 5, 2);
    ctx.lineTo(x + 5, 2);
    ctx.lineTo(x, RULER_HEIGHT - 4);
    ctx.closePath();
    ctx.fill();
}

function drawGridBackground(totalCols) {
    const w = totalCols * CELL_WIDTH;
    for (let i = TOTAL_KEYS; i >= 1; i--) {
        const y = RULER_HEIGHT + (TOTAL_KEYS - i) * CELL_HEIGHT;
        const np = getNotePosition(i);
        if (np === 0) {
            ctx.fillStyle = '#2c2c54';
        } else if (isBlackKey(i)) {
            ctx.fillStyle = '#1c1c36';
        } else {
            ctx.fillStyle = '#252548';
        }
        ctx.fillRect(0, y, w, CELL_HEIGHT);
    }
}

function drawGridLines(totalCols) {
    const h = TOTAL_KEYS * CELL_HEIGHT;

    for (let i = 0; i <= TOTAL_KEYS; i++) {
        const y = RULER_HEIGHT + i * CELL_HEIGHT;
        const pitch = TOTAL_KEYS - i;
        if (pitch >= 1 && getNotePosition(pitch) === 0) {
            ctx.strokeStyle = '#4a4a6a';
            ctx.lineWidth = 1;
        } else {
            ctx.strokeStyle = '#2a2a4a';
            ctx.lineWidth = 0.5;
        }
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(totalCols * CELL_WIDTH, y + 0.5);
        ctx.stroke();
    }

    for (let col = 0; col <= totalCols; col++) {
        const x = col * CELL_WIDTH;
        if (col % 16 === 0) {
            ctx.strokeStyle = '#6a6a8a';
            ctx.lineWidth = 2;
        } else if (col % 4 === 0) {
            ctx.strokeStyle = '#3e3e5e';
            ctx.lineWidth = 1;
        } else {
            ctx.strokeStyle = '#2a2a4a';
            ctx.lineWidth = 0.5;
        }
        ctx.beginPath();
        ctx.moveTo(x, RULER_HEIGHT);
        ctx.lineTo(x, RULER_HEIGHT + h);
        ctx.stroke();
    }
}

function drawHoverHighlight() {
    if (hoverCol < 0 || hoverPitch < 1 || hoverPitch > TOTAL_KEYS) return;
    if (hoverCol >= measures * 16) return;

    const x = hoverCol * CELL_WIDTH;
    const y = RULER_HEIGHT + (TOTAL_KEYS - hoverPitch) * CELL_HEIGHT;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.fillRect(x, y, CELL_WIDTH, CELL_HEIGHT);
}

function drawAllNotes() {
    const totalCols = measures * 16;

    // Inactive tracks first (semi-transparent)
    tracks.forEach((track, idx) => {
        if (idx === activeTrackIndex) return;
        track.notes.forEach(note => {
            if (note.start < totalCols) drawSingleNote(note, track.color, 0.3);
        });
    });

    // Active track on top
    const at = tracks[activeTrackIndex];
    at.notes.forEach(note => {
        if (note.start < totalCols) drawSingleNote(note, at.color, 1.0);
    });
}

function drawSingleNote(note, color, opacity) {
    const x = note.start * CELL_WIDTH;
    const y = RULER_HEIGHT + (TOTAL_KEYS - note.pitch) * CELL_HEIGHT;
    const w = note.duration * CELL_WIDTH;

    ctx.globalAlpha = opacity;

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, w - 2, CELL_HEIGHT - 2, 3);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, w - 2, CELL_HEIGHT - 2, 3);
    ctx.stroke();

    if (w > 40) {
        ctx.fillStyle = '#fff';
        ctx.font = '10px monospace';
        ctx.fillText(getNoteName(note.pitch), x + 4, y + CELL_HEIGHT - 4);
    }

    ctx.globalAlpha = 1.0;
}

function drawPreviewNote() {
    const startCol = Math.min(drawStartCol, drawCurrentCol);
    const endCol = Math.max(drawStartCol, drawCurrentCol);
    const duration = endCol - startCol + 1;

    const x = startCol * CELL_WIDTH;
    const y = RULER_HEIGHT + (TOTAL_KEYS - drawPitch) * CELL_HEIGHT;
    const w = duration * CELL_WIDTH;
    const color = activeTrack().color;

    ctx.globalAlpha = 0.45;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, w - 2, CELL_HEIGHT - 2, 3);
    ctx.fill();

    ctx.globalAlpha = 0.7;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, w - 2, CELL_HEIGHT - 2, 3);
    ctx.stroke();

    ctx.globalAlpha = 1.0;
}

function drawPlayhead() {
    const x = playheadPosition * CELL_WIDTH;
    ctx.strokeStyle = '#ef5350';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, RULER_HEIGHT + TOTAL_KEYS * CELL_HEIGHT);
    ctx.stroke();
}

// ============================================================
// Audio
// ============================================================
function getAudioContext() {
    if (!audioContext || audioContext.state === 'closed') {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }
    return audioContext;
}

function previewNote(pitch, duration) {
    if (pitch < 1 || pitch > TOTAL_KEYS) return;
    duration = duration || 0.15;

    const ac = getAudioContext();
    const osc = ac.createOscillator();
    const gain = ac.createGain();

    osc.type = 'triangle';
    osc.frequency.value = frequencies[pitch];

    gain.gain.setValueAtTime(0.2, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);

    osc.connect(gain);
    gain.connect(ac.destination);

    osc.start();
    osc.stop(ac.currentTime + duration + 0.05);
}

function play() {
    if (isPlaying) stop();

    const ac = getAudioContext();
    const sixteenth = 60 / bpm / 4;
    const totalCols = measures * 16;
    const gainLevel = 0.22 / Math.max(1, Math.sqrt(tracks.length));

    // Collect notes from all tracks
    const allNotes = [];
    tracks.forEach(track => {
        track.notes.forEach(note => {
            if (note.start < totalCols) allNotes.push(note);
        });
    });

    if (allNotes.length === 0) return;

    isPlaying = true;
    playbackStartTime = ac.currentTime;
    scheduledNodes = [];

    allNotes.forEach(note => {
        const noteEnd = note.start + note.duration;
        if (noteEnd <= cursorPosition) return;

        const adjustedStart = Math.max(note.start, cursorPosition);
        const adjustedDuration = note.duration - (adjustedStart - note.start);
        if (adjustedDuration <= 0) return;

        const t0 = playbackStartTime + (adjustedStart - cursorPosition) * sixteenth;
        const dur = adjustedDuration * sixteenth;
        const attack = Math.min(0.01, dur * 0.1);
        const release = Math.min(0.02, dur * 0.2);

        const osc = ac.createOscillator();
        const gain = ac.createGain();

        osc.type = 'triangle';
        osc.frequency.value = frequencies[note.pitch];

        gain.gain.setValueAtTime(0, t0);
        gain.gain.linearRampToValueAtTime(gainLevel, t0 + attack);
        if (dur > attack + release) {
            gain.gain.setValueAtTime(gainLevel, t0 + dur - release);
        }
        gain.gain.linearRampToValueAtTime(0.001, t0 + dur);

        osc.connect(gain);
        gain.connect(ac.destination);

        osc.start(t0);
        osc.stop(t0 + dur + 0.05);

        scheduledNodes.push(osc);
    });

    document.getElementById('btn-play').disabled = true;
    document.getElementById('btn-stop').disabled = false;

    animatePlayhead();
}

function stop() {
    isPlaying = false;
    playheadPosition = -1;

    scheduledNodes.forEach(node => {
        try { node.stop(); } catch (_) { /* already stopped */ }
    });
    scheduledNodes = [];

    if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    document.getElementById('btn-play').disabled = false;
    document.getElementById('btn-stop').disabled = true;

    render();
}

function animatePlayhead() {
    if (!isPlaying) return;

    const sixteenth = 60 / bpm / 4;
    const elapsed = getAudioContext().currentTime - playbackStartTime;
    playheadPosition = cursorPosition + elapsed / sixteenth;

    if (playheadPosition >= measures * 16) {
        stop();
        return;
    }

    const px = playheadPosition * CELL_WIDTH;
    const scrollLeft = gridWrapper.scrollLeft;
    const visibleW = gridWrapper.clientWidth;
    if (px > scrollLeft + visibleW - 60) {
        gridWrapper.scrollLeft = px - 60;
    }

    render();
    animationFrameId = requestAnimationFrame(animatePlayhead);
}

// ============================================================
// Export
// ============================================================
function buildTrackExport(trackNotes) {
    const totalCols = measures * 16;
    const sorted = trackNotes
        .filter(n => n.start < totalCols)
        .sort((a, b) => a.start - b.start);

    const result = [];
    let currentTime = 0;

    sorted.forEach(note => {
        if (note.start > currentTime) {
            result.push([0, note.start - currentTime]);
        }
        result.push([note.pitch, note.duration]);
        currentTime = note.start + note.duration;
    });

    return result;
}

function exportData() {
    let dataStr;

    if (tracks.length === 1) {
        dataStr = JSON.stringify(buildTrackExport(tracks[0].notes));
    } else {
        const obj = {};
        tracks.forEach(track => {
            obj[track.name] = buildTrackExport(track.notes);
        });
        dataStr = JSON.stringify(obj, null, 2);
    }

    document.getElementById('export-data').textContent = dataStr;
    document.getElementById('export-panel').classList.add('visible');
}

function copyToClipboard() {
    const data = document.getElementById('export-data').textContent;
    navigator.clipboard.writeText(data).then(() => {
        const btn = document.getElementById('btn-copy');
        const original = btn.textContent;
        btn.textContent = '\u30b3\u30d4\u30fc\u3057\u307e\u3057\u305f\uff01';
        setTimeout(() => { btn.textContent = original; }, 2000);
    });
}

function closeExport() {
    document.getElementById('export-panel').classList.remove('visible');
}

// ============================================================
// Utility
// ============================================================
function clearAll() {
    const track = activeTrack();
    if (track.notes.length === 0) return;
    if (!confirm(track.name + ' \u306e\u3059\u3079\u3066\u306e\u30ce\u30fc\u30c8\u3092\u524a\u9664\u3057\u307e\u3059\u304b\uff1f')) return;
    track.notes = [];
    render();
}
