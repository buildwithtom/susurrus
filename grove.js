'use strict';
const $ = id => document.getElementById(id);
const scene=$('scene'),land=$('land'),fall=$('fall'),ctx=fall.getContext('2d');
const photo=new Image();
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
let width=1,height=1,ww=1,wh=1,ox=0,oy=0,ratio=1,ready=false;
let bend=0,speed=0,target=0,pointer=null,prevX=0,drag=0,travel=0,lastEmission=0;
let frame=0,lastTime=0,clock=0,blossoms=0,leaves=0;
const active=[],resting=[];
let gl,program,viewport,timeLoc,bendLoc,fallback;
function shader(type,source){
  const item=gl.createShader(type);gl.shaderSource(item,source);gl.compileShader(item);
  if(!gl.getShaderParameter(item,gl.COMPILE_STATUS)) throw Error('Shader compilation failed');
  return item;
}
function prepareLandscape(){
  gl=land.getContext('webgl',{alpha:false,antialias:false,powerPreference:'low-power'});
  if(!gl){fallback=land.getContext('2d');return}
  const vs=shader(gl.VERTEX_SHADER,'attribute vec2 p;varying vec2 uv;void main(){uv=vec2((p.x+1.)*.5,(1.-p.y)*.5);gl_Position=vec4(p,0.,1.);}');
  const fs=shader(gl.FRAGMENT_SHADER,`precision highp float;uniform sampler2D meadow;uniform vec4 view;uniform float t,force;varying vec2 uv;
  void main(){vec2 q=view.xy+uv*view.zw;
  float rise=clamp((.82-q.y)/.66,0.,1.);
  float crown=smoothstep(.24,.46,q.x)*(1.-smoothstep(.57,.82,q.y));
  float trunk=1.-smoothstep(.04,.095,abs(q.x-(.66+(.79-q.y)*.13)));
  float m=max(crown,trunk)*rise;
  float tip=sin(q.x*28.+q.y*13.+t*1.5);
  q.x-=m*(force*(.74+.21*tip)+.00046*sin(t+q.x*11.)+.00023*tip);
  q.y-=crown*rise*(q.x-.67)*force*.52;
  gl_FragColor=texture2D(meadow,clamp(q,0.,1.));}`);
  program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Landscape program unavailable');
  gl.useProgram(program);
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const attr=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
  const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
  for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
  for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,photo);
  viewport=gl.getUniformLocation(program,'view');timeLoc=gl.getUniformLocation(program,'t');bendLoc=gl.getUniformLocation(program,'force');
}
function resize(){
  width=scene.clientWidth;height=scene.clientHeight;ratio=Math.min(devicePixelRatio||1,1.6);
  const scale=Math.max(width/1536,height/1024);ww=1536*scale;wh=1024*scale;
  ox=clamp(width*.58-ww*.67,width-ww,0);oy=(height-wh)*.42;
  scene.style.backgroundPosition=ww>width?((ox/(width-ww))*100)+'% 42%':'center 42%';
  for(const c of [land,fall]){c.width=Math.round(width*ratio);c.height=Math.round(height*ratio)}
  ctx.setTransform(ratio,0,0,ratio,0,0);if(gl)gl.viewport(0,0,land.width,land.height);
  if(ready)paintLandscape();
}
function paintLandscape(){
  const force=bend*(reduced.matches?.32:1);
  if(gl&&program){gl.uniform4f(viewport,-ox/ww,-oy/wh,width/ww,height/wh);gl.uniform1f(timeLoc,reduced.matches?0:clock);gl.uniform1f(bendLoc,force);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);return}
  if(!fallback)return;
  fallback.setTransform(ratio,0,0,ratio,0,0);fallback.drawImage(photo,ox,oy,ww,wh);
  if(Math.abs(force)<.00015)return;
  // A feathered cut at the shaded left edge keeps the meadow stationary.
  const cut=Math.floor(.30*photo.width);
  for(let y=0;y<photo.height*.82;y+=4){
    const rise=clamp((.82-y/photo.height)/.66,0,1),dx=force*rise*ww;
    fallback.drawImage(photo,cut,y,photo.width-cut,4,ox+cut/photo.width*ww+dx,oy+y/photo.height*wh,(photo.width-cut)/photo.width*ww,4/photo.height*wh+.6);
  }
}
const visibleSites=()=>flowerSites.filter(([x,y])=>x*ww+ox>12&&x*ww+ox<width-12&&y*wh+oy>8&&y*wh+oy<height*.80);
function release(n,anchor){
  const sites=visibleSites();if(!sites.length)return;
  for(let i=0;i<n&&active.length<190;i++){
    let p=sites[Math.floor(Math.random()*sites.length)];
    if(anchor!=null){for(let j=0;j<3;j++){const a=sites[Math.floor(Math.random()*sites.length)];if(Math.abs(a[0]-anchor)<Math.abs(p[0]-anchor))p=a}}
    const leaf=Math.random()<.22,z=.72+Math.random()*.67;
    active.push({x:p[0]+bend*.6,y:p[1],vx:(Math.random()-.47)*.07+speed*.08,vy:-Math.random()*.038,z,leaf,
      floor:clamp(.80+Math.random()*.15,.67,(height*.978-oy)/wh),shade:Math.round(195+Math.random()*30),phase:Math.random()*6.28,spin:(Math.random()-.5)*7,rot:Math.random()*6,age:0,
      color:leaf?['#b88a4e','#a87341','#9b7440'][i%3]:['#ffd6cd','#f5ded9','#efbfbf','#fff0dc'][i%4]});
  }
}
function drawPiece(p,settled){
  const size=clamp(ww*.0049,3.6,7.5)*p.z;
  ctx.save();ctx.translate(ox+p.x*ww,oy+p.y*wh);ctx.rotate(p.rot);ctx.scale(size*(settled?.76:1),size*(settled?.35:.30+.7*Math.abs(Math.cos(p.phase+p.age*3.4))));
  ctx.fillStyle=p.color;ctx.beginPath();
  if(p.leaf){ctx.moveTo(-1.42,0);ctx.quadraticCurveTo(-.22,-1.1,1.40,-.12);ctx.quadraticCurveTo(.03,.91,-1.42,0);ctx.fill();ctx.strokeStyle='#765833';ctx.lineWidth=.09;ctx.beginPath();ctx.moveTo(-1.53,.10);ctx.lineTo(1.2,-.10);ctx.stroke()}
  else{const petal=ctx.createRadialGradient(0,0,.04,0,-.34,1.05);
    petal.addColorStop(0,'#ad7871');petal.addColorStop(.47,'rgb('+p.shade+','+(p.shade-33)+','+(p.shade-42)+')');petal.addColorStop(1,p.color);ctx.fillStyle=petal;
    for(let j=0;j<5;j++){ctx.rotate(Math.PI*2/5);ctx.beginPath();ctx.moveTo(0,0);ctx.bezierCurveTo(-.72,-.62,-.52,-1.30,0,-1.02);ctx.bezierCurveTo(.47,-1.29,.67,-.59,0,0);ctx.fill()}ctx.fillStyle='#d5ae7e';ctx.beginPath();ctx.arc(0,0,.17,0,Math.PI*2);ctx.fill()}
  ctx.restore();
}
function tick(now){
  frame=0;const dt=Math.min(.5,(now-(lastTime||now))/1000);lastTime=now;clock+=dt;
  for(let elapsed=0;elapsed<dt;elapsed+=1/90){
    const step=Math.min(1/90,dt-elapsed);
    speed+=((target-bend)*143-speed*7.2)*step;bend+=speed*step;
  }
  if(Math.abs(speed)+Math.abs(bend)+Math.abs(target)>.00012 || Math.floor(clock*12)!==Math.floor((clock-dt)*12))paintLandscape();
  ctx.clearRect(0,0,width,height);
  for(const p of resting)drawPiece(p,true);
  let changed=false;
  for(let i=active.length-1;i>=0;i--){
    const p=active[i];p.age+=dt;p.vx*=Math.exp(-1.2*dt);p.vy=Math.min(p.vy+dt*(p.leaf?.066:.044),p.leaf?.184:.143);
    p.x+=(p.vx+.007+.016*Math.sin(p.phase+p.age*(p.leaf?3.2:2.4)))*dt;p.y+=p.vy*dt;p.rot+=p.spin*dt;
    if(p.y>=p.floor){p.y=p.floor;resting.push(p);active.splice(i,1);if(resting.length>360)resting.shift();p.leaf?leaves++:blossoms++;changed=true;drawPiece(p,true)}else drawPiece(p,false);
  }
  if(changed){$('leaves').textContent=leaves;$('blossoms').textContent=blossoms;if(!active.length)$('announcement').textContent=blossoms+' blossoms and '+leaves+' leaves on the ground.'}
  if(!document.hidden&&(!reduced.matches||active.length||Math.abs(speed)+Math.abs(target-bend)>.0001))frame=requestAnimationFrame(tick);
}
function wake(){if(ready&&!frame&&!document.hidden){lastTime=0;frame=requestAnimationFrame(tick)}}
function shake(intensity=1,anchor=null){speed=clamp(speed+(Math.random()>.5?1:-1)*.38*intensity,-.65,.65);release(Math.round(18*intensity),anchor);rustle(intensity);wake()}
scene.addEventListener('pointerdown',e=>{if(!ready||e.target.closest('button')||pointer!==null||e.button!==0)return;pointer=e.pointerId;prevX=e.clientX;travel=drag=0;scene.setPointerCapture(pointer)});
scene.addEventListener('pointermove',e=>{if(pointer!==e.pointerId)return;const dx=e.clientX-prevX;prevX=e.clientX;drag+=dx;travel+=Math.abs(dx);target=clamp(target+dx/ww*.48,-.049,.049);
  if(travel>12&&performance.now()-lastEmission>135){release(clamp(Math.round(travel*.21),3,15),(e.clientX-ox)/ww);rustle(.45);lastEmission=performance.now();travel=0}wake()});
function end(e){if(pointer!==e.pointerId)return;pointer=null;target=0;if(e.type==='pointerup'&&Math.abs(drag)<5&&travel<8&&performance.now()-lastEmission>250)shake(.42,(e.clientX-ox)/ww);wake()}
for(const name of ['pointerup','pointercancel','lostpointercapture'])scene.addEventListener(name,end);
$('shake').onclick=()=>shake();$('notes').onclick=()=>$('journal').showModal();
$('journal').onclick=e=>{if(e.target===$('journal')&&!e.target.matches(':hover'))$('journal').close()};
let audio=null,master,air,sound=false;
function noise(){const b=audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate),buffer=b.getChannelData(0);let v=0;for(let i=0;i<buffer.length;i++){v=(v+.13*(Math.random()*2-1))/1.04;buffer[i]=v}const s=audio.createBufferSource();s.buffer=b;s.loop=true;return s}
function rustle(power){if(!sound||!audio)return;const g=audio.createGain(),f=audio.createBiquadFilter(),n=noise();f.type='highpass';f.frequency.value=1400;const t=audio.currentTime;g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.22*power,t+.07);g.gain.exponentialRampToValueAtTime(.001,t+.57);n.connect(f).connect(g).connect(master);n.start();n.stop(t+.59);n.onended=()=>{n.disconnect();f.disconnect();g.disconnect()}}
$('sound').onclick=async()=>{if(!audio){const Engine=window.AudioContext||window.webkitAudioContext;if(!Engine)return;audio=new Engine();master=audio.createGain();master.gain.value=0;master.connect(audio.destination);air=noise();const f=audio.createBiquadFilter();f.frequency.value=950;const g=audio.createGain();g.gain.value=.14;air.connect(f).connect(g).connect(master);air.start()}
  await audio.resume();sound=!sound;master.gain.setTargetAtTime(sound?1:0,audio.currentTime,.12);$('sound').setAttribute('aria-pressed',sound);$('sound').querySelector('span').textContent='Sound '+(sound?'on':'off');$('sound').querySelector('use').setAttribute('href',sound?'#soundon':'#speaker')};
if(!document.fullscreenEnabled)$('full').hidden=true;
$('full').onclick=async()=>{try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen()}catch{$('announcement').textContent='Full screen is unavailable in this view.'}};
document.addEventListener('fullscreenchange',()=>$('full').setAttribute('aria-label',document.fullscreenElement?'Exit full screen':'Enter full screen'));
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;if(audio)audio.suspend()}else{if(sound&&audio)audio.resume();wake()}});
reduced.addEventListener('change',wake);new ResizeObserver(()=>{resize();wake()}).observe(scene);
photo.onload=()=>{try{prepareLandscape()}catch{gl=null;land.style.opacity='0'}ready=true;resize();wake()};photo.src='meadow.webp';
