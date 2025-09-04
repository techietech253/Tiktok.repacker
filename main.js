// One-Click TikTok Repacker (Browser-only, FFmpeg.wasm)
// Defensive DOM lookups + diagnostics to avoid null-element errors

let ffmpeg; let ffFetch; let createFF; let inputVideoFile;

const state = {
  ar: '9:16', res: '1080', flipH: false, speed: 1.05, randomize: true,
  brightness: 0, contrast: 1.0, saturation: 1.0, hueAngle: 0.25,
  text: '', textSize: 64, textPos: 'bottom', textColor: '#ffffff', textBg: false,
};

const byId = (id)=>document.getElementById(id);
const setStatus = (msg)=>{ const el = byId('status'); if (el) el.textContent = msg; };
const setProgress = (p)=>{ const el = byId('bar'); if (el) el.style.width = (p*100).toFixed(1)+'%'; };

function loadFFmpegScript(){
  return new Promise((resolve, reject) => {
    if (window.FFmpeg) return resolve();
    
    // Try to use a more compatible version
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/@ffmpeg/ffmpeg@0.11.6/dist/ffmpeg.min.js';
    s.async = true;
    
    s.onload = () => {
      if (window.FFmpeg) {
        resolve();
      } else {
        reject(new Error('FFmpeg global not available after script load'));
      }
    };
    
    s.onerror = () => {
      // Fallback to older version
      const s2 = document.createElement('script');
      s2.src = 'https://unpkg.com/@ffmpeg/ffmpeg@0.10.0/dist/ffmpeg.min.js';
      s2.async = true;
      
      s2.onload = () => {
        if (window.FFmpeg) {
          resolve();
        } else {
          reject(new Error('FFmpeg global not available after fallback load'));
        }
      };
      
      s2.onerror = () => {
        reject(new Error('All FFmpeg CDN sources failed - check internet connection'));
      };
      
      document.head.appendChild(s2);
    };
    
    document.head.appendChild(s);
  });
}

async function ensureFFmpeg(){
  if (ffmpeg) return ffmpeg;
  setStatus('Loading video engine…');
  try {
    await loadFFmpegScript();
    if (!window.FFmpeg) throw new Error('FFmpeg global not found after script load');
    createFF = window.FFmpeg.createFFmpeg; ffFetch = window.FFmpeg.fetchFile;
    // Use compatible core version
    const coreVersion = '0.11.6';
    
    ffmpeg = createFF({ 
      log: true, 
      corePath: `https://unpkg.com/@ffmpeg/core@${coreVersion}/dist/ffmpeg-core.js`,
      wasmPath: `https://unpkg.com/@ffmpeg/core@${coreVersion}/dist/ffmpeg-core.wasm`
    });
    await ffmpeg.load(); 
    setStatus('Ready');
    return ffmpeg;
  } catch (error) {
    setStatus('FFmpeg load failed: ' + error.message);
    throw error;
  }
}

function computeTargetSize(){
  if (state.ar==='9:16') return {w:1080,h:Math.round(1080*16/9)};
  if (state.ar==='1:1') return {w:1080,h:1080};
  return {w:1920,h:1080}; // 16:9
}

function rand(min,max){return Math.random()*(max-min)+min}
function randomizeColour(){
  state.hueAngle = rand(-0.6,0.6);
  state.saturation = rand(0.9,1.15);
  state.contrast = rand(0.95,1.1);
  state.brightness = rand(-0.02,0.02);
  const rv = byId('randValues'); if (rv) rv.textContent = `hue ${state.hueAngle.toFixed(2)}, sat ${state.saturation.toFixed(2)}, con ${state.contrast.toFixed(2)}`;
}

function handleFiles(){
  const inputEl = byId('input');
  inputVideoFile = inputEl && inputEl.files ? inputEl.files[0] : null;
  const originalEl = byId('original');
  if (inputVideoFile && originalEl){ originalEl.src = URL.createObjectURL(inputVideoFile); }
}

function textOverlayCanvas(target){
  const {w,h} = target; const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h; const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,w,h);
  if(!state.text) return canvas;
  const pad = Math.round(h*0.03); const size = state.textSize;
  ctx.font = `bold ${size}px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial`;
  ctx.textBaseline = 'middle'; ctx.fillStyle = state.textColor; let x = w/2, y = h - pad - size;
  if(state.textPos==='top'){ y = pad + size; } if(state.textPos==='middle'){ y = h/2; }
  const text = state.text; const metrics = ctx.measureText(text); const textW = metrics.width;
  if (state.textBg){ ctx.fillStyle = 'rgba(0,0,0,0.45)'; const bgPad = Math.round(size*0.35); const bx = x - textW/2 - bgPad, by = y - size/2 - bgPad/2; ctx.fillRect(bx,by,textW+bgPad*2,size+bgPad); ctx.fillStyle = state.textColor; }
  ctx.textAlign = 'center'; ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = Math.max(4, Math.round(size*0.06)); ctx.lineWidth = Math.max(2, Math.round(size*0.06)); ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
  return canvas;
}

async function process(){
  if(!inputVideoFile){ alert('Please choose a video first.'); return; }
  
  // Ensure FFmpeg is fully loaded and ready
  try {
    await ensureFFmpeg();
    if (!ffmpeg || !ffmpeg.isLoaded()) {
      setStatus('FFmpeg not ready, please wait...');
      await new Promise(resolve => setTimeout(resolve, 1000));
      await ensureFFmpeg();
    }
  } catch (error) {
    setStatus('FFmpeg initialization failed: ' + error.message);
    return;
  }

  state.ar = byId('ar').value; state.res = byId('res').value; state.flipH = byId('flipH').checked;
  state.speed = parseFloat(byId('speed').value); state.randomize = byId('randomize').checked;
  state.text = byId('text').value.trim(); state.textSize = parseInt(byId('textSize').value,10);
  state.textPos = byId('textPos').value; state.textColor = byId('textColor').value; state.textBg = byId('textBg').checked;

  if (state.randomize) randomizeColour();
  const target = computeTargetSize(); setStatus('Preparing files…'); setProgress(0.05);

  ffmpeg.FS('writeFile','input.mp4', await ffFetch(inputVideoFile));

  let hasText = false;
  if (state.text){
    const c = textOverlayCanvas(target);
    const dataUrl = c.toDataURL('image/png');
    const bin = Uint8Array.from(atob(dataUrl.split(',')[1]), c=>c.charCodeAt(0));
    ffmpeg.FS('writeFile','text.png', bin); hasText = true;
  }

  const vfs = [];
  vfs.push('setsar=1'); if (state.flipH) vfs.push('hflip'); vfs.push(`scale=${target.w}:-2`); vfs.push(`crop=${target.w}:${target.h}`);
  vfs.push(`eq=brightness=${state.brightness.toFixed(3)}:contrast=${state.contrast.toFixed(3)}:saturation=${state.saturation.toFixed(3)}`);
  vfs.push(`hue=h=${state.hueAngle.toFixed(3)}`);
  if (Math.abs(state.speed-1)>0.001) vfs.push(`setpts=${(1/state.speed).toFixed(5)}*PTS`);

  let useFilterComplex = false; let filterComplex = '';
  if (hasText){
    useFilterComplex = true; let chain = `[0:v]${vfs.join(',')}[base]`;
    chain += `;[1:v]format=rgba[text];[base][text]overlay=(main_w-overlay_w)/2:${state.textPos==='top'? '20': state.textPos==='middle'? '(main_h-overlay_h)/2' : 'main_h-overlay_h-20'}:shortest=1[outv]`;
    filterComplex = chain;
  }

  const args = ['-i','input.mp4']; if (hasText) args.push('-loop','1','-i','text.png');
  if (useFilterComplex){ args.push('-filter_complex', filterComplex, '-map', '[outv]'); } else { args.push('-vf', vfs.join(',')); }
  if (Math.abs(state.speed-1)>0.001) args.push('-filter:a', `atempo=${Math.min(2,Math.max(0.5,state.speed)).toFixed(3)}`);
  args.push('-map','0:a?');
  args.push('-r','30','-preset','veryfast','-pix_fmt','yuv420p','-c:v','libx264','-c:a','aac','-b:a','192k','output.mp4');

  setStatus('Processing… this runs in your browser'); setProgress(0.12);
  
  // Set up progress tracking
  let progressInterval;
  ffmpeg.setLogger(({ message }) => { 
    if (/time=([0-9:.]+)/.test(message)){ 
      setProgress(Math.min(0.15 + Math.random()*0.8, 0.98)); 
    }
  });

  // Set up timeout to prevent hanging
  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('Processing timeout - try a smaller video')), 300000); // 5 minutes
  });

  try{
    // Race between processing and timeout
    await Promise.race([
      ffmpeg.run(...args),
      timeoutPromise
    ]);
    
    const data = ffmpeg.FS('readFile','output.mp4'); 
    const url = URL.createObjectURL(new Blob([data.buffer],{type:'video/mp4'}));
    const resultEl = byId('result'); if (resultEl) resultEl.src = url;
    const top = byId('downloadTop'); if (top){ top.href = url; top.style.display='inline-flex'; }
    const bot = byId('download'); if (bot){ bot.href = url; bot.style.display='inline-flex'; }
    setProgress(1); setStatus('Done! Download your new video.');
  } catch (e){ 
    console.error(e); 
    setStatus('Processing failed: ' + e.message + '. Try a smaller/shorter video.');
    setProgress(0);
  }
}

// --- Diagnostics / "Test cases" ---
function expect(condition, label){ return `${condition ? '✔' : '✖'} ${label}`; }
async function runDiagnostics(){
  const lines = [];
  lines.push(expect(!!byId('input'),'#input exists'));
  lines.push(expect(!!byId('original'),'#original video exists'));
  lines.push(expect(!!byId('result'),'#result video exists'));
  lines.push(expect(!!byId('go'),'#go (Export) button exists'));
  lines.push(expect(!!byId('downloadTop') && !!byId('download'),'download links exist'));
  lines.push(expect(!byId('input').files.length,'no file selected initially (OK)'));
  try{ await ensureFFmpeg(); lines.push('FFmpeg loaded'); }catch(e){ lines.push('FFmpeg load FAILED: '+e.message); }
  const out = byId('diagOut'); if (out) out.textContent = lines.join('\n');
}

// Wire up events once DOM is ready (script is deferred in index.html)
document.addEventListener('DOMContentLoaded', () => {
  byId('input')?.addEventListener('change', handleFiles);
  byId('randomBtn')?.addEventListener('click', randomizeColour);
  byId('go')?.addEventListener('click', process);
  byId('diag')?.addEventListener('click', runDiagnostics);
  byId('tests')?.addEventListener('click', runDiagnostics);
  randomizeColour();
});
