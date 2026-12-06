'use strict';

// All plant locations and lengths use pixels of the original 1536 × 864 clearing.
function plantRandom(seed) {
  return () => {
    seed = (Math.imul(1664525,seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function breeze(x, y, time) {
  const front = time*.78 - x*.0076 - y*.0032;
  const gust = (.5+.5*Math.sin(front)) ** 2;
  return .11 + .65*gust + .22*Math.sin(front*1.71+time*.23) + .12*Math.sin(time*1.8-x*.013);
}

function grassLine(x) {
  // The ground slopes up at either side of the distant tree.
  return .686 - .06 * Math.abs(x-.48) * 2;
}

class MeadowSurface {
  constructor(canvas,foreground) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.foreground=foreground;
    this.front=foreground.getContext('2d');
    this.ready=loadImage('scenery/meadow-tips.webp').then(image=>{this.atlas=image;});
  }

  resize(photo, view) {
    this.view = view;
    const { width,height,ww,ox,oy,ratio } = view;
    this.scale = ww/photo.width;
    for(const canvas of [this.canvas,this.foreground]) {
      canvas.width=Math.round(width*ratio);
      canvas.height=Math.round(height*ratio);
      canvas.getContext('2d').setTransform(ratio*this.scale,0,0,ratio*this.scale,ox*ratio,oy*ratio);
    }
    const left = -ox/this.scale, right = (width-ox)/this.scale;
    const top = -oy/this.scale, bottom = (height-oy)/this.scale;
    const random = plantRandom(59321);
    this.shoots = [];
    this.flowers = [];
    for (const [kind,x,y,px,py,u,v,w,h] of plantCutouts) {
      const phase = random()*2*Math.PI, flex = .72+random()*.55;
      if (x+w < left-30 || x > right+30 || y+h < top-50 || y > bottom+40) continue;
      const plant = {x,y,px,py,u,v,w,h,phase,flex,push:0,velocity:0};
      if(kind==='shrub') {
        this.shoots.push(plant);
        continue;
      }
      plant.length = 17 + h*1.8;
      plant.lean = (random()-.5)*.6;
      plant.rootX = px-Math.sin(plant.lean)*plant.length;
      plant.rootY = py+Math.cos(plant.lean)*plant.length;
      this.flowers.push(plant);
    }
    // Sample the photographic lighting once so the living blades inherit the
    // shade under the tree and the warmer grass on the far slope.
    const sampler = document.createElement('canvas');
    sampler.width=72; sampler.height=48;
    const samplerCtx = sampler.getContext('2d',{willReadFrequently:true});
    samplerCtx.drawImage(photo,0,0,72,48);
    let colors;
    try { colors = samplerCtx.getImageData(0,0,72,48).data; } catch { /* Local file origins can restrict pixel reads. */ }
    this.tufts = [];
    this.grassBatches = [new Map(),new Map()];
    const rootX=(view.baseX-ox)/this.scale,rootY=(view.baseY-oy)/this.scale;
    const rootScale=view.treeScale/this.scale;
    for (let i=0;i<2140;i++) {
      // Short grasses come up through the soil between the exposed roots.
      const atFoot=i>=2050;
      const x=atFoot ? rootX+(random()-.47)*820*rootScale : random()*1536;
      const y=atFoot ? rootY+(random()*44-9)*rootScale : 525+random()*391;
      const depth=clamp((y/864-grassLine(x/1536))/.30,0,1);
      const size = atFoot ? (3+random()*12)*rootScale : 3 + depth**1.55*(20+random()*27);
      if (!depth) continue;
      const tuft = {x,y,size,depth,phase:random()*6.28,flex:.8+random()*.48,push:0,velocity:0,angle:0};
      const count = 4 + Math.floor(random()*5);
      const colorIndex = (Math.min(47,Math.floor(y/864*48))*72+Math.min(71,Math.floor(x/1536*72)))*4;
      const light = colors ? (colors[colorIndex]*.4 + colors[colorIndex+1]*.6) : 57;
      const visible = x>left-size && x<right+size && y>top && y<bottom+size;
      if (visible) this.tufts.push(tuft);
      const inFront=(y-rootY)/rootScale> -6 + 9*Math.cos((x-rootX)/rootScale*.011);
      const batch=this.grassBatches[inFront ? 1 : 0];
      for (let j=0;j<count;j++) {
        const length = size*(.48+random()*.83);
        const blade = {tuft,x:x+(random()-.5)*size*.42,y:y+(random()-.5)*size*.12,
          lean:(random()-.5)*1.25,curve:(random()-.45)*.60,length,width:(.25+.009*length)*(.72+random()*.75)};
        const tone = Math.round(clamp((light*.7+random()*32-8)/8,3,16))*8;
        const sunlit = random()>.75;
        const color = sunlit ? `rgb(${tone+24},${tone+13},${Math.round(tone*.59)})` :
          `rgb(${tone+2},${tone+5},${Math.round(tone*.53)})`;
        if (!visible) continue;
        if (!batch.has(color)) batch.set(color,[]);
        batch.get(color).push(blade);
      }
    }
    this.prevTime = undefined;
  }

  response(plant,x,y,brushes,dt) {
    let target = 0;
    for (const b of brushes) {
      const dx = (x-b.x)/b.radius, dy = (y-b.y)/b.radius;
      const reach = 1-dx*dx-dy*dy;
      if (reach>0) target += reach*reach*b.strength*(Math.tanh(dx*4.5)*1.15+b.direction*.12);
    }
    target = clamp(target,-1.15,1.15);
    if (!target && Math.abs(plant.velocity)+Math.abs(plant.push)<.0004) {
      plant.velocity = plant.push = 0;
      return 0;
    }
    // Integrate the damped angular spring in small steps even on a slow frame.
    for (let elapsed=0;elapsed<dt;elapsed+=.012) {
      const step = Math.min(.012,dt-elapsed);
      plant.velocity += ((target-plant.push)*98/plant.flex - plant.velocity*13)*step;
      plant.push += plant.velocity*step;
    }
    return plant.push;
  }

  inHedge(x,y) {
    const {ox,oy}=this.view;
    const px=(x-ox)/this.scale,py=(y-oy)/this.scale;
    return this.shoots.some(p=>px>=p.x && px<=p.x+p.w && py>=p.y && py<=p.y+p.h);
  }

  paint(time,screenBrushes,ambient) {
    const {width,height,ox,oy} = this.view;
    const scale = this.scale, c = this.ctx;
    const dt = Math.min(.09,Math.max(0,time-(this.prevTime ?? time)));
    this.prevTime = time;
    for(const layer of [c,this.front]) layer.clearRect(-ox/scale,-oy/scale,width/scale,height/scale);
    const brushes = screenBrushes.map(b => ({...b,x:(b.x-ox)/scale,y:(b.y-oy)/scale,radius:b.radius/scale}));
    this.settling = false;
    for (const p of this.shoots) {
      const push=this.response(p,p.x+p.w*.5,p.y+p.h*.43,brushes,dt);
      const air=ambient ? .028*breeze(p.px,p.py,time)+.005*Math.sin(time*1.3+p.phase) : 0;
      c.save();
      c.translate(p.px,p.py);
      c.rotate((air+push*.23)*p.flex);
      c.drawImage(this.atlas,p.u,p.v,p.w,p.h,p.x-p.px,p.y-p.py,p.w,p.h);
      c.restore();
      if(Math.abs(p.velocity)>.003) this.settling=true;
    }
    for (const tuft of this.tufts) {
      const air = ambient ? breeze(tuft.x,tuft.y,time)*.19+.021*Math.sin(time*2.1+tuft.phase) : 0;
      const push = this.response(tuft,tuft.x,tuft.y-tuft.size*.54,brushes,dt);
      tuft.angle = (air+push)*tuft.flex;
      if (Math.abs(tuft.velocity)>.003) this.settling = true;
    }
    this.paintGrass(c,this.grassBatches[0]);
    this.paintGrass(this.front,this.grassBatches[1]);
    for (const p of this.flowers) {
      const layer=oy+p.rootY*scale>this.view.baseY ? this.front : c;
      this.paintFlower(layer,p,time,brushes,dt,ambient);
    }
  }

  paintGrass(c,batch) {
    for (const [color,blades] of batch) {
      c.beginPath();
      for (const b of blades) {
        // Three fixed-length pieces distribute the bend along each rooted blade.
        const turn = b.curve+b.tuft.angle, segment = b.length/3;
        let x=b.x, y=b.y;
        c.moveTo(x-b.width,y);
        const base = b.lean+.12*turn, middle = b.lean+.50*turn, tip = b.lean+turn;
        x += segment*Math.sin(base); y -= segment*Math.cos(base);
        const x1=x,y1=y;
        x += segment*Math.sin(middle); y -= segment*Math.cos(middle);
        c.quadraticCurveTo(x1-b.width,y1,x-b.width*.50,y);
        c.lineTo(x+segment*Math.sin(tip),y-segment*Math.cos(tip));
        c.quadraticCurveTo(x+b.width*.55,y,x1+b.width*.72,y1);
        c.lineTo(b.x+b.width,b.y);
        c.closePath();
      }
      c.fillStyle=color;
      c.fill();
    }
  }

  paintFlower(c,p,time,brushes,dt,ambient) {
    const air = ambient ? breeze(p.px,p.py,time-.35)*.12 + .018*Math.sin(time*1.7+p.phase) : 0;
    const push = this.response(p,p.px,p.py,brushes,dt);
    if (Math.abs(p.velocity)>.003) this.settling = true;
    const angle = (air+push)*p.flex;
    const half = p.length*.5;
    const mx = p.rootX+Math.sin(p.lean+angle*.22)*half;
    const my = p.rootY-Math.cos(p.lean+angle*.22)*half;
    const hx = mx+Math.sin(p.lean+angle)*half;
    const hy = my-Math.cos(p.lean+angle)*half;
    c.beginPath();
    c.moveTo(p.rootX,p.rootY);
    c.quadraticCurveTo(mx,my,hx,hy);
    c.strokeStyle='rgba(92,92,51,.84)';
    c.lineWidth=.9;
    c.stroke();
    c.save();
    c.translate(hx,hy);
    c.rotate(angle*.72);
    c.drawImage(this.atlas,p.u,p.v,p.w,p.h,p.x-p.px,p.y-p.py,p.w,p.h);
    c.restore();
  }
}
