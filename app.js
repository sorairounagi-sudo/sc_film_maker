(() => {
  const {WIDTH, HEIGHT, MAX_DURATION, nearest, sample, sampleVisual, costumeAt, easings, characters, lineEnd, speechCues, voiceBank, exportProject} = AnimationStudio;
  const $ = (selector) => document.querySelector(selector);
  let inspectorMode="motion", inspectedLayer=null, savedAt=null, savedFile=false;
  const project = {duration:6,layers:[],scenes:[]};
  const past=[],future=[],assetIds=new WeakMap();
  let currentEdit=null, assetSequence=0;
  const backdrops = new Map();
  let backdropId = 0, backdropRequest = 0, selectedBackdrop = null;
  let backdropLoading=false, activeDraft=null, drafts=[];
  const draftSave=$("#draft-save"), draftList=$("#draft-list"), draftDialog=$("#draft-dialog");
  const canvas = $("#stage"), ctx = canvas.getContext("2d");
  const inputs = [...document.querySelectorAll("[data-prop]")];
  const keyEasing=$("#key-easing");
  for (const [id,curve] of Object.entries(easings)) keyEasing.add(new Option(curve.label,id));
  let drag = null;
  let imageCopy = null, imagePasteCount = 0, pasteFallback;
  const pickPixels = new WeakMap();
  let selected = null, time = 0, started = null, frame = 0, identity = 0, busy = false, dirty = false;
  let lastPreviewUi=0;
  const layer = () => project.layers.find((item) => item.id === selected);
  const effectSelect=$("#effect-select"), effectAdd=$("#effect-add");
  const tiltControls=[...document.querySelectorAll("[data-effect-tilt]")];
  const layerFlips=$("#layer-flips"), flipControls=[...layerFlips.querySelectorAll("button")];
  const mirroredFrames=new WeakMap();
  for (const control of tiltControls) {
    control.min=-AnimationEffects.TILT_LIMIT;
    control.max=AnimationEffects.TILT_LIMIT;
  }
  for (const {kind,name} of AnimationEffects.choices) {
    effectSelect.add(new Option(name,kind));
  }
  const exactKey = (item) => item?.keys.find((k) => Math.abs(k.time - time) < 0.0005);
  let lineSelection = null, lineIdentity = 0, sounds = [], soundIndex = 0;
  let audioContext = null, decoded = [], activeSounds = new Set();
  let selectedAudio=null;
  const audio = AnimationAudio.setup(project,{pause,refresh:render,message,
    changed:() => { dirty=true; },getTime:() => time,seek:jump,editInterval:clipBar,
    select:clip=>{selectedAudio=clip;selected=null;resetSpeech();},
    isSelected:clip=>selectedAudio===clip});
  const playable = () => project.layers.length > 0 || project.audio.length > 0 || project.scenes.length > 0;
  const vector = AnimationVector.setup(async ({name,shapes,svg,width,height,editing,costumeOwner}) => {
    const image = await decode("data:image/svg+xml,"+encodeURIComponent(svg));
    const asset = {name,shapes,width,height,image,bytes:new TextEncoder().encode(svg),dataFormat:"svg"};
    if (costumeOwner) {
      const costumes=[...(costumeOwner.costumes||[])];
      const index=costumes.indexOf(editing);
      const used=new Set([costumeOwner.name,...costumes.filter((_,i)=>i!==index).map(costume=>costume.name)]);
      const named={...asset,name:availableCostumeName(asset.name,used)};
      if (index<0) costumes.push(named);else costumes[index]=named;
      costumeOwner.costumes=costumes;
    } else if (editing) {
      Object.assign(editing,asset);
      normalizeCostumeNames(editing);
    } else {
      const item={...asset,id:++identity,keys:[{...defaults,time:snap(time)}],lines:[]};
      project.layers.push(item);
      selected=item.id;
      resetSpeech();
    }
    dirty=true;
    render();
    message(costumeOwner&&!editing?"図形をコスチュームに追加しました。":"ベクター画像を反映しました。");
    return true;
  });
  const defaults = {x:0,y:0,scale:100,angle:0,opacity:100,visible:true};
  const snap = (value) => Math.round(value * 100) / 100;
  const percent = (t) => 100 * t / project.duration;
  const formatted = (t) => t.toFixed(2);
  const clipSplit=$("#clip-split"), zoom=$("#timeline-zoom"), snapToggle=$("#timeline-snap");
  const timelineScroll=$("#timeline-scroll"), timelineContent=$("#timeline-content");
  function renderRuler() {
    const segments=5*Number(zoom.value);
    $("#ruler").replaceChildren(...Array.from({length:segments+1},(_,i)=>{
      const label=document.createElement("span");
      label.style.left=100*i/segments+"%";
      label.textContent=String(snap(i*project.duration/segments))+" 秒";
      return label;
    }));
  }
  zoom.addEventListener("change",()=>{
    timelineContent.style.width=100*Number(zoom.value)+"%";
    renderRuler();
    const ruler=$("#ruler").getBoundingClientRect(), viewport=timelineScroll.getBoundingClientRect();
    timelineScroll.scrollLeft+=ruler.left-viewport.left+ruler.width*time/project.duration-timelineScroll.clientWidth/2;
  });
  function snapDelta(item,anchors,delta,strip,event) {
    if (!snapToggle.checked || event.altKey) return {delta,edge:null};
    const edges=[
      0,project.duration,time,
      ...project.layers.filter(layer=>layer!==item).flatMap(layer=>[...clipBounds(layer),...layer.keys.map(key=>key.time)]),
      ...project.audio.filter(clip=>clip!==item).flatMap(clip=>[clip.time,clip.time+clip.duration]),
      ...project.scenes.map(scene=>scene.time)
    ];
    let closest=9*project.duration/strip.getBoundingClientRect().width, result=delta, target=null;
    for (const edge of edges) for (const anchor of anchors) {
      const distance=edge-anchor-delta;
      if (Math.abs(distance)<closest) {
        closest=Math.abs(distance);
        result=edge-anchor;
        target=edge;
      }
    }
    return {delta:result,edge:target};
  }
  const timingInfo=$("#timeline-drag-info");
  const timelineGuide=document.createElement("span");
  timelineGuide.className="snap-guide";
  function clearTiming() {
    timelineGuide.remove();timingInfo.hidden=true;
  }
  timelineContent.addEventListener("timeline-drag-end",clearTiming);
  function showTiming(strip,from,to,edge) {
    timingInfo.hidden=false;
    timingInfo.value=formatted(from)+" 秒 → "+formatted(to)+" 秒";
    if (edge!==null) {
      timelineGuide.style.left=percent(edge)+"%";
      strip.append(timelineGuide);
    } else timelineGuide.remove();
  }

  function enableMarkerDrag(mark,strip,item,key,field) {
    const from=key.time;
    const [start,end]=clipBounds(item);
    const minimum=field==="keys"&&!item.frames&&item.clipStart===undefined?0:start;
    AnimationTimeline.dragTrack(mark,strip,{duration:project.duration,
      adjust(_mode,delta,event){
        if (busy) return null;
        const result=snapDelta(item,[from],delta,strip,event);
        const target=snap(nearest(from+result.delta,minimum,end));
        showTiming(strip,from,target,target===snap(from+result.delta)?result.edge:null);
        return [target];
      },
      position(target){mark.style.left="clamp(5px, "+percent(target)+"%, calc(100% - 5px))";},
      reset(){mark.style.left="clamp(5px, "+percent(from)+"%, calc(100% - 5px))";clearTiming();},
      commit(_mode,target){
        if (busy||from===target) return;
        if (item[field].some(other=>other!==key&&other.time===target)) {
          message("同じ時刻にマーカーがあります。別の時刻に移動してください。",true);return;
        }
        pause();
        item[field]=item[field].map(other=>other===key?{...other,time:target}:other).sort((a,b)=>a.time-b.time);
        selectedAudio=null;selected=item.id;time=target;resetSpeech();dirty=true;render();
      }
    });
  }
  const clipBounds=item=>[
    item.clipStart??(item.frames?item.effectStart:item.keys[0].time),
    item.clipEnd??(item.frames?effectEnd(item):project.duration)
  ];
  function clipBar(strip,from,to,{item,adjust,...settings}) {
    return AnimationTimeline.interval(strip,from,to,{duration:project.duration,...settings,
      adjust(mode,delta,event) {
        const anchors=mode==="move"?[from,to]:[mode==="start"?from:to];
        const result=snapDelta(item,anchors,delta,strip,event);
        const range=adjust(mode,result.delta,event);
        if(range) {
          const endEdge=mode==="end";
          const fromTime=endEdge?to:from, toTime=endEdge?range[1]:range[0];
          const snapped=range.some(value=>Math.abs(value-(result.edge??Infinity))<.011);
          showTiming(strip,fromTime,toTime,snapped?result.edge:null);
        }
        return range;
      }
    });
  }
  function splitSelection() {
    if (busy) return;
    if (!layer() && selectedAudio && project.audio.includes(selectedAudio)) {
      audio.split(selectedAudio,time);
      return;
    }
    const item=layer();
    if (!item || !canSplit(time,clipBounds(item))) return;
    if (item.lines.some(line=>line.time<time&&lineEnd(line)>time)) {
      message("セリフの途中では分割できません。セリフの前後で分割してください。",true);
      return;
    }
    pause();
    const [from,to]=clipBounds(item), at=time;
    const right={...item,id:++identity,clipStart:at,clipEnd:to,
      keys:item.keys.map(key=>({...key})),lines:item.lines.filter(line=>line.time>=at)};
    item.lines=item.lines.filter(line=>line.time<at);
    item.clipStart=from;item.clipEnd=at;
    project.layers.splice(project.layers.indexOf(item)+1,0,right);
    selected=right.id;resetSpeech();dirty=true;render();
  }
  const canSplit=(at,[from,to])=>at-from>=.01-1e-6&&to-at>=.01-1e-6;
  clipSplit.addEventListener("click",splitSelection);
  function visualOffset(item,from,to,delta) {
    const firstLine=Math.min(...item.lines.map(line=>line.time));
    const lastLine=Math.max(...item.lines.map(lineEnd));
    return snap(nearest(delta,Math.max(-from,-firstLine),Math.min(MAX_DURATION-to,MAX_DURATION-lastLine)));
  }
  function shiftVisualTimes(item,delta) {
    const shift=key=>({...key,time:snap(key.time+delta)});
    item.keys=item.keys.map(shift);
    if (item.costumeKeys) item.costumeKeys=item.costumeKeys.map(shift);
    item.lines=item.lines.map(shift);
    if (item.frames) item.effectStart=snap(item.effectStart+delta);
  }
  $("#effect-start").addEventListener("change",event=>{
    const item=layer(), requested=event.target.valueAsNumber;
    if (busy||!item?.frames) return;
    const [from,to]=clipBounds(item);
    const delta=Number.isFinite(requested)?visualOffset(item,from,to,requested-from):0;
    if (!delta) {event.target.value=from;return;}
    pause();
    shiftVisualTimes(item,delta);
    item.clipStart=snap(from+delta);item.clipEnd=snap(to+delta);
    project.duration=Math.max(project.duration,item.clipEnd);
    $("#duration").value=project.duration;
    dirty=true;render();
  });

  function editVisualClip(item,strip,moveHandle) {
    const [from,to]=clipBounds(item);
    const first=item.frames?item.effectStart:item.keys[0].time;
    const last=item.frames?effectEnd(item):MAX_DURATION;
    const firstLine=Math.min(...item.lines.map(line=>line.time));
    const lastLine=Math.max(...item.lines.map(lineEnd));
    return clipBar(strip,from,to,{
      item,kind:item.frames?"effect-range":"",active:item.id===selected,label:item.name,moveHandle,
      adjust(mode,delta) {
        if (busy || to-from<.01-1e-6) return null;
        if (mode==="start") return [snap(nearest(from+delta,first,Math.min(to-.01,firstLine))),to];
        if (mode==="end") return [from,snap(nearest(to+delta,Math.max(from+.01,Math.ceil(lastLine*100-1e-6)/100),last))];
        const offset=visualOffset(item,from,to,delta);
        return [snap(from+offset),snap(to+offset)];
      },
      commit(mode,start,end) {
        if (busy || start===from&&end===to) return;
        pause();
        if (mode==="move") shiftVisualTimes(item,start-from);
        item.clipStart=start;item.clipEnd=end;
        project.duration=Math.max(project.duration,end);
        $("#duration").value=project.duration;
        selectedAudio=null;selected=item.id;resetSpeech();dirty=true;render();
        if (item.frames && mode==="move") message(item.name+"の開始を "+formatted(start)+" 秒に移動しました。");
      }
    });
  }
  function copyLayer(item) {
    return {...item,keys:item.keys.map(key=>({...key})),lines:item.lines.map(line=>({...line}))};
  }
  function assetId(value) {
    if (!value) return null;
    if (!assetIds.has(value)) assetIds.set(value,++assetSequence);
    return assetIds.get(value);
  }
  function editState() {
    const title=$("#title").value,color=$("#background").value,backdrop=$("#backdrop").value;
    const layers=project.layers.map(copyLayer), tracks=project.audio.map(({buffer,bytes,...clip})=>clip);
    const scenes=project.scenes.map(scene=>({...scene}));
    const images=new Map([...backdrops].map(([id,item])=>[id,{...item}]));
    const signature=JSON.stringify([project.duration,title,color,backdrop,scenes,
      layers.map(({image,bytes,shapes,frames,costumes,...data})=>[
        assetId(bytes),assetId(shapes),assetId(frames),assetId(costumes),data]),
      tracks.map(({sourceBuffer,...data})=>[assetId(sourceBuffer),data]),
      [...images].map(([id,item])=>[id,item.name,assetId(item.file)])
    ]);
    return {signature,title,color,backdrop,images,time,selected,duration:project.duration,layers,tracks,scenes};
  }
  function historyButtons() {
    $("#undo").disabled=busy||backdropLoading||!past.length;
    $("#redo").disabled=busy||backdropLoading||!future.length;
  }
  function checkpoint() {
    const next=editState();
    if (currentEdit&&currentEdit.signature!==next.signature) {
      past.push(currentEdit);
      if(past.length>40) past.shift();
      future.length=0;
    }
    currentEdit=next;
    historyButtons();
    renderSaveState();
  }
  function clearHistory() {past.length=0;future.length=0;currentEdit=null;}
  function walkHistory(source,other,label) {
    if (busy||backdropLoading||$("#audio-files").disabled||!source.length) return;
    pause();
    const state=source.pop();
    other.push(currentEdit);
    project.layers=state.layers.map(copyLayer);
    project.audio=audio.restoreHistory(state.tracks);
    project.scenes=state.scenes.map(scene=>({...scene}));
    project.duration=state.duration;
    replaceBackdrops(state.images,state.backdrop);
    $("#title").value=state.title;
    $("#background").value=state.color;
    $("#duration").value=state.duration;
    selected=state.selected;selectedAudio=null;time=state.time;
    resetSpeech();
    currentEdit=state;dirty=true;
    render();loadSceneFields();message(label);
  }
  $("#undo").addEventListener("click",()=>walkHistory(past,future,"元に戻しました。"));
  $("#redo").addEventListener("click",()=>walkHistory(future,past,"やり直しました。"));
  document.addEventListener("keydown",event=>{
    if (!(event.ctrlKey||event.metaKey)||event.altKey||editingText(event)) return;
    const key=event.key.toLowerCase();
    if (key==="z"||key==="y") {
      event.preventDefault();
      $(key==="y"||event.shiftKey?"#redo":"#undo").click();
    }
  });
  function message(value, isError = false) {
    $("#status").textContent = value;
    $("#status").classList.toggle("error", isError);
  }
  function drawSpeech(text, x, y) {
    ctx.font = '15px "Yu Gothic UI", "Meiryo", sans-serif';
    const lines = [];
    let row = "";
    for (const character of characters(text)) {
      if (character === "\n" || (row && ctx.measureText(row + character).width > 210)) {
        lines.push(row);
        row = character === "\n" ? "" : character;
      } else row += character;
    }
    lines.push(row);
    const shown = lines.slice(-6);
    const w = Math.max(40, ...shown.map((part) => ctx.measureText(part).width + 20));
    const h = shown.length * 21 + 12;
    const left = nearest(x - w/2, 4, WIDTH - w - 4);
    const top = y >= h + 12 ? Math.min(y - h - 8, HEIGHT - h - 6) : nearest(y + 12, 4, HEIGHT - h - 4);
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#b3b6c2";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(left, top, w, h, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#202331";
    ctx.textBaseline = "top";
    shown.forEach((part, i) => ctx.fillText(part, left + 10, top + 6 + 21*i));
  }
  function stagePoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {x:(event.clientX-rect.left-canvas.clientLeft)*WIDTH/canvas.clientWidth-WIDTH/2,
      y:HEIGHT/2-(event.clientY-rect.top-canvas.clientTop)*HEIGHT/canvas.clientHeight};
  }
  const effectEnd = item => snap(item.effectStart+item.effectDuration);
  function visualPose(item) {
    const state=sampleVisual(item,time);
    const art=item.frames?item:(item.costumes?.[state.costume-2]??item);
    return {...state,image:item.frames?item.frames[state.costume-1].image:art.image,width:art.width,height:art.height};
  }
  function hitImage(point) {
    for (let i=project.layers.length-1;i>=0;i--) {
      const item=project.layers[i], s=visualPose(item);
      if (!s.visible || s.opacity<=0) continue;
      const a=s.angle*Math.PI/180, dx=point.x-s.x, dy=s.y-point.y;
      const factor=s.scale/100;
      const x=Math.floor(s.width/2+(dx*Math.cos(a)+dy*Math.sin(a))/factor*(item.flipX?-1:1));
      const y=Math.floor(s.height/2+(-dx*Math.sin(a)+dy*Math.cos(a))/factor*(item.flipY?-1:1));
      if (x<0 || y<0 || x>=s.width || y>=s.height) continue;
      let pixels=pickPixels.get(s.image);
      if (!pixels) {
        const buffer=makeCanvas(s.width,s.height).getContext("2d",{willReadFrequently:true});
        buffer.drawImage(s.image,0,0);
        pixels=buffer.getImageData(0,0,s.width,s.height).data;
        pickPixels.set(s.image,pixels);
      }
      if (pixels[(y*s.width+x)*4+3]>12) return item;
    }
    return null;
  }
  function paint() {
    paintBackdrop(ctx);
    for (const item of project.layers) {
      const s = visualPose(item);
      if (!s.visible || s.opacity <= 0) continue;
      ctx.save();
      ctx.translate(WIDTH/2 + s.x, HEIGHT/2 - s.y);
      ctx.rotate(s.angle * Math.PI / 180);
      if (item.flipX || item.flipY) ctx.scale(item.flipX?-1:1,item.flipY?-1:1);
      ctx.globalAlpha = s.opacity / 100;
      const w = s.width*s.scale/100, h = s.height*s.scale/100;
      ctx.drawImage(s.image, -w/2, -h/2, w, h);
      ctx.restore();
    }
    const item = started === null && layer();
    if (item) {
      const state=visualPose(item);
      if (state.visible && state.opacity>0) {
        const w=state.width*state.scale/100, h=state.height*state.scale/100;
        ctx.save();
        ctx.translate(WIDTH/2+state.x,HEIGHT/2-state.y);
        ctx.rotate(state.angle*Math.PI/180);
        ctx.strokeStyle="#71e1c7";
        ctx.lineWidth=1;
        ctx.setLineDash([4,3]);
        ctx.strokeRect(-w/2-3,-h/2-3,w+6,h+6);
        ctx.restore();
      }
    }
    for (const item of project.layers) {
      const state = visualPose(item);
      const speaking = (item.lines || []).find((line) => time >= line.time && time < lineEnd(line));
      if (!speaking || !state.visible) continue;
      const count = 1 + Math.floor((time - speaking.time + 0.00001) / 0.05);
      const current = characters(speaking.text).slice(0,count).join("");
      drawSpeech(current, WIDTH/2 + state.x, HEIGHT/2 - state.y - state.height*state.scale/200);
    }
  }
  function toggleButton() { $("#play").textContent = started === null ? "再生" : "一時停止"; }
  function updatePlayhead() {
    $("#seek").value = String(time);
    $("#time").value = formatted(time) + " / " + formatted(project.duration);
    document.querySelectorAll(".playhead").forEach((line) => { line.style.left = percent(time) + "%"; });
  }
  function move(value, updateInspector = true) {
    time = nearest(value, 0, project.duration);
    updatePlayhead();
    for (const mark of document.querySelectorAll("button.mark")) {
      mark.setAttribute("aria-pressed", String(mark.dataset.layer === String(selected) && Math.abs(+mark.dataset.time-time)<0.0005));
    }
    paint();
    if (updateInspector) inspector();
    const item=layer();
    const sound=!item&&selectedAudio&&project.audio.includes(selectedAudio)?selectedAudio:null;
    const bounds=sound?[sound.time,sound.time+sound.duration]:item?clipBounds(item):null;
    clipSplit.disabled=busy||!bounds||!canSplit(time,bounds);
    const marker=project.scenes.find(scene=>scene.time===time);
    $("#scene-delete").disabled=busy||!marker;
    $("#scene-add").textContent=marker?"背景の切り替えを更新":"背景の切り替えを追加";
    for (const button of document.querySelectorAll(".scene-marker")) {
      button.setAttribute("aria-pressed",String(Number(button.dataset.time)===time));
    }
  }
  function playTick(now) {
    if (started === null) return;
    time=nearest((now-started)/1000,0,project.duration);
    paint();
    if(now-lastPreviewUi>=100){
      lastPreviewUi=now;
      updatePlayhead();
    }
    while (soundIndex < sounds.length && sounds[soundIndex].time <= time) {
      const cue = sounds[soundIndex++];
      if (time - cue.time < 0.12) voice(cue.voice);
    }
    if (time < project.duration) frame = requestAnimationFrame(playTick);
    else {pause();move(time);}
  }
  function pause() {
    const wasPlaying=started!==null;
    started = null;
    audio.stop();
    cancelAnimationFrame(frame);
    for (const source of activeSounds) { try { source.stop(); } catch {} }
    activeSounds.clear();
    toggleButton();
    if(wasPlaying)updatePlayhead();
    paint();
  }
  function prepareSound() {
    if (!voiceBank.length || !window.AudioContext) return;
    if (!audioContext) {
      audioContext = new AudioContext();
      decoded = voiceBank.map(({base64}) => audioContext.decodeAudioData(
        Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer
      ).catch(() => null));
    }
    audioContext.resume().catch(() => {});
  }
  function voice(number) {
    const run = started;
    decoded[number - 1]?.then((buffer) => {
      if (!buffer || run === null || started !== run) return;
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContext.destination);
      activeSounds.add(source);
      source.onended = () => activeSounds.delete(source);
      source.start();
    });
  }
  function play() {
    if (started !== null) { pause(); move(time); return; }
    if (time >= project.duration) move(0);
    sounds = project.layers.flatMap(speechCues).filter((cue) => cue.voice && cue.time >= time)
      .sort((a,b) => a.time-b.time);
    soundIndex = 0;
    if (sounds.length) prepareSound();
    lastPreviewUi=performance.now();
    started = lastPreviewUi-time*1000;
    audio.play();
    toggleButton();
    frame=requestAnimationFrame(playTick);
  }
  function jump(value) {
    pause();
    move(snap(nearest(value,0,project.duration)));
    if (!lineSelection) $("#speech-time").value = formatted(time);
    loadSceneFields();
  }
  function choose(item) {
    selectedAudio=null;
    if (selected !== item.id) resetSpeech();
    selected = item.id;
    render();
  }
  function resetSpeech() {
    lineSelection = null;
    $("#speech-text").value = "";
    $("#speech-voice").value = "1";
    $("#speech-hold").value = "1";
    $("#speech-time").value = formatted(time);
  }
  function selectSpeech(item,line) {
    selected = item.id;
    inspectedLayer=item.id;inspectorMode="speech";
    lineSelection = line.id;
    jump(line.time);
    $("#speech-text").value = line.text;
    $("#speech-voice").value = line.voice;
    $("#speech-hold").value = line.hold;
    $("#speech-time").value = formatted(line.time);
    render();
  }
  function deleteSpeech(item,line) {
    item.lines = item.lines.filter((candidate) => candidate.id !== line.id);
    if (lineSelection === line.id) resetSpeech();
    dirty = true;
    pause();
    render();
  }
  function saveSpeech() {
    const item = layer();
    if (!item) return;
    const text = $("#speech-text").value.trim();
    if (!text) { message("セリフを入力してください。",true); return; }
    const at = $("#speech-time").valueAsNumber, hold = $("#speech-hold").valueAsNumber;
    if (!Number.isFinite(at) || at < 0 || !Number.isFinite(hold) || hold < 0.1 || hold > 30) {
      message("開始時刻は0以上、表示時間は0.1〜30秒で入力してください。",true);
      return;
    }
    const line = {id:lineSelection || ++lineIdentity,time:snap(at),hold:snap(hold),
      voice:Number($("#speech-voice").value),text};
    const end = lineEnd(line);
    if (end > MAX_DURATION) { message("セリフの終了が"+MAX_DURATION+"秒を超えています。",true); return; }
    if (item.lines.some((other) => other.id !== line.id && other.time < end && line.time < lineEnd(other))) {
      message("同じキャラクターのセリフが重なっています。開始時刻か表示時間を調整してください。",true);
      return;
    }
    item.lines = [...item.lines.filter((other) => other.id !== line.id),line].sort((a,b) => a.time-b.time);
    if (end > project.duration) {
      project.duration = Math.ceil(end*100)/100;
      $("#duration").value = project.duration;
    }
    dirty = true;
    selectSpeech(item,line);
    message("セリフを設定しました。");
  }
  function button(text, className, onClick) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = text;
    if (className) element.className = className;
    element.addEventListener("click",onClick);
    return element;
  }
  function updateKey(item, values = {}) {
    const at = snap(time);
    let current = exactKey(item);
    if (!current) {
      // A new key before the first key uses the first pose.
      const pose = at < item.keys[0].time ? item.keys[0] : sample(item,at);
      current = {...pose,time:at};
      item.keys.push(current);
      item.keys.sort((a,b) => a.time-b.time);
    }
    Object.assign(current,values);
    dirty=true;
  }
  function addKey(item, values = {}) {
    updateKey(item,values);
    render();
  }
  const costumeEditor=$("#costume-editor"), costumeFiles=$("#costume-files"),
    costumePicker=$("#costume-picker"), costumeSet=$("#costume-set"), costumeClear=$("#costume-clear");

  function availableCostumeName(name,used) {
    const base=name.trim()||"コスチューム";
    if (!used.has(base)) return base;
    let number=2;
    while (used.has(base+" ("+number+")")) number++;
    return base+" ("+number+")";
  }

  function normalizeCostumeNames(item) {
    if (!item.costumes?.length) return;
    const used=new Set([item.name,...item.costumes.map(costume=>costume.name)]);
    const seen=new Set([item.name]);
    const normalized=item.costumes.map(costume=>{
      if (!seen.has(costume.name)) {
        seen.add(costume.name);
        return costume;
      }
      const name=availableCostumeName(costume.name,used);
      used.add(name);
      return {...costume,name};
    });
    if (normalized.some((costume,i)=>costume!==item.costumes[i])) item.costumes=normalized;
  }

  function editableCostume(asset) {
    return Boolean(asset?.shapes||asset?.dataFormat==="svg");
  }
  function openCostume(item,index) {
    const asset=index?item.costumes?.[index-1]:item;
    if (busy||!editableCostume(asset)) return;
    pause();
    vector.open(asset,index?item:null);
  }
  function syncCostumes(item) {
    const index=item?costumeAt(item,time):0;
    $("#vector-edit").disabled=busy||!editableCostume(index?item?.costumes?.[index-1]:item);
    costumeEditor.hidden=!item||Boolean(item.effect)||inspectorMode!=="costume";
    if (costumeEditor.hidden) return;
    const items=[item,...(item.costumes||[])];
    costumePicker.replaceChildren(...items.map((art,index)=>new Option(art.name,index)));
    costumePicker.value=index;
    syncCostumeEditButton(item);
    const [from,to]=clipBounds(item);
    costumeFiles.disabled=$("#costume-draw").disabled=busy;
    costumePicker.disabled=busy||items.length<2;
    costumeSet.disabled=costumePicker.disabled||time<from||time>to;
    costumeClear.disabled=busy||!item.costumeKeys?.some(key=>key.time===time);
  }

  function syncCostumeEditButton(item) {
    const index=Number(costumePicker.value);
    $("#costume-edit").disabled=busy||!editableCostume(index?item?.costumes?.[index-1]:item);
  }
  costumePicker.addEventListener("change",()=>syncCostumeEditButton(layer()));
  $("#costume-edit").addEventListener("click",()=>{
    const item=layer();
    if (item) openCostume(item,Number(costumePicker.value));
  });

  $("#costume-draw").addEventListener("click",()=>{
    const item=layer();
    if (busy||!item||item.effect) return;
    pause();
    vector.open(null,item);
  });

  costumeFiles.addEventListener("change",async ()=>{
    const files=[...costumeFiles.files], item=layer();
    costumeFiles.value="";
    if (busy||!item||item.effect||!files.length) return;
    pause();busy=true;render();
    const added=[], failed=[];
    try {
      for (const file of files) {
        try {
          const {id,keys,lines,...art}=await importImage(file,time);
          added.push(art);
        } catch {failed.push(file.name);}
      }
      if (added.length&&project.layers.includes(item)) {
        const used=new Set([item.name,...(item.costumes||[]).map(costume=>costume.name)]);
        for (const costume of added) {
          costume.name=availableCostumeName(costume.name,used);
          used.add(costume.name);
        }
        item.costumes=[...(item.costumes||[]),...added];
        dirty=true;
      }
      message(added.length+" 件のコスチュームを追加しました。"+
        (failed.length?" 読み込めませんでした · "+failed.join("、"):""),Boolean(failed.length));
    } finally {busy=false;render();}
  });

  costumeSet.addEventListener("click",()=>{
    const item=layer(), index=Number(costumePicker.value);
    if (!item||costumeSet.disabled||!Number.isInteger(index)) return;
    pause();
    const at=snap(time);
    item.costumeKeys=[...(item.costumeKeys||[]).filter(key=>key.time!==at),{time:at,index}]
      .sort((a,b)=>a.time-b.time);
    dirty=true;render();
  });

  costumeClear.addEventListener("click",()=>{
    const item=layer();
    if (!item||costumeClear.disabled) return;
    pause();
    item.costumeKeys=item.costumeKeys.filter(key=>key.time!==time);
    dirty=true;render();
  });

  const inspectorTabs=[...document.querySelectorAll("[data-inspector]")];
  inspectorTabs.forEach(tab=>tab.addEventListener("click",()=>{
    inspectorMode=tab.dataset.inspector;
    inspector();
  }));
  function inspector() {
    const item = layer();
    if (item?.id!==inspectedLayer) {
      if(inspectedLayer!==null && item) inspectorMode="motion";
      inspectedLayer=item?.id??null;
    }
    if (item?.effect&&inspectorMode==="costume") inspectorMode="motion";
    $("#inspector-heading").textContent=item?.name??"素材の設定";
    $("#inspector-tabs").hidden=!item;
    inspectorTabs.forEach(tab=>{
      tab.hidden=Boolean(item?.effect)&&tab.dataset.inspector==="costume";
      tab.setAttribute("aria-pressed",String(tab.dataset.inspector===inspectorMode));
    });
    $("#inspector").hidden=!item||inspectorMode!=="motion";
    $("#speech-editor").hidden=!item||inspectorMode!=="speech";
    $("#no-selection").hidden = Boolean(item);
    syncCostumes(item);
    $("#effect-settings").hidden = !item?.effect;
    layerFlips.hidden=!(item?.shapes||item?.effect);
    for (const button of flipControls) {
      button.disabled=busy;
      button.setAttribute("aria-pressed",String(Boolean(item?.[button.dataset.layerFlip])));
    }
    const color=$("#effect-color"), duration=$("#effect-duration"), start=$("#effect-start");
    color.disabled=duration.disabled=start.disabled=busy;
    $("#effect-tilt").hidden=!item?.effectTilt;
    for (const control of tiltControls) {
      control.disabled=busy;
      if (item?.effectTilt) {
        control.value=item.effectTilt[control.dataset.effectTilt];
        control.nextElementSibling.value=control.value+"°";
      }
    }
    if (item?.effect) {
      $("#effect-color-label").textContent=AnimationEffects.name(item.effect)+"の色";
      color.value=item.effectColor;
      duration.max=snap(MAX_DURATION-item.effectStart);
      duration.value=item.effectDuration;
      const [from,to]=clipBounds(item);
      start.max=snap(MAX_DURATION-to+from);
      start.value=from;
    }
    if (!item) return;
    if (document.activeElement !== $("#layer-name")) $("#layer-name").value = item.name;
    const current = exactKey(item), s = current || sample(item,time);
    for (const input of inputs) {
      if (document.activeElement === input && started === null) continue;
      const value = s[input.dataset.prop];
      if (input.type === "checkbox") input.checked = value;
      else input.value = String(snap(value));
    }
    keyEasing.value=current?.easing??"linear";
    keyEasing.disabled=busy||!current||current===item.keys.at(-1);
    $("#key-state").textContent = formatted(time) + " 秒 · " + (current ? "キーフレーム" : "補間中");
    $("#add-key").disabled = Boolean(current);
    $("#remove-key").disabled = !current || item.keys.length < 2;
  }
  function render() {
    $("#layers").replaceChildren();
    const item = layer();
    $("#speech-add").textContent = lineSelection ? "セリフを更新" : "セリフを追加";
    $("#speech-new").hidden = !lineSelection;
    $("#speech-list").replaceChildren();
    if (item) for (const line of item.lines) {
      const li = document.createElement("li");
      const select = button(formatted(line.time)+" 秒 · "+line.text,"",() => selectSpeech(item,line));
      select.setAttribute("aria-pressed",String(line.id === lineSelection));
      const remove = button("削除","",() => deleteSpeech(item,line));
      remove.setAttribute("aria-label",formatted(line.time)+" 秒のセリフを削除");
      li.append(select,remove);
      $("#speech-list").append(li);
    }
    $("#tracks").replaceChildren();
    $("#empty-layers").hidden = Boolean(project.layers.length);
    $("#play").disabled = !playable();
    $("#export").disabled = busy || backdropLoading || !playable();
    renderDraftControls();
    $("#remove").disabled = !layer();
    effectSelect.disabled=effectAdd.disabled=busy;
    $("#image-copy").disabled = !layer() || busy;
    $("#image-paste").disabled = !imageCopy || busy;
    $("#back").disabled = !layer() || project.layers[0] === layer();
    $("#front").disabled = !layer() || project.layers.at(-1) === layer();
    $("#seek").max = String(project.duration);
    renderRuler();
    renderScenes();
    for (const item of [...project.layers].reverse()) {
      const thumb = document.createElement("img");
      thumb.src = item.image.src;
      if (item.flipX || item.flipY) thumb.style.transform="scale("+(item.flipX?-1:1)+","+(item.flipY?-1:1)+")";
      thumb.alt = "";
      const label=document.createElement("span");
      label.textContent=item.name;
      const choice=button("","layer",()=>choose(item));
      choice.setAttribute("aria-pressed",String(item.id===selected));
      choice.append(thumb,label);
      const li=document.createElement("li");
      li.append(choice);

      $("#layers").append(li);
      const row=document.createElement("div"); row.className="track";
      row.classList.toggle("track-selected",item.id===selected);
      const name=button(item.name,"track-name",() => choose(item));
      name.title=item.name;
      name.setAttribute("aria-pressed",String(item.id===selected));
      const strip=document.createElement("div"); strip.className="track-strip";
      if (item.frames) {
        name.classList.add("effect-move-handle");
        name.title=item.name+" · 左右にドラッグして開始時刻を移動";
      }
      const range=editVisualClip(item,strip,item.frames?name:null);
      const line=document.createElement("span"); line.className="playhead";
      strip.append(range,line);
      strip.addEventListener("click",(event) => {
        const box=strip.getBoundingClientRect();
        selectedAudio=null;
        if (selected!==item.id) resetSpeech();
        selected=item.id;
        jump((event.clientX-box.left)*project.duration / box.width);
        render();
      });
      const [from,to]=clipBounds(item);
      for(const key of item.keys.filter(key=>key.time>=from&&key.time<=to)) {
        const marker=button("","mark",(event) => {
          event.stopPropagation();
          if (selected!==item.id) resetSpeech();
          selected=item.id;
          jump(key.time);
          render();
        });
        marker.dataset.time=key.time;
        marker.dataset.layer=item.id;
        marker.style.left="clamp(6px, "+percent(key.time)+"%, calc(100% - 6px))";
        marker.title=item.name+" · "+formatted(key.time)+" 秒"
          +(key.easing&&key.easing!=="linear"&&Object.hasOwn(easings,key.easing)?" · "+easings[key.easing].label:"");
        marker.setAttribute("aria-label",marker.title);
        enableMarkerDrag(marker,strip,item,key,"keys");
        strip.append(marker);
      }
      for (const key of item.costumeKeys||[]) {
        if (key.time<from || key.time>to) continue;
        const mark=button("","costume-mark",event=>{
          event.stopPropagation();choose(item);jump(key.time);
        });
        const name=key.index?item.costumes[key.index-1].name:item.name;
        mark.title=formatted(key.time)+" 秒 · コスチューム · "+name;
        mark.setAttribute("aria-label",mark.title);
        mark.style.left="clamp(5px, "+percent(key.time)+"%, calc(100% - 5px))";
        enableMarkerDrag(mark,strip,item,key,"costumeKeys");
        strip.append(mark);
      }
      for (const line of item.lines) {
        const mark = button("","speech-mark",(event) => { event.stopPropagation(); selectSpeech(item,line); });
        mark.style.left="clamp(6px, "+percent(line.time)+"%, calc(100% - 6px))";
        mark.title="セリフ · "+formatted(line.time)+" 秒 · "+line.text;
        mark.setAttribute("aria-label",mark.title);
        mark.setAttribute("aria-pressed",String(line.id===lineSelection));
        strip.append(mark);
      }
      row.append(name,strip); $("#tracks").append(row);
    }
    audio.render();
    move(time);
    checkpoint();
  }
  function paintBackground(surface,color,entry) {
    surface.fillStyle = color;
    surface.fillRect(0,0,WIDTH,HEIGHT);
    if (!entry?.image) return;
    const {image, centerX, centerY} = entry;
    if (centerX !== undefined) {
      surface.drawImage(image, WIDTH/2-centerX, HEIGHT/2-centerY);
    } else {
      const ratio = Math.max(WIDTH/image.naturalWidth,HEIGHT/image.naturalHeight);
      const width = image.naturalWidth*ratio, height = image.naturalHeight*ratio;
      surface.drawImage(image,(WIDTH-width)/2,(HEIGHT-height)/2,width,height);
    }
  }
  const scenePicker=$("#scene-backdrop"), sceneColor=$("#scene-color"), sceneFade=$("#scene-fade");
  function sceneFadeAt(index) {
    const scene=project.scenes[index];
    const next=project.scenes[index+1]?.time??project.duration;
    return Math.max(0,Math.min(scene.fade,next-scene.time));
  }
  function sceneAt(scene) {return backdrops.get(scene?.backdrop);}
  function paintBackdrop(surface) {
    const index=project.scenes.findLastIndex(scene=>scene.time<=time);
    if (index<0) {
      paintBackground(surface,$("#background").value,selectedBackdrop);
      return;
    }
    const scene=project.scenes[index], duration=sceneFadeAt(index);
    const blend=duration?(time-scene.time)/duration:1;
    if (blend>=1) {
      paintBackground(surface,scene.color,sceneAt(scene));
      return;
    }
    const previous=project.scenes[index-1];
    paintBackground(surface,previous?.color??$("#background").value,previous?sceneAt(previous):selectedBackdrop);
    surface.save();
    surface.globalAlpha=blend;
    // Flatten the incoming scene so its color and image are composited only once.
    surface.drawImage(sceneSurface(scene),0,0);
    surface.restore();
  }
  const sceneImages=new WeakMap();
  function sceneSurface(scene) {
    if (!sceneImages.has(scene)) {
      const image=makeCanvas(WIDTH,HEIGHT);
      paintBackground(image.getContext("2d"),scene.color,sceneAt(scene));
      sceneImages.set(scene,image);
    }
    return sceneImages.get(scene);
  }
  function sceneName(scene) {return sceneAt(scene)?.name??"単色";}
  function renderScenes() {
    const selection=scenePicker.value;
    scenePicker.replaceChildren(new Option("単色",""),...[...backdrops].map(([id,item])=>new Option(item.name,id)));
    scenePicker.value=backdrops.has(selection)?selection:"";
    scenePicker.disabled=sceneColor.disabled=sceneFade.disabled=$("#scene-add").disabled=busy||backdropLoading;
    const host=$("#scene-track");
    host.replaceChildren();
    if (!project.scenes.length) return;
    const row=document.createElement("div"), strip=document.createElement("div");
    row.className="track";
    strip.className="track-strip";
    const title=document.createElement("span");
    title.className="track-name";
    title.textContent="背景";
    const head=document.createElement("span");
    head.className="playhead";
    strip.append(head);
    strip.addEventListener("click",event=>{
      const box=strip.getBoundingClientRect();
      jump((event.clientX-box.left)*project.duration/box.width);
    });
    for (const scene of project.scenes) {
      const mark=button(sceneName(scene),"scene-marker",event=>{
        event.stopPropagation();jump(scene.time);
      });
      mark.title=formatted(scene.time)+" 秒 · "+sceneName(scene);
      mark.dataset.time=scene.time;
      mark.style.left=percent(scene.time)+"%";
      strip.append(mark);
    }
    row.append(title,strip);host.append(row);
  }
  function loadSceneFields() {
    const scene=project.scenes.find(scene=>scene.time===time);
    if (!scene) return;
    scenePicker.value=scene.backdrop;
    sceneColor.value=scene.color;
    sceneFade.value=scene.fade;
  }
  $("#scene-add").addEventListener("click",async ()=>{
    if (busy||backdropLoading) return;
    if (!Number.isFinite(sceneFade.valueAsNumber)||sceneFade.valueAsNumber<0||sceneFade.valueAsNumber>10) {
      message("クロスフェードの長さは0〜10秒で指定してください。",true);return;
    }
    const at=Math.min(snap(time),MAX_DURATION-.01);
    const scene={time:at,backdrop:scenePicker.value,color:sceneColor.value,fade:snap(sceneFade.valueAsNumber)};
    pause();busy=true;render();
    try {
      const entry=sceneAt(scene);
      if(entry&&!entry.image) entry.image=await decode(entry.url);
      project.scenes=project.scenes.filter(item=>item.time!==at).concat(scene).sort((a,b)=>a.time-b.time);
      project.duration=Math.min(MAX_DURATION,Math.max(project.duration,snap(at+Math.max(.01,scene.fade))));
      $("#duration").value=project.duration;
      time=at;dirty=true;
    } catch(error) {message(error.message,true);}
    finally {busy=false;render();}
  });
  $("#scene-delete").addEventListener("click",()=>{
    if(busy) return;
    pause();project.scenes=project.scenes.filter(scene=>scene.time!==time);
    dirty=true;render();
  });
  function addBackdrop(entry,id=String(++backdropId)) {
    backdropId=Math.max(backdropId,Number(id));
    backdrops.set(id,entry);
    const option = document.createElement("option");
    option.value = id;
    option.textContent = entry.name;
    $("#backdrop").append(option);
    return id;
  }
  function replaceBackdrops(entries,id) {
    backdrops.clear();
    const picker=$("#backdrop");
    while(picker.options.length>1) picker.remove(1);
    backdropId=0;
    entries.forEach((item,key)=>addBackdrop({...item},key));
    picker.value=id||"";
    selectedBackdrop=backdrops.get(id)||null;
  }
  async function chooseBackdrop(id) {
    const request = ++backdropRequest;
    $("#backdrop").value = id;
    const entry = backdrops.get(id);
    backdropLoading = Boolean(entry && !entry.image);
    $("#export").disabled = busy || backdropLoading || !playable();
    renderDraftControls();
    try {
      if (entry && !entry.image) entry.image = await decode(entry.url);
      if (request !== backdropRequest) return false;
      selectedBackdrop = entry || null;
      paint();
      return true;
    } catch (error) {
      if (request === backdropRequest) {
        $("#backdrop").value = [...backdrops.entries()].find(([,value]) => value === selectedBackdrop)?.[0] || "";
        message(error.message,true);
      }
      return false;
    } finally {
      if (request === backdropRequest) {
        backdropLoading = false;
        $("#export").disabled = busy || !playable();
        renderDraftControls();
      }
    }
  }
  function makeCanvas(width,height) {
    const c=document.createElement("canvas"); c.width=width; c.height=height; return c;
  }
  async function pixels(c) {
    const blob=await new Promise((resolve,reject) => c.toBlob((value) => {
      if (value) resolve(value); else reject(new Error("PNG画像を作成できませんでした。"));
    },"image/png"));
    return new Uint8Array(await blob.arrayBuffer());
  }
  function decode(url) {
    return new Promise((resolve,reject) => {
      const image=new Image();
      image.onload=() => resolve(image);
      image.onerror=() => reject(new Error("画像を読み込めませんでした。"));
      image.src=url;
    });
  }
  async function makeLayer(c,name,keys) {
    return {id:++identity,name,width:c.width,height:c.height,keys,lines:[],bytes:await pixels(c),
      image:await decode(c.toDataURL("image/png"))};
  }
  async function importImage(file, at) {
    if (/\.svgz?$/i.test(file.name)||file.type==="image/svg+xml") {
      const source=/\.svgz$/i.test(file.name)
        ?await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).text()
        :await file.text();
      const {svg,shapes,width,height}=AnimationVector.importSvg(source);
      const image=await decode("data:image/svg+xml,"+encodeURIComponent(svg));
      const name=file.name.replace(/\.[^.]+$/,"")||"ベクター画像";
      return {id:++identity,name,shapes,width,height,image,bytes:new TextEncoder().encode(svg),
        dataFormat:"svg",keys:[{...defaults,time:at}],lines:[]};
    }
    const source=URL.createObjectURL(file);
    try {
      const image=await decode(source);
      if (!image.naturalWidth || !image.naturalHeight) throw new Error("画像のサイズを読み取れませんでした。");
      const ratio=Math.min(1,WIDTH/image.naturalWidth,HEIGHT/image.naturalHeight);
      const c=makeCanvas(Math.max(1,Math.round(image.naturalWidth*ratio)),Math.max(1,Math.round(image.naturalHeight*ratio)));
      c.getContext("2d").drawImage(image,0,0,c.width,c.height);
      return await makeLayer(c,file.name.replace(/\.[^.]+$/,"") || "画像",[{...defaults,time:at}]);
    } finally { URL.revokeObjectURL(source); }
  }

  function changeOrder(direction) {
    const index=project.layers.indexOf(layer());
    const neighbor=index+direction;
    if (index < 0 || neighbor < 0 || neighbor >= project.layers.length) return;
    [project.layers[index],project.layers[neighbor]]=[project.layers[neighbor],project.layers[index]];
    dirty=true;
    render();
  }
  function save(blob,name) {
    const url=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=url; a.download=name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url),30000);
  }
  canvas.addEventListener("pointerdown",(event) => {
    if (event.button!==0 || drag) return;
    const point=stagePoint(event);
    const item=hitImage(point);
    if (!item) return;
    event.preventDefault();
    document.activeElement?.blur();
    jump(time);
    choose(item);
    const pose=sample(item,time);
    drag={id:event.pointerId,item,point,pose,moved:false};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove",(event) => {
    if (!drag || drag.id!==event.pointerId) return;
    const point=stagePoint(event);
    const dx=point.x-drag.point.x, dy=point.y-drag.point.y;
    if (!drag.moved && Math.abs(dx)+Math.abs(dy)<2) return;
    drag.moved=true;
    canvas.classList.add("dragging");
    updateKey(drag.item,{x:snap(nearest(drag.pose.x+dx,-240,240)),
      y:snap(nearest(drag.pose.y+dy,-180,180))});
    paint();
    inspector();
  });
  function endDrag(event) {
    if (!drag || drag.id!==event.pointerId) return;
    const changed=drag.moved;
    drag=null;
    canvas.classList.remove("dragging");
    if (changed) render();
  }
  canvas.addEventListener("pointerup",endDrag);
  canvas.addEventListener("pointercancel",endDrag);
  canvas.addEventListener("lostpointercapture",endDrag);
  canvas.addEventListener("wheel",(event) => {
    if (drag || event.deltaY===0 || event.ctrlKey) return;
    const item=hitImage(stagePoint(event));
    if (!item) return;
    event.preventDefault();
    document.activeElement?.blur();
    jump(time);
    choose(item);
    const distance=event.deltaMode===1 ? event.deltaY*16
      : event.deltaMode===2 ? event.deltaY*HEIGHT : event.deltaY;
    const angle=sample(item,time).angle+nearest(distance/12,-15,15);
    addKey(item,{angle:snap(nearest(angle,-3600,3600))});
  },{passive:false});
  $("#seek").addEventListener("input",(e) => jump(+e.target.value));
  $("#play").addEventListener("click",play);

  $("#background").addEventListener("input",() => {dirty=true;renderSaveState();paint();});
  $("#background").addEventListener("change",checkpoint);
  for (const preset of globalThis.StudioBackdrops || []) {
    addBackdrop({...preset,preset:true,url:"data:image/svg+xml;base64,"+preset.base64});
  }
  $("#backdrop").addEventListener("change",async (event) => {
    if (await chooseBackdrop(event.target.value)) {dirty=true;checkpoint();}
    else historyButtons();
  });
  $("#backdrop-files").addEventListener("change",async (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length || busy) return;
    busy = true;
    render();
    const failed = [];
    let last = "";
    try {
      for (const file of files) {
        const url = URL.createObjectURL(file);
        try {
          const image = await decode(url);
          if (!image.naturalWidth || !image.naturalHeight) throw new Error("画像のサイズを読み取れませんでした。");
          last = addBackdrop({name:file.name.replace(/\.[^.]+$/,"") || "追加した背景",image,file});
          dirty = true;
        } catch { failed.push(file.name); }
        finally { URL.revokeObjectURL(url); }
      }
      if (last) await chooseBackdrop(last);
      if (failed.length) message("読み込めなかった背景画像: "+failed.join("、"),true);
      else message(files.length+" 枚の背景画像を追加しました。");
    } finally {busy=false; render();}
  });
  function renderSaveState() {
    const clock=savedAt?new Date(savedAt).toLocaleTimeString("ja-JP",{hour:"2-digit",minute:"2-digit"}):"";
    $("#save-state").textContent=dirty?"未保存の変更あり":savedAt
      ?(savedFile?"編集ファイル保存済み ":"保存済み ")+clock:"";
  }
  window.addEventListener("beforeunload",event=>{
    if (!dirty) return;
    event.preventDefault();
    event.returnValue="";
  });
  function renderDraftControls() {
    draftSave.disabled=draftList.disabled=busy||backdropLoading;
    draftSave.textContent=activeDraft?"このブラウザの保存を更新":"このブラウザに保存";
  }
  function draftSnapshot() {
    return {
      title:$("#title").value,duration:project.duration,time,selected,backgroundColor:$("#background").value,
      backdrop:$("#backdrop").value,backdrops:[...backdrops]
        .filter(([,item])=>item.file).map(([id,{name,file}])=>({id,name,file})),
      layers:project.layers.map(({image,frames,effectLoop,costumes,...asset})=>({
        ...asset,costumes:costumes?.map(({image,...costume})=>costume)
      })),audio:audio.snapshot(),
      scenes:project.scenes.map(scene=>({...scene}))
    };
  }
  function loadBlob(blob) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(blob);
    }).then(decode);
  }
  async function restoreDraft(data) {
    if(!Number.isFinite(data?.duration)||data.duration<0.1||data.duration>MAX_DURATION||
        !Array.isArray(data.layers)||!Array.isArray(data.audio)||!Array.isArray(data.backdrops)||
        !Array.isArray(data.scenes??[])) {
      throw new Error("一時保存の作品データが壊れています。");
    }
    // Rebuild assets before changing the active project.
    const [layers,custom]=await Promise.all([
      Promise.all(data.layers.map(async asset=>{
        if (asset.effect) {
          const effect=await AnimationEffects.load(asset.effect,asset.effectColor,asset.effectTilt);
          return {...asset,...effect,effectDuration:asset.effectDuration??AnimationEffects.duration(asset.effect)};
        }
        const mime=asset.dataFormat==="svg"?"image/svg+xml":"image/png";
        const costumes=asset.costumes?await Promise.all(asset.costumes.map(async costume=>({
          ...costume,image:await loadBlob(new Blob([costume.bytes],{
            type:costume.dataFormat==="svg"?"image/svg+xml":"image/png"
          }))
        }))):undefined;
        const restored={...asset,costumes,image:await loadBlob(new Blob([asset.bytes],{type:mime}))};
        normalizeCostumeNames(restored);
        return restored;
      })),
      Promise.all(data.backdrops.map(async ({id,name,file})=>
        [id,{name,file,image:await loadBlob(file)}]))
    ]);
    const sounds=audio.restore(data.audio);
    const presets=[...backdrops].filter(([,item])=>item.preset);
    const restoredBackdrops=new Map([...presets,...custom]);
    const backdrop=restoredBackdrops.get(data.backdrop);
    if(data.backdrop&&!backdrop)throw new Error("一時保存の背景が見つかりません。");
    if(backdrop&&!backdrop.image)backdrop.image=await decode(backdrop.url);
    const scenes=(data.scenes??[]).map(scene=>({...scene})).sort((a,b)=>a.time-b.time);
    for (const id of new Set(scenes.map(scene=>scene.backdrop).filter(Boolean))) {
      const entry=restoredBackdrops.get(id);
      if (!entry) throw new Error("場面の背景画像が見つかりません。");
      if (!entry.image) entry.image=await decode(entry.url);
    }

    replaceBackdrops(restoredBackdrops,data.backdrop);
    $("#background").value=data.backgroundColor;
    project.layers=layers;
    project.audio=sounds;
    project.scenes=scenes;
    clearHistory();
    selectedAudio=null;
    project.duration=data.duration;
    $("#title").value=data.title;
    inspectorMode="motion";
    $("#duration").value=data.duration;
    selected=layers.some(item=>item.id===data.selected)?data.selected:null;
    identity=Math.max(0,...layers.map(item=>item.id));
    lineIdentity=Math.max(0,...layers.flatMap(item=>item.lines.map(line=>line.id)));
    time=nearest(Number(data.time)||0,0,data.duration);
    resetSpeech();
    loadSceneFields();
    dirty=false;
  }
  function draftMessage(text,error=false) {
    message(text,error);
    if(draftDialog.open) $("#draft-dialog-status").textContent=text;
  }
  function renderDraftList() {
    const list=$("#draft-entries");
    list.replaceChildren();
    $("#draft-empty").hidden=Boolean(drafts.length)||busy;
    $("#draft-close").disabled=busy;
    $("#draft-save-new").disabled=busy;
    $("#project-download").disabled=$("#project-upload").disabled=busy;
    for(const item of drafts) {
      const row=document.createElement("li");
      row.className="draft-entry";
      row.dataset.draftId=item.id;
      const info=document.createElement("div");
      const name=document.createElement("strong");
      name.textContent=item.title.trim()||"無題の作品";
      const date=document.createElement("p");
      date.className="muted";
      date.textContent=new Date(item.savedAt).toLocaleString("ja-JP")+(item.id===activeDraft?" · 編集中":"");
      info.append(name,date);
      const actions=document.createElement("div");
      actions.className="actions";
      const open=button("読み込む","",()=>{
        if(dirty&&!window.confirm("現在の編集を選んだ作品に置き換えますか？"))return;
        withDraft(async()=>{
          await restoreDraft(await AnimationDraft.load(item.id));
          activeDraft=item.id;
          savedAt=item.savedAt;
          savedFile=false;
          draftDialog.close();
          draftMessage(name.textContent+" を読み込みました。");
        });
      });
      const del=button("削除","",()=>{
        if(!window.confirm("「"+name.textContent+"」の一時保存を削除しますか？"))return;
        withDraft(async()=>{
          await AnimationDraft.remove(item.id);
          if(activeDraft===item.id) {
            activeDraft=null;savedAt=null;savedFile=false;dirty=true;
          }
          drafts=drafts.filter(row=>row.id!==item.id);
          draftMessage(name.textContent+" の一時保存を削除しました。");
        });
      });
      open.setAttribute("aria-label",name.textContent+"を読み込む");
      del.setAttribute("aria-label",name.textContent+"を削除");
      open.disabled=del.disabled=busy;
      actions.append(open,del);
      row.append(info,actions);
      list.append(row);
    }
  }
  async function withDraft(operation) {
    if(busy||backdropLoading)return;
    if($("#audio-files").disabled) {
      draftMessage("音声を読み込んでいます。完了後に操作してください。",true);
      return;
    }
    pause();
    busy=true;
    const editor=$("main");
    editor.inert=true;
    render();if(draftDialog.open)renderDraftList();
    try { await operation(); }
    catch(error) { draftMessage(error.name==="QuotaExceededError"?"ブラウザの空き容量が足りません。":error.message,true); }
    finally {
      editor.inert=false;busy=false;render();
      if(draftDialog.open)renderDraftList();
      else loadSceneFields();
    }
  }
  async function storeDraft(id) {
    const row=await AnimationDraft.save(draftSnapshot(),id);
    activeDraft=row.id;savedAt=row.savedAt;savedFile=false;
    drafts=[row,...drafts.filter(item=>item.id!==row.id)];
    dirty=false;
    draftMessage(id?"一時保存を更新しました。":"作品を一時保存しました。");
  }
  draftSave.addEventListener("click",()=>withDraft(()=>storeDraft(activeDraft)));
  $("#draft-save-new").addEventListener("click",()=>withDraft(()=>storeDraft(null)));
  $("#draft-close").addEventListener("click",()=>draftDialog.close());
  $("#project-download").addEventListener("click",()=>withDraft(async()=>{
    const snapshot=draftSnapshot();
    const file=await AnimationProjectFile.pack(snapshot);
    const name=(snapshot.title.trim()||"アニメーション").replace(/[<>:"/\\|?*]/g,"_");
    save(file,name+".sfm.json");
    draftMessage("編集ファイルを書き出しました。");
  }));
  $("#project-upload").addEventListener("change",event=>{
    const file=event.target.files[0];
    event.target.value="";
    if (!file || (dirty&&!window.confirm("現在の編集をファイルの作品に置き換えますか？"))) return;
    withDraft(async()=>{
      await restoreDraft(await AnimationProjectFile.unpack(file));
      activeDraft=null;savedAt=Date.now();savedFile=true;
      draftDialog.close();
      draftMessage("編集ファイルを読み込みました。");
    });
  });
  draftDialog.addEventListener("cancel",event=>{if(busy)event.preventDefault();});
  draftList.addEventListener("click",()=>{
    if(busy||backdropLoading)return;
    pause();
    draftDialog.showModal();
    $("#draft-dialog-status").textContent="";
    renderDraftList();
    withDraft(async()=>{drafts=await AnimationDraft.list();});
  });
  $("#title").addEventListener("input",()=>{dirty=true;renderSaveState();});
  $("#title").addEventListener("change",() => {dirty=true;checkpoint();});
  $("#duration").addEventListener("change",(e) => {
    pause();
    const last=Math.max(0.1,...project.layers.flatMap(item=>[
      item.clipEnd??(item.frames?effectEnd(item):Math.max(...item.keys.map(key=>key.time),...(item.costumeKeys||[]).map(key=>key.time))),...item.lines.map(lineEnd)
    ]),...project.audio.map(audio.endOf),...project.scenes.map(scene=>Math.min(MAX_DURATION,snap(scene.time+.01))));
    project.duration=snap(nearest(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : project.duration,last,MAX_DURATION));
    e.target.value=project.duration;
    dirty=true;
    render();
  });
  function placeEffect(item, at) {
    const latest=snap(MAX_DURATION-item.effectDuration);
    item.effectStart=Math.min(at,latest);
    project.duration=Math.max(project.duration,effectEnd(item));
    $("#duration").value=project.duration;
    return item.effectStart;
  }
  async function addEffect(kind) {
    if (busy) return;
    pause();
    const at=snap(time);
    busy=true;
    render();
    try {
      const asset=await AnimationEffects.load(kind);
      const item={...asset,name:AnimationEffects.name(kind),effectDuration:AnimationEffects.duration(kind),
        id:++identity,keys:[],lines:[]};
      const start=placeEffect(item,at);
      item.keys=[{...defaults,time:start}];
      project.layers.push(item);
      selected=item.id;
      time=start;
      resetSpeech();
      dirty=true;
      message(item.name+"を "+formatted(start)+" 秒に追加しました。");
    } catch (error) {message(error.message,true);}
    finally {busy=false;render();}
  }
  effectAdd.addEventListener("click",()=>addEffect(effectSelect.value));
  async function addImages(files) {
    if (!files.length || busy) return;
    pause();
    const at=snap(time);
    busy=true; render();
    let added=0;
    const bad=[];
    try {
      for (const file of files) {
        try {
          const item=await importImage(file,at);
          project.layers.push(item); selected=item.id; resetSpeech(); added++; dirty=true;
        } catch { bad.push(file.name); }
      }
      message(added+" 枚追加しました。"+(bad.length ? " 読み込めなかった画像: "+bad.join("、") : ""), Boolean(bad.length));
    } finally {busy=false; render();}
  }
  $("#images").addEventListener("change",event=>{
    const files=[...event.target.files];
    event.target.value="";
    addImages(files);
  });
  function copyImage() {
    const item=layer();
    if(!item||busy)return;
    const {name,bytes,image,width,height,dataFormat,shapes,effect,effectColor,effectTilt,effectLoop,effectDuration,frames,flipX,flipY}=item;
    imageCopy={name,bytes,image,width,height,dataFormat,effect,effectColor,effectTilt,effectLoop,effectDuration,frames,flipX,flipY,shapes:shapes ? structuredClone(shapes) : undefined,
      costumes:item.costumes,costumeIndex:costumeAt(item,time),pose:sample(item,time)};
    imagePasteCount=0;
    $("#image-paste").disabled=false;
    message("画像素材をコピーしました。");
  }
  function pasteImage() {
    if(!imageCopy||busy)return;
    pause();
    const {pose,shapes,costumeIndex,...asset}=imageCopy, offset=10*(1+imagePasteCount++%6);
    const place=(value,max)=>snap(nearest(value+(value+offset<=max?offset:-offset),-max,max));
    const item={...asset,id:++identity,name:asset.name+" のコピー",shapes:shapes?structuredClone(shapes):undefined,
      keys:[{...pose,time:snap(time),x:place(pose.x,WIDTH/2),y:place(pose.y,HEIGHT/2),visible:true}],lines:[]};
    if (item.frames) {
      time=placeEffect(item,snap(time));
      item.keys[0].time=time;
    }
    if (costumeIndex) item.costumeKeys=[{time:snap(time),index:costumeIndex}];
    normalizeCostumeNames(item);
    project.layers.push(item);
    selected=item.id;resetSpeech();dirty=true;render();
    message(item.frames?"エフェクトを貼り付けました。":"画像素材を貼り付けました。");
  }
  function editingText(event) {
    return Boolean(document.querySelector("dialog[open]")||
      event.target.closest?.("input,textarea,select,[contenteditable]"));
  }
  $("#image-copy").addEventListener("click",copyImage);
  $("#image-paste").addEventListener("click",pasteImage);
  document.addEventListener("keydown",event=>{
    if(!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||editingText(event)||busy)return;
    const key=event.key.toLowerCase();
    if(key==="c"&&layer()) {event.preventDefault();copyImage();}
    if(key==="v"&&imageCopy){
      clearTimeout(pasteFallback);
      // Prefer the browser paste event for external images. An empty system
      // clipboard can produce no paste event, so keep internal paste available.
      pasteFallback=setTimeout(()=>{
        if(!document.querySelector("dialog[open]"))pasteImage();
      },120);
    }
  });
  document.addEventListener("paste",event=>{
    clearTimeout(pasteFallback);
    if(editingText(event)||busy)return;
    const images=[...(event.clipboardData?.items||[])].filter(item=>item.kind==="file"&&item.type.startsWith("image/"))
      .map(item=>item.getAsFile()).filter(Boolean);
    if(images.length) {event.preventDefault();addImages(images);}
    else if(imageCopy) {event.preventDefault();pasteImage();}
  });
  $("#vector-new").addEventListener("click",() => { pause(); vector.open(); });
  $("#vector-edit").addEventListener("click",() => {
    const item=layer();
    if (item) openCostume(item,costumeAt(item,time));
  });
  $("#back").addEventListener("click",() => changeOrder(-1));
  $("#front").addEventListener("click",() => changeOrder(1));
  $("#remove").addEventListener("click",() => {
    if (!layer()) return;
    const i=project.layers.indexOf(layer());
    project.layers.splice(i,1);
    selected=project.layers[Math.min(i,project.layers.length-1)]?.id ?? null;
    resetSpeech();
    if(!playable()) pause();
    dirty=true;
    render();
  });
  for (const button of flipControls) {
    button.addEventListener("click",()=>{
      const item=layer(), axis=button.dataset.layerFlip;
      if (busy || !(item?.shapes||item?.effect)) return;
      pause();
      item[axis]=!item[axis];
      dirty=true;
      render();
    });
  }
  $("#effect-duration").addEventListener("change",event=>{
    const item=layer(), input=event.target;
    if (!item?.effect || busy) return;
    const value=input.valueAsNumber;
    if (!Number.isFinite(value)) {input.value=item.effectDuration;return;}
    pause();
    const oldEnd=effectEnd(item);
    item.effectDuration=snap(nearest(value,+input.min,+input.max));
    const end=effectEnd(item);
    if (item.clipStart!==undefined && item.clipStart>=end) delete item.clipStart;
    if (item.clipEnd!==undefined) item.clipEnd=item.clipEnd===oldEnd?end:Math.min(item.clipEnd,end);
    project.duration=Math.max(project.duration,effectEnd(item));
    $("#duration").value=project.duration;
    dirty=true;
    render();
  });
  async function changeEffectStyle(item,color,tilt,status) {
    if (busy) return;
    pause();
    busy=true;
    render();
    try {
      const asset=await AnimationEffects.load(item.effect,color,tilt);
      if (project.layers.includes(item)) {
        Object.assign(item,asset);
        dirty=true;
        message(AnimationEffects.name(item.effect)+"の"+status+"を変更しました。");
      }
    } catch (error) {message(error.message,true);}
    finally {busy=false;render();}
  }
  $("#effect-color").addEventListener("change",event=>{
    const item=layer(), color=event.target.value;
    if (item?.effect && color!==item.effectColor) changeEffectStyle(item,color,item.effectTilt,"色");
  });
  for (const control of tiltControls) {
    control.addEventListener("input",()=>{control.nextElementSibling.value=control.value+"°";});
    control.addEventListener("change",()=>{
      const item=layer(), axis=control.dataset.effectTilt, angle=control.valueAsNumber;
      if (item?.effectTilt && angle!==item.effectTilt[axis]) {
        changeEffectStyle(item,item.effectColor,{...item.effectTilt,[axis]:angle},"立体角度");
      }
    });
  }
  $("#layer-name").addEventListener("change",(e) => {
    if (!layer()) return;
    layer().name=e.target.value.trim() || "画像";
    normalizeCostumeNames(layer());
    dirty=true; render();
  });
  keyEasing.addEventListener("change",()=>{
    const item=layer(), key=exactKey(item);
    if (!key||key===item.keys.at(-1)||busy) return;
    pause();
    key.easing=keyEasing.value;
    dirty=true;render();
  });
  $("#add-key").addEventListener("click",() => { if (layer()) { pause(); addKey(layer()); } });
  $("#remove-key").addEventListener("click",() => {
    const item=layer(), key=exactKey(item);
    if (!key || item.keys.length<2) return;
    item.keys=item.keys.filter((k) => k!==key); dirty=true; render();
  });
  for (const input of inputs) input.addEventListener("change",() => {
    const item=layer(); if (!item) return;
    pause();
    if (input.type!=="checkbox" && !Number.isFinite(input.valueAsNumber)) {
      input.value=String(snap(sample(item,time)[input.dataset.prop])); return;
    }
    const value=input.type==="checkbox" ? input.checked : nearest(input.valueAsNumber,+input.min,+input.max);
    if(input.type!=="checkbox") input.value=String(value);
    addKey(item,{[input.dataset.prop]:value});
  });
  $("#speech-add").addEventListener("click",saveSpeech);
  $("#speech-new").addEventListener("click",() => { resetSpeech(); render(); });
  async function exportArtwork(item) {
    if (!item.flipX&&!item.flipY) return item;
    const {width,height,flipX,flipY}=item;
    const sx=flipX?-1:1, sy=flipY?-1:1, tx=flipX?width:0, ty=flipY?height:0;
    if (item.frames) {
      const orientation=Number(flipX||false)+2*Number(flipY||false);
      const frames=await Promise.all(item.frames.map(frame=>{
        let variants=mirroredFrames.get(frame);
        if (!variants) {
          variants=new Map();
          mirroredFrames.set(frame,variants);
        }
        if (!variants.has(orientation)) {
          const image=makeCanvas(width,height), surface=image.getContext("2d");
          surface.setTransform(sx,0,0,sy,tx,ty);
          surface.drawImage(frame.image,0,0);
          variants.set(orientation,pixels(image).then(bytes=>({bytes})).catch(error=>{
            variants.delete(orientation);
            throw error;
          }));
        }
        return variants.get(orientation);
      }));
      return {...item,frames};
    }
    const costumes=item.costumes?await Promise.all(item.costumes.map(async costume=>{
      const x=flipX?costume.width:0, y=flipY?costume.height:0;
      if (costume.dataFormat==="svg") return {...costume,bytes:mirrorSvg(costume.bytes,sx,sy,x,y)};
      const canvas=makeCanvas(costume.width,costume.height), surface=canvas.getContext("2d");
      surface.setTransform(sx,0,0,sy,x,y);
      surface.drawImage(costume.image,0,0);
      return {...costume,bytes:await pixels(canvas)};
    })):undefined;
    return {...item,costumes,bytes:mirrorSvg(item.bytes,sx,sy,tx,ty)};
  }
  function mirrorSvg(bytes,sx,sy,tx,ty) {
    const source=new TextDecoder().decode(bytes);
    const svg=new DOMParser().parseFromString(source,"image/svg+xml").documentElement;
    const transform=svg.ownerDocument.createElementNS(svg.namespaceURI,"g");
    transform.setAttribute("transform","matrix("+[sx,0,0,sy,tx,ty].join(" ")+")");
    for (const child of [...svg.children]) if (child.localName!=="defs") transform.append(child);
    svg.append(transform);
    return new TextEncoder().encode(new XMLSerializer().serializeToString(svg));
  }
  $("#export").addEventListener("click",async () => {
    if (busy || backdropLoading || !playable()) return;
    busy=true; pause(); render();
    try {
      const backdrop=makeCanvas(WIDTH,HEIGHT);
      const backdropName=selectedBackdrop?.name || "背景";
      paintBackground(backdrop.getContext("2d"),$("#background").value,selectedBackdrop);
      const bytes=await pixels(backdrop);
      const sceneLayers=await Promise.all(project.scenes.map(async (scene,index)=>{
        const fade=sceneFadeAt(index);
        const keys=[{...defaults,time:scene.time,opacity:fade?0:100}];
        if (fade) keys.push({...defaults,time:scene.time+fade});
        return {name:"背景 · "+sceneName(scene),width:WIDTH,height:HEIGHT,keys,lines:[],
          bytes:await pixels(sceneSurface(scene))};
      }));
      const layers=[...sceneLayers,...await Promise.all(project.layers.map(exportArtwork))];
      const blob=exportProject({...project,layers},bytes,backdropName);
      const title=($("#title").value.trim() || "アニメーション").replace(/[<>:"/\\|?*\u0000-\u001f]/g,"_");
      save(blob,title+".sb3");
      message("書き出しました。Scratchで読み込み、緑の旗で再生できます。");
    } catch (error) { message(error.message,true); }
    finally { busy=false; render(); }
  });
  render();
})();




