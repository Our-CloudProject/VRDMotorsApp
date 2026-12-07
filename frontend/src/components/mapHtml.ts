// Leaflet map rendered in a WebView (native) or iframe (web). Esri World Imagery (free, attribution
// required, no offline tile caching) with automatic OpenStreetMap fallback when satellite tiles fail.
export const mapHtml = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#m{margin:0;height:100%;width:100%;background:#dfe6dc}
.trk{border-radius:50%;border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;box-sizing:border-box}
.trk.sel{box-shadow:0 0 0 4px #FFEB3B,0 2px 6px rgba(0,0,0,.45)}
.lbl{background:#fff;padding:1px 6px;border-radius:6px;font:600 11px sans-serif;white-space:nowrap}
.lowzoom .lbl{display:none}
</style></head><body><div id="m"></div><script>
var MAPID=null;
function send(o){o.__vrd=1;o.mapId=MAPID;var s=JSON.stringify(o);if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(s);else if(window.parent)window.parent.postMessage(s,'*');}
var map=L.map('m',{zoomControl:true}).setView([18.4415,74.1838],17);
var sat=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:20,maxNativeZoom:18,attribution:'Imagery &copy; Esri, Maxar, Earthstar Geographics'});
var osm=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:20,maxNativeZoom:19,attribution:'&copy; OpenStreetMap contributors'});
var errs=0,cur=null,lastLayer=null,lastFit=null;
function setLayer(l){if(l===cur)return;cur=l;if(l==='street'){map.removeLayer(sat);osm.addTo(map);}else{map.removeLayer(osm);sat.addTo(map);}}
sat.on('tileerror',function(){errs++;if(errs>6&&cur==='satellite'){setLayer('street');send({type:'layer_fallback'});}});
setLayer('satellite');
var g={plots:L.layerGroup().addTo(map),cov:L.layerGroup().addTo(map),path:L.layerGroup().addTo(map),trk:L.layerGroup().addTo(map),draft:L.layerGroup().addTo(map),pb:L.layerGroup().addTo(map)};
var COL={working:'#4CAF50',idle:'#F57C00',parked:'#F57C00',charging:'#1976D2',critical:'#D32F2F',offline:'#757575',unknown:'#757575'};
function icon(c,h,sel,sz){return L.divIcon({className:'',iconSize:[sz,sz],iconAnchor:[sz/2,sz/2],html:'<div class="trk'+(sel?' sel':'')+'" style="width:'+sz+'px;height:'+sz+'px;background:'+c+'"><svg width="20" height="20" viewBox="0 0 24 24" style="transform:rotate('+(h||0)+'deg)"><path d="M12 0 L15 3 L9 3 Z" fill="#fff"/><rect x="8.5" y="3" width="7" height="15" rx="2" fill="#fff"/><rect x="5" y="3.5" width="3" height="5" rx="1" fill="#fff"/><rect x="16" y="3.5" width="3" height="5" rx="1" fill="#fff"/><rect x="3" y="12" width="5" height="9" rx="1.5" fill="#fff"/><rect x="16" y="12" width="5" height="9" rx="1.5" fill="#fff"/></svg></div>'});}
function lz(){document.body.classList.toggle('lowzoom',map.getZoom()<18);}map.on('zoomend',lz);lz();
map.on('click',function(e){send({type:'click',lat:e.latlng.lat,lng:e.latlng.lng});});
window.__update=function(d){try{
 MAPID=d.mapId||MAPID;
 if(d.layer&&d.layer!==lastLayer){lastLayer=d.layer;errs=0;setLayer(d.layer);}
 for(var k in g)g[k].clearLayers();
 var b=[];
 (d.plots||[]).forEach(function(p){var pl=L.polygon(p.coords,{color:p.color||'#FFEB3B',weight:3,fillOpacity:0.1}).addTo(g.plots);pl.bindTooltip(p.name);pl.on('click',function(){send({type:'plot',id:p.id})});if(d.fit==='all'||d.fit==='plots')b=b.concat(p.coords);});
 (d.coverage||[]).forEach(function(c){L.polygon(c,{weight:0,fillColor:'#69F0AE',fillOpacity:0.45}).addTo(g.cov);});
 (d.segments||[]).forEach(function(s){L.polyline(s.coords,{color:s.working?'#00E676':'#FFB300',weight:s.working?4:3,dashArray:s.working?null:'6 6'}).addTo(g.path);if(d.fit==='path')b=b.concat(s.coords);});
 if(d.start)L.circleMarker(d.start,{radius:8,color:'#fff',fillColor:'#2E7D32',fillOpacity:1,weight:2}).bindTooltip('Start').addTo(g.pb);
 if(d.end)L.circleMarker(d.end,{radius:8,color:'#fff',fillColor:'#D32F2F',fillOpacity:1,weight:2}).bindTooltip('End').addTo(g.pb);
 if(d.marker)L.marker([d.marker.lat,d.marker.lng],{icon:icon('#1B5E20',d.marker.h,true,28)}).addTo(g.pb);
 (d.tractors||[]).forEach(function(t){if(t.lat==null)return;var m=L.marker([t.lat,t.lng],{icon:icon(COL[t.status]||'#757575',t.heading,t.selected,34)}).addTo(g.trk);m.bindTooltip(t.name,{permanent:true,direction:t.status==='charging'?'bottom':'top',offset:[0,t.status==='charging'?18:-18],className:'lbl'});m.on('click',function(){send({type:'tractor',id:t.id})});if(d.fit==='all'||d.fit==='tractors')b.push([t.lat,t.lng]);});
 if(d.draft&&d.draft.length){L.polyline(d.draft.concat(d.draft.length>2?[d.draft[0]]:[]),{color:'#00E5FF',weight:3}).addTo(g.draft);d.draft.forEach(function(p){L.circleMarker(p,{radius:6,color:'#fff',weight:2,fillColor:'#00B8D4',fillOpacity:1}).addTo(g.draft);});}
 if(d.me)L.circleMarker(d.me,{radius:8,color:'#fff',fillColor:'#1976D2',fillOpacity:1,weight:3}).bindTooltip('You').addTo(g.draft);
 if(d.fitKey&&d.fitKey!==lastFit){lastFit=d.fitKey;if(d.focus){map.setView(d.focus,19);}else if(b.length){map.fitBounds(L.latLngBounds(b).pad(0.15),{maxZoom:18});}}
}catch(e){send({type:'error',message:String(e)});}};
send({type:'ready'});
</script></body></html>`;

export type MapData = {
  tractors?: { id: string; name: string; lat: number; lng: number; heading?: number | null; status: string; selected?: boolean }[];
  plots?: { id: string; name: string; coords: number[][]; color?: string }[];
  segments?: { coords: number[][]; working: boolean }[];
  coverage?: number[][][];
  start?: number[] | null;
  end?: number[] | null;
  marker?: { lat: number; lng: number; h?: number | null } | null;
  draft?: number[][];
  me?: number[] | null;
  layer?: "satellite" | "street";
  fit?: "all" | "plots" | "tractors" | "path";
  fitKey?: string;
  focus?: number[] | null;
};

export type MapEvent = { type: string; lat?: number; lng?: number; id?: string; message?: string };
export type MapProps = { data: MapData; onEvent?: (e: MapEvent) => void; style?: any; testID?: string };
