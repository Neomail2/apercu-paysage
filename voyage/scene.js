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

  // La couche glisse avec la descente. Aucun minuteur, voile ni défilement forcé.
  const cloud = document.querySelector('.nuage');
  const opening = steps[0];
  let requested = false;
  function descend() {
    requested = false;
    if (reduced.matches) {
      cloud.style.removeProperty('opacity');
      cloud.style.removeProperty('transform');
      return;
    }
    const rect = opening.getBoundingClientRect();
    const t = Math.min(1,Math.max(0,-rect.top / (rect.height - window.innerHeight * .42)));
    const p = t*t*(3-2*t);
    cloud.style.transform = `translate3d(${p*26}%,${-p*52}%,0) scale(${1+p*.18})`;
    cloud.style.opacity = String(.58*(1-p));
  }
  function schedule() {
    if (requested) return;
    requested = true;
    window.requestAnimationFrame(descend);
  }
  window.addEventListener('scroll',schedule,{passive:true});
  window.addEventListener('resize',schedule);
  reduced.addEventListener('change',schedule);
  descend();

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
    for (const step of targets) {
      const branch = cut.cloneNode();
      const context = branch.getContext('2d');
      if (!context) return;
      context.drawImage(cut,0,0);
      branch.className = `botanique ${name}`;
      branch.setAttribute('aria-hidden','true');
      step.append(branch);
    }
  }
  for (const plant of config.botanique) {
    const targets = plant.steps.map(i=>steps[i]);
    foliage({...plant,targets}).catch(()=>{});
  }

  const google = config.ficheGoogle;
  if (google?.identiteConfirmee === true && typeof google.cid === 'string' && /^[1-9][0-9]{0,19}$/.test(google.cid)) {
    const link = document.createElement('a');
    link.className = 'avis-google';
    link.href = `https://www.google.com/maps?cid=${google.cid}`;
    link.rel = 'noreferrer';
    link.textContent = 'Voir les avis sur Google';
    document.querySelector('.mentions').before(link);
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
