// =====================================================
// Copy That! - search.js
// 2-6 기록 찾아보기: 기록 안에서만 검색하고, 문헌별로 묶어 페이지 순서로 표시
// - 구분판에서 문헌을 고르고 들어오면 그 문헌의 기록만 표시
// - 결과를 누르면 원문의 해당 페이지(PDF) 또는 문장 위치(웹)를 엶
// =====================================================

const taskSelect = document.getElementById('taskSelect');
const keywordInput = document.getElementById('keyword');
const filterText = document.getElementById('filter');
const notice = document.getElementById('notice');
const summary = document.getElementById('summary');
const results = document.getElementById('results');

const params = new URLSearchParams(location.search);
let viewTask = params.get('task') || null;
let docFilter = params.get('doc') || null; // 구분판에서 고른 문헌

async function render() {
  const { currentTask, tasks = {}, excludedSites = [] } =
    await chrome.storage.local.get(['currentTask', 'tasks', 'excludedSites']);

  viewTask = resolveViewTask(tasks, currentTask, viewTask);
  fillTaskSelect(taskSelect, tasks, currentTask, viewTask);

  const docs = collectDocs(tasks[viewTask], excludedSites);
  const keyword = keywordInput.value.trim().toLowerCase();

  // 문헌 필터 표시
  if (docFilter && docs.has(docFilter)) {
    filterText.hidden = false;
    filterText.innerHTML = '';
    filterText.append(`선택한 문헌: ${docs.get(docFilter).title} `);
    const clear = document.createElement('button');
    clear.textContent = '전체 문헌 보기';
    clear.addEventListener('click', () => { docFilter = null; render(); });
    filterText.appendChild(clear);
  } else {
    docFilter = null;
    filterText.hidden = true;
  }

  results.innerHTML = '';
  if (!viewTask) {
    summary.textContent = '과제가 없습니다.';
    return;
  }

  // 검색: 기록된 문장 + 문헌 제목·저자·발행처에서 찾음 (대소문자 구분 없음)
  // 문헌 정보가 맞으면 그 문헌의 기록을 모두 보여 줌
  const groups = [];
  docs.forEach(d => {
    if (docFilter && d.url !== docFilter) return;
    if (d.records.length === 0) return;
    const docHit = !!keyword && [d.title, d.author, d.publisher]
      .some(v => (v || '').toLowerCase().includes(keyword));
    const matched = d.records.filter(r => !keyword || docHit || r.text.toLowerCase().includes(keyword));
    if (matched.length === 0) return;
    matched.sort((a, b) => (a.page ?? Infinity) - (b.page ?? Infinity) || a.createdAt.localeCompare(b.createdAt));
    groups.push({ doc: d, records: matched, docHit });
  });

  const total = groups.reduce((n, g) => n + g.records.length, 0);

  // 결과 없음: '기록 없음'과 함께 이 과제에서 읽은 문헌 목록 표시
  if (total === 0) {
    summary.textContent = keyword ? `'${keywordInput.value.trim()}' 기록 없음` : '아직 기록이 없습니다.';
    renderReadDocs(docs);
    return;
  }

  summary.textContent = keyword
    ? `'${keywordInput.value.trim()}' 검색 결과: 문헌 ${groups.length}개, 기록 ${total}개`
    : `전체 기록: 문헌 ${groups.length}개, 기록 ${total}개`;

  groups.forEach(({ doc, records, docHit }) => {
    const box = document.createElement('div');
    box.className = 'group';
    const h2 = document.createElement('h2');
    h2.append(doc.isPdf ? '[PDF] ' : '[웹] ');
    appendHighlighted(h2, doc.title, keyword);
    box.appendChild(h2);

    // 저자·발행처 한 줄 (검색어가 있으면 강조)
    const sub = [doc.author, doc.publisher, doc.published].filter(Boolean).join(' · ');
    if (sub) {
      const p = document.createElement('p');
      p.className = 'doc-sub';
      appendHighlighted(p, sub, keyword);
      if (docHit) p.append(' — 문헌 정보와 일치');
      box.appendChild(p);
    }

    records.forEach(r => {
      const row = document.createElement('div');
      row.className = 'result';

      const page = document.createElement('span');
      page.className = 'page';
      page.textContent = r.isPdf ? (r.page ? `p.${r.page}` : '페이지 없음') : '웹';

      const text = document.createElement('span');
      text.className = 'text';
      appendHighlighted(text, r.text, keyword);

      const open = document.createElement('button');
      open.textContent = '원문 열기';
      open.addEventListener('click', () => openOriginal(doc.url, r, msg => showNotice(notice, msg)));

      row.append(page, text, open);
      box.appendChild(row);
    });
    results.appendChild(box);
  });
}

// 검색어를 노란색으로 강조
function appendHighlighted(el, text, keyword) {
  if (!keyword) { el.textContent = text; return; }
  const lower = text.toLowerCase();
  let i = 0;
  while (i < text.length) {
    const found = lower.indexOf(keyword, i);
    if (found === -1) { el.append(text.slice(i)); break; }
    el.append(text.slice(i, found));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(found, found + keyword.length);
    el.appendChild(mark);
    i = found + keyword.length;
  }
}

// 이 과제에서 읽은 문헌 목록 (검색 결과가 없을 때)
function renderReadDocs(docs) {
  if (docs.size === 0) return;
  const p = document.createElement('p');
  p.textContent = '이 과제에서 읽은 문헌:';
  const ul = document.createElement('ul');
  ul.className = 'doc-list';
  [...docs.values()]
    .sort((a, b) => (b.lastVisitedAt || '').localeCompare(a.lastVisitedAt || ''))
    .forEach(d => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.className = 'link-btn';
      btn.textContent = (d.isPdf ? '[PDF] ' : '[웹] ') + d.title;
      btn.addEventListener('click', () => openOriginal(d.url, null, msg => showNotice(notice, msg)));
      li.append(btn, d.records.length ? ` (기록 ${d.records.length}개)` : ' (기록 없음)');
      ul.appendChild(li);
    });
  results.append(p, ul);
}

// 입력하는 동안 바로 검색 (0.2초 기다렸다가)
let timer;
keywordInput.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(render, 200);
});
document.getElementById('searchBtn').addEventListener('click', render);
keywordInput.addEventListener('keydown', e => { if (e.key === 'Enter') render(); });

taskSelect.addEventListener('change', () => {
  viewTask = taskSelect.value || null;
  docFilter = null;
  render();
});

chrome.storage.onChanged.addListener(render);
keywordInput.focus();
render();
