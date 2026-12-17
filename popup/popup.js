// =====================================================
// Copy That! - popup.js
// 2-1: 과제 선택(신규 과제 추가 / 기존 과제), 과제 모드 켜기/끄기
// 동료 피드백 반영 [제안]: '과제 이름' 입력칸과 '기존 과제' 목록을 '과제 선택' 하나로 합침
//   - 기본값은 '신규 과제 추가', 그 아래에 저장된 과제
//   - '신규 과제 추가'를 골랐을 때만 '신규 과제 이름' 입력칸을 보여 줌
// =====================================================

const NEW_TASK = '__new__';
const taskSelect = document.getElementById('taskSelect');
const newTaskRow = document.getElementById('newTaskRow');
const nameInput = document.getElementById('taskName');
const modeToggle = document.getElementById('taskMode');
const messageText = document.getElementById('message');
const statusText = document.getElementById('status');
const privacyIntro = document.getElementById('privacyIntro');
let noticeSeen = false; // 개인정보 안내를 확인했는지
let taskNames = [];     // 저장된 과제 이름 목록

// ---------- 처음 열 때 저장된 상태 불러오기 ----------
async function load() {
  const { currentTask, taskMode, tasks = {}, privacyNoticeSeen } =
    await chrome.storage.local.get(['currentTask', 'taskMode', 'tasks', 'privacyNoticeSeen']);

  // 처음 열 때(확인 전까지) 개인정보 안내를 보여 줌 [제안]
  noticeSeen = !!privacyNoticeSeen;
  privacyIntro.hidden = noticeSeen;

  // 저장된 과제를 '신규 과제 추가' 아래에 채우기
  taskNames = Object.keys(tasks);
  taskNames.forEach(name => addOption(name, tasks[name].records.length));

  // 쓰던 과제가 있으면 그 과제를 선택한 상태로 시작
  taskSelect.value = (currentTask && tasks[currentTask]) ? currentTask : NEW_TASK;
  modeToggle.checked = !!taskMode;
  render();
}

function addOption(name, count) {
  const option = document.createElement('option');
  option.value = name;
  option.textContent = `${name} (기록 ${count}개)`;
  taskSelect.appendChild(option);
}

// 지금 선택된 과제 이름 (신규면 입력칸의 이름)
function selectedName() {
  return taskSelect.value === NEW_TASK ? nameInput.value.trim() : taskSelect.value;
}

// ---------- 화면 상태 표시 ----------
function render() {
  const on = modeToggle.checked;
  statusText.textContent = on
    ? `과제 모드 켜짐: ${selectedName()}`
    : '과제 모드 꺼짐';
  // '신규 과제 추가'를 골랐을 때만 이름 입력칸 표시
  newTaskRow.hidden = taskSelect.value !== NEW_TASK;
  // 과제 모드가 켜져 있는 동안은 과제를 바꿀 수 없음 [제안]
  nameInput.disabled = on;
  taskSelect.disabled = on;
}

function showMessage(text) {
  messageText.textContent = text;
}

// ---------- 개인정보 안내 ----------
document.getElementById('privacyOk').addEventListener('click', async () => {
  await chrome.storage.local.set({ privacyNoticeSeen: true });
  noticeSeen = true;
  privacyIntro.hidden = true;
  showMessage('');
});

// ---------- 과제 모드 켜기 ----------
async function turnOn(name) {
  const { tasks = {} } = await chrome.storage.local.get('tasks');
  if (!tasks[name]) {
    tasks[name] = { createdAt: new Date().toISOString(), records: [] };
  }
  await chrome.storage.local.set({ tasks, currentTask: name, taskMode: true });

  // 새로 만든 과제는 목록에 넣고 선택 상태로 바꿈
  if (!taskNames.includes(name)) {
    taskNames.push(name);
    addOption(name, 0);
  }
  taskSelect.value = name;
  nameInput.value = '';
  modeToggle.checked = true;
  showMessage('');
  render();
}

// ---------- 과제 모드 스위치 ----------
modeToggle.addEventListener('change', async () => {
  showMessage('');

  // 끄기
  if (!modeToggle.checked) {
    await chrome.storage.local.set({ taskMode: false });
    render();
    return;
  }

  // 켜기: 일단 체크를 되돌리고 조건을 확인
  modeToggle.checked = false;

  // 안내를 확인하기 전에는 과제 모드를 켜지 않음 (처음 한 번만) [제안]
  if (!noticeSeen) {
    showMessage('위 안내를 확인한 뒤 과제 모드를 켜세요.');
    return;
  }

  const name = selectedName();
  if (!name) {
    showMessage('신규 과제 이름을 입력하세요.');
    nameInput.focus();
    return;
  }

  // 신규 과제 이름이 이미 있는 과제와 같으면 목록에서 고르도록 안내
  if (taskSelect.value === NEW_TASK && taskNames.includes(name)) {
    showMessage('이미 있는 과제 이름입니다. 위 과제 선택 목록에서 고르거나 다른 이름을 입력하세요.');
    nameInput.select();
    return;
  }

  turnOn(name);
});

// 과제 선택을 바꾸면 입력칸 표시 여부를 다시 정함
taskSelect.addEventListener('change', () => {
  showMessage('');
  render();
  if (taskSelect.value === NEW_TASK) nameInput.focus();
});

// 신규 과제 이름 입력 후 Enter로 과제 모드 켜기 [제안]
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !modeToggle.checked) {
    modeToggle.checked = true;
    modeToggle.dispatchEvent(new Event('change'));
  }
});

// ---------- 전용 페이지 열기 ----------
// 이미 열린 Copy That! 화면 탭이 있으면 그 탭에서 화면만 바꾸고, 없을 때만 새 탭을 엶 [제안]
async function openPage(page) {
  const base = chrome.runtime.getURL('pages/');
  const url = `${base}${page}.html`;
  const tabs = await chrome.tabs.query({});
  const mine = tabs.filter(t => t.url && t.url.startsWith(base));
  const win = await chrome.windows.getCurrent();
  const target = mine.find(t => t.windowId === win.id) || mine[0];
  if (target) {
    await chrome.tabs.update(target.id, { url, active: true });
    await chrome.windows.update(target.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
  window.close();
}

document.querySelectorAll('.nav button').forEach(btn => {
  btn.addEventListener('click', () => openPage(btn.dataset.page));
});

// 참고문헌 목록 생성 화면 열기
document.getElementById('refsLink').addEventListener('click', (e) => {
  e.preventDefault();
  openPage('references');
});

// 설정 화면 열기
document.getElementById('settingsLink').addEventListener('click', (e) => {
  e.preventDefault();
  openPage('settings');
});

load();
