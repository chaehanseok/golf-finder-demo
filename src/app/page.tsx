// app/page.tsx
"use client"; // 꼭 맨 위에 추가 (useState, useEffect 사용하니까 필요)

import React, { useEffect, useMemo, useState } from "react";
import { MapPin, Navigation2, Star, Clock, LocateFixed, Compass, Plus, X, Search, Camera, ChevronRight } from "lucide-react";
import { motion } from "framer-motion";

// ---------------- Mock data ----------------
const mockCourses = [
  { id: "anyang-east", name: "안양CC / East", lat: 37.389, lon: 126.95, region: "수도권 남부", score: { tee: 3.8, fairway: 4.2, rough: 3.6, green: 4.4 }, freshHours: 6 },
  { id: "lake-wood", name: "레이크우드CC", lat: 37.44, lon: 127.23, region: "수도권 동부", score: { tee: 3.9, fairway: 3.5, rough: 3.7, green: 4.0 }, freshHours: 12 },
  { id: "sky72", name: "SKY72", lat: 37.46, lon: 126.44, region: "인천/서부", score: { tee: 4.2, fairway: 4.0, rough: 3.8, green: 4.5 }, freshHours: 2 },
];

// 코스별 진행중 이벤트 (데모)
const mockEvents: Record<string, { title: string; start: string; end: string; content?: string }[]> = {
  "anyang-east": [
    { title: "가을 그린피 세일", start: "2025-09-01", end: "2025-09-30", content: "9월 한달간 주중 그린피 20% 할인" },
    { title: "주중 오전 2인 특가", start: "2025-09-10", end: "2025-10-10", content: "주중 오전 7~9시 2인 라운드 특별가 제공" },
  ],
  "lake-wood": [ { title: "신규회원 웰컴팩", start: "2025-08-01", end: "2025-12-31", content: "신규회원 가입 시 웰컴팩 증정" } ],
  "sky72": [],
};

// 간단 리뷰 데이터 (최신 정렬)
const mockReviews: Record<string, { id: string; when: string; area: "티박스"|"페어웨이"|"러프"|"그린"; score: number; memo?: string }[]> = {
  "anyang-east": [
    { id: "r1", when: "2025-08-28 10:12", area: "그린", score: 4.6, memo: "속도 일정, 스파이크 자국 거의 없음" },
    { id: "r2", when: "2025-08-27 14:20", area: "페어웨이", score: 4.1 },
  ],
  "lake-wood": [ { id: "r3", when: "2025-08-26 09:01", area: "티박스", score: 3.7, memo: "티박스 정비 필요" } ],
  "sky72": [ { id: "r4", when: "2025-08-25 07:45", area: "러프", score: 3.9 } ],
};

const timeBuckets = [30, 60, 90, 120]; // 분
const regions = ["전체", "수도권 남부", "수도권 동부", "인천/서부", "강원", "충청", "영남", "호남"];

function formatScore(s: number) { return s.toFixed(1); }
function overallScore(s: { tee: number; fairway: number; rough: number; green: number }) { return (s.green*0.4 + s.fairway*0.3 + s.tee*0.2 + s.rough*0.1).toFixed(1); }

// ---------------- Directions (데모: 실패 시 기본값) ----------------
async function getTravelTimeMinutes(from: { lat: number; lon: number }, to: { lat: number; lon: number }) {
  const isKR = (typeof navigator !== 'undefined' && navigator.language?.startsWith("ko")) || (typeof window !== 'undefined' && window.location.hostname.endsWith(".kr"));
  try {
    if (isKR) {
      const res = await fetch(`https://apis-navi.kakaomobility.com/v1/directions?origin=${from.lon},${from.lat}&destination=${to.lon},${to.lat}&priority=RECOMMEND`, { headers: { Authorization: `KakaoAK ${process.env.NEXT_PUBLIC_KAKAO_REST_KEY}` } });
      const json = await res.json();
      return Math.round(json.routes?.[0]?.summary?.duration / 60);
    } else {
      const res = await fetch(`https://maps.googleapis.com/maps/api/directions/json?origin=${from.lat},${from.lon}&destination=${to.lat},${to.lon}&key=${process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY}`);
      const json = await res.json();
      return Math.round(json.routes?.[0]?.legs?.[0]?.duration?.value / 60);
    }
  } catch { return 60; }
}

// ---------------- LocalStorage helpers ----------------
const SAVED_PLACES_KEY = "gf_saved_places_v1";
const ANON_ID_KEY = "gf_anon_id_v1";
const DRAFT_KEY_PREFIX = "gf_review_draft_"; // draft per anonId

function loadPlaces(): SavedPlace[] { try { const raw = localStorage.getItem(SAVED_PLACES_KEY); return raw ? (JSON.parse(raw) as SavedPlace[]) : []; } catch { return []; } }
function savePlaces(list: SavedPlace[]) { localStorage.setItem(SAVED_PLACES_KEY, JSON.stringify(list)); }
function getOrCreateAnonId() { let id = localStorage.getItem(ANON_ID_KEY); if (!id) { id = crypto.getRandomValues(new Uint32Array(4)).join("-"); localStorage.setItem(ANON_ID_KEY, id); } return id; }

interface SavedPlace { id: string; label: string; lat: number; lon: number; }


export default function GolfFinderUI() {
  // identity & places
  const [anonId, setAnonId] = useState("");
  const [usingCurrent, setUsingCurrent] = useState(true);
  const [currentPos, setCurrentPos] = useState<{ lat: number; lon: number } | null>(null);
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);

  // filters
  const [minScore, setMinScore] = useState("3.0");
  const [useDistance, setUseDistance] = useState(false); // 거리기반 추천 여부 토글
  const [selectedBucket, setSelectedBucket] = useState<number | 'ALL'>('ALL');
  const [region, setRegion] = useState("전체");
  const [distances, setDistances] = useState<Record<string, number>>({});

  // address search (Kakao)
  const [showAddPlace, setShowAddPlace] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);

  // detail & event modal
  const [openCourseId, setOpenCourseId] = useState<string| null>(null);
  const [showEventForm, setShowEventForm] = useState(false);
  const [eventForm, setEventForm] = useState({ title: "", start: "", end: "", content: "" });
  const [activeEvent, setActiveEvent] = useState<{ title: string; start: string; end: string; content?: string } | null>(null);

  // upload modal
  const [showUpload, setShowUpload] = useState(false);
  const [uploadRows, setUploadRows] = useState<{ fileName: string; courseId: string; hole: string; area: "티박스"|"페어웨이"|"러프"|"그린" }[]>([]);
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);

  // init
  useEffect(() => {
    setAnonId(getOrCreateAnonId());
    setPlaces(loadPlaces());
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((pos) => setCurrentPos({ lat: pos.coords.latitude, lon: pos.coords.longitude }), () => setCurrentPos(null), { enableHighAccuracy: true, timeout: 7000 });
    }
  }, []);

  // derive origin
  const origin = useMemo(() => {
    if (!useDistance) return null; // 거리추천 OFF 이면 미사용
    if (usingCurrent && currentPos) return currentPos;
    const p = places.find((p) => p.id === selectedPlaceId);
    return p ? { lat: p.lat, lon: p.lon } : null;
  }, [useDistance, usingCurrent, currentPos, selectedPlaceId, places]);

  // recompute travel times when needed
  useEffect(() => { async function updateTimes() { if (!origin) { setDistances({}); return; } const newDistances: Record<string, number> = {}; for (const c of mockCourses) { newDistances[c.id] = await getTravelTimeMinutes(origin, { lat: c.lat, lon: c.lon }); } setDistances(newDistances); } updateTimes(); }, [origin]);

  // filtering logic
  const filtered = useMemo(() => {
    let list = [...mockCourses];
    if (region !== "전체") list = list.filter((c) => c.region === region);
    if (useDistance && origin && selectedBucket !== 'ALL') list = list.filter((c) => (distances[c.id] ?? 999) <= (selectedBucket as number));
    list = list.filter((c) => parseFloat(overallScore(c.score)) >= parseFloat(minScore));
    list.sort((a, b) => a.freshHours - b.freshHours || parseFloat(overallScore(b.score)) - parseFloat(overallScore(a.score)));
    return list;
  }, [region, origin, selectedBucket, distances, minScore, useDistance]);

  // Kakao address search
  async function searchAddress() {
    try {
      const res = await fetch(`https://dapi.kakao.com/v2/local/search/address.json?query=${encodeURIComponent(query)}`, { headers: { Authorization: `KakaoAK ${process.env.NEXT_PUBLIC_KAKAO_REST_KEY}` } });
      const json = await res.json();
      setSearchResults(json.documents || []);
    } catch {}
  }

  function addPlaceFromResult(doc: any) {
    const lat = parseFloat(doc.y);
    const lon = parseFloat(doc.x);
    const newPlace: SavedPlace = { id: crypto.getRandomValues(new Uint32Array(4)).join("-"), label: newLabel || (doc.road_address?.address_name || doc.address_name), lat, lon };
    const next = [...places, newPlace];
    setPlaces(next);
    savePlaces(next);
    setShowAddPlace(false);
    setNewLabel("");
    setQuery("");
    setSearchResults([]);
  }

  function removePlace(id: string) { const next = places.filter((p) => p.id !== id); setPlaces(next); savePlaces(next); if (selectedPlaceId === id) setSelectedPlaceId(null); }

  // draft helpers (local draft by anonId)
  function saveDraft() {
    const key = DRAFT_KEY_PREFIX + anonId;
    const payload = { files: uploadRows, memo, ts: Date.now() };
    localStorage.setItem(key, JSON.stringify(payload));
  }
  function loadDraft() {
    const key = DRAFT_KEY_PREFIX + anonId; const raw = localStorage.getItem(key); if (!raw) return;
    try { const d = JSON.parse(raw); setUploadRows(d.files || []); setMemo(d.memo || ""); } catch {}
  }
  function clearDraft() { localStorage.removeItem(DRAFT_KEY_PREFIX + anonId); }

  // upload handlers
  function onPickFiles(list: FileList | null) {
    if (!list) return;
    const arr = Array.from(list);
    // 데모: 기본 추천값(첫 코스, 아웃1, 그린) 세팅
    const defaults = arr.map((f) => ({ fileName: f.name, courseId: mockCourses[0].id, hole: "OUT-1", area: "그린" as const }));
    setUploadRows(defaults);
  }

  function validateBeforeSave() {
    // 단일 코스만 허용
    const setCourse = new Set(uploadRows.map(r => r.courseId));
    if (setCourse.size > 1) {
      setError("복수 코스의 등록은 불가합니다. 단일 코스로만 등록해주세요.");
      return false;
    }
    setError(null);
    return true;
  }

  function saveAll() {
    if (!validateBeforeSave()) return;
    // TODO: 업로드 API 호출
    clearDraft();
    setShowUpload(false);
  }

  // UI helpers
  function courseName(cid: string) { return mockCourses.find(c => c.id === cid)?.name || "코스 선택"; }

  return (
    <div className="mx-auto max-w-md p-4 pb-28 font-sans">
      {/* Header */}
      <div className="flex items-center justify-between py-2">
        <div className="text-xl font-bold">가까운 골프장 추천</div>
        <div className="text-xs text-gray-500">익명ID: {anonId.slice(0, 8)}</div>
      </div>

      {/* 최소 평점 (최상단) */}
      <div className="mt-2 rounded-2xl border bg-white p-3 shadow-sm">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Star className="h-4 w-4" /> 최소 평점</div>
        <select className="w-full rounded-xl border p-2 text-sm" value={minScore} onChange={(e) => setMinScore(e.target.value)}>
          <option value="1.0">1.0 ~ 1.9</option>
          <option value="2.0">2.0 ~ 2.9</option>
          {Array.from({length: 21}, (_,i) => (3.0 + i*0.1).toFixed(1)).map(v => (
            <option key={v} value={v}>{v}{v !== "5.0" ? " 이상" : ""}</option>
          ))}
        </select>
        {/* 거리기반 추천 여부 토글 */}
        <div className="mt-3 flex items-center justify-between rounded-xl border p-2">
          <div className="text-sm font-medium">거리기반 추천 사용</div>
          <button className={`rounded-full px-3 py-1 text-sm ${useDistance ? 'bg-green-600 text-white' : 'bg-gray-100'}`} onClick={() => setUseDistance(!useDistance)}>{useDistance ? '사용 중' : '끄기'}</button>
        </div>
        <div className="mt-1 text-xs text-gray-500">* 끄면 평점/지역 기반만으로 추천합니다.</div>
      </div>

      {/* 출발지 & 이동시간 (거리기반일 때만 표시) */}
      {useDistance && (
        <>
          {/* 출발지 선택 */}
          <div className="mt-3 rounded-2xl border bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><MapPin className="h-4 w-4" /> 출발지</div>
            <div className="flex flex-wrap items-center gap-2">
              <button className={`flex items-center gap-1 rounded-full border px-3 py-1 text-sm ${usingCurrent ? "border-green-600 bg-green-50" : ""}`} onClick={() => setUsingCurrent(true)}><LocateFixed className="h-4 w-4" /> 현재 위치</button>
              {places.map((p) => (
                <div key={p.id} className="flex items-center gap-1">
                  <button className={`rounded-full border px-3 py-1 text-sm ${!usingCurrent && selectedPlaceId === p.id ? "border-green-600 bg-green-50" : ""}`} onClick={() => { setUsingCurrent(false); setSelectedPlaceId(p.id); }}><Compass className="mr-1 inline h-4 w-4" /> {p.label}</button>
                  <button className="rounded-full p-1 text-gray-400 hover:text-red-500" onClick={() => removePlace(p.id)}><X className="h-4 w-4" /></button>
                </div>
              ))}
              <button className="flex items-center gap-1 rounded-full border px-3 py-1 text-sm" onClick={() => setShowAddPlace(true)}><Plus className="h-4 w-4" /> 장소 추가</button>
            </div>
            {showAddPlace && (
              <div className="mt-3 grid grid-cols-1 gap-2 text-sm">
                <input className="rounded-xl border p-2" placeholder="라벨 (예: 집)" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
                <div className="flex gap-2">
                  <input className="flex-1 rounded-xl border p-2" placeholder="도로명/지번 주소 입력" value={query} onChange={(e) => setQuery(e.target.value)} />
                  <button className="rounded-xl bg-green-600 p-2 text-white" onClick={searchAddress}><Search className="h-4 w-4" /></button>
                </div>
                <div className="max-h-40 overflow-y-auto">
                  {searchResults.map((doc, idx) => (
                    <div key={idx} className="cursor-pointer border-b p-2 hover:bg-gray-50" onClick={() => addPlaceFromResult(doc)}>
                      {doc.road_address?.address_name || doc.address_name}
                    </div>
                  ))}
                </div>
                <button className="rounded-xl bg-gray-100 p-2" onClick={() => setShowAddPlace(false)}>취소</button>
              </div>
            )}
          </div>

          {/* 이동시간 버킷 */}
          <div className="mt-3 rounded-2xl border bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Clock className="h-4 w-4" /> 이동시간</div>
            <div className="flex flex-wrap gap-2">
              <button className={`rounded-full border px-3 py-1 text-sm ${selectedBucket === 'ALL' ? "border-green-600 bg-green-50" : ""}`} onClick={() => setSelectedBucket('ALL')}>전체</button>
              {timeBuckets.map((m) => (
                <button key={m} className={`rounded-full border px-3 py-1 text-sm ${selectedBucket === m ? "border-green-600 bg-green-50" : ""}`} onClick={() => setSelectedBucket(m)}>
                  ≤ {m / 60 < 1 ? `${m}분` : `${m / 60}시간`}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* 지역 필터 */}
      <div className="mt-3 overflow-x-auto">
        <div className="flex min-w-max gap-2">
          {regions.map((r) => (
            <button key={r} className={`whitespace-nowrap rounded-full border px-3 py-1 text-sm ${region === r ? "border-green-600 bg-green-50" : ""}`} onClick={() => setRegion(r)}>
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* 결과 리스트 */}
      <div className="mt-4 space-y-3">
        {filtered.map((c) => (
          <motion.div key={c.id} layout className="rounded-2xl border bg-white p-3 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-left text-base font-semibold text-gray-900">{c.name}</div>
                <div className="mt-1 flex items-center gap-2 text-xs text-gray-500">
                  <Navigation2 className="h-3.5 w-3.5" /> {(distances[c.id] ?? 0)}분 · {c.region}
                </div>
                {mockEvents[c.id] && mockEvents[c.id].length > 0 && (
                  <EventTicker items={mockEvents[c.id]} onPick={(ev) => setActiveEvent(ev)} />
                )}
              </div>
              <div className="flex items-center gap-1 rounded-full bg-green-50 px-2 py-1 text-sm font-semibold text-green-700">
                <Star className="h-4 w-4" /> {overallScore(c.score)}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center text-xs">
              {["티박스", "페어웨이", "러프", "그린"].map((k, idx) => (
                <div key={idx} className="rounded-xl border p-2">
                  <div className="text-[11px] text-gray-500">{k}</div>
                  <div className="mt-1 text-sm font-semibold">
                    {k === "티박스" && formatScore(c.score.tee)}
                    {k === "페어웨이" && formatScore(c.score.fairway)}
                    {k === "러프" && formatScore(c.score.rough)}
                    {k === "그린" && formatScore(c.score.green)}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
              <div>최근 업데이트 {c.freshHours}시간 전</div>
              <button className="text-green-700" onClick={() => setOpenCourseId(c.id)}>상세 보기 →</button>
            </div>
          </motion.div>
        ))}
        {filtered.length === 0 && (
          <div className="rounded-2xl border bg-white p-6 text-center text-sm text-gray-500">조건에 맞는 코스가 없습니다.</div>
        )}
      </div>

      {/* 상세 모달: 리뷰 목록 + 이벤트 입력 */}
      {openCourseId && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
          <div className="max-h-[85vh] w-full max-w-md rounded-t-2xl bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-lg font-bold">{courseName(openCourseId)}</div>
              <button className="text-sm text-gray-500" onClick={() => setOpenCourseId(null)}>닫기</button>
            </div>
            <div className="mb-3 flex items-center justify-between">
              <div className="text-sm font-semibold">누적 리뷰 (최신순)</div>
              <button className="rounded-full border px-3 py-1 text-sm" onClick={() => setShowEventForm(true)}>이벤트 입력</button>
            </div>
            <div className="max-h-[60vh] space-y-2 overflow-y-auto">
              {(mockReviews[openCourseId] || []).map(r => (
                <div key={r.id} className="rounded-xl border p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <div className="font-medium">{r.area}</div>
                    <div className="text-yellow-600">★ {r.score.toFixed(1)}</div>
                  </div>
                  <div className="mt-1 flex items-end justify-between text-xs">
                    <div className={`text-gray-700 ${r.memo ? '' : 'invisible'}`}>{r.memo || ' '}</div>
                    <div className="text-gray-500">{r.when}</div>
                  </div>
                </div>
              ))}
              {(!mockReviews[openCourseId] || mockReviews[openCourseId].length === 0) && (
                <div className="rounded-2xl border bg-white p-4 text-center text-sm text-gray-500">아직 리뷰가 없습니다.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 이벤트 입력 모달 */}
      {showEventForm && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
          <div className="w-full max-w-md rounded-t-2xl bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-lg font-bold">이벤트 입력</div>
              <button className="text-sm text-gray-500" onClick={() => setShowEventForm(false)}>닫기</button>
            </div>
            <div className="grid gap-2 text-sm">
              <input className="rounded-xl border p-2" placeholder="이벤트명" value={eventForm.title} onChange={e => setEventForm({ ...eventForm, title: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <input type="date" className="rounded-xl border p-2" value={eventForm.start} onChange={e => setEventForm({ ...eventForm, start: e.target.value })} />
                <input type="date" className="rounded-xl border p-2" value={eventForm.end} onChange={e => setEventForm({ ...eventForm, end: e.target.value })} />
              </div>
              <textarea className="min-h-24 rounded-xl border p-2" placeholder="이벤트 내용" value={eventForm.content} onChange={e => setEventForm({ ...eventForm, content: e.target.value })} />
              <div className="text-xs text-gray-500">입력자: 자동({anonId.slice(0,8)}) · 입력일시: 자동</div>
              <div className="mt-2 flex gap-2">
                <button className="flex-1 rounded-xl bg-green-600 py-2 text-white">저장</button>
                <button className="flex-1 rounded-xl bg-gray-100 py-2" onClick={() => setShowEventForm(false)}>취소</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 하단 리뷰 업로드 버튼 */}
      <div className="fixed bottom-4 left-0 right-0 z-40 flex justify-center">
        <button className="flex items-center gap-2 rounded-full bg-green-600 px-5 py-3 text-white shadow-lg" onClick={() => { setShowUpload(true); loadDraft(); }}>
          <Camera className="h-5 w-5" /> 리뷰 업로드
        </button>
      </div>

      {/* 업로드 모달 */}
      {showUpload && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
          <div className="max-h-[90vh] w-full max-w-md rounded-t-2xl bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-lg font-bold">리뷰 업로드</div>
              <button className="text-sm text-gray-500" onClick={() => setShowUpload(false)}>닫기</button>
            </div>

            <div className="grid gap-3 text-sm">
              <label className="cursor-pointer rounded-xl border p-3 text-left" htmlFor="file-input">일괄 업로드</label>
              <input id="file-input" type="file" accept="image/*" multiple className="hidden" onChange={(e) => onPickFiles(e.target.files)} />
              <textarea className="min-h-24 rounded-xl border p-2" placeholder="리뷰 코멘트 (선택)" value={memo} onChange={e => setMemo(e.target.value)} />

              {error && <div className="rounded-xl bg-red-50 p-2 text-xs text-red-600">{error}</div>}

              {/* 파일 행 */}
              <div className="max-h-[40vh] overflow-y-auto rounded-xl border">
                {uploadRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-1 gap-2 border-b p-2">
                    <div className="text-xs text-gray-500">{row.fileName}</div>
                    <div className="grid grid-cols-3 gap-2">
                      <select className="rounded-xl border p-2" value={row.courseId} onChange={e => setUploadRows(prev => prev.map((r,i) => i===idx ? { ...r, courseId: e.target.value } : r))}>
                        {mockCourses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      {/* 홀: 18홀 기준 OUT 1~9 / IN 10~18 */}
                      <select className="rounded-xl border p-2" value={row.hole} onChange={e => setUploadRows(prev => prev.map((r,i) => i===idx ? { ...r, hole: e.target.value } : r))}>
                        <optgroup label="아웃 (1~9)">
                          {Array.from({length:9}, (_,i)=>`OUT-${i+1}`).map(v => <option key={v} value={v}>{v.replace('OUT-','아웃 ')}번</option>)}
                        </optgroup>
                        <optgroup label="인 (10~18)">
                          {Array.from({length:9}, (_,i)=>`IN-${i+1}`).map(v => <option key={v} value={v}>{v.replace('IN-','인 ')}번</option>)}
                        </optgroup>
                      </select>
                      <select className="rounded-xl border p-2" value={row.area} onChange={e => setUploadRows(prev => prev.map((r,i) => i===idx ? { ...r, area: e.target.value as any } : r))}>
                        {(["그린","페어웨이","러프","티박스"] as const).map(a => <option key={a} value={a}>{a}</option>)}
                      </select>
                    </div>
                  </div>
                ))}
                {uploadRows.length === 0 && <div className="p-3 text-center text-xs text-gray-500">업로드할 사진을 선택하세요.</div>}
              </div>

              <div className="flex gap-2">
                <button className="flex-1 rounded-xl bg-green-600 py-2 text-white" onClick={saveAll}>저장</button>
                <button className="flex-1 rounded-xl bg-gray-100 py-2" onClick={saveDraft}>임시저장</button>
                <button className="flex-1 rounded-xl bg-gray-100 py-2" onClick={() => { setShowUpload(false); }}>취소</button>
              </div>
              <div className="text-xs text-gray-500">* 익명ID 기반 로컬 임시저장 지원</div>
            </div>
          </div>
        </div>
      )}

      {/* 이벤트 상세 모달 */}
      {activeEvent && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
          <div className="w-full max-w-md rounded-t-2xl bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-lg font-bold">{activeEvent.title}</div>
              <button className="text-sm text-gray-500" onClick={() => setActiveEvent(null)}>닫기</button>
            </div>
            <div className="mb-1 text-sm text-gray-700">{activeEvent.start} ~ {activeEvent.end}</div>
            <div className="text-sm">{activeEvent.content || "내용 없음"}</div>
          </div>
        </div>
      )}
    </div>
  );
}

// 이벤트 롤링 컴포넌트 (클릭 시 상세 팝업)
function EventTicker({ items, onPick }: { items: { title: string; start: string; end: string; content?: string }[]; onPick?: (ev: { title: string; start: string; end: string; content?: string }) => void }) {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    if (!items || items.length === 0) return;
    const id = setInterval(() => setIdx((p) => (p + 1) % items.length), 2500);
    return () => clearInterval(id);
  }, [items?.length]);
  if (!items || items.length === 0) return null;
  const it = items[idx];
  return (
    <div className="mt-2 overflow-hidden text-xs text-green-700">
      <div className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap underline-offset-2 hover:underline" role="button" onClick={() => onPick && onPick(it)} aria-label="이벤트 상세 보기">
        {it.title} · {it.start} ~ {it.end}
      </div>
    </div>
  );
}
