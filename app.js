"use strict";
/* 國家考試題庫複習系統
   中國科技大學　規劃與設計學院　建築系
   架構：封面 → 複習方式 → 年度 → 考試等別 → 應試科目 → 練習 */

const LS_KEY = "moex-exam-practice-v2";
const LS_KEY_OLD = "moex-cl-practice-v1";
const WRONG_THRESHOLD = 7;

let CATALOG = null, BANK = null, POOL = [], CUR = null, REC = [], HIST = {};
let SEL = { track:null, year:null, unit:null, subject:null };

/* ---------- 文字正規化：全形轉半形、去空白、統一大小寫 ---------- */
function norm(s){
  if(!s) return "";
  s = s.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  s = s.toLowerCase();
  s = s.replace(/[\s　]/g, "");
  s = s.replace(/[，。、；：（）()「」『』〔〕【】,.;:]/g, "");
  return s;
}

/* ---------- 評分：依得分要點做關鍵詞群比對 ---------- */
function grade(text, points){
  const t = norm(text);
  const detail = (points || []).map(p => {
    let hitGroups = 0;
    const missed = [];
    p.groups.forEach(g => {
      const ok = g.some(k => t.includes(norm(k)));
      if(ok) hitGroups++; else missed.push(g[0]);
    });
    return {label:p.label, hit:hitGroups >= p.min, hitGroups, need:p.min,
            total:p.groups.length, missed};
  });
  const hits = detail.filter(d => d.hit).length;
  const total = detail.length;
  const ratio = total ? hits / total : 0;
  const len = t.length;
  /* 普考取向之寬鬆評分：答題架構符合即給 50% 基本分，其餘 50% 依得分要點逐項累加。 */
  const BASE = 5;
  const structured = (len >= 60) && (hits >= 1);
  let score, base = 0, add = 0;
  if(structured){
    base = BASE; add = (10 - BASE) * ratio;
    score = Math.round(base + add);
  } else {
    score = Math.round(4 * ratio);
    if(len < 30) score = Math.min(score, 1);
    if(score === 0 && len >= 60) score = 1;
  }
  score = Math.max(0, Math.min(10, score));
  return {score, hits, total, detail, structured, base, add:Math.round(add * 10) / 10};
}

const BANDS = [
  [10, "架構完整、要點齊備，這份答案可以直接當成考場的書寫範本。"],
  [9, "架構完整，要點大致掌握，再補上未命中的項目就接近滿分。"],
  [7, "架構正確，主要要件已經寫到，把下面未命中的要點補進去即可再上一個層級。"],
  [5, "答題架構已經站穩，接著把法源條號與要件逐項補齊，分數會很快拉上來。"],
  [3, "方向可行，但論述偏片段；建議先寫出法規名稱與條號，再依要件分項展開。"],
  [1, "已經寫出零星關鍵詞；請照「法源→要件→體系關聯→實務例證」四段重新組織一次。"],
  [0, "先看過參考答案，再回頭把這一題重寫一次，會比硬想有效率。"]
];
function bandOf(s){ for(const b of BANDS){ if(s >= b[0]) return b[1]; } return BANDS[BANDS.length - 1][1]; }

/* ---------- 畫面切換 ---------- */
const V = {cover:"view-cover", track:"view-track", year:"view-year", unit:"view-unit",
           subject:"view-subject", start:"view-start", q:"view-q", r:"view-r", end:"view-end"};
function show(name){
  Object.values(V).forEach(id => document.getElementById(id).classList.add("hidden"));
  document.getElementById(V[name]).classList.remove("hidden");
  const front = ["cover","track","year","unit","subject"].includes(name);
  document.getElementById("siteHead").classList.toggle("hidden", front);
  document.getElementById("siteFoot").classList.toggle("hidden", name === "cover");
  window.scrollTo({top:0, behavior:"smooth"});
}
function el(id){ return document.getElementById(id); }
function esc(x){ return String(x).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])); }

/* ---------- 狀態保存 ---------- */
function save(){
  try{ localStorage.setItem(LS_KEY, JSON.stringify({rec:REC, done:POOL.done || [], hist:HIST, sel:keyOf()})); }catch(e){}
}
function load(){
  try{
    const raw = localStorage.getItem(LS_KEY) || localStorage.getItem(LS_KEY_OLD);
    return raw ? JSON.parse(raw) : null;
  }catch(e){ return null; }
}
function keyOf(){
  return SEL.track === "by-subject"
    ? "subject:" + (SEL.subject ? SEL.subject.name : "")
    : "year:" + (SEL.year ? SEL.year.roc : "") + "/" + (SEL.unit ? SEL.unit.id : "") + "/" + (SEL.subject ? SEL.subject.name : "");
}

/* ---------- 載入目錄 ---------- */
fetch("data/catalog.json")
  .then(r => { if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
  .then(d => {
    CATALOG = d;
    el("footSrc").textContent = d.meta.note || "";
    renderCredits();
    const st = load();
    if(st && st.hist) HIST = st.hist;
    show("cover");
  })
  .catch(err => {
    el("view-cover").innerHTML =
      '<h2>目錄載入失敗</h2><p>' + esc(err.message) +
      '</p><p style="font-size:1rem;color:var(--muted)">本頁需以 HTTP 方式開啟。請部署至 GitHub Pages，' +
      '或在本機專案資料夾執行 <code>python3 -m http.server 8000</code> 後開啟 <code>http://localhost:8000</code>。' +
      '直接以檔案總管雙擊 index.html 會因瀏覽器安全限制而無法讀取資料檔。</p>';
  });

/* ---------- 封面誌謝（固定內容，不隨年度異動） ---------- */
function renderCredits(){
  el("credits").innerHTML =
    '<div class="crrule"></div>' +
    '<p class="crtitle">感謝全系專、兼任老師參與</p>' +
    '<p class="crnames">特別感謝　陳俊安建築師、郭子文建築師、九樺出版社　提供題解編撰與繪製</p>';
}

/* ---------- 第一層：複習方式 ---------- */
function renderTracks(){
  const box = el("trackList"); box.innerHTML = "";
  CATALOG.tracks.forEach(t => {
    const b = document.createElement("button");
    b.className = "choice";
    let n = 0;
    if(t.id === "by-year"){
      t.years.forEach(y => (y.units || []).forEach(u => u.subjects.forEach(s => { if(s.status === "ready") n++; })));
    } else {
      n = (t.subjects || []).filter(s => s.status === "ready").length;
    }
    b.innerHTML = '<span class="pill">已開放 ' + n + ' 科</span><b>' + esc(t.name) + "</b><small>" + esc(t.desc) + "</small>";
    b.onclick = () => {
      SEL = {track:t.id, year:null, unit:null, subject:null};
      if(t.id === "by-year"){ renderYears(t); show("year"); }
      else { renderSubjectsFlat(t); show("subject"); }
    };
    box.appendChild(b);
  });
}

/* ---------- 第二層：年度 ---------- */
function renderYears(track){
  el("yearCrumb").textContent = track.name + "　·　" + track.desc;
  const box = el("yearList"); box.innerHTML = "";
  track.years.forEach(y => {
    const ready = (y.units || []).reduce((a,u) => a + u.subjects.filter(s => s.status === "ready").length, 0);
    const totalSubj = (y.units || []).reduce((a,u) => a + u.subjects.length, 0);
    const b = document.createElement("button");
    b.className = "choice";
    b.disabled = (y.status === "pending");
    b.innerHTML = "<b>" + esc(y.label) + "</b><small>" +
      (y.status === "pending" ? "題庫建置中，尚未開放"
        : ((y.units || []).length + " 個考試等別　共 " + totalSubj + " 科　已開放 " + ready + " 科")) + "</small>";
    if(!b.disabled){
      b.onclick = () => { SEL.year = y; renderUnits(y); show("unit"); };
    }
    box.appendChild(b);
  });
}

/* ---------- 第三層：考試等別 ---------- */
function renderUnits(year){
  el("unitCrumb").textContent = "依年度複習　·　" + year.label;
  const box = el("unitList"); box.innerHTML = "";
  year.units.forEach(u => {
    const ready = u.subjects.filter(s => s.status === "ready").length;
    const b = document.createElement("button");
    b.className = "choice";
    b.disabled = (ready === 0);
    b.innerHTML = '<span class="pill' + (ready ? '' : ' off') + '">' +
      (ready ? "已開放 " + ready + " 科" : "建置中") + "</span><b>" + esc(u.name) + "</b><small>" +
      u.subjects.map(s => s.name).join("、") + "</small>";
    if(!b.disabled){
      b.onclick = () => { SEL.unit = u; renderSubjects(u); show("subject"); };
    }
    box.appendChild(b);
  });
}

/* ---------- 第四層：應試科目 ---------- */
const MODE_LABEL = {
  essay:"文字申論，系統自動評分",
  review:"作圖或計算，對照參考解後自評",
  mcq:"測驗題，選答後立即判定對錯並顯示解析",
  mixed:"申論與作圖混合，分別自動評分與自評"
};
function renderSubjects(unit){
  el("subjCrumb").textContent = "依年度複習　·　" + SEL.year.label + "　·　" + unit.name;
  const bk = el("backToUnit");
  bk.classList.remove("hidden"); bk.dataset.to = "unit"; bk.textContent = "重新選擇考試等別";
  el("subjNote").textContent = CATALOG.meta.note;
  const box = el("subjList"); box.innerHTML = "";
  unit.subjects.forEach(s => {
    const b = document.createElement("button");
    b.className = "choice";
    b.disabled = (s.status !== "ready");
    b.innerHTML = '<span class="pill' + (s.status === "ready" ? '' : ' off') + '">' +
      (s.status === "ready" ? s.count + " 題" : "建置中") + "</span><b>" + esc(s.name) + "</b><small>" +
      (s.status === "ready" ? MODE_LABEL[s.mode] : "題庫建置中，尚未開放") + "</small>";
    if(!b.disabled) b.onclick = () => openSubject(s, SEL.year.label + "　" + unit.name + "　" + s.name);
    box.appendChild(b);
  });
}
function renderSubjectsFlat(track){
  el("subjCrumb").textContent = track.name + "　·　" + track.desc;
  const bk = el("backToUnit");
  bk.classList.remove("hidden"); bk.dataset.to = "track"; bk.textContent = "重新選擇複習方式";
  el("subjNote").textContent = "本區為單一科目跨年度題庫，與依年度複習各自獨立，互不影響。";
  const box = el("subjList"); box.innerHTML = "";
  track.subjects.forEach(s => {
    const b = document.createElement("button");
    b.className = "choice";
    b.disabled = (s.status !== "ready");
    b.innerHTML = '<span class="pill">' + s.count + ' 題</span><b>' + esc(s.name) + "</b><small>" + esc(s.desc || "") + "</small>";
    if(!b.disabled) b.onclick = () => openSubject(s, s.name);
    box.appendChild(b);
  });
}

/* ---------- 年度題庫包：同一年度只下載一次 ---------- */
const PACKS = {};
function loadPack(file){
  if(PACKS[file]) return PACKS[file];
  PACKS[file] = fetch(file)
    .then(r => { if(!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .catch(err => { delete PACKS[file]; throw err; });
  return PACKS[file];
}

/* ---------- 載入科目題庫 ---------- */
function openSubject(s, title){
  SEL.subject = s;
  el("headTitle").textContent = title;
  loadPack(s.file)
    .then(pack => {
      const d = s.key ? pack[s.key] : pack;
      if(!d) throw new Error("題庫缺漏：" + s.key);
      BANK = d;
      const m = d.meta || {};
      el("headSub").textContent = (m.exam || "") + (m.category ? "　" + m.category + "類科" : "") +
        "　共 " + d.questions.length + " 題";
      let info = "<p>本科目收錄 <b>" + d.questions.length + "</b> 題";
      if(m.source) info += "。<br><span style='color:var(--muted);font-size:1rem'>" + esc(m.source) + "</span>";
      info += "</p>";
      if(m.answer_note) info += '<div class="note">' + esc(m.answer_note) + "</div>";
      el("startInfo").innerHTML = info;
      initControls();
      const st = load();
      el("btnResume").disabled = !(st && st.rec && st.rec.length && st.sel === keyOf());
      show("start");
    })
    .catch(err => {
      alert("題庫載入失敗：" + err.message);
    });
}

/* ---------- 練習設定 ---------- */
function initControls(){
  const tags = new Set();
  BANK.questions.forEach(q => (q.law_tags || []).forEach(t => tags.add(t)));
  const ts = el("tagsel"); ts.innerHTML = "";
  [...tags].sort((a,b) => a.localeCompare(b,"zh-Hant")).forEach(t => {
    const n = BANK.questions.filter(q => (q.law_tags || []).includes(t)).length;
    const o = document.createElement("option");
    o.value = t; o.textContent = t + "（" + n + " 題）";
    ts.appendChild(o);
  });
  const ys = el("yearsel"); ys.innerHTML = '<option value="">全部年度</option>';
  [...new Set(BANK.questions.map(q => q.year_roc))].sort((a,b) => a - b).forEach(y => {
    const o = document.createElement("option");
    o.value = String(y); o.textContent = y + " 年";
    ys.appendChild(o);
  });
  const ss = el("selfScore"); ss.innerHTML = "";
  for(let i = 10; i >= 0; i--){
    const o = document.createElement("option");
    o.value = String(i); o.textContent = i + " 分";
    ss.appendChild(o);
  }
  ss.value = "7";

  const modeSel = el("mode");
  const sync = () => {
    const m = modeSel.value;
    el("tagWrap").classList.toggle("hidden", m !== "tag");
    const wi = el("wrongInfo");
    if(m === "wrong"){
      const n = wrongIds().length;
      wi.textContent = n ? ("目前有 " + n + " 題曾經未達 " + WRONG_THRESHOLD + " 分，將優先重出這些題目。")
                         : ("尚無錯題紀錄。請先以隨機出題模式作答，未達 " + WRONG_THRESHOLD + " 分的題目會自動進入錯題本。");
      wi.classList.remove("hidden");
    } else { wi.classList.add("hidden"); }
  };
  modeSel.onchange = sync; sync();
}
function wrongIds(){
  return Object.keys(HIST).filter(k => typeof HIST[k].last === "number" && HIST[k].last < WRONG_THRESHOLD);
}

/* ---------- 出題 ---------- */
function buildPool(){
  const m = el("mode").value, yr = el("yearsel").value;
  let qs = BANK.questions.slice();
  if(m === "tag"){
    const t = el("tagsel").value;
    qs = qs.filter(q => (q.law_tags || []).includes(t));
  } else if(m === "wrong"){
    const ids = wrongIds();
    qs = qs.filter(q => ids.includes(q.id));
  }
  if(yr) qs = qs.filter(q => String(q.year_roc) === yr);
  POOL = qs; POOL.done = [];
}
function pick(){
  const left = POOL.filter(q => !POOL.done.includes(q.id));
  const src = left.length ? left : (POOL.done = [], POOL);
  return src[Math.floor(Math.random() * src.length)];
}
function figHTML(src, caption){
  return '<figure class="qfig"><img src="' + esc(src) + '" alt="' + esc(caption) + '" loading="lazy">' +
         '<figcaption>' + esc(caption) + "</figcaption></figure>";
}
function tabHTML(t){
  if(!t || !t.rows || !t.rows.length) return "";
  let h = '<figure class="qtab"><table>';
  if(t.head && t.head.length){
    h += "<thead><tr>";
    t.head.forEach(c => { h += "<th>" + esc(c) + "</th>"; });
    h += "</tr></thead>";
  }
  h += "<tbody>";
  t.rows.forEach(r => {
    h += "<tr>";
    r.forEach(c => { h += "<td>" + esc(c).replace(/\n/g, "<br>") + "</td>"; });
    h += "</tr>";
  });
  h += "</tbody></table>";
  if(t.caption) h += "<figcaption>" + esc(t.caption) + "</figcaption>";
  return h + "</figure>";
}
function tabText(t){
  const L = [];
  if(t.caption) L.push("　" + t.caption);
  if(t.head && t.head.length) L.push("　" + t.head.join("｜"));
  (t.rows || []).forEach(r => L.push("　" + r.map(c => String(c).replace(/\n/g, " ")).join("｜")));
  return L;
}
function renderQ(){
  if(PENDING && PENDING.fixCand){ delete PENDING.fixCand; PENDING = null; save(); }
  CUR = pick();
  const m = el("qmeta"); m.innerHTML = "";
  const metaTags = [CUR.year_roc + " 年", "第 " + CUR.question_no + " 題"];
  if(CUR.mode !== "mcq") metaTags.push(CUR.points + " 分");   /* 測驗題不顯示配分 */
  metaTags.push(CUR.type);
  metaTags.forEach(t => { const s = document.createElement("span"); s.className = "tag"; s.textContent = t; m.appendChild(s); });
  (CUR.law_tags || []).forEach(t => {
    const s = document.createElement("span"); s.className = "tag plain"; s.textContent = t; m.appendChild(s);
  });
  el("qtext").textContent = CUR.question;

  const fb = el("qfigbox"); fb.innerHTML = "";
  if(CUR.question_image) fb.innerHTML = figHTML(CUR.question_image, "題目圖");
  (CUR.figures || []).filter(f => f.role === "question").forEach(f => { fb.innerHTML += figHTML(f.file, f.caption); });

  const note = el("qnote");
  if(CUR.mode === "review"){
    note.style.display = "block";
    note.textContent = "本題為作圖或計算題型。請於紙上作答，或在下方欄位寫下解題步驟與結果，送出後比對參考解並自行評分。";
  } else if(!CUR.graded){
    note.style.display = "block";
    note.textContent = "本題參考答案尚在建置中，送出後僅保留作答紀錄，不予評分。";
  } else { note.style.display = "none"; }

  const hb = el("qhint");
  if(CUR.hint){ hb.textContent = "提示：" + CUR.hint; hb.classList.remove("hidden"); }
  else { hb.classList.add("hidden"); }

  /* 選擇題：渲染選項 */
  const ob = el("optBox"); ob.innerHTML = ""; PICK = null;
  const isMcq = (CUR.mode === "mcq");
  ob.classList.toggle("hidden", !isMcq);
  el("essayBox").classList.toggle("hidden", isMcq);
  if(isMcq){
    ["A","B","C","D"].forEach(k => {
      if(!CUR.options || !CUR.options[k]) return;
      const b = document.createElement("button");
      b.className = "opt"; b.dataset.k = k;
      b.innerHTML = '<span class="lab">(' + k + ')</span><span>' + esc(CUR.options[k]) + "</span>";
      b.onclick = () => {
        PICK = k;
        [...ob.querySelectorAll(".opt")].forEach(x => x.classList.toggle("sel", x.dataset.k === k));
      };
      ob.appendChild(b);
    });
  }

  el("ansLabel").textContent = (CUR.mode === "review") ? "解題步驟與結果（可留空，於紙上作答）" : "作答區";
  el("btnSubmit").textContent = isMcq ? "送出答案" : ((CUR.mode === "review") ? "送出並顯示參考解" : "送出答案並評分");
  const ta = el("ans"); ta.value = ""; el("wc").textContent = "0";
  show("q");
  if(!isMcq) ta.focus();
  startTimer();
}

/* ---------- 計時 ---------- */
let TIMER = null, TLEFT = 0, TSET = 0;
function stopTimer(){ if(TIMER){ clearInterval(TIMER); TIMER = null; } }
function startTimer(){
  stopTimer();
  const e = el("timer");
  TSET = parseInt(el("timed").value, 10) || 0;
  if(!TSET){ e.textContent = ""; return; }
  TLEFT = TSET;
  const paint = () => {
    const mm = Math.floor(Math.abs(TLEFT) / 60), ss = Math.abs(TLEFT) % 60;
    e.textContent = (TLEFT < 0 ? "超時 " : "剩餘 ") + mm + ":" + String(ss).padStart(2, "0");
    e.style.color = TLEFT < 0 ? "var(--bad)" : (TLEFT < 180 ? "var(--warn)" : "var(--muted)");
  };
  paint();
  TIMER = setInterval(() => { TLEFT--; paint(); }, 1000);
}
el("ans").addEventListener("input", e => {
  el("wc").textContent = e.target.value.replace(/\s/g, "").length;
});

/* ---------- 送出 ---------- */
let PENDING = null, PICK = null;
function submit(){
  const isMcq = (CUR.mode === "mcq");
  if(isMcq && !PICK){ alert("請先選擇一個答案。"); return; }
  stopTimer();
  const text = isMcq ? ("選答 (" + PICK + ") " + (CUR.options[PICK] || "")) : el("ans").value;
  el("rmeta").innerHTML = el("qmeta").innerHTML;
  const isReview = (CUR.mode === "review");
  el("selfBox").classList.toggle("hidden", !isReview);
  el("ptBox").classList.toggle("hidden", isReview || isMcq);

  let res = null;
  if(isMcq){
    const ok = (PICK === CUR.answer) || CUR.all_correct === true ||
               (Array.isArray(CUR.partial_correct) && CUR.partial_correct.includes(PICK));
    el("scoreN").textContent = ok ? "答對" : "答錯";
    el("scoreN").classList.toggle("wrong", !ok);
    el("scoreUnit").classList.add("hidden");
    let band = ok ? "" : ("正確答案為 (" + CUR.answer + ")。");
    if(CUR.all_correct) band = "本題經考選部公告一律給分。";
    else if(Array.isArray(CUR.partial_correct)) band += "（本題公告答 " + CUR.partial_correct.join(" 或 ") + " 者均給分）";
    el("scoreBand").textContent = band;
    res = {score: ok ? 10 : 0, hits:null, total:null, detail:[], structured:true, base:0, add:0, mcqOk:ok};
  } else if(isReview){
    el("scoreN").classList.remove("wrong"); el("scoreUnit").classList.remove("hidden");
    el("scoreN").textContent = "—";
    el("scoreBand").textContent = "請比對下方參考解後自行評分。評分基準："
      + (CUR.scoring_rubric || []).map(r => r.band + " 分：" + r.criterion).join("　");
  } else if(CUR.graded){
    el("scoreN").classList.remove("wrong"); el("scoreUnit").classList.remove("hidden");
    res = grade(text, CUR.scoring_keywords);
    el("scoreN").textContent = res.score;
    const calc = res.structured
      ? "計分：架構基本分 " + res.base + " ＋ 要點分 " + res.add.toFixed(1) + "（命中 " + res.hits + " ／ " + res.total + " 項）"
      : "計分：字數或要點過少，尚未取得架構基本分（命中 " + res.hits + " ／ " + res.total + " 項）";
    el("scoreBand").textContent = bandOf(res.score) + "　" + calc;
  } else {
    el("scoreN").classList.remove("wrong"); el("scoreUnit").classList.remove("hidden");
    el("scoreN").textContent = "—";
    el("scoreBand").textContent = "本題尚未建立參考答案，不予評分。";
  }

  /* 選擇題：標示對錯 */
  if(isMcq){
    [...el("optBox").querySelectorAll(".opt")].forEach(b => {
      b.disabled = true; b.classList.remove("sel");
      const k = b.dataset.k;
      const isRight = (k === CUR.answer) || CUR.all_correct === true ||
                      (Array.isArray(CUR.partial_correct) && CUR.partial_correct.includes(k));
      if(isRight) b.classList.add("right");
      else if(k === PICK) b.classList.add("wrong");
    });
  }

  const ul = el("ptlist"); ul.innerHTML = "";
  if(res && res.detail && res.detail.length){
    res.detail.forEach(d => {
      const li = document.createElement("li");
      li.className = d.hit ? "hit" : "miss";
      let txt = d.label;
      if(!d.hit && d.missed.length) txt += "　→　未見：" + d.missed.slice(0, 4).join("、");
      li.innerHTML = '<span class="mk">' + (d.hit ? "✓" : "✗") + "</span>" + esc(txt);
      ul.appendChild(li);
    });
  }

  el("rsrc").textContent = "【法源】" + (CUR.legal_source || "（本題不涉特定法條）");

  const ra = el("refAns"); ra.innerHTML = "";
  if(CUR.mode === "mcq"){
    const h = document.createElement("p");
    h.innerHTML = "<b>正確答案：(" + esc(CUR.answer) + ")</b>";
    ra.appendChild(h);
    (CUR.explanation || "").split(/\n\n+/).forEach(p => {
      const e2 = document.createElement("p"); e2.textContent = p; ra.appendChild(e2);
    });
  } else if(CUR.reference_answer){
    CUR.reference_answer.split(/\n\n+/).forEach(p => {
      const e2 = document.createElement("p"); e2.textContent = p; ra.appendChild(e2);
    });
  } else {
    const e2 = document.createElement("p");
    e2.textContent = "參考答案建置中。建議依「法源→要件→體系關聯→實務例證」四段自行整理。";
    ra.appendChild(e2);
  }
  const ab = el("afigbox"); ab.innerHTML = "";
  if(CUR.answer_image) ab.innerHTML = figHTML(CUR.answer_image, "參考解圖");
  (CUR.figures || []).filter(f => f.role === "answer").forEach(f => { ab.innerHTML += figHTML(f.file, f.caption); });
  (CUR.answer_tables || []).forEach(t => { ab.innerHTML += tabHTML(t); });

  const ma = el("myAns"); ma.innerHTML = "";
  (text || "（未作答，於紙上作答）").split(/\n+/).forEach(p => {
    const e2 = document.createElement("p"); e2.textContent = p; ma.appendChild(e2);
  });

  if(!POOL.done.includes(CUR.id)) POOL.done.push(CUR.id);
  const entry = {
    id:CUR.id, year:CUR.year_roc, no:CUR.question_no, subject:CUR.subject,
    score: res ? res.score : null,
    hits: res ? res.hits : null, total: res ? res.total : null,
    chars: text.replace(/\s/g, "").length,
    secs: TSET ? (TSET - TLEFT) : null,
    missed: (res && res.detail) ? res.detail.filter(d => !d.hit).map(d => d.label) : [],
    self: isReview, mcq: isMcq, at: new Date().toISOString()
  };
  const fixData = buildFix(CUR, text, isMcq ? PICK : null, res, isMcq);
  if(isReview){ entry.fixCand = fixData; }
  else if(entry.score === null || entry.score < WRONG_THRESHOLD){ entry.fix = fixData; }
  REC.push(entry);
  PENDING = isReview ? entry : null;
  if(res){
    const h = HIST[CUR.id] || {n:0, best:null, last:null, missed:[]};
    h.n += 1; h.last = res.score;
    h.best = (h.best === null) ? res.score : Math.max(h.best, res.score);
    h.missed = res.detail.filter(d => !d.hit).map(d => d.label);
    HIST[CUR.id] = h;
  }
  save();
  show("r");
}
function saveSelfScore(){
  if(!PENDING) return;
  const v = parseInt(el("selfScore").value, 10);
  PENDING.score = v;
  if(v < WRONG_THRESHOLD){ PENDING.fix = PENDING.fixCand; } else { delete PENDING.fix; }
  delete PENDING.fixCand;
  el("scoreN").textContent = v;
  const h = HIST[PENDING.id] || {n:0, best:null, last:null, missed:[]};
  h.n += 1; h.last = v;
  h.best = (h.best === null) ? v : Math.max(h.best, v);
  HIST[PENDING.id] = h;
  save();
  const b = el("btnSelfSave"); const old = b.textContent;
  b.textContent = "已記錄"; setTimeout(() => { b.textContent = old; }, 1600);
}

/* ---------- 錯題訂正 ---------- */
function buildFix(q, text, pick, res, isMcq){
  const f = {
    no:q.question_no, year:q.year_roc, subject:q.subject, mode:q.mode,
    question:q.question, legal:q.legal_source || "",
    qimg:q.question_image || "", afigs:[]
  };
  if(q.answer_image) f.afigs.push({file:q.answer_image, caption:"參考解圖"});
  f.atabs = q.answer_tables || [];
  (q.figures || []).filter(x => x.role === "answer")
    .forEach(x => f.afigs.push({file:x.file, caption:x.caption || "參考解圖"}));
  (q.figures || []).filter(x => x.role === "question" && !f.qimg)
    .forEach(x => { f.qimg = x.file; });
  if(isMcq){
    f.options = q.options || {};
    f.pick = pick; f.answer = q.answer;
    f.explanation = q.explanation || "";
    f.partial = q.partial_correct || null;
    f.allc = (q.all_correct === true);
  } else {
    f.myAns = text || "";
    f.ref = q.reference_answer || "";
    f.missed = (res && res.detail) ? res.detail.filter(d => !d.hit).map(d => d.label) : [];
    f.points = q.scoring_points || [];
  }
  return f;
}
function wrongEntries(){
  return REC.filter(r => r.fix);
}
function fixHTML(){
  const ws = wrongEntries();
  if(!ws.length) return "";
  let h = '<section id="fixbox"><h3>錯題訂正（共 ' + ws.length + ' 題）</h3>' +
    '<p class="fixlead">以下為本次未達 ' + WRONG_THRESHOLD +
    ' 分之題目，一併附上正確答案、解析與法源，供課後複習。</p>';
  ws.forEach((r, i) => {
    const f = r.fix;
    h += '<article class="fixitem"><h4>訂正 ' + (i + 1) + "　·　" + f.year + " 年　" +
         esc(f.subject || "") + "　第 " + f.no + " 題　<span class=\"fixsc\">" +
         (r.mcq ? scoreLabel(r) : "得分 " + scoreLabel(r)) + "</span></h4>";
    h += '<div class="fixq">' + esc(f.question).replace(/\n/g, "<br>") + "</div>";
    if(f.qimg) h += figHTML(f.qimg, "題目圖");
    if(f.mode === "mcq"){
      h += '<ul class="fixopt">';
      ["A","B","C","D"].forEach(k => {
        if(!(k in f.options)) return;
        const isAns = (k === f.answer) || f.allc || (f.partial && f.partial.indexOf(k) >= 0);
        const isPick = (k === f.pick);
        h += '<li class="' + (isAns ? "ok" : "") + (isPick && !isAns ? " bad" : "") + '">' +
             '<span class="lab">(' + k + ")</span>" + esc(f.options[k]) +
             (isAns ? '<span class="mk">正解</span>' : "") +
             (isPick ? '<span class="mk mine">你的選擇</span>' : "") + "</li>";
      });
      h += "</ul>";
      h += '<p class="fixans"><b>正確答案：(' + esc(f.answer) + ")</b>" +
           (f.allc ? "　（本題一律給分）" : "") +
           (f.partial ? "　（答 " + f.partial.map(x => "(" + x + ")").join(" 或 ") + " 者均給分）" : "") + "</p>";
      if(f.explanation) h += '<div class="fixexp"><b>解析</b>' +
        esc(f.explanation).replace(/\n/g, "<br>") + "</div>";
      (f.atabs || []).forEach(t => { h += tabHTML(t); });
    } else {
      if(f.myAns) h += '<div class="fixmine"><b>你的作答</b>' +
        esc(f.myAns).replace(/\n/g, "<br>") + "</div>";
      if(f.missed && f.missed.length){
        h += '<div class="fixmiss"><b>未答到的要點</b><ul class="pts">';
        f.missed.forEach(m => { h += '<li class="miss"><span class="mk">✗</span>' + esc(m) + "</li>"; });
        h += "</ul></div>";
      }
      if(f.ref) h += '<div class="fixexp"><b>參考答案</b>' +
        esc(f.ref).replace(/\n/g, "<br>") + "</div>";
      (f.afigs || []).forEach(x => { h += figHTML(x.file, x.caption); });
      (f.atabs || []).forEach(t => { h += tabHTML(t); });
    }
    if(f.legal) h += '<p class="fixlaw">【法源】' + esc(f.legal) + "</p>";
    h += "</article>";
  });
  h += "</section>";
  return h;
}
function fixText(){
  const ws = wrongEntries();
  if(!ws.length) return [];
  const L = ["", "──────────", "錯題訂正（共 " + ws.length + " 題）", ""];
  ws.forEach((r, i) => {
    const f = r.fix;
    L.push("【訂正 " + (i + 1) + "】" + f.year + " 年　" + (f.subject || "") + "　第 " + f.no +
           " 題　" + (r.mcq ? scoreLabel(r) : "得分 " + scoreLabel(r)));
    L.push("題目：" + f.question);
    if(f.mode === "mcq"){
      ["A","B","C","D"].forEach(k => { if(k in f.options) L.push("    (" + k + ") " + f.options[k]); });
      L.push("你的選擇：(" + (f.pick || "未作答") + ")");
      L.push("正確答案：(" + f.answer + ")" +
             (f.allc ? "　（本題一律給分）" : "") +
             (f.partial ? "　（答 " + f.partial.map(x => "(" + x + ")").join(" 或 ") + " 者均給分）" : ""));
      if(f.explanation) L.push("解析：" + f.explanation);
      (f.atabs || []).forEach(t => tabText(t).forEach(x => L.push(x)));
    } else {
      if(f.myAns) L.push("你的作答：" + f.myAns);
      (f.missed || []).forEach(m => L.push("    未答要點：" + m));
      if(f.ref) L.push("參考答案：" + f.ref);
      (f.atabs || []).forEach(t => tabText(t).forEach(x => L.push(x)));
      if((f.afigs || []).length) L.push("（參考解圖請見 PDF／列印版本）");
    }
    if(f.legal) L.push("【法源】" + f.legal);
    L.push("");
  });
  return L;
}

/* ---------- 紀錄 ---------- */
function renderEnd(){
  const graded = REC.filter(r => r.score !== null);
  const avg = graded.length ? (graded.reduce((a,b) => a + b.score, 0) / graded.length) : null;
  const missCount = {};
  REC.forEach(r => (r.missed || []).forEach(m => { missCount[m] = (missCount[m] || 0) + 1; }));
  const weak = Object.entries(missCount).sort((a,b) => b[1] - a[1]).slice(0, 5);

  let html = "<p>共作答 <b>" + REC.length + "</b> 題";
  if(avg !== null) html += "，已評分 <b>" + graded.length + "</b> 題，平均 <b>" + avg.toFixed(1) + "</b> 分（滿分 10）";
  html += "。</p>";
  if(weak.length){
    html += "<h3>最常漏答的要點</h3><ul class='pts'>";
    weak.forEach(w => { html += "<li class='miss'><span class='mk'>✗</span>" + esc(w[0]) + "　（" + w[1] + " 次）</li>"; });
    html += "</ul>";
  }
  html += "<p style='font-size:1rem;color:var(--muted)'>累計錯題本：" + wrongIds().length +
          " 題（曾經未達 " + WRONG_THRESHOLD + " 分）。下次可於開始畫面選擇「錯題重練」針對這些題目複習。</p>";
  el("summary").innerHTML = html;

  let t = "<tr><th>序</th><th>年度</th><th>題號</th><th>分數</th><th>命中要點</th><th>字數</th><th>用時</th></tr>";
  REC.forEach((r,i) => {
    t += "<tr><td class='num'>" + (i + 1) + "</td><td class='num'>" + r.year +
         "</td><td class='num'>" + r.no + "</td><td class='num'>" +
         (r.score === null ? "—" : (r.mcq ? scoreLabel(r) : r.score + (r.self ? "（自評）" : ""))) + "</td><td class='num'>" +
         (r.total ? r.hits + "／" + r.total : "—") + "</td><td class='num'>" + r.chars +
         "</td><td class='num'>" + (r.secs == null ? "—" : Math.floor(r.secs / 60) + "分" + (r.secs % 60) + "秒") + "</td></tr>";
  });
  el("rectable").innerHTML = t;
  el("fixwrap").innerHTML = fixHTML();
  show("end");
}

/* ---------- 匯出 ---------- */
function scoreLabel(r){
  if(r.score === null) return "未評分";
  if(r.mcq) return (r.score === 10) ? "答對" : "答錯";
  return r.score + "／10" + (r.self ? "（自評）" : "");
}
function titleLine(){ return el("headTitle").textContent; }
function recordText(){
  const graded = REC.filter(r => r.score !== null);
  const avg = graded.length ? (graded.reduce((a,b) => a + b.score, 0) / graded.length).toFixed(1) : "—";
  const lines = [];
  lines.push("中國科技大學　規劃與設計學院　建築系");
  lines.push(titleLine() + "　練習紀錄");
  lines.push("匯出時間：" + new Date().toLocaleString("zh-TW"));
  lines.push("作答題數：" + REC.length + "　已評分：" + graded.length + "　平均：" + avg + " ／ 10");
  lines.push("");
  REC.forEach((r,i) => {
    lines.push((i + 1) + ". " + r.year + " 年第 " + r.no + " 題　" +
      (r.mcq ? scoreLabel(r) : "得分 " + scoreLabel(r)) +
      (r.total ? "　命中要點 " + r.hits + "／" + r.total : "") +
      "　字數 " + r.chars +
      (r.secs == null ? "" : "　用時 " + Math.floor(r.secs / 60) + " 分 " + (r.secs % 60) + " 秒"));
    (r.missed || []).forEach(m => lines.push("      未答要點：" + m));
  });
  const mc = {};
  REC.forEach(r => (r.missed || []).forEach(m => { mc[m] = (mc[m] || 0) + 1; }));
  const weak = Object.entries(mc).sort((a,b) => b[1] - a[1]).slice(0, 5);
  if(weak.length){
    lines.push(""); lines.push("最常漏答的要點：");
    weak.forEach(w => lines.push("　・" + w[0] + "（" + w[1] + " 次）"));
  }
  fixText().forEach(l => lines.push(l));
  lines.push("");
  lines.push((BANK && BANK.meta && BANK.meta.source) ? ("題源：" + BANK.meta.source) : "");
  lines.push("分數為教學用途之研判，非官方標準答案。");
  return lines.join("\n");
}
function printHTML(){
  const body = el("view-end").cloneNode(true);
  body.querySelectorAll(".noprint").forEach(n => n.remove());
  body.querySelectorAll("img").forEach(im => {
    try{ im.src = new URL(im.getAttribute("src"), location.href).href; }catch(e){}
    im.removeAttribute("loading");
  });
  return '<!DOCTYPE html><html lang="zh-Hant-TW"><head><meta charset="utf-8">' +
    "<title>" + esc(titleLine()) + "　練習紀錄</title><style>" +
    'body{font-family:"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif;' +
    "font-size:12pt;line-height:1.85;color:#272521;margin:28px 32px}" +
    "h2{font-size:15pt;color:#1f4d3d;margin:0 0 10px}h3{font-size:13pt;color:#1f4d3d;margin:16px 0 6px}" +
    "table{width:100%;border-collapse:collapse;font-size:11.5pt;margin-top:8px}" +
    "th,td{border:1px solid #bbb;padding:6px 8px}th{background:#e7efea;color:#1f4d3d}" +
    "td.num{text-align:center;font-variant-numeric:tabular-nums}" +
    "ul.pts{list-style:none;padding:0}ul.pts li{padding:4px 0}li .mk{font-weight:700;margin-right:6px}" +
    ".hd{border-bottom:2px solid #1f4d3d;padding-bottom:8px;margin-bottom:16px}" +
    ".hd b{font-size:14pt}.hd span{display:block;font-size:11pt;color:#6b655c}" +
    "#fixbox{margin-top:22px;border-top:2px solid #1f4d3d;padding-top:14px}" +
    "h4{font-size:12pt;color:#1f4d3d;margin:0 0 8px;padding-bottom:4px;border-bottom:1px solid #d7d2c8}" +
    ".fixsc{float:right;font-weight:400;font-size:11pt;color:#6b655c}" +
    ".fixlead{font-size:11pt;color:#6b655c;margin:0 0 14px}" +
    ".fixitem{margin:0 0 20px;padding:12px 14px;border:1px solid #d7d2c8;border-radius:4px;page-break-inside:avoid}" +
    ".fixq{margin-bottom:8px}" +
    "ul.fixopt{list-style:none;padding:0;margin:8px 0}" +
    "ul.fixopt li{padding:4px 8px;margin-bottom:3px;border-left:3px solid transparent}" +
    "ul.fixopt li.ok{background:#eaf3ee;border-left-color:#1f4d3d;font-weight:700}" +
    "ul.fixopt li.bad{background:#fdf0ee;border-left-color:#a6462f}" +
    "ul.fixopt .lab{font-weight:700;margin-right:6px}" +
    "ul.fixopt .mk{font-size:10pt;margin-left:8px;padding:1px 6px;border-radius:3px;background:#1f4d3d;color:#fff;font-weight:400}" +
    "ul.fixopt .mk.mine{background:#6b655c}" +
    ".fixans{margin:8px 0 6px}" +
    ".fixexp,.fixmine,.fixmiss{margin:8px 0;padding:8px 10px;background:#f4f2ed;border-radius:4px;font-size:11.5pt}" +
    ".fixexp b,.fixmine b,.fixmiss b{display:block;color:#1f4d3d;margin-bottom:4px}" +
    ".fixlaw{font-size:10.5pt;color:#6b655c;margin:6px 0 0}" +
    "figure.qfig{margin:10px 0;page-break-inside:avoid}" +
    "figure.qfig img{max-width:100%;border:1px solid #d7d2c8}" +
    "figure.qfig figcaption{font-size:10pt;color:#6b655c;margin-top:3px}" +
    '</style></head><body><div class="hd">' +
    '<div style="font-size:11pt;color:#1a4fa0;text-align:right;font-weight:700;letter-spacing:.04em">中國科技大學　規劃與設計學院　建築系</div>' +
    "<b>" + esc(titleLine()) + "</b>" +
    "<span>練習紀錄　·　匯出時間 " + esc(new Date().toLocaleString("zh-TW")) + "</span></div>" +
    body.innerHTML + "</body></html>";
}
function showExportFallback(msg){
  el("exportMsg").textContent = msg;
  el("exportText").value = recordText();
  el("exportBox").classList.remove("hidden");
  el("exportBox").scrollIntoView({behavior:"smooth", block:"start"});
}
function copyText(){
  const t = recordText();
  const done = () => {
    const b = el("btnCopy"); const old = b.textContent;
    b.textContent = "已複製"; setTimeout(() => { b.textContent = old; }, 1600);
  };
  if(navigator.clipboard && window.isSecureContext){
    navigator.clipboard.writeText(t).then(done).catch(() => showExportFallback("無法自動複製，請於下方文字框全選後自行複製。"));
  } else {
    showExportFallback("此環境不允許自動複製，請於下方文字框全選後自行複製。");
  }
}
function exportRecord(){
  if(!REC.length){ alert("目前沒有練習紀錄。"); return; }
  if(window.self === window.top){
    try{ window.print(); return; }catch(e){}
  }
  let w = null;
  try{ w = window.open("", "_blank"); }catch(e){ w = null; }
  if(w && w.document){
    w.document.open(); w.document.write(printHTML()); w.document.close();
    setTimeout(() => { try{ w.focus(); w.print(); }catch(e){} }, 500);
    return;
  }
  showExportFallback("此頁面在預覽視窗中執行，瀏覽器不允許直接開啟列印對話框。" +
    "部署到 GitHub Pages 後以獨立網址開啟即可正常列印或另存 PDF。" +
    "現在可先複製下方文字紀錄，或按 Ctrl+P（Mac 為 Command+P）列印。");
}

/* ---------- 事件 ---------- */
el("btnEnter").onclick = () => { renderTracks(); show("track"); };
el("backToCover").onclick = () => show("cover");
el("backToTrack").onclick = () => { renderTracks(); show("track"); };
el("backToYear").onclick = () => { renderYears(CATALOG.tracks.find(t => t.id === "by-year")); show("year"); };
el("backToUnit").onclick = () => {
  if(el("backToUnit").dataset.to === "track"){ renderTracks(); show("track"); }
  else { renderUnits(SEL.year); show("unit"); }
};
el("backToSubject").onclick = () => {
  if(SEL.track === "by-subject"){ renderSubjectsFlat(CATALOG.tracks.find(t => t.id === "by-subject")); }
  else { renderSubjects(SEL.unit); }
  show("subject");
};
el("btnStart").onclick = () => {
  REC = []; buildPool();
  if(!POOL.length){
    alert(el("mode").value === "wrong" ? "錯題本目前是空的，請先以隨機出題模式作答。" : "此範圍沒有題目，請調整篩選條件。");
    return;
  }
  renderQ();
};
el("btnResume").onclick = () => {
  const st = load(); if(!st) return;
  REC = st.rec || []; buildPool(); POOL.done = st.done || []; renderQ();
};
el("btnSubmit").onclick = submit;
el("btnSelfSave").onclick = saveSelfScore;
el("btnSkip").onclick = () => { if(!POOL.done.includes(CUR.id)) POOL.done.push(CUR.id); renderQ(); };
el("btnNext").onclick = renderQ;
el("btnStopA").onclick = () => { stopTimer(); renderEnd(); };
el("btnStopB").onclick = renderEnd;
el("btnAgain").onclick = renderQ;
el("btnPrint").onclick = exportRecord;
el("btnCopy").onclick = copyText;
el("btnCopy2").onclick = () => { const ta = el("exportText"); ta.focus(); ta.select(); try{ document.execCommand("copy"); }catch(e){} };
el("btnHome").onclick = () => { el("backToSubject").click(); };
el("btnReset").onclick = () => {
  if(!confirm("將清除本機所有練習紀錄，確定？")) return;
  try{ localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_KEY_OLD); }catch(e){}
  REC = []; HIST = {}; initControls(); show("start");
};
