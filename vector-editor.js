/* SVG costume editing. The editor keeps its shape model separate from export. */
((root) => {
  const NS="http://www.w3.org/2000/svg";
  const path=root.VectorPath;
  const WIDTH=240, HEIGHT=180;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const round=(n)=>Math.round(n*1000)/1000;
  const radians=(angle)=>angle*Math.PI/180;
  const corners=[[0,0],[1,0],[1,1],[0,1]];
  let glyphs=null, loadingGlyphs;
  function loadGlyphs() {
    return loadingGlyphs ||= new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="vector-glyph-data.js";
      script.onload=resolve; script.onerror=()=>reject(new Error("文字の輪郭データを読み込めませんでした。"));
      document.head.append(script);
    }).then(async ()=>{
      const binary=Uint8Array.from(atob(root.StudioGlyphData),char=>char.charCodeAt(0));
      delete root.StudioGlyphData;
      const stream=new Blob([binary]).stream().pipeThrough(new DecompressionStream("deflate"));
      glyphs=await new Response(stream).json();
    });
  }
  function piece(tag,attrs={},text=null) {
    const node=document.createElementNS(NS,tag);
    for (const [key,val] of Object.entries(attrs)) node.setAttribute(key,typeof val==="number" ? round(val) : val);
    if (text!==null) node.textContent=text;
    return node;
  }
  const defaults={fill:"solid",color:"#af9aff",endColor:"#71e1c7",gradientAngle:0,opacity:100,angle:0,skew:0};
  function dimensions(s) {
    if (s.tool!=="text") return [s.w,s.h];
    return [s.w,textLayout(s).height];
  }
  const fontMeasure=document.createElement("canvas").getContext("2d");
  const fonts=new Set(["sans-serif","serif","monospace","cursive","fantasy"]);
  function textLayout(s) {
    const size=s.size || 24, rowHeight=size*1.17;
    const systemFont=fonts.has(s.font);
    if(systemFont) fontMeasure.font=size+"px "+s.font;
    let x=0, row=0;
    const items=[];
    for (const char of s.text || "文字") {
      if (char==="\n") { x=0; row++; continue; }
      const glyph=!systemFont&&glyphs?.[char.codePointAt(0)];
      const advance=systemFont ? fontMeasure.measureText(char).width : glyph ? glyph[0]*size/1000 : size;
      if (x>0 && x+advance>s.w) { x=0; row++; }
      items.push({char,x:s.x+x,y:s.y+size+row*rowHeight,glyph});
      x+=advance;
    }
    return {items,height:rowHeight*(row+1)};
  }
  function basis(s) {
    const [w,h]=dimensions(s);
    const theta=radians(s.angle), k=Math.tan(radians(s.skew));
    const a=Math.cos(theta), b=Math.sin(theta), c=a*k-b, d=b*k+a;
    const sx=(s.scaleX??1)*(s.flipX?-1:1), sy=(s.scaleY??1)*(s.flipY?-1:1);
    return {a:a*sx,b:b*sx,c:c*sy,d:d*sy,cx:s.x+w/2,cy:s.y+h/2};
  }
  function transformed(m,point) {
    const dx=point.x-m.cx,dy=point.y-m.cy;
    return {x:m.cx+m.a*dx+m.c*dy,y:m.cy+m.b*dx+m.d*dy};
  }
  function inverseDelta(m,dx,dy) {
    const determinant=m.a*m.d-m.b*m.c;
    return {x:(m.d*dx-m.c*dy)/determinant,y:(-m.b*dx+m.a*dy)/determinant};
  }
  function matrix(s) {
    const {a,b,c,d,cx,cy}=basis(s);
    return "matrix("+[a,b,c,d,cx-a*cx-c*cy,cy-b*cx-d*cy].map(v=>Math.round(v*1e6)/1e6).join(" ")+")";
  }
  function leafShapes(items) {
    return items.flatMap(s=>s.tool==="group" ? leafShapes(s.children) : [s]);
  }
  function cornersOf(s) {
    const [w,h]=dimensions(s), m=basis(s);
    return corners.map(([x,y])=>transformed(m,{x:s.x+x*w,y:s.y+y*h}));
  }
  function boundsOf(items) {
    const points=items.flatMap(cornersOf);
    const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y));
    return {x,y,w:Math.max(...points.map(p=>p.x))-x,h:Math.max(...points.map(p=>p.y))-y};
  }
  function group(items) {
    const bounds=boundsOf(items);
    return {...defaults,tool:"group",children:items,...bounds,w:Math.max(1,bounds.w),h:Math.max(1,bounds.h)};
  }
  function reflectShape(s,horizontal,center) {
    const [w,h]=dimensions(s);
    if (horizontal) translate(s,2*center-2*s.x-w,0);
    else translate(s,0,2*center-2*s.y-h);
    s.angle=-s.angle;
    s.skew=-s.skew;
    if (horizontal) s.flipX=!s.flipX;
    else s.flipY=!s.flipY;
  }
  function translate(s,dx,dy) {
    s.x+=dx;s.y+=dy;
    if(s.tool==="group") s.children.forEach(child=>translate(child,dx,dy));
  }
  function detachGroup(parent) {
    const outer=basis(parent);
    return parent.children.map(child=>{
      const inner=basis(child);
      const center=transformed(outer,{x:inner.cx,y:inner.cy});
      const a=outer.a*inner.a+outer.c*inner.b, b=outer.b*inner.a+outer.d*inner.b;
      const c=outer.a*inner.c+outer.c*inner.d, d=outer.b*inner.c+outer.d*inner.d;
      const scaleX=Math.hypot(a,b), signedY=(a*d-b*c)/scaleX;
      const degrees=value=>value*180/Math.PI;
      translate(child,center.x-inner.cx,center.y-inner.cy);
      Object.assign(child,{
        angle:degrees(Math.atan2(b,a)),
        skew:degrees(Math.atan((a*c+b*d)/(scaleX*signedY))),
        scaleX,scaleY:Math.abs(signedY),flipX:false,flipY:signedY<0
      });
      return child;
    });
  }
  function paint(s,id,defs,outlineTransform=null) {
    if (s.fill==="solid") return s.color;
    return gradientPaint(s,id,defs,{
      radial:s.fill==="radial",start:s.color,end:s.endColor,angle:s.gradientAngle,startOpacity:s.fillStartOpacity,endOpacity:s.fillEndOpacity
    },outlineTransform);
  }
  function gradientPaint(s,id,defs,colors,outlineTransform=null) {
    const [w,h]=dimensions(s), theta=radians(colors.angle??0), dx=Math.cos(theta),dy=Math.sin(theta);
    const span=Math.max(0.5,(Math.abs(w*dx)+Math.abs(h*dy))/2);
    const x=s.x+w/2,y=s.y+h/2;
    const ends={x1:x-dx*span,y1:y-dy*span,x2:x+dx*span,y2:y+dy*span};
    if (outlineTransform) {
      const {x,y,k}=outlineTransform;
      ends.x1=(ends.x1-x)/k; ends.x2=(ends.x2-x)/k;
      ends.y1=(y-ends.y1)/k; ends.y2=(y-ends.y2)/k;
    }
    const radius=Math.max(0.5,Math.max(w,h)/2);
    const circle=outlineTransform ? {
      cx:(x-outlineTransform.x)/outlineTransform.k,cy:(outlineTransform.y-y)/outlineTransform.k,r:radius/outlineTransform.k
    } : {cx:x,cy:y,r:radius};
    const gradient=piece(colors.radial?"radialGradient":"linearGradient",
      {id,gradientUnits:"userSpaceOnUse",...(colors.radial?circle:ends)});
    gradient.append(
      piece("stop",{offset:"0%","stop-color":colors.start,"stop-opacity":(colors.startOpacity??100)/100}),
      piece("stop",{offset:"100%","stop-color":colors.end,"stop-opacity":(colors.endOpacity??100)/100})
    );
    defs.append(gradient);
    return "url(#"+id+")";
  }
  function linePaint(s,fill=s.color) {
    const imported=s.templateStyle;
    const open=s.tool==="line" || s.tool==="path"&&!s.closed;
    const inherited=imported
      ? (imported.useFill ? imported.stroke : imported.stroke==="none" ? "none" : fill)
      : (open ? fill : "none");
    const width=s.strokeWidth ?? (inherited==="none" ? 0 : imported?.width ?? 3);
    const stroke=s.strokeColor ?? (inherited==="none" && width>0 ? "#202331" : inherited);
    return {stroke:width>0 ? stroke : "none","stroke-width":width,
      "stroke-opacity":(s.strokeOpacity ?? 100)/100};
  }
  const svgElements=new Set("svg g defs symbol use pattern linearGradient radialGradient stop clipPath mask rect ellipse circle path polygon polyline line text tspan".split(" "));
  const svgAttributes=new Set(("id viewBox preserveAspectRatio transform opacity gradientUnits gradientTransform "+
    "spreadMethod patternUnits patternContentUnits patternTransform clipPathUnits maskUnits maskContentUnits x1 x2 y1 y2 offset stop-color stop-opacity x y width height "+
    "cx cy r fx fy fr rx ry d points fill fill-opacity stroke stroke-width stroke-opacity stroke-linecap "+
    "stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset fill-rule clip-rule clip-path mask "+
    "font-size font-family font-weight font-style text-anchor dx dy dominant-baseline visibility display vector-effect color").split(" "));

  function copySvgElement(element,prefix="") {
    if(element.namespaceURI!==NS||!svgElements.has(element.localName)) return null;
    const result=piece(element.localName);
    function add(name,raw) {
      const value=raw.trim();
      if(name==="href") {
        if(/^#[\w.:-]+$/.test(value)) result.setAttribute("href","#"+prefix+value.slice(1));
        return;
      }
      if(!svgAttributes.has(name)) return;
      const ref=value.match(/^url\(\s*["']?#([\w.:-]+)["']?\s*\)$/i);
      if(name==="id") result.setAttribute(name,prefix+value);
      else if(ref) result.setAttribute(name,"url(#"+prefix+ref[1]+")");
      else if(!/url\s*\(|[\\]/i.test(value)) result.setAttribute(name,value);
    }
    for(const attr of element.attributes) add(attr.localName,attr.value);
    for(const declaration of (element.getAttribute("style")||"").split(";")) {
      const colon=declaration.indexOf(":");
      if(colon>0) add(declaration.slice(0,colon).trim(),declaration.slice(colon+1).replace(/\s*!important\s*$/i,""));
    }
    for(const child of element.childNodes) {
      if(child.nodeType===3&&(element.localName==="text"||element.localName==="tspan")) {
        result.append(document.createTextNode(child.textContent));
      }
      if(child.nodeType===1) {
        const node=copySvgElement(child,prefix);
        if(node) result.append(node);
      }
    }
    return result;
  }

  function previousArtwork(s,defs,prefix) {
    const parsed=new DOMParser().parseFromString(s.source,"image/svg+xml").documentElement;
    const art=piece("g",{transform:"translate("+s.x+" "+s.y+") scale("+s.w/WIDTH+" "+s.h/HEIGHT+")"});
    for (const element of parsed.children) {
      const node=copySvgElement(element,prefix+"-");
      if (node) (element.localName==="defs"?defs:art).append(node);
    }
    return art;
  }

  function svgPathNodes(data) {
    const token=/[A-Za-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
    if(!data || data.replace(token,"").trim().replace(/,/g,"").trim()) return null;
    const tokens=data.match(token)||[], nodes=[];
    let command="", position=[0,0], index=0, closed=false;
    const counts={M:2,L:2,H:1,V:1,C:6,Q:4,Z:0};
    while(index<tokens.length) {
      if(/^[A-Za-z]$/.test(tokens[index])) command=tokens[index++];
      const type=command.toUpperCase(), count=counts[type];
      if(count===undefined||closed||(!nodes.length&&type!=="M")||(nodes.length&&type==="M")) return null;
      if(type==="Z") {closed=true;continue;}
      const numbers=tokens.slice(index,index+count).map(Number);
      if(numbers.length!==count||!numbers.every(Number.isFinite)) return null;
      index+=count;
      const relative=command!==type;
      const point=(x,y)=>relative?[x+position[0],y+position[1]]:[x,y];
      const last=nodes.at(-1);
      let node;
      if(type==="H") node={p:[numbers[0]+(relative?position[0]:0),position[1]]};
      else if(type==="V") node={p:[position[0],numbers[0]+(relative?position[1]:0)]};
      else node={p:point(...numbers.slice(-2))};
      if(type==="C") {
        last.out=point(numbers[0],numbers[1]);node.in=point(numbers[2],numbers[3]);
      }
      if(type==="Q") {
        const control=point(numbers[0],numbers[1]);
        const toCubic=base=>base.map((v,i)=>v+(control[i]-v)*2/3);
        last.out=toCubic(position);node.in=toCubic(node.p);
      }
      nodes.push(node);position=node.p;
      if(type==="M") command=relative?"l":"L";
    }
    return nodes.length>=2?{nodes,closed}:null;
  }

  function editablePrimitive(element,fit) {
    const tag=element.localName;
    if(!["rect","circle","ellipse","line","polygon","polyline","path"].includes(tag)) return null;
    const allowed=/^(id|x|y|width|height|cx|cy|r|rx|ry|x1|x2|y1|y2|points|d|fill|stroke|stroke-width|stroke-opacity|opacity|fill-rule)$/;
    if([...element.attributes].some(a=>!allowed.test(a.name)||/url\(/i.test(a.value))) return null;
    if(tag==="rect"&&(element.hasAttribute("rx")||element.hasAttribute("ry"))) return null;
    const number=(name,fallback=0)=>{
      const value=element.getAttribute(name);
      return value===null?fallback:/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)?Number(value):NaN;
    };
    const color=document.createElement("canvas").getContext("2d");
    function paintColor(value) {
      color.fillStyle="#010203";
      color.fillStyle=value;
      const first=color.fillStyle;
      color.fillStyle="#040506";
      color.fillStyle=value;
      return first===color.fillStyle&&/^#[0-9a-f]{6}$/i.test(first)?first:null;
    }
    const fill=element.getAttribute("fill")??"black", stroke=element.getAttribute("stroke")??"none";
    const solid=fill==="none"?"#000000":paintColor(fill);
    const outline=stroke==="none"?"#000000":paintColor(stroke);
    const opacity=number("opacity",1), strokeOpacity=number("stroke-opacity",1);
    const strokeWidth=stroke==="none"?0:number("stroke-width",1)*fit.scale;
    if(!solid||!outline||![opacity,strokeOpacity,strokeWidth].every(Number.isFinite)) return null;
    const style={...defaults,color:solid,opacity:clamp(opacity,0,1)*100,
      strokeColor:outline,strokeOpacity:clamp(strokeOpacity,0,1)*100,strokeWidth};
    const x=value=>fit.x+value*fit.scale, y=value=>fit.y+value*fit.scale;
    const bounds=(left,top,w,h)=>({x:x(left),y:y(top),w:w*fit.scale,h:h*fit.scale});
    if(tag==="rect"||tag==="circle"||tag==="ellipse") {
      if(fill==="none") return null;
      const rx=number(tag==="circle"?"r":"rx"), ry=number(tag==="circle"?"r":"ry");
      const frame=tag==="rect"?bounds(number("x"),number("y"),number("width"),number("height"))
        :bounds(number("cx")-rx,number("cy")-ry,2*rx,2*ry);
      if(!Object.values(frame).every(Number.isFinite)||frame.w<=0||frame.h<=0) return null;
      return {...style,...frame,tool:tag==="rect"?"rect":"ellipse"};
    }
    let contour;
    if(tag==="path") contour=svgPathNodes(element.getAttribute("d"));
    else {
      const points=tag==="line"?[number("x1"),number("y1"),number("x2"),number("y2")]
        :(element.getAttribute("points")||"").trim().split(/[\s,]+/).map(Number);
      if(points.length>=4&&points.length%2===0&&points.every(Number.isFinite)) {
        contour={closed:tag==="polygon",nodes:Array.from({length:points.length/2},(_,i)=>({p:points.slice(i*2,i*2+2)}))};
      }
    }
    if(!contour) return null;
    const raw=contour.nodes.flatMap(node=>Object.values(node));
    const xs=raw.map(p=>x(p[0])), ys=raw.map(p=>y(p[1]));
    const left=Math.min(...xs),top=Math.min(...ys);
    const w=Math.max(1,Math.max(...xs)-left),h=Math.max(1,Math.max(...ys)-top);
    const normalize=p=>[(x(p[0])-left)/w,(y(p[1])-top)/h];
    const nodes=contour.nodes.map(node=>Object.fromEntries(Object.entries(node).map(([key,p])=>[key,normalize(p)])));
    return {...style,tool:"path",x:left,y:top,w,h,closed:contour.closed,nodes,
      templateStyle:{useFill:tag!=="line"&&fill!=="none",cap:"butt",join:"miter",fillRule:element.getAttribute("fill-rule")||"nonzero"}};
  }

  function importSvg(source) {
    const parsed=new DOMParser().parseFromString(source,"image/svg+xml").documentElement;
    if(parsed.localName!=="svg"||parsed.namespaceURI!==NS) throw new Error("SVGを読み込めませんでした。");
    const safe=copySvgElement(parsed);
    const size=(name,fallback)=>{
      const value=safe.getAttribute(name)||"";
      return /^\d+(?:\.\d+)?(?:px)?$/.test(value)&&parseFloat(value)>0?parseFloat(value):fallback;
    };
    const box=(safe.getAttribute("viewBox")||"").trim().split(/[\s,]+/).map(Number);
    const [left,top,w,h]=box.length===4&&box.every(Number.isFinite)&&box[2]>0&&box[3]>0
      ?box:[0,0,size("width",WIDTH),size("height",HEIGHT)];
    const scale=Math.min(WIDTH/w,HEIGHT/h);
    const fit={scale,x:(WIDTH-w*scale)/2-left*scale,y:(HEIGHT-h*scale)/2-top*scale};
    const definitions=[...safe.children].filter(el=>el.localName==="defs");
    const content=[...safe.children].filter(el=>el.localName!=="defs");
    if(!content.length) throw new Error("編集できるSVG要素がありません。");
    const rootStyle=[...safe.attributes].filter(a=>!["width","height","viewBox","preserveAspectRatio","id"].includes(a.name));
    function preserve(elements,attributes=[]) {
      const base=piece("svg",{width:WIDTH,height:HEIGHT,viewBox:"0 0 "+WIDTH+" "+HEIGHT});
      base.append(...definitions.map(el=>el.cloneNode(true)));
      const transform=piece("g",{transform:"translate("+fit.x+" "+fit.y+") scale("+scale+")"});
      const inherited=piece("g",Object.fromEntries(attributes.map(a=>[a.name,a.value])));
      inherited.append(...elements.map(el=>el.cloneNode(true)));
      transform.append(inherited);
      base.append(transform);
      return {...defaults,tool:"svgArt",x:0,y:0,w:WIDTH,h:HEIGHT,source:new XMLSerializer().serializeToString(base)};
    }
    const shapes=rootStyle.length||safe.querySelector("use")
      ?[preserve(content,rootStyle)]:content.map(el=>editablePrimitive(el,fit)||preserve([el]));
    return {svg:svg(shapes),shapes,width:WIDTH,height:HEIGHT};
  }
  function strokePaint(s,fill,id,defs,transform=null) {
    const outline=linePaint(s,fill);
    if (!outline["stroke-width"]) return outline;
    if (["gradient","radial"].includes(s.strokeFill)) {
      outline.stroke=gradientPaint(s,id,defs,{
        radial:s.strokeFill==="radial",start:s.strokeColor??"#202331",end:s.strokeEndColor??"#71e1c7",
        angle:s.strokeGradientAngle,startOpacity:s.strokeStartOpacity,endOpacity:s.strokeEndOpacity
      },transform);
    }
    if(transform) outline["stroke-width"]/=transform.k;
    return outline;
  }
  function body(s,defs,prefix,editorIndex=null,targets=null) {
    const props={};
    if (s.angle || s.skew || s.flipX || s.flipY || s.scaleX || s.scaleY) props.transform=matrix(s);
    if (s.opacity!==100) props.opacity=s.opacity/100;
    if (editorIndex!==null) props["data-shape"]=editorIndex;
    const group=piece("g",props);
    if(targets && s.tool!=="group") targets.set(group,s);
    if (s.tool==="svgArt") {
      group.append(previousArtwork(s,defs,prefix));
      return group;
    }
    if (s.tool==="group") {
      s.children.forEach((child,i)=>group.append(body(child,defs,prefix+"c"+i,null,targets)));
      return group;
    }
    if (s.tool==="text") {
      const {items}=textLayout(s),k=s.size/1000;
      items.forEach(({char,x,y,glyph},i)=>{
        if (glyph) {
          if (glyph[1]) group.append(piece("path",{d:glyph[1],
            ...strokePaint(s,s.color,prefix+"gs"+i,defs,{x,y,k}),"stroke-linejoin":"round",
            fill:paint(s,prefix+"g"+i,defs,{x,y,k}),transform:"translate("+[round(x),round(y)].join(" ")+") scale("+k+" "+(-k)+")"}));
        } else {
          group.append(piece("text",{x,y,"font-size":s.size,"font-family":fonts.has(s.font)?s.font:"sans-serif",
            ...strokePaint(s,s.color,prefix+"fs"+i,defs),"stroke-linejoin":"round",
            fill:paint(s,prefix+"f"+i,defs)},char));
        }
      });
      if (editorIndex!==null) {
        const [w,h]=dimensions(s);
        group.insertBefore(piece("rect",{x:s.x,y:s.y,width:w,height:h,fill:"transparent"}),group.firstChild);
      }
      return group;
    }
    const fill=paint(s,prefix,defs);
    const outline=strokePaint(s,fill,prefix+"stroke",defs);
    if (s.tool==="rect" && s.vertices) group.append(piece("polygon",{
      points:s.vertices.map(([x,y])=>round(s.x+x*s.w)+","+round(s.y+y*s.h)).join(" "),fill,...outline}));
    if (s.tool==="rect" && !s.vertices) group.append(piece("rect",{x:s.x,y:s.y,width:s.w,height:s.h,fill,...outline}));
    if (s.tool==="ellipse") group.append(piece("ellipse",{cx:s.x+s.w/2,cy:s.y+s.h/2,rx:s.w/2,ry:s.h/2,fill,...outline}));
    if (s.tool==="path") {
      const style=s.templateStyle;
      group.append(piece("path",{d:path.outline(s),fill:style ? (style.useFill?fill:"none") : (s.closed?fill:"none"),
        ...outline,"stroke-linecap":style?.cap??"round",
        "stroke-linejoin":style?.join??"round","fill-rule":style?.fillRule??"nonzero"}));
    }
    if (s.tool==="line") group.append(piece("line",{x1:s.x,y1:s.reverse ? s.y+s.h : s.y,x2:s.x+s.w,
      y2:s.reverse ? s.y : s.y+s.h,...outline,"stroke-linecap":"round"}));
    return group;
  }
  function svg(shapes) {
    const svg=piece("svg",{width:WIDTH,height:HEIGHT,viewBox:"0 0 "+WIDTH+" "+HEIGHT});
    const defs=piece("defs");
    shapes.forEach((s,i)=>svg.append(body(s,defs,"art"+i)));
    if (defs.childNodes.length) svg.prepend(defs);
    return new XMLSerializer().serializeToString(svg);
  }

  function setup(commit) {
    const $=(s)=>document.querySelector(s);
    const dialog=$("#vector-dialog"), stage=$("#vector-stage"), error=$("#vector-error");
    const color=$("#vector-color"), endColor=$("#vector-color-end"), fill=$("#vector-fill");
    const textBox=$("#vector-text"), textSize=$("#vector-text-size");
    const fields=[...dialog.querySelectorAll("[data-vector-field]")];
    const tools=[...dialog.querySelectorAll("[data-vector-tool]")];
    const fillStops=[[$("#vector-fill-start-opacity"),"fillStartOpacity"],[$("#vector-fill-end-opacity"),"fillEndOpacity"]];
    const paintOptions=[endColor,fill,$("#vector-gradient-angle"),$("#vector-opacity"),...fillStops.map(([input])=>input)];
    const strokeColor=$("#vector-stroke-color"),strokeWidth=$("#vector-stroke-width"),strokeOpacity=$("#vector-stroke-opacity");
    const strokeFill=$("#vector-stroke-fill"), strokeEnd=$("#vector-stroke-end");
    const strokeGradientFields=[[$("#vector-stroke-angle"),"strokeGradientAngle",0],
      [$("#vector-stroke-start-opacity"),"strokeStartOpacity",100],
      [$("#vector-stroke-end-opacity"),"strokeEndOpacity",100]];
    let shapes=[], selection=-1, tool="select", drag=null, editing=null, costumeOwner=null, saving=false;
    let nodeMode=false, addNode=false, selectedNode=-1, selectedEdge=-1;
    const nodes=new Set();
    const targets=new WeakMap();
    const orderButtons=[...dialog.querySelectorAll("[data-order]")];
    const font=$("#vector-font"), pickTarget=$("#vector-pick-target");
    const clipboardKey="animation-studio.vector-clipboard.v1";
    let selectMore=false, clipboard=[], pasteCount=0;

    function readClipboard(value) {
      try {
        const items=JSON.parse(value);
        return Array.isArray(items)?items:[];
      } catch {
        return [];
      }
    }

    try {
      clipboard=readClipboard(localStorage.getItem(clipboardKey));
    } catch {
      // The in-memory clipboard still works when browser storage is disabled.
    }
    window.addEventListener("storage",event=>{
      if (event.key!==clipboardKey) return;
      clipboard=readClipboard(event.newValue);
      pasteCount=0;
      if (dialog.open) pasteButton.disabled=!clipboard.length||saving;
    });
    const copyButton=$("#vector-copy"), pasteButton=$("#vector-paste");
    const selectedMany=new Set();
    const multi=$("#vector-multi"), groupButton=$("#vector-group"), ungroup=$("#vector-ungroup");
    const selectAll=$("#vector-select-all");
    const flipButtons=[...dialog.querySelectorAll("[data-vector-flip]")];
    const undo=$("#vector-undo"), redo=$("#vector-redo"), past=[],future=[];
    let current=null;
    function checkpoint() {
      if (drag||saving) return;
      const next=JSON.stringify(shapes);
      if (current!==null&&current!==next) {
        past.push(current);
        if (past.length>40) past.shift();
        future.length=0;
      }
      current=next;
    }
    function walkHistory(source,destination) {
      if (drag||saving||!source.length) return;
      destination.push(current);
      current=source.pop();
      shapes=JSON.parse(current);
      choose(-1);clearNodes();render();
    }
    undo.addEventListener("click",()=>walkHistory(past,future));
    redo.addEventListener("click",()=>walkHistory(future,past));
    function picked() { return selectedMany.size ? shapes.filter(s=>selectedMany.has(s)) : selected()?[selected()]:[]; }
    function choose(index) { selection=index;selectedMany.clear(); }
    function chooseMany(items) {
      selectedMany.clear();
      items.forEach(item=>selectedMany.add(item));
      selection=shapes.indexOf(items.at(-1));
    }
    function copyShapes() {
      const items=picked();
      if(!items.length)return;
      clipboard=structuredClone(items);
      try {
        localStorage.setItem(clipboardKey,JSON.stringify(clipboard));
      } catch {
        // Keep the copied shapes available within this page.
      }
      pasteCount=0;
      status(items.length+" 個をコピーしました。");render();
    }
    function pasteShapes() {
      if(!clipboard.length)return;
      const items=structuredClone(clipboard),points=items.flatMap(cornersOf);
      const step=8*(1+(pasteCount++%5));
      const offset=(start,end,max)=>end+step<=max ? step : start-step>=0 ? -step : 0;
      const dx=offset(Math.min(...points.map(p=>p.x)),Math.max(...points.map(p=>p.x)),WIDTH);
      const dy=offset(Math.min(...points.map(p=>p.y)),Math.max(...points.map(p=>p.y)),HEIGHT);
      items.forEach(item=>translate(item,dx,dy));
      shapes.push(...items);
      chooseMany(items);tool="select";selectMore=false;clearNodes();
      status(items.length+" 個を貼り付けました。");render();
      if(leafShapes(items).some(item=>item.tool==="text")) requestOutlines().then(()=>{if(dialog.open)render(false);});
    }
    function area(a,b) {
      return {x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)};
    }
    function toggleSelection(index) {
      if(index<0)return;
      if(!selectedMany.size&&selected())selectedMany.add(selected());
      const s=shapes[index];
      if(selectedMany.has(s))selectedMany.delete(s);
      else selectedMany.add(s);
      selection=selectedMany.has(s)?index:shapes.findIndex(shape=>selectedMany.has(shape));
    }
    const nodeToggle=$("#vector-nodes"), nodeAdd=$("#vector-node-add"), nodeDelete=$("#vector-node-delete");
    const edgeCurve=$("#vector-edge-curve"), edgeAngle=$("#vector-edge-angle");
    const help=$("#vector-help");
    const templatePicker=$("#vector-template");
    const templates=root.StudioTemplates||[];
    $("#vector-library").hidden=!templates.length;
    templates.forEach((item,i)=>{
      const option=document.createElement("option");
      option.value=String(i);
      option.textContent=item.name;
      templatePicker.append(option);
    });
    let templatePreviewUrl="";
    function chosenTemplate(){return templates[Number(templatePicker.value)];}
    function refreshTemplatePreview() {
      const item=chosenTemplate();
      if(!item)return;
      if(templatePreviewUrl)URL.revokeObjectURL(templatePreviewUrl);
      const normalized=item.shapes.map(s=>({...defaults,...s}));
      templatePreviewUrl=URL.createObjectURL(new Blob([svg(normalized)],{type:"image/svg+xml"}));
      $("#vector-template-preview").src=templatePreviewUrl;
    }
    templatePicker.addEventListener("change",refreshTemplatePreview);
    $("#vector-template-add").addEventListener("click",()=>{
      const item=chosenTemplate();
      if(!item)return;
      if(!shapes.length&&["","ベクター画像"].includes($("#vector-name").value.trim())) $("#vector-name").value=item.name;
      shapes.push(...structuredClone(item.shapes).map(s=>({...defaults,...s})));
      selection=-1;
      selectedMany.clear();
      clearNodes();
      tool="select";
      status(item.name+" を追加しました。");
      render();
    });
    const selected=()=>shapes[selection];
    function valid(s) {
      if (s.tool==="text") return Boolean(s.text.trim());
      if (s.tool==="group") return s.children.some(valid);
      if (s.tool==="path") return Boolean(s.templateStyle) || s.nodes.length >= (s.closed ? 3 : 2);
      return s.tool==="line" ? Math.hypot(s.w,s.h)>1 : s.w>1&&s.h>1;
    }
    function status(message="") { error.textContent=message; }
    function requestOutlines() {
      if (glyphs) return Promise.resolve();
      status("文字の輪郭を読み込んでいます…");
      return loadGlyphs().then(()=>status(),()=>{
        status("文字の輪郭を読み込めません。利用できる文字は端末のフォントで表示します。");
      });
    }
    function selectionBox(s, handles=true) {
      const [w,h]=dimensions(s), group=piece("g",{transform:matrix(s)});
      group.append(piece("rect",{x:s.x,y:s.y,width:w,height:h,fill:"none",stroke:"#71e1c7",
        "stroke-width":1,"stroke-dasharray":"3 2","pointer-events":"none"}));
      if (!handles) return group;
      const middle=s.x+w/2;
      const above=transformed(basis(s),{x:middle,y:s.y-12});
      const side=above.y<4||above.y>HEIGHT-4||above.x<4||above.x>WIDTH-4?1:0;
      const edge=s.y+side*h, cy=edge+(side?12:-12);
      group.append(piece("line",{x1:middle,x2:middle,y1:edge,y2:cy,stroke:"#71e1c7","pointer-events":"none"}),
        piece("circle",{cx:middle,cy,r:3.3,fill:"#71e1c7",stroke:"#202331","data-handle":"rotate",cursor:"grab"}));
      corners.forEach(([x,y],i)=>{
        group.append(piece("rect",{x:s.x+x*w-2.6,y:s.y+y*h-2.6,width:5.2,height:5.2,fill:"#202331",
          stroke:"#71e1c7","stroke-width":1,"data-handle":i,cursor:i%2?"nesw-resize":"nwse-resize"}));
      });
      return group;
    }
    function localPoint(s,world) {
      const m=basis(s), relative=inverseDelta(m,world.x-m.cx,world.y-m.cy);
      return {x:m.cx+relative.x,y:m.cy+relative.y};
    }
    function fitPath(s) {
      const m=basis(s);
      path.reframe(s,(dx,dy)=>({x:m.a*dx+m.c*dy-dx,y:m.b*dx+m.d*dy-dy}));
    }
    function convertPath(s) {
      const m=basis(s);
      path.convert(s);
      const dx=s.x+s.w/2-m.cx,dy=s.y+s.h/2-m.cy;
      s.x+=m.a*dx+m.c*dy-dx;
      s.y+=m.b*dx+m.d*dy-dy;
    }
    function nodeControls(s) {
      const group=piece("g",{transform:matrix(s)});
      for(let i=0;i<(s.extraContours||[]).length;i++) {
        const d=path.alternateOutline(s,i);
        group.append(piece("path",{d,fill:"none",stroke:"#70808e","stroke-width":0.85,
          "stroke-dasharray":"2 2","pointer-events":"none"}));
        group.append(piece("path",{d,fill:"none",stroke:"transparent","stroke-width":8,
          "pointer-events":"stroke","data-path-contour":i}));
      }
      for(let i=0;i<path.count(s);i++) {
        const d=path.segment(s,i);
        group.append(piece("path",{d,fill:"none",stroke:i===selectedEdge?"#ffee98":"#71e1c7",
          "stroke-width":i===selectedEdge?1.7:0.65,"pointer-events":"none"}));
        group.append(piece("path",{d,fill:"none",stroke:"transparent","stroke-width":9,
          "pointer-events":"stroke","data-path-edge":i}));
      }
      const handles=new Map();
      if(path.hasEdge(s,selectedEdge)) {
        handles.set(selectedEdge,["out"]);
        handles.set((selectedEdge+1)%s.nodes.length,["in"]);
      }
      for(const index of nodes) handles.set(index,["in","out"]);
      for(const [index,keys] of handles) {
        const node=s.nodes[index], from=path.local(s,node.p);
        for(const key of keys) {
          if(!node[key])continue;
          const p=path.local(s,node[key]);
          group.append(piece("line",{x1:from.x,y1:from.y,x2:p.x,y2:p.y,stroke:"#ffee98","stroke-width":1,
            "pointer-events":"none"}));
          group.append(piece("circle",{cx:p.x,cy:p.y,r:3,fill:"#ffee98",stroke:"#31260a","stroke-width":0.8,
            "data-control-node":index,"data-control-key":key}));
        }
      }
      s.nodes.forEach((node,i)=>{
        const p=path.local(s,node.p);
        group.append(piece("circle",{cx:p.x,cy:p.y,r:3.25,
          fill:nodes.has(i)?"#71e1c7":"#222a2e",stroke:"#71e1c7","stroke-width":1.15,"data-path-node":i}));
      });
      return group;
    }
    function showNodeControls(s) {
      const active=nodeMode&&s?.tool==="path";
      nodeToggle.disabled=!s||["text","group","svgArt"].includes(s.tool);
      nodeToggle.setAttribute("aria-pressed",String(active));
      $("#vector-node-tools").hidden=!active;
      help.textContent=active
        ? addNode?"輪郭クリックで点を追加。Shift＋クリックで複数選択。Alt＋クリックで区間を選択。":"輪郭クリックで区間を選択。「ノードを追加」をオンにすると点を追加できます。"
        : "図形をドラッグで移動できます。四角の頂点や、ほかの図形の右下のハンドルを動かすと形が変わります。";
      if(!active)return;
      nodeAdd.setAttribute("aria-pressed",String(addNode));
      nodeDelete.disabled=!nodes.size||s.nodes.length-nodes.size<(s.closed?3:2);
      $("#vector-smooth").disabled=$("#vector-point").disabled=!nodes.size;
      edgeAngle.disabled=edgeCurve.disabled=!path.hasEdge(s,selectedEdge);
      if(edgeAngle.disabled){edgeAngle.value="";edgeCurve.textContent="曲線にする";return;}
      const {a,b,curved}=path.edge(s,selectedEdge),m=basis(s);
      const start=transformed(m,path.local(s,a.p)),end=transformed(m,path.local(s,b.p));
      edgeAngle.value=String(Math.round(Math.atan2(end.y-start.y,end.x-start.x)*1800/Math.PI)/10);
      edgeCurve.textContent=curved?"直線に戻す":"曲線にする";
    }
    function clearNodes() { nodes.clear();nodeMode=false;addNode=false;selectedNode=-1;selectedEdge=-1; }
    function render(syncFields=true) {
      checkpoint();
      undo.disabled=!past.length||saving;
      redo.disabled=!future.length||saving;
      const defs=piece("defs");
      stage.replaceChildren(defs,...shapes.map((s,i)=>body(s,defs,"preview"+i,i,targets)));
      const list=picked(),s=list.length===1?list[0]:null;
      if (tool==="select") {
        if(s)stage.append(nodeMode&&s.tool==="path"?nodeControls(s):selectionBox(s));
        else list.forEach(item=>stage.append(selectionBox(item,false)));
      }
      if(drag?.mode==="marquee"&&drag.end) {
        const {x,y,w,h}=area(drag.point,drag.end);
        stage.append(piece("rect",{x,y,width:w,height:h,fill:"#71e1c7","fill-opacity":0.18,
          stroke:"#71e1c7","stroke-width":0.7,"pointer-events":"none","data-marquee":""}));
      }
      showNodeControls(s);
      if(!nodeMode) help.textContent=list.length>1
        ? list.length+" 個を選択中。ドラッグでまとめて移動できます。"
        : s?.tool==="group"
          ? "グループ全体の幅・高さ・回転・傾きを変更できます。矢印キーでも移動できます。" 
          : "余白からドラッグして範囲選択。Shift＋クリックで図形を選択に追加できます。";
      if(tool==="bucket")help.textContent="下の塗りの色を選び、図形の内側や線をクリックします。";
      if(["rect","ellipse","line"].includes(tool)) help.textContent="Shiftを押しながら描くと、正方形・正円・45°刻みの線になります。";
      if(tool==="picker")help.textContent="適用先を選んで、取りたい色をクリックします。";
      if(tool==="select"&&s&&!nodeMode) {
        help.textContent="四隅でサイズ変更、丸い取っ手で回転。Shiftで45°刻み。"+
          (s.tool==="rect"?"Alt＋ドラッグで頂点を移動。":"");
      }
      orderButtons.forEach(button=>{button.disabled=!list.length||list.length===shapes.length||saving;});
      multi.setAttribute("aria-pressed",String(selectMore));
      groupButton.disabled=list.length<2;
      ungroup.disabled=!list.some(item=>item.tool==="group");
      flipButtons.forEach(button=>{button.disabled=!list.length||saving;});
      selectAll.disabled=!shapes.length;
      copyButton.disabled=!list.length||saving;
      pasteButton.disabled=!clipboard.length||saving;
      tools.forEach((button)=>button.setAttribute("aria-pressed",String(button.dataset.vectorTool===tool)));
      if (syncFields) {
        for (const input of fields) {
          const field=input.dataset.vectorField;
          input.disabled=!s || (s.tool==="text"&&field==="h");
          let value=s?.[field];
          if(s&&field==="h") value=dimensions(s)[1];
          if(s?.tool==="group"&&field==="w") value*=s.scaleX??1;
          if(s?.tool==="group"&&field==="h") value*=s.scaleY??1;
          input.value=s?String(round(value)):"";
        }
        $("#vector-text-fields").hidden=s?.tool!=="text";
        if (s) {
          color.value=s.color; endColor.value=s.endColor; fill.value=s.fill;
          $("#vector-gradient-angle").value=s.gradientAngle; $("#vector-opacity").value=s.opacity;
          for (const [input,key] of fillStops) input.value=s[key]??100;
          if (s.tool==="text") {
            if (document.activeElement!==textBox) textBox.value=s.text;
            textSize.value=s.size; font.value=s.font||"outline";
          }
        }
        paintOptions.forEach(input=>{input.disabled=tool==="bucket"?input.id==="vector-opacity":!s||s.tool==="group";});
        color.disabled=list.length>1||s?.tool==="group";
        const editable=Boolean(s&&!["group","svgArt"].includes(s.tool));
        [strokeColor,strokeWidth,strokeOpacity,strokeFill,strokeEnd].forEach(input=>{input.disabled=!editable;});
        strokeFill.value=s?.strokeFill??"solid";
        strokeEnd.value=s?.strokeEndColor??"#71e1c7";
        for (const [input,key,initial] of strokeGradientFields) {
          input.disabled=!editable;
          input.value=s?.[key]??initial;
        }
        dialog.querySelectorAll("[data-stroke-gradient-field]").forEach(label=>{
          label.hidden=!editable||strokeFill.value==="solid"||
            (strokeFill.value==="radial"&&label.contains($("#vector-stroke-angle")));
        });
        const outline=editable?linePaint(s):null;
        strokeColor.value=editable?(s.strokeColor ??
          (outline.stroke==="none" ? (s.templateStyle?.stroke!=="none" ? s.templateStyle?.stroke : null) || "#202331" : outline.stroke)):"#202331";
        strokeWidth.value=outline?outline["stroke-width"]:0;
        strokeOpacity.value=editable?(s.strokeOpacity??100):100;
        dialog.querySelectorAll("[data-gradient-field]").forEach((label)=>{label.hidden=fill.value==="solid"||
          (fill.value==="radial"&&label.contains($("#vector-gradient-angle")));});
      }
      for(const option of pickTarget.options) {
        option.disabled=$("#"+option.value).disabled||(!s&&option.value!=="vector-color");
      }
      if(pickTarget.selectedOptions[0]?.disabled)pickTarget.value="vector-color";
      $("#vector-delete").disabled=!list.length;
      $("#vector-cancel").disabled=saving;
      $("#vector-save").disabled=saving||!shapes.some(valid);
    }
    for(const button of orderButtons) button.addEventListener("click",()=>{
      const items=picked(), members=new Set(items);
      const mode=button.dataset.order;
      if(mode==="front"||mode==="back") {
        const others=shapes.filter(item=>!members.has(item));
        shapes=mode==="front"?others.concat(items):items.concat(others);
      } else {
        const step=mode==="forward"?1:-1;
        for(let i=step===1?shapes.length-2:1;i>=0&&i<shapes.length;i-=step) {
          if(members.has(shapes[i])&&!members.has(shapes[i+step])) {
            [shapes[i],shapes[i+step]]=[shapes[i+step],shapes[i]];
          }
        }
      }
      chooseMany(items);
      render();
    });
    function bucket(event) {
      const item=event.composedPath().map(el=>targets.get(el)).find(Boolean);
      if(!item||item.tool==="svgArt") {
        status("編集可能な図形をクリックしてください。");
        return;
      }
      const target=event.target;
      const local=new DOMPoint(event.clientX,event.clientY).matrixTransform(target.getScreenCTM().inverse());
      const stroke=item.tool==="line"||(item.tool==="path"&&!item.closed&&!item.templateStyle?.useFill)||
        (target.getAttribute("stroke")!=="none"&&target.isPointInStroke?.(local));
      if(stroke) {
        Object.assign(item,{strokeColor:color.value,strokeFill:fill.value,strokeEndColor:endColor.value,
          strokeGradientAngle:+$("#vector-gradient-angle").value,strokeStartOpacity:+fillStops[0][0].value,
          strokeEndOpacity:+fillStops[1][0].value,strokeOpacity:100});
        if(!linePaint(item)["stroke-width"]) item.strokeWidth=1;
      } else {
        Object.assign(item,{color:color.value,fill:fill.value,endColor:endColor.value,
          gradientAngle:+$("#vector-gradient-angle").value,fillStartOpacity:+fillStops[0][0].value,
          fillEndOpacity:+fillStops[1][0].value});
        if(item.templateStyle)item.templateStyle.useFill=true;
      }
      status();render(false);
    }
    async function sampleColor(point) {
      const image=new Image(), destination=$("#"+pickTarget.value);
      const url=URL.createObjectURL(new Blob([svg(shapes)],{type:"image/svg+xml"}));
      const before=current;
      try {
        image.src=url;
        await image.decode();
        if(!dialog.open||tool!=="picker"||before!==current)return;
        const canvas=document.createElement("canvas");
        canvas.width=canvas.height=1;
        const ctx=canvas.getContext("2d");
        ctx.drawImage(image,0.5-point.x*4,0.5-point.y*4,WIDTH*4,HEIGHT*4);
        const rgba=ctx.getImageData(0,0,1,1).data;
        if(!rgba[3])return status("色のある場所をクリックしてください。");
        destination.value="#"+Array.from(rgba.slice(0,3),v=>v.toString(16).padStart(2,"0")).join("");
        tool="select";
        destination.dispatchEvent(new Event("input"));
        status();render();
      } catch {
        status("色を取得できませんでした。");
      } finally { URL.revokeObjectURL(url); }
    }
    function coordinates(event) {
      const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(stage.getScreenCTM().inverse());
      return {x:clamp(point.x,0,WIDTH),y:clamp(point.y,0,HEIGHT)};
    }
    function newShape(point) {
      const base={...defaults,tool,x:point.x,y:point.y,w:0,h:0,color:color.value,reverse:false};
      if (tool==="text") {
        base.text="文字"; base.size=24;
        base.w=Math.max(30,Math.min(150,WIDTH-point.x));
      }
      shapes.push(base);choose(shapes.length-1);
    }
    stage.addEventListener("pointerdown",(event)=>{
      if (event.button!==0||drag) return;
      const point=coordinates(event);
      if(tool==="bucket")return bucket(event);
      if(tool==="picker")return sampleColor(point);
      if (tool==="text") {
        newShape(point);tool="select";render();textBox.focus();textBox.select();
        requestOutlines().then(()=>{if(dialog.open)render(false);});
        return;
      }
      const handle=event.target.dataset.handle;
      const shapeIndex=event.target.closest("[data-shape]")?.dataset.shape;
      const index=shapeIndex===undefined?-1:Number(shapeIndex);
      if (!nodeMode && tool==="select" && index>=0 && (event.shiftKey||selectMore)) {
        clearNodes();toggleSelection(index);render();return;
      }
      if (nodeMode&&selected()?.tool==="path") {
        const s=selected(), data=event.target.dataset;
        if(data.pathNode!==undefined) {
          selectedNode=Number(data.pathNode);
          if(event.shiftKey&&nodes.has(selectedNode)){
            nodes.delete(selectedNode);render();return;
          }
          if(!event.shiftKey&&!nodes.has(selectedNode))nodes.clear();
          nodes.add(selectedNode);
          selectedEdge=path.hasEdge(s,selectedNode)?selectedNode:selectedNode-1;
          drag={id:event.pointerId,mode:"node",point,index:selectedNode,original:structuredClone(s)};
        } else if(data.controlNode!==undefined) {
          drag={id:event.pointerId,mode:"control",index:Number(data.controlNode),key:data.controlKey,original:structuredClone(s)};
        } else if(data.pathContour!==undefined) {
          nodes.clear();path.selectContour(s,Number(data.pathContour));
          selectedNode=selectedEdge=-1;
          render();return;
        } else if(data.pathEdge!==undefined) {
          selectedEdge=Number(data.pathEdge);
          nodes.clear();
          if(addNode&&!event.altKey) {
            selectedNode=path.split(s,selectedEdge,localPoint(s,point));
            nodes.add(selectedNode);
          } else selectedNode=-1;
          render();
          return;
        } else {
          nodes.clear();
          const index=event.target.closest("[data-shape]")?.dataset.shape;
          if(index!==undefined&&Number(index)!==selection) {
            choose(Number(index));selectedNode=selectedEdge=-1;
            if(["text","group","svgArt"].includes(selected()?.tool))clearNodes();
            else convertPath(selected());
          } else {
            selectedNode=selectedEdge=-1;
          }
          render();return;
        }
        event.preventDefault();stage.setPointerCapture(event.pointerId);render();
        return;
      }
      if (tool==="select") {
        if (handle!==undefined&&selected()) {
          const original=structuredClone(selected());
          const m=basis(original);
          const mode=handle==="rotate"?"rotate":event.altKey&&original.tool==="rect"?"corner":"resize";
          const vertices=(original.vertices||corners).map(([x,y])=>
            transformed(m,{x:original.x+x*original.w,y:original.y+y*original.h}));
          drag={id:event.pointerId,mode,handle,original,m,vertices,point};
        } else {
          if(index>=0&&selectedMany.has(shapes[index])&&selectedMany.size>1) {
            drag={id:event.pointerId,mode:"moveMany",point,items:picked(),dx:0,dy:0,moved:false,index};
          } else if(index<0) {
            const additive=event.shiftKey||selectMore;
            drag={id:event.pointerId,mode:"marquee",point,end:null,before:additive?picked():[]};
            if(!additive)choose(-1);
          } else {
            choose(index);
            drag={id:event.pointerId,mode:"move",point,original:{...selected()}};
          }
        }
      } else {
        newShape(point);
        drag={id:event.pointerId,mode:"draw",point};
      }
      event.preventDefault();stage.setPointerCapture(event.pointerId);render();
    });
    stage.addEventListener("pointermove",(event)=>{
      if (drag?.id!==event.pointerId) return;
      const point=coordinates(event), s=selected();
      const {original}=drag;
      if (drag.mode==="marquee") {
        drag.end=point;
      } else if (drag.mode==="node") {
        const delta=inverseDelta(basis(original),point.x-drag.point.x,point.y-drag.point.y);
        for(const index of nodes) {
          const start=path.local(original,original.nodes[index].p);
          path.moving(s,index,{x:start.x+delta.x,y:start.y+delta.y});
        }
      } else if (drag.mode==="control") {
        path.moveHandle(s,drag.index,drag.key,localPoint(drag.original,point));
      } else if (drag.mode==="moveMany") {
        const dx=point.x-drag.point.x,dy=point.y-drag.point.y;
        if (!drag.moved&&Math.abs(dx)+Math.abs(dy)<1) return;
        drag.moved=true;
        drag.items.forEach(item=>translate(item,dx-drag.dx,dy-drag.dy));
        Object.assign(drag,{dx,dy});
      } else if (drag.mode==="move") {
        const dx=point.x-drag.point.x,dy=point.y-drag.point.y;
        const x=clamp(original.x+dx,-WIDTH,WIDTH),y=clamp(original.y+dy,-HEIGHT,HEIGHT);
        translate(s,x-s.x,y-s.y);
      } else if (drag.mode==="rotate") {
        const {cx,cy}=drag.m;
        const bearing=p=>Math.atan2(p.y-cy,p.x-cx);
        const angle=original.angle+(bearing(point)-bearing(drag.point))*180/Math.PI;
        s.angle=(event.shiftKey?Math.round(angle/45)*45:angle)%360;
      } else if (drag.mode==="corner") {
        const vertices=drag.vertices.map((v,i)=>i===Number(drag.handle)?point:v);
        const left=Math.min(...vertices.map(v=>v.x)),top=Math.min(...vertices.map(v=>v.y));
        const w=Math.max(2,Math.max(...vertices.map(v=>v.x))-left),h=Math.max(2,Math.max(...vertices.map(v=>v.y))-top);
        Object.assign(s,{x:left,y:top,w,h,angle:0,skew:0,scaleX:1,scaleY:1,flipX:false,flipY:false,vertices:vertices.map(v=>[(v.x-left)/w,(v.y-top)/h])});
      } else if (drag.mode==="resize") {
        const [right,bottom]=corners[Number(drag.handle)], m=drag.m;
        const anchor=cornersOf(original)[(Number(drag.handle)+2)%4];
        const diff=inverseDelta(m,point.x-anchor.x,point.y-anchor.y);
        const min=s.tool==="line"?0:2;
        const width=diff.x*(right?1:-1),height=diff.y*(bottom?1:-1);
        if (s.tool==="group") {
          s.scaleX=clamp(width*(original.scaleX??1),2,WIDTH)/original.w;
          s.scaleY=clamp(height*(original.scaleY??1),2,HEIGHT)/original.h;
        } else {
          s.w=clamp(width,min,WIDTH);
          if (s.tool==="text") s.size=clamp(original.size*height/dimensions(original)[1],6,80);
          else s.h=clamp(height,min,HEIGHT);
        }
        const fixed=cornersOf(s)[(Number(drag.handle)+2)%4];
        translate(s,anchor.x-fixed.x,anchor.y-fixed.y);
      } else {
        const dx=point.x-drag.point.x,dy=point.y-drag.point.y;
        if(event.shiftKey) {
          const start=drag.point;
          const limitX=dx<0?start.x:WIDTH-start.x,limitY=dy<0?start.y:HEIGHT-start.y;
          const angle=Math.round(Math.atan2(dy,dx)*4/Math.PI)*Math.PI/4;
          const horizontal=tool==="line"&&Math.abs(Math.sin(angle))<0.01;
          const vertical=tool==="line"&&Math.abs(Math.cos(angle))<0.01;
          const side=Math.min(Math.max(Math.abs(dx),Math.abs(dy)),limitX,limitY);
          point.x=start.x+(vertical?0:horizontal?dx:(dx<0?-side:side));
          point.y=start.y+(horizontal?0:vertical?dy:(dy<0?-side:side));
        }
        Object.assign(s,{x:Math.min(drag.point.x,point.x),y:Math.min(drag.point.y,point.y),
          w:Math.abs(point.x-drag.point.x),h:Math.abs(point.y-drag.point.y),reverse:dx*dy<0});
      }
      render();
    });
    function finish(event) {
      if (drag?.id!==event.pointerId) return;
      if (drag.mode==="marquee"&&drag.end&&event.type==="pointerup") {
        const box=area(drag.point,coordinates(event));
        if(box.w>1&&box.h>1) {
          const gathered=new Set(drag.before);
          for(const item of shapes) if(cornersOf(item).every(({x,y})=>
            x>=box.x&&x<=box.x+box.w&&y>=box.y&&y<=box.y+box.h)) gathered.add(item);
          chooseMany(shapes.filter(item=>gathered.has(item)));
        }
      }
      if (drag.mode==="draw"&&!valid(selected())) {shapes.splice(selection,1);selection=-1;}
      if (drag.mode==="node"||drag.mode==="control") fitPath(selected());
      if (drag.mode==="moveMany"&&!drag.moved) choose(drag.index);
      drag=null;render();
    }
    for (const event of ["pointerup","pointercancel","lostpointercapture"]) stage.addEventListener(event,finish);
    tools.forEach(button=>button.addEventListener("click",()=>{
      clearNodes();
      tool=button.dataset.vectorTool;
      if(tool==="bucket") {
        choose(-1);selectMore=false;
        for(const [input] of fillStops)if(!input.value)input.value=100;
      } else if(tool==="picker") {
        if(picked().length>1||selected()?.tool==="group")choose(-1);
        if(!selected()||selected().tool==="svgArt") {
          choose(-1);
          pickTarget.value="vector-color";
        }
      } else if(tool!=="select") { choose(-1); selectMore=false; }
      render();
      if(tool==="text") requestOutlines().then(()=>{if(dialog.open)render(false);});
    }));
    fields.forEach(input=>input.addEventListener("change",()=>{
      const s=selected();
      if (s&&Number.isFinite(input.valueAsNumber)) {
        const k=input.dataset.vectorField;
        const min=(k==="w"||k==="h") && s.tool!=="line" ? 2 : +input.min;
        const value=clamp(input.valueAsNumber,min,+input.max);
        if(s.tool==="group"&&k==="x") translate(s,value-s.x,0);
        else if(s.tool==="group"&&k==="y") translate(s,0,value-s.y);
        else if(s.tool==="group"&&k==="w") s.scaleX=value/s.w;
        else if(s.tool==="group"&&k==="h") s.scaleY=value/s.h;
        else s[k]=value;
      }
      render();
    }));
    for (const [input,key,event] of [[color,"color","input"],[endColor,"endColor","input"],[fill,"fill","change"],
      [$("#vector-gradient-angle"),"gradientAngle","change"],[$("#vector-opacity"),"opacity","change"],
      [font,"font","change"],[textSize,"size","change"],[textBox,"text","input"],...fillStops.map(([input,key])=>[input,key,"change"])]) {
      input.addEventListener(event,()=>{
        const s=selected();
        if(tool==="bucket"){render();return;}
        if (!s||s.tool==="group"||picked().length>1)return;
        if(input.type==="number") {
          if(Number.isFinite(input.valueAsNumber)) s[key]=clamp(input.valueAsNumber,+input.min,+input.max);
        } else s[key]=input.value;
        render(input!==textBox);
      });
    }
    strokeColor.addEventListener("input",()=>{
      const s=selected();
      if(strokeColor.disabled||!s)return;
      if(linePaint(s)["stroke-width"]===0) s.strokeWidth=1;
      s.strokeColor=strokeColor.value;
      render();
    });
    strokeFill.addEventListener("change",()=>{
      const s=selected();
      if(strokeFill.disabled||!s) return;
      s.strokeFill=strokeFill.value;
      s.strokeColor??=strokeColor.value;
      if(s.strokeFill!=="solid"&&linePaint(s)["stroke-width"]===0) s.strokeWidth=1;
      render();
    });
    strokeEnd.addEventListener("input",()=>{
      const s=selected();
      if(strokeEnd.disabled||!s) return;
      s.strokeEndColor=strokeEnd.value;
      render();
    });
    for (const [input,key] of [[strokeWidth,"strokeWidth"],[strokeOpacity,"strokeOpacity"],...strokeGradientFields]) {
      input.addEventListener("change",()=>{
        const s=selected();
        if(input.disabled||!s)return;
        if(Number.isFinite(input.valueAsNumber)) s[key]=clamp(input.valueAsNumber,+input.min,+input.max);
        render();
      });
    }
    nodeToggle.addEventListener("click",()=>{
      const s=selected();
      if(!s||["text","group","svgArt"].includes(s.tool)||picked().length>1)return;
      if(nodeMode)clearNodes();
      else {tool="select";nodeMode=true;addNode=true;convertPath(s);}
      render();
    });
    nodeAdd.addEventListener("click",()=>{ addNode=!addNode; render(); });
    nodeDelete.addEventListener("click",()=>{
      const s=selected();
      if(!s||nodeDelete.disabled)return;
      for(const index of [...nodes].sort((a,b)=>b-a)) path.remove(s,index);
      nodes.clear();fitPath(s);selectedNode=selectedEdge=-1;render();
    });
    function setSmooth(smooth) {
      const s=selected();
      if(!nodeMode||!s||!nodes.size)return;
      const list=s.nodes, n=list.length;
      for(const i of nodes) {
        const node=list[i];
        delete node.in;delete node.out;
        if(!smooth) continue;
        const prev=list[(i+n-1)%n],next=list[(i+1)%n];
        const a=s.closed||i>0?prev.p:node.p;
        const b=s.closed||i<n-1?next.p:node.p;
        const tangent=b.map((v,j)=>(v-a[j])/6);
        if(a!==node.p)node.in=node.p.map((v,j)=>v-tangent[j]);
        if(b!==node.p)node.out=node.p.map((v,j)=>v+tangent[j]);
      }
      fitPath(s);render();
    }
    $("#vector-smooth").addEventListener("click",()=>setSmooth(true));
    $("#vector-point").addEventListener("click",()=>setSmooth(false));
    edgeCurve.addEventListener("click",()=>{
      const s=selected();
      if(!s||!path.hasEdge(s,selectedEdge))return;
      path.setCurved(s,selectedEdge,!path.edge(s,selectedEdge).curved);
      render();
    });
    edgeAngle.addEventListener("change",()=>{
      const s=selected();
      if(!s||!path.hasEdge(s,selectedEdge)||!Number.isFinite(edgeAngle.valueAsNumber)){render();return;}
      const {a,b}=path.edge(s,selectedEdge),m=basis(s);
      const start=transformed(m,path.local(s,a.p)),end=transformed(m,path.local(s,b.p));
      const length=Math.max(1,Math.hypot(end.x-start.x,end.y-start.y));
      const theta=radians(clamp(edgeAngle.valueAsNumber,-180,180));
      const world={x:start.x+Math.cos(theta)*length,y:start.y+Math.sin(theta)*length};
      path.moving(s,(selectedEdge+1)%s.nodes.length,localPoint(s,world));
      fitPath(s);render();
    });
    copyButton.addEventListener("click",copyShapes);
    pasteButton.addEventListener("click",pasteShapes);
    const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    dialog.addEventListener("keydown",event=>{
      if (event.altKey||saving||drag||event.target.closest("input,textarea,select,[contenteditable]")) return;
      if (!event.ctrlKey&&!event.metaKey) {
        if(nodeMode&&["Delete","Backspace"].includes(event.key)){
          event.preventDefault();nodeDelete.click();return;
        }
        const direction=directions[event.key];
        const items=picked();
        if(!direction||!items.length) return;
        event.preventDefault();
        const step=event.shiftKey?10:1;
        if(nodeMode&&nodes.size) {
          const s=selected(),delta=inverseDelta(basis(s),direction[0]*step,direction[1]*step);
          for(const index of nodes) {
            const p=path.local(s,s.nodes[index].p);
            path.moving(s,index,{x:p.x+delta.x,y:p.y+delta.y});
          }
          fitPath(s);
        } else items.forEach(s=>translate(s,direction[0]*step,direction[1]*step));
        render();
        return;
      }
      if(event.shiftKey&&event.key.toLowerCase()==="z"){event.preventDefault();redo.click();return;}
      if(event.shiftKey)return;
      if(event.key.toLowerCase()==="z"||event.key.toLowerCase()==="y") {
        event.preventDefault();
        (event.key.toLowerCase()==="y"?redo:undo).click();
      }
      if(event.key.toLowerCase()==="c"&&picked().length) {event.preventDefault();copyShapes();}
      if(event.key.toLowerCase()==="v"&&clipboard.length) {event.preventDefault();pasteShapes();}
    });
    multi.addEventListener("click",()=>{selectMore=!selectMore;tool="select";clearNodes();render();});
    selectAll.addEventListener("click",()=>{
      tool="select";selectMore=false;clearNodes();
      selectedMany.clear();shapes.forEach(s=>selectedMany.add(s));
      selection=shapes.length?shapes.length-1:-1;
      render();
    });
    for (const button of flipButtons) {
      button.addEventListener("click",()=>{
        const items=picked();
        if (!items.length || saving) return;
        const horizontal=button.dataset.vectorFlip==="x";
        const {x,y,w,h}=boundsOf(items);
        const center=horizontal?x+w/2:y+h/2;
        items.forEach(item=>reflectShape(item,horizontal,center));
        render();
      });
    }
    groupButton.addEventListener("click",()=>{
      const items=picked();
      if(items.length<2)return;
      const combined=group(items), members=new Set(items), top=shapes.indexOf(items.at(-1));
      shapes=shapes.flatMap((s,i)=>i===top?[combined]:members.has(s)?[]:[s]);
      choose(shapes.indexOf(combined));selectMore=false;clearNodes();render();
    });
    ungroup.addEventListener("click",()=>{
      const members=new Set(picked());
      const detached=[];
      shapes=shapes.flatMap(s=>{
        if(!members.has(s))return [s];
        const list=s.tool==="group"?detachGroup(s):[s];
        detached.push(...list);
        return list;
      });
      selectedMany.clear();detached.forEach(s=>selectedMany.add(s));
      selection=shapes.indexOf(detached.at(-1));
      selectMore=false;clearNodes();render();
    });
    $("#vector-delete").addEventListener("click",()=>{
      const removed=new Set(picked());
      shapes=shapes.filter(s=>!removed.has(s));
      choose(-1);clearNodes();render();
    });
    dialog.addEventListener("cancel",(event)=>{if(saving)event.preventDefault();});
    $("#vector-cancel").addEventListener("click",()=>dialog.close());
    $("#vector-save").addEventListener("click",async ()=>{
      const saved=structuredClone(shapes.filter(valid));
      if(!saved.length||saving)return;
      saving=true;render();
      try {
        if(leafShapes(saved).some(s=>s.tool==="text")) await requestOutlines();
        const name=$("#vector-name").value.trim()||"ベクター画像";
        if(await commit({shapes:saved,svg:svg(saved),width:WIDTH,height:HEIGHT,name,editing,costumeOwner})) dialog.close();
      } catch(err) {status(err.message);}
      finally {saving=false;if(dialog.open)render();}
    });
    return {open(layer=null, owner=null) {
      editing=layer;
      costumeOwner=owner;
      past.length=0;future.length=0;current=null;
      shapes=structuredClone(layer?.shapes||[]).map(s=>({...defaults,...s}));
      if (layer?.dataFormat==="svg"&&!layer.shapes) shapes=[{...defaults,tool:"svgArt",x:0,y:0,w:WIDTH,h:HEIGHT,
        source:new TextDecoder().decode(layer.bytes)}];
      choose(-1);selectMore=false;drag=null;tool=layer?"select":"rect";saving=false;clearNodes();
      $("#vector-name").value=layer?.name||(costumeOwner?"コスチューム":"ベクター画像");
      status(clipboard.length?"コピーした図形を貼り付けできます。":"");
      dialog.showModal();render();
      stage.focus({preventScroll:true});
      if(templates.length&&!templatePreviewUrl)refreshTemplatePreview();
      if(leafShapes(shapes).some(s=>s.tool==="text")) requestOutlines().then(()=>{if(dialog.open)render();});
    }};
  }
  root.AnimationVector={setup,importSvg};
})(globalThis);



