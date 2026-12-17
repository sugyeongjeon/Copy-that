// =====================================================
// Copy That! - references.js
// 선택 기능 D: 참고문헌 목록 생성
// - 형식 선택 (APA 7판, MLA 9판, 국내 일반 형식)
// - '참고문헌'으로 분류된 문헌 자동 선택, 이용자가 더하거나 뺄 수 있음
// - 정보가 빠진 항목은 [확인 필요: 항목]으로 표시
// - 복사하기(서식 유지), 텍스트 파일로 저장
// =====================================================

const taskSelect = document.getElementById('taskSelect');
const formatSelect = document.getElementById('formatSelect');
const docList = document.getElementById('docList');
const refsEl = document.getElementById('refs');
const warning = document.getElementById('warning');
const notice = document.getElementById('notice');

let viewTask = null;
let docs = [];             // 현재 과제의 문헌 목록
let selected = new Map();  // 문헌 주소 → 포함 여부 (이용자가 바꾼 값)

const FORMAT_HINTS = {
  apa: 'APA 7판: 저자. (발행일). 제목. 발행처. 링크 — 논문은 학술지명·권을 기울임꼴로 쓰고, DOI가 있을 때만 링크를 넣습니다(DBpia 등 데이터베이스 주소는 넣지 않음).',
  mla: 'MLA 9판: 저자. "제목." 발행처, 발행일, 링크. 접속일. — 논문은 DOI가 있을 때만 링크를 넣고 접속일은 넣지 않습니다.',
  kr: '국내 일반 형식: 저자(발행일). 「제목」. 『학술지』, 권(호), 쪽. — 인터넷 글만 주소와 검색일을 넣습니다.'
};
const LIMIT_HINT = ' ※ 권·호·쪽수는 PDF 첫 페이지나 DOI에서 찾은 경우에만 들어갑니다. 영문 저자명의 성/이름 순서는 자동으로 바꾸지 않으므로 제출 전에 확인하세요.';

// 저장한 형식 불러오기
chrome.storage.local.get('refFormat').then(({ refFormat }) => {
  if (refFormat && FORMAT_HINTS[refFormat]) formatSelect.value = refFormat;
  render();
});

// ---------- 화면 그리기 ----------
async function render() {
  const { currentTask, tasks = {}, excludedSites = [] } =
    await chrome.storage.local.get(['currentTask', 'tasks', 'excludedSites']);
  viewTask = resolveViewTask(tasks, currentTask, viewTask);
  fillTaskSelect(taskSelect, tasks, currentTask, viewTask);
  document.getElementById('formatHint').textContent = FORMAT_HINTS[formatSelect.value] + LIMIT_HINT;

  docs = [...collectDocs(tasks[viewTask], excludedSites).values()];
  renderDocList();
  renderRefs();
}

function isSelected(d) {
  return selected.has(d.url) ? selected.get(d.url) : d.isReference;
}

// ---------- 왼쪽: 포함할 문헌 ----------
function renderDocList() {
  docList.innerHTML = '';
  if (docs.length === 0) {
    docList.innerHTML = '<p class="empty">이 과제에는 문헌이 없습니다.</p>';
    return;
  }
  [[false, '웹'], [true, 'PDF']].forEach(([isPdf, label]) => {
    const part = docs.filter(d => d.isPdf === isPdf);
    if (part.length === 0) return;
    const h3 = document.createElement('h3');
    h3.className = 'section-title';
    h3.textContent = `${label} (${part.length})`;
    docList.appendChild(h3);

    part.forEach(d => {
      const row = document.createElement('label');
      row.className = 'doc';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = isSelected(d);
      check.addEventListener('change', () => {
        selected.set(d.url, check.checked);
        renderRefs();
      });

      const body = document.createElement('span');
      body.append(d.title);
      const sub = document.createElement('div');
      sub.className = 'sub';
      sub.textContent = d.isReference ? '참고문헌' : '열람 문헌';
      const miss = missingFields(d);
      if (miss.length) {
        const m = document.createElement('span');
        m.className = 'miss';
        m.textContent = ` · 확인 필요 ${miss.length}개`;
        sub.appendChild(m);
      }
      body.appendChild(sub);
      row.append(check, body);
      docList.appendChild(row);
    });
  });
}

// 학술 논문인지 판단: isPaper(d) (common.js)

// 형식에 필요한데 비어 있는 항목
function missingFields(d) {
  const miss = [];
  if (!d.author) miss.push('저자');
  if (!d.published) miss.push('발행일');
  if (!d.publisher) miss.push('발행처');
  if (!isPaper(d) && !d.link) miss.push('링크'); // 논문은 링크가 없어도 됨
  return miss;
}

// ---------- 오른쪽: 생성 결과 ----------
function renderRefs() {
  const format = formatSelect.value;
  const chosen = docs.filter(isSelected);
  document.getElementById('count').textContent = `(${chosen.length}개)`;

  refsEl.innerHTML = '';
  if (chosen.length === 0) {
    refsEl.innerHTML = '<li class="empty">포함할 문헌을 선택하세요.</li>';
    warning.hidden = true;
    return;
  }

  const entries = chosen.map(d => ({ d, parts: formatEntry(d, format) }));
  entries.sort((a, b) => compareEntries(sortKey(a.d), sortKey(b.d)));

  entries.forEach(({ parts }) => {
    const li = document.createElement('li');
    parts.forEach(p => li.appendChild(partToNode(p)));
    refsEl.appendChild(li);
  });

  const incomplete = chosen.filter(d => missingFields(d).length > 0).length;
  if (incomplete > 0) {
    warning.hidden = false;
    warning.innerHTML = '';
    warning.append(`정보가 빠진 문헌이 ${incomplete}개 있습니다. 빨간색 [확인 필요] 부분은 `);
    const a = document.createElement('a');
    a.href = 'records.html';
    a.target = '_blank';
    a.textContent = '기록 목록';
    warning.append(a, '의 [정보 수정]에서 채우면 자동으로 반영됩니다.');
  } else {
    warning.hidden = true;
  }
}

// 정렬 기준: 저자, 저자가 없으면 제목
function sortKey(d) {
  return (d.author || d.title || '').trim();
}

// 국문(한글로 시작) → 그 밖의 순서, 같은 묶음 안에서는 가나다·알파벳순 [제안]
function compareEntries(a, b) {
  const ka = /^[가-힣]/.test(a) ? 0 : 1;
  const kb = /^[가-힣]/.test(b) ? 0 : 1;
  return ka - kb || a.localeCompare(b, 'ko');
}

// ---------- 형식별 만들기 ----------
// 결과는 조각 배열: { text, italic?, missing? } → 화면(서식)과 복사용 글자 둘 다 만들 수 있음
const t = text => ({ text });
const it = text => ({ text, italic: true });
const miss = label => ({ text: `[확인 필요: ${label}]`, missing: true });

function hasHangul(s) { return /[가-힣]/.test(s || ''); }

function splitAuthors(author) {
  return (author || '').split(/\s*[,;·]\s*/).map(s => s.trim()).filter(Boolean);
}

function parseDate(value) {
  const m = (value || '').match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
  if (!m) return null;
  return { y: m[1], m: m[2] ? Number(m[2]) : null, d: m[3] ? Number(m[3]) : null, raw: value };
}

const MONTHS_MLA = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];

// 링크: DOI가 있으면 DOI 주소를 우선 사용 (APA·MLA 권장)
// 학술 논문(PDF)은 DOI가 있을 때만 링크를 넣고, DBpia·RISS 같은 데이터베이스 주소는 넣지 않음
// 인터넷 글은 웹 주소를 넣음
function linkOf(d) {
  if (d.doi) return `https://doi.org/${d.doi}`;
  return isPaper(d) ? '' : d.link;
}

function formatEntry(d, format) {
  if (format === 'mla') return formatMla(d);
  if (format === 'kr') return formatKr(d);
  return formatApa(d);
}

// APA 7판
function formatApa(d) {
  const parts = [];
  const authors = splitAuthors(d.author);
  if (authors.length === 0) parts.push(miss('저자'));
  else if (authors.length === 1 || hasHangul(d.author)) parts.push(t(authors.join(', ')));
  else parts.push(t(authors.slice(0, -1).join(', ') + ', & ' + authors[authors.length - 1]));
  parts.push(t('. ('));

  const date = parseDate(d.published);
  if (!date) parts.push(miss('발행일'));
  else if (isPaper(d) || !date.m) parts.push(t(date.y));                 // 학술 논문: 연도만
  else parts.push(t([date.y, date.m, date.d].filter(Boolean).join('. ') + '.')); // 웹 문서: 연. 월. 일.
  parts.push(t('). '));

  // 웹 문서는 제목을, 학술 논문(PDF)은 학술지명을 기울임꼴로
  if (isPaper(d)) {
    parts.push(t(d.title + '. '));
    parts.push(d.publisher ? it(d.publisher) : miss('발행처'));
    // 학술지, 권(호), 쪽 — 권은 기울임꼴
    if (d.volume) { parts.push(t(', ')); parts.push(it(d.volume)); }
    if (d.issue) parts.push(t(`(${d.issue})`));
    if (d.pages) parts.push(t(`, ${d.pages}`));
    parts.push(t('. '));
  } else {
    parts.push(it(d.title));
    parts.push(t('. '));
    parts.push(d.publisher ? t(d.publisher + '. ') : miss('발행처'));
    if (!d.publisher) parts.push(t('. '));
  }
  if (linkOf(d)) parts.push(t(linkOf(d)));
  else if (!isPaper(d)) parts.push(miss('링크'));
  else parts[parts.length - 1] = t('.');   // 논문에 DOI가 없으면 링크 없이 마침표로 끝냄
  return parts;
}

// MLA 9판
function formatMla(d) {
  const parts = [];
  const authors = splitAuthors(d.author);
  if (authors.length === 0) parts.push(miss('저자'));
  else if (authors.length === 1) parts.push(t(authors[0]));
  else if (hasHangul(d.author)) parts.push(t(authors.length === 2 ? authors.join(', ') : `${authors[0]} 외`)); // 국문 저자
  else if (authors.length === 2) parts.push(t(`${authors[0]}, and ${authors[1]}`));
  else parts.push(t(`${authors[0]}, et al`));
  parts.push(t('. "' + d.title + '." '));
  parts.push(d.publisher ? it(d.publisher) : miss('발행처'));
  parts.push(t(', '));
  if (d.volume) parts.push(t(`vol. ${d.volume}, `));
  if (d.issue) parts.push(t(`no. ${d.issue}, `));

  const date = parseDate(d.published);
  if (!date) parts.push(miss('발행일'));
  else parts.push(t([date.d, date.m ? MONTHS_MLA[date.m - 1] : null, date.y].filter(Boolean).join(' ')));
  if (d.pages) parts.push(t(`, pp. ${d.pages}`));
  if (linkOf(d)) parts.push(t(`, ${linkOf(d)}`));
  else if (!isPaper(d)) { parts.push(t(', ')); parts.push(miss('링크')); }
  parts.push(t('.'));

  // 접속일은 인터넷 글에만 (논문은 넣지 않음)
  const acc = parseDate(d.accessedAt);
  if (!isPaper(d) && acc) parts.push(t(` Accessed ${[acc.d, acc.m ? MONTHS_MLA[acc.m - 1] : null, acc.y].filter(Boolean).join(' ')}.`));
  return parts;
}

// 국내 일반 형식
function formatKr(d) {
  const parts = [];
  const authors = splitAuthors(d.author);
  parts.push(authors.length ? t(authors.join(', ')) : miss('저자'));
  parts.push(t('('));
  const date = parseDate(d.published);
  parts.push(date ? t(date.raw.replace(/-/g, '.')) : miss('발행일'));
  parts.push(t('). 「' + d.title + '」. '));
  // 학술 논문은 『학술지』, 권(호), 쪽
  if (d.publisher && isPaper(d)) {
    parts.push(t(`『${d.publisher}』`));
    if (d.volume) parts.push(t(`, ${d.volume}`));
    if (d.issue) parts.push(t(`(${d.issue})`));
    if (d.pages) parts.push(t(`, ${d.pages}`));
  } else {
    parts.push(d.publisher ? t(d.publisher) : miss('발행처'));
  }
  parts.push(t('.'));
  // 국내 형식: 논문은 링크·열람일을 넣지 않고, 인터넷 글만 주소와 검색일을 넣음
  if (!isPaper(d)) {
    parts.push(t(' '));
    parts.push(d.link ? t(d.link) : miss('링크'));
    if (d.accessedAt) parts.push(t(` (검색일: ${d.accessedAt.replace(/-/g, '.')}.)`));
  }
  return parts;
}

// ---------- 조각을 화면·글자로 바꾸기 ----------
function partToNode(p) {
  if (p.italic) { const i = document.createElement('i'); i.textContent = p.text; return i; }
  if (p.missing) { const s = document.createElement('span'); s.className = 'missing'; s.textContent = p.text; return s; }
  return document.createTextNode(p.text);
}

function plainText(parts) {
  return parts.map(p => p.text).join('');
}

function escapeHtml(s) {
  return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function currentEntries() {
  const format = formatSelect.value;
  return docs.filter(isSelected)
    .sort((a, b) => compareEntries(sortKey(a), sortKey(b)))
    .map(d => formatEntry(d, format));
}

// ---------- 복사하기: 워드·한글에 붙여넣으면 기울임꼴 유지 ----------
document.getElementById('copyBtn').addEventListener('click', async () => {
  const entries = currentEntries();
  if (entries.length === 0) return;
  const plain = entries.map(plainText).join('\n');
  const html = entries.map(parts =>
    '<p>' + parts.map(p => p.italic ? `<i>${escapeHtml(p.text)}</i>` : escapeHtml(p.text)).join('') + '</p>'
  ).join('');
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([plain], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' })
    })]);
  } catch {
    await navigator.clipboard.writeText(plain); // 서식 복사가 안 되면 글자만
  }
  showNotice(notice, `참고문헌 ${entries.length}개를 복사했습니다. 문서에 붙여넣으세요.`);
});

// ---------- 텍스트 파일로 저장 ----------
document.getElementById('saveBtn').addEventListener('click', () => {
  const entries = currentEntries();
  if (entries.length === 0) return;
  const name = formatSelect.options[formatSelect.selectedIndex].text;
  downloadText(`참고문헌_${viewTask}_${name}_${todayString()}.txt`,
    entries.map(plainText).join('\r\n'), 'text/plain;charset=utf-8');
});

// ---------- 선택 도구 ----------
document.getElementById('selectRefs').addEventListener('click', () => { selected = new Map(); renderDocList(); renderRefs(); });
document.getElementById('selectAll').addEventListener('click', () => { docs.forEach(d => selected.set(d.url, true)); renderDocList(); renderRefs(); });
document.getElementById('selectNone').addEventListener('click', () => { docs.forEach(d => selected.set(d.url, false)); renderDocList(); renderRefs(); });

formatSelect.addEventListener('change', () => {
  chrome.storage.local.set({ refFormat: formatSelect.value }); // 다음에 열 때도 같은 형식
  document.getElementById('formatHint').textContent = FORMAT_HINTS[formatSelect.value] + LIMIT_HINT;
  renderRefs();
});

taskSelect.addEventListener('change', () => {
  viewTask = taskSelect.value || null;
  selected = new Map();
  render();
});

// 기록 목록에서 정보를 고치면 바로 반영 (형식 저장은 다시 그릴 필요 없음)
chrome.storage.onChanged.addListener(changes => {
  if (changes.tasks || changes.excludedSites) render();
});
