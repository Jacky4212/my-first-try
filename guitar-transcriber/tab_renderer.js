// Guitar Tab Canvas Renderer
// Renders tab data (bars/notes) onto Canvas elements with chord detection
var _tabTuningNames = ['e','B','G','D','A','E'];

// Chord pattern dictionary: interval set -> chord name
var _CHORD_PATTERNS = [
  {name:'maj',  ints:[0,4,7]},
  {name:'m',    ints:[0,3,7]},
  {name:'dim',  ints:[0,3,6]},
  {name:'aug',  ints:[0,4,8]},
  {name:'sus2', ints:[0,2,7]},
  {name:'sus4', ints:[0,5,7]},
  {name:'7',    ints:[0,4,7,10]},
  {name:'maj7', ints:[0,4,7,11]},
  {name:'m7',   ints:[0,3,7,10]},
  {name:'dim7', ints:[0,3,6,9]},
  {name:'m7b5', ints:[0,3,6,10]},
  {name:'aug7', ints:[0,4,8,10]},
  {name:'6',    ints:[0,4,7,9]},
  {name:'m6',   ints:[0,3,7,9]},
  {name:'9',    ints:[0,4,7,10,2]},
  {name:'m9',   ints:[0,3,7,10,2]},
  {name:'add9', ints:[0,4,7,2]},
  {name:'7sus4',ints:[0,5,7,10]},
];

var _NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

function _notesToChord(notes, capo){
  // notes: array of {string, fret, pitch} (or just pitch values)
  // capo: number of frets (0 = no capo)
  // Returns {name: 'Am', score: 0.8} or null

  if(!notes || notes.length < 2) return null;

  // Collect unique pitch classes
  var pcs = {};
  for(var i = 0; i < notes.length; i++){
    var pitch = typeof notes[i] === 'number' ? notes[i] : notes[i].pitch;
    if(pitch != null) pcs[pitch % 12] = true;
  }
  var pcList = Object.keys(pcs).map(Number);
  if(pcList.length < 2) return null;

  var best = null;
  for(var r = 0; r < 12; r++){
    // Transpose all pitch classes relative to root r
    var rel = {};
    for(var k in pcs) rel[(parseInt(k) - r + 12) % 12] = true;
    var relArr = Object.keys(rel).map(Number);

    // Try each chord pattern
    for(var ci = 0; ci < _CHORD_PATTERNS.length; ci++){
      var pat = _CHORD_PATTERNS[ci];
      var match = 0;
      for(var pi = 0; pi < pat.ints.length; pi++){
        if(rel[pat.ints[pi]]) match++;
      }
      var extra = relArr.length - pat.ints.length;
      var score = match / Math.max(pat.ints.length, relArr.length);
      // Penalty for extra notes not in chord
      if(extra > 0) score -= extra * 0.1;
      if(score > 0.5 && (!best || score > best.score)){
        best = { root: r, type: pat.name, score: score };
      }
    }
  }

  if(!best) return null;

  // Apply capo: shift root down by capo frets
  var displayRoot = (best.root - (capo || 0) + 12) % 12;
  var rootName = _NOTE_NAMES[displayRoot];
  var suffix = best.type === 'maj' ? '' : best.type;
  return rootName + suffix;
}

function detectChords(bars, capo){
  // Detect chord for each bar based on its notes
  capo = capo || 0;
  var chords = [];
  for(var i = 0; i < bars.length; i++){
    var notes = bars[i].notes || [];
    var chord = _notesToChord(notes, capo);
    chords.push({ barIndex: i, chord: chord ? chord : null });
  }

  // Smooth: remove single-bar anomalies (A ? B ? A becomes A ? A ? A)
  for(var i = 1; i < chords.length - 1; i++){
    var prev = chords[i-1].chord;
    var cur = chords[i].chord;
    var next = chords[i+1].chord;
    if(cur && prev && next && cur !== prev && prev === next){
      chords[i].chord = prev;
    }
  }

  // Fill gaps: if a bar has no chord but neighbors share the same chord
  for(var i = 1; i < chords.length - 1; i++){
    if(!chords[i].chord && chords[i-1].chord && chords[i+1].chord){
      if(chords[i-1].chord === chords[i+1].chord){
        chords[i].chord = chords[i-1].chord;
      }
    }
  }

  // Propagate: fill leading nulls with first detected chord
  var firstChord = null;
  for(var i = 0; i < chords.length; i++){
    if(chords[i].chord){ firstChord = chords[i].chord; break; }
  }
  if(firstChord){
    for(var i = 0; i < chords.length; i++){
      if(!chords[i].chord) chords[i].chord = firstChord;
      else break;
    }
  }

  return chords;
}

// Place simultaneous notes on distinct strings, keeping their concert pitches.
function capoTabNotes(notes,capo){
  var tuning=[64,59,55,50,45,40], groups=new Map(), result=[];
  for(var note of notes){
    if(!groups.has(note.beat))groups.set(note.beat,[]);
    groups.get(note.beat).push(note);
  }
  for(var group of groups.values()){
    var used=new Set();
    for(var n of group.slice().sort((a,b)=>a.pitch-b.pitch)){
      var options=tuning.map((open,i)=>({string:i+1,fret:n.pitch-open-capo}))
        .filter(o=>o.fret>=0 && o.fret+capo<=24 && !used.has(o.string))
        .sort((a,b)=>b.string-a.string);
      if(options.length){used.add(options[0].string);result.push({...n,...options[0]});}
    }
  }
  return result;
}
function renderTab(data, capo){
  var bars = data.bars || [];
  var chords = detectChords(bars, capo || 0);
  var wrap = document.getElementById('tscAtRender');
  wrap.innerHTML = '';

  if(!bars.length){
    wrap.innerHTML = '<p>未检测到音符，请尝试更清晰的音频。</p>';
    return;
  }

  if(capo){
    var omitted=0;
    bars=bars.map(function(bar){
      var notes=capoTabNotes(bar.notes||[],capo);
      omitted+=(bar.notes||[]).length-notes.length;
      return {...bar,notes:notes};
    });
    if(omitted){
      var notice=document.createElement('p');
      notice.textContent='当前夹位有 '+omitted+' 个音无法按原音高排入六线谱，试听仍保留原音。';
      wrap.appendChild(notice);
    }
  }
  var barWidth = 250;
  var leftPad = 30;
  var rightPad = 17;
  var stringSpacing = 21;
  var topPad = 48;
  var bottomPad = 20;
  var barHeight = topPad + (5 * stringSpacing) + bottomPad;
  var maxBeat = data.meter || 4;

  // CSS reflows measures without slicing them into fixed rows at the opening width.
  bars.forEach(function(bar,barIdx){
      var measure=document.createElement('button');
      var chordData=chords[barIdx];
      var chord=data.demo && bar.chord ? bar.chord : chordData && chordData.chord;
      measure.className='tab-measure';
      measure.dataset.barIdx=barIdx;
      measure.setAttribute('aria-label','从第 '+(barIdx+1)+' 小节'+(chord?' '+chord:'')+' 开始播放');
      var canvas = document.createElement('canvas');
      var dpr = Math.min(2,Math.max(1.5,window.devicePixelRatio || 1));
      canvas.width = barWidth * dpr;
      canvas.height = barHeight * dpr;
      canvas.setAttribute('aria-hidden','true');

      var ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);

      ctx.fillStyle='#b8b8d0';
      ctx.font='600 13px "Score Latin",sans-serif';
      ctx.textAlign='left';
      ctx.fillText(String(barIdx+1).padStart(2,'0'),14,25);
      if(chord){
        ctx.fillStyle='#ffafd0';
        ctx.font='700 19px "Score Latin",sans-serif';
        ctx.textAlign='center';
        ctx.fillText(chord,barWidth/2,27);
      }

      // Draw 6 strings
      for(var s = 0; s < 6; s++){
        var y = topPad + s * stringSpacing;
        ctx.beginPath();
        ctx.moveTo(leftPad, y);
        ctx.lineTo(barWidth - rightPad, y);
        var isBass = s >= 3;
        ctx.strokeStyle = isBass ? '#b1b3cc' : '#858ba6';
        ctx.lineWidth = isBass ? 1.5 : 1;
        ctx.stroke();
      }

      // String names
      ctx.fillStyle = '#c4c8e0';
      ctx.font = '600 13px "Score Latin",sans-serif';
      ctx.textAlign = 'right';
      for(var s = 0; s < 6; s++){
        ctx.fillText(_tabTuningNames[s], leftPad - 7, topPad + s * stringSpacing + 4);
      }

      // Beat separator lines (dashed)
      var noteArea = barWidth - leftPad - rightPad - 16;
      for(var beat = 1; beat < maxBeat; beat++){
        var bx = leftPad + 10 + noteArea * (beat / maxBeat);
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(bx, topPad - 4);
        ctx.lineTo(bx, topPad + 5 * stringSpacing);
        ctx.strokeStyle = '#8285a4';
        ctx.lineWidth = 0.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw notes with chord-aware layout
      var notes = bar.notes || [];
      // Group notes by (string, beat) for overlap resolution
      var groups = {};
      notes.forEach(function(n){
        var beatKey = Math.round(n.beat * 10) / 10;
        var key = n.string + '_' + beatKey;
        if(!groups[key]) groups[key] = [];
        groups[key].push(n);
      });

      notes.forEach(function(n){
        var bx = leftPad + 10 + noteArea * (Math.min(n.beat, maxBeat - 0.01) / maxBeat);
        var by = topPad + (n.string - 1) * stringSpacing;
        var fret = n.fret;

        // Layout multiple notes at same (string, beat): fan outward
        var beatKey = Math.round(n.beat * 10) / 10;
        var groupKey = n.string + '_' + beatKey;
        var group = groups[groupKey];
        if(group && group.length > 1){
          var idx = group.indexOf(n);
          var total = group.length;
          // Spread from -8px to +8px per note, alternating
          var span = Math.min(total * 8, 20);
          var offset = -span/2 + (idx + 0.5) * (span / total);
          by += offset;
        }

        // Put high-contrast fret numbers directly on each string.
        var radius=fret>9?10:8;
        if(!group || group.length<=3){
          ctx.beginPath();
          ctx.arc(bx,by,radius,0,Math.PI*2);
          ctx.fillStyle=fret===0?'#282d45':'#cbb6f9';
          ctx.fill();
          ctx.fillStyle=fret===0?'#aae3fb':'#201937';
          ctx.font='650 13px "Score Latin",sans-serif';
          ctx.textAlign='center';
          ctx.fillText(String(fret),bx,by+4.5);
        }
      });
      measure.appendChild(canvas);
      wrap.appendChild(measure);
  });
}
