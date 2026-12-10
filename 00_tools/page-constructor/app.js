const page = document.querySelector('#page');
const stage = document.querySelector('.stage-wrap');
const inspector = document.querySelector('#inspector');
const codeDialog = document.querySelector('#codeDialog');
const codeOutput = document.querySelector('#codeOutput');
let blocks = [];
let selectedId = null;
let selectedIds = new Set();
let nextId = 1;
let activeCharacter = '';
let copiedBlock = null;
let spacePressed = false;
const CHARACTER_ASSET_API = 'http://127.0.0.1:8768/api/character-image';
let pageMode = false;
const defaultPageStyle = { bodyBackground:'#1f1f1f', bodyImage:'', bodyImageBlur:'0', bodyColor:'#f2f0ec', bodyFont:'system-ui, sans-serif', fontStylesheet:'https://fonts.googleapis.com/css2?family=Audiowide&family=Caesar+Dressing&family=Cutive+Mono&family=Ga+Maamli&family=Noto+Serif:ital,wght@0,100..900;1,100..900&family=Rubik+Glitch&display=swap', pageMinHeight:'1080', fitToScreen:true };
let pageStyle = { ...defaultPageStyle };
let zoomLevel = Math.min(100, Math.max(25, Number(localStorage.getItem('page-constructor-zoom')) || 55));
let history = [];
let historyIndex = -1;
let historyTimer = 0;
let autosaveTimer = 0;
let restoringHistory = false;
let characterVariables = { data:{}, colors:{} };
let sessionReady = false;
const SESSION_KEY = 'page-constructor-session-v1';
const LAST_CHARACTER_KEY = 'page-constructor-last-character';
function saveSession() {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({activeCharacter,blocks,nextId,pageStyle,selectedId,selectedIds:[...selectedIds],pageMode,zoomLevel})); } catch (_error) { /* storage is optional */ }
}
async function restoreSession() {
  try {
    const saved=JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    const remembered=saved?.activeCharacter || localStorage.getItem(LAST_CHARACTER_KEY) || '';
    const select=document.querySelector('#characterSelect');
    if(!saved || !Array.isArray(saved.blocks)) {
      if(remembered && [...select.options].some(option=>option.value===remembered)) { select.value=remembered; await openProject(); }
      return;
    }
    activeCharacter=saved.activeCharacter || ''; blocks=saved.blocks; nextId=Number(saved.nextId) || 1;
    pageStyle={...defaultPageStyle,...(saved.pageStyle || {})}; selectedId=saved.selectedId ?? null; selectedIds=new Set(saved.selectedIds || []); pageMode=Boolean(saved.pageMode);
    if(activeCharacter && [...select.options].some(option=>option.value===activeCharacter)) { select.value=activeCharacter; await loadCharacterVariables(); }
    render(); resetHistory(); updateSaveStatus(activeCharacter ? 'Restored' : 'Draft restored');
  } catch (_error) { /* an invalid draft should never block the editor */ }
  finally { sessionReady=true; saveSession(); }
}
function organiseToolbar() {
  const topbar=document.querySelector('.topbar');
  const brand=topbar.querySelector('.brand');
  const group=(label, className, items)=>{
    const wrapper=document.createElement('div'); wrapper.className=`toolbar-group ${className}`;
    const caption=document.createElement('span'); caption.className='toolbar-label'; caption.textContent=label;
    wrapper.append(caption,...items); return wrapper;
  };
  const layoutSelect=document.querySelector('#layoutSelect');
  const loadLayout=document.querySelector('#loadLayout'); loadLayout.textContent='Open'; loadLayout.title='Open selected reusable layout';
  const saveLayout=document.querySelector('#saveLayout'); saveLayout.textContent='Save copy'; saveLayout.title='Save the canvas as a reusable layout';
  const characterSelect=document.querySelector('#characterSelect');
  const loadProject=document.querySelector('#loadProject'); loadProject.textContent='Open'; loadProject.title='Open this character’s saved Constructor canvas';
  const saveProject=document.querySelector('#saveProject'); saveProject.textContent='Save canvas'; saveProject.title='Save this Constructor canvas only for the selected character';
  const newPage=document.querySelector('#newPage'); newPage.textContent='New canvas';
  const editPage=document.createElement('button'); editPage.id='editPage'; editPage.textContent='Page / Body'; editPage.title='Edit the exported body and canvas';
  const undoButton=document.createElement('button'); undoButton.id='undoAction'; undoButton.textContent='Undo'; undoButton.title='Undo last change (Ctrl+Z)';
  const redoButton=document.createElement('button'); redoButton.id='redoAction'; redoButton.textContent='Redo'; redoButton.title='Redo last change (Ctrl+Y)';
  const heightDown=document.createElement('button'); heightDown.textContent='Height −'; heightDown.title='Reduce canvas height by 200px';
  const heightValue=document.createElement('span'); heightValue.id='canvasHeight'; heightValue.className='zoom-value'; heightValue.textContent=`${pageStyle.pageMinHeight}px`;
  const heightUp=document.createElement('button'); heightUp.textContent='Height +'; heightUp.title='Add 200px to canvas height';
  const changeHeight=delta=>{ pageStyle.pageMinHeight=String(Math.max(1080,Number(pageStyle.pageMinHeight || 1080)+delta)); applyPageStyle(); scheduleChange(); };
  heightDown.onclick=()=>changeHeight(-200); heightUp.onclick=()=>changeHeight(200);
  const zoomLabel=document.createElement('span'); zoomLabel.className='toolbar-label'; zoomLabel.textContent='ZOOM';
  const zoom=document.createElement('input'); zoom.id='zoomControl'; zoom.type='range'; zoom.min='25'; zoom.max='100'; zoom.step='5'; zoom.value=String(zoomLevel); zoom.title='Preview zoom';
  const zoomValue=document.createElement('span'); zoomValue.id='zoomValue'; zoomValue.className='zoom-value'; zoomValue.textContent=`${zoomLevel}%`;
  zoom.oninput=()=>{ zoomLevel=Number(zoom.value); zoomValue.textContent=`${zoomLevel}%`; localStorage.setItem('page-constructor-zoom',String(zoomLevel)); applyPageStyle(); };
  const showCode=document.querySelector('#showCode'); showCode.textContent='View code';
  const download=document.querySelector('#downloadCode'); download.textContent='Download .code';
  const generate=document.querySelector('#generateCharacter'); generate.textContent='Apply to character'; generate.title='Backs up and replaces the selected character’s .code';
  topbar.replaceChildren(
    brand,
    group('LAYOUT', 'layout', [layoutSelect, loadLayout, saveLayout]),
    group('CHARACTER', 'character', [characterSelect, loadProject, saveProject, (()=>{ const status=document.createElement('span'); status.id='saveStatus'; status.className='zoom-value'; status.textContent='Draft'; return status; })()]),
    group('CANVAS', 'canvas', [newPage, editPage, heightDown, heightValue, heightUp, undoButton, redoButton, zoomLabel, zoom, zoomValue]),
    group('EXPORT', 'export', [showCode, download, generate])
  );
  const measure=()=>document.documentElement.style.setProperty('--topbar-height', `${topbar.offsetHeight}px`);
  requestAnimationFrame(measure); window.addEventListener('resize', measure);
}
async function api(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Ошибка Page Constructor');
  return data;
}
function cleanCssText(value) { return String(value || '').trim().replace(/^['"]|['"]$/g, ''); }
async function loadCharacterVariables() {
  if(!activeCharacter) { characterVariables={data:{},colors:{}}; return; }
  characterVariables=await api(`/api/variables?name=${encodeURIComponent(activeCharacter)}`);
}
async function createCharacterVariable(kind, variable, value) {
  if(!activeCharacter) throw new Error('Open a character first.');
  await api('/api/create-variable',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:activeCharacter,kind,variable,value})});
  await loadCharacterVariables();
}
function boundColor(block, property, fallback) {
  const variable=block.colorBindings?.[property];
  return variable ? (characterVariables.colors?.[variable] || fallback) : fallback;
}
function displayedContent(block) {
  return block.dataBinding ? cleanCssText(characterVariables.data?.[block.dataBinding] || block.content) : block.content;
}
function projectState() { return { blocks: JSON.parse(JSON.stringify(blocks)), nextId, pageStyle: { ...pageStyle } }; }
function cloneState(state) { return JSON.parse(JSON.stringify(state)); }
function updateSaveStatus(text) { const status=document.querySelector('#saveStatus'); if(status) status.textContent=text; }
function commitHistory() {
  if(restoringHistory) return;
  const state=projectState(); const serialised=JSON.stringify(state);
  if(historyIndex >= 0 && JSON.stringify(history[historyIndex]) === serialised) return;
  history=history.slice(0, historyIndex + 1); history.push(cloneState(state)); historyIndex=history.length - 1;
  scheduleAutosave();
}
function scheduleChange() {
  if(restoringHistory) return;
  clearTimeout(historyTimer); historyTimer=setTimeout(commitHistory, 350); if(sessionReady) saveSession();
  updateSaveStatus(activeCharacter ? 'Unsaved' : 'Draft');
}
function resetHistory() { clearTimeout(historyTimer); history=[cloneState(projectState())]; historyIndex=0; updateSaveStatus(activeCharacter ? 'Saved' : 'Draft'); }
function scheduleAutosave() {
  if(!activeCharacter) return;
  clearTimeout(autosaveTimer); updateSaveStatus('Saving…');
  autosaveTimer=setTimeout(async()=>{ try { await saveProject(); updateSaveStatus('Saved'); } catch (_error) { updateSaveStatus('Save failed'); } }, 850);
}
function restoreHistory(index) {
  if(index < 0 || index >= history.length) return;
  restoringHistory=true; const state=cloneState(history[index]); blocks=state.blocks || []; nextId=Number(state.nextId) || 1; pageStyle={...defaultPageStyle,...(state.pageStyle || {})}; historyIndex=index; clearSelection(); pageMode=false; render(); restoringHistory=false; scheduleAutosave(); updateSaveStatus(activeCharacter ? 'Unsaved' : 'Draft');
}
function undo() { clearTimeout(historyTimer); commitHistory(); restoreHistory(historyIndex - 1); }
function redo() { clearTimeout(historyTimer); commitHistory(); restoreHistory(historyIndex + 1); }
async function loadCharacterList() {
  const characters = await api('/api/characters');
  const select = document.querySelector('#characterSelect');
  characters.forEach(character => {
    const option = document.createElement('option'); option.value = character.folder;
    option.textContent = `${character.name} — ${character.universe}`; select.append(option);
  });
}
async function loadLayoutList() {
  const layouts=await api('/api/layouts');
  const select=document.querySelector('#layoutSelect');
  select.querySelectorAll('option:not([value=""])').forEach(option=>option.remove());
  layouts.forEach(layout=>{ const option=document.createElement('option'); option.value=layout.id; option.textContent=layout.name; select.append(option); });
}
async function openLayout() {
  const name=document.querySelector('#layoutSelect').value;
  if(!name) throw new Error('Choose a saved layout first.');
  const layout=await api(`/api/layout?name=${encodeURIComponent(name)}`);
  const saved=layout.constructor;
  blocks=Array.isArray(saved?.blocks) ? saved.blocks : [];
  nextId=Number(saved?.nextId) || 1;
  pageStyle={ ...defaultPageStyle, ...(saved?.pageStyle || {}) };
  pageMode=false; clearSelection();
  render();
  resetHistory();
  saveSession();
}
async function saveLayout() {
  const name=prompt('Layout name');
  if(!name) return;
  await api('/api/save-layout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({layoutName:name.trim(),constructor:projectState()})});
  await loadLayoutList();
  document.querySelector('#layoutSelect').value=name.trim();
}
async function openProject() {
  const name = document.querySelector('#characterSelect').value;
  if (!name) throw new Error('Сначала выбери персонажа.');
  const result = await api(`/api/project?name=${encodeURIComponent(name)}`);
  activeCharacter = result.folder;
  localStorage.setItem(LAST_CHARACTER_KEY, activeCharacter);
  await loadCharacterVariables();
  const saved = result.layout.constructor;
  blocks = Array.isArray(saved?.blocks) ? saved.blocks : [];
  nextId = Number(saved?.nextId) || 1;
  pageStyle = { ...defaultPageStyle, ...(saved?.pageStyle || {}) };
  pageMode = false; clearSelection();
  if (!blocks.length) {
    try {
      const imported=await api('/api/import-generated',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:activeCharacter})});
      blocks=Array.isArray(imported.constructor?.blocks) ? imported.constructor.blocks : [];
      nextId=Number(imported.constructor?.nextId) || 1;
      pageStyle={ ...defaultPageStyle, ...(imported.constructor?.pageStyle || {}) };
    } catch (_error) {
      nextId = 1;
    }
  }
  render();
  resetHistory();
  saveSession();
}
async function saveProject() {
  if (!activeCharacter) throw new Error('Сначала открой проект персонажа.');
  await api('/api/save-project', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({name:activeCharacter, constructor:projectState()}) });
}
async function loadCharacterListWithFolders() {
  const characters = await api('/api/characters');
  const select = document.querySelector('#characterSelect');
  select.querySelectorAll('option:not([value=""])').forEach(option => option.remove());
  characters.forEach(character => {
    const option=document.createElement('option'); option.value=character.folder;
    option.textContent=character.folder === character.name
      ? `${character.folder} — ${character.universe}`
      : `${character.folder} [${character.name}] — ${character.universe}`;
    select.append(option);
  });
}
const defaults = {
  heading: { content:'Lorem ipsum', headingLevel:'h1', style:{ padding:'0', background:'transparent', backgroundOpacity:'100', opacity:'100', color:'#000000', borderColor:'#000000', borderWidth:'0', radius:'0', fontSize:'36', width:'100', minHeight:'0' } },
  text: { content:'Lorem ipsum dolor sit amet, consectetur adipiscing elit.', style:{ padding:'0', background:'transparent', backgroundOpacity:'100', opacity:'100', color:'#000000', borderColor:'#000000', borderWidth:'0', radius:'0', fontSize:'16', width:'100', minHeight:'0' } },
  panel: { content:'', style:{ padding:'22', background:'#dedbd4', backgroundOpacity:'100', opacity:'100', color:'#242424', borderColor:'#9b978f', borderWidth:'0', radius:'0', fontSize:'16', width:'100', minHeight:'72' } },
  divider: { content:'', style:{ padding:'0', background:'transparent', color:'#242424', borderColor:'#242424', borderWidth:'0', radius:'0', fontSize:'16', width:'100', minHeight:'0' } },
  image: { content:'', imageUrl:'', style:{ padding:'0', background:'#d8d5ce', backgroundOpacity:'100', opacity:'100', color:'#706d66', borderColor:'#99958e', borderWidth:'0', radius:'0', fontSize:'16', width:'100', minHeight:'180', height:'180' } },
  sticky: { content:'', style:{ padding:'18', background:'#dedbd4', color:'#242424', borderColor:'#9b978f', borderWidth:'0', radius:'0', fontSize:'16', width:'34', minHeight:'240', x:'40', y:'40', z:'2', stickyTop:'20', areaY:'40', areaHeight:'720' } },
  floating: { content:'', style:{ padding:'18', background:'#dedbd4', color:'#242424', borderColor:'#9b978f', borderWidth:'0', radius:'0', fontSize:'16', width:'34', minHeight:'180', x:'40', y:'40', z:'2' } }
};
function createClassicLayout() {
  if (blocks.length && !confirm('Заменить текущую схему новым Classic Layout? Несохранённые изменения исчезнут.')) return;
  const item = (type, content, style = {}, children = []) => ({ id: nextId++, type, content, style: { ...defaults[type].style, ...style }, children });
  const title = item('heading', 'Character name', { fontSize:'52', color:'#d7b97b', background:'transparent', borderWidth:'0', padding:'0' });
  const hero = item('panel', 'Hero banner — assets/banner.png', { minHeight:'280', background:'#353b47', borderColor:'#5d626d' });
  const description = item('panel', '', { background:'#24262b', color:'#edf0f4', borderColor:'#4a4f5b' }, [
    item('text', 'Description — this text will later bind to --description.', { background:'transparent', borderWidth:'0', padding:'0' }),
    item('text', 'Second paragraph — this will later bind to --description-2.', { background:'transparent', borderWidth:'0', padding:'0' }),
    item('image', 'Description images — assets/gallery/', { minHeight:'90', background:'#353b47' })
  ]);
  const appearance = item('panel', '', { background:'#24262b', color:'#edf0f4', borderColor:'#4a4f5b' }, [
    item('image', 'Appearance portrait — assets/portrait.png', { minHeight:'270', background:'#353b47' })
  ]);
  const information = item('panel', '', { background:'#24262b', color:'#edf0f4', borderColor:'#4a4f5b' }, [
    item('text', 'Role · Origin · Personality · Trivia', { background:'transparent', borderWidth:'0', padding:'0' })
  ]);
  const gallery = item('panel', 'Gallery — assets/gallery/gallery.json', { minHeight:'150', background:'#24262b', color:'#edf0f4', borderColor:'#4a4f5b' });
  const playlist = item('panel', '', { background:'#181b22', color:'#edf0f4', borderColor:'#5d626d' }, [
    item('image', 'Playlist icon — assets/icon.png', { minHeight:'210', background:'#353b47' }),
    item('text', '“Quote” — Author', { background:'transparent', borderWidth:'0', padding:'0' }),
    item('text', 'Now playing · Track 01', { background:'transparent', borderWidth:'0', padding:'0' })
  ]);
  blocks = [title, hero, item('heading','Description',{fontSize:'28',color:'#d7b97b',background:'transparent',borderWidth:'0',padding:'0'}), description, item('heading','Appearance',{fontSize:'28',color:'#d7b97b',background:'transparent',borderWidth:'0',padding:'0'}), appearance, item('heading','Information',{fontSize:'28',color:'#d7b97b',background:'transparent',borderWidth:'0',padding:'0'}), information, item('heading','Gallery',{fontSize:'28',color:'#d7b97b',background:'transparent',borderWidth:'0',padding:'0'}), gallery, item('heading','Playlist',{fontSize:'28',color:'#d7b97b',background:'transparent',borderWidth:'0',padding:'0'}), playlist];
  selectedId = title.id;
  render();
}
function findBlock(id, items = blocks) { for (const block of items) { if (block.id === id) return block; const found = findBlock(id, block.children || []); if (found) return found; } return null; }
function selected() { return findBlock(selectedId); }
function allBlockIds(items = blocks, result = []) { items.forEach(block=>{ result.push(block.id); allBlockIds(block.children || [],result); }); return result; }
function selectBlock(id, additive = false) {
  if(additive) selectedIds.add(id); else selectedIds=new Set([id]);
  selectedId=id; pageMode=false;
}
function clearSelection() { selectedIds.clear(); selectedId=null; }
function nextCanvasPosition() {
  const placed=blocks;
  const lowest=placed.reduce((bottom,block)=>Math.max(bottom, Number(block.style?.y || 0) + Number(block.style?.minHeight || 80)), 0);
  return { x:'40', y:String(lowest ? lowest + 24 : 40), z:String(placed.length + 1) };
}
function add(type, dropPosition = null) {
  const source = defaults[type]; const block = { id:nextId++, type, content:source.content, imageUrl:source.imageUrl || '', headingLevel:source.headingLevel || 'h1', style:{...source.style}, children:[] };
  const compactWidth={heading:'42',text:'34',image:'34'}[type]; if(compactWidth) block.style.width=compactWidth;
  const position=dropPosition || nextCanvasPosition();
  const width=page.offsetWidth * Number(block.style.width || 100) / 100;
  block.style.x=String(Math.max(0,Math.min(page.offsetWidth-width,Math.round(Number(position.x || 0)))));
  block.style.y=String(Math.max(0,Math.round(Number(position.y || 0))));
  block.style.z=position.z || String(blocks.length + 1);
  if(type==='sticky') block.style.areaY=position.y;
  blocks.push(block);
  selectBlock(block.id); render();
}
function addTextInside(block) { const source=defaults.text; const child={ id:nextId++, type:'text', content:source.content, style:{...source.style}, children:[] }; block.children ||= []; block.children.push(child); selectedId=child.id; render(); }
function removeBlock(id, items = blocks) {
  const index = items.findIndex(block => block.id === id);
  if (index >= 0) { items.splice(index, 1); return true; }
  return items.some(block => removeBlock(id, block.children || []));
}
function duplicateBlock(source, offset = 20) {
  const copy=JSON.parse(JSON.stringify(source));
  const renew=item=>{
    item.id=nextId++;
    item.style={...(item.style || {})};
    (item.children || []).forEach(renew);
  };
  renew(copy);
  copy.style.x=String(Math.max(0,Number(source.style?.x || 0)+offset));
  copy.style.y=String(Math.max(0,Number(source.style?.y || 0)+offset));
  copy.style.z=String(blocks.length+1);
  return copy;
}
function pasteCopiedBlock() {
  if(!copiedBlock) return false;
  const copy=duplicateBlock(copiedBlock,24);
  blocks.push(copy);
  selectBlock(copy.id);
  render();
  return true;
}
function colourOpacity(value, percentage) { const opacity=Math.max(0,Math.min(100,Number(percentage ?? 100)))/100; const colour=String(value || 'transparent'); if(opacity>=1 || colour==='transparent' || colour.startsWith('var(')) return colour; const hex=colour.match(/^#([\da-f]{6})([\da-f]{2})?$/i); if(!hex) return colour; const raw=hex[1]; const alpha=hex[2] ? parseInt(hex[2],16)/255*opacity : opacity; return `rgba(${parseInt(raw.slice(0,2),16)}, ${parseInt(raw.slice(2,4),16)}, ${parseInt(raw.slice(4,6),16)}, ${alpha})`; }
function loadGoogleFont(fontStack) {
  const family=String(fontStack || '').split(',')[0].trim().replace(/^['"]|['"]$/g,'');
  if(!family || /^(system-ui|sans-serif|serif|monospace|cursive|fantasy)$/i.test(family) || !/^[\w -]+$/.test(family)) return;
  const id=`google-font-${family.toLowerCase().replace(/[^\w]+/g,'-')}`;
  if(document.getElementById(id)) return;
  const link=document.createElement('link');
  link.id=id; link.rel='stylesheet';
  const encoded=encodeURIComponent(family).replace(/%20/g,'+');
  link.href=`https://fonts.googleapis.com/css2?family=${encoded}&display=swap`;
  // Some display fonts (such as UnifrakturCook) only ship as weight 700.
  // Google rejects the unweighted request, so retry with that available weight.
  link.onerror=()=>{
    if(link.dataset.weightRetry) return;
    link.dataset.weightRetry='true';
    link.href=`https://fonts.googleapis.com/css2?family=${encoded}:wght@700&display=swap`;
  };
  document.head.append(link);
}
function applyStyle(el, block) { const s=block.style; el.style.padding=`${s.padding}px`; el.style.background=colourOpacity(boundColor(block,'background',s.background),s.backgroundOpacity); el.style.opacity=String(Math.max(0,Math.min(100,Number(s.opacity ?? 100)))/100); el.style.color=boundColor(block,'color',s.color); el.style.border=`${s.borderWidth}px solid ${boundColor(block,'borderColor',s.borderColor)}`; el.style.borderRadius=`${s.radius}px`; el.style.fontSize=`${s.fontSize}px`; el.style.fontFamily=s.fontFamily || 'system-ui, sans-serif'; loadGoogleFont(s.fontFamily); el.style.textAlign=s.textAlign || 'left'; el.style.width=`${s.width ?? 100}%`; el.style.minHeight=`${s.minHeight || 0}px`; el.style.height=(block.type==='image' || s.height !== undefined) ? `${s.height || s.minHeight || 5}px` : ''; el.style.position='absolute'; el.style.left=`${s.x || 0}px`; el.style.top=`${s.y || 0}px`; el.style.zIndex=s.z || '1'; }
function previewImageUrl(value) {
  // Local character assets need to go through the constructor server: the editor
  // itself lives in another folder, so a browser cannot resolve these paths directly.
  const match = String(value || '').trim().match(/(?:^|[\\/])(icon|portrait|banner)\.png(?:[?#].*)?$/i)
    || String(value || '').trim().match(/^(icon|portrait|banner)\.png(?:[?#].*)?$/i);
  return match && activeCharacter
    ? `${CHARACTER_ASSET_API}?name=${encodeURIComponent(activeCharacter)}&kind=${encodeURIComponent(match[1].toLowerCase())}`
    : value;
}
function canvasScale() { return (page.getBoundingClientRect().width / page.offsetWidth) || (zoomLevel / 100); }
function logicalWidth(block) { return page.offsetWidth * Math.max(.1,Number(block.style?.width ?? 100)) / 100; }
function logicalHeight(block) { const element=page.querySelector(`.design-block[data-id="${block.id}"]`); return Math.max(Number(block.style?.height || block.style?.minHeight || 0),(element?.getBoundingClientRect().height || 0) / canvasScale()); }
function selectionBounds() {
  const items=[...selectedIds].map(id=>findBlock(id)).filter(Boolean);
  if(items.length<2) return null;
  const left=Math.min(...items.map(item=>Number(item.style?.x || 0)));
  const top=Math.min(...items.map(item=>Number(item.style?.y || 0)));
  const right=Math.max(...items.map(item=>Number(item.style?.x || 0)+logicalWidth(item)));
  const bottom=Math.max(...items.map(item=>Number(item.style?.y || 0)+logicalHeight(item)));
  return {items,left,top,right,bottom,width:Math.max(1,right-left),height:Math.max(1,bottom-top)};
}
function renderSelectionGroup() {
  const bounds=selectionBounds(); if(!bounds) return;
  const group=document.createElement('div'); group.className='selection-group';
  group.style.left=`${bounds.left}px`; group.style.top=`${bounds.top}px`; group.style.width=`${bounds.width}px`; group.style.height=`${bounds.height}px`;
  ['top-left','top-right','bottom-left','bottom-right'].forEach(corner=>{
    const handle=document.createElement('span'); handle.className=`resize-handle ${corner}`; handle.title='Resize selected objects together';
    handle.onpointerdown=event=>{
      event.preventDefault(); event.stopPropagation(); handle.setPointerCapture?.(event.pointerId);
      const startX=event.clientX, startY=event.clientY, scale=canvasScale();
      const original=bounds.items.map(item=>({item,x:Number(item.style?.x || 0),y:Number(item.style?.y || 0),w:logicalWidth(item),h:logicalHeight(item)}));
      const fromLeft=corner.includes('left'), fromTop=corner.includes('top');
      const resize=move=>{
        const dx=(move.clientX-startX)/scale, dy=(move.clientY-startY)/scale;
        let left=fromLeft ? bounds.left+dx : bounds.left;
        let top=fromTop ? bounds.top+dy : bounds.top;
        let width=fromLeft ? bounds.width-dx : bounds.width+dx;
        let height=fromTop ? bounds.height-dy : bounds.height+dy;
        if(move.shiftKey) { const ratio=bounds.width/Math.max(1,bounds.height); if(Math.abs(dx/bounds.width)>=Math.abs(dy/bounds.height)) height=width/ratio; else width=height*ratio; }
        if(width<2) { left=fromLeft ? bounds.right-2 : left; width=2; }
        if(height<2) { top=fromTop ? bounds.bottom-2 : top; height=2; }
        const scaleX=width/bounds.width, scaleY=height/bounds.height;
        original.forEach(({item,x,y,w,h})=>{ if(item.locked) return; item.style.x=String(Math.round(left+(x-bounds.left)*scaleX)); item.style.y=String(Math.round(top+(y-bounds.top)*scaleY)); item.style.width=String(Math.max(.1,Number((w*scaleX/page.offsetWidth*100).toFixed(2)))); item.style.height=String(Math.max(2,Math.round(h*scaleY))); item.style.minHeight=item.style.height; const preview=page.querySelector(`.design-block[data-id="${item.id}"]`); if(preview) applyStyle(preview,item); });
        group.style.left=`${left}px`; group.style.top=`${top}px`; group.style.width=`${width}px`; group.style.height=`${height}px`;
      };
      const stop=()=>{ window.removeEventListener('pointermove',resize); render(); };
      window.addEventListener('pointermove',resize); window.addEventListener('pointerup',stop,{once:true});
    };
    group.append(handle);
  });
  page.append(group);
}
function clearSnapGuides() { page.querySelectorAll('.snap-guide').forEach(guide=>guide.remove()); }
function showSnapGuides(vertical, horizontal) { clearSnapGuides(); if(vertical !== null) { const guide=document.createElement('span'); guide.className='snap-guide vertical'; guide.style.left=`${vertical}px`; page.append(guide); } if(horizontal !== null) { const guide=document.createElement('span'); guide.className='snap-guide horizontal'; guide.style.top=`${horizontal}px`; page.append(guide); } }
function nearestSnap(value, candidates, threshold=10) { let match=null; candidates.forEach(candidate=>{ const distance=Math.abs(candidate-value); if(distance<=threshold && (!match || distance<match.distance)) match={value:candidate,distance}; }); return match; }
function snapPosition(primary, rawX, rawY, movingIds) {
  const width=logicalWidth(primary), height=logicalHeight(primary), gap=24;
  const others=blocks.filter(item=>!movingIds.has(item.id)); const xCandidates=[], yCandidates=[];
  others.forEach(other=>{ const ox=Number(other.style?.x || 0), oy=Number(other.style?.y || 0), ow=logicalWidth(other), oh=logicalHeight(other); xCandidates.push(ox,ox+ow/2,ox+ow,ox-gap,ox+ow+gap); yCandidates.push(oy,oy+oh/2,oy+oh,oy-gap,oy+oh+gap); });
  let bestX=null, bestY=null;
  [rawX,rawX+width/2,rawX+width].forEach(anchor=>{ const found=nearestSnap(anchor,xCandidates); if(found && (!bestX || found.distance<bestX.distance)) bestX={distance:found.distance,delta:found.value-anchor,guide:found.value}; });
  [rawY,rawY+height/2,rawY+height].forEach(anchor=>{ const found=nearestSnap(anchor,yCandidates); if(found && (!bestY || found.distance<bestY.distance)) bestY={distance:found.distance,delta:found.value-anchor,guide:found.value}; });
  return {x:rawX+(bestX?.delta || 0),y:rawY+(bestY?.delta || 0),vertical:bestX?.guide ?? null,horizontal:bestY?.guide ?? null};
}
function beginBlockDrag(event, block, el, allowAltDuplicate = true) {
  if(event.target.classList.contains('resize-handle')) return;
  if(block.locked) return;
  if(allowAltDuplicate && event.altKey) {
    event.preventDefault(); event.stopPropagation();
    const copy=duplicateBlock(block,20);
    blocks.push(copy); selectBlock(copy.id); render();
    const copyEl=page.querySelector(`.design-block[data-id="${copy.id}"]`);
    if(copyEl) beginBlockDrag(event,copy,copyEl,false);
    return;
  }
  if(event.shiftKey) selectBlock(block.id,true); else if(!selectedIds.has(block.id)) selectBlock(block.id);
  event.preventDefault(); event.stopPropagation(); el.setPointerCapture?.(event.pointerId);
  const startX=event.clientX, startY=event.clientY, scale=canvasScale();
  const origins=[...selectedIds].map(id=>{ const item=findBlock(id); return item ? {item,x:Number(item.style.x||0),y:Number(item.style.y||0)} : null; }).filter(Boolean);
  const primary=origins.find(origin=>origin.item.id===block.id) || origins[0]; const movingIds=new Set(origins.map(origin=>origin.item.id));
  const move=point=>{ let rawX=primary.x+(point.clientX-startX)/scale, rawY=primary.y+(point.clientY-startY)/scale; if(point.shiftKey) { const dx=rawX-primary.x, dy=rawY-primary.y; if(Math.abs(dx)>=Math.abs(dy)) rawY=primary.y; else rawX=primary.x; } const snapped=snapPosition(primary.item,rawX,rawY,movingIds); const deltaX=snapped.x-primary.x, deltaY=snapped.y-primary.y; origins.forEach(({item,x,y})=>{ const width=logicalWidth(item),height=logicalHeight(item); item.style.x=String(Math.min(Math.max(0,page.offsetWidth-width),Math.max(0,Math.round(x+deltaX)))); item.style.y=String(Math.min(Math.max(0,page.scrollHeight-height),Math.max(0,Math.round(y+deltaY)))); const target=page.querySelector(`.design-block[data-id="${item.id}"]`); if(target) { target.style.left=`${item.style.x}px`; target.style.top=`${item.style.y}px`; } }); showSnapGuides(snapped.vertical,snapped.horizontal); };
  const stop=()=>{ el.releasePointerCapture?.(event.pointerId); window.removeEventListener('pointermove',move); clearSnapGuides(); render(); };
  window.addEventListener('pointermove',move,{passive:true}); window.addEventListener('pointerup',stop,{once:true});
}
function publicBlockType(type) { return type==='floating' ? 'panel' : type; }
function renderBlock(block, parent, nested = false) {
  const el=document.createElement(block.type === 'heading' ? (block.headingLevel || 'h1') : 'div');
  el.className=`design-block design-${publicBlockType(block.type)}${selectedIds.has(block.id)?' selected':''}${block.locked?' locked':''}`;
  el.dataset.type=publicBlockType(block.type); el.draggable=false;
  el.onclick=event=>{ event.stopPropagation(); if(event.shiftKey) selectBlock(block.id,true); else if(!selectedIds.has(block.id)) selectBlock(block.id); render(); };
  applyStyle(el,block); el.onpointerdown=event=>beginBlockDrag(event,block,el); if(block.type==='divider') el.innerHTML='<div class="design-divider"></div>'; else if(['heading','text'].includes(block.type)) el.textContent=displayedContent(block);
  if (block.type === 'image' && block.imageUrl) {
    const image=document.createElement('img'); image.src=previewImageUrl(block.imageUrl); image.alt=''; image.draggable=false;
    image.style.objectPosition=`${block.imagePositionX ?? 50}% ${block.imagePositionY ?? 50}%`;
    const blur=Math.max(0,Number(block.imageBlur || 0)); if(blur) { image.style.filter=`blur(${blur}px)`; image.style.transform=`scale(${1 + Math.min(.2,blur / 100)})`; }
    el.replaceChildren(image);
  }
  if (['heading','text'].includes(block.type) && !block.locked) {
    el.ondblclick=event=>{
      event.stopPropagation(); el.contentEditable='true'; el.focus();
      const selection=window.getSelection(); selection?.selectAllChildren(el); selection?.collapseToEnd();
    };
    el.oninput=()=>{ if (el.isContentEditable) block.content=el.textContent; };
    el.onblur=()=>{ if (el.isContentEditable) { el.contentEditable='false'; block.content=el.textContent; renderInspector(); } };
  }
  if (block.id === selectedId && selectedIds.size === 1 && block.type !== 'divider' && !block.locked) {
    ['top-left','top-right','bottom-left','bottom-right'].forEach(corner=>{
      const handle=document.createElement('span'); handle.className=`resize-handle ${corner}`; handle.title='Drag to resize';
      handle.onpointerdown=event=>{
        event.preventDefault(); event.stopPropagation(); handle.setPointerCapture(event.pointerId);
        const startX=event.clientX, startY=event.clientY, scale=canvasScale();
        const startLeft=Number(block.style.x || 0), startTop=Number(block.style.y || 0);
        // Tiny decorative details can be 2 × 2 px; resize handles remain larger.
        const startWidth=logicalWidth(block), startHeight=logicalHeight(block), minWidth=2, minHeight=2;
        const resize=move=>{
          const dx=(move.clientX-startX)/scale, dy=(move.clientY-startY)/scale;
          const fromLeft=corner.includes('left'), fromTop=corner.includes('top');
          let width=Math.max(minWidth,Math.min(page.offsetWidth,fromLeft ? startWidth-dx : startWidth+dx));
          let height=Math.max(minHeight,fromTop ? startHeight-dy : startHeight+dy);
          if(move.shiftKey) { const ratio=startWidth/Math.max(1,startHeight); if(Math.abs(dx/startWidth)>=Math.abs(dy/startHeight)) height=width/ratio; else width=height*ratio; }
          let left=Math.max(0,fromLeft ? startLeft+startWidth-width : startLeft);
          let top=Math.max(0,fromTop ? startTop+startHeight-height : startTop);
          const otherBlocks=blocks.filter(item=>item.id!==block.id);
          const xTargets=[0,page.offsetWidth], yTargets=[0,page.scrollHeight];
          otherBlocks.forEach(item=>{ const x=Number(item.style?.x || 0), y=Number(item.style?.y || 0), w=logicalWidth(item), h=logicalHeight(item); xTargets.push(x,x+w,x+w/2); yTargets.push(y,y+h,y+h/2); });
          const rawX=fromLeft ? left : left+width, rawY=fromTop ? top : top+height;
          const snappedX=nearestSnap(rawX,xTargets), snappedY=nearestSnap(rawY,yTargets);
          if(snappedX) { if(fromLeft) { width=Math.max(minWidth,startLeft+startWidth-snappedX.value); left=startLeft+startWidth-width; } else width=Math.max(minWidth,snappedX.value-startLeft); }
          if(snappedY) { if(fromTop) { height=Math.max(minHeight,startTop+startHeight-snappedY.value); top=startTop+startHeight-height; } else height=Math.max(minHeight,snappedY.value-startTop); }
          block.style.width=String(Math.max(.1,Number((width/page.offsetWidth*100).toFixed(2)))); block.style.minHeight=String(Math.round(height)); block.style.height=String(Math.round(height)); block.style.x=String(Math.round(left)); block.style.y=String(Math.round(top));
          applyStyle(el,block);
          showSnapGuides(snappedX?.value ?? null,snappedY?.value ?? null);
        };
        const stop=()=>{ window.removeEventListener('pointermove',resize); window.removeEventListener('pointerup',stop); clearSnapGuides(); render(); };
        window.addEventListener('pointermove',resize); window.addEventListener('pointerup',stop,{once:true});
      };
      el.append(handle);
    });
  }
  if(block.type==='sticky') {
    const area=document.createElement('div'); area.className='sticky-area';
    // The sticky range is deliberately locked to its panel horizontally.
    // Only its vertical span can be adjusted.
    area.style.left=`${block.style.x || 0}px`; area.style.top=`${block.style.areaY ?? block.style.y ?? 0}px`;
    area.style.width=`${block.style.width || 100}%`; area.style.minHeight=`${block.style.areaHeight || 720}px`;
    if(block.id===selectedId && selectedIds.size===1) {
      area.classList.add('editable');
      area.style.zIndex=String(Math.max(0, Number(block.style.z || 1) - 1));
      const canvasScale=()=> (page.getBoundingClientRect().width / page.offsetWidth) || (zoomLevel / 100);
      area.onpointerdown=event=>{
        if(event.target.classList.contains('sticky-area-handle')) return;
        event.preventDefault(); event.stopPropagation();
        const startY=event.clientY;
        const originY=Number(block.style.areaY ?? block.style.y ?? 0);
        const move=point=>{
          const scale=canvasScale();
          block.style.areaY=String(Math.round(originY+(point.clientY-startY)/scale));
          area.style.top=`${block.style.areaY}px`;
        };
        const stop=()=>{ window.removeEventListener('pointermove',move); render(); };
        window.addEventListener('pointermove',move);
        window.addEventListener('pointerup',stop,{once:true});
      };
      const areaHandle=document.createElement('span');
      areaHandle.className='sticky-area-handle'; areaHandle.title='Resize sticky area';
      areaHandle.onpointerdown=event=>{
        event.preventDefault(); event.stopPropagation();
        const startY=event.clientY;
        const startHeight=area.offsetHeight;
        const resize=point=>{
          const scale=canvasScale();
          const heightPx=Math.max(80,startHeight+(point.clientY-startY)/scale);
          block.style.areaHeight=String(Math.round(heightPx));
          area.style.minHeight=`${block.style.areaHeight}px`;
        };
        const stop=()=>{ window.removeEventListener('pointermove',resize); render(); };
        window.addEventListener('pointermove',resize);
        window.addEventListener('pointerup',stop,{once:true});
      };
      area.append(areaHandle);
    }
    parent.append(area);
  }
  el.dataset.id=block.id; parent.append(el); (block.children || []).forEach(child => renderBlock(child, el, true));
}
function addPositionControls(block) {
  const controls=document.createElement('div'); controls.className='two';
  controls.innerHTML=`${field('X','x',block.style.x || 0,'number')}${field('Y','y',block.style.y || 0,'number')}${field('Layer','z',block.style.z || 2,'number')}`;
  controls.querySelectorAll('[data-key]').forEach(input=>input.oninput=()=>{ block.style[input.dataset.key]=input.value; render(); });
  inspector.querySelector('#deleteBlock').before(controls);
}
function addImageControls(block) {
  const first=inspector.querySelector('h2');
  const label=document.createElement('label'); label.textContent='Image URL';
  const input=document.createElement('input'); input.type='url'; input.placeholder='https://…'; input.value=block.imageUrl || '';
  input.oninput=()=>{ block.imageUrl=input.value.trim(); render(); };
  label.append(input); first.after(label);
  let last=label;
  if(activeCharacter) {
    const assets=document.createElement('div'); assets.className='color-actions';
    ['icon','portrait','banner'].forEach(kind=>{ const button=document.createElement('button'); button.type='button'; button.textContent=`Use ${kind}`; button.onclick=()=>{ block.imageUrl=`../assets/${kind}.png`; render(); }; assets.append(button); });
    last.after(assets); last=assets;
  }
  const blurLabel=document.createElement('label'); blurLabel.textContent='Image blur (px)';
  const blur=document.createElement('input'); blur.type='number'; blur.min='0'; blur.max='100'; blur.step='0.5'; blur.value=block.imageBlur || 0;
  blur.oninput=()=>{ block.imageBlur=blur.value; const image=page.querySelector('.selected img'); if(image) { const amount=Math.max(0,Number(block.imageBlur || 0)); image.style.filter=amount ? `blur(${amount}px)` : ''; image.style.transform=amount ? `scale(${1 + Math.min(.2,amount / 100)})` : ''; } scheduleChange(); };
  blur.onchange=()=>render(); blurLabel.append(blur); last.after(blurLabel);
  const crop=document.createElement('div'); crop.className='two';
  const cropControl=(axis,labelText,value)=>{
    const label=document.createElement('label'); label.textContent=labelText;
    const row=document.createElement('div'); row.className='range-control';
    const input=document.createElement('input'); input.type='range'; input.min='0'; input.max='100'; input.step='1'; input.value=value;
    const output=document.createElement('output'); output.textContent=`${value}%`;
    input.oninput=()=>{ block[axis]=input.value; output.textContent=`${input.value}%`; const image=page.querySelector('.selected img'); if(image) image.style.objectPosition=`${block.imagePositionX ?? 50}% ${block.imagePositionY ?? 50}%`; scheduleChange(); };
    row.append(input,output); label.append(row); return label;
  };
  crop.append(cropControl('imagePositionX','Image crop X',block.imagePositionX ?? 50),cropControl('imagePositionY','Image crop Y',block.imagePositionY ?? 50));
  blurLabel.after(crop);
}
function addHeadingControls(block) {
  const label=document.createElement('label'); label.textContent='Heading level';
  const select=document.createElement('select');
  ['h1','h2','h3','h4','h5','h6'].forEach(level=>{ const option=document.createElement('option'); option.value=level; option.textContent=level.toUpperCase(); option.selected=(block.headingLevel || 'h1')===level; select.append(option); });
  select.onchange=()=>{ block.headingLevel=select.value; render(); };
  label.append(select); inspector.querySelector('#deleteBlock').before(label);
}
function addBindingsControls(block) {
  if(!activeCharacter) return;
  const anchor=inspector.querySelector('#variablesAnchor'); if(!anchor) return;
  const container=document.createElement('section'); container.className='variable-controls'; anchor.after(container);
  const section=document.createElement('div'); section.className='style-section'; section.textContent='CHARACTER VARIABLES'; container.append(section);
  const help=document.createElement('p'); help.className='hint'; help.textContent='Link content and colours to character-data.css or character-colors.css.'; container.append(help);
  const addSelect=(labelText, variables, value, change)=>{
    const label=document.createElement('label'); label.textContent=labelText;
    const select=document.createElement('select');
    const empty=document.createElement('option'); empty.value=''; empty.textContent='Use local value'; select.append(empty);
    Object.keys(variables).sort().forEach(variable=>{ const option=document.createElement('option'); option.value=variable; option.textContent=`${variable} — ${cleanCssText(variables[variable]).slice(0,42)}`; select.append(option); });
    const swatch=document.createElement('span'); swatch.className='variable-swatch';
    const paint=()=>{ swatch.style.background=select.value ? (variables[select.value] || 'transparent') : 'transparent'; };
    select.value=value || ''; paint(); select.onchange=()=>{ paint(); change(select.value); }; label.append(select,swatch); container.append(label); return select;
  };
  if(['heading','text'].includes(block.type)) {
    const mode=document.createElement('label'); mode.textContent='Content source';
    const toggle=document.createElement('input'); toggle.type='checkbox'; toggle.checked=Boolean(block.dataBinding);
    mode.append(document.createTextNode(' Use character-data variable'),toggle); container.append(mode);
    const variableSelect=addSelect('Character-data variable', characterVariables.data || {}, block.dataBinding, value=>{ if(toggle.checked) { block.dataBinding=value; render(); } });
    variableSelect.disabled=!toggle.checked;
    toggle.onchange=()=>{ if(toggle.checked) { const available=Object.keys(characterVariables.data || {}); block.dataBinding=variableSelect.value || available[0] || ''; } else block.dataBinding=''; render(); };
    const button=document.createElement('button'); button.className='action'; button.textContent='Create text variable';
    button.onclick=async()=>{ const raw=prompt('Variable name, for example: description-short'); if(!raw) return; const variable=raw.startsWith('--') ? raw : `--${raw}`; try { await createCharacterVariable('data',variable,`"${String(block.content || '').replaceAll('\\','\\\\').replaceAll('"','\\"')}"`); block.dataBinding=variable; render(); } catch(error) { alert(error.message); } };
    container.append(button);
  }
  const colours=[['background','Background colour'],['color','Text colour'],['borderColor','Border colour']];
  colours.forEach(([property,label])=>addSelect(`${label} from character-colors.css`, characterVariables.colors || {}, block.colorBindings?.[property], value=>{ block.colorBindings ||= {}; block.colorBindings[property]=value; render(); }));
  const colorButton=document.createElement('button'); colorButton.className='action'; colorButton.textContent='Create colour variable';
  colorButton.onclick=async()=>{ const raw=prompt('Colour variable name, for example: accent-soft'); if(!raw) return; const variable=raw.startsWith('--') ? raw : `--${raw}`; const property=prompt('Which property? background, text, or border', 'background'); const map={background:'background',text:'color',border:'borderColor'}; const target=map[String(property || '').toLowerCase()]; if(!target) return; try { await createCharacterVariable('colors',variable,block.style[target] || '#ffffff'); block.colorBindings ||= {}; block.colorBindings[target]=variable; render(); } catch(error) { alert(error.message); } };
  container.append(colorButton);
}
function promoteFloatingBlocks() {
  const floating=[];
  const visit=items=>{
    for(let index=items.length-1;index>=0;index--){
      const block=items[index];
      if(block.type==='panel' && block.style?.x !== undefined) block.type='floating';
      if(block.type==='floating' && items!==blocks){ items.splice(index,1); floating.unshift(block); continue; }
      visit(block.children || []);
    }
  };
  visit(blocks); if(floating.length) blocks.push(...floating);
}
function prepareCanvasBlocks() { blocks.forEach((block,index)=>{ block.style ||= {}; block.style.x ??= '40'; block.style.y ??= String(40 + index * 120); block.style.z ??= String(index + 1); block.style.opacity ??= '100'; block.style.backgroundOpacity ??= '100'; if(block.type==='image') { block.style.height ??= block.style.minHeight || '180'; block.imagePositionX ??= '50'; block.imagePositionY ??= '50'; block.imageOpacity ??= '100'; if(!block.imageUrl && (!block.style.background || block.style.background==='transparent')) { block.style.background='#d8d5ce'; block.style.backgroundOpacity='100'; } } }); }
function applyPageStyle() {
  const stage=document.querySelector('.stage-wrap');
  if(pageStyle.fontStylesheet) pageStyle.fontStylesheet=pageStyle.fontStylesheet.replaceAll('Gaa+Maamli','Ga+Maamli');
  if(pageStyle.fontStylesheet?.includes('fonts.googleapis.com') && !pageStyle.fontStylesheet.includes('Ga+Maamli')) pageStyle.fontStylesheet=pageStyle.fontStylesheet.replace('&display=', '&family=Ga+Maamli&display=');
  let layer=stage.querySelector('.body-background-layer');
  if(!layer) { layer=document.createElement('div'); layer.className='body-background-layer'; stage.prepend(layer); }
  stage.style.background=pageStyle.bodyBackground;
  let fontLink=document.querySelector('#constructor-font-stylesheet');
  if(pageStyle.fontStylesheet) { if(!fontLink) { fontLink=document.createElement('link'); fontLink.id='constructor-font-stylesheet'; fontLink.rel='stylesheet'; document.head.append(fontLink); } if(fontLink.href!==pageStyle.fontStylesheet) fontLink.href=pageStyle.fontStylesheet; }
  else fontLink?.remove();
  layer.style.backgroundImage=pageStyle.bodyImage ? `url("${pageStyle.bodyImage.replaceAll('"','\\"')}")` : 'none';
  const bodyBlur=Math.max(0,Number(pageStyle.bodyImageBlur || 0)); layer.style.filter=bodyBlur ? `blur(${bodyBlur}px)` : '';
  layer.style.transform=bodyBlur ? `scale(${1 + Math.min(.2,bodyBlur / 100)})` : '';
  page.style.width='1920px';
  page.style.minHeight=`${Math.max(1080, Number(pageStyle.pageMinHeight || 1080))}px`;
  const canvasHeight=document.querySelector('#canvasHeight'); if(canvasHeight) canvasHeight.textContent=`${pageStyle.pageMinHeight}px`;
  page.style.padding='0';
  page.style.background='transparent';
  page.style.zoom=String(zoomLevel / 100);
  page.style.color=pageStyle.bodyColor;
  page.style.fontFamily=pageStyle.bodyFont;
}
function renderPageInspector() {
  inspector.innerHTML=`<h2>PAGE / BODY</h2>
    <p class="hint">The whole workspace is the body. Use floating panels for separate surfaces.</p>
    <div class="style-section">BODY</div><div class="two">${field('Background colour','bodyBackground',pageStyle.bodyBackground,'color')}${field('Text colour','bodyColor',pageStyle.bodyColor,'color')}</div>${field('Background image URL','bodyImage',pageStyle.bodyImage)}${field('Background image blur','bodyImageBlur',pageStyle.bodyImageBlur || 0,'number')}${field('Default font','bodyFont',pageStyle.bodyFont)}${field('Font stylesheet URL','fontStylesheet',pageStyle.fontStylesheet || '')}
    <div class="style-section">WORKSPACE</div>${field('Canvas height (px)','pageMinHeight',pageStyle.pageMinHeight,'number')}<label>Fit layout to screen<input id="fitToScreen" type="checkbox"></label>`;
  inspector.querySelectorAll('[data-key]').forEach(input=>input.oninput=()=>{ pageStyle[input.dataset.key]=input.value; applyPageStyle(); scheduleChange(); });
  const fit=inspector.querySelector('#fitToScreen'); fit.checked=pageStyle.fitToScreen !== false; fit.onchange=()=>{ pageStyle.fitToScreen=fit.checked; scheduleChange(); };
}
function render() { promoteFloatingBlocks(); prepareCanvasBlocks(); page.replaceChildren(); page.style.position='relative'; applyPageStyle(); page.classList.toggle('empty', !blocks.length); blocks.forEach(block => renderBlock(block,page)); renderSelectionGroup(); if(pageMode) { renderPageInspector(); scheduleChange(); return; } renderInspector(); const block=selected(); if(selectedIds.size===1 && block?.type==='image') addImageControls(block); if(selectedIds.size===1 && block?.type==='heading') addHeadingControls(block); if(selectedIds.size===1 && block) addBindingsControls(block); if(selectedIds.size===1 && block?.locked) inspector.querySelectorAll('input,textarea,select,button').forEach(control=>{ if(control.id!=='lockBlock') control.disabled=true; }); scheduleChange(); }function field(label, key, value, type='text') { return `<label>${label}<input data-key="${key}" type="${type}" value="${String(value).replaceAll('&','&amp;').replaceAll('"','&quot;')}"></label>`; }
function rangeField(label,key,value) { const safe=Math.max(0,Math.min(100,Number(value ?? 100))); return `<label>${label}<div class="range-control"><input data-key="${key}" type="range" min="0" max="100" step="1" value="${safe}"><output>${safe}%</output></div></label>`; }
function renderInspector() { const block=selected(); if(!block) { inspector.innerHTML='<h2>Свойства</h2><p class="none">Выбери блок на странице, чтобы его редактировать.</p>'; return; } const s=block.style; inspector.innerHTML=`<h2>${block.type}</h2>${block.type!=='divider'?`<label>Текст<textarea data-content>${block.content}</textarea></label>`:''}<div class="two">${field('Ширина %','width',s.width || 100,'number')}${field('Мин. высота','minHeight',s.minHeight || 0,'number')}</div><div class="two">${field('Padding','padding',s.padding,'number')}${field('Радиус','radius',s.radius,'number')}</div><div class="two">${field('Фон','background',s.background,'color')}${field('Текст','color',s.color,'color')}</div><div class="two">${field('Граница','borderColor',s.borderColor,'color')}${field('Толщина','borderWidth',s.borderWidth,'number')}</div>${block.type==='sticky'?field('Sticky сверху','stickyTop',s.stickyTop || 20,'number'):''}${block.type==='heading'||block.type==='text'?field('Размер текста','fontSize',s.fontSize,'number'):''}<button class="action danger" id="deleteBlock">Удалить блок</button>`; inspector.querySelectorAll('[data-key]').forEach(input=>input.oninput=()=>{ block.style[input.dataset.key]=input.value; render(); }); const content=inspector.querySelector('[data-content]'); if(content) content.oninput=()=>{ block.content=content.value; const preview=page.querySelector('.selected'); if(preview) preview.textContent=block.content; }; if (block.type === 'panel' || block.type === 'sticky') { const childButton=document.createElement('button'); childButton.className='action'; childButton.textContent='Добавить текст внутрь'; childButton.onclick=()=>addTextInside(block); inspector.querySelector('#deleteBlock').before(childButton); } inspector.querySelector('#deleteBlock').onclick=()=>{ removeBlock(block.id); selectedId=null; render(); }; }
function renderInspector() {
  const block=selected();
  if(selectedIds.size > 1) {
    inspector.innerHTML=`<h2>MULTI SELECT</h2><p class="none">${selectedIds.size} objects selected. Drag any selected object to move the whole group.</p><div class="style-section">SIZE FOR ALL</div><div class="two"><label>Width (px)<input id="multiWidth" type="number" min="2" placeholder="Keep"></label><label>Height (px)<input id="multiHeight" type="number" min="2" placeholder="Keep"></label></div><p class="hint">Enter a value to apply the same size to every selected object.</p>`;
    const applyToAll=(key,value)=>{
      if(value==='') return;
      selectedIds.forEach(id=>{ const item=findBlock(id); if(item && !item.locked) { item.style ||= {}; if(key==='widthPx') item.style.width=String(Math.max(.1,Number(value)/page.offsetWidth*100)); else { item.style.height=value; item.style.minHeight=value; } const preview=page.querySelector(`.design-block[data-id="${id}"]`); if(preview) applyStyle(preview,item); } });
      scheduleChange();
    };
    inspector.querySelector('#multiWidth').oninput=event=>applyToAll('widthPx',event.target.value);
    inspector.querySelector('#multiHeight').oninput=event=>applyToAll('height',event.target.value);
    return;
  }
  if(!block) { inspector.innerHTML='<h2>Properties</h2><p class="none">Select a block on the canvas.</p>'; return; }
  const s=block.style ||= {};
  inspector.innerHTML=`
    <h2>${block.type==='floating' ? 'panel' : block.type} properties</h2>
    ${['heading','text'].includes(block.type) ? `<label>Content<textarea data-content>${block.content || ''}</textarea></label>` : ''}
    <div class="style-section">BASICS</div>
    <div class="two">${field('Width (px)','widthPx',Math.round(logicalWidth(block)),'number')}${field(['image','panel','floating','sticky'].includes(block.type) ? 'Height (px)' : 'Min. height (px)',['image','panel','floating','sticky'].includes(block.type) ? 'height' : 'minHeight',['image','panel','floating','sticky'].includes(block.type) ? (s.height || s.minHeight || 5) : (s.minHeight || 0),'number')}</div>
    <div class="two">${field('Background colour','background',s.background || '#ffffff','color')}${['heading','text'].includes(block.type) ? field('Text colour','color',s.color || '#242424','color') : ''}</div><div class="two">${rangeField('Background opacity','backgroundOpacity',s.backgroundOpacity)}${rangeField('Block opacity','opacity',s.opacity)}</div>${field('Layer (z-index)','z',s.z || 1,'number')}${['heading','text'].includes(block.type) ? `<div class="style-section">TEXT</div>${field('Font family','fontFamily',s.fontFamily || 'system-ui, sans-serif')}${field('Text size','fontSize',s.fontSize || 16,'number')}<label>Text alignment<select data-key="textAlign"><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option><option value="justify">Justify</option></select></label>` : ''}<label><input id="lockBlock" type="checkbox"> Lock object — prevent dragging and editing</label><div id="variablesAnchor"></div>
    <div class="style-section">DETAILS</div>
    <div class="two">${field('X','x',s.x || 0,'number')}${field('Y','y',s.y || 0,'number')}</div>${field('Inner padding','padding',s.padding || 0,'number')}
    <div class="style-section">BORDERS</div><div class="two">${field('Border width','borderWidth',s.borderWidth || 0,'number')}${field('Border colour','borderColor',s.borderColor || '#242424','color')}</div>${field('Corner radius','radius',s.radius || 0,'number')}
    ${block.type==='sticky' ? `<div class="style-section">STICKY AREA</div><p class="hint">The range always matches this panel's X position and width. Adjust its vertical span only.</p><div class="two">${field('Area Y','areaY',s.areaY ?? s.y ?? 0,'number')}${field('Area height','areaHeight',s.areaHeight || 720,'number')}</div>${field('Sticky top','stickyTop',s.stickyTop || 20,'number')}` : ''}
    <button class="action danger" id="deleteBlock">Delete block</button>`;
  const alignment=inspector.querySelector('[data-key="textAlign"]'); if(alignment) alignment.value=s.textAlign || 'left';
  const lock=inspector.querySelector('#lockBlock'); if(lock) { lock.checked=Boolean(block.locked); lock.onchange=()=>{ block.locked=lock.checked; render(); scheduleChange(); }; }
  inspector.querySelectorAll('[data-key]').forEach(input=>{
    const updatePreview=()=>{ if(input.dataset.key==='widthPx') block.style.width=String(Math.max(.1,Number(input.value || 0)/page.offsetWidth*100)); else { block.style[input.dataset.key]=input.value; if(input.dataset.key==='height') block.style.minHeight=input.value; } const output=input.closest('.range-control')?.querySelector('output'); if(output) output.textContent=`${input.value}%`; const preview=page.querySelector('.selected'); if(preview) applyStyle(preview,block); scheduleChange(); };
    if(input.tagName==='SELECT') { input.onchange=()=>{ block.style[input.dataset.key]=input.value; render(); }; return; }
    input.oninput=updatePreview;
    input.onchange=()=>render();
  });
  const content=inspector.querySelector('[data-content]');
  if(content) content.oninput=()=>{ block.content=content.value; const preview=page.querySelector('.selected'); if(preview && block.type!=='image') preview.textContent=block.content; scheduleChange(); };
  inspector.querySelector('#deleteBlock').onclick=()=>{ removeBlock(block.id); selectedId=null; render(); };
}
function escapeHtml(value) { return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'); }
function escapeAttribute(value) { return escapeHtml(String(value)).replaceAll('"', '&quot;'); }
function exportBlock(block, level = 1) {
  const tag = block.type === 'heading' ? (block.headingLevel || 'h1') : block.type === 'text' ? 'p' : 'div';
  const indent = '  '.repeat(level); const inner = ['heading','text'].includes(block.type) ? escapeHtml(block.content || '') : '';
  const dataBinding=block.dataBinding ? ` data-text="${escapeAttribute(block.dataBinding)}"` : '';
  const stickyData=block.type==='sticky' ? ` data-sticky data-sticky-area-y="${escapeAttribute(block.style.areaY ?? block.style.y ?? 0)}" data-sticky-area-height="${escapeAttribute(block.style.areaHeight || 720)}" data-sticky-top="${escapeAttribute(block.style.stickyTop || 20)}" data-sticky-x="${escapeAttribute(block.style.x || 0)}" data-sticky-y="${escapeAttribute(block.style.y || 0)}"` : '';
  if (block.type === 'image') return `${indent}<div class="pc-block pc-${block.id} pc-image">${block.imageUrl ? `<img src="${escapeAttribute(block.imageUrl)}" alt="">` : ''}</div>`;
  const children = (block.children || []).map(child => `\n${exportBlock(child, level + 1)}`).join('');
  return `${indent}<${tag} class="pc-block pc-${block.id} pc-${publicBlockType(block.type)}"${dataBinding}${stickyData}>${inner}${children}${children ? `\n${indent}` : ''}</${tag}>`;
}
function exportRules(block, rules = []) {
  const s = block.style;
  const color=property=>block.colorBindings?.[property] ? `var(${block.colorBindings[property]})` : s[property];
  rules.push(`.pc-${block.id} {\n  box-sizing: border-box;\n  width: ${s.width || 100}%;\n  min-height: ${s.minHeight || 0}px;\n  height: ${(block.type==='image' || s.height !== undefined) ? `${s.height || s.minHeight || 5}px` : 'auto'};\n  padding: ${s.padding}px;\n  background: ${colourOpacity(color('background'),s.backgroundOpacity)};\n  opacity: ${Math.max(0,Math.min(100,Number(s.opacity ?? 100)))/100};\n  color: ${color('color')};\n  border: ${s.borderWidth}px solid ${color('borderColor')};\n  border-radius: ${s.radius}px;\n  font-family: ${s.fontFamily || 'system-ui, sans-serif'};\n  text-align: ${s.textAlign || 'left'};\n  font-size: ${s.fontSize}px;\n  position: absolute;\n  left: ${s.x || 0}px;\n  top: ${s.y || 0}px;\n  z-index: ${s.z || 1};\n}`);
  if(block.type==='image') rules.push(`.pc-${block.id} img { object-position: ${block.imagePositionX ?? 50}% ${block.imagePositionY ?? 50}%; }`);
  (block.children || []).forEach(child => exportRules(child, rules)); return rules;
}
function cssUrl(value) { return String(value || '').replaceAll('\\','\\\\').replaceAll('"','\\"'); }
function exportedBlockFontLinks() {
  const families=new Set();
  const visit=items=>items.forEach(block=>{ const family=String(block.style?.fontFamily || '').split(',')[0].trim().replace(/^['"]|['"]$/g,''); if(family && !/^(system-ui|sans-serif|serif|monospace|cursive|fantasy)$/i.test(family) && /^[\w -]+$/.test(family)) families.add(family); visit(block.children || []); });
  visit(blocks);
  const weightOnly=new Set(['UnifrakturCook']);
  return [...families].map(family=>{ const encoded=encodeURIComponent(family).replace(/%20/g,'+'); const suffix=weightOnly.has(family) ? ':wght@700' : ''; return `\n  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encoded}${suffix}&display=swap">`; }).join('');
}
function buildFiles() {
  const revision=Date.now();
  const markup = blocks.map(block => exportBlock(block)).join('\n');
  const bodyBlur=Math.max(0,Number(pageStyle.bodyImageBlur || 0));
  const bodyImage=pageStyle.bodyImage ? `\nbody::before { content: ""; position: fixed; inset: -${Math.max(24,bodyBlur * 2)}px; z-index: 0; pointer-events: none; background: url("${cssUrl(pageStyle.bodyImage)}") center / cover no-repeat; filter: blur(${bodyBlur}px); transform: scale(${1 + Math.min(.2,bodyBlur / 100)}); }` : '';
  const imageBlur=blocks.filter(block=>block.type==='image' && Number(block.imageBlur || 0) > 0).map(block=>`.pc-${block.id} img { filter: blur(${Number(block.imageBlur)}px); transform: scale(${1 + Math.min(.2,Number(block.imageBlur) / 100)}); }`).join('\n');
  const css = `/* Generated by Page Constructor */\n* { box-sizing: border-box; }\nbody { margin: 0; overflow-x: hidden; background: ${pageStyle.bodyBackground}; color: ${pageStyle.bodyColor}; font: 16px/1.5 ${pageStyle.bodyFont}; }${bodyImage}\n.pc-page { position: relative; z-index: 1; width: 1920px; min-height: ${pageStyle.pageMinHeight}px; margin: 0 auto; padding: 0; background: transparent; color: ${pageStyle.bodyColor}; overflow: visible; }\n.pc-text { margin: 0; line-height: 1.65; white-space: pre-wrap; }\n.pc-heading { margin: 0; line-height: 1.05; }\n.pc-divider { height: 1px; padding: 0 !important; }\n.pc-image { display: grid; place-items: center; overflow: hidden; }\n.pc-image img { display: block; width: 100%; height: 100%; object-fit: cover; }\n${imageBlur}\n\n${blocks.flatMap(block => exportRules(block)).join('\n\n')}\n`;
  const externalFont=pageStyle.fontStylesheet ? `\n  <link rel="stylesheet" href="${escapeAttribute(pageStyle.fontStylesheet)}">` : '';
  const blockFonts=exportedBlockFontLinks();
  const html = `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <link rel="stylesheet" href="../assets/data/character-data.css">\n  <link rel="stylesheet" href="../assets/data/character-colors.css">${externalFont}${blockFonts}\n  <link rel="stylesheet" href="style.css?v=${revision}">\n  <script src="page.js?v=${revision}" defer><\/script>\n  <title>Character page</title>\n</head>\n<body>\n  <main class="pc-page">\n${markup}\n  </main>\n</body>\n</html>\n`;
  const fitScript=pageStyle.fitToScreen !== false ? `\nconst fitLayout = () => {\n  const canvas = document.querySelector('.pc-page');\n  if (!canvas) return;\n  canvas.style.zoom = String(Math.min(1, window.innerWidth / 1920));\n};\nfitLayout();\naddEventListener('resize', fitLayout);\n` : '';
  const stickyScript=`\nconst stickyPanels = [...document.querySelectorAll('[data-sticky]')];\nconst updateStickyPanels = () => {\n  const canvas = document.querySelector('.pc-page');\n  if (!canvas) return;\n  const rect = canvas.getBoundingClientRect();\n  const scale = rect.width / 1920;\n  stickyPanels.forEach(panel => {\n    const x = Number(panel.dataset.stickyX || 0);\n    const y = Number(panel.dataset.stickyY || 0);\n    const areaY = Number(panel.dataset.stickyAreaY || y);\n    const areaHeight = Number(panel.dataset.stickyAreaHeight || 720);\n    const stickyTop = Number(panel.dataset.stickyTop || 20);\n    panel.style.position = 'absolute'; panel.style.left = x + 'px'; panel.style.top = y + 'px';\n    const panelHeight = panel.getBoundingClientRect().height / scale;\n    const pageTop = rect.top + window.scrollY;\n    const areaTop = pageTop + areaY * scale;\n    const areaBottom = areaTop + areaHeight * scale - panelHeight * scale;\n    const viewportMarker = window.scrollY + stickyTop;\n    if (viewportMarker >= areaTop && viewportMarker <= areaBottom) {\n      panel.style.position = 'fixed'; panel.style.left = (rect.left + x * scale) + 'px'; panel.style.top = stickyTop + 'px';\n    } else if (viewportMarker > areaBottom) {\n      panel.style.top = (areaY + areaHeight - panelHeight) + 'px';\n    }\n  });\n};\naddEventListener('scroll', updateStickyPanels, { passive: true });\naddEventListener('resize', updateStickyPanels);\nupdateStickyPanels();\n`;
  const js = `document.querySelectorAll('[data-text]').forEach(element => {\n  const value = getComputedStyle(document.documentElement).getPropertyValue(element.dataset.text).trim();\n  if (value) element.textContent = value.replace(/^['"]|['"]$/g, '');\n});${fitScript}${stickyScript}`;
  return { html, css, js };
}
function exportCode() { const files=buildFiles(); codeOutput.textContent=`<!-- page.html -->\n${files.html}\n\n/* style.css */\n${files.css}`; codeDialog.showModal(); }
function downloadFiles() { const files=buildFiles(); for(const [name,data] of Object.entries({'page.html':files.html,'style.css':files.css,'page.js':files.js})){const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);} }
async function generateCharacterCode() {
  if (!activeCharacter) throw new Error('Сначала открой проект персонажа.');
  if (!confirm(`Перезаписать .code у ${activeCharacter}? Старая версия будет сохранена в .character/backups.`)) return;
  const files=buildFiles(); await api('/api/generate', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({name:activeCharacter, constructor:projectState(), ...files})});
  alert('Готово: page.html, style.css и page.js записаны в .code. Резервная копия лежит в .character/backups.');
}
organiseToolbar();
// The empty canvas is a deselect zone. It also includes the grey workspace
// around the page, not only the body element itself.
stage.addEventListener('click', event => {
  if (event.target.closest('.design-block, .resize-handle')) return;
  clearSelection();
  pageMode = true;
  render();
});
stage.addEventListener('wheel', event=>{
  if(!event.ctrlKey) return;
  event.preventDefault();
  const delta=event.deltaY < 0 ? 5 : -5;
  zoomLevel=Math.max(25,Math.min(100,zoomLevel+delta));
  const control=document.querySelector('#zoomControl'); if(control) control.value=String(zoomLevel);
  const value=document.querySelector('#zoomValue'); if(value) value.textContent=`${zoomLevel}%`;
  localStorage.setItem('page-constructor-zoom',String(zoomLevel));
  applyPageStyle();
},{passive:false});
stage.addEventListener('pointerdown', event=>{
  if(!spacePressed || event.button !== 0) return;
  event.preventDefault(); event.stopPropagation();
  const startX=event.clientX, startY=event.clientY, startLeft=stage.scrollLeft, startTop=stage.scrollTop;
  stage.classList.add('panning');
  stage.setPointerCapture?.(event.pointerId);
  const move=point=>{ stage.scrollLeft=startLeft-(point.clientX-startX); stage.scrollTop=startTop-(point.clientY-startY); };
  const stop=()=>{ stage.classList.remove('panning'); stage.releasePointerCapture?.(event.pointerId); window.removeEventListener('pointermove',move); };
  window.addEventListener('pointermove',move,{passive:true});
  window.addEventListener('pointerup',stop,{once:true});
},true);
document.querySelectorAll('[data-add]').forEach(button=>{
  button.draggable=true;
  button.onclick=()=>add(button.dataset.add);
  button.addEventListener('dragstart', event=>{
    event.dataTransfer.effectAllowed='copy';
    event.dataTransfer.setData('application/x-page-constructor-block',button.dataset.add);
    event.dataTransfer.setData('text/plain',button.dataset.add);
  });
});
stage.addEventListener('dragover', event=>{
  if(event.dataTransfer.types.includes('application/x-page-constructor-block')) event.preventDefault();
});
stage.addEventListener('drop', event=>{
  const type=event.dataTransfer.getData('application/x-page-constructor-block');
  if(!type || !defaults[type]) return;
  event.preventDefault();
  const rect=page.getBoundingClientRect(), scale=canvasScale();
  add(type,{x:(event.clientX-rect.left)/scale,y:(event.clientY-rect.top)/scale});
});
document.querySelector('#newPage').onclick=()=>{ if(!blocks.length||confirm('Очистить текущую страницу?')) { blocks=[]; selectedId=null; render(); } };
document.querySelector('#showCode').onclick=exportCode;
document.querySelector('#downloadCode').onclick=downloadFiles;
document.querySelector('#copyCode').onclick=async()=>{ await navigator.clipboard.writeText(codeOutput.textContent); document.querySelector('#copyCode').textContent='Скопировано'; setTimeout(()=>document.querySelector('#copyCode').textContent='Копировать',1400); };
render();
resetHistory();
document.querySelector('#loadProject').onclick=async()=>{ try { await openProject(); } catch(error) { alert(error.message); } };
document.querySelector('#characterSelect').onchange=event=>{ localStorage.setItem(LAST_CHARACTER_KEY,event.target.value); };
document.querySelector('#saveProject').onclick=async()=>{ try { await saveProject(); alert('Схема сохранена в .character/layout.json'); } catch(error) { alert(error.message); } };
document.querySelector('#generateCharacter').onclick=async()=>{ try { await generateCharacterCode(); } catch(error) { alert(error.message); } };
document.querySelector('#loadLayout').onclick=async()=>{ try { await openLayout(); } catch(error) { alert(error.message); } };
document.querySelector('#saveLayout').onclick=async()=>{ try { await saveLayout(); } catch(error) { alert(error.message); } };
document.querySelector('#editPage').onclick=()=>{ clearSelection(); pageMode=true; render(); };
document.querySelector('#undoAction').onclick=undo;
document.querySelector('#redoAction').onclick=redo;
document.addEventListener('keydown',event=>{
  const typing=event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || event.target.isContentEditable;
  if(event.code==='Space' && !typing) { spacePressed=true; event.preventDefault(); return; }
  if(event.code==='KeyA' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) { const ids=allBlockIds(); if(ids.length) { selectedIds=new Set(ids); selectedId=ids.at(-1); pageMode=false; render(); } event.preventDefault(); return; }
  if(typing || !(event.ctrlKey || event.metaKey)) return;
  if(event.code==='KeyC') { const block=selected(); if(block) { copiedBlock=JSON.parse(JSON.stringify(block)); event.preventDefault(); } return; }
  if(event.code==='KeyV') { if(pasteCopiedBlock()) event.preventDefault(); return; }
  if(event.code==='KeyZ') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
  if(event.code==='KeyY') { event.preventDefault(); redo(); }
});
document.addEventListener('keyup',event=>{ if(event.code==='Space') { spacePressed=false; stage.classList.remove('panning'); } });
Promise.all([loadCharacterListWithFolders(),loadLayoutList()]).then(restoreSession).catch(error=>alert(`Не удалось загрузить Character Engine: ${error.message}`));
