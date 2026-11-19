// =====================================================
// Copy That! - background.js
// 기능 A: 참고 문헌 기록 (저장 처리, 오른쪽 클릭 메뉴, 단축키)
// =====================================================

// 저장 데이터 구조 (chrome.storage.local)
// {
//   currentTask: "과제 이름",
//   taskMode: true / false,
//   tasks: {
//     "과제 이름": {
//       createdAt: "기록 시각",
//       records: [ { id, text, title, url, page, isPdf, method, createdAt } ],
//       docs: {   // 문헌별 참고문헌 정보 (키: # 앞까지의 주소)
//         "주소": { url, title, author, publisher, published, isPdf, accessedAt, sourcePage, edited }
//       },
//       visited: {   // 과제 모드 중 연 페이지 (PDF 연결, 구분판에 사용)
//         "주소": { url, title, author, publisher, published, isPdf, firstVisitedAt, lastVisitedAt }
//       },
//       downloads: { // 다운로드한 PDF와 받은 페이지의 연결 (키: 정리한 파일 경로)
//         "c:/users/.../논문.pdf": { filename, sourcePage, doc, at, from }
//       },
//       aliases: {   // 같은 논문으로 합친 PDF: "다른 파일 주소" → "대표 문헌 주소"
//         "file:///C:/.../논문 (1).pdf": "file:///C:/.../논문.pdf"
//       }
//     }
//   }
// }

const MIN_LENGTH = 5; // 공백을 뺀 5자 미만은 저장하지 않음 [제안]

// ---------- 오른쪽 클릭 메뉴 등록 ----------
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'save-source',
    title: '출처 남기기',
    contexts: ['selection']
  });
  updateBadge();
  repairSavedData();
});

// ---------- 저장된 기록 정리 (업데이트·새로고침 때 한 번 실행) ----------
// 1) 사이트 첫 화면(예: dbpia.co.kr/)을 출처로 잘못 저장한 PDF 정보를 지움 (직접 고친 정보는 유지)
// 2) 이미 따로 저장된 같은 논문의 PDF들을 하나로 합침
function repairSavedData() {
  enqueue(async () => {
    const { tasks = {} } = await chrome.storage.local.get('tasks');
    let changed = false;

    Object.values(tasks).forEach(task => {
      Object.values(task.downloads || {}).forEach(dl => {
        if (dl.sourcePage && isHomeUrl(dl.sourcePage)) {
          dl.sourcePage = ''; dl.doc = {}; changed = true;
        }
      });

      const docs = task.docs || {};
      Object.values(docs).forEach(d => {
        if (d.isPdf && !d.edited && d.sourcePage && isHomeUrl(d.sourcePage)) {
          d.sourcePage = ''; d.author = ''; d.publisher = ''; d.published = '';
          d.title = fileNameFromUrl(d.url);
          changed = true;
        }
      });

      task.aliases = task.aliases || {};
      const pdfs = Object.values(docs).filter(d => d.isPdf).sort((a, b) => infoScore(b) - infoScore(a));
      pdfs.forEach(main => {
        if (task.aliases[main.url]) return;
        pdfs.forEach(other => {
          if (other === main || task.aliases[other.url] || !samePaper(main, other)) return;
          task.aliases[other.url] = main.url;
          ['author', 'publisher', 'published', 'sourcePage'].forEach(k => {
            if (!main[k] && other[k]) main[k] = other[k];
          });
          if (/\.pdf$/i.test(main.title || '') && other.title && !/\.pdf$/i.test(other.title)) main.title = other.title;
          changed = true;
        });
      });
    });

    if (changed) await chrome.storage.local.set({ tasks });
  });
}

chrome.runtime.onStartup.addListener(updateBadge);

// ---------- 저장 작업을 한 줄로 세우기 (동시에 저장할 때 기록이 덮어써지는 것 방지) ----------
let queue = Promise.resolve();
function enqueue(task) {
  queue = queue.then(task, task);
  return queue;
}

// ---------- 기록 저장 ----------
// 반환값: { ok: true } 또는 { ok: false, reason: 'off' | 'excluded' | 'short' | 'duplicate' | 'empty' }
// history: 크롬 다운로드 기록에서 미리 찾아 둔 PDF의 출처 { sourcePage, doc } (없으면 null)
function saveRecord({ text, title, url, page, isPdf, method, doc = {}, referrer = '', history = null }) {
  return enqueue(async () => {
    const data = await chrome.storage.local.get(['currentTask', 'taskMode', 'tasks', 'excludedSites']);

    if (!data.taskMode || !data.currentTask) return { ok: false, reason: 'off' };

    // 제외 사이트에서는 복사 자동 기록을 하지 않음 ('출처 남기기'로 직접 기록하는 것은 허용) [제안]
    if (method === 'copy' && isExcluded(url, data.excludedSites)) return { ok: false, reason: 'excluded' };

    const cleanText = (text || '').trim();
    if (!cleanText) return { ok: false, reason: 'empty' };
    if (cleanText.replace(/\s/g, '').length < MIN_LENGTH) return { ok: false, reason: 'short' };

    const tasks = data.tasks || {};
    const task = tasks[data.currentTask] || { createdAt: new Date().toISOString(), records: [] };
    const rawUrl = stripHash(url);

    // PDF면 받은(또는 링크를 누른) 웹페이지의 문헌 정보를 가져옴
    // 순서: 이 과제의 다운로드 연결 → 다른 과제의 다운로드 연결 → 링크를 누른 페이지 → 크롬 다운로드 기록
    let sourcePage = '';
    if (isPdf) {
      const linked = findPdfSource(tasks, task, url, referrer) || history;
      if (linked) {
        sourcePage = linked.sourcePage || '';
        doc = { ...linked.doc, ...doc };
        // 크롬 다운로드 기록으로 찾은 결과는 이 과제에 저장해 다음부터 다시 찾지 않음
        if (linked === history && url.startsWith('file:')) {
          task.downloads = task.downloads || {};
          task.downloads[normalizePath(url)] = {
            filename: normalizePath(url), sourcePage, doc: linked.doc || {},
            at: new Date().toISOString(), from: 'history'
          };
        }
      }
    }

    // 같은 논문의 다른 PDF 파일이면 하나의 문헌으로 합침 (방법 2)
    const docUrl = isPdf ? canonicalFor(task, rawUrl, sourcePage, doc.title || '') : rawUrl;
    if (docUrl !== rawUrl) {
      task.aliases = task.aliases || {};
      task.aliases[rawUrl] = docUrl;
    }

    // 같은 문헌의 같은 문장은 중복 저장하지 않음 (합친 파일끼리도 같은 문헌으로 봄)
    const isDuplicate = task.records.some(r => keyOf(task, r.url) === docUrl && r.text === cleanText);
    if (isDuplicate) return { ok: false, reason: 'duplicate' };

    const recordId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    task.records.push({
      id: recordId,
      text: cleanText,
      title: title || url,
      url,
      page: page ?? null,
      isPdf: !!isPdf,
      method, // 'copy' = 복사 자동 기록, 'manual' = 출처 남기기
      createdAt: new Date().toISOString()
    });

    // 문헌 정보 저장: 처음 기록하는 문헌이면 새로 만들고,
    // 이미 있으면 비어 있는 항목만 채움 (이용자가 직접 고친 값은 덮어쓰지 않음)
    task.docs = task.docs || {};
    const saved = task.docs[docUrl] || {
      url: docUrl,
      title: '', author: '', publisher: '', published: '',
      isPdf: !!isPdf,
      accessedAt: new Date().toISOString().slice(0, 10), // 열람일
      edited: false
    };
    // 합쳐진 다른 파일에 따로 저장돼 있던 정보(직접 고친 값 포함)도 빈칸에 옮김
    const merged = docUrl !== rawUrl ? task.docs[rawUrl] : null;
    // PDF 제목이 아직 파일명이면 연결된 논문 제목으로 바꿈 (직접 고친 경우 제외)
    const looksLikeFileName = !saved.title || /\.pdf$/i.test(saved.title) || saved.title === title;
    if (!saved.title || (isPdf && !saved.edited && looksLikeFileName && (doc.title || (merged && merged.edited)))) {
      saved.title = (merged && merged.edited && merged.title) || doc.title || title || url;
    }
    ['author', 'publisher', 'published', 'sourcePage'].forEach(key => {
      const value = key === 'sourcePage' ? sourcePage : doc[key];
      if (!saved[key] && merged && merged[key]) saved[key] = merged[key];
      if (!saved[key] && value) saved[key] = value;
    });
    task.docs[docUrl] = saved;

    tasks[data.currentTask] = task;
    await chrome.storage.local.set({ tasks });
    // 취소 버튼에서 쓰도록 기록 번호와 과제 이름을 돌려줌
    return { ok: true, id: recordId, task: data.currentTask };
  });
}

// PDF 주소 뒤의 #page=3 같은 부분을 떼어 같은 문헌으로 취급
function stripHash(url) {
  return (url || '').split('#')[0];
}

// ---------- PDF와 웹페이지 연결 ----------
// 파일 경로를 비교할 수 있게 정리: 'file:///C:/a/%EB%85%BC.pdf' 와 'C:\a\논.pdf' → 'c:/a/논.pdf'
function normalizePath(pathOrUrl) {
  let p = stripHash(pathOrUrl || '');
  if (p.startsWith('file:')) {
    p = p.replace(/^file:\/\/\/?/, '');
    try { p = decodeURIComponent(p); } catch {}
  }
  return p.replace(/\\/g, '/').normalize('NFC').toLowerCase();
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

// 설정의 수집 제외 사이트에 해당하는지 (google.com이면 scholar.google.com도 포함)
function isExcluded(url, sites = []) {
  const host = hostOf(url);
  if (!host) return false;
  return sites.some(site => host === site || host.endsWith('.' + site));
}

// 저자나 발행일이 있으면 문헌 정보가 있는 페이지로 판단
function hasCitation(v) {
  return !!(v && (v.author || v.published));
}

function pickDoc(v) {
  return { title: v.title, author: v.author, publisher: v.publisher, published: v.published };
}

// ---------- 주소·이름 비교 도구 ----------
// 사이트 첫 화면 주소인지 (예: https://www.dbpia.co.kr/) → 논문 정보가 아니므로 출처로 쓰지 않음
function isHomeUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return false;
    if (u.search.length > 1) return false;
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    return path === '' || /^\/(index|main|home|default)(\.[a-z]+)?$/.test(path);
  } catch {
    return false;
  }
}

// 이름 비교용: 띄어쓰기·기호를 빼고 소문자로 ('Chat GPT 사용이…영향' → 'chatgpt사용이…영향')
function compactName(s) {
  return (s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

// 비교용 파일 이름: '논문.pdf (1).pdf', '논문 (1).pdf', '논문.pdf.pdf' → '논문'
function pdfBaseName(url) {
  let name = fileNameFromUrl(url).normalize('NFC').toLowerCase().trim();
  let before;
  do {
    before = name;
    name = name.replace(/\.pdf$/i, '').replace(/\s*\(\d+\)$/, '').trim();
  } while (name !== before);
  return name;
}

// 'download.pdf'처럼 흔한 이름은 다른 논문일 수 있어 이름만으로 판단하지 않음
function isGenericName(base) {
  return compactName(base).length < 8 ||
    /^(download|file|document|fulltext|full_text|paper|pdf|view|article|untitled|attachment|viewer)$/i.test(base);
}

// 파일 이름이 이 페이지의 제목과 같은지 (DBpia 등은 논문 제목을 파일 이름으로 씀)
function nameMatchesTitle(fileUrl, title) {
  const base = pdfBaseName(fileUrl);
  if (!base || isGenericName(base) || !title) return false;
  const a = compactName(base), b = compactName(title);
  return a === b || (a.length >= 12 && (b.startsWith(a) || a.startsWith(b))); // 파일 이름이 잘린 경우
}

// 다운로드한 페이지에 문헌 정보가 없으면(첫 화면, 다운로드 전용 페이지 등)
// 같은 사이트에서 연 논문 페이지 중 → 제목이 파일 이름과 같은 것, 없으면 가장 최근 것을 사용 [제안]
function findCitationPage(task, pageUrl, fallbackUrl, fileUrl = '') {
  const visited = task.visited || {};
  const exact = visited[stripHash(pageUrl)];
  if (hasCitation(exact) && !isHomeUrl(exact.url)) return exact;

  const host = hostOf(pageUrl) || hostOf(fallbackUrl);
  if (!host) return null;
  const pages = Object.values(visited)
    .filter(v => !v.isPdf && hostOf(v.url) === host && hasCitation(v) && !isHomeUrl(v.url))
    .sort((a, b) => (b.lastVisitedAt || '').localeCompare(a.lastVisitedAt || ''));
  if (fileUrl) {
    const byName = pages.find(v => nameMatchesTitle(fileUrl, v.title));
    if (byName) return byName;
  }
  return pages[0] || null;
}

// 기록하려는 PDF가 어느 웹페이지에서 왔는지 찾기 (저장된 정보에서만, 인터넷 접속 없음)
function findPdfSource(tasks, task, pdfUrl, referrer) {
  const key = normalizePath(pdfUrl);
  const usable = dl => dl && dl.sourcePage && !isHomeUrl(dl.sourcePage);

  // 1) 이 과제에서 다운로드할 때 저장한 연결
  const dl = (task.downloads || {})[key];
  if (usable(dl)) return { sourcePage: dl.sourcePage, doc: dl.doc || {} };

  // 2) 다른 과제에서 다운로드할 때 저장한 연결 (같은 파일을 다른 과제에서 쓰는 경우)
  for (const other of Object.values(tasks || {})) {
    const odl = (other.downloads || {})[key];
    if (usable(odl)) return { sourcePage: odl.sourcePage, doc: odl.doc || {} };
  }

  // 3) 웹에서 링크로 바로 연 PDF: 링크를 누른 페이지 사용
  if (referrer) {
    const page = findCitationPage(task, referrer, pdfUrl, pdfUrl);
    if (page) return { sourcePage: page.url, doc: pickDoc(page) };
  }

  // 4) 어느 과제에서든 연 논문 페이지 중 제목이 파일 이름과 같은 것
  if (pdfUrl.startsWith('file:')) {
    for (const t of Object.values(tasks || {})) {
      const page = Object.values(t.visited || {})
        .find(v => !v.isPdf && hasCitation(v) && !isHomeUrl(v.url) && nameMatchesTitle(pdfUrl, v.title));
      if (page) return { sourcePage: page.url, doc: pickDoc(page) };
    }
  }
  return null;
}

// ---------- 방법 1: 과제 모드 전에 받은 PDF도 크롬 다운로드 기록으로 출처 찾기 ----------
// 크롬 다운로드 기록에서 그 파일을 받은 페이지를 찾아, 그 페이지가 논문 페이지일 때만 정보를 읽음
// (DBpia처럼 받은 페이지가 사이트 첫 화면으로만 남는 경우: 다운로드 주소 속 논문 번호로 논문 페이지를 찾음 [제안])
async function lookupDownloadHistory(fileUrl) {
  if (!fileUrl.startsWith('file:')) return null;
  const target = normalizePath(fileUrl);
  let items = [];
  try {
    items = await chrome.downloads.search({ orderBy: ['-startTime'], limit: 0 });
  } catch {
    return null;
  }
  const item = items.find(i => i.filename && normalizePath(i.filename) === target);
  if (!item) return null; // 다운로드 기록을 지웠거나 크롬으로 받지 않은 파일

  // 확인해 볼 논문 페이지 후보
  const candidates = [];
  const referrer = stripHash(item.referrer || '');
  if (/^https?:/.test(referrer) && !isHomeUrl(referrer)) candidates.push(referrer);
  const nodeId = [item.url, item.finalUrl, item.referrer].join(' ').match(/NODE\d{5,}/);
  if (nodeId) candidates.push(`https://www.dbpia.co.kr/journal/articleDetail?nodeId=${nodeId[0]}`);

  for (const pageUrl of candidates) {
    const doc = await fetchCitation(pageUrl);
    // 논문(기사) 페이지로 확인된 경우만 사용 → 첫 화면·목록 화면의 정보는 쓰지 않음
    if (doc && doc.isArticle) {
      delete doc.isArticle;
      return { sourcePage: pageUrl, doc };
    }
  }
  return null; // 확실하지 않으면 잘못 채우지 않고 '확인 필요'로 남김
}

// 페이지를 불러와 문헌 정보 읽기 (8초 안에 응답이 없으면 포기)
async function fetchCitation(pageUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(pageUrl, { credentials: 'include', signal: controller.signal });
    if (!res.ok || !/html/i.test(res.headers.get('content-type') || '')) return null;
    return parseCitation(await res.text(), pageUrl);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// HTML 글자에서 문헌 정보 읽기 (content.js의 collectDocInfo와 같은 우선순위)
// isArticle: 논문·기사 정보 태그가 있는 페이지인지 (첫 화면 등을 걸러내기 위해)
function parseCitation(html, pageUrl) {
  const decode = s => (s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .trim();

  // <meta name/property="..." content="..."> 모으기
  const metas = [];
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const attrs = {};
    tag.replace(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g, (_, k, __, a, b, c) => {
      attrs[k.toLowerCase()] = a ?? b ?? c ?? '';
    });
    const key = (attrs.name || attrs.property || attrs.itemprop || '').toLowerCase();
    if (key && attrs.content) metas.push([key, decode(attrs.content)]);
  }
  const all = key => metas.filter(([k]) => k === key).map(([, v]) => v).filter(Boolean);
  const one = (...keys) => { for (const k of keys) { const v = all(k)[0]; if (v) return v; } return ''; };

  // 구조화 데이터(JSON-LD)
  const ld = { author: '', published: '', publisher: '', isArticle: false };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1]);
      const items = Array.isArray(data) ? data : (data['@graph'] || [data]);
      items.forEach(item => {
        if (/Article/i.test([].concat(item['@type'] || []).join(' '))) ld.isArticle = true;
        if (!ld.author && item.author) {
          const authors = Array.isArray(item.author) ? item.author : [item.author];
          ld.author = authors.map(a => (typeof a === 'string' ? a : a.name)).filter(Boolean).join(', ');
        }
        if (!ld.published && item.datePublished) ld.published = item.datePublished;
        if (!ld.publisher && item.publisher) {
          ld.publisher = typeof item.publisher === 'string' ? item.publisher : (item.publisher.name || '');
        }
      });
    } catch {}
  }

  const isArticle = metas.some(([k]) => k.startsWith('citation_'))
    || /article/i.test(one('og:type')) || ld.isArticle;

  let author = all('citation_author').join(', ') || one('author', 'dc.creator') || ld.author;
  if (/^https?:\/\//.test(author)) author = '';
  const titleTag = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  const title = one('citation_title', 'og:title') || titleTag;
  const publisher = one('citation_journal_title', 'citation_publisher', 'citation_conference_title', 'dc.publisher')
    || ld.publisher || one('og:site_name') || hostOf(pageUrl);
  let published = one('citation_publication_date', 'citation_date', 'article:published_time', 'date', 'dc.date') || ld.published;
  const d = new Date((published || '').replace(/\//g, '-'));
  if (published && !Number.isNaN(d.getTime())) published = d.toISOString().slice(0, 10);

  return { author, title, publisher, published, isArticle };
}

// ---------- 방법 2: 같은 논문의 다른 PDF 파일을 하나의 문헌으로 합치기 ----------
// 합친 파일의 기록·방문은 대표 문헌 주소로 묶어 보여 줌
function keyOf(task, url) {
  const aliases = task.aliases || {};
  let key = stripHash(url);
  for (let i = 0; i < 5 && aliases[key]; i++) key = aliases[key]; // 여러 번 합쳐진 경우도 따라감
  return key;
}

// 두 PDF 문헌이 같은 논문인지
// ① 둘 다 논문 페이지가 연결돼 있으면 그 페이지가 같은지로만 판단
// ② 아니면 파일 이름끼리, 또는 파일 이름과 논문 제목이 같은지로 판단
function samePaper(a, b) {
  if (!a.isPdf || !b.isPdf) return false;
  const pa = a.sourcePage && !isHomeUrl(a.sourcePage) ? a.sourcePage : '';
  const pb = b.sourcePage && !isHomeUrl(b.sourcePage) ? b.sourcePage : '';
  if (pa && pb) return pa === pb;

  const na = pdfBaseName(a.url), nb = pdfBaseName(b.url);
  if (!isGenericName(na) && compactName(na) === compactName(nb)) return true;
  if (nameMatchesTitle(a.url, b.title) || nameMatchesTitle(b.url, a.title)) return true;
  return false;
}

// 정보가 많이 채워진 문헌일수록 높은 점수 (대표 문헌으로 고르기 위해)
function infoScore(d) {
  return ['author', 'publisher', 'published'].filter(k => d[k]).length
    + (d.sourcePage && !isHomeUrl(d.sourcePage) ? 2 : 0) + (d.edited ? 3 : 0);
}

// 이 PDF가 합쳐질 대표 문헌 주소 (해당 없으면 자기 자신)
function canonicalFor(task, rawUrl, sourcePage, title = '') {
  const aliases = task.aliases || {};
  if (aliases[rawUrl]) return keyOf(task, rawUrl);

  const me = { url: rawUrl, isPdf: true, sourcePage, title };
  const same = Object.values(task.docs || {})
    .filter(d => d.isPdf && d.url !== rawUrl && !aliases[d.url] && samePaper(me, d))
    .sort((a, b) => infoScore(b) - infoScore(a))[0];
  return same ? same.url : rawUrl;
}

// 과제 모드 중 PDF 다운로드가 끝나면, 받은 페이지와 연결해 저장
chrome.downloads.onChanged.addListener((delta) => {
  if (!delta.state || delta.state.current !== 'complete') return;

  chrome.downloads.search({ id: delta.id }).then(([item]) => {
    if (!item) return;
    const isPdf = item.mime === 'application/pdf' || /\.pdf$/i.test(item.filename);
    if (!isPdf) return;

    enqueue(async () => {
      const data = await chrome.storage.local.get(['currentTask', 'taskMode', 'tasks']);
      if (!data.taskMode || !data.currentTask) return;

      const tasks = data.tasks || {};
      const task = tasks[data.currentTask];
      if (!task) return;

      const fileUrl = 'file:///' + item.filename.replace(/\\/g, '/');
      const page = findCitationPage(task, item.referrer || '', item.finalUrl || item.url, fileUrl);
      const referrer = stripHash(item.referrer || '');
      task.downloads = task.downloads || {};
      task.downloads[normalizePath(item.filename)] = {
        filename: item.filename,
        // 논문 페이지를 못 찾았으면, 받은 페이지가 첫 화면이 아닐 때만 링크로 남김
        sourcePage: page ? page.url : (isHomeUrl(referrer) ? '' : referrer),
        doc: page ? pickDoc(page) : {},
        at: new Date().toISOString()
      };
      await chrome.storage.local.set({ tasks });
    });
  });
});

// PDF 파일명 구하기 (주소의 마지막 부분)
function fileNameFromUrl(url) {
  try {
    const path = new URL(url).pathname;
    return decodeURIComponent(path.split('/').pop()) || url;
  } catch {
    return url;
  }
}

// ---------- 페이지 안에 안내 문구 띄우기 ----------
// extra: { undo: {task, id} } → [취소] 버튼, { kind: 'off', canTurnOn } → [과제 모드 켜기] 버튼
function notify(tabId, message, extra = {}) {
  chrome.tabs.sendMessage(tabId, { type: 'TOAST', message, ...extra }).catch(() => {});
}

// 기록 결과 안내: 저장됐으면 [취소] 버튼을 함께 보냄
function notifyResult(tabId, result) {
  if (result.ok) notify(tabId, MESSAGES.ok, { undo: { task: result.task, id: result.id } });
  else notify(tabId, MESSAGES[result.reason]);
}

const MESSAGES = {
  ok: '출처를 기록했습니다.',
  off: '과제 모드가 꺼져 있어 기록하지 않았습니다.',
  offRemind: '과제 모드가 꺼져 있어 방금 복사한 문장은 기록되지 않았습니다.',
  short: '너무 짧은 문장은 기록하지 않습니다.',
  duplicate: '이미 기록된 문장입니다.',
  empty: '기록할 문장을 먼저 선택하세요.'
};

// ---------- 출처 남기기 공통 처리 ----------
async function saveManual(tab, selectedText) {
  const { taskMode } = await chrome.storage.local.get('taskMode');
  if (!taskMode) return notify(tab.id, MESSAGES.off);
  if (!selectedText || !selectedText.trim()) return notify(tab.id, MESSAGES.empty);

  // 현재 탭이 PDF인지 확인하고, PDF면 페이지 번호를 물어봄
  let info = { isPdf: false, page: null, cancelled: false, doc: {} };
  try {
    info = await chrome.tabs.sendMessage(tab.id, { type: 'ASK_PAGE_IF_PDF' });
  } catch {
    // content.js가 없는 탭(크롬 설정 화면 등): PDF가 아닌 것으로 처리
    info.isPdf = /\.pdf($|[?#])/i.test(tab.url || '');
  }
  if (info.cancelled) return notify(tab.id, '기록을 취소했습니다.');

  // 저장된 연결이 없는 내 컴퓨터 PDF면 크롬 다운로드 기록에서 출처를 찾음 (방법 1)
  let history = null;
  if (info.isPdf && (tab.url || '').startsWith('file:')) {
    const { tasks = {}, currentTask } = await chrome.storage.local.get(['tasks', 'currentTask']);
    const task = tasks[currentTask] || {};
    if (!findPdfSource(tasks, task, tab.url, '')) {
      notify(tab.id, '다운로드 기록에서 논문 정보를 찾는 중입니다…');
      history = await lookupDownloadHistory(tab.url);
    }
  }

  const result = await saveRecord({
    history,
    text: selectedText,
    title: info.isPdf ? fileNameFromUrl(tab.url) : tab.title,
    url: tab.url,
    page: info.page,
    isPdf: info.isPdf,
    method: 'manual',
    doc: info.doc || {},
    referrer: info.referrer || ''
  });
  notifyResult(tab.id, result);
}

// 오른쪽 클릭 메뉴 '출처 남기기' (웹페이지, PDF 모두 가능)
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'save-source' || !tab) return;
  saveManual(tab, info.selectionText);
});

// 단축키 '출처 남기기' (웹페이지에서 사용, PDF는 선택 문장을 읽지 못할 수 있음)
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'save-source' || !tab) return;
  let res = { text: '', isPdf: false };
  try {
    res = await chrome.tabs.sendMessage(tab.id, { type: 'GET_SELECTION' });
  } catch {}
  if (res.isPdf && !res.text) {
    // PDF에서는 선택 여부를 알 수 없으므로 기본 안내와 PDF 사용법을 함께 표시
    return notify(tab.id, '기록할 문장을 먼저 선택하세요.\nPDF에서는 문장을 드래그한 뒤 오른쪽 클릭 메뉴의 \'출처 남기기\'를 사용하세요.');
  }
  saveManual(tab, res.text);
});

// ---------- content.js에서 오는 복사 자동 기록 ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'COPY') {
    saveRecord({
      text: msg.text,
      title: msg.title,
      url: msg.url,
      page: null,
      isPdf: false,
      method: 'copy',
      doc: msg.doc || {}
    }).then(async result => {
      // 복사는 자주 일어나므로 저장됐을 때, 중복일 때, 과제 모드가 꺼져 있을 때만 안내
      if (result.ok || result.reason === 'duplicate') {
        notifyResult(sender.tab.id, result);
      } else if (result.reason === 'off') {
        // 과제 모드 꺼짐 알림: 한 번이라도 과제를 만든 적이 있고, 설정에서 끄지 않았을 때만 [제안]
        const { currentTask, tasks = {}, remindOff } =
          await chrome.storage.local.get(['currentTask', 'tasks', 'remindOff']);
        if (remindOff !== false && Object.keys(tasks).length > 0) {
          notify(sender.tab.id, MESSAGES.offRemind, {
            kind: 'off',
            canTurnOn: !!(currentTask && tasks[currentTask]),
            taskName: currentTask || ''
          });
        }
      }
      sendResponse(result);
    });
    return true; // 비동기 응답
  }

  // [취소] 버튼: 방금 저장한 기록 지우기
  if (msg.type === 'UNDO') {
    enqueue(async () => {
      const { tasks = {} } = await chrome.storage.local.get('tasks');
      const task = tasks[msg.task];
      if (!task) return { ok: false };
      const before = task.records.length;
      task.records = task.records.filter(r => r.id !== msg.id);
      await chrome.storage.local.set({ tasks });
      return { ok: task.records.length < before };
    }).then(sendResponse);
    return true;
  }

  // [과제 모드 켜기] 버튼: 마지막으로 쓰던 과제로 과제 모드를 켬
  if (msg.type === 'TURN_ON') {
    enqueue(async () => {
      const { currentTask, tasks = {} } = await chrome.storage.local.get(['currentTask', 'tasks']);
      if (!currentTask || !tasks[currentTask]) return { ok: false };
      await chrome.storage.local.set({ taskMode: true });
      return { ok: true, task: currentTask };
    }).then(sendResponse);
    return true;
  }

  // 과제 모드 중 연 페이지의 문헌 정보 저장
  // PAGE_VISIT: 페이지를 열자마자 (PDF 연결용, 구분판에는 아직 안 보임)
  // PAGE_DWELL: 10초 이상 본 뒤 (구분판 열람 문헌으로 확정)
  if (msg.type === 'PAGE_VISIT' || msg.type === 'PAGE_DWELL') {
    enqueue(async () => {
      const data = await chrome.storage.local.get(['currentTask', 'taskMode', 'tasks', 'excludedSites']);
      if (!data.taskMode || !data.currentTask) return;
      if (isExcluded(msg.url, data.excludedSites)) return; // 제외 사이트는 수집하지 않음

      const tasks = data.tasks || {};
      const task = tasks[data.currentTask] || { createdAt: new Date().toISOString(), records: [] };
      task.visited = task.visited || {};

      const key = stripHash(msg.url);
      const now = new Date().toISOString();
      const doc = msg.doc || {};
      const v = task.visited[key] || { url: key, firstVisitedAt: now };
      v.title = doc.title || msg.title || v.title || key;
      v.isPdf = !!msg.isPdf;
      ['author', 'publisher', 'published'].forEach(k => { if (doc[k]) v[k] = doc[k]; });
      v.lastVisitedAt = now;
      // 한 번 10초 이상 본 페이지는 계속 열람 문헌으로 유지
      v.dwellOk = v.dwellOk === true || msg.type === 'PAGE_DWELL';
      task.visited[key] = v;

      // 같은 논문의 다른 PDF 파일을 열면 구분판에서도 하나로 보이도록 미리 합침 (방법 2)
      if (msg.isPdf && !(task.aliases || {})[key]) {
        const linked = findPdfSource(tasks, task, key, '');
        const canonical = canonicalFor(task, key, linked ? linked.sourcePage : '', linked && linked.doc ? linked.doc.title : '');
        if (canonical !== key) {
          task.aliases = task.aliases || {};
          task.aliases[key] = canonical;
        }
      }

      tasks[data.currentTask] = task;
      await chrome.storage.local.set({ tasks });
    });
  }
});

// ---------- 과제 모드 상태를 아이콘에 표시 ----------
function updateBadge() {
  chrome.storage.local.get('taskMode').then(({ taskMode }) => {
    chrome.action.setBadgeText({ text: taskMode ? 'ON' : '' });
    chrome.action.setBadgeBackgroundColor({ color: '#2E7D32' });
  });
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes.taskMode) updateBadge();
});
