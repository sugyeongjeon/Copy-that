// =====================================================
// Copy That! - records.js
// 기록 목록: 문헌별로 묶어 참고문헌 정보와 기록된 문장을 표시
// - 웹 / PDF 묶음으로 나눠 표시
// - 문헌 정보는 한 줄 요약으로 접어 두고, 눌러서 펼치기
// - 참고문헌 정보 수정, 기록 하나씩 삭제, 과제 전체 삭제
// - 다른 과제의 기록 보기, CSV 파일로 내보내기
// (common.js의 collectDocs, buildCsv 등을 사용)
// =====================================================

const list = document.getElementById('list');
const taskSelect = document.getElementById('taskSelect');
const deleteTaskBtn = document.getElementById('deleteTaskBtn');
const exportBtn = document.getElementById('exportBtn');
const toggleAllBtn = document.getElementById('toggleAllBtn');

let viewTask = null;          // 지금 화면에 보여 주는 과제
let editing = false;          // 정보 수정 중에는 자동 새로고침을 멈춤
const expanded = new Set();   // 정보를 펼쳐 둔 문헌 주소
let shownUrls = [];           // 지금 화면에 있는 문헌 주소 (모두 펼치기용)

const FIELDS = [
  { key: 'author', label: '저자' },
  { key: 'title', label: '제목' },
  { key: 'publisher', label: '발행처' },
  { key: 'published', label: '발행일' },
  { key: 'volume', label: '권' },
  { key: 'issue', label: '호' },
  { key: 'pages', label: '쪽' },
  { key: 'doi', label: 'DOI' },
  { key: 'sourcePage', label: '링크' } // PDF를 받은 웹페이지 주소 (직접 입력 가능)
];

// ---------- 화면 그리기 ----------
async function render() {
  if (editing) return;

  const { currentTask, tasks = {} } = await chrome.storage.local.get(['currentTask', 'tasks']);
  viewTask = resolveViewTask(tasks, currentTask, viewTask);
  fillTaskSelect(taskSelect, tasks, currentTask, viewTask);
  deleteTaskBtn.disabled = !viewTask;
  exportBtn.disabled = !viewTask;

  list.innerHTML = '';
  const task = tasks[viewTask];

  // 기록이 있는 문헌만 (기록이 모두 지워진 문헌은 자동으로 사라짐)
  const docs = [...collectDocs(task).values()].filter(d => d.records.length > 0);
  shownUrls = docs.map(d => d.url);
  updateToggleAll();

  if (docs.length === 0) {
    list.innerHTML = '<p class="empty">아직 기록이 없습니다.</p>';
    return;
  }

  // 웹 → PDF 순서로 묶음 제목과 함께 표시 (문헌이 없는 묶음은 생략)
  [[false, '웹'], [true, 'PDF']].forEach(([isPdf, label]) => {
    const part = docs.filter(d => d.isPdf === isPdf);
    if (part.length === 0) return;
    const h2 = document.createElement('h2');
    h2.className = 'section-title';
    h2.textContent = `${label} (${part.length})`;
    list.appendChild(h2);
    part.forEach(d => {
      // PDF는 페이지 순서, 페이지가 같거나 없으면 기록 순서
      d.records.sort((a, b) => (a.page ?? Infinity) - (b.page ?? Infinity) || a.createdAt.localeCompare(b.createdAt));
      list.appendChild(renderDoc(viewTask, d));
    });
  });
}

function renderDoc(taskName, d) {
  const box = document.createElement('div');
  box.className = 'doc';
  const isOpen = expanded.has(d.url);

  // 제목
  const title = document.createElement('p');
  title.className = 'doc-title';
  title.textContent = d.title;
  box.appendChild(title);

  // 정보 항목 (비어 있으면 '확인 필요')
  const isLocalFile = d.url.startsWith('file:');
  const rows = [
    ['저자', d.author],
    ['발행처', d.publisher],
    ['발행일', d.published],
    ['열람일', d.accessedAt],
    ['링크', d.link]
  ];
  // 학술 논문 정보 (있을 때만 표시, 비어 있어도 '확인 필요'로 세지 않음)
  const volIssue = [d.volume && `${d.volume}권`, d.issue && `${d.issue}호`, d.pages && `${d.pages}쪽`].filter(Boolean).join(' ');
  // 논문이면 비어 있어도 항상 표시 (세 번째 값 true = 비어도 '확인 필요'로 세지 않음) [제안]
  const extraRows = [];
  if (isPaper(d)) {
    extraRows.push(['권·호·쪽', volIssue, true]);
    extraRows.push(['DOI', d.doi, true]);
  } else if (d.doi) {
    extraRows.push(['DOI', d.doi, true]);
  }
  if (isLocalFile) {
    let path = d.url;
    try { path = decodeURIComponent(d.url.replace(/^file:\/\/\/?/, '')); } catch {}
    rows.push(['파일 위치', path]);
  }
  // 논문(PDF)은 참고문헌에 링크를 넣지 않으므로 링크가 없어도 '확인 필요'로 세지 않음
  const missing = rows.filter(([label, value]) => !value && label !== '파일 위치' && !(d.isPdf && label === '링크'))
    .map(([label]) => label);
  rows.splice(3, 0, ...extraRows); // 발행일 다음에 표시

  // 접힌 상태: 한 줄 요약 + 확인 필요 개수 + 펼치기 버튼
  const summary = document.createElement('div');
  summary.className = 'summary';
  const sumText = document.createElement('span');
  sumText.className = 'summary-text';
  sumText.textContent = [d.author, d.publisher, d.published].filter(Boolean).join(' · ') || '문헌 정보 없음';
  summary.appendChild(sumText);
  if (missing.length > 0) {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = `확인 필요 ${missing.length}개`;
    badge.title = missing.join(', ');
    summary.appendChild(badge);
  }
  // PDF 정보가 비어 있으면: 논문 제목으로 학술 검색을 열어 줌
  // 제목에 한글이 있으면 DBpia, 없으면 Google Scholar [제안: 동료 피드백 반영]
  // → 검색 결과에서 그 논문 페이지를 열면 background.js가 자동으로 정보를 채움 [제안]
  if (d.isPdf && (!d.author || !d.publisher)) {
    const query = (d.title || '').replace(/(\.pdf)+$/i, '').replace(/\s*\(\d+\)$/, '');
    const korean = /[\uAC00-\uD7A3]/.test(query);
    const site = korean ? 'DBpia' : 'Google Scholar';
    const find = document.createElement('button');
    find.className = 'toggle-btn';
    find.textContent = `논문 정보 찾기 (${site}) ↗`;
    find.title = `논문 제목으로 ${site}를 검색합니다. 검색 결과에서 이 논문을 열면 정보가 자동으로 채워집니다.`;
    find.addEventListener('click', () => {
      const url = korean
        ? `https://www.dbpia.co.kr/search/topSearch?searchOption=all&query=${encodeURIComponent(query)}`
        : `https://scholar.google.com/scholar?q=${encodeURIComponent(query)}`;
      chrome.tabs.create({ url });
      showFindNotice(korean);
    });
    summary.appendChild(find);
  }
  const toggle = document.createElement('button');
  toggle.className = 'toggle-btn';
  toggle.textContent = isOpen ? '정보 접기 ▴' : '정보 펼치기 ▾';
  toggle.setAttribute('aria-expanded', String(isOpen));
  summary.appendChild(toggle);
  box.appendChild(summary);

  // 펼친 상태: 전체 정보 + 정보 수정 버튼
  const details = document.createElement('div');
  details.className = 'details';
  details.hidden = !isOpen;

  const info = document.createElement('div');
  info.className = 'info';
  rows.forEach(([label, value, optional]) => {
    const l = document.createElement('span');
    l.className = 'label';
    l.textContent = label;
    const v = document.createElement('span');
    if (!value && optional) {
      v.className = 'optional-empty';
      v.textContent = '찾지 못함 ([정보 수정]에서 입력 가능)';
    } else if (!value) {
      v.className = 'missing';
      v.textContent = '확인 필요';
    } else if (label === '링크') {
      const a = document.createElement('a');
      a.href = value;
      a.target = '_blank';
      a.textContent = value;
      v.appendChild(a);
    } else {
      v.textContent = value;
    }
    info.append(l, v);
  });
  details.appendChild(info);

  const editBtn = document.createElement('button');
  editBtn.className = 'edit-btn';
  editBtn.textContent = '정보 수정';
  editBtn.addEventListener('click', () => {
    editing = true;
    editBtn.hidden = true;
    details.insertBefore(renderEditForm(taskName, d), editBtn);
  });
  details.appendChild(editBtn);
  box.appendChild(details);

  toggle.addEventListener('click', () => {
    const open = details.hidden;
    details.hidden = !open;
    if (open) expanded.add(d.url); else expanded.delete(d.url);
    toggle.textContent = open ? '정보 접기 ▴' : '정보 펼치기 ▾';
    toggle.setAttribute('aria-expanded', String(open));
    updateToggleAll();
  });

  // 기록된 문장들
  d.records.forEach(r => {
    const item = document.createElement('div');
    item.className = 'record';

    const body = document.createElement('div');
    body.className = 'body';
    const meta = document.createElement('div');
    meta.className = 'meta';
    const page = r.isPdf ? (r.page ? `p.${r.page}` : '페이지 미입력') : '';
    const method = r.method === 'copy' ? '복사' : '출처 남기기';
    const time = new Date(r.createdAt).toLocaleString('ko-KR');
    meta.textContent = [page, time, method].filter(Boolean).join(' | ');
    const text = document.createElement('div');
    text.className = 'text';
    text.textContent = r.text;
    body.append(meta, text);

    const del = document.createElement('button');
    del.className = 'delete-btn';
    del.textContent = '삭제';
    del.addEventListener('click', () => deleteRecord(taskName, r.id));

    item.append(body, del);
    box.appendChild(item);
  });

  return box;
}

function renderEditForm(taskName, d) {
  const form = document.createElement('div');
  form.className = 'edit-form';
  const inputs = {};

  FIELDS.forEach(({ key, label }) => {
    const l = document.createElement('label');
    l.textContent = label;
    const input = document.createElement('input');
    input.value = d[key] || '';
    if (key === 'published') input.placeholder = '예: 2024-03-15 또는 2024';
    if (key === 'author') input.placeholder = '여러 명이면 쉼표로 구분';
    if (key === 'sourcePage') input.placeholder = '예: https://www.dbpia.co.kr/...';
    if (key === 'pages') input.placeholder = '예: 113-145';
    if (key === 'doi') input.placeholder = '예: 10.15749/jts.2025.26.3.004';
    inputs[key] = input;
    form.append(l, input);
  });

  const actions = document.createElement('div');
  actions.className = 'actions';
  const save = document.createElement('button');
  save.textContent = '저장';
  const cancel = document.createElement('button');
  cancel.textContent = '취소';
  actions.append(save, ' ', cancel);
  form.appendChild(actions);

  save.addEventListener('click', async () => {
    const { tasks = {} } = await chrome.storage.local.get('tasks');
    const task = tasks[taskName];
    if (!task) return;
    task.docs = task.docs || {};
    const before = task.docs[d.url] || { url: d.url, isPdf: d.isPdf, accessedAt: d.accessedAt };
    const updated = { ...before, url: d.url, edited: true };
    FIELDS.forEach(({ key }) => { updated[key] = inputs[key].value.trim(); });
    task.docs[d.url] = updated;
    editing = false;
    await chrome.storage.local.set({ tasks }); // 저장되면 onChanged로 화면이 새로 그려짐
  });

  cancel.addEventListener('click', () => {
    editing = false;
    render();
  });

  return form;
}

// ---------- 모두 펼치기 / 모두 접기 ----------
function updateToggleAll() {
  const allOpen = shownUrls.length > 0 && shownUrls.every(u => expanded.has(u));
  toggleAllBtn.textContent = allOpen ? '모두 접기' : '모두 펼치기';
  toggleAllBtn.disabled = shownUrls.length === 0;
}

toggleAllBtn.addEventListener('click', () => {
  const allOpen = shownUrls.every(u => expanded.has(u));
  shownUrls.forEach(u => (allOpen ? expanded.delete(u) : expanded.add(u)));
  editing = false;
  render();
});

// ---------- 기록 하나 삭제 ----------
async function deleteRecord(taskName, recordId) {
  if (!window.confirm('이 기록을 삭제하시겠습니까?')) return;

  const { tasks = {} } = await chrome.storage.local.get('tasks');
  const task = tasks[taskName];
  if (!task) return;
  task.records = task.records.filter(r => r.id !== recordId);
  // 문헌 정보(docs)는 남겨 둠: 같은 문헌을 다시 기록하면 직접 고친 정보가 그대로 쓰임
  await chrome.storage.local.set({ tasks });
}

// ---------- 과제 전체 삭제 ----------
deleteTaskBtn.addEventListener('click', async () => {
  if (!viewTask) return;
  const name = viewTask;
  if (!window.confirm(`정말 삭제하시겠습니까?\n'${name}' 과제의 기록과 문헌 정보가 모두 삭제되며 되돌릴 수 없습니다.`)) return;

  const { tasks = {}, currentTask } = await chrome.storage.local.get(['tasks', 'currentTask']);
  delete tasks[name];

  const update = { tasks };
  // 지금 쓰고 있는 과제를 지우면 과제 모드도 끔
  if (currentTask === name) {
    update.currentTask = null;
    update.taskMode = false;
  }
  viewTask = null;
  editing = false;
  await chrome.storage.local.set(update);
});

// ---------- CSV 파일로 내보내기 ----------
exportBtn.addEventListener('click', async () => {
  const { tasks = {}, excludedSites = [] } = await chrome.storage.local.get(['tasks', 'excludedSites']);
  const task = tasks[viewTask];
  if (!task) return;
  downloadText(`CopyThat_${viewTask}_${todayString()}.csv`, buildCsv(viewTask, task, excludedSites));
});

// ---------- 다른 과제 보기 ----------
taskSelect.addEventListener('change', () => {
  viewTask = taskSelect.value || null;
  editing = false;
  render();
});

// 다른 탭에서 기록이 추가되거나 지워지면 자동으로 새로고침
chrome.storage.onChanged.addListener(render);
render();

// '논문 정보 찾기' 안내 (화면 위쪽에 잠시 표시)
function showFindNotice(korean) {
  let el = document.getElementById('findNotice');
  if (!el) {
    el = document.createElement('p');
    el.id = 'findNotice';
    el.className = 'find-notice';
    list.parentNode.insertBefore(el, list);
  }
  el.textContent = korean
    ? '새 탭의 검색 결과에서 이 논문을 눌러 논문 페이지를 열면, 저자·학술지·발행일이 자동으로 채워집니다. (과제 모드가 꺼져 있어도 됩니다)'
    : '새 탭의 Google Scholar 검색 결과에서 이 논문 제목을 눌러 출판사 논문 페이지를 열면, 저자·학술지·발행일이 자동으로 채워집니다. (과제 모드가 꺼져 있어도 됩니다. 출판사 페이지에 따라 채워지지 않으면 [정보 수정]을 이용하세요)';
  el.hidden = false;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.hidden = true; }, 8000);
}
