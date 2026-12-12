const duration=21.5;
const framesPerSheet=4;
const layouts={
  wide:{width:1920,height:1080,count:646},
  tall:{width:1080,height:1920,count:481}
};

export function createOrbitFrames(canvas, redraw) {
  const ctx=canvas.getContext('2d',{alpha:false});
  const sheets=new Map();
  let layout,viewportWidth,viewportHeight,lastTime,lastDraw;
  let direction=1;

  function release({controller,bitmap}) {
    controller.abort();
    bitmap?.close();
  }

  function resize(width,height) {
    const ratio=width/height;
    const next=ctx&&ratio>=.34&&ratio<=2.8?(ratio<.85?'tall':'wide'):undefined;
    if(next!==layout){
      for(const entry of sheets.values())release(entry);
      sheets.clear();
      layout=next;
      lastTime=undefined;
      canvas.hidden=true;
    }
    viewportWidth=width;
    viewportHeight=height;
    lastDraw=undefined;
  }

  function sheet(page,priority,wanted) {
    if(page<0||page>=Math.ceil(layouts[layout].count/framesPerSheet))return;
    const key=layout+'-'+String(page+1).padStart(3,'0');
    wanted.add(key);
    if(!sheets.has(key)){
      const controller=new AbortController();
      const entry={controller};
      sheets.set(key,entry);
      fetch('./assets/flight-1080/'+key+'.jpg',{priority,signal:controller.signal}).then(response=>{
        if(!response.ok)throw new Error('Frame sheet could not load');
        return response.blob();
      }).then(blob=>createImageBitmap(blob)).then(bitmap=>{
        if(controller.signal.aborted)bitmap.close();
        else entry.bitmap=bitmap;
      }).catch(()=>{
        if(!controller.signal.aborted)entry.failed=true;
      }).finally(()=>{
        if(!controller.signal.aborted)redraw();
      });
    }
    return sheets.get(key);
  }

  function stepToward(time,target) {
    const last=(layouts[layout]??layouts.wide).count-1;
    const current=Math.round(time/duration*last);
    const desired=Math.round(target/duration*last);
    if(Math.abs(desired-current)<=1)return target;
    return (current+Math.sign(desired-current))*duration/last;
  }

  function paint(time) {
    if(!layout)return false;
    if(lastTime!==undefined&&Math.abs(time-lastTime)>.0001)direction=time>lastTime?1:-1;
    lastTime=time;
    const {width,height,count}=layouts[layout];
    const frame=Math.round(Math.max(0,Math.min(1,time/duration))*(count-1));
    const page=Math.floor(frame/framesPerSheet);
    const wanted=new Set();
    const current=sheet(page,'high',wanted);
    sheet(page+direction,'auto',wanted);
    sheet(page+2*direction,'low',wanted);
    sheet(page-direction,'low',wanted);
    for(const [key,loaded] of sheets){
      if(!wanted.has(key)){
        release(loaded);
        sheets.delete(key);
      }
    }

    // Hold the last sharp frame during a cold seek. A failed download
    // hands control to the live renderer.
    if(!current.bitmap)return current.failed?false:null;
    if(lastDraw===frame&&!canvas.hidden)return true;
    lastDraw=frame;
    const density=Math.min(devicePixelRatio||1,Math.max(width/viewportWidth,height/viewportHeight));
    const w=Math.max(1,Math.round(viewportWidth*density));
    const h=Math.max(1,Math.round(viewportHeight*density));
    if(canvas.width!==w)canvas.width=w;
    if(canvas.height!==h)canvas.height=h;
    ctx.imageSmoothingQuality='high';
    const cover=Math.max(w/width,h/height);
    const contain=Math.min(w/width,h/height);
    const orbit=Math.max(0,Math.min(1,(4.2-time)/1.3));
    const preserveGlobe=layout==='tall'||w/h<1.62||w/h>1.95;
    const scale=preserveGlobe?cover+(contain-cover)*orbit:cover;
    const drawWidth=width*scale,drawHeight=height*scale;
    const slot=frame%framesPerSheet;
    if(drawWidth<w||drawHeight<h){
      ctx.fillStyle='#080b10';
      ctx.fillRect(0,0,w,h);
    }
    const inset=scale===1?0:1;
    ctx.drawImage(current.bitmap,slot%2*width+inset,Math.floor(slot/2)*height+inset,
      width-2*inset,height-2*inset,(w-drawWidth)/2,(h-drawHeight)/2,drawWidth,drawHeight);
    canvas.hidden=false;
    canvas.dataset.frame=String(frame);
    canvas.dataset.layout=layout;
    canvas.dataset.quality='1080p';
    return true;
  }

  return {resize,paint,stepToward};
}

