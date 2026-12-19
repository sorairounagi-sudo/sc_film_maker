/* Procedural artwork for the bundled animation effects. */
((root) => {
  const {FPS,nearest}=root.AnimationStudio;
  const size=256, center=size/2, tau=2*Math.PI;
  const clamp=value=>nearest(value,0,1);
  const easeOut=value=>1-Math.pow(1-clamp(value),3);
  const fade=(time,start,end)=>1-clamp((time-start)/(end-start));
  const presets={
    explosion:{name:"爆発",color:"#ffae52",duration:1.25,cycle:1.25,loop:false,draw:drawExplosion},
    smoke:{name:"煙",color:"#9eabbc",duration:2,cycle:2,loop:true,draw:drawSmoke},
    lingeringSmoke:{name:"滞留する煙",color:"#9eabbc",duration:2,cycle:2,loop:true,draw:drawLingeringSmoke},
    flame:{name:"炎",color:"#ff8d3d",duration:2,cycle:2,loop:true,draw:drawFlame},
    straightSlash:{name:"斬撃（直線）",color:"#74daff",duration:.5,cycle:.5,loop:false,draw:drawStraightSlash},
    longSlash:{name:"斬撃（長い直線）",color:"#74daff",duration:.75,cycle:.75,loop:false,width:448,draw:drawLongSlash},
    crescentSlash:{name:"斬撃（半円）",color:"#a8aaff",duration:.75,cycle:.75,loop:false,tiltable:true,draw:drawCrescentSlash},
    frontImpact:{name:"衝撃（正面）",color:"#ffc565",duration:.75,cycle:.75,loop:false,draw:drawFrontImpact},
    sideImpact:{name:"衝撃（横向き）",color:"#ff9f59",duration:.75,cycle:.75,loop:false,draw:drawSideImpact}
  };
  const CACHE_LIMIT=6;
  const cache=new Map();

  function random(seed) {
    return () => {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return seed/4294967296;
    };
  }
  const rand=random(7115);
  const smoke=Array.from({length:13},(_,index)=>({
    angle:tau*(index+rand()*.7)/13, radius:28+rand()*58, size:12+rand()*16,
    delay:.035+rand()*.14, lift:22+rand()*15, warmth:rand()
  }));
  const sparks=Array.from({length:24},(_,index)=>({
    angle:tau*(index+rand()*.85)/24, distance:55+rand()*62, width:1+rand()*2.5,
    delay:rand()*.115, life:.42+rand()*.67, curl:(rand()-.5)*.7, gold:rand()>.34
  }));
  const petals=Array.from({length:24},(_,i)=>i%2 ? .56+rand()*.24 : .83+rand()*.17);

  function glow(ctx,x,y,r,stops) {
    const color=ctx.createRadialGradient(x,y,0,x,y,r);
    for (const [at,value] of stops) color.addColorStop(at,value);
    ctx.fillStyle=color;
    ctx.fillRect(x-r,y-r,r*2,r*2);
  }
  function colorPalette(color) {
    const rgb=[1,3,5].map(index=>parseInt(color.slice(index,index+2),16));
    const mix=(target,amount,alpha=1)=>{
      const channels=rgb.map((value,index)=>Math.round(value+(target[index]-value)*amount));
      return "rgba("+channels.join(",")+","+alpha+")";
    };
    const light=(amount,alpha)=>mix([255,255,255],amount,alpha);
    const dark=(amount,alpha)=>mix([0,0,0],amount,alpha);
    return {
      energy:{core:light(.96),light:light(.58),main:light(.07,.92),
        glow:light(.16,.8),haze:light(.0,.25),clear:light(0,0)},
      vapor:{body:mix([77,71,95],.42,.78),edge:mix([65,62,85],.5,.32),
        light:light(.38,.72),clear:dark(.16,0)},
      ring:light(.25), glow:[light(.77),light(.19),dark(.1,.52),dark(.26,0)],
      fill:[light(.97),light(.73),light(.25),dark(.22)],
      trail:[light(.18),dark(.16)], spark:[light(.72),light(.29)],
      flame:color==="#ff8d3d"?{
        halo:["rgba(255,133,34,.48)","rgba(230,64,19,.18)","rgba(230,49,18,0)"],
        bed:["rgba(255,255,216,.86)","rgba(255,184,50,.53)","rgba(255,133,34,0)"],
        ember:["#ff812b","#ffefb4","rgba(255,91,20,0)"],
        layers:[
          ["#b62e17","#ed4c16","#f96920","rgba(248,57,19,.74)"],
          ["#ed5c17","#ff9b29","#ffbb39","rgba(255,122,25,.79)"],
          ["#ffa324","#ffdd61","#ffeb83","rgba(255,174,46,.79)"],
          ["#fff9c0","#fffde5","#fff2a1","rgba(255,197,61,.74)"]
        ]
      }:{
        halo:[light(.18,.48),dark(.18,.18),dark(.21,0)],
        bed:[light(.93,.86),light(.35,.53),light(.03,0)],
        ember:[light(.18),light(.76),dark(.08,0)],
        layers:[
          [dark(.48),dark(.16),light(.03),dark(.1,.74)],
          [dark(.21),light(.12),light(.3),light(.04,.79)],
          [light(.18),light(.51),light(.67),light(.26,.79)],
          [light(.84),light(.96),light(.79),light(.39,.74)]
        ]
      },
      smoke:(heat)=>[
        mix([75,68,86],.63-.3*heat,.86),mix([75,68,86],.76,.62),mix([75,68,86],.84,0)
      ]
    };
  }
  function drawExplosion(ctx,t,palette) {
    ctx.save();
    ctx.translate(center,center);

    for (const puff of smoke) {
      const age=t-puff.delay;
      if (age<=0) continue;
      const travel=easeOut(age*.89);
      const x=Math.cos(puff.angle)*puff.radius*travel;
      const y=Math.sin(puff.angle)*puff.radius*travel-puff.lift*age;
      const radius=puff.size*(.54+.85*travel);
      ctx.globalAlpha=clamp(age/.16)*fade(t,.51,1.25)*.8;
      const heat=fade(age,0,.47)*puff.warmth;
      const colors=palette?.smoke(heat) || [
        "rgba("+Math.round(92+85*heat)+","+Math.round(69+28*heat)+",92,.86)",
        "rgba(88,69,93,.62)","rgba(83,69,92,0)"
      ];
      glow(ctx,x,y,radius,[[0,colors[0]],[.55,colors[1]],[1,colors[2]]]);
    }

    const shock=fade(t,.03,.45);
    if (shock>0) {
      ctx.globalAlpha=shock*.84;
      ctx.strokeStyle=palette?.ring || "#ffae52";
      ctx.lineWidth=.7+shock*2;
      ctx.beginPath();ctx.arc(0,0,12+easeOut(t/.55)*104,0,tau);ctx.stroke();
      ctx.globalAlpha=shock*.23;
      ctx.lineWidth=6;
      ctx.stroke();
    }

    const fire=fade(t,.07,.64);
    if (fire>0) {
      const radius=19+easeOut(t/.48)*50;
      ctx.globalAlpha=fire*.88;
      const halo=palette?.glow || ["#fff4c4","#ffaf35","rgba(255,92,23,.52)","rgba(255,69,22,0)"];
      glow(ctx,0,0,radius*1.6,[[0,halo[0]],[.23,halo[1]],[.55,halo[2]],[1,halo[3]]]);
      const fill=ctx.createRadialGradient(-5,-5,1,0,0,radius);
      const colors=palette?.fill || ["#fffdf3","#fff1a4","#ffae42","#f74e23"];
      [0,.46,.77,1].forEach((stop,index)=>fill.addColorStop(stop,colors[index]));
      const points=petals.map((length,index)=>{
        const angle=index*tau/petals.length+.13+t*.75;
        return [Math.cos(angle)*radius*length,Math.sin(angle)*radius*length];
      });
      ctx.globalAlpha=Math.pow(fire,1.65);
      ctx.fillStyle=fill;
      ctx.beginPath();
      ctx.moveTo((points.at(-1)[0]+points[0][0])/2,(points.at(-1)[1]+points[0][1])/2);
      points.forEach(([x,y],index)=>{
        const next=points[(index+1)%points.length];
        ctx.quadraticCurveTo(x,y,(x+next[0])/2,(y+next[1])/2);
      });
      ctx.closePath();ctx.fill();
    }

    for (const spark of sparks) {
      const age=(t-spark.delay)/spark.life;
      if (age<0||age>=1) continue;
      function point(part) {
        const travel=6+easeOut(part*.88)*spark.distance;
        const angle=spark.angle+spark.curl*part;
        return [Math.cos(angle)*travel,Math.sin(angle)*travel+part*part*19];
      }
      const [x,y]=point(age), [tailX,tailY]=point(Math.max(0,age-.16)), [midX,midY]=point(Math.max(0,age-.065));
      const alpha=clamp(.25+age/.065)*fade(age,.24,1);
      ctx.globalAlpha=alpha*.5;
      ctx.strokeStyle=palette?palette.trail[Number(!spark.gold)]:(spark.gold?"#ff9c39":"#ff622d");
      ctx.lineWidth=spark.width+1;
      ctx.lineCap="round";
      ctx.beginPath();ctx.moveTo(tailX,tailY);ctx.quadraticCurveTo(midX,midY,x,y);ctx.stroke();
      ctx.globalAlpha=alpha;
      ctx.fillStyle=palette?palette.spark[Number(!spark.gold)]:(spark.gold?"#fff1a0":"#ff8d48");
      ctx.beginPath();ctx.arc(x,y,.38+spark.width*alpha*.58,0,tau);ctx.fill();
    }
    ctx.restore();
  }

  function vaporPuff(ctx,x,y,r,angle,palette) {
    const alpha=ctx.globalAlpha;
    const {body,edge,light}=palette.vapor;
    glow(ctx,x,y,r,[[0,body],[.57,edge],[1,palette.vapor.clear]]);
    ctx.globalAlpha=alpha*.54;
    for (let i=0;i<3;i++) {
      const turn=angle+i*tau/3;
      const radius=r*(.46+.08*i);
      const px=x+Math.cos(turn)*r*.35, py=y+Math.sin(turn)*r*.35;
      glow(ctx,px,py,radius,[[0,body],[.46,edge],[1,palette.vapor.clear]]);
    }
    ctx.globalAlpha=alpha*.36;
    glow(ctx,x-r*.18,y-r*.23,r*.64,[[0,light],[.4,edge],[1,palette.vapor.clear]]);
    ctx.globalAlpha=alpha;
  }

  function drawSmoke(ctx,t,palette) {
    const puffs=smoke.map((puff,index)=>({puff,age:(t/2+index/smoke.length)%1}));
    puffs.sort((a,b)=>b.age-a.age);
    for (const {puff,age} of puffs) {
      const lean=13*Math.sin(t*Math.PI+.5)*age;
      const x=center+lean+Math.cos(puff.angle)*(7+29*age)+Math.sin(t*Math.PI+puff.angle)*9*age;
      const y=center+72-150*age+Math.sin(puff.angle)*10*age;
      const radius=puff.size*(.45+1.14*age);
      ctx.globalAlpha=.87*clamp(age/.14)*fade(age,.51,1);
      vaporPuff(ctx,x,y,radius,puff.angle+age*1.7,palette);
    }
    ctx.globalAlpha=1;
  }

  function drawLingeringSmoke(ctx,t,palette) {
    const colors=palette.smoke(0);
    const phase=t*Math.PI;
    const cloud=[[0,colors[0]],[.43,colors[1]],[1,colors[2]]];
    // A broad body stays at the origin while smaller wisps spread sideways.
    ctx.save();
    ctx.translate(center,center);
    ctx.scale(1,.44);
    ctx.globalAlpha=.66+.055*Math.sin(phase);
    glow(ctx,0,0,82,cloud);
    ctx.restore();

    const wisps=smoke.map((puff,index)=>({puff,index,age:(t/2+index/smoke.length)%1}));
    wisps.sort((a,b)=>b.age-a.age);
    for (const {puff,index,age} of wisps) {
      const side=index%2===0?-1:1;
      const drift=7+easeOut(age*.8)*(39+puff.radius*.43);
      const x=center+side*drift+5*Math.sin(phase+puff.angle);
      const y=center+11*Math.sin(puff.angle)+4*Math.sin(phase*2+puff.angle);
      const radius=puff.size*(.72+.52*age);
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(1,.58-.1*age);
      ctx.globalAlpha=.86*clamp(age/.21)*fade(age,.48,1);
      vaporPuff(ctx,0,0,radius,puff.angle+age*1.7,palette);
      ctx.restore();
    }
  }

  const flameTongues=[
    {x:-26, width:26, height:79, lean:-19, phase:2.7, heat:0},
    {x:25, width:29, height:104, lean:26, phase:4.7, heat:0},
    {x:0, width:47, height:139, lean:-10, phase:.3, heat:0},
    {x:-14, width:28, height:108, lean:13, phase:1.2, heat:1},
    {x:20, width:19, height:77, lean:-8, phase:4.4, heat:1},
    {x:-2, width:23, height:77, lean:12, phase:2.1, heat:2},
    {x:7, width:13, height:51, lean:-7, phase:5.1, heat:3}
  ];

  function drawTongue(ctx,t,baseY,tongue,colors) {
    const {x,width,height,lean,phase}=tongue;
    const wave=Math.sin(t*3+phase), flicker=Math.sin(t*7+phase*1.3);
    const h=height*(1+.089*wave+.044*flicker);
    const w=width*(1+.078*Math.sin(t*4+phase));
    const baseX=center+x+2*wave;
    const tipX=baseX+lean+15*wave+4*flicker;
    const tipY=baseY-h;
    const shoulder=baseX+10*Math.sin(t*2+phase);
    const fill=ctx.createLinearGradient(baseX,baseY+15,tipX,tipY);
    fill.addColorStop(0,colors[0]);
    fill.addColorStop(.29,colors[1]);
    fill.addColorStop(.72,colors[2]);
    fill.addColorStop(1,colors[3]);
    ctx.fillStyle=fill;
    ctx.beginPath();
    ctx.moveTo(baseX-w*.61,baseY+8);
    ctx.bezierCurveTo(baseX-w*1.11,baseY-h*.18,shoulder-w*.49,baseY-h*.36,shoulder-w*.27,baseY-h*.53);
    ctx.bezierCurveTo(shoulder-w*.03,baseY-h*.75,tipX-w*.44,tipY+h*.18,tipX,tipY);
    ctx.bezierCurveTo(tipX-w*.16,tipY+h*.24,shoulder+w*.55,baseY-h*.56,shoulder+w*.52,baseY-h*.39);
    ctx.bezierCurveTo(shoulder+w*.50,baseY-h*.23,baseX+w*.92,baseY-h*.12,baseX+w*.59,baseY+8);
    ctx.quadraticCurveTo(baseX-w*.01,baseY+23,baseX-w*.61,baseY+8);
    ctx.fill();
  }

  function drawFlame(ctx,t,palette) {
    const phase=t*Math.PI, baseY=center+56;
    const colors=palette.flame;

    ctx.globalAlpha=.76+.13*Math.sin(phase*3)+.08*Math.sin(phase*7);
    glow(ctx,center,baseY-25,91,[[0,colors.halo[0]],[.6,colors.halo[1]],[1,colors.halo[2]]]);
    for (let i=0;i<4;i++) {
      const age=(t/2+i/4)%1;
      const side=i%2===0?-1:1;
      ctx.globalAlpha=.24*clamp(age*6)*fade(age,.38,1);
      glow(ctx,center+side*(18+30*age),baseY-48-83*age,19+12*age,
        [[0,colors.ember[0]],[.43,colors.halo[1]],[1,colors.halo[2]]]);
    }
    ctx.globalAlpha=1;
    for (const tongue of flameTongues) {
      drawTongue(ctx,phase,baseY,tongue,colors.layers[tongue.heat]);
    }
    for (let i=0;i<3;i++) {
      const age=(t*1.5+i/3)%1;
      const side=i%2===0?-1:1;
      ctx.globalAlpha=.48*clamp(age*7)*fade(age,.31,1);
      const filament={x:side*(12+16*age),width:5+5*(1-age),
        height:20+23*age,lean:side*(8+14*age),phase:i*2.1,heat:1};
      drawTongue(ctx,phase,baseY-49-age*72,filament,colors.layers[filament.heat]);
    }
    ctx.globalAlpha=.56+.21*Math.sin(phase*5);
    glow(ctx,center+3*Math.sin(phase*2),baseY+1,33,[[0,colors.bed[0]],[.38,colors.bed[1]],[1,colors.bed[2]]]);
    for (let i=0;i<16;i++) {
      const spark=sparks[i];
      const age=(t/2+i/16)%1;
      const travel=110+spark.distance*.27;
      const slope=Math.cos(spark.angle)*(30+spark.width*11);
      const x=center+slope*age+12*Math.sin(age*7+spark.curl)*age;
      const y=baseY-27-travel*age;
      const alpha=clamp(age*11)*fade(age,.27,1)*(.78+.22*Math.cos(phase*8+i));
      const radius=.7+spark.width*.43;
      ctx.globalAlpha=alpha*.55;
      ctx.strokeStyle=colors.ember[0];
      ctx.lineWidth=radius;
      ctx.lineCap="round";
      ctx.beginPath();ctx.moveTo(x-slope*.065,y+travel*.066);
      ctx.quadraticCurveTo(x-slope*.028,y+travel*.028,x,y);ctx.stroke();
      ctx.globalAlpha=alpha*.5;
      glow(ctx,x,y,radius*4,[[0,colors.ember[0]],[1,colors.ember[2]]]);
      ctx.globalAlpha=alpha;
      ctx.fillStyle=colors.ember[1];
      ctx.beginPath();ctx.ellipse(x,y,radius*.56,radius,.29,0,tau);ctx.fill();
    }
    ctx.globalAlpha=1;
  }

  // A tapered stroke keeps the moving edge sharp while the trailing light fades.
  function streak(ctx,x,y,length,width,tilt,colors,alpha) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(tilt);
    ctx.globalAlpha*=alpha;
    const fill=ctx.createLinearGradient(-length/2,0,length/2,0);
    fill.addColorStop(0,colors.clear);
    fill.addColorStop(.35,colors.main);
    fill.addColorStop(.77,colors.light);
    fill.addColorStop(1,colors.core);
    ctx.fillStyle=fill;
    ctx.beginPath();
    ctx.moveTo(-length/2,0);
    ctx.quadraticCurveTo(length*.09,-width,length/2,-width*.19);
    ctx.quadraticCurveTo(length*.12,width*.54,-length/2,0);
    ctx.fill();
    ctx.restore();
  }

  function fragments(ctx,age,colors,position,count) {
    for (let i=0;i<count;i++) {
      const piece=sparks[i];
      const local=age-piece.delay*1.65;
      if (local<0) continue;
      const strength=clamp((local+.024)*11)*fade(local,.30+piece.delay,.89);
      const head=position(piece,local), tail=position(piece,Math.max(0,local-.045-piece.delay*.2));
      ctx.globalAlpha=strength*.61;
      ctx.strokeStyle=i%3===0?colors.light:colors.main;
      ctx.lineWidth=.45+piece.width*.36*strength;
      ctx.lineCap="round";
      ctx.beginPath();ctx.moveTo(tail.x,tail.y);ctx.lineTo(head.x,head.y);ctx.stroke();
      ctx.globalAlpha=strength*.9;
      ctx.fillStyle=i%4===0?colors.core:colors.light;
      const radius=(.33+piece.width*.48)*(.38+.62*strength);
      ctx.beginPath();ctx.ellipse(head.x,head.y,radius*1.65,radius,piece.angle,0,tau);ctx.fill();
    }
    ctx.globalAlpha=1;
  }

  function waveRim(ctx,radius,phase,gap) {
    for (let sector=0;sector<7;sector++) {
      const start=sector*tau/7+.13*Math.sin(sector*4.1);
      ctx.beginPath();
      for (let i=0;i<=13;i++) {
        const angle=start+(tau/7-gap)*i/13;
        const r=radius+Math.sin(angle*5+phase)*2.6+Math.cos(angle*9-phase)*1.2;
        const x=Math.cos(angle)*r,y=Math.sin(angle)*r;
        if (i===0) ctx.moveTo(x,y);else ctx.lineTo(x,y);
      }
      ctx.stroke();
    }
  }

  function drawStraightSlash(ctx,t,palette) {
    drawLinearSlash(ctx,t/.5,palette,1);
  }

  function drawLongSlash(ctx,t,palette) {
    drawLinearSlash(ctx,t/.75,palette,1.82);
  }

  function drawLinearSlash(ctx,age,palette,extent) {
    const travel=easeOut(age*1.55);
    const alpha=fade(age,.17,1);
    const colors=palette.energy;
    ctx.save();
    ctx.translate(ctx.canvas.width/2,center);
    ctx.rotate(-.32);
    const x=(-23+32*travel)*extent, span=(39+161*travel)*extent;
    const lead=fade(age,.075,.44);
    ctx.globalAlpha=alpha*.43;
    glow(ctx,x-11,0,80,[[0,colors.glow],[.55,colors.haze],[1,colors.clear]]);
    ctx.globalAlpha=lead*.9;
    glow(ctx,x+span*.41,-1,27+14*lead,[[0,colors.core],[.27,colors.glow],[.69,colors.haze],[1,colors.clear]]);
    fragments(ctx,age,colors,(piece,local)=>{
      const distance=easeOut(local*.9);
      return {x:(-35+Math.cos(piece.angle)*26+115*distance)*extent,y:Math.sin(piece.angle)*(6+33*distance)};
    },21);
    ctx.globalAlpha=alpha;
    streak(ctx,x-10,2,span+11,16+12*lead,0,colors,.42);
    streak(ctx,x,0,span,4+15*lead,0,colors,1);
    streak(ctx,x+3,0,span*.94,1+3*lead,-.019,colors,.94);
    streak(ctx,x-20,-11-17*travel,span*.65,3,0,colors,.74);
    streak(ctx,x+22,9+15*travel,span*.43,2,0,colors,.69);
    streak(ctx,x-29,18+23*travel,span*.38,2,-.12,colors,.48);
    ctx.restore();
  }

  function arcProjection({pitch,yaw}) {
    const pitchRad=pitch*Math.PI/180, yawRad=yaw*Math.PI/180;
    const sinX=Math.sin(pitchRad), cosX=Math.cos(pitchRad);
    const sinY=Math.sin(yawRad), cosY=Math.cos(yawRad);
    return (x,y)=>{
      const depth=x*sinY*cosX+y*sinX;
      const perspective=380/(380-depth);
      return {x:x*cosY*perspective,y:(y*cosX-x*sinY*sinX)*perspective,depth,perspective};
    };
  }

  function drawTiltedCrescent(ctx,age,palette,tilt) {
    const travel=easeOut(age*1.33), colors=palette.energy;
    const tip=.8-2.79*travel, base=.85+.19*travel, radius=76+17*travel;
    const alpha=fade(age,.31,1), lead=fade(age,.18,.63);
    const project=arcProjection(tilt);
    const polar=(angle,r)=>project(Math.cos(angle)*r,Math.sin(angle)*r);
    const head=polar(tip,radius);
    ctx.save();
    ctx.translate(center,center);
    ctx.globalAlpha=alpha*.44+lead*.25;
    glow(ctx,head.x,head.y,(30+13*lead)*head.perspective,
      [[0,colors.core],[.26,colors.glow],[.65,colors.haze],[1,colors.clear]]);
    fragments(ctx,age,colors,(piece,local)=>{
      const distance=easeOut(local*.84);
      return polar(.87-2.22*distance+Math.sin(piece.angle)*.44,58+37*distance+Math.cos(piece.angle)*16);
    },22);

    const outer=[], inner=[];
    for (let i=0;i<=48;i++) {
      const part=i/48, angle=tip+(base-tip)*part;
      const edge=1+.13*Math.sin(part*15+travel*2)+.06*Math.cos(part*31);
      const width=30*Math.pow(Math.sin(Math.PI*part),.9)*edge*fade(age,.35,1);
      outer.push(polar(angle,radius));
      inner.push(polar(angle,radius-width));
    }
    const path=new Path2D();
    [...outer,...inner.reverse()].forEach((point,i)=>{
      if (i===0) path.moveTo(point.x,point.y);else path.lineTo(point.x,point.y);
    });
    path.closePath();
    const tail=outer.at(-1);
    const fill=ctx.createLinearGradient(tail.x,tail.y,head.x,head.y);
    fill.addColorStop(0,colors.clear);
    fill.addColorStop(.26,colors.main);
    fill.addColorStop(.71,colors.light);
    fill.addColorStop(1,colors.core);
    ctx.globalAlpha=alpha;
    ctx.fillStyle=fill;
    ctx.fill(path);
    ctx.lineCap="round";
    for (let i=1;i<outer.length;i++) {
      const from=outer[i-1], to=outer[i];
      ctx.globalAlpha=alpha*nearest(.7+to.depth/255,.37,1);
      ctx.lineWidth=(1+.9*lead)*to.perspective;
      ctx.strokeStyle=colors.core;
      ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();
    }
    if (base-tip>.41) {
      ctx.globalAlpha=alpha*.37;
      ctx.lineWidth=1.3;
      ctx.strokeStyle=colors.light;
      ctx.beginPath();
      for (let i=0;i<=34;i++) {
        const angle=tip+.09+(base-tip-.35)*i/34;
        const point=polar(angle,radius+8);
        if (i===0) ctx.moveTo(point.x,point.y);else ctx.lineTo(point.x,point.y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCrescentSlash(ctx,t,palette,tilt) {
    const age=t/.75;
    if (tilt.pitch || tilt.yaw) {
      drawTiltedCrescent(ctx,age,palette,tilt);
      return;
    }
    const travel=easeOut(age*1.33), colors=palette.energy;
    const tip=.8-2.79*travel;
    const base=.85+.19*travel;
    const radius=76+17*travel;
    const alpha=fade(age,.31,1);
    ctx.save();
    ctx.translate(center-14,center);
    const coreX=Math.cos(tip)*radius, coreY=Math.sin(tip)*radius;
    const lead=fade(age,.18,.63);
    ctx.globalAlpha=alpha*.43+lead*.27;
    glow(ctx,coreX,coreY,43,[[0,colors.core],[.26,colors.glow],[.65,colors.haze],[1,colors.clear]]);
    fragments(ctx,age,colors,(piece,local)=>{
      const distance=easeOut(local*.84);
      const angle=.87-2.22*distance+Math.sin(piece.angle)*.44;
      const r=58+37*distance+Math.cos(piece.angle)*16;
      return {x:Math.cos(angle)*r,y:Math.sin(angle)*r};
    },22);
    const fill=ctx.createRadialGradient(0,0,radius-30,0,0,radius+5);
    fill.addColorStop(0,colors.clear);
    fill.addColorStop(.48,colors.main);
    fill.addColorStop(.85,colors.light);
    fill.addColorStop(1,colors.core);
    ctx.globalAlpha=alpha;
    ctx.fillStyle=fill;
    ctx.beginPath();
    ctx.arc(0,0,radius,base,tip,true);
    for (let i=0;i<=32;i++) {
      const portion=i/32;
      const a=tip+(base-tip)*portion;
      const edge=1+.13*Math.sin(portion*15+travel*2)+.06*Math.cos(portion*31);
      const r=radius-30*Math.pow(Math.sin(Math.PI*portion),.9)*edge*fade(age,.35,1);
      ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.lineCap="round";
    ctx.strokeStyle=colors.light;
    ctx.lineWidth=1.3+alpha*1.2;
    if (base-tip>.35) {
      ctx.beginPath();ctx.arc(0,0,radius+8,base-.27,tip+.08,true);ctx.stroke();
    }
    ctx.globalAlpha=alpha*.48;
    if (base-tip>.85) {
      ctx.beginPath();ctx.arc(0,0,radius-27,base-.5,tip+.34,true);ctx.stroke();
    }
    ctx.globalAlpha=alpha*.37;
    if (base-tip>1.2) {
      ctx.lineWidth=1;
      ctx.beginPath();ctx.arc(0,0,radius+14,base-.79,tip+.22,true);ctx.stroke();
    }
    ctx.restore();
  }

  function drawFrontImpact(ctx,t,palette) {
    const age=t/.75, reach=easeOut(age), colors=palette.energy;
    const flash=fade(age,.04,.46);
    ctx.save();
    ctx.translate(center,center);
    ctx.globalAlpha=flash*.92;
    glow(ctx,0,0,39+43*reach,[[0,colors.core],[.22,colors.glow],[.55,colors.haze],[1,colors.clear]]);
    const spread=12+97*reach;
    ctx.strokeStyle=colors.glow;
    ctx.lineCap="round";
    ctx.globalAlpha=.42*fade(age,.18,.82);
    ctx.lineWidth=6+4*flash;
    waveRim(ctx,spread,age*6,.13);
    ctx.strokeStyle=colors.light;
    ctx.globalAlpha=.85*fade(age,.14,.86);
    ctx.lineWidth=1+2.8*flash;
    waveRim(ctx,spread,age*6,.13+age*.13);
    ctx.strokeStyle=colors.main;
    ctx.globalAlpha=.63*fade(age,.26,.93);
    ctx.lineWidth=1.55;
    waveRim(ctx,spread*.75,1+age*7,.27);
    fragments(ctx,age,colors,(piece,local)=>{
      const r=9+piece.distance*.88*easeOut(local*.93);
      const a=piece.angle+piece.curl*local*.5;
      return {x:Math.cos(a)*r,y:Math.sin(a)*r+12*local*local};
    },24);
    for (let i=0;i<8;i++) {
      const a=i*tau/8-.13+.072*Math.sin(2.6*i);
      const size=(i%2===0?49:35)*(.86+reach*.34)*(.79+.21*Math.cos(i*3));
      const x=Math.cos(a)*spread*.62,y=Math.sin(a)*spread*.62;
      ctx.globalAlpha=fade(age,.18,.84);
      streak(ctx,x,y,size,5+10*flash,a,colors,i%2===0?1:.66);
    }
    ctx.globalAlpha=flash;
    ctx.fillStyle=colors.core;
    const star=13+25*reach;
    ctx.beginPath();
    ctx.moveTo(star,0);ctx.quadraticCurveTo(6,5,0,star);ctx.quadraticCurveTo(-5,6,-star,0);
    ctx.quadraticCurveTo(-5,-6,0,-star);ctx.quadraticCurveTo(5,-6,star,0);
    ctx.fill();
    ctx.restore();
  }

  function drawSideImpact(ctx,t,palette) {
    const age=t/.75, travel=easeOut(age), colors=palette.energy;
    const flash=fade(age,.065,.48), wake=fade(age,.21,1);
    ctx.save();
    ctx.translate(center,center);
    const x=-45+99*travel;
    ctx.save();
    ctx.translate(x-11,0);
    ctx.scale(1,.55);
    ctx.globalAlpha=flash*.83;
    glow(ctx,0,0,73,[[0,colors.core],[.23,colors.glow],[.55,colors.haze],[1,colors.clear]]);
    ctx.restore();
    const ovalWidth=6+16*travel, ovalHeight=21+37*travel;
    for (let i=2;i>=0;i--) {
      const shift=i*(20+6*travel), tilt=.12+i*.07;
      const rX=ovalWidth*(1-.12*i), rY=ovalHeight*(1+.12*i);
      ctx.globalAlpha=wake*(.54-.1*i);
      ctx.strokeStyle=i===0?colors.light:colors.main;
      ctx.lineWidth=1+(3-i)*flash;
      ctx.beginPath();ctx.ellipse(x-shift,0,rX,rY,tilt,-1.34+age*.18,1.56);ctx.stroke();
      ctx.globalAlpha*=.42;
      ctx.lineWidth*=1.8;
      ctx.beginPath();ctx.ellipse(x-shift,0,rX,rY,tilt,1.64,4.91-age*.5);ctx.stroke();
    }
    fragments(ctx,age,colors,(piece,local)=>{
      const distance=easeOut(local*.92);
      const y=Math.sin(piece.angle)*(9+62*distance);
      return {x:-64+distance*(118+Math.cos(piece.angle)*43),y};
    },24);
    ctx.globalAlpha=wake;
    streak(ctx,x-25,2,62+80*travel,14+17*flash,0,colors,.49);
    streak(ctx,x-20,0,70+70*travel,5+14*flash,-.015,colors,.98);
    for (let i=0;i<6;i++) {
      const side=i%2===0?-1:1;
      const row=Math.floor(i/2);
      const y=side*(11+row*11+(18-row*3)*travel);
      streak(ctx,x-36-row*11,y,51+row*11,4-row*.72,side*.21,colors,.74-row*.1);
    }
    ctx.restore();
  }

  async function makeFrames(preset,palette,tilt) {
    return Promise.all(Array.from({length:Math.round(preset.cycle*FPS)}, async (_,index)=>{
      const canvas=document.createElement("canvas");
      canvas.width=preset.width??size;
      canvas.height=size;
      preset.draw(canvas.getContext("2d"),index/FPS,palette,tilt);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      if (!blob) throw new Error("エフェクトの画像を作成できませんでした。");
      return {image:canvas,bytes:new Uint8Array(await blob.arrayBuffer())};
    }));
  }
  const TILT_LIMIT=80;
  async function load(kind,color,tilt) {
    if (!Object.hasOwn(presets,kind)) throw new Error("エフェクトの種類を読み込めませんでした。");
    const preset=presets[kind];
    const effectColor=/^#[0-9a-f]{6}$/i.test(color)?color.toLowerCase():preset.color;
    const palette=kind==="explosion"&&effectColor===preset.color?null:colorPalette(effectColor);
    const normalize=value=>Number.isFinite(value)?Math.round(nearest(value,-TILT_LIMIT,TILT_LIMIT)):0;
    const effectTilt=preset.tiltable?{pitch:normalize(tilt?.pitch),yaw:normalize(tilt?.yaw)}:undefined;
    const key=JSON.stringify([kind,effectColor,effectTilt]);
    let pending=cache.get(key);
    if (pending) cache.delete(key);
    else pending=makeFrames(preset,palette,effectTilt).catch(error=>{
      if (cache.get(key)===pending) cache.delete(key);
      throw error;
    });
    cache.set(key,pending);
    if (cache.size>CACHE_LIMIT) cache.delete(cache.keys().next().value);
    const frames=await pending;
    const icon=new Image();
    icon.src=frames[3].image.toDataURL("image/png");
    return {effect:kind,effectColor,effectTilt,effectLoop:preset.loop,frames,image:icon,width:preset.width??size,height:size};
  }

  const choices=Object.entries(presets).map(([kind,{name}])=>({kind,name}));
  root.AnimationEffects={load,choices,TILT_LIMIT,duration:kind=>presets[kind].duration,name:kind=>presets[kind].name};
})(globalThis);
