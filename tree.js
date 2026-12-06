'use strict';

const TREE_W = cherryArt.width, TREE_H = cherryArt.height;
const ROOT_X = 778, ROOT_Y = 848, FIXED_WOOD_Y = 684, TILE = 72;
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
function loadImage(src) {
  const image = new Image();
  image.src = src;
  return image.decode().then(() => image);
}
function maskAt(bits,width,height,x,y) {
  if (x<0 || y<0 || x>=width || y>=height) return false;
  const i = Math.floor(y)*width+Math.floor(x);
  return !!(bits.charCodeAt(i>>3) & (128>>(i&7)));
}

// The five bits belong to the five photographed petals in the sprite sheet.
// All 31 nonempty states use the same face, lighting and attachment point.
const FULL_BLOOM = 31;
const flowerCenters = [[.50,.52],[.42,.57],[.53,.55],[.26,.54]];

class CherryTree {
  constructor(canvas) {
    this.canvas=canvas;
    this.ctx=canvas.getContext('2d');
    this.flowers=[];
    this.clusters=[];
    this.bodyMask=atob(cherryArt.mask);
    this.flowerMasks=cherryArt.flowerMasks.map(s=>atob(s));
    this.partMasks=cherryArt.partMasks.map(parts=>parts.map(s=>atob(s)));
    this.lean=this.flex=0;
    this.ready=Promise.all([loadImage('scenery/cherry.webp'),loadImage('scenery/petals.webp')]).then(([body,petals])=>{
      this.petals=petals;
      this.body=document.createElement('canvas');
      this.body.width=TREE_W;this.body.height=TREE_H;
      const c=this.body.getContext('2d');
      c.filter='saturate(.78) contrast(.94)';
      c.drawImage(body,0,0);
      c.filter='none';
      c.globalCompositeOperation='source-atop';
      const bounce=c.createLinearGradient(0,480,0,TREE_H);
      bounce.addColorStop(0,'rgba(85,92,58,0)');
      bounce.addColorStop(1,'rgba(77,83,48,.14)');
      c.fillStyle=bounce;c.fillRect(0,0,TREE_W,TREE_H);
      this.populate();
    });
  }

  populate() {
    const random=plantRandom(27195);
    for(const [x,y] of cherryArt.sites) {
      const depth=random(), phase=random()*Math.PI*2;
      const cluster={x,y,phase,depth,back:depth<.30,flowers:[],angle:0,cos:1,sin:0,dirty:true};
      // Blossoms hang from short shared spurs. Position, facing and scale vary
      // together down a spur, with smaller, cooler heads behind the main boughs.
      const count=2+Math.floor(random()*5);
      const size=(10+9*depth)*(0.78+.44*random());
      const lean=(random()-.5)*2.8;
      const warmth=clamp(.12+.53*x/TREE_W+.27*depth+.22*Math.sin(x*.012+y*.009),0,.99);
      for(let i=0;i<count;i++) {
        const arm=lean+(i/(count-1)-.5)*(1.4+random()*1.2);
        const stem=size*(.32+random()*.72);
        const dx=Math.sin(arm)*stem,dy=Math.cos(arm)*stem;
        const diameter=size*(.69+random()*.47);
        const f={x:x+dx,y:y+dy,dx,dy,size:diameter,aspect:.68+.32*random(),
          rotation:arm*.52+(random()-.5)*1.8,kind:Math.floor(random()*4),
          light:clamp(Math.floor((warmth+.17*(random()-.5))*3),0,2),mask:FULL_BLOOM,cluster};
        cluster.flowers.push(f);
      }
      this.clusters.push(cluster);
    }
    this.clusters.sort((a,b)=>a.depth-b.depth);
    for(const group of this.clusters) {
      group.bloomLayer=document.createElement('canvas');
      const radius=Math.ceil(Math.max(...group.flowers.map(f=>Math.hypot(f.dx,f.dy)+f.size)))+2;
      group.radius=radius;
      group.bloomLayer.width=group.bloomLayer.height=radius*2;
      this.flowers.push(...group.flowers);
    }
    this.remaining=this.flowers.length;
    this.petalCount=this.remaining*5;
  }

  paintCluster(g) {
    const c=g.bloomLayer.getContext('2d'),r=g.radius;
    c.resetTransform();c.clearRect(0,0,2*r,2*r);
    c.translate(r,r);
    c.beginPath();
    for(const f of g.flowers) {
      c.moveTo(0,0);
      c.quadraticCurveTo(f.dx*.36,f.dy*.73,f.dx,f.dy);
    }
    c.strokeStyle=g.back?'#695540':'#82704e';c.lineWidth=.82;c.stroke();
    for(const f of g.flowers) {
      if(!f.mask) continue;
      c.save();c.translate(f.dx,f.dy);c.rotate(f.rotation);c.scale(f.aspect,1);
      const x=f.kind*TILE,y=f.light*6*TILE,s=f.size;
      if(f.mask===FULL_BLOOM) {
        c.drawImage(this.petals,x,y,TILE,TILE,-s/2,-s/2,s,s);
      } else {
        for(let part=0;part<5;part++) {
          if(f.mask & (1<<part)) c.drawImage(this.petals,x,y+(part+1)*TILE,TILE,TILE,-s/2,-s/2,s,s);
        }
        // Stamens remain at the attachment as individual petals peel away.
        const [u,v]=flowerCenters[f.kind];
        c.beginPath();c.ellipse((u-.5)*s,(v-.5)*s,s*.085,s*.071,0,0,Math.PI*2);c.clip();
        c.drawImage(this.petals,x,y,TILE,TILE,-s/2,-s/2,s,s);
      }
      c.restore();
    }
    g.dirty=false;
  }

  resize(width,height,ratio) {
    this.ratio=ratio;
    this.scale=Math.min(width*(width<height?.885:.84)/TREE_W,height*.74/TREE_H);
    this.baseX=width*.5;
    this.baseY=height*.50+(ROOT_Y-TREE_H*.50)*this.scale;
    this.canvas.width=Math.round(width*ratio);
    this.canvas.height=Math.round(height*ratio);
    this.rootDirty=true;
  }

  offset(y) {
    const r=clamp((FIXED_WOOD_Y-y)/FIXED_WOOD_Y,0,1.07);
    return (this.lean+this.flex*r)*r*r;
  }
  slope(y) {
    const r=clamp((FIXED_WOOD_Y-y)/FIXED_WOOD_Y,0,1.07);
    return -(2*this.lean+3*this.flex*r)*r/FIXED_WOOD_Y;
  }
  project(x,y) {
    return {x:this.baseX+(x-ROOT_X+this.offset(y))*this.scale,y:this.baseY+(y-ROOT_Y)*this.scale};
  }
  unproject(x,y) {
    const sy=ROOT_Y+(y-this.baseY)/this.scale;
    return {x:ROOT_X+(x-this.baseX)/this.scale-this.offset(sy),y:sy};
  }

  drawCluster(g,time,ambient,inertia) {
    if(g.dirty) this.paintCluster(g);
    const wind=ambient ? breeze(g.x,g.y,time-.3*g.depth)*.12+.025*Math.sin(time*1.65+g.phase) : 0;
    g.angle=(wind+inertia)*(.72+.45*g.depth);
    g.cos=Math.cos(g.angle);g.sin=Math.sin(g.angle);
    const anchor=this.project(g.x,g.y),s=this.scale*this.ratio,k=this.slope(g.y);
    this.ctx.setTransform(s*(g.cos+k*g.sin),s*g.sin,s*(k*g.cos-g.sin),s*g.cos,
      anchor.x*this.ratio,anchor.y*this.ratio);
    this.ctx.drawImage(g.bloomLayer,-g.radius,-g.radius);
  }

  draw(bend,lag,time,ambient) {
    const air=ambient ? Math.sin(time*.68)*.75+Math.sin(time*1.16)*.31 : 0;
    this.lean=bend*420+air;this.flex=lag*535+air*.5;
    const c=this.ctx,s=this.scale*this.ratio;
    const left=this.baseX*this.ratio-ROOT_X*s,top=this.baseY*this.ratio-ROOT_Y*s;
    const boundary=clamp(Math.ceil(top+FIXED_WOOD_Y*s),0,this.canvas.height);
    c.resetTransform();
    if(this.rootDirty) {
      // Rasterize fixed wood once per layout. Wind and shake never write these pixels.
      const sy=(boundary-top)/s;
      if(sy<TREE_H) c.drawImage(this.body,0,sy,TREE_W,TREE_H-sy,left,boundary,TREE_W*s,(TREE_H-sy)*s);
      this.rootDirty=false;
    }
    c.clearRect(0,0,this.canvas.width,boundary);
    const inertia=(bend-lag)*1.7;
    for(const g of this.clusters) if(g.back) this.drawCluster(g,time,ambient,inertia);
    for(let row=Math.max(0,Math.floor(top));row<boundary;row+=16) {
      const next=Math.min(boundary,row+16),sy=(row-top)/s,sh=(next-row)/s;
      const dx=this.offset(sy)*s,dxNext=this.offset(sy+sh)*s;
      c.setTransform(1,0,(dxNext-dx)/(next-row),1,left+dx,row);
      c.drawImage(this.body,0,sy,TREE_W,sh,0,0,TREE_W*s,next-row);
    }
    for(const g of this.clusters) if(!g.back) this.drawCluster(g,time,ambient,inertia);
    c.resetTransform();
    this.dirty=false;
  }

  // Use the same shear and rotation as the rendered spur, including when a
  // petal starts falling while its branch is still moving.
  petalPose(f,part) {
    const g=f.cluster,[px,py]=cherryArt.petalCenters[f.kind][part];
    const a=f.rotation+g.angle,cos=Math.cos(a),sin=Math.sin(a);
    const dx=g.cos*f.dx-g.sin*f.dy+f.size*(f.aspect*px*cos-py*sin);
    const dy=g.sin*f.dx+g.cos*f.dy+f.size*(f.aspect*px*sin+py*cos);
    const anchor=this.project(g.x,g.y);
    return {x:(anchor.x-this.baseX)/this.scale+dx+dy*this.slope(g.y),
      y:(anchor.y-this.baseY)/this.scale+dy,rotation:a};
  }

  faceCoordinates(f,x,y) {
    const g=f.cluster,dy=y-g.y;
    const dx=x+this.offset(y)-g.x-this.offset(g.y)-dy*this.slope(g.y);
    const lx=g.cos*dx+g.sin*dy-f.dx,ly=g.cos*dy-g.sin*dx-f.dy;
    const cos=Math.cos(f.rotation),sin=Math.sin(f.rotation);
    return {u:24*(.5+(lx*cos+ly*sin)/(f.size*f.aspect)),v:24*(.5+(ly*cos-lx*sin)/f.size)};
  }

  pick(x,y,slop=0) {
    const last=this.lastTapped;
    if(last?.mask && last.mask!==FULL_BLOOM) {
      const {u,v}=this.faceCoordinates(last,x,y);
      if(maskAt(this.flowerMasks[last.kind],24,24,u,v)) return last;
    }
    let closest=null,best=slop*slop;
    for(let i=this.flowers.length-1;i>=0;i--) {
      const f=this.flowers[i];
      if(!f.mask || Math.abs(x-f.x)>f.size+slop || Math.abs(y-f.y)>f.size+slop) continue;
      if(f.cluster.back && this.woodAt(x,y)) continue;
      const {u,v}=this.faceCoordinates(f,x,y);
      for(let part=0;part<5;part++) {
        if((f.mask & (1<<part)) && maskAt(this.partMasks[f.kind][part],24,24,u,v)) return f;
      }
      const dist=(u/24-.5)**2*(f.size*f.aspect)**2+(v/24-.5)**2*f.size**2;
      if(dist<best) {closest=f;best=dist;}
    }
    return closest;
  }
  woodAt(x,y) {
    return maskAt(this.bodyMask,cherryArt.maskWidth,cherryArt.maskHeight,
      x/TREE_W*cherryArt.maskWidth,y/TREE_H*cherryArt.maskHeight);
  }
  shed(f,part) {
    const bit=1<<part;
    if(!(f.mask & bit)) return false;
    f.mask &= ~bit;
    this.petalCount--;
    if(!f.mask) this.remaining--;
    f.cluster.dirty=this.dirty=true;
    return true;
  }
}
