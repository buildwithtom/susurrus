'use strict';

const $=id=>document.getElementById(id);
const scene=$('scene'), fall=$('fall'), ctx=fall.getContext('2d');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const surface=new MeadowSurface($('land'),$('nearGrass')), tree=new CherryTree($('tree'));
const ground=document.createElement('canvas'), groundCtx=ground.getContext('2d');
const active=[], resting=[], brushes=[];
let photo,width,height,ratio,ww,wh,ox,oy,shadowDensity;
let frame=0,lastTime=0,lastPaint=-Infinity,clock=0,nextFall=4;
let bend=0,speed=0,target=0,lag=0,lagSpeed=0,gesture=null;

function resize() {
  if(!photo) return;
  width=scene.clientWidth; height=scene.clientHeight;
  ratio=Math.min(devicePixelRatio||1,1.65);
  tree.resize(width,height,ratio);
  // Reframe the clearing with the tree on narrow screens, keeping its roots
  // on the near side of the hedge as the available crown width changes.
  const cover=Math.max(width/photo.width,height/photo.height,(height-tree.baseY)/(.285*photo.height));
  ww=photo.width*cover; wh=photo.height*cover;
  ox=(width-ww)*.5;
  oy=clamp(tree.baseY-wh*(width<height?.715:.81),height-wh,0);
  scene.style.backgroundSize=ww+'px '+wh+'px';
  scene.style.backgroundPosition=ox+'px '+oy+'px';
  for(const c of [fall,ground]) {
    c.width=Math.round(width*ratio);
    c.height=Math.round(height*ratio);
  }
  drawShadow();
  ctx.setTransform(ratio,0,0,ratio,0,0);
  groundCtx.setTransform(ratio,0,0,ratio,0,0);
  for(const p of resting) drawPiece(groundCtx,p,true);
  brushes.length=0;
  surface.resize(photo,{width,height,ww,wh,ox,oy,ratio,baseX:tree.baseX,baseY:tree.baseY,treeScale:tree.scale});
  surface.paint(clock,brushes,!reduced.matches);
  tree.draw(bend,lag,clock,!reduced.matches);
  renderPieces(0);
  wake();
}

// Project the tree along the afternoon light across the actual meadow surface.
// A separate short contact shadow anchors the roots even when the crown sways.
function drawShadow() {
  shadowDensity=Math.round(10*tree.petalCount/(5*tree.flowers.length));
  const canvas=$('shadow'), resolution=.65;
  canvas.width=Math.ceil(width*resolution);canvas.height=Math.ceil(height*resolution);
  const c=canvas.getContext('2d'),s=tree.scale*resolution;
  const bx=tree.baseX*resolution,by=tree.baseY*resolution;
  c.save();
  c.filter='blur('+Math.max(1.8,s*8)+'px)';
  c.setTransform(s,.025*s,.92*s,-.16*s,bx-s*(ROOT_X+.92*ROOT_Y),by-s*(.025*ROOT_X-.16*ROOT_Y));
  c.drawImage(tree.body,0,0);
  for(const g of tree.clusters) {
    if(g.dirty) tree.paintCluster(g);
    c.drawImage(g.bloomLayer,g.x-g.radius,g.y-g.radius);
  }
  c.restore();
  c.globalCompositeOperation='source-in';
  c.fillStyle='rgba(38,47,39,.42)';c.fillRect(0,0,canvas.width,canvas.height);
  c.globalCompositeOperation='source-over';
  c.translate(bx,by+s*5);c.scale(s,s*.115);
  const contact=c.createRadialGradient(0,0,4,0,0,338);
  contact.addColorStop(0,'rgba(28,30,17,.61)');contact.addColorStop(.44,'rgba(37,39,21,.35)');
  contact.addColorStop(1,'rgba(40,43,22,0)');
  c.fillStyle=contact;c.fillRect(-338,-338,676,676);
}

function drawPiece(c,p,settled) {
  const scale=tree.scale, size=p.size*scale;
  c.save();
  c.translate(tree.baseX+p.x*scale,tree.baseY+p.y*scale);
  c.rotate(p.rotation);
  const flutter=settled ? .42 : .18+.82*Math.abs(Math.cos(p.age*p.roll));
  c.scale(p.aspect || 1,flutter);
  if(p.leaf) {
    c.fillStyle=p.color; c.beginPath(); c.moveTo(-size*.55,0);
    c.quadraticCurveTo(-size*.1,-size*.39,size*.56,-size*.05);
    c.quadraticCurveTo(size*.08,size*.37,-size*.55,0); c.fill();
  } else {
    const [cx,cy]=cherryArt.petalCenters[p.kind][p.part];
    c.drawImage(tree.petals,p.kind*TILE,(p.light*6+1+p.part)*TILE,TILE,TILE,
      -size*(.5+cx),-size*(.5+cy),size,size);
  }
  c.restore();
}

function drop(f,limit=1,preferred=-1) {
  if(!f.mask) return;
  const parts=[];
  for(let i=0;i<5;i++) if(f.mask & (1<<i)) parts.push(i);
  for(let n=0;n<limit && parts.length;n++) {
    const first=n===0 ? parts.indexOf(preferred) : -1;
    const index=first>=0 ? first : Math.floor(Math.random()*parts.length);
    const part=parts.splice(index,1)[0];
    const pose=tree.petalPose(f,part);
    tree.shed(f,part);
    const [px,py]=cherryArt.petalCenters[f.kind][part];
    active.push({...pose,kind:f.kind,light:f.light,size:f.size,aspect:f.aspect,part,
      vx:px*21+(Math.random()-.5)*14+speed*140,vy:Math.random()*9-6,
      floor:10+Math.random()*Math.min(145,(height-tree.baseY)/tree.scale*.85),
      phase:Math.random()*Math.PI*2,spin:(Math.random()-.5)*3.6,
      roll:1+Math.random()*1.9,age:0});
  }
}

function dropLeaf() {
  const [x,y]=cherryArt.sites[Math.floor(Math.random()*cherryArt.sites.length)];
  const p=tree.project(x,y);
  active.push({leaf:true,color:Math.random()<.5?'#a97b42':'#887743',size:13+Math.random()*7,
    x:(p.x-tree.baseX)/tree.scale,y:(p.y-tree.baseY)/tree.scale,vx:0,vy:0,
    floor:12+Math.random()*80,phase:Math.random()*6.28,spin:1.1,rotation:0,roll:3.3,age:0});
}

function tapFlower(f,x,y) {
  if(!f.mask) return;
  const local=tree.unproject(x,y);
  const {u,v}=tree.faceCoordinates(f,local.x,local.y);
  const part=tree.partMasks[f.kind].findIndex((mask,i)=>(f.mask & (1<<i)) && maskAt(mask,24,24,u,v));
  tree.lastTapped=f;
  drop(f,Math.random()<.30 ? 2 : 1,part);
  rustle(.23);
}

function shedAcrossTree(count) {
  count=Math.min(count,Math.max(0,750-active.length));
  if(!count || !tree.remaining) return;
  const attached=tree.flowers.filter(f=>f.mask);
  for(let n=0;n<count && attached.length;n++) {
    const i=Math.floor(Math.random()*attached.length);
    drop(attached[i]);
    attached[i]=attached[attached.length-1];
    attached.pop();
  }
}

function settle(p) {
  p.y=p.floor;
  resting.push(p);
  drawPiece(groundCtx,p,true);
}

function renderPieces(dt) {
  for(let i=active.length-1;i>=0;i--) {
    const p=active[i]; p.age+=dt;
    p.vy=Math.min(p.vy+dt*(p.leaf?76:58),p.leaf?162:131);
    p.vx*=Math.exp(-1.65*dt);
    p.x+=(p.vx+12+12*Math.sin(p.phase+p.age*2.2))*dt;
    p.y+=p.vy*dt;
    p.rotation+=p.spin*dt;
    if(p.y>=p.floor) {settle(p);active.splice(i,1);}
  }
  if(resting.length>1100) {
    resting.splice(0,resting.length-950);
    groundCtx.clearRect(0,0,width,height);
    for(const p of resting) drawPiece(groundCtx,p,true);
  }
  ctx.clearRect(0,0,width,height);
  ctx.drawImage(ground,0,0,width,height);
  for(const p of active) drawPiece(ctx,p,false);
}

function tick(now) {
  frame=0;
  const dt=Math.min(.075,(now-(lastTime||now))/1000);
  lastTime=now; clock+=dt;
  for(let elapsed=0;elapsed<dt;elapsed+=1/100) {
    const step=Math.min(.01,dt-elapsed);
    speed+=((target-bend)*102-speed*8.4)*step;
    bend+=speed*step;
    lagSpeed+=((bend-lag)*63-lagSpeed*7.3)*step;
    lag+=lagSpeed*step;
  }
  for(let i=brushes.length-1;i>=0;i--) {
    const b=brushes[i];
    if(b.held) b.strength=Math.min(1,b.strength+dt*8);
    else b.strength*=Math.exp(-5*dt);
    if(b.strength<.009) brushes.splice(i,1);
  }
  if(!reduced.matches && clock>=nextFall) {
    if(tree.remaining && Math.random()<.8) shedAcrossTree(1);
    else dropLeaf();
    nextFall=clock+4+Math.random()*7;
  }
  const moving=Math.abs(speed)+Math.abs(target-bend)+Math.abs(lagSpeed)+Math.abs(lag-bend)>.00009;
  const interval=moving || brushes.length || surface.settling ? 16 : 32;
  if(now-lastPaint>=interval || tree.dirty || reduced.matches) {
    if(tree.dirty && shadowDensity!==Math.round(10*tree.petalCount/(5*tree.flowers.length))) drawShadow();
    const gain=reduced.matches ? .3 : 1;
    tree.draw(bend*gain,lag*gain,clock,!reduced.matches);
    surface.paint(clock,brushes,!reduced.matches);
    lastPaint=now;
  }
  if(active.length) renderPieces(dt);
  if(!document.hidden && (!reduced.matches || moving || active.length || surface.settling ||
    brushes.some(b=>!b.held || b.strength<1))) frame=requestAnimationFrame(tick);
}

function wake() {
  if(photo && !frame && !document.hidden) {
    lastTime=0; frame=requestAnimationFrame(tick);
  }
}
function shake(power=1) {
  const direction=Math.random()>.5?1:-1;
  speed=clamp(speed+direction*.4*power,-.8,.8);
  shedAcrossTree(Math.ceil((reduced.matches?3:8)*power));
  rustle(power); wake();
}

function region(x,y,touch=false) {
  const local=tree.unproject(x,y);
  const flower=tree.pick(local.x,local.y,Math.min(19,(touch?5:2)/tree.scale));
  if(flower) return {area:'flower',flower};
  if(tree.woodAt(local.x,local.y)) return {area:'tree'};
  if(surface.inHedge(x,y)) return {area:'hedge'};
  if((y-oy)/wh >= grassLine((x-ox)/ww)) return {area:'grass'};
  return {area:'background'};
}

function liftBrush() {for(const b of brushes) b.held=false;}
function brush(x,y) {
  const previous=brushes.at(-1),radius=clamp(height*.081,37,84);
  if(previous?.held && Math.hypot(x-previous.x,y-previous.y)<radius*.23) {
    if(Math.abs(x-previous.x)>1) previous.direction=Math.sign(x-previous.x);
    previous.x=x; previous.y=y;
  } else {
    liftBrush();
    brushes.push({x,y,radius,held:true,strength:.4,direction:previous?Math.sign(x-previous.x):0});
    if(brushes.length>7) brushes.shift();
  }
  wake();
}

scene.addEventListener('pointerdown',e=>{
  if(!photo || gesture || e.button!==0) return;
  const hit=region(e.clientX,e.clientY,e.pointerType==='touch');
  if(hit.area==='background') return;
  gesture={...hit,id:e.pointerId,start:e.clientX,startY:e.clientY,prev:e.clientX,
    travel:0,pending:0,last:e.timeStamp};
  scene.setPointerCapture(e.pointerId);
  if(hit.area==='tree' || hit.area==='flower') liftBrush();
  else brush(e.clientX,e.clientY);
});
scene.addEventListener('pointermove',e=>{
  if(!photo || (gesture && e.pointerId!==gesture.id)) return;
  const x=e.clientX,y=e.clientY;
  if(gesture && (gesture.area==='tree' || gesture.area==='flower')) {
    const dx=x-gesture.prev;
    gesture.prev=x;gesture.travel+=Math.abs(dx);
    if(gesture.travel>=5) {
      scene.setAttribute('data-dragging','');
      target=clamp((x-gesture.start)/(tree.scale*TREE_W)*.9,-.056,.056);
      gesture.pending+=Math.abs(dx);
      if(gesture.pending>12 && e.timeStamp-gesture.last>115) {
        shedAcrossTree(clamp(Math.round(gesture.pending*.13),2,12));
        rustle(.40);
        gesture.pending=0; gesture.last=e.timeStamp;
      }
    }
    wake();return;
  }
  const hit=region(x,y);
  scene.dataset.region=hit.area;
  if(hit.area==='hedge' || hit.area==='grass') brush(x,y);
  else {liftBrush();wake();}
});
function finish(e) {
  if(!gesture || gesture.id!==e.pointerId) return;
  if(e.type==='pointerup' && gesture.travel<5 && Math.hypot(e.clientX-gesture.start,e.clientY-gesture.startY)<8) {
    if(gesture.flower) tapFlower(gesture.flower,e.clientX,e.clientY);
    else if(gesture.area==='tree') {speed+=.09;rustle(.20);}
  }
  gesture=null;target=0;scene.removeAttribute('data-dragging');liftBrush();wake();
}
for(const event of ['pointerup','pointercancel','lostpointercapture']) scene.addEventListener(event,finish);
scene.addEventListener('pointerleave',()=>{if(!gesture){liftBrush();wake();}});
scene.addEventListener('keydown',e=>{
  if(photo && (e.code==='Space' || e.key==='Enter')) {e.preventDefault();if(!e.repeat) shake();}
});
let audio=null,master,air,sound=false;
function noise(){const b=audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate),buffer=b.getChannelData(0);let v=0;for(let i=0;i<buffer.length;i++){v=(v+.13*(Math.random()*2-1))/1.04;buffer[i]=v}const s=audio.createBufferSource();s.buffer=b;s.loop=true;return s}
function rustle(power){if(!sound||!audio)return;const g=audio.createGain(),f=audio.createBiquadFilter(),n=noise();f.type='highpass';f.frequency.value=1400;const t=audio.currentTime;g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.22*power,t+.07);g.gain.exponentialRampToValueAtTime(.001,t+.57);n.connect(f).connect(g).connect(master);n.start();n.stop(t+.59);n.onended=()=>{n.disconnect();f.disconnect();g.disconnect()}}
$('sound').onclick=async()=>{if(!audio){const Engine=window.AudioContext||window.webkitAudioContext;if(!Engine)return;audio=new Engine();master=audio.createGain();master.gain.value=0;master.connect(audio.destination);air=noise();const f=audio.createBiquadFilter();f.frequency.value=950;const g=audio.createGain();g.gain.value=.14;air.connect(f).connect(g).connect(master);air.start()}
  await audio.resume();sound=!sound;master.gain.setTargetAtTime(sound?1:0,audio.currentTime,.12);$('sound').setAttribute('aria-pressed',sound);$('sound').title=sound?'Turn sound off':'Turn sound on'};
if(!document.fullscreenEnabled)$('full').hidden=true;
$('full').onclick=async()=>{try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen()}catch{$('announcement').textContent='Full screen is unavailable in this view.'}};
document.addEventListener('fullscreenchange',()=>{const label=document.fullscreenElement?'Exit full screen':'Enter full screen';$('full').setAttribute('aria-label',label);$('full').title=label;});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) {cancelAnimationFrame(frame);frame=0;if(audio) audio.suspend();}
  else {if(sound && audio) audio.resume();wake();}
});
reduced.addEventListener('change',wake);
new ResizeObserver(resize).observe(scene);
Promise.all([loadImage('scenery/clearing.webp'),surface.ready,tree.ready]).then(([image])=>{
  photo=image;
  resize();
});
