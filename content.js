// =====================================================
// Copy That! - content.js
// 웹페이지 안에서 복사 감지, 선택 문장 읽기, 문헌 정보 수집, 안내 문구 표시
// =====================================================

// 현재 화면이 크롬 내장 PDF 뷰어인지 확인
const IS_PDF = document.contentType === 'application/pdf';

// ---------- 문헌 정보 수집 (참고문헌 작성용) ----------
// 학술 사이트의 citation_ 태그, 뉴스·블로그의 og:/article: 태그, 구조화 데이터(JSON-LD)를 차례로 확인
function metaAll(selector) {
  return [...document.querySelectorAll(selector)]
    .map(el => (el.getAttribute('content') || '').trim())
    .filter(Boolean);
}
function metaOne(...selectors) {
  for (const s of selectors) {
    const v = metaAll(s)[0];
    if (v) return v;
  }
  return '';
}

function readJsonLd() {
  const result = { author: '', published: '', publisher: '' };
  document.querySelectorAll('script[type="application/ld+json"]').forEach(script => {
    try {
      const data = JSON.parse(script.textContent);
      const items = Array.isArray(data) ? data : (data['@graph'] || [data]);
      items.forEach(item => {
        if (!result.author && item.author) {
          const authors = Array.isArray(item.author) ? item.author : [item.author];
          result.author = authors.map(a => (typeof a === 'string' ? a : a.name)).filter(Boolean).join(', ');
        }
        if (!result.published && item.datePublished) result.published = item.datePublished;
        if (!result.publisher && item.publisher) {
          result.publisher = typeof item.publisher === 'string' ? item.publisher : (item.publisher.name || '');
        }
      });
    } catch {}
  });
  return result;
}

function formatDate(value) {
  if (!value) return '';
  const d = new Date(value.replace(/\//g, '-'));
  if (Number.isNaN(d.getTime())) return value; // 날짜로 읽히지 않으면 원문 그대로
  return d.toISOString().slice(0, 10);
}

function collectDocInfo() {
  if (IS_PDF) return {}; // PDF는 문서 정보를 읽을 수 없음 → 기록 목록에서 직접 입력

  const ld = readJsonLd();

  // 저자: 학술 태그 → 일반 author 태그 → JSON-LD (주소 형태 값은 제외)
  let author = metaAll('meta[name="citation_author"]').join(', ')
    || metaOne('meta[name="author"]', 'meta[name="dc.creator"]', 'meta[name="DC.creator"]')
    || ld.author;
  if (/^https?:\/\//.test(author)) author = '';

  const title = metaOne('meta[name="citation_title"]', 'meta[property="og:title"]') || document.title;

  // 발행처: 학술지명 → 출판사 → JSON-LD → 사이트 이름 → 도메인
  const publisher = metaOne(
      'meta[name="citation_journal_title"]',
      'meta[name="citation_publisher"]',
      'meta[name="citation_conference_title"]',
      'meta[name="dc.publisher"]', 'meta[name="DC.publisher"]'
    )
    || ld.publisher
    || metaOne('meta[property="og:site_name"]')
    || location.hostname;

  const published = formatDate(
    metaOne(
      'meta[name="citation_publication_date"]',
      'meta[name="citation_date"]',
      'meta[property="article:published_time"]',
      'meta[name="date"]', 'meta[name="dc.date"]', 'meta[name="DC.date"]'
    ) || ld.published
  );

  // 논문 페이지: DOI·권·호·쪽 [제안: 웹에서 기록한 논문도 논문 형식으로 쓰기 위해]
  const paper = readPaperInfo();

  return { author, title, publisher, published, ...paper };
}

// DOI 정리: 'doi:10.xxx', 'https://doi.org/10.xxx' → '10.xxx'
function cleanDoi(value) {
  const m = (value || '').match(/10\.\d{4,9}\/[^\s"'<>]+/);
  return m ? m[0].replace(/[.,;)\]]+$/, '') : '';
}

// 학술 태그(citation_, prism., dc.)에서 DOI·권·호·쪽을 읽음
// 태그에 DOI가 없으면 학술 논문 페이지(citation_title이 있는 페이지)에 한해 doi.org 링크나 'DOI' 글자 옆 값을 찾음
function readPaperInfo() {
  let doi = cleanDoi(metaOne(
    'meta[name="citation_doi"]', 'meta[name="prism.doi"]', 'meta[name="dc.identifier"]',
    'meta[name="DC.identifier"]', 'meta[name="DC.Identifier"]'
  ));
  const isPaperPage = !!metaOne('meta[name="citation_title"]', 'meta[name="citation_journal_title"]')
    || /dbpia[.-]co[.-]kr[^/]*\/journal\/articleDetail|riss[.-]kr|kci[.-]go[.-]kr|scienceon[.-]kisti[.-]re[.-]kr|kiss[.-]kstudy[.-]com|earticle[.-]net|koreascience[.-]kr/.test(location.href);
  if (!doi && isPaperPage) {
    const link = document.querySelector('a[href*="doi.org/10."]');
    if (link) doi = cleanDoi(link.getAttribute('href'));
    if (!doi) {
      const m = (document.body ? document.body.innerText : '').match(/DOI\s*[:：]?\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[^\s"'<>]+)/i);
      if (m) doi = cleanDoi(m[1]);
    }
  }
  const volume = metaOne('meta[name="citation_volume"]', 'meta[name="prism.volume"]');
  const issue = metaOne('meta[name="citation_issue"]', 'meta[name="prism.number"]');
  const first = metaOne('meta[name="citation_firstpage"]', 'meta[name="prism.startingPage"]');
  const last = metaOne('meta[name="citation_lastpage"]', 'meta[name="prism.endingPage"]');
  const pages = first ? (last && last !== first ? `${first}-${last}` : first) : '';
  const info = {};
  if (doi) info.doi = doi;
  if (volume) info.volume = volume;
  if (issue) info.issue = issue;
  if (pages) info.pages = pages;
  return info;
}

// ---------- 페이지를 열면 문헌 정보 알리기 ----------
// 과제 모드일 때만 background.js가 저장함 (다운로드한 PDF와 연결, 구분판에 사용)
// 크롬 PDF 뷰어는 제목 자리에 주소 전체를 넣으므로, PDF는 파일명을 제목으로 씀
function pdfFileName() {
  try {
    return decodeURIComponent(location.pathname.split('/').pop()) || location.href;
  } catch {
    return location.href;
  }
}

// ---------- background.js로 안전하게 보내기 ----------
// 확장 프로그램을 새로고침(또는 업데이트)하면, 그 전에 열려 있던 탭의 content.js는
// 확장 프로그램과 연결이 끊김. 이때 sendMessage는 'Extension context invalidated' 오류를
// 바로 던지므로(.catch로 잡히지 않음) try로 감싸고, 이용자에게 새로고침을 안내함
let disconnected = false;

function safeSend(message) {
  if (disconnected) return false;
  try {
    if (!chrome.runtime || !chrome.runtime.id) throw new Error('disconnected');
    chrome.runtime.sendMessage(message).catch(() => {});
    return true;
  } catch {
    disconnected = true;
    return false;
  }
}

// ---------- 열람 문헌 수집 ----------
// A. 사이트 첫 화면은 수집하지 않음 [제안]
//    경로가 없거나 index·main·home 같은 첫 화면 이름이고, 주소 뒤 추가 정보(?…)도 없을 때
function isHomePage() {
  if (IS_PDF) return false;
  if (location.search.length > 1) return false; // '/?p=123'처럼 글 하나를 가리킬 수 있음
  const path = location.pathname.replace(/\/+$/, '').toLowerCase();
  return path === '' || /^\/(index|main|home|default)(\.[a-z]+)?$/.test(path);
}

// B. 화면에 10초 이상 띄워 둔 페이지만 열람 문헌으로 셈 [제안]
//    (다른 탭으로 옮기거나 창을 내리면 시간이 멈춤)
const DWELL_SECONDS = 10;

function pageInfo(type) {
  return {
    type,
    url: location.href,
    title: IS_PDF ? pdfFileName() : document.title,
    isPdf: IS_PDF,
    doc: collectDocInfo()
  };
}

if (!isHomePage()) {
  // 바로 보내는 정보: 다운로드한 PDF와 논문 페이지를 연결할 때 사용 (구분판에는 아직 안 보임)
  safeSend(pageInfo('PAGE_VISIT'));

  // 10초가 지나면 열람 문헌으로 확정
  let seen = 0;
  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    seen += 1;
    if (seen >= DWELL_SECONDS) {
      clearInterval(timer);
      safeSend(pageInfo('PAGE_DWELL'));
    }
  }, 1000);
}

// ---------- 복사 자동 기록 (웹페이지) ----------
let warned = false;
let lastCopy = null; // 과제 모드를 켠 뒤 방금 복사한 문장을 바로 기록하기 위해 보관
document.addEventListener('copy', () => {
  const text = window.getSelection().toString();
  if (!text.trim()) return;
  lastCopy = {
    type: 'COPY',
    text,
    title: document.title,
    url: location.href,
    doc: collectDocInfo()
  };
  const sent = safeSend(lastCopy);
  // 연결이 끊긴 탭에서 복사하면 한 번만 안내
  if (!sent && !warned) {
    warned = true;
    showToast('프로그램이 업데이트되어 이 페이지에서는 기록되지 않습니다.\n페이지를 새로고침(F5)한 뒤 다시 복사하세요.');
  }
});

// ---------- background.js의 요청 처리 ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // 단축키를 눌렀을 때 선택한 문장 알려 주기
  if (msg.type === 'GET_SELECTION') {
    sendResponse({ text: window.getSelection().toString(), isPdf: IS_PDF });
  }

  // 출처 남기기: 문헌 정보를 함께 보내고, PDF면 페이지 번호를 물어봄
  if (msg.type === 'ASK_PAGE_IF_PDF') {
    if (!IS_PDF) {
      sendResponse({ isPdf: false, page: null, cancelled: false, doc: collectDocInfo() });
    } else {
      const answer = window.prompt('이 문장이 있는 페이지 번호를 입력하세요.\n(모르면 비워 두고 확인)');
      if (answer === null) {
        sendResponse({ isPdf: true, page: null, cancelled: true, doc: {} });
      } else {
        const num = parseInt(answer, 10);
        sendResponse({
          isPdf: true,
          page: Number.isNaN(num) ? null : num,
          cancelled: false,
          doc: {},
          referrer: document.referrer // 웹에서 링크로 바로 연 PDF가 어느 페이지에서 왔는지
        });
      }
    }
  }

  // 안내 문구 띄우기
  if (msg.type === 'TOAST') {
    if (msg.kind === 'off') {
      showOffReminder(msg);
    } else if (msg.undo) {
      // 기록 직후: [취소] 버튼으로 바로 되돌리기
      showToast(msg.message, {
        label: '취소',
        onClick: () => {
          try {
            chrome.runtime.sendMessage({ type: 'UNDO', task: msg.undo.task, id: msg.undo.id })
              .then(res => showToast(res && res.ok ? '기록을 취소했습니다.' : '이미 지워진 기록입니다.'))
              .catch(() => {});
          } catch {
            showToast('페이지를 새로고침한 뒤 기록 목록에서 삭제하세요.');
          }
        }
      });
    } else {
      showToast(msg.message);
    }
  }
});

// ---------- 과제 모드 꺼짐 알림 (페이지마다 한 번만) ----------
let offWarned = false;
function showOffReminder(msg) {
  if (offWarned) return;
  offWarned = true;

  if (!msg.canTurnOn) {
    showToast(msg.message + '\n툴바의 Copy That! 아이콘을 눌러 과제 모드를 켜세요.');
    return;
  }
  showToast(msg.message, {
    label: `'${msg.taskName}' 과제 모드 켜기`,
    onClick: async () => {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'TURN_ON' });
        if (!res || !res.ok) return showToast('아이콘을 눌러 과제 이름을 입력하고 과제 모드를 켜세요.');
        // 켜자마자 방금 복사한 문장을 기록 (결과 안내는 background.js가 보냄)
        if (lastCopy) safeSend(lastCopy);
        else showToast(`'${res.task}' 과제 모드를 켰습니다.`);
      } catch {}
    }
  });
}

// ---------- 화면 오른쪽 아래에 안내 문구 표시 ----------
// action: { label, onClick } 을 넘기면 버튼이 함께 표시됨
function showToast(message, action) {
  const old = document.getElementById('copy-that-toast');
  if (old) old.remove();

  const toast = document.createElement('div');
  toast.id = 'copy-that-toast';
  toast.textContent = 'Copy That! · ' + message;
  if (action) {
    const btn = document.createElement('button');
    btn.textContent = action.label;
    Object.assign(btn.style, {
      display: 'block',
      marginTop: '8px',
      padding: '4px 10px',
      background: '#fff',
      color: '#222',
      border: 'none',
      borderRadius: '4px',
      fontSize: '12px',
      fontWeight: 'bold',
      cursor: 'pointer'
    });
    btn.addEventListener('click', () => {
      toast.remove();
      action.onClick();
    });
    toast.appendChild(btn);
  }
  Object.assign(toast.style, {
    position: 'fixed',
    right: '20px',
    bottom: '20px',
    zIndex: '2147483647',
    maxWidth: '360px',
    padding: '10px 14px',
    background: '#222',
    color: '#fff',
    fontSize: '13px',
    lineHeight: '1.5',
    borderRadius: '6px',
    boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
    fontFamily: 'sans-serif',
    whiteSpace: 'pre-line'
  });
  document.documentElement.appendChild(toast);
  // 버튼이 있으면 누를 시간을 주기 위해 5초 동안 표시
  const duration = action ? 5000 : (message.length > 30 ? 3500 : 2000);
  setTimeout(() => toast.remove(), duration);
}
