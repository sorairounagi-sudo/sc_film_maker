/* Import, preview, and edit the animation's independent audio tracks. */
((root) => {
  const RATE = 22050;
  const MAX_END = root.AnimationStudio.MAX_DURATION;

  function wav(buffer) {
    const samples = buffer.getChannelData(0);
    const bytes = new Uint8Array(44 + samples.length * 2);
    const view = new DataView(bytes.buffer);
    const write = (text, at) => {
      for (let i = 0; i < text.length; i++) bytes[at+i] = text.charCodeAt(i);
    };
    write("RIFF",0); view.setUint32(4,bytes.length-8,true); write("WAVEfmt ",8);
    view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
    view.setUint32(24,RATE,true); view.setUint32(28,RATE*2,true);
    view.setUint16(32,2,true); view.setUint16(34,16,true);
    write("data",36); view.setUint32(40,samples.length*2,true);
    for (let i = 0; i < samples.length; i++) {
      const value=Math.min(1,Math.max(-1,samples[i]));
      view.setInt16(44+i*2,Math.round(value*(value < 0 ? 32768 : 32767)),true);
    }
    return bytes;
  }
  function setup(project, {pause, refresh, message, changed, getTime, seek, editInterval, select, isSelected}) {
    project.audio = [];
    let context, generation = 0;
    const active = new Map();
    const files = document.querySelector("#audio-files");
    const rows = document.querySelector("#audio-list");
    const tracks = document.querySelector("#audio-tracks");
    const trim = AnimationAudioTrim.setup({
      stop,
      audition(clip,from,to) {
        stop();
        const ticket=generation;
        context.resume().then(()=>{
          if (ticket!==generation) return;
          startSource(clip,context.currentTime,from/RATE,(to-from)/RATE,clip.sourceBuffer);
        }).catch(()=>message("音声を試聴できませんでした。",true));
      },
      commit(clip,from,to) {
        const length=to-from;
        if (clip.time+length/RATE>MAX_END+0.000001) {
          throw new Error("音声が"+MAX_END+"秒以内に収まるように短くしてください。");
        }
        pause();
        Object.assign(clip,sliceClip(clip,from,to));
        setLength(clip);
        changed(); refresh();
        return true;
      }
    });
    const endOf = (clip) => Math.min(MAX_END, Math.ceil((clip.time+clip.duration)*100-0.000001)/100);
    const timestamp = (value) => value.toFixed(2);
    const setLength = (clip) => {
      if (endOf(clip) > project.duration) {
        project.duration=endOf(clip);
        document.querySelector("#duration").value=project.duration;
      }
    };
    function stop() {
      generation++;
      for (const [source,gain] of active) {
        source.onended=null;
        try { source.stop(); } catch {}
        source.disconnect();
        gain.disconnect();
      }
      active.clear();
    }
    function startSource(clip,when,offset,duration,buffer=clip.buffer) {
      const source=context.createBufferSource(), gain=context.createGain();
      source.buffer=buffer;
      gain.gain.value=clip.volume/100;
      source.connect(gain); gain.connect(context.destination);
      source.onended=()=>{active.delete(source);source.disconnect();gain.disconnect();};
      active.set(source,gain);
      if (duration===undefined) source.start(when,offset);
      else source.start(when,offset,duration);
    }
    function play() {
      stop();
      if (!project.audio.length || !context) return;
      const ticket = generation;
      context.resume().then(() => {
        if (generation !== ticket) return;
        const timeline = getTime();
        const now = context.currentTime;
        for (const clip of project.audio) {
          const offset=Math.max(0,timeline-clip.time);
          if (offset>=clip.duration) continue;
          startSource(clip,now+Math.max(0,clip.time-timeline),offset);
        }
      }).catch(() => message("ブラウザの音声再生を開始できませんでした。",true));
    }
    function audioField(label,clip,field,min,max,step) {
      const wrapper=document.createElement("label");
      wrapper.append(label);
      const input=document.createElement("input");
      input.type="number"; input.min=min; input.max=max; input.step=step;
      input.value=String(clip[field]);
      input.addEventListener("change",() => {
        const value=input.valueAsNumber;
        if (!Number.isFinite(value) || value<min || value>max) {
          input.value=String(clip[field]);
          message(field==="time" ? "音声が"+MAX_END+"秒以内に収まる開始時刻を指定してください。" : "音量は0〜100%で指定してください。",true);
          return;
        }
        pause();
        clip[field]=Math.round(value*100)/100;
        if (field==="time") setLength(clip);
        changed(); refresh();
      });
      wrapper.append(input);
      return wrapper;
    }
    function sliceClip(clip,from,to,time=clip.time) {
      const buffer=context.createBuffer(1,to-from,RATE);
      buffer.copyToChannel(clip.sourceBuffer.getChannelData(0).subarray(from,to),0);
      return {...clip,time,buffer,bytes:wav(buffer),duration:buffer.duration,samples:buffer.length,
        trimStart:from,trimEnd:to};
    }
    function split(clip,at) {
      const frame=clip.trimStart+Math.round((at-clip.time)*RATE);
      if (frame<=clip.trimStart || frame>=clip.trimEnd) return;
      const left=sliceClip(clip,clip.trimStart,frame);
      const right=sliceClip(clip,frame,clip.trimEnd,at);
      pause();
      Object.assign(clip,left);
      project.audio.splice(project.audio.indexOf(clip)+1,0,right);
      select(right);changed();refresh();
    }
    function render() {
      rows.replaceChildren(); tracks.replaceChildren();
      if (!project.audio.length) {
        const placeholder=document.createElement("p");
        placeholder.className="muted";
        placeholder.textContent="BGM・効果音・録音をタイムラインに追加できます。";
        rows.append(placeholder);
      }
      for (const clip of project.audio) {
        const row=document.createElement("div"); row.className="audio-row";
        const name=document.createElement("strong"); name.textContent=clip.name; name.title=clip.name;
        const controls=document.createElement("div"); controls.className="audio-fields";
        const latest=Math.max(0,Math.floor((MAX_END-clip.duration)*100+0.000001)/100);
        controls.append(audioField("開始（秒）",clip,"time",0,latest,0.01),
          audioField("音量 %",clip,"volume",0,100,1));
        const timing=document.createElement("span"); timing.className="muted"; timing.textContent=timestamp(clip.duration)+" 秒";
        controls.append(timing);
        const del=document.createElement("button"); del.type="button"; del.textContent="削除";
        del.setAttribute("aria-label",clip.name+"を削除");
        del.addEventListener("click",() => {
          pause(); project.audio=project.audio.filter((item) => item!==clip);
          changed(); refresh();
        });
        const actions=document.createElement("div");
        const trimButton=document.createElement("button"); trimButton.type="button"; trimButton.textContent="波形編集";
        trimButton.setAttribute("aria-label",clip.name+"の波形編集");
        trimButton.addEventListener("click",()=>{pause(); trim.open(clip);});
        actions.append(trimButton,del);
        row.append(name,controls,actions); rows.append(row);

        const track=document.createElement("div"); track.className="track";
        const tag=document.createElement("button"); tag.className="track-name"; tag.type="button";
        tag.textContent=clip.name; tag.title=clip.name;
        tag.setAttribute("aria-pressed",String(isSelected(clip)));
        tag.addEventListener("click",()=>{select(clip);seek(clip.time);refresh();});
        const strip=document.createElement("div"); strip.className="track-strip";
        const from=clip.time,to=from+clip.duration;
        const range=editInterval(strip,from,to,{item:clip,kind:"audio-span",active:isSelected(clip),label:clip.name,
          adjust(mode,delta) {
            const snap=value=>Math.round(value*100)/100;
            if (mode==="start") return [Math.min(to-1/RATE,Math.max(0,from-clip.trimStart/RATE,snap(from+delta))),to];
            if (mode==="end") return [from,Math.min(MAX_END, to+(clip.sourceBuffer.length-clip.trimEnd)/RATE,
              Math.max(from+1/RATE,snap(to+delta)))];
            const start=Math.min(Math.floor((MAX_END-clip.duration)*100+1e-6)/100,Math.max(0,snap(from+delta)));
            return [start,start+clip.duration];
          },
          commit(mode,start,end) {
            if (mode==="move") clip.time=start;
            else {
              const first=clip.trimStart+Math.round((start-from)*RATE);
              const last=clip.trimEnd+Math.round((end-to)*RATE);
              if (last<=first) return;
              Object.assign(clip,sliceClip(clip,first,last,Math.round(start*100)/100));
            }
            pause();setLength(clip);select(clip);changed();refresh();
          }
        });
        range.prepend(document.createTextNode(clip.name));
        const line=document.createElement("span"); line.className="playhead";
        strip.addEventListener("click",(event) => {
          const area=strip.getBoundingClientRect();
          select(clip);seek((event.clientX-area.left)/area.width*project.duration);refresh();
        });
        strip.append(range,line); track.append(tag,strip); tracks.append(track);
      }
    }
    files.addEventListener("change",async (event) => {
      const picked=[...event.target.files];
      event.target.value="";
      if (!picked.length || files.disabled) return;
      pause();
      const cursor=Math.round(getTime()*100)/100, failed=[];
      let count=0;
      files.disabled=true;
      try {
        context ||= new AudioContext();
        for (const file of picked) {
          try {
            const input=await context.decodeAudioData(await file.arrayBuffer());
            if (input.duration > MAX_END) throw new Error(MAX_END+"秒を超えています");
            const length=Math.max(1,Math.min(MAX_END*RATE,Math.round(input.duration*RATE)));
            const offline=new OfflineAudioContext(1,length,RATE);
            const source=offline.createBufferSource(); source.buffer=input;
            source.connect(offline.destination); source.start();
            const buffer=await offline.startRendering();
            const latest=Math.max(0,Math.floor((MAX_END-buffer.duration)*100+0.000001)/100);
            if (cursor > latest) throw new Error("この開始位置では"+MAX_END+"秒以内に収まりません");
            const clip={name:file.name.replace(/\.[^.]+$/,"") || "音声",time:cursor,
              volume:100,duration:buffer.duration,rate:RATE,samples:buffer.length,buffer,bytes:wav(buffer),
              sourceBuffer:buffer,trimStart:0,trimEnd:buffer.length};
            project.audio.push(clip); setLength(clip); count++;
          } catch (error) {
            const detail=error?.name==="EncodingError" ? "音声形式を読み込めません" : error.message;
            failed.push(file.name+"（"+detail+"）");
          }
        }
        if (count) { pause(); changed(); }
        message(count+" 件の音声を追加しました。"+(failed.length ? " "+failed.join("、") : ""),Boolean(failed.length));
      } catch (error) { message(error.message,true); }
      finally { files.disabled=false; refresh(); }
    });
    function snapshot() {
      return project.audio.map(({name,time,volume,trimStart,trimEnd,sourceBuffer})=>{
        return {name,time,volume,trimStart,trimEnd,samples:sourceBuffer.getChannelData(0).slice()};
      });
    }
    function restore(clips) {
      if(!clips.length)return [];
      context ||= new AudioContext();
      return clips.map(({name,time,volume,trimStart,trimEnd,samples})=>{
        if (!(samples instanceof Float32Array)||!Number.isInteger(trimStart)||!Number.isInteger(trimEnd)||
          trimStart<0||trimEnd<=trimStart||trimEnd>samples.length) throw new Error("一時保存の音声データが壊れています。");
        const sourceBuffer=context.createBuffer(1,samples.length,RATE);
        sourceBuffer.copyToChannel(samples,0);
        let buffer=sourceBuffer;
        if(trimStart!==0||trimEnd!==samples.length) {
          buffer=context.createBuffer(1,trimEnd-trimStart,RATE);
          buffer.copyToChannel(samples.subarray(trimStart,trimEnd),0);
        }
        return {name,time,volume,trimStart,trimEnd,sourceBuffer,buffer,bytes:wav(buffer),
          duration:buffer.duration,rate:RATE,samples:buffer.length};
      });
    }
    function restoreHistory(clips) {
      return clips.map(clip=>{
        const cached=project.audio.find(current=>current.sourceBuffer===clip.sourceBuffer&&
          current.trimStart===clip.trimStart&&current.trimEnd===clip.trimEnd);
        return cached?{...clip,buffer:cached.buffer,bytes:cached.bytes}:sliceClip(clip,clip.trimStart,clip.trimEnd);
      });
    }
    return {stop,play,render,endOf,snapshot,restore,split,restoreHistory};
  }
  root.AnimationAudio = {setup};
})(globalThis);

