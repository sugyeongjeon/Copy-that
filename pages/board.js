// =====================================================
// Copy That! - board.js
// 2-5 참고 문헌 구분판: 과제 모드 중 연 문헌을 참고문헌 / 열람 문헌으로 분류
// =====================================================

const taskSelect = document.getElementById('taskSelect');
const refList = document.getElementById('refList');
const viewList = document.getElementById('viewList');
const notice = document.getElementById('notice');

let viewTask = null;

async function render() {
  const { currentTask, tasks = {}, excludedSites = [] } =
    await chrome.storage.local.get(['currentTask', 'tasks', 'excludedSites']);

  viewTask = resolveViewTask(tasks, currentTask, viewTask);
  fillTaskSelect(taskSelect, tasks, currentTask, viewTask);

  const docs = [...collectDocs(tasks[viewTask], excludedSites).values()]
    .sort((a, b) => (b.lastVisitedAt || '').localeCompare(a.lastVisitedAt || '')); // 최근 문헌이 위로

  const refs = docs.filter(d => d.isReference);
  const views = docs.filter(d => !d.isReference);

  document.getElementById('refCount').textContent = `(${refs.length})`;
  document.getElementById('viewCount').textContent = `(${views.length})`;

  fillList(refList, refs, '아직 참고문헌이 없습니다.');
  fillList(viewList, views, viewTask ? '과제 모드 중 연 문헌이 여기에 표시됩니다.' : '과제가 없습니다.');
}

function fillList(container, docs, emptyText) {
  container.innerHTML = '';
  if (docs.length === 0) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = emptyText;
    container.appendChild(p);
    return;
  }
  // 웹 → PDF 순서로 작은 묶음 제목을 붙여 표시 (문헌이 없는 묶음은 생략)
  [[false, '웹'], [true, 'PDF']].forEach(([isPdf, label]) => {
    const part = docs.filter(d => d.isPdf === isPdf);
    if (part.length === 0) return;
    const h3 = document.createElement('h3');
    h3.className = 'section-title';
    h3.textContent = `${label} (${part.length})`;
    container.appendChild(h3);
    part.forEach(d => container.appendChild(renderDoc(d)));
  });
}

function renderDoc(d) {
  const row = document.createElement('div');
  row.className = 'doc';

  // 직접 체크 표시: 체크 = 참고문헌, 해제 = 열람 문헌
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = d.isReference;
  check.title = d.isReference ? '체크를 해제하면 열람 문헌으로 옮김' : '체크하면 참고문헌으로 옮김';
  check.addEventListener('change', () => setCheck(d.url, check.checked));

  const body = document.createElement('div');
  body.className = 'body';

  // 제목: 참고문헌은 기록 찾아보기로, 기록이 없는 문헌은 원문 열기
  const title = document.createElement('button');
  title.className = 'title';
  title.textContent = d.title; // 웹/PDF는 묶음 제목으로 구분
  title.addEventListener('click', () => {
    if (d.records.length > 0) {
      // 같은 탭에서 기록 찾아보기로 이동 [제안]
      location.href = `search.html?doc=${encodeURIComponent(d.url)}&task=${encodeURIComponent(viewTask)}`;
    } else {
      openOriginal(d.url, null, msg => showNotice(notice, msg));
    }
  });

  const meta = document.createElement('div');
  meta.className = 'meta';
  const parts = [];
  parts.push(d.records.length > 0 ? `기록 ${d.records.length}개` : '기록 없음');
  if (d.manual) parts.push('직접 분류');
  if (d.author) parts.push(d.author);
  meta.textContent = parts.join(' · ');

  body.append(title, meta);
  row.append(check, body);

  // C. 기록이 없는 열람 문헌은 목록에서 직접 뺄 수 있음 [제안]
  if (!d.isReference && d.records.length === 0) {
    const remove = document.createElement('button');
    remove.className = 'remove-btn';
    remove.textContent = '빼기';
    remove.title = '열람 문헌 목록에서 뺌';
    remove.addEventListener('click', () => removeVisited(d.url));
    row.appendChild(remove);
  }
  return row;
}

// 열람 문헌에서 빼기: 수집된 방문 기록을 지움
// (같은 페이지를 다시 10초 이상 보면 다시 수집됨)
async function removeVisited(url) {
  const { tasks = {} } = await chrome.storage.local.get('tasks');
  const task = tasks[viewTask];
  if (!task || !task.visited) return;
  // 같은 논문으로 합친 다른 파일의 방문 기록도 함께 지움
  Object.keys(task.visited).forEach(key => {
    if (docKeyOf(task, key) === url) delete task.visited[key];
  });
  if (task.checks) delete task.checks[url];
  await chrome.storage.local.set({ tasks });
  showNotice(notice, '열람 문헌에서 뺐습니다. 같은 페이지를 다시 10초 이상 보면 다시 수집됩니다.');
}

// 직접 체크/해제 저장
// 자동 분류와 같은 상태로 돌아오면 직접 분류 표시를 지움 [제안]
async function setCheck(url, checked) {
  const { tasks = {} } = await chrome.storage.local.get('tasks');
  const task = tasks[viewTask];
  if (!task) return;
  task.checks = task.checks || {};

  const hasRecords = (task.records || []).some(r => docKeyOf(task, r.url) === url);
  if (checked === hasRecords) delete task.checks[url];
  else task.checks[url] = checked;

  if (!checked && hasRecords) {
    showNotice(notice, '기록이 있는 문헌을 열람 문헌으로 옮겼습니다. 기록은 그대로 남아 있습니다.');
  }
  await chrome.storage.local.set({ tasks });
}

taskSelect.addEventListener('change', () => {
  viewTask = taskSelect.value || null;
  render();
});

chrome.storage.onChanged.addListener(render);
render();
