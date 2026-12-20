/* Shared draggable bars for the picture and sound tracks. */
((root)=>{
  function dragTrack(handle,strip,{duration,adjust,commit,position,reset,allowTrim=false}) {
    let drag, suppressClick=false;
    handle.addEventListener("pointerdown",event=>{
      if (event.button!==0 || drag) return;
      suppressClick=false;
      drag={id:event.pointerId,x:event.clientX,width:strip.getBoundingClientRect().width,
        mode:allowTrim?(event.target.dataset.edge||"move"):"move",moved:false};
      handle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    function preview(event) {
      if (!drag || event.pointerId!==drag.id) return null;
      const dx=event.clientX-drag.x;
      if (!drag.moved && Math.abs(dx)<3) return null;
      drag.moved=true;
      const range=adjust(drag.mode,dx*duration/drag.width,event);
      if (range) position(...range);else reset();
      return range;
    }
    function finish(event,cancel) {
      if (!drag || event.pointerId!==drag.id) return;
      const range=cancel?null:preview(event);
      const {moved,mode}=drag;
      drag=null;
      suppressClick=moved;
      reset();
      if (range) commit(mode,...range);
    }
    handle.addEventListener("pointermove",preview);
    handle.addEventListener("pointerup",event=>finish(event,false));
    handle.addEventListener("pointercancel",event=>finish(event,true));
    handle.addEventListener("lostpointercapture",event=>finish(event,true));
    handle.addEventListener("click",event=>{
      if (!suppressClick) return;
      suppressClick=false;
      if (!event.detail) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },true);
  }
  function interval(strip,from,to,{duration,adjust,commit,kind="",active=false,label="",moveHandle=null}) {
    const bar=document.createElement("div");
    bar.className="track-range clip-range "+kind;
    bar.classList.toggle("active",active);
    bar.title=kind==="effect-range"?label+" · 帯の中央をドラッグして移動":label;
    function position(start,end) {
      bar.style.left=100*start/duration+"%";
      bar.style.right=100*(1-end/duration)+"%";
    }
    position(from,to);
    for (const side of ["start","end"]) {
      const handle=document.createElement("span");
      handle.className="clip-edge "+side;
      handle.dataset.edge=side;
      handle.title=side==="start"?"開始位置をトリミング":"終了位置をトリミング";
      bar.append(handle);
    }
    const settings={duration,adjust,commit,position,reset(){
      position(from,to);
      strip.dispatchEvent(new Event("timeline-drag-end",{bubbles:true}));
    }};
    dragTrack(bar,strip,{...settings,allowTrim:true});
    if (moveHandle) dragTrack(moveHandle,strip,settings);
    return bar;
  }
  root.AnimationTimeline={interval,dragTrack};
})(globalThis);
