// =====================================================
// Copy That! - common.js
// 구분판, 기록 찾아보기가 함께 쓰는 기능
// =====================================================

function stripHash(url) {
  return (url || '').split('#')[0];
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

// 파일 경로 비교용 정리 (background.js와 같은 규칙)
function normalizePath(pathOrUrl) {
  let p = stripHash(pathOrUrl || '');
  if (p.startsWith('file:')) {
    p = p.replace(/^file:\/\/\/?/, '');
    try { p = decodeURIComponent(p); } catch {}
  }
  return p.replace(/\\/g, '/').normalize('NFC').toLowerCase();
}

function fileNameFromUrl(url) {
  try { return decodeURIComponent(new URL(url).pathname.split('/').pop()) || url; } catch { return url; }
}

// ---------- 과제 선택 ----------
// 고른 과제 → 현재 과제 → 첫 번째 과제 순으로 보여 줄 과제를 정함
function resolveViewTask(tasks, currentTask, viewTask) {
  if (viewTask && tasks[viewTask]) return viewTask;
  if (currentTask && tasks[currentTask]) return currentTask;
  return Object.keys(tasks)[0] || null;
}

function fillTaskSelect(select, tasks, currentTask, viewTask) {
  const names = Object.keys(tasks);
  select.innerHTML = '';
  if (names.length === 0) select.appendChild(new Option('(과제 없음)', ''));
  names.forEach(name => {
    const label = name === currentTask ? `${name} (현재 과제)` : name;
    select.appendChild(new Option(label, name, false, name === viewTask));
  });
  select.disabled = names.length === 0;
}

// 사이트 첫 화면 주소인지 (content.js의 isHomePage와 같은 규칙)
// 예전에 이미 수집된 첫 화면도 구분판에서 자동으로 정리하기 위해 사용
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

// 같은 논문으로 합친 PDF의 대표 문헌 주소 (구분판의 체크·빼기에서 사용)
function docKeyOf(task, url) {
  const aliases = (task && task.aliases) || {};
  let key = stripHash(url);
  for (let i = 0; i < 5 && aliases[key]; i++) key = aliases[key];
  return key;
}

// ---------- 과제의 문헌 목록 만들기 ----------
// 과제 모드 중 연 페이지(visited) + 기록이 있는 문헌(records)을 합쳐
// 문헌마다 제목, 종류, 기록 목록, 참고 여부를 정리함
function collectDocs(task, excludedSites = []) {
  const docs = new Map();
  if (!task) return docs;

  const savedDocs = task.docs || {};
  const visited = task.visited || {};
  const downloads = task.downloads || {};
  const checks = task.checks || {};

  const ensure = (url) => {
    if (!docs.has(url)) docs.set(url, { url, records: [], visited: false, lastVisitedAt: '' });
    return docs.get(url);
  };

  // 같은 논문으로 합친 PDF 파일은 대표 문헌 주소로 묶음 (background.js의 keyOf와 같은 규칙)
  const aliases = task.aliases || {};
  const keyOf = (url) => {
    let key = stripHash(url);
    for (let i = 0; i < 5 && aliases[key]; i++) key = aliases[key];
    return key;
  };

  Object.values(visited).forEach(v => {
    // 10초 이상 보지 않은 페이지, 사이트 첫 화면은 열람 문헌에서 뺌
    // (예전에 저장된 기록은 dwellOk 값이 없으므로 그대로 둠)
    if (v.dwellOk === false || isHomeUrl(v.url)) return;
    const key = keyOf(v.url);
    const d = ensure(key);
    d.visited = true;
    const seen = v.lastVisitedAt || v.firstVisitedAt || '';
    if (seen > d.lastVisitedAt) d.lastVisitedAt = seen;
    // 대표 문헌 자신의 방문 정보를 우선 사용
    if (!d.visitInfo || stripHash(v.url) === key) {
      d.visitTitle = v.title;
      d.visitInfo = v;
    }
    d.isPdf = v.isPdf;
  });

  (task.records || []).forEach(r => {
    const d = ensure(keyOf(r.url));
    d.records.push(r);
    if (d.isPdf === undefined) d.isPdf = r.isPdf;
    if (!d.recordTitle) d.recordTitle = r.title;
    if (!d.lastVisitedAt || r.createdAt > d.lastVisitedAt) d.lastVisitedAt = r.createdAt;
  });

  docs.forEach((d, url) => {
    // 제외 사이트는 기록이 없으면 목록에서 뺌
    if (d.records.length === 0 && excludedSites.some(site => hostOf(url) === site || hostOf(url).endsWith('.' + site))) {
      docs.delete(url);
      return;
    }

    const saved = savedDocs[url] || {};
    const dl = url.startsWith('file:') ? downloads[normalizePath(url)] : null;
    // 주소 형태의 제목(예전에 저장된 PDF 열람 기록)은 건너뛰고 파일명을 씀
    const usable = t => t && !/^(file|https?):\/\//i.test(t);
    d.title = saved.title || (dl && dl.doc && dl.doc.title)
      || (usable(d.visitTitle) && d.visitTitle) || (usable(d.recordTitle) && d.recordTitle)
      || (d.isPdf ? fileNameFromUrl(url) : url);
    // 앞에 [PDF] 표시가 붙으므로 파일명 끝의 .pdf는 빼고 보여 줌 (.pdf.pdf도 정리)
    if (d.isPdf) d.title = d.title.replace(/(\.pdf)+$/i, '') || d.title;
    // 참고문헌 정보: 직접 고친 값 → 다운로드한 논문 페이지 → 연 페이지에서 읽은 값 순으로 사용
    const v = d.visitInfo || {};
    const dlDoc = (dl && dl.doc) || {};
    ['author', 'publisher', 'published', 'doi', 'volume', 'issue', 'pages'].forEach(key => {
      d[key] = saved[key] || dlDoc[key] || v[key] || '';
    });
    d.sourcePage = saved.sourcePage || (dl && dl.sourcePage) || '';
    if (!d.sourcePage && d.doi) d.sourcePage = `https://doi.org/${d.doi}`;
    d.link = d.sourcePage || (url.startsWith('file:') ? '' : url);
    const firstSeen = saved.accessedAt || v.firstVisitedAt
      || (d.records[0] && d.records[0].createdAt) || '';
    d.accessedAt = firstSeen.slice(0, 10);
    d.isPdf = !!d.isPdf;

    // 참고문헌 분류: 이용자가 직접 정한 값이 있으면 그 값, 없으면 기록이 있는지로 판단
    d.manual = Object.prototype.hasOwnProperty.call(checks, url);
    d.isReference = d.manual ? !!checks[url] : d.records.length > 0;
  });

  return docs;
}

// ---------- 원문 열기 ----------
// PDF는 해당 페이지로, 웹페이지는 기록한 문장 위치로 이동 [제안]
function buildOpenUrl(url, record) {
  if (record && record.isPdf && record.page) return `${url}#page=${record.page}`;
  if (record && !record.isPdf && record.text) {
    // 크롬의 '텍스트 조각 링크': 문장 앞부분이 있는 곳으로 스크롤하고 강조함
    const snippet = record.text.replace(/\s+/g, ' ').trim().slice(0, 60).replace(/\s\S*$/, '');
    // '-'와 ','는 텍스트 조각 링크에서 특별한 뜻이 있어 따로 바꿔 줌
    if (snippet) return `${url}#:~:text=${encodeURIComponent(snippet).replace(/-/g, '%2D')}`;
  }
  return url;
}

// 내 컴퓨터 파일이 아직 있는지 확인 (확인할 수 없으면 있다고 보고 열기)
function fileExists(url) {
  return new Promise(resolve => {
    if (!url.startsWith('file:')) return resolve(true);
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url);
      xhr.onreadystatechange = () => {
        if (xhr.readyState >= 2) { resolve(true); xhr.abort(); }
      };
      xhr.onerror = () => resolve(false);
      xhr.send();
    } catch {
      resolve(true);
    }
  });
}

async function openOriginal(url, record, onMissing) {
  // 같은 논문으로 합친 경우, 그 문장을 실제로 기록한 파일을 엶
  const target = record ? stripHash(record.url) : url;
  if (!(await fileExists(target))) {
    onMissing('파일을 찾을 수 없음: 원래 파일이 옮겨지거나 삭제되었습니다.');
    return;
  }
  chrome.tabs.create({ url: buildOpenUrl(target, record) });
}

// ---------- 화면 위쪽 안내 문구 ----------
function showNotice(el, message) {
  el.textContent = message;
  el.hidden = !message;
  clearTimeout(el._timer);
  if (message) el._timer = setTimeout(() => { el.hidden = true; }, 4000);
}

// ---------- CSV 내보내기 (엑셀에서 열림) ----------
// 기록 1개당 한 줄, 기록이 없는 열람 문헌도 한 줄씩 포함 (구분판 백업 겸용)
function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function buildCsv(taskName, task, excludedSites = []) {
  const header = ['과제', '분류', '종류', '제목', '저자', '발행처', '권', '호', '쪽', '발행일', 'DOI', '링크', '파일 위치',
    '열람일', '페이지', '기록 방식', '기록 시각', '문장'];
  const rows = [header];

  collectDocs(task, excludedSites).forEach(d => {
    let filePath = '';
    if (d.url.startsWith('file:')) {
      try { filePath = decodeURIComponent(d.url.replace(/^file:\/\/\/?/, '')); } catch { filePath = d.url; }
    }
    const base = [taskName, d.isReference ? '참고문헌' : '열람 문헌', d.isPdf ? 'PDF' : '웹',
      d.title, d.author, d.publisher, d.volume, d.issue, d.pages, d.published, d.doi, d.link, filePath, d.accessedAt];

    if (d.records.length === 0) {
      rows.push([...base, '', '', '', '']);
      return;
    }
    d.records
      .slice()
      .sort((a, b) => (a.page ?? Infinity) - (b.page ?? Infinity) || a.createdAt.localeCompare(b.createdAt))
      .forEach(r => {
        rows.push([...base,
          r.page ?? '',
          r.method === 'copy' ? '복사' : '출처 남기기',
          new Date(r.createdAt).toLocaleString('ko-KR'),
          r.text]);
      });
  });

  // 맨 앞의 ﻿는 엑셀이 한글을 깨지지 않게 읽도록 하는 표시
  return '﻿' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}

// 문자열을 파일로 내려받기
function downloadText(filename, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.replace(/[\\/:*?"<>|]/g, '_');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function todayString() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- 학술 논문인지 판단 [제안] ----------
// PDF뿐 아니라, 웹으로 기록했어도 논문 상세 페이지(DBpia·RISS·KCI 등)이거나
// DOI·권·호가 있으면 논문으로 봄. 대학 도서관 프록시 주소도 인식
// (예: www-dbpia-co-kr-ssl.access.yonsei.ac.kr → 점이 '-'로 바뀜)
const PAPER_PAGE = /(dbpia[.-]co[.-]kr[^/]*\/journal\/articleDetail|riss[.-]kr[^/]*\/.*(DetailView|detail)|kci[.-]go[.-]kr[^/]*\/kciportal\/.*[Aa]rtiView|scienceon[.-]kisti[.-]re[.-]kr[^/]*\/.*[Aa]rticle|kiss[.-]kstudy[.-]com[^/]*\/.*([Dd]etail|thesis)|earticle[.-]net[^/]*\/Article|koreascience[.-]kr[^/]*\/article)/;
function isPaper(d) {
  if (d.isPdf || d.doi || d.volume || d.issue) return true;
  return PAPER_PAGE.test(d.link || d.url || '');
}
