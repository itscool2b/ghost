import { WebGLRenderer } from "three";
import { createModel } from "./models";

/** One transparent surface. Only the visible illustrations get a viewport, and only while
 * they change. The drawings stay in the HTML until a model has painted successfully. */
export function mountStudio(nodes:HTMLElement[]) {
  const canvas=document.createElement("canvas");
  const context=canvas.getContext("webgl2",{alpha:true,antialias:true});
  if(!context) return;
  const renderer=new WebGLRenderer({canvas,context,alpha:true,antialias:true});
  canvas.className="studio";
  canvas.setAttribute("aria-hidden","true");
  renderer.autoClear=false;
  document.body.append(canvas);
  const models=new Map<HTMLElement,ReturnType<typeof createModel>>();
  const firstSeen=new Map<HTMLElement,number>();
  let frame=0, last=0, width=0,height=0;
  let dx=0,dy=0,x=0,y=0,slow=0;
  let ratio=Math.min(devicePixelRatio,innerWidth<768?1.35:1.75);
  const events=new AbortController();
  const options={passive:true,signal:events.signal};
  const resize=new ResizeObserver(wake);
  function wake(){
    if(!frame && !document.hidden && !events.signal.aborted) frame=requestAnimationFrame(paint);
  }
  function paint(now:number){
    frame=0;
    if(document.hidden) return;
    try {
      if(width!==innerWidth || height!==innerHeight){
        width=innerWidth;
        height=innerHeight;
        renderer.setPixelRatio(ratio);
        renderer.setSize(width,height,false);
      }
      const delta=now-last;
      last=now;
      if(delta<100 && delta>26 && ratio>1 && ++slow>18){
        ratio=1;
        width=0;
        wake();
        return;
      }
      const ease=1-Math.exp(-Math.min(delta,50)/120);
      x+=(dx-x)*ease;
      y+=(dy-y)*ease;
      renderer.setScissorTest(false);
      renderer.clear();
      renderer.setScissorTest(true);
      for(const node of nodes){
        const rect=node.getBoundingClientRect();
        if(rect.bottom<=0||rect.top>=height||!rect.width||!rect.height) continue;
        const kind=node.dataset.model ?? "";
        const p=(height-rect.top)/(height+rect.height);
        const model=models.get(node) ?? createModel(kind);
        models.set(node,model);
        const start=firstSeen.get(node) ?? now;
        firstSeen.set(node,start);
        const elapsed=(now-start)/1000;
        const half=280*rect.height/rect.width;
        model.camera.top=half;
        model.camera.bottom=-half;
        model.camera.updateProjectionMatrix();
        model.pose(p,x,y,elapsed);
        renderer.setViewport(rect.left,height-rect.bottom,rect.width,rect.height);
        renderer.setScissor(rect.left,height-rect.bottom,rect.width,rect.height);
        if(kind==="closing" && p>=.48){
          node.removeAttribute("data-painted");
          continue;
        }
        renderer.render(model.scene,model.camera);
        if(!context.isContextLost())node.setAttribute("data-painted","");
        if(elapsed< (kind==="devices"?2.7:kind==="game"?2.3:1.6) || Math.abs(dx-x)+Math.abs(dy-y)>.002) wake();
      }
    } catch {
      dispose();
    }
  }
  function dispose(){
    if(events.signal.aborted)return;
    events.abort();
    resize.disconnect();
    cancelAnimationFrame(frame);
    canvas.remove();
    for(const node of nodes) node.removeAttribute("data-painted");
    for(const {scene} of models.values()) scene.traverse(part=>{
      if("geometry" in part && "material" in part){
        (part as import("three").Mesh).geometry.dispose();
        const material=(part as import("three").Mesh).material;
        for(const m of Array.isArray(material)?material:[material]) m.dispose();
      }
    });
    renderer.dispose();
    renderer.forceContextLoss();
  }
  for(const node of nodes)resize.observe(node);
  resize.observe(document.body);
  window.addEventListener("pointermove",event=>{
    if(event.pointerType!=="mouse")return;
    dx=2*event.clientX/innerWidth-1;
    dy=2*event.clientY/innerHeight-1;
    wake();
  },options);
  window.addEventListener("scroll",wake,options);
  window.addEventListener("resize",wake,options);
  document.addEventListener("visibilitychange",wake,options);
  canvas.addEventListener("webglcontextlost",dispose,options);
  wake();
  return dispose;
}
