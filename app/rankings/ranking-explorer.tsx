"use client";
import { PRIORITY_BANDS, PRIORITY_LEGEND } from "../../lib/priority-visuals";
import {PRIMARY_SCENARIOS, SCENARIO_WEIGHTS, SCENARIOS, coverageReason, CITY_INCOME, INCOME_COMPARABILITY, INCOME_MEANING, cityLabel, type Scenario} from "../../lib/priority-model";
import { neighbourhoodLabel } from "../../lib/district-labels";
import { buildCellLabels } from "../../lib/cell-labels";

import { useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from "react";

type City = "Amsterdam" | "Brussels";

type ViewMode = "neighbourhoods" | "cells";
type MapFocus = "all" | "unranked";
type MovementFilter = "all" | "up" | "down";
type AgeOverlay = Record<string, [number | null, number | null]>;
type GroupData = Record<string, {population:number|null;children:number|null;older:number|null;soloShare:number|null;soloCount:number|null;bornAbroadShare:number|null;bornAbroad:number|null}>;
type Point = {lat:number;lng:number};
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
  cellLabels, lensIds, focus,
}: {
  city: City;
  scenario: Scenario;
  view: ViewMode;
  selected: string;
  onSelect: (id: string, point?:Point) => void;
  cellLabels: Map<string, string>;
  lensIds: string[] | null;
  focus: MapFocus;
}) {
  const [html, setHtml] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const stateRef = useRef({selected,lensIds,focus});
  stateRef.current={selected,lensIds,focus};
  const syncMap=()=>frame.current?.contentWindow?.postMessage({type:"ranking-state",...stateRef.current},"*");
  useEffect(syncMap,[selected,lensIds,focus]);
  useEffect(() => {
    const source =
      view === "neighbourhoods"
        ? "/data/neighbourhood_priority.geojson"
        : "/data/grid_priority.geojson";
    setHtml(
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/vendor/leaflet/leaflet.css"><script src="/vendor/leaflet/leaflet.js"></script><style>html,body,#map{height:100%;margin:0}.leaflet-container{background:#dbe3df;font:13px Arial}.leaflet-popup-content-wrapper,.leaflet-popup-tip{border-radius:0}</style></head><body><div id="map"></div><script>const bands=${JSON.stringify(PRIORITY_BANDS)};const cellLabels=${JSON.stringify(Object.fromEntries(cellLabels))};const city=${JSON.stringify(city)},field=${JSON.stringify(scenario)},view=${JSON.stringify(view)};let selected=${JSON.stringify(selected)},lens=null,focus="all";const map=L.map('map',{zoomSnap:.25});let legendNode;const legend=L.control({position:'bottomright'});legend.onAdd=()=>{const d=L.DomUtil.create('div');legendNode=d;d.innerHTML=${JSON.stringify(PRIORITY_LEGEND)};return d};legend.addTo(map);L.control.scale({imperial:false}).addTo(map);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19,opacity:.55}).addTo(map);fetch('${source}').then(r=>r.json()).then(data=>{const layer=L.geoJSON(data,{filter:f=>f.properties.city===city,style:f=>{const p=f.properties,v=p[field],id=view==='neighbourhoods'?p.id:p.grid_id,c=v==null?'#777777':(bands.find(b=>v<b.max)||bands[bands.length-1]).colour;const dim=lens&&!lens.has(id);return{fillColor:focus!=='all'&&dim?'#e7e5df':focus==='unranked'?'#777777':c,fillOpacity:dim?(focus==='all'?(id===selected?.45:.13):.22):focus==='unranked'?.83:v==null?.4:.92,color:id===selected?'#111':dim?'rgba(75,75,75,.25)':'rgba(30,30,30,.55)',weight:id===selected?4:view==='neighbourhoods'?1.1:.45,dashArray:p.ranking_eligible===false?'5 4':null}},onEachFeature:(f,l)=>{const p=f.properties,id=view==='neighbourhoods'?p.id:p.grid_id,name=cellLabels[id]||p.neighbourhood_name||'Boundary cell';l.bindTooltip(name,{permanent:false,direction:'top',sticky:true});l.on('click',e=>parent.postMessage({type:'ranking-select',id,point:{lat:e.latlng.lat,lng:e.latlng.lng}},'*'))}}).addTo(map);function update(s){selected=s.selected;lens=Array.isArray(s.lensIds)?new Set(s.lensIds):null;focus=s.focus||"all";if(legendNode){legendNode.innerHTML=focus==='unranked'?'<div style="background:white;padding:8px;line-height:1.55;border:1px solid #999"><b>Unranked neighbourhoods</b><br>Dark grey: no rank<br>Muted: ranked areas</div>':${JSON.stringify(PRIORITY_LEGEND)}};layer.setStyle(layer.options.style);if(selected){layer.eachLayer(l=>{const p=l.feature.properties,id=view==="neighbourhoods"?p.id:p.grid_id;if(id===selected){l.bringToFront?.();const center=l.getBounds?.().getCenter();if(center&&map._loaded&&!map.getBounds().contains(center))map.panTo(center,{animate:false});}});}}window.addEventListener('message',e=>{if(e.source===parent&&e.data?.type==='ranking-state')update(e.data)});parent.postMessage({type:'ranking-ready'},'*');if(layer.getBounds().isValid()){const fit=()=>{map.invalidateSize({pan:false});map.fitBounds(layer.getBounds(),{padding:[20,20],animate:false})};requestAnimationFrame(fit);new ResizeObserver(fit).observe(document.getElementById('map'))}});</script></body></html>`,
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
    [ages, setAges] = useState<AgeOverlay>({}),
    [groups, setGroups] = useState<GroupData>({}),
    [equityGroup, setEquityGroup] = useState("all"),
    [mapFocus,setMapFocus]=useState<MapFocus>("all"),
    [incomeCoverage, setIncomeCoverage] = useState<IncomeCoverage>({}),
    [movementFilter, setMovementFilter] = useState<MovementFilter>("all"),
    [view, setView] = useState<ViewMode>("neighbourhoods"),
    [showDetails, setShowDetails] = useState(false),
    [selected, setSelected] = useState(""),
    [overviewOpen, setOverviewOpen] = useState(false),
    [mapWidth, setMapWidth] = useState(38),
    [resizing, setResizing] = useState(false);
  const splitRef = useRef<HTMLElement>(null);
  const resizeSplit = (width: number) => setMapWidth(Math.max(25, Math.min(70, width)));
  const resizeAt = (clientX: number) => {
    const rect=splitRef.current?.getBoundingClientRect();
    if(rect?.width)resizeSplit((clientX-rect.left)*100/rect.width);
  };
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('city');
    if (requested === 'Amsterdam' || requested === 'Brussels') setCity(requested);
    const params = new URLSearchParams(window.location.search);
    if (requested === 'Brussels' && params.get('area') === '800') {
      setSelected("Brussels:800.0");
      setMapFocus("unranked");
    }
    if (params.get('scenario') === 'green') {
      setScenario("priority_nature_deficit_led");
      setComparison("priority_balanced");
    }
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
  const neighbourhoodRows=useMemo(()=>[...currentSummaries].sort((a,b)=>Number(b.rankingEligible)-Number(a.rankingEligible)||b.priority-a.priority),[currentSummaries]);
  const cellRows=useMemo(()=>cityCells.filter(f=>f.properties[scenario]!=null).sort((a,b)=>Number(b.properties[scenario])-Number(a.properties[scenario])),[cityCells,scenario]);
  const resetProfileFilter = () => { setEquityGroup("all"); setMovementFilter("all"); setSelected(""); };
  const resetMovement = () => {setEquityGroup("all");setMovementFilter("all");};
  const chooseScenario = (next: Scenario) => { setScenario(next); resetMovement(); };
  const chooseComparison = (next: Scenario) => { setComparison(next); resetMovement(); };
  const swapScenarios = () => { setScenario(comparison); setComparison(scenario); resetMovement(); };
  const filterProfile = (key: string, direction: MovementFilter) => {
    if (equityGroup === key && movementFilter === direction) { resetMovement(); return; }
    setEquityGroup(key); setMovementFilter(direction);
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
  const movers = shared.filter(r => (neighbourhoodMovement.get(r.id) ?? 0) < 0);
  const risers = shared.filter(r => (neighbourhoodMovement.get(r.id) ?? 0) > 0);
  const unrankedIds=currentSummaries.filter(r=>!r.rankingEligible).map(r=>r.id);
  const unrankedPop=city==="Brussels"&&unrankedIds.length===29?19023:unrankedIds.length&&unrankedIds.every(id=>groups[id]?.population!=null)?unrankedIds.reduce((sum,id)=>sum+(groups[id].population??0),0):null;
  const chooseMapFocus=(next:MapFocus)=>{
    setMapFocus(next);setSelected("");setEquityGroup("all");setShowDetails(false);setView("neighbourhoods");setMovementFilter("all");
  };

  const groupCount=(r:Summary,i:number)=>{const g=groups[r.id];return i===1?g?.children:i===2?g?.older:i===3?g?.soloCount:i===4?g?.bornAbroad:null;};
  const flagCounts = groupKeys.map((_,i) => {
    const falling=movers.filter(r=>signals(r)[i].flagged), rising=risers.filter(r=>signals(r)[i].flagged);
    const counts=falling.map(r=>groupCount(r,i));
    const sum=counts.length && counts.every(v=>v!=null) ? counts.reduce<number>((a,v)=>a+(v??0),0) : null;
    return {falling:falling.length,rising:rising.length,available:shared.some(r=>signals(r)[i].detail!=null),population:sum};
  });
  const visibleProfiles = flagCounts.map((count,i)=>({ ...count, label:groupLabels[i], key:groupKeys[i], index:i })).filter(p=>p.available);
  const chartMax = Math.max(1,...visibleProfiles.flatMap(p=>[p.falling,p.rising]));
  const selectedGroupIndex=groupKeys.indexOf(equityGroup);
  const matchesGroup=(row:Summary)=>selectedGroupIndex<0||signals(row)[selectedGroupIndex].flagged;
  const selectedSummary = currentSummaries.find(r => r.id === selected);
  const selectedCoverage = city === "Brussels" && selectedSummary && !selectedSummary.rankingEligible
    ? incomeCoverage[selectedSummary.code] : undefined;
  const coverageGap = selectedCoverage?.residents != null && selectedCoverage.considered != null
    ? selectedCoverage.residents - selectedCoverage.considered : null;
  const revealRow = (id: string) => {
    document.getElementById("ranking-row-"+id)?.scrollIntoView({block:"start",inline:"nearest",behavior:"smooth"});
  };
  const selectArea=(id:string)=>{
    if(!selected)setOverviewOpen(false);
    setSelected(id);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const panel=document.querySelector(".ranking-results > .full-table");
      panel?.scrollTo({top:0,behavior:"instant"});
      const card=document.querySelector(".ranking-selected-area");
      if(card&&(card.getBoundingClientRect().top<64||card.getBoundingClientRect().top>window.innerHeight-100))card.scrollIntoView({block:"start"});
    }));
  };
  const onMapSelect=(id:string,_point?:Point)=>{
    if(view==="cells"){setSelected(id);requestAnimationFrame(()=>revealRow(id));return;}
    const row=currentSummaries.find(r=>r.id===id); if(!row)return;
    const delta=neighbourhoodMovement.get(id)??0;
    const matchesMovement=movementFilter==="all"||(movementFilter==="up"?delta>0:delta<0);
    if(!matchesGroup(row)||!matchesMovement||(mapFocus==="unranked"&&row.rankingEligible)){
      setEquityGroup("all");setMovementFilter("all");
      if(row.rankingEligible)setMapFocus("all");
    }
    selectArea(id);
  };
  const printReceipt=()=>{
    const w=window.open("","_blank");if(!w)return;
    const weights=(s:Scenario)=>SCENARIO_WEIGHTS[s as keyof typeof SCENARIO_WEIGHTS]?.map(x=>Math.round(x*100)+"%").join(" / ")||"Equal thirds";
    const tr=(label:string,value:unknown)=>"<tr><th>"+escapeHtml(label)+"</th><td>"+escapeHtml(value)+"</td></tr>";
    const profile=visibleProfiles.map(f=>tr(f.label,f.falling+" lower priority · "+f.rising+" higher priority")).join("");
    const examples=[...movers].sort((a,b)=>(neighbourhoodMovement.get(a.id)??0)-(neighbourhoodMovement.get(b.id)??0)).slice(0,8).map(x=>escapeHtml(x.name)+" ("+previousSummaryRanks.get(x.id)+" → "+summaryRanks.get(x.id)+")").join("; ");
    w.document.write("<!doctype html><html><head><title>Decision Receipt</title><style>@page{size:A4;margin:13mm}body{font:12px Arial;color:#172274;max-width:760px;margin:auto}h1{font-size:30px;margin:6px 0}h2{font-size:15px;margin-top:16px;border-bottom:1px solid;padding-bottom:4px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:5px;border-bottom:1px solid #999;vertical-align:top}th{width:45%}p{line-height:1.35;white-space:pre-wrap}small{font-size:10px}</style></head><body><small>SPATIAL SENSITIVITY LAB · RESEARCH DEMONSTRATOR</small><h1>Decision Receipt</h1><p>"+escapeHtml(cityLabel(city))+" · "+escapeHtml(new Date().toISOString().slice(0,10))+"</p><table>"+tr("Reference",SCENARIOS[comparison].title+" · "+weights(comparison))+tr("Selected policy",SCENARIOS[scenario].title+" · "+weights(scenario))+tr("Weight order","Temperature / green deficit / lower income")+tr("Lower / higher priority",movers.length+" / "+risers.length)+tr("Not ranked",unrankedIds.length+" areas"+(unrankedPop==null?"":" · "+nfmt.format(unrankedPop)+" recorded residents"))+"</table><h2>Distribution checks</h2><table>"+profile+"</table><p>Examples of largest falls in rank: "+(examples||"None")+"</p><h2>What this choice prioritises</h2><p>"+escapeHtml(SCENARIOS[scenario].note)+"</p><small>Area-level diagnostic, not measured individual benefit or a funding allocation. Groups may overlap. Demographic figures do not represent community preferences.</small></body></html>");w.document.close();w.focus();setTimeout(()=>w.print(),200);
  };
  const movementCounts: Record<MovementFilter, number> = {all: neighbourhoodRows.length, up: 0, down: 0};
  for (const row of neighbourhoodRows) {
    if(!matchesGroup(row)){movementCounts.all--;continue;}
    const delta = neighbourhoodMovement.get(row.id);
    if (row.rankingEligible && delta != null && delta > 0) movementCounts.up++;
    else if (delta != null && delta < 0) movementCounts.down++;
  }
  const storyRows = neighbourhoodRows.filter((row) => {
    if(mapFocus==="unranked")return !row.rankingEligible;
    const delta = neighbourhoodMovement.get(row.id) ?? 0;
    return matchesGroup(row) && (movementFilter === "all" ||
      (movementFilter === "up" && delta > 0) ||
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

  const weightText=(s:Scenario)=>s==="priority_balanced"?"33⅓% / 33⅓% / 33⅓%":SCENARIO_WEIGHTS[s as keyof typeof SCENARIO_WEIGHTS]?.map(weight=>Math.round(weight*100)+"%").join(" / ");
  const scenarioPicker = (
    <div className="ranking-scenario-picker" aria-label="Compare scenarios">
      <label><span>From</span><select id="ranking-reference" value={comparison} onChange={e=>chooseComparison(e.target.value as Scenario)}>
        {PRIMARY_SCENARIOS.map(x=><option key={x} value={x}>{SCENARIOS[x].title}</option>)}
      </select></label>
      <button type="button" className="ranking-swap" onClick={swapScenarios} aria-label="Swap comparison scenarios" title="Swap scenarios">⇄</button>
      <label><span>To</span><select id="ranking-current" value={scenario} onChange={e=>chooseScenario(e.target.value as Scenario)}>
        {PRIMARY_SCENARIOS.map(x=><option key={x} value={x}>{SCENARIOS[x].title}</option>)}
      </select></label>
      <small className="ranking-weight-from"><b>{weightText(comparison)}</b></small>
      <small className="ranking-weight-to"><b>{weightText(scenario)}</b></small>
      <small className="ranking-weight-key">Temperature / green deficit / lower income</small>
    </div>
  );

  const selectedDelta=selectedSummary?neighbourhoodMovement.get(selectedSummary.id):undefined;
  const selectedProfiles=selectedSummary?signals(selectedSummary).map((signal,index)=>({...signal,index})).filter(signal=>signal.flagged):[];
  const selectedAreaCard = selectedSummary && (
                <section className={`ranking-selected-area ${selectedSummary.rankingEligible?"":"coverage-alert"}`} aria-label="Selected neighbourhood" aria-live="polite">
                  <div className="ranking-selected-heading">
                    <div><small>{selectedSummary.rankingEligible?"SELECTED AREA":"DATA GAP · NOT RANKED"}</small><h2>{selectedSummary.name}</h2></div>
                    <button type="button" className="ranking-overview-toggle" aria-expanded={!showDetails&&overviewOpen} aria-controls="ranking-neighbourhood-overview" onClick={()=>{if(showDetails){setShowDetails(false);setOverviewOpen(true);}else setOverviewOpen(open=>!open);}}>{!showDetails&&overviewOpen?"Hide neighborhood overview":"Show neighborhood overview"}</button>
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
                      <div className="ranking-area-movement">
                        <b>#{previousSummaryRanks.get(selectedSummary.id)??"—"} → #{summaryRanks.get(selectedSummary.id)??"—"}</b>
                        <span className={selectedDelta!=null&&selectedDelta<0?"equity-risk":selectedDelta!=null&&selectedDelta>0?"equity-gain":""}>{selectedDelta==null?"Not comparable":selectedDelta===0?"Same priority":Math.abs(selectedDelta)+(selectedDelta<0?" places lower":" places higher")}</span>
                      </div>
                      <p>{selectedDelta==null?"This area has no comparable rank in the two scenarios.":selectedDelta<0?"Under the selected policy, this area would be considered later.":selectedDelta>0?"Under the selected policy, this area would be considered earlier.":"The change of policy does not move this area in the ranking."}</p>
                      <h3>{selectedDelta!=null&&selectedDelta<0?"Who might be left behind here?":"Area profile"}</h3>
                      {selectedProfiles.length>0?<ul className="ranking-area-stats">{selectedProfiles.map(x=>{
                        const n=groupCount(selectedSummary,x.index);
                        return <li key={x.label}><span>{x.label}</span><b>{x.detail}</b>{n!=null&&<small>≈{nfmt.format(n)} {x.index===3?"households":x.index===1?"children":x.index===2?"older residents":"people"}</small>}</li>;
                      })}</ul>:<p>No low-income or high-share group is flagged by the available profiles.</p>}
                      <small className="ranking-area-note">Area-level profiles, not observed individual harm.</small>
                    </>
                  )}
                </section>
              );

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
        </h1>
        <div>
          <b>{count}</b>
          <span>{view === "neighbourhoods" ? "neighbourhoods" : "eligible cells"} ranked</span>
          {view === "neighbourhoods" && excludedNeighbourhoodCount > 0 && (
            <small>{excludedNeighbourhoodCount} areas unranked because of missing data</small>
          )}
        </div>
      </section>
      
      <section className="rankings-controls ranking-compact-controls">
        <fieldset>
          <legend>City</legend>
          {CITIES.map((x) => (
            <button
              key={x}
              className={x === city ? "active" : ""}
              onClick={() => {
                setCity(x);
                const url = new URL(window.location.href);
                url.searchParams.set("city", x);
                window.history.replaceState(null, "", url);
                setView("neighbourhoods");
                
                setEquityGroup("all");setMapFocus("all");
                setMovementFilter("all");
                setSelected("");
              }}
            >
              {x === "Brussels" ? "Brussels region" : x}
            </button>
          ))}
        </fieldset>
        <button type="button" className="ranking-details-toggle" aria-pressed={showDetails} onClick={() => {setShowDetails(!showDetails);if(!showDetails){setMapFocus("all");resetProfileFilter();}}}>
          {showDetails ? "Hide detailed columns" : "Show detailed columns"}
        </button>
      </section>
      <div className="ranking-pilot-toolbar ranking-focus-toolbar">
        <div className="ranking-focus-options" role="group" aria-label="Map focus">
          <button type="button" aria-pressed={mapFocus==="all"} onClick={()=>chooseMapFocus("all")}>All neighbourhoods</button>
          <button type="button" aria-pressed={mapFocus==="unranked"} onClick={()=>chooseMapFocus("unranked")}>Unranked neighbourhoods</button>
        </div>
        <button type="button" className="ranking-receipt-download" onClick={printReceipt} disabled={!shared.length}>Decision Receipt (PDF)</button>
      </div>
      <section ref={splitRef} style={{"--ranking-map-width":mapWidth+"%"} as CSSProperties} data-resizing={resizing} className={`ranking-results ${view} ${showDetails ? "show-details" : view === "neighbourhoods" ? "story-columns" : "summary-columns"} ${data&&neighbourhoodData?"ranking-split-ready":""}`}>
        {data && neighbourhoodData && (
          <RankingMap
            city={city}
            scenario={scenario}
            view={view}
            selected={selected}
            onSelect={onMapSelect}
            cellLabels={cellLabels}
            lensIds={mapFocus==="unranked"?unrankedIds:!showDetails&&view==="neighbourhoods"&&(equityGroup!=="all"||movementFilter!=="all")?storyRows.map(r=>r.id):null}
            focus={mapFocus}
          />
        )}
        {data&&neighbourhoodData&&<div className="ranking-split-handle" role="separator" aria-label="Resize map and results" aria-orientation="vertical" aria-valuemin={25} aria-valuemax={70} aria-valuenow={Math.round(mapWidth)} tabIndex={0} title="Drag to resize map"
          onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);setResizing(true);}}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))resizeAt(e.clientX);}}
          onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);setResizing(false);}}
          onLostPointerCapture={()=>setResizing(false)}
          onKeyDown={e=>{if(["ArrowLeft","ArrowRight","Home","End"].includes(e.key)){e.preventDefault();resizeSplit(e.key==="Home"?25:e.key==="End"?70:mapWidth+(e.key==="ArrowLeft"?-3:3));}}}><span aria-hidden="true">⋮</span></div>}
        {error ? (
          <div className="ranking-status error">{error}</div>
        ) : !data || !neighbourhoodData ? (
          <div className="ranking-status">Loading full city ranking…</div>
        ) : view === "neighbourhoods" && !showDetails ? (
          <div className="full-table ranking-story-panel">
            {scenarioPicker}
            <div className="ranking-story-controls">
              {selectedAreaCard}
              <div id="ranking-neighbourhood-overview" className={selectedAreaCard?"ranking-overview-expanded":undefined} hidden={!!selectedAreaCard&&!overviewOpen}>
              {mapFocus==="all"&&<div className="ranking-story-filters" role="group" aria-label="Filter by model rank movement">
                {MOVEMENT_FILTERS.map(({value, title}) => (
                  <button type="button" key={value} aria-pressed={movementFilter === value} onClick={() => setMovementFilter(value)}>
                    {title} <span>{movementCounts[value]}</span>
                  </button>
                ))}
              </div>}
              {equityGroup!=="all"&&mapFocus==="all"&&<div className="ranking-active-filter" role="status"><span>{groupLabels[selectedGroupIndex]} · {movementFilter==="down"?"Lower priority":movementFilter==="up"?"Higher priority":"All movements"}</span><button type="button" onClick={resetMovement} aria-label="Clear profile filter">×</button></div>}
              {mapFocus==="unranked"&&<section className="ranking-focus-result" aria-label="Who is invisible">
                <h2>Who is not ranked?</h2>
                <div className="ranking-focus-numbers"><span><b>{unrankedIds.length}</b> areas</span><span><b>{unrankedPop==null?"—":nfmt.format(unrankedPop)}</b> recorded residents</span></div>
                <p>Click a grey area to see its population and missing data.</p>
              </section>}
              {scenario !== comparison && shared.length > 0 && mapFocus==="all" && (
                <section className="ranking-impact" aria-label="Who moves up or down">
                  <h2>Neighbourhoods moving up or down</h2>
                  <small className="ranking-chart-hint">Click a bar to see those neighbourhoods on the map and in the table.</small>
                  <div className="ranking-impact-totals" aria-label="Neighbourhood movement">
                    <div className="impact-exits"><b>{movers.length}</b><span>neighbourhoods move down</span></div>
                    <div className="impact-gains"><b>{risers.length}</b><span>neighbourhoods move up</span></div>
                    <div className="impact-unchanged"><b>{shared.length-movers.length-risers.length}</b><span>unchanged</span></div>
                  </div>
                  {visibleProfiles.length>0&&<div className="ranking-distribution diverging-distribution" role="group" aria-label="Neighbourhood movement by area profile">
                    <div className="diverging-head"><span>Area profile</span><span className="diverging-down-label">Neighbourhoods down</span><span className="diverging-up-label">Neighbourhoods up</span></div>
                    {visibleProfiles.map(p=><div className="diverging-row" key={p.key}>
                      <div className="distribution-label"><button type="button" className="ranking-profile-label" aria-pressed={equityGroup===p.key&&movementFilter==="all"} onClick={()=>filterProfile(p.key,"all")}>{p.label}</button>{p.population!=null&&<small>≈{nfmt.format(p.population)} {p.index===3?"households":p.index===1?"children":p.index===2?"older residents":"people"} in areas moving down</small>}</div>
                      <button type="button" className="diverging-side diverging-down" disabled={!p.falling} aria-label={p.label+": "+p.falling+" neighbourhoods move down"} aria-pressed={equityGroup===p.key&&movementFilter==="down"} onClick={()=>filterProfile(p.key,"down")}><b>{p.falling}</b><span className="diverging-track" aria-hidden="true"><i style={{width:100*p.falling/chartMax+"%"}}/></span></button>
                      <button type="button" className="diverging-side diverging-up" disabled={!p.rising} aria-label={p.label+": "+p.rising+" neighbourhoods move up"} aria-pressed={equityGroup===p.key&&movementFilter==="up"} onClick={()=>filterProfile(p.key,"up")}><span className="diverging-track" aria-hidden="true"><i style={{width:100*p.rising/chartMax+"%"}}/></span><b>{p.rising}</b></button>
                    </div>)}
                  </div>}
                </section>
              )}
              {scenario === comparison && mapFocus==="all" && <p>Choose a different reference to compare priorities.</p>}
              {showBrusselsCoverage && (
                <details className="ranking-coverage-note" key={mapFocus} open={mapFocus==="unranked"||undefined}>
                  <summary>{mapFocus==="unranked"?"Why are these areas unranked?":<><b>19,023 residents</b> · 29 unranked areas</>}</summary>
                  <div className="ranking-unranked-chart" role="group" aria-label="Recorded residents in unranked Brussels areas by reason">
                    <div className="ranking-unranked-bar" role="img" aria-label="7,982 residents in 27 areas without published income; 11,041 residents in 2 areas with incomplete green data">
                      <span style={{width:7982/19023*100+"%"}}><b>7,982</b></span><span style={{width:11041/19023*100+"%"}}><b>11,041</b></span>
                    </div>
                    <div className="ranking-unranked-legend"><div><i/><span><b>27 areas</b><br/>Income not published</span></div><div><i/><span><b>2 areas</b><br/>Incomplete green data</span></div></div>
  
                  </div>
                </details>
              )}
              </div>
            </div>
            <table className="ranking-story-table" aria-label="Neighbourhood rank changes and profiles">
              <thead>
                <tr>
                  <th scope="col">Neighbourhood</th>
                  <th scope="col">Rank<br/><small>{SCENARIOS[comparison].title} → {SCENARIOS[scenario].title}</small></th>
                  <th scope="col">Area profile</th>
                </tr>
              </thead>
              <tbody>
                {storyRows.map((row) => {
                  const delta = neighbourhoodMovement.get(row.id);
                  const text = !row.rankingEligible ? row.incomeEur == null ? "Income not published" : "Incomplete green data" : "";
                  const profiles = row.rankingEligible ? signals(row).filter(x=>x.flagged):[];
                  const counts = city === "Brussels" && !row.rankingEligible ? incomeCoverage[row.code] : undefined;
                  const publicPopulation=groups[row.id]?.population;
                  return (
                    <tr key={row.id} id={"ranking-row-"+row.id} className={`${selected === row.id ? "selected " : ""}${row.rankingEligible ? "" : "limited"}`} onClick={() => selectArea(row.id)}>
                      <td><button type="button" className="cell-link ranking-area-link" onClick={e=>{e.stopPropagation();selectArea(row.id);}} aria-pressed={selected === row.id}>{row.name}</button></td>
                      <td className="rank-cell">
                        {row.rankingEligible?<><b>{previousSummaryRanks.get(row.id) ?? "—"} → {summaryRanks.get(row.id) ?? "—"}</b><small className={delta!=null&&delta<0?"equity-risk":delta!=null&&delta>0?"equity-gain":""}>{delta==null?"":delta===0?"Unchanged":Math.abs(delta)+(delta>0?" up":" down")}</small></>:<b>Not ranked</b>}
                      </td>
                      <td>
                        {!row.rankingEligible ? <><b>{counts?.residents!=null?nfmt.format(counts.residents)+" residents":publicPopulation!=null?nfmt.format(publicPopulation)+" residents":""}</b><small className="ranking-gap-reason">{text}</small></>:profiles.length?profiles.map(x=><small className="ranking-gap-reason" key={x.label}>{x.label} · {x.detail}</small>):<span className="ranking-profile-none">—</span>}
                      </td>
                    </tr>
                  );
                })}
                {!storyRows.length && <tr><td colSpan={3}>No neighbourhoods match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
        ) : view === "neighbourhoods" ? (
          <div className="full-table">
            {scenarioPicker}
            {selectedAreaCard&&<div className="ranking-story-controls">{selectedAreaCard}</div>}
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
                      key={r.id} id={"ranking-row-"+r.id}
                      className={`${selected === r.id ? "selected " : ""}${r.rankingEligible ? "" : "limited"}`}
                      onClick={() => selectArea(r.id)}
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
            {scenarioPicker}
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
      <details className="ranking-notes">
        <summary>Method, sources &amp; limitations</summary>
        <div className="ranking-notes-body">
        <p>Group profiles flag the lowest quarter of area median incomes or highest quarter of demographic shares, within each city. Counts refer to neighbourhoods and groups can overlap; population figures describe these areas, not measured individual harm. Unranked residents are not necessarily excluded from the income statistic. <a href="/data/ranking-equity-method.md">Equity and coverage data notes</a>.</p>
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
