/* Scratch project generation and dependency-free ZIP export. */
((root) => {
  const WIDTH = 480, HEIGHT = 360, FPS = 24, MAX_DURATION = 600;
  const encoder = new TextEncoder();
  const nearest = (value, min, max) => Math.min(max, Math.max(min, value));
  const round = (value) => Math.round(value * 1000) / 1000;

  const easings={
    linear:{label:"一定",apply:t=>t},
    easeIn:{label:"ゆっくり始める",apply:t=>t*t},
    easeOut:{label:"ゆっくり止まる",apply:t=>1-(1-t)*(1-t)},
    easeInOut:{label:"両端をゆっくり",apply:t=>t*t*(3-2*t)},
    step:{label:"瞬間移動",apply:()=>0}
  };
  function sample(layer, time) {
    const keys = layer.keys;
    if (time < keys[0].time) return { ...keys[0], visible: false };
    const end = keys.findIndex((key) => key.time > time);
    if (end < 0) return { ...keys[keys.length - 1] };
    const a = keys[end - 1], b = keys[end];
    const fraction=(time-a.time)/(b.time-a.time);
    const curve=Object.hasOwn(easings,a.easing)?easings[a.easing]:easings.linear;
    const weight=curve.apply(fraction);
    const mix = (name) => a[name] + (b[name] - a[name]) * weight;
    return { x: mix("x"), y: mix("y"), scale: mix("scale"), angle: mix("angle"),
      opacity: mix("opacity"), visible: a.visible };
  }

  function costumeAt(layer,time) {
    return layer.costumeKeys?.findLast(key=>key.time<=time)?.index??0;
  }

  function sampleVisual(layer,time) {
    const pose=sample(layer,time);
    if (time<(layer.clipStart??0) || time>=(layer.clipEnd??Infinity)) return {...pose,visible:false,costume:1};
    if (!layer.frames) return {...pose,costume:costumeAt(layer,time)+1};
    const elapsed=time-layer.effectStart;
    const duration=layer.effectDuration;
    if (elapsed<0 || elapsed>=duration-0.0000001) return {...pose,visible:false,costume:1};
    const count=layer.frames.length;
    if (!layer.effectLoop) {
      const index=Math.min(count-1,Math.floor(elapsed/duration*count+0.000001));
      return {...pose,costume:index+1};
    }
    const index=Math.floor(elapsed*FPS+0.000001)%count;
    const fadeIn=Math.min(.18,duration*.25), fadeOut=Math.min(.35,duration*.4);
    const envelope=Math.min(1,.12+.88*elapsed/fadeIn,(duration-elapsed)/fadeOut);
    return {...pose,costume:index+1,opacity:pose.opacity*envelope};
  }

  const VOICE_STEP = 0.05;
  const voiceBank = root.StudioVoices || [];
  const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ja") : null;
  const characters = (text) => segmenter ? Array.from(segmenter.segment(text), (item) => item.segment) : Array.from(text);
  const lineEnd = (line) => round(line.time + characters(line.text).length * VOICE_STEP + line.hold);
  function speechCues(layer) {
    return (layer.lines || []).flatMap((line) => {
      let caption = "";
      const start = characters(line.text).map((character, index) => {
        caption += character;
        return {time:round(line.time + index * VOICE_STEP),text:caption,voice:line.voice};
      });
      return [...start,{time:lineEnd(line),text:"",voice:0}];
    }).sort((a,b) => a.time - b.time || Number(Boolean(a.text)) - Number(Boolean(b.text)));
  }
  function md5(bytes) {
    const data = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
    data.set(bytes);
    data[bytes.length] = 128;
    const view = new DataView(data.buffer);
    view.setUint32(data.length - 8, bytes.length * 8, true);
    view.setUint32(data.length - 4, Math.floor(bytes.length / 0x20000000), true);
    const shifts = [[7,12,17,22],[5,9,14,20],[4,11,16,23],[6,10,15,21]];
    const constants = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32));
    const hash = [0x67452301,0xefcdab89,0x98badcfe,0x10325476];
    for (let chunk = 0; chunk < data.length; chunk += 64) {
      let [a,b,c,d] = hash;
      for (let i = 0; i < 64; i++) {
        const group = i >>> 4;
        const f = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][group];
        const word = [i, (5*i+1)%16, (3*i+5)%16, (7*i)%16][group];
        const sum = (a + f + constants[i] + view.getInt32(chunk + 4*word, true)) | 0;
        const shift = shifts[group][i % 4];
        [a,b,c,d] = [d, (b + ((sum << shift) | (sum >>> (32-shift)))) | 0, b, c];
      }
      [a,b,c,d].forEach((word, i) => { hash[i] = (hash[i] + word) | 0; });
    }
    const result = new DataView(new ArrayBuffer(16));
    hash.forEach((word, i) => result.setInt32(i*4, word, true));
    return [...new Uint8Array(result.buffer)].map((byte) => byte.toString(16).padStart(2,"0")).join("");
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
    for (let j = 0; j < 8; j++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
    return i;
  });
  function zip(entries) {
    const parts = [], central = [];
    let offset = 0, centralSize = 0;
    for (const [filename, bytes] of entries) {
      const name = encoder.encode(filename);
      let crc = 0xffffffff;
      for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
      crc ^= 0xffffffff;
      const local = new Uint8Array(30 + name.length), dir = new Uint8Array(46 + name.length);
      const l = new DataView(local.buffer), c = new DataView(dir.buffer);
      l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true);
      l.setUint16(12, 0x21, true);
      l.setUint32(14, crc, true); l.setUint32(18, bytes.length, true); l.setUint32(22, bytes.length, true);
      l.setUint16(26, name.length, true); local.set(name, 30);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true); c.setUint32(20, bytes.length, true); c.setUint32(24, bytes.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, offset, true); dir.set(name, 46);
      parts.push(local, bytes); central.push(dir);
      offset += local.length + bytes.length; centralSize += dir.length;
    }
    const tail = new DataView(new ArrayBuffer(22));
    tail.setUint32(0, 0x06054b50, true);
    tail.setUint16(8, entries.size, true); tail.setUint16(10, entries.size, true);
    tail.setUint32(12, centralSize, true); tail.setUint32(16, offset, true);
    return new Blob([...parts, ...central, tail.buffer], {type: "application/x.scratch.sb3"});
  }

  function splitAudio(clip) {
    const perPart=clip.rate*180;
    if(clip.samples<=perPart)return [clip];
    const count=Math.ceil(clip.samples/perPart);
    // Imported audio is a standard 44-byte-header, 16-bit mono WAV.
    return Array.from({length:count},(_,i)=>{
      const start=i*perPart,samples=Math.min(perPart,clip.samples-start);
      const bytes=new Uint8Array(44+samples*2);
      bytes.set(clip.bytes.subarray(0,44));
      bytes.set(clip.bytes.subarray(44+start*2,44+(start+samples)*2),44);
      const header=new DataView(bytes.buffer);
      header.setUint32(4,bytes.length-8,true);
      header.setUint32(40,samples*2,true);
      return {...clip,name:clip.name+" ("+(i+1)+"/"+count+")",time:clip.time+start/clip.rate,samples,bytes};
    });
  }

  function exportProject(project, background, backdropName = "背景") {
    if (!project.layers.length && !project.audio?.length) throw new Error("画像か音声を1つ以上追加してください。");
    const files = new Map();
    const count = Math.ceil(project.duration * FPS) + 1;
    function costume(name, bytes, width, height, dataFormat = "png") {
      const assetId = md5(bytes), md5ext = assetId + "." + dataFormat;
      files.set(md5ext, bytes);
      return { name, assetId, md5ext, dataFormat, bitmapResolution: 1,
        rotationCenterX: width / 2, rotationCenterY: height / 2 };
    }
    const stage = { isStage:true, name:"Stage", variables:{}, lists:{}, broadcasts:{}, blocks:{}, comments:{},
      currentCostume:0, costumes:[costume(backdropName,background,WIDTH,HEIGHT)], sounds:[], volume:100,
      layerOrder:0, tempo:60, videoTransparency:50, videoState:"off", textToSpeechLanguage:null };
    const usedNames = new Set(["Stage"]);
    const sprites = project.layers.map((layer, number) => {
      const blocks = {}, lists = {}, variables = {};
      const p = "sprite" + (number + 1) + "_";
      const variable = [ "フレーム", p+"frame" ];
      let sequence = 0;
      function make(opcode, inputs = {}, fields = {}, topLevel = false) {
        const id = p + "b" + (++sequence);
        blocks[id] = { opcode, next:null, parent:null, inputs, fields, shadow:false, topLevel };
        if (topLevel) Object.assign(blocks[id], {x:30,y:35});
        for (const input of Object.values(inputs)) {
          if (typeof input[1] === "string") blocks[input[1]].parent = id;
        }
        return id;
      }
      const edge = (keys) => {
        keys.slice(1).forEach((next, index) => {
          const prev = keys[index]; blocks[prev].next = next; blocks[next].parent = prev;
        });
        return keys[0];
      };
      const n = (v) => [1,[4,String(v)]];
      const r = (id) => [3,id,[4,"0"]];
      const b = (id) => [2,id];
      const variableInput = (field) => [3,[12,...field],[4,"0"]];
      const set = (field,value) => make("data_setvariableto",{VALUE:value},{VARIABLE:field});
      const equals = (a,z) => make("operator_equals",{OPERAND1:a,OPERAND2:z});
      const less = (a,z) => make("operator_lt",{OPERAND1:a,OPERAND2:z});
      const not = (id) => make("operator_not",{OPERAND:b(id)});
      const timer = () => r(make("sensing_timer"));
      const when = (condition, steps) => make("control_if",{CONDITION:b(condition),SUBSTACK:b(edge(steps))});
      const startup = make("event_whenflagclicked",{}, {},true);
      const direction = make("motion_setrotationstyle",{}, {STYLE:["all around",null]});
      const samples=Array.from({length:count},(_,i)=>sampleVisual(layer,Math.min(i/FPS,project.duration)));
      const values = [
        ["X座標",s=>s.x,input=>make("motion_setx",{X:input})],
        ["Y座標",s=>s.y,input=>make("motion_sety",{Y:input})],
        ["大きさ",s=>s.scale,input=>make("looks_setsizeto",{SIZE:input})],
        ["向き",s=>s.angle+90,input=>make("motion_pointindirection",{DIRECTION:input})],
        ["透明",s=>100-s.opacity,input=>make("looks_seteffectto",{VALUE:input},{EFFECT:["GHOST",null]})]
      ];
      if (layer.frames || layer.costumes?.length) {
        values.push(["コスチューム",s=>Math.max(1,s.costume),
          input=>make("looks_switchcostumeto",{COSTUME:input})]);
      }
      const rows=samples.map(s=>values.map(([,read])=>round(read(s))));
      const initialShown=Number(samples[0].visible);
      const firstVisible=samples.findIndex(s=>s.visible);
      const reset=rows[Math.max(0,firstVisible)];
      const initialization=[
        startup,direction,
        make("motion_gotoxy",{X:n(reset[0]),Y:n(reset[1])}),
        ...values.slice(2).map(([, ,apply],i)=>apply(n(reset[i+2]))),
        make(initialShown?"looks_show":"looks_hide")
      ];
      const visible=samples.map(s=>Number(s.visible));
      const visibilityChanges=visible.some(value=>value!==initialShown);
      const changes=values.map((_,i)=>i).filter(i=>rows.some((row,frame)=>visible[frame]&&row[i]!==reset[i]));
      if (!changes.length&&!visibilityChanges) {
        edge(initialization);
      } else {
        variables[variable[1]]=[variable[0],1];
        const next=["次の更新",p+"next"];
        variables[next[1]]=[next[0],-1];
        const wakeTimes=Array(count);
        let wake=-1;
        // Wait through static or hidden stretches. Use the absolute clock after
        // waking so slow Scratch frames do not introduce cumulative drift.
        for(let i=count-1;i>=0;i--){
          wakeTimes[i]=wake;
          if(i>0&&(visible[i]!==visible[i-1] ||
            (visible[i]&&changes.some(k=>rows[i][k]!==rows[i-1][k])))){
            wake=Math.min(i/FPS,project.duration);
          }
        }
        function track(label, suffix, entries) {
          const field=[label,p+suffix];
          lists[field[1]]=[label,entries];
          return ()=>r(make("data_itemoflist",{INDEX:variableInput(variable)},{LIST:field}));
        }
        const nextAt=track("次の更新時刻","wake",wakeTimes);
        const update=changes.map(i=>{
          const [name,,apply]=values[i];
          const current=track(name,"track"+i,rows.map(row=>row[i]));
          const last=["反映済みの"+name,p+"last"+i];
          variables[last[1]]=[last[0],reset[i]];
          initialization.push(set(last,n(reset[i])));
          return when(not(equals(current(),variableInput(last))),[apply(current()),set(last,current())]);
        });
        let display=update;
        if(visibilityChanges){
          const shown=["表示中",p+"shown"];
          variables[shown[1]]=[shown[0],initialShown];
          initialization.push(set(shown,n(initialShown)));
          const shownAt=track("表示","visibility",visible);
          const show=when(equals(variableInput(shown),n(0)),[make("looks_show"),set(shown,n(1))]);
          const hide=when(equals(variableInput(shown),n(1)),[make("looks_hide"),set(shown,n(0))]);
          display=[make("control_if_else",{CONDITION:b(equals(shownAt(),n(1))),
            SUBSTACK:b(edge([...update,show])),SUBSTACK2:b(hide)})];
        }
        const elapsed=make("operator_multiply",{NUM1:timer(),NUM2:n(FPS)});
        const stable=make("operator_add",{NUM1:r(elapsed),NUM2:n(0.000001)});
        const floor=make("operator_mathop",{NUM:r(stable)},{OPERATOR:["floor",null]});
        const index=make("operator_add",{NUM1:r(floor),NUM2:n(1)});
        const selectFrame=make("control_if_else",{CONDITION:b(less(timer(),n(project.duration))),
          SUBSTACK:b(set(variable,r(index))),SUBSTACK2:b(set(variable,n(count)))});
        const steps=edge([
          make("control_wait_until",{CONDITION:b(not(less(timer(),variableInput(next))))}),
          selectFrame,...display,set(next,nextAt())
        ]);
        edge([...initialization,set(variable,n(1)),set(next,nextAt()),
          make("control_repeat_until",{CONDITION:b(less(variableInput(next),n(0))),SUBSTACK:b(steps)})]);
      }
      const cues = speechCues(layer);
      const sounds = [];
      if (cues.length) {
        for (const asset of voiceBank.filter((asset) => cues.some((cue) => cue.voice === Number(asset.name)))) {
          const {base64,...sound} = asset;
          files.set(sound.md5ext,Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0)));
          sounds.push({...sound,name:"声 "+sound.name});
        }
        const speechIndex = ["セリフ位置",p+"speech_index"];
        variables[speechIndex[1]] = [speechIndex[0],1];
        const indexed = () => [3,[12,...speechIndex],[4,"1"]];
        const speech = [["セリフ時刻","time"],["セリフの文字","text"],["声番号","voice"]].map(([label, prop], i) => {
          const f = [label,p+"speech"+i];
          lists[f[1]] = [label,cues.map((cue) => cue[prop])];
          return f;
        });
        const cueItem = (i) => make("data_itemoflist",{INDEX:indexed()},{LIST:speech[i]});
        const early = make("operator_lt",{OPERAND1:timer(),OPERAND2:r(cueItem(0))});
        const reached = make("operator_not",{OPERAND:b(early)});
        const audible = make("operator_gt",{OPERAND1:r(cueItem(2)),OPERAND2:n(0)});
        const fallback = make("sound_sounds_menu",{}, {SOUND_MENU:[sounds[0]?.name || "1",null]});
        blocks[fallback].shadow = true;
        const playSound = make("sound_play",{SOUND_MENU:[3,make("operator_join",{STRING1:[1,[10,"声 "]],STRING2:r(cueItem(2))}),fallback]});
        blocks[fallback].parent = playSound;
        const steps = edge([
          make("control_wait_until",{CONDITION:b(reached)}),
          make("looks_say",{MESSAGE:[3,cueItem(1),[10,""]]}),
          make("control_if",{CONDITION:b(audible),SUBSTACK:b(playSound)}),
          make("data_changevariableby",{VALUE:n(1)},{VARIABLE:speechIndex})
        ]);
        const sayHat = make("event_whenflagclicked",{}, {},true);
        blocks[sayHat].x = 550;
        edge([sayHat,make("looks_say",{MESSAGE:[1,[10,""]]}),
          make("data_setvariableto",{VALUE:n(1)},{VARIABLE:speechIndex}),
          make("control_repeat",{TIMES:n(cues.length),SUBSTACK:b(steps)})]);
      }
      let name = layer.name.trim() || "画像";
      while (usedNames.has(name)) name += " 2";
      usedNames.add(name);
      const initial = samples[0];
      return {isStage:false, name, variables, lists, broadcasts:{}, blocks, comments:{},
        currentCostume:initial.visible?initial.costume-1:0,
        costumes:layer.frames
          ? layer.frames.map((frame,index)=>costume(layer.effect+" "+(index+1),frame.bytes,layer.width,layer.height))
          : [layer,...(layer.costumes||[])].map((asset,index)=>costume(
            layer.costumes?.length?(index+1)+" · "+asset.name:asset.name,
            asset.bytes,asset.width,asset.height,asset.dataFormat)), sounds,
        volume:100, layerOrder:number+1, visible:initial.visible, x:initial.x,y:initial.y,
        size:initial.scale,direction:initial.angle+90,draggable:false,rotationStyle:"all around"};
    });
    // A sprite has one volume setting. Reuse it only for clips that do not overlap.
    const audioLanes = [];
    const audioClips = (project.audio || []).flatMap(splitAudio).sort((a,b)=>a.time-b.time);
    for (const clip of audioClips) {
      let lane = audioLanes.find(lane=>lane.end<=clip.time);
      if (!lane) {
        lane = {end:0, clips:[]};
        audioLanes.push(lane);
      }
      lane.end = clip.time + clip.samples / clip.rate;
      lane.clips.push(clip);
    }
    const audioSprites = audioLanes.map(({clips}, index) => {
      const nodes = {}, sounds = [], soundByAsset = new Map(), soundNames = new Set();
      const n = (value) => [1,[4,String(value)]];
      const r = (id) => [3,id,[4,"0"]];
      const prefix = "audio" + (index + 1) + "_";
      const startup = prefix + "start";
      nodes[startup] = {opcode:"event_whenflagclicked",next:null,parent:null,inputs:{},fields:{},
        shadow:false,topLevel:true,x:30,y:35};
      let previous = startup;
      for (const [clipIndex,clip] of clips.entries()) {
        const assetId = md5(clip.bytes), md5ext = assetId + ".wav";
        let sound = soundByAsset.get(assetId);
        if (!sound) {
          let name = clip.name;
          for (let suffix=2;soundNames.has(name);suffix++) name = clip.name + " (" + suffix + ")";
          sound = {name,assetId,md5ext,dataFormat:"wav",format:"",rate:clip.rate,sampleCount:clip.samples};
          files.set(md5ext,clip.bytes);
          sounds.push(sound);
          soundNames.add(name);
          soundByAsset.set(assetId,sound);
        }
        const id = (key) => prefix + (clipIndex + 1) + "_" + key;
        function block(key,opcode,next,parent,inputs={},fields={},shadow=false) {
          nodes[id(key)] = {opcode,next:next ? id(next) : null,parent,inputs,fields,shadow,topLevel:false};
        }
        nodes[previous].next = id("wait");
        block("wait","control_wait_until","volume",previous,{CONDITION:[2,id("ready")]});
        block("ready","operator_not",null,id("wait"),{OPERAND:[2,id("early")]});
        block("early","operator_lt",null,id("ready"),{OPERAND1:r(id("timer")),OPERAND2:n(clip.time)});
        block("timer","sensing_timer",null,id("early"));
        block("volume","sound_setvolumeto","play",id("wait"),{VOLUME:n(clip.volume)});
        block("play","sound_play",null,id("volume"),{SOUND_MENU:[1,id("menu")]});
        block("menu","sound_sounds_menu",null,id("play"),{}, {SOUND_MENU:[sound.name,null]},true);
        previous = id("play");
      }
      let name = "音声再生 " + (index + 1);
      while (usedNames.has(name)) name += " 2";
      usedNames.add(name);
      return {isStage:false,name,variables:{},lists:{},broadcasts:{},blocks:nodes,comments:{},
        currentCostume:0,costumes:stage.costumes,sounds,volume:100,
        layerOrder:sprites.length+index+1,visible:false,x:0,y:0,size:100,
        direction:90,draggable:false,rotationStyle:"all around"};
    });
    const data = {targets:[stage,...sprites,...audioSprites],monitors:[],extensions:[],meta:{semver:"3.0.0",vm:"0.2.0",agent:"scratch film maker"}};
    files.set("project.json",encoder.encode(JSON.stringify(data)));
    return zip(files);
  }

  root.AnimationStudio = {WIDTH, HEIGHT, FPS, MAX_DURATION, nearest, sample, sampleVisual, costumeAt, easings, characters, lineEnd, speechCues, voiceBank, md5, exportProject};
})(globalThis);





