/* Shared presentation only: uses the simulator's actual queue summaries in
 * the offline Canvas and online Leaflet views. No traffic calculation here. */
(function(){
  "use strict";
  const $=id=>document.getElementById(id);
  // Safari/WKWebView may otherwise display its text or link menu over the map.
  // Do not cancel touchstart/move: taps, native page scrolling and pinch stay intact.
  const appUI=".app-shell,.detail-drawer";
  const editable="input,textarea,select,[contenteditable]:not([contenteditable='false'])";
  const targetElement=e=>e.target?.nodeType===1?e.target:e.target?.parentElement;
  const isAppControl=e=>{
    const target=targetElement(e);
    return target?.closest(appUI)&&!target.closest(editable);
  };
  document.addEventListener("selectstart",e=>{
    if(isAppControl(e))e.preventDefault();
  },true);
  document.addEventListener("contextmenu",e=>{
    if(isAppControl(e)&&(e.pointerType==="touch"||window.matchMedia("(any-pointer: coarse)").matches))
      e.preventDefault();
  },true);
  document.addEventListener("pointerdown",e=>{
    if(e.pointerType!=="touch"||!targetElement(e)?.closest(".map-pane,.map-command"))return;
    const selection=window.getSelection();
    if(selection&&!selection.isCollapsed)selection.removeAllRanges();
  },true);
  const directionNames={
    "A3-koeln":"Köln","A3-frankfurt":"Frankfurt",
    "A48-dernbach":"Dernbach","A48-koblenz":"Koblenz",
    "extra-a4-aachen":"Aachen","extra-a4-olpe":"Olpe",
    "extra-a59-koeln":"Köln","extra-a59-bonn":"Bonn",
    "extra-a559-gremberg":"Gremberg","extra-a559-porz":"Porz",
    "extra-a560-bonn":"Bonn","extra-a560-hennef":"Hennef",
    "extra-a562-bonn":"Bonn","extra-a562-bonn-ost":"Bonn-Ost",
    "extra-a555-koeln":"Köln","extra-a555-bonn":"Bonn",
    "extra-a1-dortmund":"Dortmund","extra-a1-koblenz":"Koblenz",
    "extra-a57-krefeld":"Krefeld","extra-a57-koeln":"Köln",
    "extra-a59-duesseldorf":"Düsseldorf","extra-a59-leverkusen":"Leverkusen",
    "extra-a61-nord":"Bonn","extra-a61-sued":"Koblenz",
    "extra-a565-nord":"Bonn","extra-a565-sued":"Meckenheim",
    "extra-a571-nord":"Sinzig","extra-a571-sued":"Koblenz",
    "extra-a573-nord":"Bonn","extra-a573-sued":"Bad Neuenahr-Ahrweiler"
  };
  function describeJam(group,road={}){
    const speed=Number(group.meanKmh??group.worstKmh),known=Number.isFinite(speed);
    // A queue can contain one stopped cell and kilometres of moving traffic.
    // The overall label matches its displayed average, not its minimum.
    const severity=group.standstill===true||known&&speed<=10?"standstill":!known||speed<=30?"jam":"slow";
    const states={slow:["Stockender Verkehr","#efae47"],jam:["Stau / Stop-and-Go","#e34f56"],standstill:[group.standstill===true?"Stillstand":"Stau / Kriechverkehr","#a85169"]};
    const [state,color]=states[severity];
    const signedDestination=road.kind==="ramp"&&road.name?.includes("→")?road.name.split("→").at(-1).trim():null;
    const destination=road.routeDestination||road.destination||signedDestination||directionNames[road.direction];
    // A ramp's delay is its own waiting time, not the travel time of the
    // adjacent through motorway. Keep the route category visible on the map.
    const rampRole=road.kind==="ramp"?(road.rampRole||(/\bAbfahrt\b/.test(road.name||"")?"Abfahrt":
      /\bAuffahrt\b/.test(road.name||"")?"Auffahrt":/\b(?:AK|AD|Überleitung)\b/.test(road.name||"")?"Überleitung":"Rampe")):null;
    const ref=road.ref||"Autobahn";
    const corridor=ref+(road.routeOrigin?" "+road.routeOrigin:"");
    const title=road.routeOrigin?corridor+(destination?" Richtung "+destination:"")+(rampRole?" · "+rampRole:""):
      ref+(rampRole?" · "+rampRole:"")+(destination?" Richtung "+destination:"");
    const routeTitle=corridor+(destination?" → "+destination:"");
    const mapTitle=rampRole?routeTitle+" · "+rampRole:road.bottleneck?routeTitle+" · Ausfahrtsrückstau":routeTitle;
    const km=(Math.max(0,Number(group.lengthM)||0)/1000).toLocaleString("de-DE",{minimumFractionDigits:1,maximumFractionDigits:1});
    const hasDelay=Number.isFinite(group.delayMin);
    const projection=Math.max(0,Number(group.lengthM)||0)*.06*(1/Math.max(.9,known?speed:.9)-1/120);
    const delay=Math.max(1,Math.round(hasDelay?group.delayMin:projection));
    const delayText=(!hasDelay||group.delayEstimated?"≈ ":group.delayLowerBound?"≥ ":"")+"+"+
      (delay>=120?Math.floor(delay/60)+" h"+(delay%60?" "+delay%60+" min":""):delay+" min");
    const location=road.location||road.name||(road.kind==="ramp"?"Auf-/Abfahrt oder Überleitung":"Autobahnabschnitt");
    const radioLocation=road.routeOrigin&&road.kind==="mainline"?location.replace(/\bAK\b/g,"Kreuz").replace(/\bAD\b/g,"Dreieck").replace(/\bAS\b/g,"Anschlussstelle"):location;
    return {title,mapTitle,destination,bottleneck:road.bottleneck,cause:road.cause,location:radioLocation,
      ref,severity,state,color,length:km+" km",
      delay:delayText,
      shortDelay:delayText,
      speed:group.standstill===true?"0 km/h":known?(speed>0&&speed<1?"unter 1":Math.max(1,Math.round(speed)))+" km/h":"–"};
  }
  function describeFlow(activity){
    if(!activity?.reachable)return "Nicht mit Modellquellen verbunden";
    if(activity.flowClosed)return "Gesperrt · kein freigegebener Zufluss (0 Kfz/h)";
    if(!activity.flowSampled)return "Messung startet mit der Simulation";
    const rate=n=>Number.isFinite(n)&&n>0?(n<1?"unter 1 Kfz/h":Math.round(n).toLocaleString("de-DE")+" Kfz/h"):"derzeit kein Durchfluss";
    return "Zufluss: "+rate(activity.sectionInflowVph)+" · Abfluss: "+rate(activity.sectionVph)+" (2-Min.-Mittel)";
  }
  function renderJams(groups,roadFor,focus){
    const list=$("jam-list"),count=$("jam-count");
    if(!list||!count)return;
    const sorted=[...groups].sort((a,b)=>(b.routingDelayMin??b.delayMin??0)-(a.routingDelayMin??a.delayMin??0));
    count.textContent=String(sorted.length);
    const views=sorted.map(g=>describeJam(g,roadFor(g.edgeId,g.offsetM,g)||{}));
    const key=JSON.stringify(sorted.map((g,i)=>[g.edgeId,Math.round(g.offsetM),g.startEdgeId,g.endEdgeId,g.startOffsetM,g.endOffsetM,Math.round(g.lengthM/100),g.delayMin===null?null:Math.round(g.delayMin),g.delayLowerBound,g.delayEstimated,views[i].delay,Math.round(g.meanKmh??g.worstKmh),Math.round(g.worstKmh),views[i].severity,Math.round(g.routeDelayMin??0),g.routeDelayLowerBound,views[i].title,views[i].location,views[i].cause,views[i].bottleneck]));
    if(list.dataset.signature===key)return;
    list.dataset.signature=key;
    list.replaceChildren();
    const el=(tag,cls,value)=>{const e=document.createElement(tag);e.className=cls;if(value!==undefined)e.textContent=value;return e;};
    if(!sorted.length){
      list.append(el("p","empty-state","Keine Rückstaus im Modell."));
      return;
    }
    for(const [i,g] of sorted.entries()){
      const view=views[i];
      const card=el("button","jam-card");
      card.type="button";card.style.setProperty("--severity",view.color);
      card.dataset.trafficState=view.severity;
      card.setAttribute("aria-label",view.title+", "+view.location+", "+view.length+", "+view.delay+", auf Karte anzeigen");
      const header=el("div","jam-card-header"),heading=el("div","jam-card-heading");
      heading.append(el("strong","",view.title),el("span","",view.location));
      if(view.bottleneck)heading.append(el("span","jam-bottleneck",view.bottleneck));
      if(view.cause)heading.append(el("span","jam-bottleneck",view.cause));
      header.append(el("span","jam-card-icon","▰"),heading,el("strong","jam-card-delay",view.delay));
      const metrics=el("div","jam-card-metrics");
      metrics.append(el("span","jam-card-state",view.state),el("span","",view.length),el("span","","Ø Geschwindigkeit: "+view.speed));
      if(Number.isFinite(g.routeDelayMin))metrics.append(el("span","","Auf der Weiterfahrt: "+
        (g.routeDelayLowerBound?"≥ ":"")+"+"+Math.round(g.routeDelayMin)+" min gesamt"));
      card.append(header,metrics);
      card.addEventListener("click",()=>focus(g.edgeId,g.offsetM));
      list.append(card);
    }
  }
  function setClock(value){
    const time=$("sim-local-time"),date=$("sim-model-date");
    if(!value||!time||!date)return;
    const parts=String(value).split("T");
    const ymd=parts[0].split("-");
    if(ymd.length!==3||!parts[1])return;
    date.textContent=ymd.reverse().join(".");
    time.textContent=parts[1].slice(0,5);time.dateTime=value;
  }
  function setRunning(running){
    const state=$("sim-run-state"),button=$("sim-toggle");
    if(state){
      state.textContent=running?"Läuft":$("sim-clock")?.textContent==="0:00"?"Bereit":"Pausiert";
      state.classList.toggle("running",running);
    }
    button?.setAttribute("aria-pressed",String(running));
  }
  window.StauDashboard=Object.freeze({describeJam,describeFlow,renderJams,setClock,setRunning});
  const sidebar=document.querySelector(".sidebar"),button=$("mobile-panel-toggle"),hint=$("mobile-panel-hint"),chevron=$("mobile-panel-chevron");
  if(!sidebar||!button||!hint||!chevron)return;
  function setExpanded(expanded){
    sidebar.classList.toggle("is-collapsed",!expanded);
    button.setAttribute("aria-expanded",String(expanded));
    button.setAttribute("aria-label",expanded?"Steuerung einklappen":"Steuerung öffnen");
    hint.textContent=expanded?"Nach unten scrollen für weitere Einstellungen":"Antippen, um die Einstellungen zu öffnen";
    chevron.textContent=expanded?"⌄":"⌃";
    if(!expanded)sidebar.scrollTop=0;
    const update=()=>window.__stauMap?.invalidateSize?.({pan:false});
    if(typeof window.requestAnimationFrame==="function")window.requestAnimationFrame(update);else update();
  }
  button.addEventListener("click",()=>setExpanded(sidebar.classList.contains("is-collapsed")));
})();
