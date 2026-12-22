"use client";
import { PRIORITY_BANDS, PRIORITY_LEGEND } from "../../lib/priority-visuals";
import {PRIMARY_SCENARIOS, SCENARIO_WEIGHTS, SCENARIOS, coverageReason, CITY_INCOME, INCOME_COMPARABILITY, INCOME_MEANING, cityLabel, type Scenario} from "../../lib/priority-model";
import { neighbourhoodLabel } from "../../lib/district-labels";
import { buildCellLabels } from "../../lib/cell-labels";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type City = "Amsterdam" | "Brussels";

type ViewMode = "neighbourhoods" | "cells";
type MapFocus = "all" | "top" | "unranked";
type MovementFilter = "all" | "up" | "down" | "shortlist" | "unranked";
type AgeOverlay = Record<string, [number | null, number | null]>;
type GroupData = Record<string, {population:number|null;children:number|null;older:number|null;soloShare:number|null;soloCount:number|null;bornAbroadShare:number|null;bornAbroad:number|null}>;
type Point = {lat:number;lng:number};
type VoicePriority = "heat" | "green" | "income" | "access" | "other" | "";
type VoiceNote = Point & {id:string;city:City;area:string;areaId?:string;need:string;priority?:VoicePriority};
const VOICE_PRIORITIES: {value:VoicePriority; label:string; index?:number; scenario?:Scenario}[] = [
  {value:"",label:"No preference stated"},
  {value:"heat",label:"Hottest areas",index:0,scenario:"priority_heat_led"},
  {value:"green",label:"Areas with least green space",index:1,scenario:"priority_nature_deficit_led"},
  {value:"income",label:"Areas with lower incomes",index:2,scenario:"priority_income_led"},
  {value:"access",label:"People without access to cooling"},
  {value:"other",label:"Another priority not in the model"},
];
const NEED_COVERAGE: Record<string,string> = {
  "Trees near a playground":"Green deficit is an area-level proxy. The model does not measure playground trees or shade at this point.",
  "Shade at a market":"Not directly measured: market shade, opening hours and exposure of visitors or workers.",
  "Shade at a bus stop":"Not directly measured: shade at stops or time spent waiting.",
  "Cool public indoor space":"Not measured: availability, opening hours or accessibility of cool indoor spaces.",
  "Drinking water":"Not measured: access to public drinking water.",
  "Other public shade":"Not directly measured: shade at the specific place or time of day.",
};
const VOICE_NEEDS = ["Trees near a playground","Shade at a market","Shade at a bus stop","Cool public indoor space","Drinking water","Other public shade"];
const VOICE_KEY = "ssl-stanford-community-demo-v1";
function downloadText(name:string, body:string, type="text/plain") {
  const url=URL.createObjectURL(new Blob([body],{type})); const a=document.createElement("a"); a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function escapeHtml(value:unknown) { return String(value ?? "").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[x] ?? x)); }
type IncomeCoverage = Record<string, { residents: number | null; considered: number | null }>;
const nfmt = new Intl.NumberFormat("en");
const pct = (n: number) => `${n.toFixed(1)}%`;
const optionalData = <T,>(name: string): Promise<T | null> => fetch(`/data/${name}`).then(r => r.ok ? (r.json() as Promise<T>) : null).catch(() => null);
function quartileEdge(values: (number | null | undefined)[], high = false) {
  const valid = values.filter((x): x is number => x != null && Number.isFinite(x)).sort((a,b) => high ? b - a : a - b);
  return valid.length ? valid[Math.ceil(valid.length / 4) - 1] : null;
}

const MOVEMENT_FILTERS: ReadonlyArray<{value: MovementFilter; title: string}> = [
  {value: "all", title: "All areas"},
  {value: "up", title: "Move up"},
  {value: "down", title: "Move down"},
  {value: "shortlist", title: "Leaves top 20%"},
  {value: "unranked", title: "Not ranked"},
];

type Feature = { properties: Record<string, string | number | null> };
type Collection = { features: Feature[] };
type NeighbourhoodRow = {
  id: string;
  city: City;
  neighbourhood_code: string;
  neighbourhood_name: string;
  intersecting_eligible_cells: number;
  eligible_overlap_area_m2: number;
  official_area_m2: number;
  eligible_coverage_pct: number;
  thermal_coverage_pct: number;
  ranking_eligible: boolean;
  data_quality: string;
  summer_lst_median_c: number | null;
  cooling_green_pct: number | null;
  income_status?: string;
  model_status?: string;
  green_coverage_status?: string;
  score_surface_temperature: number;
  score_green_deficit: number;
  score_income_deprivation: number;
  income: number | null;
  incomeEur?: number | null;
  income_median_disposable_eur?: number | null;
  income_median_equivalised_after_tax_eur?: number | null;
  land_cover_coverage_pct?: number;
  
  income_scenario_coverage_pct?: number;
} & Record<Scenario, number | null>;
type NeighbourhoodCollection = { method: string; rows: NeighbourhoodRow[] };
type Summary = {
  id: string;
  code: string;
  name: string;
  cells: number;
  area: number;
  coverage: number;
  thermalCoverage: number;
  rankingEligible: boolean;
  quality: string;
  priority: number;
  surface: number;
  green: number;
  lowIncome: number;
  income: number | null;
  incomeEur: number | null;
  lst: number | null;
  publicGreen: number | null;
};

const CITIES: City[] = ["Brussels", "Amsterdam"];


function formatScore(v: number | null | undefined) { return v == null || !Number.isFinite(v) ? "—" : v.toFixed(0); }
function summarise(rows: NeighbourhoodRow[], scenario: Scenario): Summary[] {
  return rows.map((r) => ({
    id: r.id,
    code: r.neighbourhood_code,
    name: neighbourhoodLabel(r),
    cells: r.intersecting_eligible_cells ?? 0,
    area: r.official_area_m2,
    coverage: r.land_cover_coverage_pct ?? r.eligible_coverage_pct,
    thermalCoverage: r.thermal_coverage_pct,
    rankingEligible: r.ranking_eligible && r[scenario] != null,
    quality: coverageReason(r),
    priority: r[scenario] ?? NaN,
    surface: r.score_surface_temperature,
    green: r.score_green_deficit,
    lowIncome: r.score_income_deprivation,
    income: r.score_income_deprivation ?? null,
    incomeEur: r.income_median_disposable_eur ?? r.income_median_equivalised_after_tax_eur ?? null,
    lst: r.summer_lst_median_c,
    publicGreen: r.cooling_green_pct,
  }));
}
function rankMap<T extends { id: string; priority: number }>(rows: T[]) {
  const sorted = rows.filter(r => Number.isFinite(r.priority)).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  const out = new Map<string, number>();
  let rank = 0,
    last: number | undefined;
  sorted.forEach((row, i) => {
    if (last === undefined || Math.abs(row.priority - last) > 0.000001) rank = i + 1;
    out.set(row.id, rank);
    last = row.priority;
  });
  return out;
}
function sharedDeltas(a: Array<{id: string; priority: number}>, b: Array<{id: string; priority: number}>) {
  const validA = a.filter(r => Number.isFinite(r.priority));
  const validB = b.filter(r => Number.isFinite(r.priority));
  const idsA = new Set(validA.map(r => r.id)), idsB = new Set(validB.map(r => r.id));
  const left = rankMap(validA.filter(r => idsB.has(r.id)));
  const right = rankMap(validB.filter(r => idsA.has(r.id)));
  return new Map([...left].map(([id, rank]) => [id, right.get(id)! - rank]));
}
function ColumnHelp({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="column-help">
      <span>{label}</span>
      <button
        type="button"
        aria-label={`Explain ${label}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onBlur={() => setOpen(false)}
      >
        ?
      </button>
      <span className={`column-tip ${open ? "open" : ""}`} role="tooltip">
        {children}
      </span>
    </span>
  );
}

const WEIGHTS: Partial<Record<Scenario, number[]>> = SCENARIO_WEIGHTS;
function movementReason(row: {surface: number; green: number; income?: number | null; lowIncome?: number}, current: Scenario, previous: Scenario) {
 if(row.income == null || !Number.isFinite(row.surface)) return 'No complete three-indicator score';
 if(current === previous) return 'Reference selection';
 if(!WEIGHTS[current] || !WEIGHTS[previous]) return 'Changed under the four-scenario median';
 const values=[row.surface,row.green,row.income], labels=['surface temperature','green deficit','lower median income'];
 const effects=values.map((v,i)=>v*(WEIGHTS[current]![i]-WEIGHTS[previous]![i]));
 const index=effects.map(Math.abs).indexOf(Math.max(...effects.map(Math.abs)));
 return labels[index]+(effects[index]>=0?' received more influence':' received less influence');
}

function RankingMap({
  city,
  scenario,
  view,
  selected,
  onSelect,
  cellLabels, pins, draftPoint, lensIds, focus, enteredIds, leftIds,
}: {
  city: City;
  scenario: Scenario;
  view: ViewMode;
  selected: string;
  onSelect: (id: string, point?:Point) => void;
  cellLabels: Map<string, string>;
  pins: VoiceNote[];
  lensIds: string[] | null;
  focus: MapFocus;
  enteredIds: string[];
  leftIds: string[];
  draftPoint: Point | null;
}) {
  const [html, setHtml] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const stateRef = useRef({selected,pins,draftPoint,lensIds,focus,enteredIds,leftIds});
  stateRef.current={selected,pins,draftPoint,lensIds,focus,enteredIds,leftIds};
  const syncMap=()=>frame.current?.contentWindow?.postMessage({type:"ranking-state",...stateRef.current},"*");
  useEffect(syncMap,[selected,pins,draftPoint,lensIds,focus,enteredIds,leftIds]);
  useEffect(() => {
    const source =
      view === "neighbourhoods"
        ? "/data/neighbourhood_priority.geojson"
        : "/data/grid_priority.geojson";
    setHtml(
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/vendor/leaflet/leaflet.css"><script src="/vendor/leaflet/leaflet.js"></script><style>html,body,#map{height:100%;margin:0}.leaflet-container{background:#dbe3df;font:13px Arial}.leaflet-popup-content-wrapper,.leaflet-popup-tip{border-radius:0}</style></head><body><div id="map"></div><script>const bands=${JSON.stringify(PRIORITY_BANDS)};const cellLabels=${JSON.stringify(Object.fromEntries(cellLabels))};const city=${JSON.stringify(city)},field=${JSON.stringify(scenario)},view=${JSON.stringify(view)};let selected=${JSON.stringify(selected)},lens=null,focus="all",entered=new Set(),left=new Set();const map=L.map('map',{zoomSnap:.25});let legendNode;const legend=L.control({position:'bottomright'});legend.onAdd=()=>{const d=L.DomUtil.create('div');legendNode=d;d.innerHTML=${JSON.stringify(PRIORITY_LEGEND)};return d};legend.addTo(map);L.control.scale({imperial:false}).addTo(map);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19,opacity:.55}).addTo(map);fetch('${source}').then(r=>r.json()).then(data=>{const layer=L.geoJSON(data,{filter:f=>f.properties.city===city,style:f=>{const p=f.properties,v=p[field],id=view==='neighbourhoods'?p.id:p.grid_id,c=v==null?'#777777':(bands.find(b=>v<b.max)||bands[bands.length-1]).colour;const dim=lens&&!lens.has(id),isNew=focus==='top'&&entered.has(id),isLeft=focus==='top'&&left.has(id);return{fillColor:focus!=='all'&&dim?'#e7e5df':focus==='unranked'?'#777777':c,fillOpacity:dim?(focus==='all'?(id===selected?.45:.13):.22):focus==='unranked'?.83:v==null?.4:.92,color:id===selected?'#111':isLeft?'#a51b2c':isNew?'#176443':dim?'rgba(75,75,75,.25)':'rgba(30,30,30,.55)',weight:id===selected?4:isLeft||isNew?3:view==='neighbourhoods'?1.1:.45,dashArray:isLeft?'5 4':p.ranking_eligible===false?'5 4':null}},onEachFeature:(f,l)=>{const p=f.properties,id=view==='neighbourhoods'?p.id:p.grid_id,name=cellLabels[id]||p.neighbourhood_name||'Boundary cell';l.bindTooltip(name,{permanent:id===selected,direction:'top',sticky:id!==selected});l.on('click',e=>parent.postMessage({type:'ranking-select',id,point:{lat:e.latlng.lat,lng:e.latlng.lng}},'*'))}}).addTo(map);const markers=L.layerGroup().addTo(map);function update(s){selected=s.selected;lens=Array.isArray(s.lensIds)?new Set(s.lensIds):null;focus=s.focus||"all";entered=new Set(s.enteredIds||[]);left=new Set(s.leftIds||[]);if(legendNode){legendNode.innerHTML=focus==='top'?'<div style="background:white;padding:8px;line-height:1.55;border:1px solid #999"><b>First 20 ranks</b><br>Colour: shortlisted<br><span style="color:#176443">Green outline: enters</span><br><span style="color:#a51b2c">Dashed red: leaves</span></div>':focus==='unranked'?'<div style="background:white;padding:8px;line-height:1.55;border:1px solid #999"><b>Who is invisible?</b><br>Dark grey: no rank<br>Muted: ranked areas</div>':${JSON.stringify(PRIORITY_LEGEND)}};layer.setStyle(layer.options.style);layer.eachLayer(l=>{const p=l.feature.properties,id=view==='neighbourhoods'?p.id:p.grid_id; l.unbindTooltip(); l.bindTooltip(cellLabels[id]||p.neighbourhood_name||'Boundary cell',{permanent:id===selected,direction:'top',sticky:id!==selected})});markers.clearLayers();for(const n of(s.pins||[])){if(n.city!==city)continue;const m=L.circleMarker([n.lat,n.lng],{radius:6,color:'#14247b',fillColor:'#ffffff',fillOpacity:1,weight:2}).addTo(markers);const label=document.createElement('span');label.textContent='Pilot: '+n.need;m.bindTooltip(label)}if(s.draftPoint){L.circleMarker([s.draftPoint.lat,s.draftPoint.lng],{radius:7,color:'#14247b',fillColor:'#f5d774',fillOpacity:1,weight:2}).addTo(markers)}}window.addEventListener('message',e=>{if(e.source===parent&&e.data?.type==='ranking-state')update(e.data)});parent.postMessage({type:'ranking-ready'},'*');if(layer.getBounds().isValid()){const fit=()=>{map.invalidateSize({pan:false});map.fitBounds(layer.getBounds(),{padding:[20,20],animate:false})};requestAnimationFrame(fit);new ResizeObserver(fit).observe(document.getElementById('map'))}});</script></body></html>`,
    );
  }, [city, scenario, view, cellLabels]);
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if(event.source!==frame.current?.contentWindow)return;
      if(event.data?.type==="ranking-ready"){syncMap();return;}
      if (event.data?.type === "ranking-select") onSelect(String(event.data.id),event.data.point);
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [onSelect]);
  return <iframe ref={frame} className="ranking-map" title={`${city} ${view} map`} srcDoc={html} onLoad={syncMap} />;
}

export default function RankingExplorer() {
  const [data, setData] = useState<Collection | null>(null),
    [neighbourhoodData, setNeighbourhoodData] = useState<NeighbourhoodCollection | null>(null),
    [error, setError] = useState(""),
    [city, setCity] = useState<City>("Amsterdam"),
    [scenario, setScenario] = useState<Scenario>("priority_balanced"),
    [comparison, setComparison] = useState<Scenario>("priority_income_led"),
    [manualComparison, setManualComparison] = useState(false),
    [ages, setAges] = useState<AgeOverlay>({}),
    [groups, setGroups] = useState<GroupData>({}),
    [equityGroup, setEquityGroup] = useState("all"),
    [voiceOpen,setVoiceOpen]=useState(false),
    [mapFocus,setMapFocus]=useState<MapFocus>("all"),
    [voiceNotes,setVoiceNotes]=useState<VoiceNote[]>([]),
    [draftPoint,setDraftPoint]=useState<(Point & {areaId:string})|null>(null),
    [voicePriority,setVoicePriority]=useState<VoicePriority>(""),
    [activeVoice,setActiveVoice]=useState<string>(""),
    [need,setNeed]=useState(""),
    [voiceStatus,setVoiceStatus]=useState(""),
    [incomeCoverage, setIncomeCoverage] = useState<IncomeCoverage>({}),
    [movementFilter, setMovementFilter] = useState<MovementFilter>("all"),
    [view, setView] = useState<ViewMode>("neighbourhoods"),
    [showDetails, setShowDetails] = useState(false),
    [query, setQuery] = useState(""),
    [selected, setSelected] = useState("");
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('city');
    if (requested === 'Amsterdam' || requested === 'Brussels') setCity(requested);
    const params = new URLSearchParams(window.location.search);
    if (requested === 'Brussels' && params.get('area') === '800') {
      setSelected("Brussels:800.0");
      setMovementFilter("unranked");
    }
    if (params.get('scenario') === 'green') {
      setScenario("priority_nature_deficit_led");
      setComparison("priority_balanced");
    }
    try {const saved=JSON.parse(localStorage.getItem(VOICE_KEY)||"[]"); if(Array.isArray(saved))setVoiceNotes(saved.slice(0,200).filter(n=>n&&typeof n.id==="string"&&["Amsterdam","Brussels"].includes(n.city)&&Number.isFinite(n.lat)&&Number.isFinite(n.lng)&&VOICE_NEEDS.includes(n.need)));}catch{}
    void optionalData<GroupData>("ranking-equity-groups.json").then(value => {if(value)setGroups(value);});
    void optionalData<AgeOverlay>("ranking-age.json").then(value => { if (value) setAges(value); });
    void optionalData<IncomeCoverage>("ranking-income-coverage.json").then(value => { if (value) setIncomeCoverage(value); });
  }, []);
  useEffect(() => {
    Promise.all(["grid_priority.geojson", "neighbourhood_priority.json"].map(name => fetch(`/data/${name}`).then(r => { if (!r.ok) throw new Error(name); return r.json(); })))
      .then(([grid, neighbourhoods]: any[]) => {
        setData(grid as Collection);
        setNeighbourhoodData(neighbourhoods as NeighbourhoodCollection);
      })
      .catch(() => setError("The ranking data could not be loaded."));
  }, []);
  const cellLabels = useMemo(() => buildCellLabels(data?.features ?? []), [data]);
  const cityCells = useMemo(
    () =>
      data?.features.filter((f) => f.properties.city === city && Boolean(f.properties.eligible)) ??
      [],
    [data, city],
  );
  const cityNeighbourhoods = useMemo(
    () => neighbourhoodData?.rows.filter((r) => r.city === city) ?? [],
    [neighbourhoodData, city],
  );
  const currentSummaries = useMemo(
      () => summarise(cityNeighbourhoods, scenario),
      [cityNeighbourhoods, scenario],
    ),
    previousSummaries = useMemo(
      () => summarise(cityNeighbourhoods, comparison),
      [cityNeighbourhoods, comparison],
    );
  const summaryRanks = useMemo(
      () => rankMap(currentSummaries.filter((r) => r.rankingEligible)),
      [currentSummaries],
    ),
    previousSummaryRanks = useMemo(
      () => rankMap(previousSummaries.filter((r) => r.rankingEligible)),
      [previousSummaries],
    );
  const cellRanks = useMemo(
    () =>
      rankMap(
        cityCells.map((f) => ({
          id: String(f.properties.grid_id),
          priority: f.properties[scenario] == null ? NaN : Number(f.properties[scenario]),
        })),
      ),
    [cityCells, scenario],
  );
  const previousCellRanks = useMemo(
    () =>
      rankMap(
        cityCells.map((f) => ({
          id: String(f.properties.grid_id),
          priority: f.properties[comparison] == null ? NaN : Number(f.properties[comparison]),
        })),
      ),
    [cityCells, comparison],
  );
  const neighbourhoodMovement = useMemo(() => sharedDeltas(
    currentSummaries.filter(r => r.rankingEligible), previousSummaries.filter(r => r.rankingEligible)
  ), [currentSummaries, previousSummaries]);
  const cellMovement = useMemo(() => sharedDeltas(
    cityCells.map(f => ({id: String(f.properties.grid_id), priority: f.properties[scenario] == null ? NaN : Number(f.properties[scenario])})),
    cityCells.map(f => ({id: String(f.properties.grid_id), priority: f.properties[comparison] == null ? NaN : Number(f.properties[comparison])}))
  ), [cityCells, scenario, comparison]);
  const q = query.trim().toLowerCase();
  const neighbourhoodRows = useMemo(
    () =>
      [...currentSummaries]
        .sort(
          (a, b) =>
            Number(b.rankingEligible) - Number(a.rankingEligible) || b.priority - a.priority,
        )
        .filter((r) => !q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q)),
    [currentSummaries, q],
  );
  const cellRows = useMemo(
    () =>
      cityCells.filter(f => f.properties[scenario] != null)
        .sort((a, b) => Number(b.properties[scenario]) - Number(a.properties[scenario]))
        .filter(
          (f) =>
            !q ||
            String(f.properties.neighbourhood_name || "")
              .toLowerCase()
              .includes(q) ||
            String(f.properties.grid_id).toLowerCase().includes(q) ||
            (cellLabels.get(String(f.properties.grid_id)) ?? "").toLowerCase().includes(q),
        ),
    [cityCells, scenario, q, cellLabels],
  );
  const chooseScenario = (next: Scenario) => {
    if (!manualComparison && next !== scenario) setComparison(next === "priority_balanced" ? scenario : "priority_balanced");
    setScenario(next);
  };
  const shared = currentSummaries.filter(row => neighbourhoodMovement.has(row.id));
  const childLabel = city === "Brussels" ? "Children under 3" : "Children aged 0–14";
  const childCut = quartileEdge(shared.map(r => ages[r.id]?.[0]), true);
  const olderCut = quartileEdge(shared.map(r => ages[r.id]?.[1]), true);
  const incomeCut = quartileEdge(shared.map(r => r.incomeEur));
  const soloCut=quartileEdge(shared.map(r=>groups[r.id]?.soloShare),true);
  const foreignCut=quartileEdge(shared.map(r=>groups[r.id]?.bornAbroadShare),true);
  const groupLabels=["Lower median income",childLabel,"Age 65+","One-person households","Born abroad"];
  const groupKeys=["income","children","older","solo","foreign"];
  const signals = (r: Summary) => {
    const [children, older] = ages[r.id] ?? [];
    const g=groups[r.id]; const solo=g?.soloShare; const foreign=g?.bornAbroadShare;
    return [
      {label: "Lower median income", detail: r.incomeEur == null ? null : `€${nfmt.format(Math.round(r.incomeEur))}`, flagged: r.incomeEur != null && incomeCut != null && r.incomeEur <= incomeCut},
      {label: childLabel, detail: children == null ? null : pct(children), flagged: children != null && childCut != null && children >= childCut},
      {label: "Age 65+", detail: older == null ? null : pct(older), flagged: older != null && olderCut != null && older >= olderCut},
      {label:"One-person households",detail:solo==null?null:pct(solo),flagged:solo!=null&&soloCut!=null&&solo>=soloCut},
      {label:"Born abroad",detail:foreign==null?null:pct(foreign),flagged:foreign!=null&&foreignCut!=null&&foreign>=foreignCut},
    ];
  };
  const shortlistCut = Math.ceil(shared.length * 0.2);
  const leftShortlist = new Set(shared.filter(r => {
    const before = previousSummaryRanks.get(r.id);
    const after = summaryRanks.get(r.id);
    return before != null && after != null && before <= shortlistCut && after > shortlistCut;
  }).map(r => r.id));
  const movers = shared.filter(r => (neighbourhoodMovement.get(r.id) ?? 0) < 0);
  const left = shared.filter(r => leftShortlist.has(r.id));
  const topIds = new Set([...summaryRanks].filter(([,rank])=>rank<=20).map(([id])=>id));
  const referenceTop = new Set([...previousSummaryRanks].filter(([,rank])=>rank<=20).map(([id])=>id));
  const topEntered=[...topIds].filter(id=>!referenceTop.has(id));
  const topLeft=[...referenceTop].filter(id=>!topIds.has(id));
  const unrankedIds=currentSummaries.filter(r=>!r.rankingEligible).map(r=>r.id);
  const topLeftRows=currentSummaries.filter(r=>topLeft.includes(r.id));
  const unrankedPop=city==="Brussels"&&unrankedIds.length===29?19023:unrankedIds.length&&unrankedIds.every(id=>groups[id]?.population!=null)?unrankedIds.reduce((sum,id)=>sum+(groups[id].population??0),0):null;
  const chooseMapFocus=(next:MapFocus)=>{
    setMapFocus(next);setEquityGroup("all");setQuery("");setShowDetails(false);setView("neighbourhoods");setMovementFilter(next==="unranked"?"unranked":"all");
  };

  const groupCount=(r:Summary,i:number)=>{const g=groups[r.id];return i===1?g?.children:i===2?g?.older:i===3?g?.soloCount:i===4?g?.bornAbroad:null;};
  const flagCounts = groupKeys.map((_,i) => {
    const falling=movers.filter(r=>signals(r)[i].flagged), leaving=left.filter(r=>signals(r)[i].flagged);
    const counts=falling.map(r=>groupCount(r,i));
    const sum=counts.length && counts.every(v=>v!=null) ? counts.reduce<number>((a,v)=>a+(v??0),0) : null;
    return {falling:falling.length,leaving:leaving.length,available:shared.some(r=>signals(r)[i].detail!=null),population:sum};
  });
  const selectedGroupIndex=groupKeys.indexOf(equityGroup);
  const matchesGroup=(row:Summary)=>selectedGroupIndex<0||signals(row)[selectedGroupIndex].flagged;
  const selectedSummary = currentSummaries.find(r => r.id === selected);
  const selectedCoverage = city === "Brussels" && selectedSummary && !selectedSummary.rankingEligible
    ? incomeCoverage[selectedSummary.code] : undefined;
  const coverageGap = selectedCoverage?.residents != null && selectedCoverage.considered != null
    ? selectedCoverage.residents - selectedCoverage.considered : null;
  const onMapSelect=(id:string,point?:Point)=>{
    const row=currentSummaries.find(r=>r.id===id); if(!row)return;
    setSelected(id); setShowDetails(false); setQuery(""); if(!row.rankingEligible)setEquityGroup("all");
    if(mapFocus!=="unranked")setMovementFilter(row.rankingEligible?"all":"unranked");
    if(voiceOpen&&point&&Number.isFinite(point.lat)&&Number.isFinite(point.lng)){setDraftPoint({lat:+point.lat.toFixed(5),lng:+point.lng.toFixed(5),areaId:row.id});setActiveVoice("");setVoiceStatus("");}else if(voiceOpen){setDraftPoint(null);setActiveVoice("");}
    requestAnimationFrame(()=>{const panel=document.querySelector(".ranking-story-panel");panel?.scrollTo({top:0});const card=document.querySelector(".ranking-selected-area");if(!voiceOpen&&card&&card.getBoundingClientRect().top<0)card.scrollIntoView({block:"start"});});
  };
  const voiceCityNotes = voiceNotes.filter(n=>n.city===city);
  const resolveVoiceArea=(n:Pick<VoiceNote,"areaId"|"area">)=>currentSummaries.find(r=>n.areaId?r.id===n.areaId:r.name===n.area);
  const draftArea=draftPoint?currentSummaries.find(r=>r.id===draftPoint.areaId):undefined;
  const savedVoice=voiceCityNotes.find(n=>n.id===activeVoice);
  const voiceArea=draftArea||(savedVoice?resolveVoiceArea(savedVoice):selectedSummary);
  const voiceNeed=savedVoice&&!draftArea?savedVoice.need:need;
  const voicePreference=VOICE_PRIORITIES.find(p=>p.value===(draftArea?voicePriority:savedVoice?.priority||""));
  const voiceCurrentRank=voiceArea?summaryRanks.get(voiceArea.id):undefined;
  const voiceReferenceRank=voiceArea?previousSummaryRanks.get(voiceArea.id):undefined;
  const voiceCut=Math.ceil(summaryRanks.size*.2);
  const voiceOutcome=(rank:number|undefined)=>rank==null?"Not ranked":rank<=voiceCut?"Inside top 20%":"Outside top 20%";
  const preferenceScenario=voicePreference?.scenario ?? (scenario==="priority_nature_deficit_led"?"priority_income_led":scenario==="priority_income_led"?"priority_nature_deficit_led":comparison===scenario?"priority_income_led":comparison);
  const preferenceRanks=preferenceScenario?rankMap(summarise(cityNeighbourhoods,preferenceScenario).filter(r=>r.rankingEligible)):null;
  const preferenceRank=voiceArea?preferenceRanks?.get(voiceArea.id):undefined;
  const alternativeLabel=SCENARIOS[preferenceScenario].title;
  const compactCoverage:Record<string,string>={"Trees near a playground":"Playground shade is not measured.","Shade at a market":"Market shade is not measured.","Shade at a bus stop":"Bus stop shade is not measured.","Cool public indoor space":"Access to cool indoor spaces is not measured.","Drinking water":"Access to drinking water is not measured.","Other public shade":"Shade at this place is not measured."};
  const voicePopulation=voiceArea&&!voiceArea.rankingEligible?(city==="Brussels"?incomeCoverage[voiceArea.code]?.residents??groups[voiceArea.id]?.population:groups[voiceArea.id]?.population):null;
  const voiceRankPos=(rank:number,size:number)=>Math.max(0,Math.min(100,(rank-1)/Math.max(1,size-1)*100));
  const decisionExplanation=()=>scenario===comparison?"Choose two different policies to see the trade-off.":`${SCENARIOS[scenario].title} moves ${movers.length} neighbourhoods later than ${SCENARIOS[comparison].title.toLowerCase()}. ${left.length} leave the top 20% shortlist.${flagCounts[0].available&&flagCounts[0].leaving>0?` Of those, ${flagCounts[0].leaving} have lower median income.`:""}${flagCounts[1].available&&flagCounts[1].leaving>0?` ${flagCounts[1].leaving} have a high share of ${childLabel.toLowerCase()}.`:""}`;

  const voiceOutside=voiceCityNotes.filter(n=>{const r=resolveVoiceArea(n);const rank=r?summaryRanks.get(r.id):undefined;return rank!=null&&rank>voiceCut;}).length;
  const voiceMissing=voiceCityNotes.filter(n=>{const r=resolveVoiceArea(n);return r&&!summaryRanks.has(r.id);}).length;
  const voiceUnknown=voiceCityNotes.filter(n=>!resolveVoiceArea(n)).length;
  const saveVoice=()=>{
    if(!draftPoint||!draftArea||!need||voiceNotes.length>=200)return;
    const entry:VoiceNote={lat:draftPoint.lat,lng:draftPoint.lng,areaId:draftArea.id,id:crypto.randomUUID(),city,area:draftArea.name,need,priority:voicePriority};
    const updated=[...voiceNotes,entry];
    setVoiceNotes(updated);setActiveVoice(entry.id);try{localStorage.setItem(VOICE_KEY,JSON.stringify(updated));setVoiceStatus("Pilot entry saved on this browser.");}catch{setVoiceStatus("Saved in this session only (storage unavailable).");}
    setDraftPoint(null);
  };
  const printReceipt=()=>{
    const w=window.open("","_blank");if(!w)return;
    const weights=(s:Scenario)=>SCENARIO_WEIGHTS[s as keyof typeof SCENARIO_WEIGHTS]?.map(x=>Math.round(x*100)+"%").join(" / ")||"Equal thirds";
    const tr=(label:string,value:unknown)=>"<tr><th>"+escapeHtml(label)+"</th><td>"+escapeHtml(value)+"</td></tr>";
    const profile=flagCounts.map((f,i)=>tr(groupLabels[i],f.available?f.falling+" fall · "+f.leaving+" leave top 20%":"No data")).join("");
    const examples=left.slice(0,8).map(x=>escapeHtml(x.name)+" ("+previousSummaryRanks.get(x.id)+" → "+summaryRanks.get(x.id)+")").join("; ");
    w.document.write("<!doctype html><html><head><title>Decision Receipt</title><style>@page{size:A4;margin:13mm}body{font:12px Arial;color:#172274;max-width:760px;margin:auto}h1{font-size:30px;margin:6px 0}h2{font-size:15px;margin-top:16px;border-bottom:1px solid;padding-bottom:4px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:5px;border-bottom:1px solid #999;vertical-align:top}th{width:45%}p{line-height:1.35;white-space:pre-wrap}small{font-size:10px}</style></head><body><small>SPATIAL SENSITIVITY LAB · RESEARCH DEMONSTRATOR</small><h1>Decision Receipt</h1><p>"+escapeHtml(cityLabel(city))+" · "+escapeHtml(new Date().toISOString().slice(0,10))+"</p><table>"+tr("Reference",SCENARIOS[comparison].title+" · "+weights(comparison))+tr("Selected policy",SCENARIOS[scenario].title+" · "+weights(scenario))+tr("Weight order","Temperature / green deficit / lower income")+tr("Moves down / leaves shortlist",movers.length+" / "+left.length)+tr("Not ranked",currentSummaries.filter(r=>!r.rankingEligible).length+(city==="Brussels"?" areas · 19,023 recorded residents":" areas"))+"</table><h2>Distribution checks</h2><table>"+profile+"</table><p>Examples leaving shortlist: "+(examples||"None")+"</p><h2>What this choice prioritises</h2><p>"+escapeHtml(SCENARIOS[scenario].note)+"</p><p>"+escapeHtml(decisionExplanation())+"</p><p>First 20 ranks: "+topEntered.length+" enter, "+topLeft.length+" leave (ties included).</p><small>Area-level diagnostic; not measured individual benefit or a funding allocation. The top 20% shortlist is illustrative. Groups may overlap; demographic figures do not represent community preferences. Community Voice entries are local pilot data, not survey findings.</small></body></html>");w.document.close();w.focus();setTimeout(()=>w.print(),200);
  };
  const movementCounts: Record<MovementFilter, number> = {all: neighbourhoodRows.length, up: 0, down: 0, shortlist: 0, unranked: 0};
  for (const row of neighbourhoodRows) {
    if(!matchesGroup(row)){movementCounts.all--;continue;}
    const delta = neighbourhoodMovement.get(row.id);
    if (!row.rankingEligible) movementCounts.unranked++;
    else if (delta != null && delta > 0) movementCounts.up++;
    else if (delta != null && delta < 0) movementCounts.down++;
    if (leftShortlist.has(row.id)) movementCounts.shortlist++;
  }
  const storyRows = neighbourhoodRows.filter((row) => {
    if(mapFocus==="top")return topIds.has(row.id)||topLeft.includes(row.id);
    if(mapFocus==="unranked")return !row.rankingEligible;
    const delta = neighbourhoodMovement.get(row.id) ?? 0;
    return matchesGroup(row) && (movementFilter === "all" ||
      (movementFilter === "unranked" && !row.rankingEligible) ||
      (movementFilter === "up" && delta > 0) ||
      (movementFilter === "shortlist" && leftShortlist.has(row.id)) ||
      (movementFilter === "down" && delta < 0));
  });
  const count =
    view === "neighbourhoods"
      ? currentSummaries.filter((r) => r.rankingEligible).length
      : cellRanks.size;
  const excludedNeighbourhoodCount = currentSummaries.filter((r) => !r.rankingEligible).length;
  // City totals apply only to this specific frozen Brussels model.
  const showBrusselsCoverage = city === "Brussels" &&
    currentSummaries.length === 145 && excludedNeighbourhoodCount === 29 &&
    cityNeighbourhoods.filter(r => !r.ranking_eligible && r.model_status === "income_not_published").length === 27 &&
    cityNeighbourhoods.filter(r => !r.ranking_eligible && r.model_status === "unresolved_green_inventory").length === 2;
  const downloadCsv = () => {
    const head =
      view === "neighbourhoods"
        ? [
            "rank",
            "movement_vs_previous_logic",
            "movement_explanation",
            "neighbourhood_code",
            "neighbourhood",
            city === "Brussels" ? "median_equivalised_after_tax_income_eur" : "median_disposable_household_income_eur",
            "land_cover_coverage_pct",
            "thermal_coverage_pct",
            "evidence_status",
            "priority",
            "surface_temperature_score",
            "green_deficit_score",
            true ? "low_income_score" : "low_income_score",
            "summer_lst_median_c",
            "public_green_area_share_pct",
          ]
        : [
            "rank",
            "movement_vs_previous_logic",
            "movement_explanation",
            "neighbourhood_context",
            "cell_id",
            "priority",
            "surface_temperature_score",
            "green_deficit",
            true ? "low_income_score" : "low_income_score",
            "summer_lst_c",
          ];
    const body =
      view === "neighbourhoods"
        ? neighbourhoodRows.map((r) => [
            summaryRanks.get(r.id) ?? "",
            neighbourhoodMovement.get(r.id) ?? "",
            movementReason(r, scenario, comparison),
            r.code,
            r.name,
            r.incomeEur ?? "",
            r.coverage.toFixed(1),
            r.thermalCoverage.toFixed(1),
            r.quality,
            (Number.isFinite(r.priority) ? r.priority.toFixed(1) : ""),
            formatScore(r.surface),
            formatScore(r.green),
            true ? (r.income == null ? "" : r.income.toFixed(0)) : formatScore(r.lowIncome),
            r.lst == null ? "" : r.lst.toFixed(1),
            r.publicGreen == null ? "" : r.publicGreen.toFixed(2),
          ])
        : cellRows.map((f) => {
            const p = f.properties,
              id = String(p.grid_id);
            return [
              cellRanks.get(id),
              cellMovement.get(id) ?? "",
              movementReason(
                {
                  surface: Number(p.score_surface_temperature),
                  green: Number(p.score_green_deficit),
                  lowIncome: Number(p.score_income_deprivation),
                  income: p.score_income_deprivation == null ? null : Number(p.score_income_deprivation),
                },
                scenario,
                comparison,
              ),
              p.neighbourhood_name || "Boundary cell",
              id,
              Number(p[scenario]).toFixed(1),
              Number(p.score_surface_temperature).toFixed(0),
              Number(p.score_green_deficit).toFixed(0),
              true ? (p.score_income_deprivation == null ? "" : Number(p.score_income_deprivation).toFixed(0)) : Number(p.score_income_deprivation).toFixed(0),
              p.summer_lst_median_c == null ? "" : Number(p.summer_lst_median_c).toFixed(1),
            ];
          });
    const csv = [head, ...body]
      .map((row) => row.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${city.toLowerCase()}-${view}-${scenario.replace("priority_", "")}-ranking.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="rankings-page">
      <header className="rankings-nav">
        <div className="rankings-nav-identity">
          <a href="/">← Spatial Sensitivity Lab</a>
          <span>Full within-city ranking</span>
        </div>
        <div className="rankings-nav-actions">
          <a href="/priority-lines">Priority Lines →</a>
          <button onClick={downloadCsv}>Download CSV</button>
          <button onClick={() => window.print()}>Save as PDF</button>
        </div>
      </header>
      <section className="rankings-title">
        <p>
          Cooling investment priorities ·{" "}
          {view === "neighbourhoods" ? "neighbourhoods" : "500 m audit cells"}
        </p>
        <h1>
          {cityLabel(city)}
          <br />
          <em>{SCENARIOS[scenario].title}</em>
        </h1>
        <div>
          <b>{count}</b>
          <span>{view === "neighbourhoods" ? "neighbourhoods" : "eligible cells"} ranked</span>
          {view === "neighbourhoods" && excludedNeighbourhoodCount > 0 && (
            <small>{excludedNeighbourhoodCount} areas unranked because of missing data</small>
          )}
        </div>
      </section>
      
      <section className="rankings-controls">
        <fieldset>
          <legend>01 · City</legend>
          {CITIES.map((x) => (
            <button
              key={x}
              className={x === city ? "active" : ""}
              onClick={() => {
                setCity(x);
                const url = new URL(window.location.href);
                url.searchParams.set("city", x);
                window.history.replaceState(null, "", url);
                  setScenario("priority_balanced");
                setView("neighbourhoods");
                setComparison("priority_income_led");
                setManualComparison(false);
                setQuery("");
                setEquityGroup("all");setMapFocus("all");setDraftPoint(null);setActiveVoice("");setVoicePriority("");setNeed("");setVoiceStatus("");
                setMovementFilter("all");
                setSelected("");
              }}
            >
              {x === "Brussels" ? "Brussels region" : x}
            </button>
          ))}
        </fieldset>
        <fieldset>
          <legend>02 · Policy logic</legend>
          {PRIMARY_SCENARIOS.map((x) => (
            <button
              key={x}
              className={x === scenario ? "active" : ""}
              onClick={() => chooseScenario(x)}
            >
              {SCENARIOS[x].title}
            </button>
          ))}
        </fieldset>
        <label>
          03 · Find a neighbourhood
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type to filter…"
          />
        </label>
      </section>
      <div className="ranking-weight-summary">
        <span>Temperature / green deficit / lower median income</span>
        <strong>{scenario === "priority_balanced" ? "⅓ / ⅓ / ⅓" : SCENARIO_WEIGHTS[scenario as keyof typeof SCENARIO_WEIGHTS]?.map(weight => `${Math.round(weight * 100)}%`).join(" / ")}</strong>
      </div>
      <div className="ranking-toolbar">
        <div className="ranking-comparison-label">
          <label htmlFor="ranking-reference">Compare {SCENARIOS[scenario].title} against</label>
          <select id="ranking-reference" value={comparison} onChange={(event) => { setComparison(event.target.value as Scenario); setManualComparison(true); }}>
            {PRIMARY_SCENARIOS.map((entry) => <option key={entry} value={entry}>{SCENARIOS[entry].title}</option>)}
          </select>
        </div>
        <button type="button" aria-pressed={showDetails} onClick={() => {setShowDetails(!showDetails);if(!showDetails)setVoiceOpen(false);}}>
          {showDetails ? "Hide detailed columns" : "Show detailed columns"}
        </button>
      </div>
      <div className="ranking-pilot-toolbar ranking-focus-toolbar">
        <div className="ranking-focus-options" role="group" aria-label="Map focus">
          <button type="button" aria-pressed={mapFocus==="all"} onClick={()=>chooseMapFocus("all")}>Full map</button>
          <button type="button" aria-pressed={mapFocus==="top"} onClick={()=>chooseMapFocus("top")}>First 20</button>
          <button type="button" aria-pressed={mapFocus==="unranked"} onClick={()=>chooseMapFocus("unranked")}>Who is invisible?</button>
        </div>
        <button type="button" aria-expanded={voiceOpen} aria-pressed={voiceOpen} onClick={()=>{setVoiceOpen(!voiceOpen);setShowDetails(false);setView("neighbourhoods");setDraftPoint(null);setActiveVoice("");setVoiceStatus("");requestAnimationFrame(()=>document.querySelector(".ranking-story-panel")?.scrollTo({top:0}));}}>Community Voice</button>
        <a href="#decision-receipt">Decision Receipt ↓</a>
      </div>
      <section className={`ranking-results ${view} ${showDetails ? "show-details" : view === "neighbourhoods" ? "story-columns" : "summary-columns"}`}>
        {data && neighbourhoodData && (
          <RankingMap
            city={city}
            scenario={scenario}
            view={view}
            selected={selected}
            onSelect={onMapSelect}
            cellLabels={cellLabels}
            lensIds={mapFocus==="top"?[...topIds]:mapFocus==="unranked"?unrankedIds:equityGroup==="all"?null:storyRows.map(r=>r.id)}
            focus={mapFocus}
            enteredIds={topEntered}
            leftIds={topLeft}
            pins={voiceOpen?voiceNotes:[]}
            draftPoint={voiceOpen?draftPoint:null}
          />
        )}
        {error ? (
          <div className="ranking-status error">{error}</div>
        ) : !data || !neighbourhoodData ? (
          <div className="ranking-status">Loading full city ranking…</div>
        ) : view === "neighbourhoods" && !showDetails ? (
          <div className="full-table ranking-story-panel">
            <div className="ranking-story-controls">
              <div className="ranking-lens-nav"><span>01 / COMPARE</span><span>02 / WHO IS AFFECTED</span><a href="#decision-receipt">03 / JUSTIFY</a></div>
              {mapFocus==="all"&&!voiceOpen&&<div className="ranking-story-filters" role="group" aria-label="Filter by model rank movement">
                {MOVEMENT_FILTERS.map(({value, title}) => (
                  <button type="button" key={value} aria-pressed={movementFilter === value} onClick={() => setMovementFilter(value)}>
                    {title} <span>{movementCounts[value]}</span>
                  </button>
                ))}
              </div>}
              {mapFocus==="top"&&<section className="ranking-focus-result" aria-label="First 20 comparison">
                <h2>What if only 20 areas could be prioritised?</h2>
                <div className="ranking-focus-numbers"><span><b>{topIds.size}</b> on shortlist</span><span className="focus-enter"><b>+{topEntered.length}</b> enter</span><span className="focus-leave"><b>−{topLeft.length}</b> leave</span></div>
                <p>Coloured: selected shortlist. <span className="focus-enter">Green outline: enters.</span> <span className="focus-leave">Dashed red: leaves.</span> Ties included.</p>
                {topLeft.length>0&&<details><summary>Which neighbourhoods leave?</summary><ul className="ranking-focus-list">{topLeftRows.map(r=><li key={r.id}><button type="button" onClick={()=>onMapSelect(r.id)}>{r.name} <b>#{previousSummaryRanks.get(r.id)} → #{summaryRanks.get(r.id)}</b></button></li>)}</ul></details>}
                {topEntered.length>0&&<details><summary>Which neighbourhoods enter?</summary><ul className="ranking-focus-list">{currentSummaries.filter(r=>topEntered.includes(r.id)).map(r=><li key={r.id}><button type="button" onClick={()=>onMapSelect(r.id)}>{r.name} <b>#{previousSummaryRanks.get(r.id)} → #{summaryRanks.get(r.id)}</b></button></li>)}</ul></details>}
              </section>}
              {mapFocus==="unranked"&&<section className="ranking-focus-result" aria-label="Who is invisible">
                <h2>Who is invisible?</h2>
                <div className="ranking-focus-numbers"><span><b>{unrankedIds.length}</b> areas</span><span><b>{unrankedPop==null?"—":nfmt.format(unrankedPop)}</b> recorded residents</span></div>
                <p>No model rank does not mean no cooling need. Click a grey area for its population and missing data.</p>
              </section>}
              {voiceOpen&&<section className="ranking-pilot ranking-voice-compact" aria-label="Community Voice pilot">
                <div className="ranking-voice-title"><h2>Community Voice</h2><small>DEMO · NOT SURVEY DATA</small></div>
                {!voiceArea?<p><b>Click a public place on the map.</b></p>:<>
                  <h3>{voiceArea.name}</h3>
                  <label className="ranking-voice-question">What would make this place cooler for you?
                    <select value={voiceNeed||""} onChange={e=>{setNeed(e.target.value);setActiveVoice("");}}>
                      <option value="">Choose one</option>{VOICE_NEEDS.map(x=><option key={x}>{x}</option>)}
                    </select>
                  </label>
                  {voiceCurrentRank==null?<div className="ranking-voice-unranked"><b>{voicePopulation==null?"Population unavailable":nfmt.format(voicePopulation)+" residents"}</b><span>No model priority.</span></div>:
                  <div className="ranking-rank-visual" aria-label="Rank comparison">
                    <div className="ranking-rank-axis"><span>1 · highest priority</span><span>{summaryRanks.size} · lowest</span></div>
                    {[{label:SCENARIOS[scenario].title,rank:voiceCurrentRank,size:summaryRanks.size},{label:alternativeLabel,rank:preferenceRank,size:preferenceRanks?.size??summaryRanks.size}].map((r,i)=><div className="ranking-rank-line" key={i}><span>{r.label}</span><div className="ranking-rank-track">{r.rank!=null&&<i style={{left:voiceRankPos(r.rank,r.size)+"%"}}/>}</div><b>{r.rank==null?"—":"#"+r.rank}</b></div>)}
                    <p className="ranking-voice-reference">Reference: {SCENARIOS[comparison].title} #{voiceReferenceRank??"—"}</p>
                  </div>}
                  {voiceNeed&&<p className="ranking-voice-blind"><b>{compactCoverage[voiceNeed]}</b></p>}
                  {!voiceNeed&&<p className="ranking-voice-reference">Choose a need to see whether it is measured.</p>}
                </>}
                <details className="ranking-voice-secondary">
                  <summary>Local pilot entries{voiceCityNotes.length?" ("+voiceCityNotes.length+")":""}</summary>
                  <p>Demo only. Mark a public place, not a private home. Entries stay in this browser.</p>
                  <button type="button" disabled={!draftArea||!need||voiceNotes.length>=200} onClick={saveVoice}>Save pilot entry</button> <small role="status">{voiceStatus}</small>
                  {voiceCityNotes.length>0&&<><p>{voiceCityNotes.length-voiceOutside-voiceMissing-voiceUnknown} inside top 20% · {voiceOutside} outside · {voiceMissing} unranked{voiceUnknown?" · "+voiceUnknown+" unmatched":""}</p><label>Inspect <select value={activeVoice} onChange={e=>{setDraftPoint(null);setActiveVoice(e.target.value);const n=voiceCityNotes.find(x=>x.id===e.target.value);const r=n?resolveVoiceArea(n):undefined;if(r)onMapSelect(r.id);setActiveVoice(e.target.value);}}><option value="">Choose entry</option>{voiceCityNotes.map((n,i)=><option key={n.id} value={n.id}>{i+1}. {n.area} · {n.need}</option>)}</select></label></>}
                  {voiceNotes.length>0&&<div className="ranking-pilot-form"><button type="button" onClick={()=>downloadText("community-voice-local-demo.json",JSON.stringify({status:"local pilot-demo; not research evidence",entries:voiceNotes},null,2),"application/json")}>Export</button><button type="button" onClick={()=>{setVoiceNotes([]);setActiveVoice("");setDraftPoint(null);try{localStorage.removeItem(VOICE_KEY);}catch{}setVoiceStatus("Local demo entries cleared.");}}>Clear local entries</button></div>}
                </details>
              </section>}
              {selectedSummary && (!voiceOpen || !selectedSummary.rankingEligible) && (
                <section className={`ranking-selected-area ${selectedSummary.rankingEligible?"":"coverage-alert"}`} aria-label="Selected neighbourhood" aria-live="polite">
                  <div className="ranking-selected-heading">
                    <div><small>{selectedSummary.rankingEligible?"SELECTED AREA":"DATA GAP · NOT RANKED"}</small><h2>{selectedSummary.name}</h2></div>
                    <button type="button" onClick={() => {setSelected("");setDraftPoint(null);setActiveVoice("");}} aria-label="Clear selected area">×</button>
                  </div>
                  {!selectedSummary.rankingEligible ? (
                    <>
                      <p><b>Outside the model ranking.</b> {selectedSummary.quality.replace(/ Available temperature and public-green values are still shown\.$| Temperature and published income remain visible\.$/, "")}</p>
                      {city === "Brussels" && <>
                        <dl className="ranking-coverage-values">
                          <div><dt>Recorded residents outside this ranking{selectedCoverage?.residents==null?" · IBSA 2025":""}</dt><dd>{selectedCoverage?.residents!=null?nfmt.format(selectedCoverage.residents):groups[selectedSummary.id]?.population!=null?nfmt.format(groups[selectedSummary.id].population!):"Unavailable"}</dd></div>
                          <div><dt>Included in income statistic (2023)</dt><dd>{selectedCoverage?.considered!=null?nfmt.format(selectedCoverage.considered):"Not disclosed"}</dd></div>
                          <div><dt>Income coverage difference</dt><dd>{coverageGap!=null?nfmt.format(coverageGap):"Not disclosed"}</dd></div>
                        </dl>
                        <p className="ranking-selected-source">Perspective.brussels: 2023 income extract; population date unspecified. The whole area is unranked; the difference between the two counts does not identify people or reasons. Aggregate counts from the supplied extract are shown, not individual records or confidential median income values. No income-coverage difference is calculated across sources.</p>
                      </>}
                      {city==="Amsterdam"&&<p><b>{groups[selectedSummary.id]?.population!=null?nfmt.format(groups[selectedSummary.id].population!):"Unavailable"} recorded residents</b> in this CBS 2025 area; income-statistic denominator not supplied.</p>}
                    </>
                  ) : (
                    <>
                      <p><b>#{previousSummaryRanks.get(selectedSummary.id) ?? "—"} → #{summaryRanks.get(selectedSummary.id) ?? "—"}</b> · {SCENARIOS[comparison].title} → {SCENARIOS[scenario].title}{leftShortlist.has(selectedSummary.id) ? " · Leaves the top-20% shortlist" : ""}</p>
                      <ul className="ranking-area-stats">{signals(selectedSummary).map(x => <li key={x.label}><b>{x.detail ?? "Not available"}</b> {x.label === "Lower median income" ? "Median income" : x.label}</li>)}</ul>
                    </>
                  )}
                </section>
              )}
              {mapFocus==="all"&&!voiceOpen&&<div className="ranking-equity-select"><label htmlFor="equity-group">Equity lens · filter by area profile</label><select id="equity-group" value={equityGroup} onChange={e=>{setEquityGroup(e.target.value);setMovementFilter("all");}}>
                <option value="all">All profiles</option>{groupKeys.map((k,i)=><option key={k} value={k} disabled={!flagCounts[i].available}>{groupLabels[i]}{flagCounts[i].available?"":" (no data)"}</option>)}
              </select></div>}
              {scenario !== comparison && shared.length > 0 && movementFilter !== "unranked" && mapFocus==="all" && !voiceOpen && (
                <section className="ranking-impact" aria-label="Who might be left behind">
                  <h2>Who might be left behind?</h2>
                  <p>{decisionExplanation()}</p>
                  <details className="ranking-profile-method"><summary>See distribution by group</summary><ul className="ranking-impact-groups">
                    {groupLabels.map((label,i)=><li key={label}><b>{label}</b>{flagCounts[i].available?<><span>{flagCounts[i].falling} fall · {flagCounts[i].leaving} leave shortlist</span>{flagCounts[i].population!=null&&<span>≈{nfmt.format(flagCounts[i].population!)} {i===3?"households":"residents"} in falling flagged areas</span>}</>:<span>Comparable data unavailable</span>}</li>)}
                  </ul></details>
                  <details className="ranking-profile-method">
                    <summary>What these comparisons can tell us</summary>
                    <p>Counts are neighbourhoods, not individuals. Flags mark the lowest quarter by median income or highest quarter by group share among comparable neighbourhoods with data, including ties. Counts of group members use public 2025 CBS counts or rounded estimates from 2025 IBSA shares and denominators (indicators 2259, 2316, 2379); overlapping groups cannot be added. Born abroad is not citizenship, migrant status, or assumed vulnerability; comparable Brussels data unavailable. A flag signals contextual needs to investigate, not individual harm. Age comes from 2025 {city === "Brussels" ? <><a href="https://monitoringdesquartiers.brussels/Indicator/IndicatorPage/2204?GeoEntity=2&Year=2025">IBSA under-3</a> and <a href="https://monitoringdesquartiers.brussels/Indicator/IndicatorPage/2333?GeoEntity=2&Year=2025">65+</a> indicators</> : <a href="https://opendata.cbs.nl/statline/#/CBS/nl/dataset/86165NED">CBS neighbourhood statistics</a>}; it does not enter the ranking. The income flag is about an area’s median, not a count of low-income residents. Missing values are not counted. This does not predict who will lose cooling or funding. <a href="/data/ranking-equity-method.md">Data notes</a>.</p>
                  </details>
                </section>
              )}
              {scenario === comparison && mapFocus==="all" && !voiceOpen && <p>Choose a different reference to see which neighbourhoods move down.</p>}
              {showBrusselsCoverage && !voiceOpen && (
                <details className="ranking-coverage-note">
                  <summary>Region-wide context · 29 unranked areas (expand)</summary>
                  <ul>
                    <li><b>19,023 recorded residents</b> across all unranked areas.</li>
                    <li><b>7,982 residents</b> across 27 areas without published income.</li>
                    <li><b>11,041 residents</b> across 2 areas with incomplete public-green data.</li>
                  </ul>
                  <p>Grouped neighbourhood population totals supplied alongside the 2023 Brussels income extract. The population column has no stated reference date. These are residents of areas left unranked by this model, not people excluded from an income calculation.</p>
                </details>
              )}
            </div>
            <table aria-label="Neighbourhood ranks and what changes">
              <thead>
                <tr>
                  <th scope="col">Priority rank</th>
                  <th scope="col">Rank change</th>
                  <th scope="col">Neighbourhood</th>
                  <th scope="col">Reference rank</th>
                  <th scope="col">WHO IS LEFT BEHIND?</th>
                </tr>
              </thead>
              <tbody>
                {storyRows.map((row) => {
                  const delta = neighbourhoodMovement.get(row.id);
                  const text = !row.rankingEligible
                    ? row.incomeEur == null ? "Income not published" : "Another required input is incomplete"
                    : delta == null ? "No comparable rank" : delta > 0 ? "Would be considered earlier" : delta < 0 ? "Would be considered later" : "Same place in the model order";
                  const profiles = row.rankingEligible && delta!=null && delta!==0 ? signals(row).filter(x=>x.flagged):[];
                  const counts = city === "Brussels" && !row.rankingEligible ? incomeCoverage[row.code] : undefined;
                  const publicPopulation=groups[row.id]?.population;
                  return (
                    <tr key={row.id} className={`${selected === row.id ? "selected " : ""}${row.rankingEligible ? "" : "limited"}`} onClick={() => onMapSelect(row.id)}>
                      <td>{summaryRanks.get(row.id) ?? "—"}</td>
                      <td className={delta != null && delta > 0 ? "up" : delta != null && delta < 0 ? "down" : "same"}>
                        {delta == null ? "—" : delta > 0 ? `+${delta}` : String(delta)}
                      </td>
                      <td><button type="button" className="cell-link ranking-area-link" onClick={() => onMapSelect(row.id)} aria-pressed={selected === row.id}>{row.name}</button></td>
                      <td>{previousSummaryRanks.get(row.id) ?? "—"}</td>
                      <td>
                        <b className={row.rankingEligible&&delta!=null&&delta<0?"equity-risk":row.rankingEligible&&delta!=null&&delta>0?"equity-gain":""}>{!row.rankingEligible?"Invisible to the ranking":delta!=null&&delta<0?"At risk of lower priority":delta!=null&&delta>0?"Gains priority":text}</b>
                        {!row.rankingEligible && <small className="ranking-gap-reason">{text}{counts?.residents != null ? ` · ${nfmt.format(counts.residents)} recorded residents` : publicPopulation!=null?` · ${nfmt.format(publicPopulation)} residents (2025 public data)`:""}</small>}
                        {leftShortlist.has(row.id) && <small className="ranking-gap-reason"><b>Leaves top 20%</b></small>}
                        {profiles.map(x => <small className="ranking-gap-reason" key={x.label}>{x.label} · {x.detail}</small>)}
                      </td>
                    </tr>
                  );
                })}
                {!storyRows.length && <tr><td colSpan={5}>No neighbourhoods match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
        ) : view === "neighbourhoods" ? (
          <div className="full-table">
            <table>
              <thead>
                <tr>
                  <th>
                    <ColumnHelp label="Priority rank">
                      <b>Within-city neighbourhood order</b>
                      <span>
                        Official neighbourhoods sorted by their selected-scenario score. Number 1 is the highest model priority.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Rank change">
                      <b>Compared with {SCENARIOS[comparison].title}</b>
                      <span>
                        Previous rank minus current rank. Equal scores receive equal ranks; positive
                        means the neighbourhood moved up.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Why it moved">
                      <b>Largest weighting effect</b>
                      <span>
                        The component whose changed policy weight had the largest direct effect on
                        this score.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Neighbourhood">
                      <b>Official spatial unit</b>
                      <span>
                        One row per unique official code. Brussels uses Monitoring des Quartiers;
                        Amsterdam uses the municipality’s official wijken.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Median income (€)"><b>Published neighbourhood median income</b><span>{CITY_INCOME[city].description} Neither city’s indicator is a poverty rate. Missing remains unavailable.</span></ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Land-cover coverage">
                      <b>Eligible mapped area</b>
                      <span>
                        Share of polygon pixels with observed WorldCover land-cover data.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Priority score (0–100)">
                      <b>Neighbourhood composite</b>
                      <span>
                        Selected weights applied directly to three neighbourhood percentile scores.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Surface temperature score">
                      <b>Neighbourhood median surface temperature</b>
                      <span>
                        Within-city percentile of the neighbourhood’s observed median summer land-surface temperature.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Green deficit score">
                      <b>Neighbourhood green deficit</b>
                      <span>
                        Within-city percentile of green deficit. Amsterdam: 100 minus O&S public-green percentage of land (2025). Brussels: public green-space inventory area / total neighbourhood area, not tree canopy or measured vegetation cover. Private and mixed ownership are excluded.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label={true ? "Lower median income score" : "Lower median income score"}>
                      <b>{true ? "Neighbourhood median-income score" : "Area-weighted lower median income"}</b>
                      <span>
                        {true ? "Inverse percentile of the published neighbourhood median income, using the definition documented for the selected city. Lower median income gives a higher score; this is not the share of low-income residents." : "Overlap-area-weighted mean of cell median-income scores; not household income measured within the cell."}
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Median summer LST">
                      <b>Neighbourhood median surface temperature</b>
                      <span>
                        Median of observed source-raster pixels inside the neighbourhood land area. This is surface temperature.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Public green area (%)"><b>Observed public-green area share</b><span>Raw area share, shown even when income is unavailable. Amsterdam uses land area; Brussels uses total neighbourhood area. This is not a percentile score or an access measure.</span></ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Evidence">
                      <b>Coverage warning</b>
                      <span>
                        Amsterdam requires published income, at least 99% land-cover coverage, at least 50% observed land-temperature coverage. These are analyst coverage choices.
                      </span>
                    </ColumnHelp>
                  </th>
                </tr>
              </thead>
              <tbody>
                {neighbourhoodRows.map((r) => {
                  const currentRank = summaryRanks.get(r.id),
                    previousRank = previousSummaryRanks.get(r.id);
                  const delta =
                    neighbourhoodMovement.get(r.id) ?? null;
                  return (
                    <tr
                      key={r.id}
                      className={`${selected === r.id ? "selected " : ""}${r.rankingEligible ? "" : "limited"}`}
                      onClick={() => setSelected(r.id)}
                    >
                      <td>{currentRank ?? "—"}</td>
                      <td
                        className={
                          delta !== null && delta > 0
                            ? "up"
                            : delta !== null && delta < 0
                              ? "down"
                              : "same"
                        }
                      >
                        {delta === null ? "—" : delta > 0 ? `+${delta}` : String(delta)}
                      </td>
                      <td>{movementReason(r, scenario, comparison)}</td>
                      <td>
                        {r.name}
                        <small className="unit-code">{r.code}</small>
                      </td>
                      <td>{r.incomeEur == null ? "—" : `€${r.incomeEur.toLocaleString("en-GB")}`}</td>
                      <td>{r.coverage.toFixed(0)}%</td>
                      <td>
                        <b>{(Number.isFinite(r.priority) ? r.priority.toFixed(1) : "—")}</b>
                      </td>
                      <td>{formatScore(r.surface)}</td>
                      <td>{formatScore(r.green)}</td>
                      <td>{true ? (r.income == null ? "—" : r.income.toFixed(0)) : formatScore(r.lowIncome)}</td>
                      <td>{r.lst == null ? "—" : `${r.lst.toFixed(1)} °C`}</td>
                      <td>{r.publicGreen == null ? "Not available" : `${r.publicGreen.toFixed(2)}%`}</td>
                      <td>
                        <span
                          className={`quality ${r.rankingEligible ? "good" : "warning"}`}
                        >
                          {r.quality}
                        </span>
                        <small className="thermal-coverage">
                          LST coverage {r.thermalCoverage.toFixed(0)}%
                        </small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="full-table">
            <table>
              <thead>
                <tr>
                  <th>
                    <ColumnHelp label="Priority rank">
                      <b>Within-city cell order</b>
                      <span>
                        Eligible 500 m cells sorted from highest to lowest selected-policy score.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Rank change">
                      <b>Compared with {SCENARIOS[comparison].title}</b>
                      <span>Previous rank minus current rank.</span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Why it moved">
                      <b>Largest weighting effect</b>
                      <span>
                        The component whose changed policy weight had the largest direct effect on
                        this cell score.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Cell location">
                      <b>Orientation label only</b>
                      <span>
                        The neighbourhood containing the cell’s representative point. Repeated names
                        are expected; values remain cell-specific.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Priority score (0–100)">
                      <b>Selected-policy score</b>
                      <span>
                        A 0–100 within-city composite derived from surface temperature, green deficit and lower median income.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Surface">
                      <b>Observed surface temperature</b>
                      <span>
                        A within-city 0–100 percentile of observed Landsat summer surface temperature. Higher temperature gives a higher score.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Green deficit">
                      <b>Relative cooling-green shortage</b>
                      <span>
                        Amsterdam: O&S public-green share of land, 2025. Brussels: public green-space inventory area / total neighbourhood area, not tree canopy or measured vegetation cover. Private and mixed ownership are excluded. Lower green share gives a higher within-city score.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label={true ? "Lower median income" : "Lower median income"}>
                      <b>{true ? "Lower income gives a higher score" : "Lower median income"}</b>
                      <span>
                        {true ? "Inverse income-proxy percentile among complete-coverage Amsterdam cells; higher means lower income. It is not a poverty rate." : "A within-city 0–100 score derived from CBS neighbourhood income for 2023."}
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Summer LST">
                      <b>Observed surface temperature</b>
                      <span>
                        Median daytime land-surface temperature in °C from valid Landsat 8/9
                        observations for June–August 2019–2023.
                      </span>
                    </ColumnHelp>
                  </th>
                  <th>
                    <ColumnHelp label="Cell ID">
                      <b>Stable spatial unit</b>
                      <span>The identifier of the 500 m European analysis-grid cell.</span>
                    </ColumnHelp>
                  </th>
                </tr>
              </thead>
              <tbody>
                {cellRows.map((f) => {
                  const p = f.properties,
                    id = String(p.grid_id),
                    delta = cellMovement.get(id) ?? NaN;
                  return (
                    <tr
                      key={id}
                      className={selected === id ? "selected" : ""}
                      onClick={() => setSelected(id)}
                    >
                      <td>{cellRanks.get(id)}</td>
                      <td className={delta > 0 ? "up" : delta < 0 ? "down" : "same"}>
                        {!Number.isFinite(delta) ? "—" : delta > 0 ? `+${delta}` : String(delta)}
                      </td>
                      <td>
                        {movementReason(
                          {
                            surface: Number(p.score_surface_temperature),
                            green: Number(p.score_green_deficit),
                            lowIncome: Number(p.score_income_deprivation),
                  income: p.score_income_deprivation == null ? null : Number(p.score_income_deprivation),
                          },
                          scenario,
                          comparison,
                        )}
                      </td>
                      <td><button type="button" className="cell-link" onClick={() => setSelected(id)}>{cellLabels.get(id) || "Boundary cell"}</button></td>
                      <td>
                        <b>{Number(p[scenario]).toFixed(1)}</b>
                      </td>
                      <td>{Number(p.score_surface_temperature).toFixed(0)}</td>
                      <td>{Number(p.score_green_deficit).toFixed(0)}</td>
                      <td>{true ? (p.score_income_deprivation == null ? "—" : Number(p.score_income_deprivation).toFixed(0)) : Number(p.score_income_deprivation).toFixed(0)}</td>
                      <td>
                        {p.summer_lst_median_c == null
                          ? "—"
                          : `${Number(p.summer_lst_median_c).toFixed(1)} °C`}
                      </td>
                      <td>{id}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="ranking-pilot ranking-receipt" id="decision-receipt">
        <h2>Decision Receipt <small>03 / PUBLIC JUSTIFICATION</small></h2>
        <div className="ranking-receipt-comparison">
          <div><small>REFERENCE</small><b>{SCENARIOS[comparison].title}</b></div>
          <div><small>SELECTED POLICY</small><b>{SCENARIOS[scenario].title}</b></div>
          <div><small>PRIORITY IMPACT</small><b>{movers.length} down · {left.length} leave top 20%</b></div>
        </div>
        <p><b>{SCENARIOS[scenario].note}</b> {decisionExplanation()}</p>
        <p>First 20 ranks: {topEntered.length} enter · {topLeft.length} leave (ties included).</p>
        <button type="button" onClick={printReceipt} disabled={!shared.length}>Print / Save Decision Receipt (PDF)</button>
        <p>Illustrative comparison, not a funding decision. The model describes consequences, not a political justification.</p>
      </section>
      <details className="ranking-notes">
        <summary>Method, sources &amp; limitations</summary>
        <div className="ranking-notes-body">
        <details className="ranking-unit-detail">
          <summary>About these spatial units</summary>
          <p>
          {view === "neighbourhoods" ? (
            <>
              Amsterdam uses 110 official wijken valid on 24 March 2022. Income and O&S 2025 public-green share are joined directly by official wijk code; surface temperature is calculated from the source raster. Brussels uses publicly owned green-space inventory polygons, clipped to each neighbourhood. Two neighbourhoods have unresolved inventory features and remain unranked. Scores are normalized at neighbourhood level, then combined with the selected weights. Brussels uses 145 Monitoring des Quartiers units, with income published for 118. Its income measure differs from Amsterdam; each city is ranked independently. These geographies differ in size and should not be compared as a city league table.
            </>
          ) : (
            <>
              Each row is a distinct 500 m analytical cell. Repeated neighbourhood names are
              location labels—not duplicate observations or neighbourhood-level scores. Cell numbers stay fixed across scenarios and searches; they are not ranks. Select a cell label to highlight its location on the map.
            </>
          )}
          </p>
        </details>
<div><p className="scope-note">{INCOME_MEANING} Grey areas are unranked, not low priority. Their available surface temperature and public-green area share remain visible in the table and on Priority Lines.</p><details className="reading-detail compact"><summary>Income definition, coverage and sources</summary><div className="reading-body"><p>{CITY_INCOME[city].description}</p><p>{INCOME_COMPARABILITY}</p><a href="/methods.html">Sources and method</a></div></details></div>
      <section className="report-method">
        <div>
          <span>Interpretation</span>
          <p>
            Under <b>{SCENARIOS[scenario].title}</b>, higher scores indicate a stronger relative
            priority signal within {cityLabel(city)}. They do not establish that an area should automatically
            receive investment.
          </p>
        </div>
        <div>
          <span>Method</span>
          <p>
            Indicators are calculated directly for official neighbourhoods in both cities. Income and Amsterdam public green are joined by code; Brussels public green is intersected with each polygon; temperature comes from raster pixels. The four weighted scores use neighbourhood percentiles.
          </p>
        </div>
        <div>
          <span>Evidence boundary</span>
          <p>
            All scenarios use lower neighbourhood median income as a relative income indicator. The income definition differs by city. The ranking does not fully measure health, housing quality, land feasibility,
            displacement risk or residents’ preferences. Landsat records land-surface—not
            air—temperature.
          </p>
        </div>
        <div>
          <span>Sources · O&S income 2024 (preliminary) / IBSA income 2023</span>
          <p>
            Amsterdam O&S public green 2025 · Brussels Environment public-green WFS (retrieved 2026-10-26) ·
            Landsat 8/9 JJA 2019–2023 · Amsterdam O&S IHHINK_MED · IBSA/Statbel indicator 2498 · official Amsterdam 2022 and Brussels Monitoring boundaries.
          </p>
        </div>
      </section>
      <section className="reading-limits">
        <header>
          <p>How to read this ranking</p>
          <h2>Four limits remain visible.</h2>
        </header>
        <div>
          <article>
            <b>01 · Relative, not absolute</b>
            <p>
              Scores are within-city percentiles. A score of 90 in Brussels is not directly
              equivalent to 90 in Amsterdam.
            </p>
          </article>
          <article>
            <b>02 · Summary hides variation</b>
            <p>
              Neighbourhood medians and cover shares can conceal differences between streets and households. They do not describe every resident’s circumstances.
            </p>
          </article>
          <article>
            <b>03 · Boundaries shape the result</b>
            <p>
              Official neighbourhoods group continuous urban conditions. Different boundaries or spatial scales can change both indicator values and rank order.
            </p>
          </article>
          <article>
            <b>04 · Evidence, not authorization</b>
            <p>
              Rank movement exposes the effect of indicator choices and policy weights. It does not identify a politically
              legitimate budget winner without participation, review and appeal.
            </p>
          </article>
        </div>
      </section>
        </div>
      </details>
      <footer className="rankings-footer">
        <span>Spatial Sensitivity Lab · Polen Biçer · 2026</span>
        <span>
          Within-city relative scores · research demonstrator · not an allocation decision
        </span>
      </footer>
    </main>
  );
}
