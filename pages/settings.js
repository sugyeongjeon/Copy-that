// =====================================================
// Copy That! - settings.js
// 2-7 설정: 수집 제외 사이트 추가·삭제, 단축키 안내, 내 컴퓨터 PDF 접근 상태
// 제외 사이트는 chrome.storage.local의 excludedSites(사이트 이름 목록)에 저장
// =====================================================

const siteInput = document.getElementById('siteInput');
const siteList = document.getElementById('siteList');
const siteMessage = document.getElementById('siteMessage');

// 자주 제외하는 사이트 (검색 결과, 메일, 초안 작성 화면) [제안]
const SUGGESTED = [
  'www.google.com',
  'search.naver.com',
  'mail.google.com',
  'mail.naver.com',
  'docs.google.com'
];

// 입력값을 사이트 이름으로 정리: 'https://Docs.Google.com/document/d/..' → 'docs.google.com'
function toSite(input) {
  let s = input.trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z]+:\/\//, ''); // https:// 등 제거
  s = s.split(/[/?#]/)[0];            // 경로 제거
  s = s.split(':')[0];                // 포트 제거
  return s;
}

function isValidSite(site) {
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site) || site === 'localhost';
}

function showSiteMessage(text, ok = false) {
  siteMessage.textContent = text;
  siteMessage.className = ok ? 'message ok' : 'message';
}

async function getSites() {
  const { excludedSites = [] } = await chrome.storage.local.get('excludedSites');
  return excludedSites;
}

async function addSite(raw) {
  const site = toSite(raw);
  if (!site) return showSiteMessage('사이트 주소를 입력하세요.');
  if (!isValidSite(site)) return showSiteMessage('사이트 주소 형식이 아닙니다. 예: docs.google.com');

  const sites = await getSites();
  if (sites.includes(site)) return showSiteMessage('이미 추가된 사이트입니다.');

  sites.push(site);
  await chrome.storage.local.set({ excludedSites: sites });
  siteInput.value = '';
  showSiteMessage(`${site}을(를) 제외 사이트에 추가했습니다.`, true);
}

async function removeSite(site) {
  const sites = (await getSites()).filter(s => s !== site);
  await chrome.storage.local.set({ excludedSites: sites });
  showSiteMessage(`${site}을(를) 제외 사이트에서 뺐습니다.`, true);
}

async function renderSites() {
  const sites = await getSites();

  siteList.innerHTML = '';
  if (sites.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = '추가한 제외 사이트가 없습니다.';
    siteList.appendChild(li);
  }
  sites.forEach(site => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = site;
    const del = document.createElement('button');
    del.textContent = '삭제';
    del.addEventListener('click', () => removeSite(site));
    li.append(name, del);
    siteList.appendChild(li);
  });

  // 아직 추가하지 않은 추천 사이트만 버튼으로 표시
  const suggestList = document.getElementById('suggestList');
  suggestList.innerHTML = '';
  const left = SUGGESTED.filter(s => !sites.includes(s));
  if (left.length === 0) suggestList.textContent = '모두 추가됨';
  left.forEach(site => {
    const btn = document.createElement('button');
    btn.textContent = '+ ' + site;
    btn.addEventListener('click', () => addSite(site));
    suggestList.appendChild(btn);
  });
}

document.getElementById('addBtn').addEventListener('click', () => addSite(siteInput.value));
siteInput.addEventListener('keydown', e => { if (e.key === 'Enter') addSite(siteInput.value); });

// ---------- 단축키 ----------
async function renderShortcut() {
  const commands = await chrome.commands.getAll();
  const cmd = commands.find(c => c.name === 'save-source');
  document.getElementById('shortcut').textContent =
    (cmd && cmd.shortcut) ? cmd.shortcut : '지정되지 않음 (다른 프로그램과 겹쳐 비어 있을 수 있음)';
}

document.getElementById('shortcutBtn').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// ---------- 내 컴퓨터 PDF 접근 상태 ----------
async function renderFileAccess() {
  const allowed = await chrome.extension.isAllowedFileSchemeAccess();
  const el = document.getElementById('fileAccess');
  el.textContent = allowed ? '허용됨' : '허용 안 됨 (다운로드한 PDF는 기록할 수 없음)';
  el.className = allowed ? 'status-ok' : 'status-no';
}

document.getElementById('detailsBtn').addEventListener('click', () => {
  chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
});

// ---------- 과제 모드 꺼짐 알림 (기본값: 켜짐) ----------
const remindOff = document.getElementById('remindOff');
chrome.storage.local.get('remindOff').then(({ remindOff: value }) => {
  remindOff.checked = value !== false;
});
remindOff.addEventListener('change', () => {
  chrome.storage.local.set({ remindOff: remindOff.checked });
});

// 다른 탭에서 바뀌어도 바로 반영
chrome.storage.onChanged.addListener(changes => {
  if (changes.excludedSites) renderSites();
});

// 단축키를 바꾸고 돌아오면 다시 표시
window.addEventListener('focus', () => { renderShortcut(); renderFileAccess(); });

renderSites();
renderShortcut();
renderFileAccess();
