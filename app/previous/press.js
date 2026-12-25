// One listener set per document. No focus changes, pointer capture or scroll cancellation.
(() => {
  if (typeof document === "undefined" || document.documentElement.hasAttribute("data-loreco-press")) return;
  document.documentElement.setAttribute("data-loreco-press","1");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let held;
  const active = new WeakMap();
  function play(el,frames,timing) {
    active.get(el)?.cancel();
    const a = el.animate(frames,timing);
    active.set(el,a);
  }
  function release(e) {
    if (!held || (e?.pointerId != null && held.pointer !== e.pointerId)) return;
    const {el} = held;
    held=undefined;
    if (!el.isConnected || reduce.matches) {active.get(el)?.cancel();return;}
    const from=getComputedStyle(el).scale;
    play(el,[{scale:from==='none'?'0.975 0.95':from},{scale:'1.018 1.036',offset:.43},
      {scale:'0.996 0.991',offset:.72},{scale:'1 1'}],{duration:295,easing:'ease-out'});
  }
  document.addEventListener("pointerdown",e=>{
    if (!e.isPrimary || e.button!==0 || reduce.matches) return;
    release();
    const el=e.target.closest('button,[role="button"],[role="checkbox"],[role="tab"],[role="radio"],[role="switch"]');
    if (!el || el.closest('[disabled],[aria-disabled="true"],[inert],[data-testid="buyer-dock"],.playZone') ||
        el.offsetHeight>innerHeight*.48 || !el.animate) return;
    held={el,pointer:e.pointerId,x:e.clientX,y:e.clientY};
    play(el,[{scale:'1 1'},{scale:'0.964 0.93'}],{duration:85,easing:'ease-out',fill:'forwards'});
  },true);
  document.addEventListener("pointermove",e=>{
    if (!held || e.pointerId!==held.pointer) return;
    const x=Math.abs(e.clientX-held.x),y=Math.abs(e.clientY-held.y);
    if (Math.max(x,y)>42) {release(e);return;}
    if (x+y<4) return;
    const sx=.964+.061*Math.min(1,x/30),sy=.93+.08*Math.min(1,y/30);
    play(held.el,[{scale:sx+' '+sy}],{duration:0,fill:'forwards'});
  },{passive:true,capture:true});
  for (const event of ['pointerup','pointercancel','lostpointercapture']) window.addEventListener(event,release,true);
  window.addEventListener('blur',release);
  reduce.addEventListener('change',release);
})();
