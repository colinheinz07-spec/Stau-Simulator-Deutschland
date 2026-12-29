/* Map renderer adapted from the working Canvas approach in Traffic-Sinulator.
 * Local, real OSM geometry; no Leaflet or Overpass required for road visibility.
 * Directed cell-flow prototype runs from a local snapshot; no Live traffic / OD routing.
 */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const RAD=Math.PI/180;
const CORRIDOR=[[49.97,6.64],[51.17,8.78]];
const GERMANY=[[47.1,5.65],[55.15,15.35]];
function merc(point){
  const lat=Math.max(-85,Math.min(85,point[0]))*RAD;
  return [(point[1]+180)*256/360,
    (1-Math.log(Math.tan(Math.PI/4+lat/2))/Math.PI)*128];
}
function distance(a,b){
  const d1=(b[0]-a[0])*RAD,d2=(b[1]-a[1])*RAD;
  const v=Math.sin(d1/2)**2+
    Math.cos(a[0]*RAD)*Math.cos(b[0]*RAD)*Math.sin(d2/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(v)));
}
function clamp(n,a,b){return Math.min(b,Math.max(a,n));}
function format(n){return n.toLocaleString("de-DE");}
function prepareGeometry(data,scenario){
  return data.roads.filter(row=>Array.isArray(row[4])&&row[4].length>1&&
    scenario.hasEdge(String(row[0]))).map(row=>{
    const path=row[4].map(merc);
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,meters=0;
    const cumulative=[0];
    for(let i=0;i<path.length;i++){
      const p=path[i];
      minX=Math.min(minX,p[0]);maxX=Math.max(maxX,p[0]);
      minY=Math.min(minY,p[1]);maxY=Math.max(maxY,p[1]);
      if(i){meters+=distance(row[4][i-1],row[4][i]);cumulative.push(meters);}
    }
    const normals=row[8]==="two-way"?path.map((p,i)=>{
      const a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)];
      const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy)||1;
      return [-dy/length,dx/length];
    }):null;
    return {id:row[0],kind:row[1],ref:row[2],lanes:row[3],normals,
      points:path,bbox:[minX,minY,maxX,maxY],meters,cumulative,
      name:scenario.roadName?.(row[0])||row[5],osm:row[6],shoulderTag:row[7]||null};
  });
}
async function startLegacyCanvas(existingMap=null){
  if(document.body.classList.contains("canvas-preview"))return;
  const data=window.STAU_LEGACY_GEOMETRY;
  if(!data||!Array.isArray(data.roads)||data.roads.length<100)
    throw Error("Die lokalen Autobahngeometrien fehlen.");
  const root=$("map");
  if(existingMap){try{existingMap.remove();}catch(error){console.warn(error);}}
  root.replaceChildren();
  document.body.classList.add("preview-only","canvas-preview");
  if(typeof window.createLegacyTrafficScenario!=="function")
    throw Error("Das lokale Verkehrsmodul fehlt.");
  const localScenario=window.createLegacyTrafficScenario(data);
  let workerFailure="";
  const scenario=window.createWorkerTrafficScenario?.(localScenario,()=>invalidateSnapshot(),(message,started)=>{
    if(!started){
      // Worker could not boot (e.g. local-file security policy). The local
      // editor mirror is intact and no physics was ever advanced there.
      const resume=simRunning;simRunning=false;
      if(resume)startSimulation();
      invalidateSnapshot();return;
    }
    workerFailure=message;pauseSimulation();
    $("map-status").textContent="Berechnung angehalten: "+message+" · Seite neu laden";
  },(stats,clock)=>{
    if(!simRunning||document.hidden)return;
    const sec=Math.floor(stats.simSeconds);
    $("sim-clock").textContent=Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0");
    if(window.StauEventSchedule)window.StauDashboard?.setClock(window.StauEventSchedule.localDateTime(clock));
  })||localScenario;
  document.body.classList.add("traffic-ready");
  const canvas=document.createElement("canvas");
  canvas.className="legacy-preview-canvas";
  canvas.setAttribute("aria-label","Interaktive Autobahnkarte mit Original-Geometrien aus der alten Stau-App");
  root.append(canvas);
  const context=canvas.getContext("2d",{alpha:false});
  if(!context)throw Error("Canvas 2D wird von diesem Browser nicht unterstützt.");

  const zoomBox=document.createElement("div");
  zoomBox.className="preview-zoom";
  const zoomIn=document.createElement("button"),zoomOut=document.createElement("button");
  zoomIn.type=zoomOut.type="button";
  zoomIn.textContent="+";zoomOut.textContent="−";
  zoomIn.setAttribute("aria-label","Karte vergrößern");
  zoomOut.setAttribute("aria-label","Karte verkleinern");
  zoomBox.append(zoomIn,zoomOut);
  root.append(zoomBox);

  const coverage=$("coverage");
  coverage.querySelector("b").textContent="Autobahnnetz · lokales Verkehrsmodell";
  const note=coverage.querySelector("small");
  if(note)note.textContent="OSM-Altbestand · "+format(scenario.reachableCount())+
    " von "+format(scenario.edgeCount())+" Fahrwegen mit simuliertem Zufluss";
  const info=$("map-bottom-info");
  if(info)info.hidden=true;
  const disclaimer=document.querySelector(".legend + .disclaimer");
  if(disclaimer)disclaimer.textContent="Farben werden aus der Belegung gerichteter Fahrbahnzellen berechnet. Keine Live-Daten; Zuflüsse, Routenwahl und Stauwerte sind Modellannahmen.";
  const eventActions=document.querySelector(".detail-drawer .event-actions");
  if(eventActions)eventActions.hidden=false;
  const simulationNote=document.querySelector(".simulation-controls .disclaimer");
  if(simulationNote)simulationNote.textContent=
    "Zellfluss über echte OSM-Rampen. Umleitungen auf nicht dargestellten Ortsstraßen haben angenommene Fahrtzeiten; Wiederauffahrt nur an vorhandenen Rampen.";
  const demoNote=document.querySelector(".demo-box p");
  if(demoNote)demoNote.textContent=
    "Fahrbahn auf der Karte antippen – dann Baustelle, Unfall, Panne oder Vollsperrung anlegen.";
  const junctionToggle=$("toggle-junctions");
  const selection=$("detail-drawer");
  const backdrop=$("drawer-backdrop");
  const segments=prepareGeometry(data,scenario);
  const segmentById=new Map(segments.map(road=>[road.id,road]));
  const roadRows=new Map(data.roads.map(row=>[row[0],row]));
  function jamRoadInfo(id,offset,group){
    const row=roadRows.get(id);
    if(!row)return {};
    const modelInfo=group?scenario.queueRoadInfo?.(group):null;
    if(modelInfo?.location)return modelInfo;
    const ref=row[2],direction=window.StauTrafficReference?.referenceForRoad(row)?.key;
    const segment=segmentById.get(id);
    let p=row[4][Math.floor(row[4].length/2)];
    if(Number.isFinite(offset)&&segment){
      const at=clamp(offset,0,segment.meters);
      const i=Math.max(1,segment.cumulative.findIndex(x=>x>=at));
      const a=row[4][i-1],b=row[4][i];
      const t=(at-segment.cumulative[i-1])/Math.max(.001,segment.cumulative[i]-segment.cumulative[i-1]);
      p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
    }
    const nearby=data.junctions.filter(j=>j[0]===ref)
      .map(j=>({name:j[2],metres:distance(p,j[3])})).sort((a,b)=>a.metres-b.metres)[0];
    return {ref,kind:row[1],direction,name:segment?.name||row[5],
      location:segment?.name||row[5]||(nearby&&nearby.metres<14000?"bei "+nearby.name:"Autobahnabschnitt"),
      ...(modelInfo||{})};
  }
  function focusJam(id,offset){
    const road=segmentById.get(id);if(!road)return;
    center=pointAlong(road,offset);zoom=Math.max(zoom,11);
    root.scrollIntoView?.({block:"center",behavior:"auto"});
    requestDraw();
  }
  let eventTargets=[];
  let eventEditor=null;
  let timer=null,simRunning=false,sliceTimer=null,sliceRemaining=0,pendingWarmStart=false;
  // A mobile pinch/drag must not compete with a tight 0-ms simulation
  // callback loop. Give the browser a brief painting/gesture window.
  let interactionUntil=0,presentationTimer=null,mapVisible=true,needsModelRefresh=false;
  const mobileView=window.matchMedia?.('(pointer: coarse)').matches??false;
  const canvasDpr=()=>Math.min(window.devicePixelRatio||1,mobileView?1.5:2);
  const now=()=>globalThis.performance?.now?.()??Date.now();
  const mainlines=segments.filter(x=>x.kind!=="ramp");
  const ramps=segments.filter(x=>x.kind==="ramp");
  // Static spatial index in Mercator units. A gesture visits only nearby
  // road geometry, not the entire motorway network on every frame.
  const gridSize=.125,roadGrid=new Map(),longRoads=[];
  segments.forEach((road,index)=>{
    const [l,t,r,b]=road.bbox.map(v=>Math.floor(v/gridSize));
    if((r-l+1)*(b-t+1)>256){longRoads.push(index);return;}
    for(let y=t;y<=b;y++)for(let x=l;x<=r;x++){
      const key=x+","+y;
      let bucket=roadGrid.get(key);
      if(!bucket)roadGrid.set(key,bucket=[]);
      bucket.push(index);
    }
  });
  function visibleRoads(scale){
    const l=center[0]-(width/2+35)/scale,r=center[0]+(width/2+35)/scale;
    const t=center[1]-(height/2+35)/scale,b=center[1]+(height/2+35)/scale;
    const x0=Math.floor(l/gridSize),x1=Math.floor(r/gridSize);
    const y0=Math.floor(t/gridSize),y1=Math.floor(b/gridSize);
    const result=[];
    const add=road=>{
      if(road.bbox[0]<=r&&road.bbox[2]>=l&&road.bbox[1]<=b&&road.bbox[3]>=t)
        result.push(road);
    };
    if((x1-x0+1)*(y1-y0+1)>Math.min(4096,segments.length)){
      for(const road of segments)add(road);
    }else{
      const indices=new Set(longRoads);
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)
        for(const i of roadGrid.get(x+","+y)||[])indices.add(i);
      for(const i of [...indices].sort((a,b)=>a-b))add(segments[i]);
    }
    return result;
  }
  const junctionPoints=data.junctions.map(j=>({j,point:merc(j[3])}));
  $("chip-roads").textContent=format(segments.length)+" Fahrwege";
  $("chip-ramps").textContent=format(ramps.length)+" Rampen";
  const baseMapStatus=format(mainlines.length)+" Hauptfahrbahnen · "+
    format(ramps.length)+" Rampen · "+scenario.sourceCount()+" Randzuflüsse";
  $("map-status").textContent=baseMapStatus;
  $("sim-demand-value").textContent="100 %";
  const tiles=new Map();
  let width=0,height=0,zoom=8,center=merc([50.5,7.5]),
    request=null,visible=$("toggle-network").checked,
    labels=junctionToggle.checked, selected=null,selectedOffsetM=0;
  function requestDraw(){
    if(request!==null||document.hidden||!mapVisible)return;
    request=requestAnimationFrame(()=>{request=null;if(mapVisible&&!document.hidden)draw();});
  }
  function fit(bounds){
    const a=merc(bounds[0]),b=merc(bounds[1]);
    center=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const availableW=Math.max(150,width-42),availableH=Math.max(180,height-56);
    zoom=clamp(Math.log2(Math.min(
      availableW/Math.max(.01,Math.abs(a[0]-b[0])),
      availableH/Math.max(.01,Math.abs(a[1]-b[1]))
    )),5,16);
    updateButtons();requestDraw();
  }
  function updateButtons(){
    $("btn-germany").classList.toggle("selected",zoom<7);
    $("btn-test-region").classList.toggle("selected",zoom>=7);
  }
  function pointAt(world){
    const scale=2**zoom;
    return [(world[0]-center[0])*scale+width/2,
      (world[1]-center[1])*scale+height/2];
  }
  // Both directions of a physically two-way ramp use their own thin
  // parallel strokes; a red-white exit must not paint an open entry red.
  function roadWorld(road,i,scale=2**zoom){
    const p=road.points[i],n=road.normals?.[i];
    return n?[p[0]+3*n[0]/scale,p[1]+3*n[1]/scale]:p;
  }
  function firstSegment(road,at){
    let lo=1,hi=road.cumulative.length-1;
    while(lo<hi){const mid=(lo+hi)>>1;if(road.cumulative[mid]<at)lo=mid+1;else hi=mid;}
    return lo;
  }
  function pointAlong(road,metres){
    const at=clamp(metres,0,road.meters);
    for(let i=firstSegment(road,at);i<road.points.length;i++){
      if(road.cumulative[i]<at)continue;
      const start=road.cumulative[i-1],length=road.cumulative[i]-start;
      const t=length>0?(at-start)/length:0;
      const a=roadWorld(road,i-1),b=roadWorld(road,i);
      return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
    }
    return roadWorld(road,road.points.length-1);
  }
  function zoomAt(x,y,step){
    interactionUntil=Date.now()+160;
    const oldScale=2**zoom;
    const anchor=[center[0]+(x-width/2)/oldScale,
      center[1]+(y-height/2)/oldScale];
    zoom=clamp(zoom+step,5,17.5);
    const next=2**zoom;
    center=[anchor[0]-(x-width/2)/next,
      anchor[1]-(y-height/2)/next];
    updateButtons();requestDraw();
  }
  function pan(dx,dy){
    const scale=2**zoom;
    center=[center[0]-dx/scale,center[1]-dy/scale];
    requestDraw();
  }
  function tileImage(z,x,y){
    const n=2**z;
    if(x<0||y<0||x>=n||y>=n)return null;
    const key=z+"/"+x+"/"+y;
    if(tiles.has(key)){
      const item=tiles.get(key);tiles.delete(key);tiles.set(key,item);return item;
    }
    // Keep only recently visible decoded tiles. Ignore callbacks for evicted tiles.
    const limit=mobileView?48:96;
    while(tiles.size>=limit){
      const oldest=tiles.keys().next().value,item=tiles.get(oldest);
      item.image.onload=item.image.onerror=null;tiles.delete(oldest);
    }
    const item={image:new Image(),ready:false,error:false};
    tiles.set(key,item);
    item.image.onload=()=>{if(tiles.get(key)===item){item.ready=true;requestDraw();}};
    item.image.onerror=()=>{if(tiles.get(key)===item)item.error=true;};
    item.image.src="https://tile.openstreetmap.org/"+z+"/"+x+"/"+y+".png";
    return item;
  }
  function drawTiles(){
    const z=clamp(Math.floor(zoom),5,17);
    const scale=2**zoom;
    const tileWorld=256/2**z;
    const pSize=tileWorld*scale;
    const xMin=Math.floor((center[0]-width/(2*scale))/tileWorld);
    const xMax=Math.floor((center[0]+width/(2*scale))/tileWorld);
    const yMin=Math.floor((center[1]-height/(2*scale))/tileWorld);
    const yMax=Math.floor((center[1]+height/(2*scale))/tileWorld);
    // Standard OSM tiles are a background enhancement, never a road dependency.
    for(let y=yMin;y<=yMax;y++)for(let x=xMin;x<=xMax;x++){
      const tile=tileImage(z,x,y);
      if(!tile||!tile.ready)continue;
      const sx=width/2+(x*tileWorld-center[0])*scale;
      const sy=height/2+(y*tileWorld-center[1])*scale;
      context.drawImage(tile.image,Math.floor(sx),Math.floor(sy),
        Math.ceil(pSize)+1,Math.ceil(pSize)+1);
    }
  }
  function inView(s,scale){
    const l=center[0]-(width/2+35)/scale;
    const r=center[0]+(width/2+35)/scale;
    const t=center[1]-(height/2+35)/scale;
    const b=center[1]+(height/2+35)/scale;
    return s.bbox[0]<=r&&s.bbox[2]>=l&&s.bbox[1]<=b&&s.bbox[3]>=t;
  }
  function appendRoad(s,scale){
    const points=s.points;
    for(let i=0;i<points.length;i++){
      const p=roadWorld(s,i,scale);
      const x=(p[0]-center[0])*scale+width/2;
      const y=(p[1]-center[1])*scale+height/2;
      if(i===0)context.moveTo(x,y);else context.lineTo(x,y);
    }
  }
  const trafficColors={
    free:"#19b979",slow:"#efae47",jam:"#e34f56",standstill:"#782842"
  };
  // Clip an OSM polyline to the *physical* event/cell interval instead of
  // coloring an entire road Way for a short, point-like accident.
  function appendRange(road,fromM,toM,scale){
    const left=Math.max(0,fromM),right=Math.min(road.meters,toM);
    if(right-left<.001)return false;
    let started=false;
    for(let i=firstSegment(road,left);i<road.points.length;i++){
      const a=road.cumulative[i-1],b=road.cumulative[i];
      if(a>=right)break;
      if(b<=left||b-a<.00001)continue;
      const t0=clamp((left-a)/(b-a),0,1),t1=clamp((right-a)/(b-a),0,1);
      if(t1<=t0)continue;
      const p=roadWorld(road,i-1,scale),q=roadWorld(road,i,scale);
      const xy=t=>[(p[0]+(q[0]-p[0])*t-center[0])*scale+width/2,
        (p[1]+(q[1]-p[1])*t-center[1])*scale+height/2];
      if(!started){const start=xy(t0);context.moveTo(start[0],start[1]);started=true;}
      const finish=xy(t1);context.lineTo(finish[0],finish[1]);
    }
    return started;
  }
  // A 3–15m OSM fragment with a rounded red cap looks like a floating
  // vehicle dot. Draw continuous speed stretches with flat joins, and hide
  // tiny isolated bands only at overview zoom (never change physics/data).
  function congestedEndpointKeys(roads){
    const starts=new Set(),ends=new Set();
    const key=(road,point)=>road.ref+":"+road.kind+":"+point[0].toFixed(7)+","+point[1].toFixed(7);
    for(const road of roads){
      for(const band of trafficSnapshot.get(road.id)||[]){
        if(band.color==="free")continue;
        if(band.fromM<=1)starts.add(key(road,road.points[0]));
        if(band.toM>=road.meters-1)ends.add(key(road,road.points.at(-1)));
      }
    }
    return {starts,ends,key};
  }
  function strokeGroup(roads,line,scale,phase){
    // The view is culled ONCE for all three rendering phases.
    const view=roads;
    if(phase==="base"){
      context.beginPath();
      for(const road of view)appendRoad(road,scale);
      context.lineWidth=line+1.5;
      context.strokeStyle="#132c3a";context.stroke();
      context.lineWidth=line;
      context.strokeStyle=trafficColors.free;context.stroke();
      return;
    }
    if(phase==="speeds"){
      const oldCap=context.lineCap;
      context.lineCap="butt";
      const junction=congestedEndpointKeys(view);
      // Only actual measured slowdown gets a coloured overlay; green base
      // always remains underneath. Tiny isolated micro-Ways cannot form
      // conspicuous red dots at motorway-overview scales.
      for(const state of ["slow","jam","standstill"]){
        context.beginPath();
        let changed=false;
        for(const road of view){
          for(const part of trafficSnapshot.get(road.id)||[]){
            if(part.color!==state)continue;
            const length=part.toM-part.fromM;
            if(zoom<11&&length<35){
              const a=road.points[0],b=road.points.at(-1);
              const left=part.fromM<=1&&junction.ends.has(junction.key(road,a));
              const right=part.toM>=road.meters-1&&junction.starts.has(junction.key(road,b));
              if(!left&&!right&&(road.kind!=="ramp"||zoom<9))continue;
            }
            changed=appendRange(road,part.fromM,part.toM,scale)||changed;
          }
        }
        if(changed){
          context.lineWidth=line;context.strokeStyle=trafficColors[state];context.stroke();
        }
      }
      context.lineCap=oldCap;
      return;
    }
    if(phase!=="closed")return;
    const closed=[];
    for(const road of view){
      for(const part of closureSnapshot.get(road.id)||[])
        closed.push({road,...part});
    }
    if(closed.length){
      context.beginPath();
      for(const part of closed)appendRange(part.road,part.fromM,part.toM,scale);
      // Cover the GREEN base road with an uninterrupted, highly visible
      // red carriageway all the way back to the first blocked ramp vertex.
      // The old alternation drew only red/white dashes over green gaps,
      // visually suggesting the first half of a connector was still open.
      const closureWidth=Math.max(line+1,2.6);
      context.lineWidth=closureWidth;
      context.strokeStyle="#d52b3e";context.stroke();
      if(typeof context.setLineDash==="function"){
        context.lineWidth=closureWidth*.68;
        const oldCap=context.lineCap;context.lineCap="butt";
        context.setLineDash([6,5]);context.lineDashOffset=0;
        context.strokeStyle="#ffffff";context.stroke();
        context.setLineDash([]);context.lineDashOffset=0;context.lineCap=oldCap;
      }
    }
  }
  // Placement policy ported from the old simulator's 06_Karte/map-callouts:
  // reserve header/status/zoom controls, then try six positions around the
  // actual jam cell instead of piling unreadable boxes on motorway lines.
  function placeJamLabel(x,y,w,h,boxes){
    const obstacles=[
      [0,0,Math.min(width,185),42],
      [0,height-62,width,62],[width-66,height-130,66,130],
      ...eventTargets.map(e=>[e.x-20,e.y-20,40,40]),...boxes
    ];
    const candidates=[
      [x+16,y-h-14],[x-w-16,y-h-14],
      [x+16,y+19],[x-w-16,y+19],
      [x-w/2,y-h-32],[x-w/2,y+32]
    ];
    const intersects=(a,b)=>a[0]<b[0]+b[2]+6&&a[0]+a[2]>b[0]-6&&
      a[1]<b[1]+b[3]+6&&a[1]+a[3]>b[1]-6;
    return candidates.map(([left,top])=>[left,top,w,h]).find(a=>
      a[0]>=6&&a[1]>=6&&a[0]+w<=width-6&&a[1]+h<=height-6&&
      !obstacles.some(b=>intersects(a,b)))??null;
  }
  function drawJamLabels(groups){
    const boxes=[];
    if(zoom<10.2||typeof scenario.jamSummaries!=="function")return boxes;
    const scale=2**zoom;
    for(const group of groups){
      if(boxes.length>=(width<480?2:5))break;
      const road=segmentById.get(group.edgeId);
      if(!road||!inView(road,scale))continue;
      const [x,y]=pointAt(pointAlong(road,group.offsetM));
      if(x<8||x>width-8||y<10||y>height-30)continue;
      // Very short approach queues remain in the detailed traffic list,
      // but don't obscure nearby closure/access symbols on a phone.
      if(width<480&&group.lengthM<750&&eventTargets.some(e=>e.closure&&Math.hypot(e.x-x,e.y-y)<65))continue;
      let roadInfo=jamInfoSnapshot.get(group);
      if(!roadInfo){roadInfo=jamRoadInfo(group.edgeId,group.offsetM,group);jamInfoSnapshot.set(group,roadInfo);}
      // Entrance queues remain visible in traffic colours and the detailed
      // list; do not cover the motorway map with ordinary merge callouts.
      // Real motorway-to-motorway transfers retain their own labels.
      if(roadInfo?.rampRole==="Auffahrt")continue;
      const info=window.StauDashboard?.describeJam(group,roadInfo)??{
        ref:road.ref||"Autobahn",state:"Stau",color:"#e34f56",
        length:(group.lengthM/1000).toLocaleString("de-DE",{minimumFractionDigits:1,maximumFractionDigits:1})+" km",
        delay:(group.delayEstimated||!Number.isFinite(group.delayMin)?"≈ ":"")+"+"+Math.max(1,Math.round(Number.isFinite(group.delayMin)?group.delayMin:group.lengthM*.06*(1/Math.max(.9,Number(group.meanKmh??group.worstKmh)||.9)-1/120)))+" min"};
      const title=(info.mapTitle||info.ref+(info.destination?" → "+info.destination:""))+" · "+(info.severity==="slow"?"Stockend":group.standstill===true?"Stillstand":"Stau");
      const metrics=info.length+"  ·  "+(info.shortDelay??info.delay)+(group.exitBacklog?" · Ausfahrt":"");
      context.font="700 12px system-ui,Arial,sans-serif";
      const w=Math.min(width-18,Math.max(114,context.measureText(metrics).width+19,
        context.measureText(title).width+19)),h=41;
      const pos=placeJamLabel(x,y,w,h,boxes);
      if(!pos)continue;
      const [left,top]=pos;boxes.push(pos);
      // Fine leader line makes the callout belong to the actual queue.
      context.beginPath();context.moveTo(x,y);
      context.lineTo(Math.max(left,Math.min(left+w,x)),Math.max(top,Math.min(top+h,y)));
      context.lineWidth=1.5;context.strokeStyle="#173248";context.stroke();
      context.fillStyle=info.color;context.fillRect(x-2,y-2,4,4);
      context.fillStyle="#10283bf5";
      if(typeof context.roundRect==="function"&&typeof context.fill==="function"){
        context.beginPath();context.roundRect(left,top,w,h,7);context.fill();
      }else context.fillRect(left,top,w,h);
      context.fillStyle=info.color;context.fillRect(left+2,top+5,3,h-10);
      context.textAlign="left";context.font="600 11px system-ui,Arial,sans-serif";
      context.fillStyle="#d4e5f1";context.fillText(title,left+10,top+15,w-17);
      context.font="800 12px system-ui,Arial,sans-serif";
      context.fillStyle="#fff";context.fillText(metrics,left+10,top+32,w-17);
    }
    return boxes;
  }
  function drawEventMarkers(){
    eventTargets=[];
    if(zoom<8.1)return;
    const scale=2**zoom;
    const symbols={roadworks:"🚧",accident:"💥",breakdown:"🚛",closure:"⛔"};
    const placed=[];
    context.textAlign="center";
    context.font="17px system-ui,Apple Color Emoji,sans-serif";
    for(const {event,status} of eventSnapshot){
      if(status==="finished"||status==="inactive")continue;
      const road=segmentById.get(event.edgeId);
      if(!road||!inView(road,scale))continue;
      let [x,y]=pointAt(pointAlong(road,event.offsetM));
      if(x<18||y<39||x>width-18||y>height-56)continue;
      // Stagger coincident icons; each still targets the original OSM offset.
      let tries=0;
      while(placed.some(p=>Math.hypot(p[0]-x,p[1]-y)<30)&&tries<5){
        y+=tries%2===0?23:-46;
        tries++;
      }
      if(y<39||y>height-56)continue;
      placed.push([x,y]);
      const active=status==="active";
      const tone={roadworks:"#956118",accident:"#a52d40",
        breakdown:"#2a6392",closure:"#973042"}[event.kind]||"#3d5971";
      if(typeof context.arc==="function"&&typeof context.fill==="function"){
        context.beginPath();context.arc(x,y,17,0,Math.PI*2);
        context.fillStyle="#ffffff";context.fill();
        context.beginPath();context.arc(x,y,14,0,Math.PI*2);
        context.fillStyle=active?tone:"#647386";context.fill();
      }else{
        context.fillStyle="#fff";context.fillRect(x-16,y-16,32,32);
        context.fillStyle=active?tone:"#647386";context.fillRect(x-13,y-13,26,26);
      }
      context.fillStyle="#fff";
      context.fillText(symbols[event.kind]||"⚠️",x,y+6,25);
      eventTargets.push({x,y,id:event.id,edgeId:event.edgeId,offsetM:event.offsetM,closure:event.kind==="closure"});
    }
    // Two endpoint markers per FULL motorway closure make the actual
    // physical closed interval unmistakable: RED start at the last fork
    // and GREEN return at the next real on-ramp. Never render another
    // phantom closure at the junction-name label or at the finger tap.
    if(zoom>=10.2&&typeof scenario.closureGatePoints==="function"){
      for(const pin of gateSnapshot){
        const road=segmentById.get(pin.edgeId);
        if(!road||!inView(road,scale))continue;
        const [x,y]=pointAt(pointAlong(road,pin.offsetM));
        if(x<18||x>width-18||y<39||y>height-59||
          placed.some(p=>Math.hypot(p[0]-x,p[1]-y)<25))continue;
        placed.push([x,y]);
        const begin=pin.type==="start";
        if(typeof context.arc==="function"&&typeof context.fill==="function"){
          context.beginPath();context.arc(x,y,13,0,Math.PI*2);
          context.fillStyle="#fff";context.fill();
          context.beginPath();context.arc(x,y,10,0,Math.PI*2);
          context.fillStyle=begin?"#aa263b":"#178052";context.fill();
        }else{
          context.fillStyle="#fff";context.fillRect(x-13,y-13,26,26);
          context.fillStyle=begin?"#aa263b":"#178052";
          context.fillRect(x-10,y-10,20,20);
        }
        context.font="bold 13px system-ui,Apple Color Emoji,sans-serif";
        context.fillStyle="#fff";
        context.fillText(begin?"⛔":"↗",x,y+5,20);
        eventTargets.push({x,y,id:pin.eventId,edgeId:pin.edgeId,closure:true,
          offsetM:pin.offsetM});
      }
    }
    // Smaller access markers are shown ONLY on real blocked feeder ramp
    // geometry. Never scatter arbitrary ban icons across a whole OSM Way.
    if(zoom>=10.2){
      const events=eventByIdSnapshot;
      const rampPins=accessSnapshot;
      let count=0;
      for(const pin of rampPins){
        if(count>=22)break;
        const event=events.get(pin.eventId);
        const road=segmentById.get(pin.edgeId);
        if(!event||!road||!inView(road,scale))continue;
        const [x,y]=pointAt(pointAlong(road,pin.offsetM));
        if(x<17||y<39||x>width-17||y>height-59||
          placed.some(point=>Math.hypot(point[0]-x,point[1]-y)<28))
          continue;
        placed.push([x,y]);count++;
        context.fillStyle="#fff";
        if(typeof context.arc==="function"&&typeof context.fill==="function"){
          context.beginPath();context.arc(x,y,12,0,Math.PI*2);
          context.fillStyle="#fff";context.fill();
          context.beginPath();context.arc(x,y,10,0,Math.PI*2);
          context.fillStyle="#ab303e";context.fill();
        }else{
          context.fillRect(x-11,y-11,22,22);
          context.fillStyle="#ab303e";context.fillRect(x-9,y-9,18,18);
        }
        context.font="13px system-ui,Apple Color Emoji,sans-serif";
        context.fillStyle="#fff";context.fillText("⛔",x,y+5,20);
        eventTargets.push({x,y,id:event.id,edgeId:event.edgeId,closure:true,
          offsetM:event.offsetM});
      }
    }
  }
  function drawLabels(jamBoxes=[]){
    if(!labels||zoom<11.4)return;
    context.font="600 11px -apple-system,Arial,sans-serif";
    context.textAlign="center";
    const boxes=[...jamBoxes.map(b=>[b[0],b[1],b[0]+b[2],b[1]+b[3]]),
      ...eventTargets.map(e=>[e.x-20,e.y-20,e.x+20,e.y+20])],max=60;
    for(const {j,point} of junctionPoints){
      if(boxes.length>=max)break;
      const xy=pointAt(point);
      if(xy[0]<15||xy[1]<49||xy[0]>width-15||xy[1]>height-68)continue;
      const name=j[0]+" "+j[2];
      const textWidth=Math.min(context.measureText(name).width+12,205);
      const rect=[xy[0]-textWidth/2,xy[1]-20,xy[0]+textWidth/2,xy[1]-3];
      if(boxes.some(b=>rect[0]<b[2]+6&&rect[2]>b[0]-6&&rect[1]<b[3]+5&&rect[3]>b[1]-5))continue;
      boxes.push(rect);
      context.fillStyle="#14283ae8";
      context.fillRect(rect[0],rect[1],textWidth,17);
      context.fillStyle="#ffffff";
      context.fillText(name,xy[0],xy[1]-7,Math.max(20,textWidth-8));
    }
  }
  let renderedJamGroups=null,snapshotDirty=true,activeStamp=null;
  let eventSnapshot=[],eventByIdSnapshot=new Map(),gateSnapshot=[],accessSnapshot=[];
  const trafficSnapshot=new Map(),closureSnapshot=new Map(),jamInfoSnapshot=new Map();
  function requestPresentation(){
    if(presentationTimer!==null||document.hidden)return;
    presentationTimer=setTimeout(present,Math.max(0,interactionUntil-Date.now()));
  }
  function invalidateSnapshot(){snapshotDirty=true;requestPresentation();}
  function present(){
    presentationTimer=null;
    if(document.hidden)return;
    if(pointers.size||Date.now()<interactionUntil){
      presentationTimer=setTimeout(present,Math.max(50,interactionUntil-Date.now()));return;
    }
    try{
      if(needsModelRefresh){needsModelRefresh=false;scenario.refresh();}
      // DOM and simulation snapshots run outside the animation-frame painter.
      // A tile load or touch gesture never invokes the entire traffic engine.
      refreshMapSnapshot();
      displayStats();
      requestDraw();
      resumeSlice();
    }catch(error){
      sliceRemaining=0;needsModelRefresh=false;pauseSimulation();
      $("map-status").textContent="Aktualisierung angehalten: "+error.message;
      console.error(error);
    }
  }
  function refreshMapSnapshot(){
    const groups=scenario.jamSummaries();
    if(groups===renderedJamGroups&&!snapshotDirty)return groups;
    // Model work is performed only after a model update or event edit.
    // Pan, pinch, tile callbacks and resize use the same immutable snapshot.
    snapshotDirty=false;
    jamInfoSnapshot.clear();
    const describe=(id,offset,group)=>{
      if(!group)return jamRoadInfo(id,offset,group);
      let info=jamInfoSnapshot.get(group);
      if(!info){info=jamRoadInfo(id,offset,group);jamInfoSnapshot.set(group,info);}
      return info;
    };
    window.StauDashboard?.renderJams(groups,describe,focusJam);
    renderedJamGroups=groups;
    trafficSnapshot.clear();
    for(const road of segments){
      const bands=scenario.visualBands(road.id).filter(b=>b.color!=="free");
      if(bands.length)trafficSnapshot.set(road.id,bands);
    }
    signedTraffic=new Map((scenario.signedDetourTraffic?.()??[]).map(row=>[row.id,row]));
    const active=scenario.activeEvents();
    const stamp=JSON.stringify(active);
    const activeIds=new Set(active.map(e=>e.id));
    eventSnapshot=scenario.listEvents().map(event=>({event,
      status:activeIds.has(event.id)?"active":scenario.eventStatus(event.id)}));
    eventByIdSnapshot=new Map(eventSnapshot.map(({event})=>[event.id,event]));
    if(stamp!==activeStamp){
      // The expensive closure access graph depends on active restrictions,
      // not the map camera or changing vehicle counts.
      activeStamp=stamp;
      closureSnapshot.clear();
      if(active.length)for(const road of segments){
        const closed=scenario.closureBands(road.id);
        if(closed.length)closureSnapshot.set(road.id,closed);
      }
      const hasClosure=active.some(e=>e.kind==="closure");
      gateSnapshot=hasClosure?(scenario.closureGatePoints?.()??[]):[];
      accessSnapshot=active.length?(scenario.closureAccessPoints?.()??[]):[];
    }
    const activeClosures=active.filter(e=>e.kind==="closure");
    const closureChip=$("chip-closures");
    if(closureChip){
      closureChip.hidden=activeClosures.length===0;
      closureChip.textContent=activeClosures.length+
        (activeClosures.length===1?" aktive Vollsperrung":" aktive Vollsperrungen");
    }
    return groups;
  }
  const signedDetours=window.StauBedarfsumleitungen;
  const signedToggle=$("toggle-signed-detours");
  const projectedDetours=new WeakMap();
  let signedTraffic=new Map();
  function signedStatus(){
    const el=$("signed-detour-status");
    if(el)el.textContent=signedDetours?.status==="ready"?format(signedDetours.count)+" U-Routen · "+(signedDetours.coverage==="national-complete"?"Deutschland":signedDetours.coverage==="regional-fallback"?"regionaler Ersatzabruf":"Teilbestand Deutschland")+" · ab Zoom 9":signedDetours?.status==="unavailable"?"U-Routen-Datensatz noch nicht veröffentlicht":"U-Routen werden geladen …";
    requestDraw();
  }
  signedToggle?.addEventListener("change",requestDraw);
  signedDetours?.subscribe(signedStatus);
  function drawSignedDetours(){
    if(!signedToggle?.checked||signedDetours?.status!=="ready"||zoom<9)return;
    const scale=2**zoom;
    const lat=y=>Math.atan(Math.sinh(Math.PI*(1-y/128)))/RAD;
    const lon=x=>x*360/256-180;
    const bounds=[lat(center[1]+(height/2+24)/scale),lon(center[0]-(width/2+24)/scale),
      lat(center[1]-(height/2+24)/scale),lon(center[0]+(width/2+24)/scale)];
    const routes=signedDetours.visible(bounds);
    context.save();context.lineJoin="round";context.lineCap="round";
    for(const mode of ["mapped","inferred","incomplete"]){
      context.beginPath();
      for(const route of routes){
        const kind=route.inferredParts?.length?"inferred":route.eligible?"mapped":"incomplete";
        if(kind!==mode)continue;
        let parts=projectedDetours.get(route);
        if(!parts){parts=route.parts.map(part=>part.map(merc));projectedDetours.set(route,parts);}
        for(const part of parts)for(let i=0;i<part.length;i++){
          const p=pointAt(part[i]);if(i===0)context.moveTo(...p);else context.lineTo(...p);
        }
      }
      context.strokeStyle=mode==="mapped"?"#2468c4":mode==="inferred"?"#476eae":"#8297b1";
      context.lineWidth=mode==="incomplete"?1.5:2.2;context.setLineDash(mode==="mapped"?[]:mode==="inferred"?[8,4]:[3,5]);context.stroke();
    }
    context.setLineDash([]);
    if(zoom>=11){
      context.font="bold 10px system-ui,sans-serif";context.textAlign="center";
      let count=0;const placed=[];
      for(const route of routes){
        if(count>=24)break;
        const parts=projectedDetours.get(route);if(!parts?.length)continue;
        const p=parts[0],xy=pointAt(p[Math.floor(p.length/2)]);
        if(xy[0]<20||xy[0]>width-20||xy[1]<30||xy[1]>height-30||placed.some(a=>Math.hypot(a[0]-xy[0],a[1]-xy[1])<42))continue;
        placed.push(xy);count++;
        const traffic=signedTraffic.get(route.id);
        const waiting=Math.round((traffic?.waiting||0)+(traffic?.returnWaiting||0));
        const ref=route.ref+(route.inferredParts?.length?"*":"");
        const label=waiting?ref+" · "+format(waiting)+" wartend":ref;
        const w=context.measureText(label).width+8;
        // Route-level queue counts, not invented GPS jam extents.
        context.fillStyle=waiting>=100?"#b53944":waiting>0?"#a86c14":"#245ba1";
        context.fillRect(xy[0]-w/2,xy[1]-8,w,15);
        context.fillStyle="#fff";context.fillText(label,xy[0],xy[1]+3);
      }
    }
    context.restore();
  }
  function draw(){
    if(!width||!height)return;
    const groups=renderedJamGroups||[];
    const dpr=canvasDpr();
    context.setTransform(dpr,0,0,dpr,0,0);
    context.fillStyle="#dae5e1";
    context.fillRect(0,0,width,height);
    drawTiles();
    drawSignedDetours();
    if(visible){
      const scale=2**zoom;
      context.lineJoin="round";context.lineCap="round";
      const nearby=visibleRoads(scale);
      const layers=[{visible:nearby.filter(road=>road.kind!=="ramp"),
        line:clamp(2.25+(zoom-10)*.40,1.5,4.5)}];
      if(zoom>=7.6)layers.push({visible:nearby.filter(road=>road.kind==="ramp"),
        line:clamp(1.1+(zoom-10)*.19,.9,2.6)});
      // Two cheap batched background strokes per layer, followed by real
      // queue overlays and closures; never hide red beneath later green.
      for(const phase of ["base","speeds","closed"])
        for(const layer of layers)
          strokeGroup(layer.visible,layer.line,scale,phase);
      // Never redraw a selected Way over a full red/white closure.
      drawEventMarkers();
      const jamBoxes=drawJamLabels(groups);
      drawLabels(jamBoxes);
    }else eventTargets=[];
    context.fillStyle="#ffffffee";
    context.fillRect(7,height-24,185,18);
    context.font="10px system-ui,sans-serif";
    context.textAlign="left";
    context.fillStyle="#334c59";
    context.fillText("© OpenStreetMap-Mitwirkende · ODbL",11,height-11);
  }
  function resize(){
    const rect=root.getBoundingClientRect();
    const nextWidth=Math.floor(rect.width),nextHeight=Math.floor(rect.height);
    if(nextWidth<80||nextHeight<80)return;
    if(width===nextWidth&&height===nextHeight&&canvas.dataset.fitted)return;
    width=nextWidth;height=nextHeight;
    const dpr=canvasDpr();
    canvas.width=Math.round(width*dpr);
    canvas.height=Math.round(height*dpr);
    if(!canvas.dataset.fitted){canvas.dataset.fitted="yes";fit(CORRIDOR);}
    requestDraw();
  }
  function close(){
    eventEditor?.closeForm();
    selection.classList.remove("open");
    selection.setAttribute("aria-hidden","true");
    backdrop.hidden=true;
    selected=null;selectedOffsetM=0;scenario.selectRoad?.(null);requestDraw();
  }
  function open(s,offsetM=0){
    selected=s;selectedOffsetM=offsetM;scenario.selectRoad?.(s.id,offsetM);
    eventEditor?.onRoadSelected(s,offsetM);
    $("detail-heading").textContent=s.name||s.ref||"Autobahnabschnitt";
    $("detail-type").textContent=s.kind==="ramp"?
      "Auf-/Abfahrt oder Autobahn-Überleitung":"Autobahn-Hauptfahrbahn";
    $("detail-lanes").textContent=(scenario.edgeActivity?.(s.id,offsetM)?.lanes??s.lanes)+" Fahrstreifen";
    $("detail-length").textContent=s.meters>=1000?
      (s.meters/1000).toLocaleString("de-DE",{maximumFractionDigits:2})+" km":
      Math.round(s.meters)+" m";
    const activity=scenario.edgeActivity?.(s.id,offsetM);
    const modelSpeed=activity?.sectionSpeedKmh??scenario.speed(s.id);
    updateCapacityDetails(activity);
    const flowInfo=$("detail-flow");
    if(flowInfo)flowInfo.textContent=window.StauDashboard?.describeFlow(activity)??"—";
    $("detail-speed").textContent=!scenario.reachable(s.id)?
      "Teilnetz ohne Modellzufluss":modelSpeed===null?"Keine Modellwerte":
      Math.round(modelSpeed)+" km/h · berechnet";
    const eventHelp=document.querySelector(".detail-drawer .event-actions p");
    if(eventHelp)eventHelp.textContent=scenario.reachable(s.id)?
      "Reduziert die Modellkapazität. Der Stau entsteht aus realem Fahrzeugbestand; rot-weiße Markierung zeigt Sperrungen unabhängig davon.":
      "Dieser Abschnitt ist noch nicht von einer externen Modellquelle erreichbar. Eine Sperrung wird markiert, erzeugt hier aber keinen künstlichen Stau.";
    if(!eventEditor)for(const button of document.querySelectorAll("[data-event]"))
      button.classList.toggle("selected",button.dataset.event===scenario.mode(s.id));
    $("detail-osm").textContent=s.osm?String(s.osm):"OSM-Geometrie aus Altbestand";
    selection.classList.add("open");
    selection.setAttribute("aria-hidden","false");
    backdrop.hidden=false;
    requestDraw();
  }
  function updateCapacityDetails(activity){
    const capacity=$("detail-capacity"),storage=$("detail-storage");
    const reference=$("detail-reference"),row=$("reference-row");
    if(row)row.hidden=!activity?.reference;
    if(reference&&activity?.reference)
      reference.textContent=window.StauTrafficReference.describeReference(activity.reference);
    if(capacity){
      const available=activity?.availableCapacityVph??activity?.localDischargeRateVph??activity?.localAdmissionRateVph??activity?.operatingCapacityVph??activity?.capacityVph;
      const limit=activity?.localDischargeLimitVph??activity?.localAdmissionRateVph??activity?.capacityVph;
      capacity.textContent=!activity?"—":(available<.5&&!activity.flowClosed?
        "Momentan kein Aufnahmeraum":format(Math.round(available))+" Kfz/h · aufnehmbar")+
        " (max. "+format(Math.round(limit))+")";
    }
    if(storage)storage.textContent=activity&&Number.isFinite(activity.storageVehicles)?
      format(Math.round(activity.vehicles))+" / "+format(Math.ceil(activity.storageVehicles))+" Kfz":"—";
  }
  function nearest(x,y){
    if(!visible)return null;
    const scale=2**zoom,threshold=14;
    let best=null,bestD=threshold*threshold;
    const search=visibleRoads(scale).filter(road=>zoom>=7.6||road.kind!=="ramp");
    for(const s of search){
      if(!inView(s,scale))continue;
      let prev=null;
      for(let i=0;i<s.points.length;i++){
        const p=roadWorld(s,i,scale);
        const px=(p[0]-center[0])*scale+width/2;
        const py=(p[1]-center[1])*scale+height/2;
        if(prev){
          const vx=px-prev[0],vy=py-prev[1],d=vx*vx+vy*vy;
          const t=d?clamp(((x-prev[0])*vx+(y-prev[1])*vy)/d,0,1):0;
          const dx=x-(prev[0]+t*vx),dy=y-(prev[1]+t*vy);
          const dsq=dx*dx+dy*dy;
          if(dsq<bestD){best={road:s,offsetM:s.cumulative[i-1]+t*(s.cumulative[i]-s.cumulative[i-1])};bestD=dsq;}
        }
        prev=[px,py];
      }
    }
    return best;
  }
  const pointers=new Map();
  let tap=null,wasPinching=false;
  const local=e=>{
    const r=canvas.getBoundingClientRect();
    return [e.clientX-r.left,e.clientY-r.top];
  };
  canvas.addEventListener("pointerdown",e=>{
    if(e.pointerType==="mouse"&&e.button!==0)return;
    // Suspend the NEXT queued physics slice immediately on touch; the
    // already-running synchronous step finishes by itself.
    interactionUntil=Date.now()+180;
    if(sliceTimer!==null){clearTimeout(sliceTimer);sliceTimer=null;}
    try{canvas.setPointerCapture(e.pointerId);}catch(error){/* gesture cancelled by WebKit */}
    const p=local(e);
    pointers.set(e.pointerId,p);
    if(pointers.size===1){tap={x:p[0],y:p[1]};wasPinching=false;}
    else{tap=null;wasPinching=true;}
  });
  canvas.addEventListener("pointermove",e=>{
    if(!pointers.has(e.pointerId))return;
    interactionUntil=Date.now()+180;
    const old=pointers.get(e.pointerId);
    const before=[...pointers.values()];
    const p=local(e);
    pointers.set(e.pointerId,p);
    if(tap&&Math.hypot(tap.x-p[0],tap.y-p[1])>8)tap=null;
    if(pointers.size===1){pan(p[0]-old[0],p[1]-old[1]);return;}
    if(pointers.size!==2)return;
    const after=[...pointers.values()];
    const oldDist=Math.hypot(before[0][0]-before[1][0],before[0][1]-before[1][1]);
    const newDist=Math.hypot(after[0][0]-after[1][0],after[0][1]-after[1][1]);
    const oldMid=[(before[0][0]+before[1][0])/2,(before[0][1]+before[1][1])/2];
    const newMid=[(after[0][0]+after[1][0])/2,(after[0][1]+after[1][1])/2];
    pan(newMid[0]-oldMid[0],newMid[1]-oldMid[1]);
    if(oldDist>8&&newDist>8)
      zoomAt(newMid[0],newMid[1],Math.log2(newDist/oldDist));
  });
  function endPointer(e){
    if(!pointers.has(e.pointerId))return;
    pointers.delete(e.pointerId);
    const p=local(e);
    if(!pointers.size&&!wasPinching&&tap&&Math.hypot(p[0]-tap.x,p[1]-tap.y)<10){
      const event=eventTargets.map(target=>({target,d:Math.hypot(target.x-p[0],target.y-p[1])}))
        .filter(item=>item.d<=19).sort((a,b)=>a.d-b.d)[0]?.target;
      if(event){
        const road=segmentById.get(event.edgeId);
        if(road){
          open(road,event.offsetM);
          eventEditor?.editEventById(event.id);
        }
      }else{
        const hit=nearest(p[0],p[1]);
        if(hit)open(hit.road,Math.min(hit.road.meters-.001,hit.offsetM));
      }
    }
    if(!pointers.size){tap=null;wasPinching=false;requestDraw();if(snapshotDirty||needsModelRefresh)requestPresentation();resumeSlice();}
  }
  canvas.addEventListener("pointerup",endPointer);
  // A tap is already handled by pointerup. A subsequent compatibility
  // click can otherwise hit the newly opened drawer or its backdrop.
  canvas.addEventListener("touchend",e=>{
    if(selected&&e.cancelable)e.preventDefault();
  },{passive:false});
  // A native gesture interruption is never a tap. Drop stale captures so
  // the next drag can begin normally even if Safari interrupted a pinch.
  function cancelPointer(e){
    if(!pointers.delete(e.pointerId))return;
    tap=null;
    wasPinching=pointers.size>0;
    if(!pointers.size)resumeSlice();
  }
  canvas.addEventListener("pointercancel",cancelPointer);
  canvas.addEventListener("lostpointercapture",cancelPointer);
  window.addEventListener("blur",()=>{pointers.clear();tap=null;wasPinching=false;resumeSlice();});
  canvas.addEventListener("wheel",e=>{e.preventDefault();const p=local(e);
    zoomAt(p[0],p[1],e.deltaY<0?.45:-.45);
  },{passive:false});
  zoomIn.addEventListener("click",()=>zoomAt(width/2,height/2,.8));
  zoomOut.addEventListener("click",()=>zoomAt(width/2,height/2,-.8));
  $("btn-germany").addEventListener("click",()=>{close();fit(GERMANY);});
  $("btn-test-region").addEventListener("click",()=>{close();fit(CORRIDOR);});
  $("toggle-network").addEventListener("change",e=>{visible=e.target.checked;requestDraw();});
  junctionToggle.addEventListener("change",e=>{labels=e.target.checked;requestDraw();});
  $("close-drawer").addEventListener("click",close);
  backdrop.addEventListener("click",close);
  document.addEventListener("keydown",e=>{if(e.key==="Escape")close();});
  function displayStats(){
    const stats=scenario.totals(),progress=scenario.workerMode?scenario.displayProgress?.():null,
      sec=Math.floor(progress?.stats.simSeconds??stats.simSeconds);
    $("sim-clock").textContent=Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0");
    $("sim-vehicles").textContent=format(Math.round(stats.vehiclesOnNetwork));
    $("sim-outside").textContent=format(Math.round(stats.waitingOutsideSources));
    if($("live-routes")&&$("route-flows")){
      const flows=stats.detourFlows||[];
      $("live-routes").hidden=!flows.length;
      $("route-flows").textContent=flows.map(([label,n])=>label+" · "+(n<.5?"< 1":format(Math.round(n)))+" Kfz").join("\n");
    }
    $("sim-detours").textContent=format(Math.round(stats.vehiclesOnDetours||0));
    $("map-status").textContent=workerFailure?"Berechnung angehalten: "+workerFailure+" · Seite neu laden":
      "Modell "+Math.floor(stats.simSeconds/60)+" min · "+format(Math.round(stats.vehiclesOnNetwork))+" Fz im Netz";
    $("sim-toggle").title=scenario.workerMode?(scenario.workerReady?"Berechnung im Web Worker":"Web Worker startet"):"Kompatibilitätsmodus · Berechnung im Browser";
    if(eventEditor)eventEditor.updateStatus();
    if(window.StauEventSchedule){
      const local=window.StauEventSchedule.localDateTime(progress?.clock??scenario.clockMs());
      if(window.StauDashboard)window.StauDashboard.setClock(local);
      else $("sim-model-date").textContent="Modell-Datum: "+local.replace("T"," ")+" Uhr";
    }
    window.StauDashboard?.setRunning(simRunning);
    const runState=$("sim-run-state");
    if(runState&&simRunning&&(scenario.workerMode||mobileView))
      runState.textContent=scenario.workerMode?(scenario.workerReady?"Läuft · Worker":"Worker startet"):"Läuft · Kompatibel";
    if(selected){
      const flow=scenario.edgeActivity?.(selected.id,selectedOffsetM);
      updateCapacityDetails(flow);
      if(flow&&$("detail-flow"))$("detail-flow").textContent=window.StauDashboard?.describeFlow(flow)??"—";
      const modelSpeed=flow?.sectionSpeedKmh??scenario.speed(selected.id);
      if(modelSpeed!==null&&scenario.reachable(selected.id))
        $("detail-speed").textContent=Math.round(modelSpeed)+" km/h · berechnet";
    }
  }
  function pauseSimulation(){
    scenario.pauseWorker?.();
    if(timer!==null)clearInterval(timer);
    cancelSlice();
    timer=null;simRunning=false;
    $("sim-toggle").textContent="▶ Simulation starten";
    $("sim-toggle").classList.remove("running");
    window.StauDashboard?.setRunning(false);
  }
  function cancelSlice(){
    if(sliceTimer!==null)clearTimeout(sliceTimer);
    sliceTimer=null;
    if(sliceRemaining>0){
      sliceRemaining=0;needsModelRefresh=true;snapshotDirty=true;
      requestPresentation();
    }
  }
  function runSlice(){
    sliceTimer=null;
    if(!simRunning||!sliceRemaining||document.hidden||pointers.size)return;
    if(presentationTimer!==null||needsModelRefresh){
      requestPresentation();sliceTimer=setTimeout(runSlice,64);return;
    }
    if(Date.now()<interactionUntil){
      sliceTimer=setTimeout(runSlice,Math.max(16,interactionUntil-Date.now()));
      return;
    }
    try{
      // Yield to touch, drawing and browser painting between short physics
      // tasks. A slow phone never accumulates overlapping minute batches.
      if(pendingWarmStart){
        pendingWarmStart=false;scenario.warmStart?.();invalidateSnapshot();
        sliceTimer=setTimeout(runSlice,64);return;
      }
      // A single full-network step can take >100 ms. Never stack several
      // synchronous steps in one callback; give input/paint a duty-cycle gap.
      const started=now();
      scenario.step(5,sliceRemaining===1);sliceRemaining--;
      const elapsed=now()-started;
      if(sliceRemaining>0)
        sliceTimer=setTimeout(runSlice,Math.min(150,Math.max(24,Math.ceil(elapsed*(mobileView?.65:.25)))));
      else invalidateSnapshot();
    }catch(error){
      sliceRemaining=0;
      pauseSimulation();
      $("map-status").textContent="Simulation angehalten: "+error.message;
      console.error(error);
    }
  }
  function resumeSlice(){
    if(simRunning&&sliceRemaining&&sliceTimer===null&&!document.hidden&&!pointers.size)
      sliceTimer=setTimeout(runSlice,Math.max(16,interactionUntil-Date.now()));
  }
  function tick(){
    if(!simRunning||sliceRemaining||document.hidden||pointers.size||presentationTimer!==null||needsModelRefresh)return;
    sliceRemaining=12;resumeSlice();
  }
  function startSimulation(){
    if(simRunning||workerFailure)return;
    // Old simulator initialized the entire motorway with cars already
    // driving at the selected date/hour; these are not additional sources.
    pendingWarmStart=true;
    simRunning=true;
    $("sim-toggle").textContent="Ⅱ Simulation anhalten";
    $("sim-toggle").classList.add("running");
    window.StauDashboard?.setRunning(true);
    if(scenario.workerMode){scenario.startWorker();return;}
    tick();
    if(simRunning)timer=setInterval(tick,1000);
  }
  $("sim-toggle").addEventListener("click",()=>{
    if(simRunning)pauseSimulation();else startSimulation();
  });
  if($("random-events")){
    const configure=()=>scenario.configureRandomEvents?.({frequency:$("random-rate").value,
      severity:$("random-severity").value,weather:$("random-weather").checked});
    $("random-events").addEventListener("change",configure);
    configure();
  }
  if($("truck-exit")){
    const rules=[],select=$("truck-exit");
    const names=data.roads.filter(r=>r[1]==="ramp"&&/\bAS\b.*· Abfahrt/.test(r[5])&&scenario.hasEdge(r[0]))
      .map(r=>r[5].split(" · ")[0].trim());
    for(const name of [...new Set(names)].sort((a,b)=>a.localeCompare(b,"de",{numeric:true})))
      select.append(Object.assign(document.createElement("option"),{value:name,textContent:name}));
    const refresh=()=>{
      scenario.setTruckWindows(rules.map(({name,start,end})=>({name,start,end})));
      $("truck-list").replaceChildren(...rules.map((r,i)=>{
        const button=document.createElement("button");
        button.type="button";
        button.textContent=r.name+" · "+r.label+" entfernen";
        button.onclick=()=>{rules.splice(i,1);refresh();};
        return button;
      }));
      invalidateSnapshot();
    };
    $("truck-add").onclick=()=>{
      const a=$("truck-start"),b=$("truck-end");
      if(!select.value||!a.value||!b.value)return;
      rules.push({name:select.value,start:a.valueAsNumber/3600000,end:b.valueAsNumber/3600000,
        label:a.value===b.value?"ganztägig":a.value+"–"+b.value});
      refresh();
    };
  }
  $("sim-weather")?.addEventListener("change",event=>{
    scenario.setWeather(event.target.value);
    invalidateSnapshot();
  });
  $("sim-demand").addEventListener("input",event=>{
    const pct=Number(event.target.value);
    scenario.setDemandPercent(pct);
    $("sim-demand-value").textContent=pct+" %";
  });
  $("sim-reset").addEventListener("click",()=>{
    pauseSimulation();scenario.reset(false);displayStats();eventEditor?.renderList();invalidateSnapshot();
  });
  $("reset-events").addEventListener("click",()=>{
    pauseSimulation();scenario.reset(true);close();eventEditor?.afterReset();displayStats();invalidateSnapshot();
  });
  function focusRoad(id,at=0){
    const road=segments.find(s=>s.id===id);
    if(!road)return;
    center=road.points[Math.floor(road.points.length/2)];
    zoom=Math.max(zoom,11);
    open(road,Math.min(road.meters-.001,at));
    requestDraw();
  }
  if(typeof window.createOfflineEventEditor==="function"){
    eventEditor=window.createOfflineEventEditor({
      scenario,redraw:invalidateSnapshot,pause:pauseSimulation,start:startSimulation,closeDrawer:close,
      notify:text=>{ $("map-status").textContent=text; },
      focusRoad,roadLabel:id=>{const road=jamRoadInfo(id);return [road.ref,road.name||road.location].filter(Boolean).join(" · ");}
    });
  }else{
    // Compatibility when opening a partial outdated preview without editor.
    for(const button of document.querySelectorAll("[data-event]")){
      button.addEventListener("click",()=>{
        if(!selected)return;
        try{
          const activeFlow=scenario.reachable(selected.id);
          scenario.setMode(selected.id,button.dataset.event);
          close();invalidateSnapshot();
          if(button.dataset.event!=="none"&&activeFlow)startSimulation();
          else if(button.dataset.event!=="none"&&!activeFlow)
            $("map-status").textContent=
              "Sperrung markiert · auf diesem Teilnetz fehlt noch aktiver Modellzufluss";
        }catch(error){
          $("map-status").textContent="Ereignisfehler: "+error.message;
        }
      });
    }
  }
  // Mobile browsers may briefly background the SPCK preview when panels
  // open. Suspend its timer, not the USER'S requested running state.
  // Resume on visibility without clearing event or vehicle inventories.
  function suspendTimer(){
    scenario.pauseWorker?.();
    if(timer!==null)clearInterval(timer);
    timer=null;
    cancelSlice();
    if(presentationTimer!==null)clearTimeout(presentationTimer);
    presentationTimer=null;
    if(request!==null)cancelAnimationFrame(request);
    request=null;
  }
  function resumeTimer(){
    if(document.hidden)return;
    resize();invalidateSnapshot();
    if(!simRunning||timer!==null||workerFailure)return;
    if(scenario.workerMode){scenario.startWorker();return;}
    timer=setInterval(tick,1000);
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden)suspendTimer();else resumeTimer();
  });
  window.addEventListener("pagehide",suspendTimer);
  window.addEventListener("pageshow",resumeTimer);
  displayStats();
  invalidateSnapshot();
  signedStatus();
  // Page scroll is also user interaction, not just canvas dragging.
  window.addEventListener("scroll",()=>{
    interactionUntil=Date.now()+180;
    if(sliceTimer!==null){clearTimeout(sliceTimer);sliceTimer=null;resumeSlice();}
  },{passive:true});
  if(typeof IntersectionObserver==="function"){
    new IntersectionObserver(entries=>{
      mapVisible=entries.some(entry=>entry.isIntersecting);
      if(mapVisible)requestDraw();
    }).observe(root);
  }
  if(typeof ResizeObserver==="function")new ResizeObserver(resize).observe(root);
  window.addEventListener("resize",resize);
  resize();
  setTimeout(resize,120);
}
window.startLegacyCanvas=startLegacyCanvas;
})();
