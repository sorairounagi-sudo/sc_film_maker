/* Waveform preview with reversible front/back trim markers. */
((root) => {
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  function setup({audition,stop,commit}) {
    const $=(s)=>document.querySelector(s);
    const dialog=$("#audio-trim-dialog"), wave=$("#audio-wave"), ctx=wave.getContext("2d");
    const startInput=$("#audio-trim-start"), endInput=$("#audio-trim-end");
    const w=wave.width,h=wave.height;
    let clip=null,minima,maxima,from=0,to=0,pointer=null;
    function waveform(samples) {
      minima=new Float32Array(w); maxima=new Float32Array(w);
      for (let x=0;x<w;x++) {
        const start=Math.floor(samples.length*x/w);
        const end=Math.max(start+1,Math.floor(samples.length*(x+1)/w));
        for (let i=start;i<end;i++) {
          minima[x]=Math.min(minima[x],samples[i]);
          maxima[x]=Math.max(maxima[x],samples[i]);
        }
      }
    }
    function render() {
      const {length,sampleRate}=clip.sourceBuffer;
      const a=w*from/length,b=w*to/length;
      ctx.fillStyle="#111318";ctx.fillRect(0,0,w,h);
      ctx.fillStyle="#214a43";ctx.fillRect(a,0,b-a,h);
      ctx.strokeStyle="#414957"; ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();
      for (let x=0;x<w;x++) {
        ctx.fillStyle=x>=a&&x<=b ? "#71e1c7" : "#778299";
        const top=h/2-maxima[x]*(h/2-8), bottom=h/2-minima[x]*(h/2-8);
        ctx.fillRect(x,top,1,Math.max(1,bottom-top));
      }
      for (const mark of [a,b]) {
        const pos=clamp(mark,2,w-2);
        ctx.fillStyle="#e2fff6";ctx.fillRect(pos-1,0,2,h);
        ctx.fillRect(clamp(pos-5,0,w-10),h/2-12,10,24);
      }
      startInput.value=(from/sampleRate).toFixed(3);
      endInput.value=(to/sampleRate).toFixed(3);
    }
    function moveEdge(edge,position) {
      if (edge==="start") from=clamp(position,0,to-1);
      else to=clamp(position,from+1,clip.sourceBuffer.length);
      render();
    }
    function readPointer(event) {
      const box=wave.getBoundingClientRect();
      return Math.round(clamp((event.clientX-box.left)/box.width,0,1)*clip.sourceBuffer.length);
    }
    wave.addEventListener("pointerdown",(event)=>{
      if (event.button!==0 || pointer) return;
      const sample=readPointer(event);
      pointer={id:event.pointerId,edge:Math.abs(sample-from)<=Math.abs(sample-to) ? "start" : "end"};
      wave.setPointerCapture(event.pointerId);
      event.preventDefault();
      moveEdge(pointer.edge,sample);
    });
    wave.addEventListener("pointermove",(event)=>{
      if (pointer?.id===event.pointerId) moveEdge(pointer.edge,readPointer(event));
    });
    for (const event of ["pointerup","pointercancel","lostpointercapture"]) {
      wave.addEventListener(event,(e)=>{if(pointer?.id===e.pointerId) pointer=null;});
    }
    for (const [field,edge] of [[startInput,"start"],[endInput,"end"]]) {
      field.addEventListener("change",()=>{
        if (Number.isFinite(field.valueAsNumber)) moveEdge(edge,Math.round(field.valueAsNumber*clip.sourceBuffer.sampleRate));
        else render();
      });
    }
    $("#audio-trim-reset").addEventListener("click",()=>{from=0; to=clip.sourceBuffer.length; render();});
    $("#audio-trim-listen").addEventListener("click",()=>audition(clip,from,to));
    $("#audio-trim-cancel").addEventListener("click",()=>dialog.close());
    $("#audio-trim-save").addEventListener("click",()=>{
      try { if(commit(clip,from,to)) dialog.close(); }
      catch (error) { $("#audio-trim-error").textContent=error.message; }
    });
    dialog.addEventListener("close",stop);
    return {open(item) {
      clip=item; pointer=null; from=item.trimStart; to=item.trimEnd;
      $("#audio-trim-name").textContent=item.name+" · "+item.sourceBuffer.duration.toFixed(2)+" 秒";
      startInput.max=endInput.max=clip.sourceBuffer.duration;
      waveform(clip.sourceBuffer.getChannelData(0));
      $("#audio-trim-error").textContent="";
      dialog.showModal(); render();
    }};
  }
  root.AnimationAudioTrim={setup};
})(globalThis);
