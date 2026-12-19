/* Editable SVG contours. Coordinates are fractions of the shape's frame. */
((root) => {
  const corners=[[0,0],[1,0],[1,1],[0,1]];
  const round=(v)=>Math.round(v*1000)/1000;
  const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  function convert(shape) {
    if (shape.tool==="path") return;
    const {tool,w,h,reverse}=shape;
    if (tool==="text") return;
    let nodes;
    if (tool==="rect") nodes=(shape.vertices||corners).map(p=>({p:[...p]}));
    if (tool==="ellipse") {
      const k=(4/3*(Math.sqrt(2)-1))/2;
      nodes=[
        {p:[1,.5],in:[1,.5-k],out:[1,.5+k]},
        {p:[.5,1],in:[.5+k,1],out:[.5-k,1]},
        {p:[0,.5],in:[0,.5+k],out:[0,.5-k]},
        {p:[.5,0],in:[.5-k,0],out:[.5+k,0]}
      ];
    }
    if (tool==="line") {
      const x=w/Math.max(w,1), y=h/Math.max(h,1);
      nodes=[{p:[0,reverse?y:0]},{p:[x,reverse?0:y]}];
    }
    Object.assign(shape,{tool:"path",closed:tool!=="line",nodes,w:Math.max(1,w),h:Math.max(1,h)});
  }
  const count=(shape)=>shape.nodes.length-(shape.closed ? 0 : 1);
  const hasEdge=(shape,index)=>Number.isInteger(index)&&index>=0&&index<count(shape);
  const local=(s,p)=>({x:s.x+p[0]*s.w,y:s.y+p[1]*s.h});
  const normalized=(s,p)=>[(p.x-s.x)/s.w,(p.y-s.y)/s.h];
  function edge(shape,index) {
    const a=shape.nodes[index], b=shape.nodes[(index+1)%shape.nodes.length];
    return {a,b,c:a.out||a.p,d:b.in||b.p,curved:Boolean(a.out||b.in)};
  }
  function coords(shape,p) {
    const result=local(shape,p);
    return round(result.x)+" "+round(result.y);
  }
  function edgeCommand(shape,index) {
    const {b,c,d,curved}=edge(shape,index);
    return curved ? "C"+coords(shape,c)+" "+coords(shape,d)+" "+coords(shape,b.p) : "L"+coords(shape,b.p);
  }
  function segment(shape,index) {
    return "M"+coords(shape,edge(shape,index).a.p)+edgeCommand(shape,index);
  }
  function singleOutline(shape) {
    let path="M"+coords(shape,shape.nodes[0].p);
    for(let i=0;i<count(shape);i++) path+=edgeCommand(shape,i);
    return path+(shape.closed?"Z":"");
  }
  function alternate(shape,index) {
    const {nodes,closed}=shape.extraContours[index];
    return {...shape,nodes,closed};
  }
  function outline(shape) {
    return singleOutline(shape)+(shape.extraContours||[]).map((_,i)=>singleOutline(alternate(shape,i))).join("");
  }
  function alternateOutline(shape,index) { return singleOutline(alternate(shape,index)); }
  function selectContour(shape,index) {
    const next=shape.extraContours[index];
    shape.extraContours[index]={nodes:shape.nodes,closed:shape.closed};
    shape.nodes=next.nodes;
    shape.closed=next.closed;
  }
  function moving(shape,index,point) {
    const node=shape.nodes[index], next=normalized(shape,point);
    const [dx,dy]=[next[0]-node.p[0],next[1]-node.p[1]];
    if(node.in) node.in=[node.in[0]+dx,node.in[1]+dy];
    if(node.out) node.out=[node.out[0]+dx,node.out[1]+dy];
    node.p=next;
  }
  function moveHandle(shape,index,which,point) {
    shape.nodes[index][which]=normalized(shape,point);
  }
  function setCurved(shape,index,curved) {
    const {a,b}=edge(shape,index);
    if(curved) {a.out||=mix(a.p,b.p,1/3);b.in||=mix(a.p,b.p,2/3);}
    else {delete a.out;delete b.in;}
  }
  function bezier(a,b,c,d,t) {
    const ac=mix(a,b,t),bc=mix(b,c,t),cd=mix(c,d,t);
    return mix(mix(ac,bc,t),mix(bc,cd,t),t);
  }
  function split(shape,index,point) {
    const {a,b,c,d,curved}=edge(shape,index);
    const distance=(p)=>{
      const at=local(shape,p);
      return (at.x-point.x)**2+(at.y-point.y)**2;
    };
    const position=(t)=>curved?bezier(a.p,c,d,b.p,t):mix(a.p,b.p,t);
    let closest=0, best=Infinity;
    for(let i=0;i<=40;i++) {
      const t=i/40, diff=distance(position(t));
      if (diff<best) {closest=t;best=diff;}
    }
    let l=Math.max(0,closest-.025), r=Math.min(1,closest+.025);
    for(let i=0;i<12;i++) {
      const first=(2*l+r)/3, second=(l+2*r)/3;
      if (distance(position(first))<distance(position(second))) r=second;
      else l=first;
    }
    const t=Math.max(.002,Math.min(.998,(l+r)/2));
    const node={p:position(t)};
    if (curved) {
      const left=mix(a.p,c,t), center=mix(c,d,t), right=mix(d,b.p,t);
      node.in=mix(left,center,t); node.out=mix(center,right,t);
      a.out=left; b.in=right;
    }
    shape.nodes.splice(index+1,0,node);
    return index+1;
  }
  const canRemove=(shape,index)=>index>=0&&index<shape.nodes.length&&shape.nodes.length>(shape.closed?3:2);
  function remove(shape,index) {
    if (!canRemove(shape,index)) return false;
    shape.nodes.splice(index,1);
    if (!shape.closed) {
      delete shape.nodes[0].in;
      delete shape.nodes.at(-1).out;
    }
    return true;
  }
  function reframe(shape,offsetForPivot) {
    const contours=[{nodes:shape.nodes,closed:shape.closed},...(shape.extraContours||[])];
    const groups=contours.map(contour=>contour.nodes.map(node=>Object.fromEntries(Object.entries(node)
      .map(([name,p])=>[name,local(shape,p)]))));
    const points=groups.flatMap(nodes=>nodes.flatMap(group=>Object.values(group)));
    const x=Math.min(...points.map(p=>p.x)), y=Math.min(...points.map(p=>p.y));
    const w=Math.max(1,Math.max(...points.map(p=>p.x))-x),h=Math.max(1,Math.max(...points.map(p=>p.y))-y);
    const offset=offsetForPivot(x+w/2-(shape.x+shape.w/2),y+h/2-(shape.y+shape.h/2));
    Object.assign(shape,{x:x+offset.x,y:y+offset.y,w,h});
    const normalized=groups.map(nodes=>nodes.map(group=>Object.fromEntries(Object.entries(group)
      .map(([name,p])=>[name,[(p.x-x)/w,(p.y-y)/h]]))));
    shape.nodes=normalized[0];
    if(shape.extraContours)shape.extraContours.forEach((contour,i)=>{contour.nodes=normalized[i+1];});
  }
  root.VectorPath={convert,count,hasEdge,local,edge,segment,outline,alternateOutline,selectContour,moving,moveHandle,setCurved,split,canRemove,remove,reframe};
})(globalThis);

