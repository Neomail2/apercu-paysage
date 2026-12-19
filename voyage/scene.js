(() => {
  'use strict';
  const {document, window} = globalThis;
  const config = JSON.parse(document.getElementById('voyage-donnees').textContent);
  const devis = document.querySelector('#devis');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const portrait = window.matchMedia('(max-aspect-ratio: 1/1)');
  const steps = [...document.querySelectorAll('.etape')];
  function captions() {
    steps.forEach((step, index) => {
      step.querySelector('img').alt = config.scenes[index][portrait.matches ? 'm' : 'd'].legende;
    });
  }
  captions();
  portrait.addEventListener('change', captions);

  // Images et cartes de profondeur appariées du voyage. Les atlas ordinateur
  // contiennent deux vues : seule la première (photo nette) sert ici.
  const maps = {
    'ciel-ordi': ['f1fd4f3f16',1], 'ciel-tel': ['86cd198fce',1],
    'jardins-secs-ordi': ['edb1903acd',352/720], 'jardins-secs-tel': ['be522cf740',1],
    'arbres-ordi': ['a5534bae1d',352/720], 'arbres-tel': ['dc3b2018fd',1],
    'massifs-ordi': ['9e60153224',272/544], 'massifs-tel': ['90e016227a',1],
    'essences-ordi': ['032fc65eae',352/720], 'essences-tel': ['e557c8669b',1],
    'entretien-ordi': ['0ba48c1fea',352/720], 'entretien-tel': ['d5aea2bf42',1]
  };
  const clamp = x => Math.max(0, Math.min(1,x));
  const smooth = x => (3-2*x)*x*x;
  const cloud = document.querySelector('.nuage');
  function layer(parent,name) {
    const node = document.createElement('div');
    node.className = name;
    parent.append(node);
    return node;
  }
  const scenes = steps.map(step => {
    const photo = step.querySelector('.photo');
    const image = photo.querySelector('img');
    const frame = layer(layer(step,'plage'),'fenetre');
    const view = layer(frame,'vue');
    view.append(photo);
    image.addEventListener('load',schedule);
    return {step,frame,view,photo,image,leaves:[]};
  });

  // Deux scènes au raccord : deux surfaces réutilisées, jamais une par photo.
  // En cas d'échec du GPU, la même trajectoire reste sur la photo HTML.
  function renderer() {
    const canvas = document.createElement('canvas');
    canvas.className = 'relief';
    canvas.setAttribute('aria-hidden','true');
    const gl = canvas.getContext('webgl',{alpha:false,antialias:false,depth:false});
    if (!gl) return null;
    const program = gl.createProgram();
    function shader(type,source) {
      const part = gl.createShader(type);
      gl.shaderSource(part,source);
      gl.compileShader(part);
      gl.attachShader(program,part);
      gl.deleteShader(part);
    }
    shader(gl.VERTEX_SHADER,`attribute vec2 point;
      varying vec2 uv;
      void main(){ uv=vec2(.5)+point*vec2(.5,-.5); gl_Position=vec4(point,0.,1.); }`);
    shader(gl.FRAGMENT_SHADER,`precision highp float;
      varying vec2 uv;
      uniform sampler2D photo, relief;
      uniform float travel, slice;
      void main(){
        float nearPlane=texture2D(relief,vec2(uv.x,uv.y*slice)).r;
        vec2 shift=(vec2(.5)-uv)*.034+vec2(.011,-.005);
        vec2 edge=smoothstep(vec2(0.),vec2(.1),min(uv,1.-uv));
        gl_FragColor=texture2D(photo,uv+travel*nearPlane*shift*edge);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new window.Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    const point = gl.getAttribLocation(program,'point');
    gl.vertexAttribPointer(point,2,gl.FLOAT,false,0,0);
    gl.enableVertexAttribArray(point);
    const uniform = key => gl.getUniformLocation(program,key);
    const travel = uniform('travel');
    const slice = uniform('slice');
    for (const [i,key] of ['photo','relief'].entries()) {
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.uniform1i(uniform(key),i);
    }
    let source;
    canvas.addEventListener('webglcontextlost',()=>canvas.remove());
    return {canvas, draw(scene,t) {
      if (gl.isContextLost()) return;
      const {image,photo,map}=scene;
      if (source!==map) {
        canvas.remove();
        const scale=Math.min(1,1800/Math.max(image.naturalWidth,image.naturalHeight));
        canvas.width=Math.round(image.naturalWidth*scale);
        canvas.height=Math.round(image.naturalHeight*scale);
        gl.viewport(0,0,canvas.width,canvas.height);
        for (const [i,asset] of [image,map.texture].entries()) {
          gl.activeTexture(gl.TEXTURE0+i);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,asset);
        }
        gl.uniform1f(slice,map.slice);
        if (gl.getError()!==gl.NO_ERROR) throw new Error('texture');
        source=map;
      }
      gl.uniform1f(travel,2*t-1);
      gl.drawArrays(gl.TRIANGLES,0,3);
      if (canvas.parentNode!==photo) photo.append(canvas);
    }};
  }
  const surfaces=[];
  function depth(scene,index,t) {
    const {image,photo}=scene;
    const slot=index%2;
    if (surfaces[slot]===null) return;
    if (!image.complete || !image.naturalWidth) {
      photo.querySelector('.relief')?.remove();
      return;
    }
    const src=image.currentSrc;
    if (scene.map?.src!==src) {
      photo.querySelector('.relief')?.remove();
      const key=src.split('/').pop().replace(/-[a-f0-9]{10}\.webp$/,'');
      if (!Object.hasOwn(maps,key)) return;
      const [hash,slice]=maps[key];
      const texture=new window.Image();
      scene.map={src,texture,slice};
      texture.onload=schedule;
      texture.src=`images/${key}-relief-${hash}.webp`;
    }
    if (!scene.map.texture.naturalWidth || !scene.map.texture.complete) return;
    try {
      if (surfaces[slot]===undefined) surfaces[slot]=renderer();
      surfaces[slot]?.draw(scene,t);
    } catch {
      surfaces[slot]?.canvas.remove();
      surfaces[slot]=null;
    }
  }

  let requested=false;
  function schedule() {
    if (requested) return;
    requested=true;
    window.requestAnimationFrame(descend);
  }
  const masks=window.CSS?.supports('mask-image','linear-gradient(black,transparent)');
  function descend() {
    requested=false;
    if (reduced.matches) return;
    const h=window.innerHeight;
    const boxes=steps.map(step=>step.getBoundingClientRect());
    scenes.forEach((s,i)=>{
      const {top,height,bottom}=boxes[i];
      // Lors d'un saut arrière, le cadre dépasse encore de la section suivante.
      const out=top>h*1.1 || bottom<-.15*h;
      s.frame.style.opacity=out?'0':'1';
      if (out) return;
      // Le point de raccord traverse l'écran. Chaque geste est réversible :
      // aucun temps cumulé, aucune interception du doigt ou de la molette.
      const enter=clamp((.92-top/h)/.84);
      const t=clamp((.5*h-top)/height);
      const fly=i?t:clamp(-top/(height-.42*h));
      if (i) {
        const crossing=masks && enter>0 && enter<1;
        s.view.classList.toggle('raccord',crossing);
        if (crossing) s.view.style.setProperty('--front',`${117-134*enter}%`);
        s.view.style.opacity=crossing?'1':String(smooth(enter));
      }
      s.photo.style.setProperty('--avance',String(1+fly*(i ? .19 : .36)));
      s.photo.style.setProperty('--horizon',`${i?6+88*fly:50+25*fly}%`);
      if (!i) {
        const p=smooth(fly);
        cloud.style.transform=`translate3d(${-p*34}%,${p*31}%,0) scale(${1+p*1.25})`;
        cloud.style.opacity=String(.58*(1-p));
      }
      for (const [side,branch] of s.leaves.entries()) {
        if (!branch) continue;
        const right=(i+side)%2===0;
        const a=i?enter:fly;
        const pulse=i?Math.sin(Math.PI*a):1-a;
        const travel=side?1.18:1;
        const x=(right?1:-1)*((i?85:55)-(side?54:72)*pulse);
        const y=i?(.6-a)*travel*85:-a*46;
        const size=(i ? .86+a*.72 : .82+a*.55)*(side ? .83 : 1);
        branch.style.transform=`translate3d(${x}%,${y}vh,0) scale(${right?-size:size},${size}) rotate(${(a-.5)*-21}deg)`;
        branch.style.opacity=String(clamp(pulse*1.7));
      }
      if (bottom>0 && top<h) depth(s,i,fly);
    });
  }
  function motion() {
    document.querySelector('main').classList.toggle('voyage',!reduced.matches);
    if (reduced.matches) {
      cloud.removeAttribute('style');
      for (const s of scenes) {
        s.photo.removeAttribute('style');
        s.frame.removeAttribute('style');
        s.view.classList.remove('raccord');
        s.view.removeAttribute('style');
        for (const branch of s.leaves) branch?.removeAttribute('style');
      }
      for (const surface of surfaces) surface?.canvas.remove();
    }
    schedule();
  }
  window.addEventListener('scroll',schedule,{passive:true});
  window.addEventListener('resize',schedule);
  reduced.addEventListener('change',motion);
  if (window.ResizeObserver) {
    const resize=new window.ResizeObserver(schedule);
    steps.forEach(step=>resize.observe(step));
  }
  motion();

  // La découpe suit les aiguilles et les nervures réelles, pas un dessin de feuilles.
  // Une photo indisponible ne doit jamais interrompre le défilement.
  async function foliage({source, crop, name, targets}) {
    const image = new window.Image();
    image.fetchPriority = 'low';
    image.src = source;
    try { await image.decode(); } catch { return; }
    const [x,y,w,h] = crop;
    if (image.naturalWidth < x+w || image.naturalHeight < y+h) return;
    const cut = document.createElement('canvas');
    cut.width = w;
    cut.height = h;
    const ctx = cut.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(image,x,y,w,h,0,0,w,h);
    const pixels = ctx.getImageData(0,0,w,h);
    const rgba = pixels.data;
    const bound = n => Math.min(1,Math.max(0,n));
    for (let i=0; i<rgba.length; i+=4) {
      const blue = rgba[i+2];
      const row = Math.floor(i/(4*w))/h;
      const col = i/(4*w)%1;
      const alpha = bound((165-blue)/66) * bound((rgba[i+1]-blue+11)/18);
      const feather = bound((1-row)*4) * bound((1-col)*8);
      rgba[i+3] = 255 * alpha * feather * (name==='rameau' ? 1 : bound(row*7));
    }
    ctx.putImageData(pixels,0,0);
    for (const {scene,side,right} of targets) {
      const branch = cut.cloneNode();
      const context = branch.getContext('2d');
      if (!context) return;
      context.drawImage(cut,0,0);
      branch.className = `botanique ${name}`;
      branch.setAttribute('aria-hidden','true');
      if (side) branch.classList.add('renfort');
      if (right) branch.classList.add('droite');
      scene.leaves[side]=branch;
      scene.frame.append(branch);
      schedule();
    }
  }
  for (const plant of config.botanique) {
    const targets = scenes.map((scene,i)=>({scene,side:plant.steps.includes(i)?0:1,
      right:plant.steps.includes(i)?i%2===0:i%2===1})).filter(({scene,side})=>scene!==scenes[0]||!side);
    foliage({...plant,targets}).catch(()=>{});
  }

  async function reveal(pair) {
    const local = path => typeof path==='string' && /^images\/[a-z0-9_-]+\.(?:webp|jpg|png)$/.test(path);
    if (pair?.valide !== true || !local(pair.avant) || !local(pair.apres) || pair.avant===pair.apres ||
        typeof pair.description!=='string' || !pair.description.trim()) return;
    const stage = document.createElement('section');
    stage.className = 'comparaison';
    stage.setAttribute('aria-label',`Avant et après : ${pair.description}`);
    const frame = document.createElement('div');
    const pictures = ['avant','apres'].map((key,i) => {
      const figure = document.createElement('figure');
      figure.className = key;
      const label = document.createElement('figcaption');
      label.textContent = i ? 'Après' : 'Avant';
      const img = new window.Image();
      img.alt = pair.description;
      img.src = pair[key];
      figure.append(img,label);
      frame.append(figure);
      return img;
    });
    try { await Promise.all(pictures.map(img=>img.decode())); } catch { return; }
    const [a,b] = pictures;
    if (!a.naturalWidth || !b.naturalWidth || a.naturalWidth*b.naturalHeight!==b.naturalWidth*a.naturalHeight) return;
    stage.append(frame);
    devis.before(stage);
    let pending = false;
    function draw() {
      pending = false;
      const {top,height} = stage.getBoundingClientRect();
      const range = height - frame.offsetHeight;
      const fraction = range>0 ? Math.max(0,Math.min(1,-top/range)) : 0;
      stage.style.setProperty('--limite',`${(1-fraction)*100}%`);
    }
    function update() {
      if (pending || reduced.matches) return;
      pending = true;
      window.requestAnimationFrame(draw);
    }
    window.addEventListener('scroll',update,{passive:true});
    window.addEventListener('resize',update);
    reduced.addEventListener('change',update);
    update();
  }
  reveal(config.avantApres);
})();
