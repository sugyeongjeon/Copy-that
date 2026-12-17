// =====================================================
// Copy That! - offscreen.js
// 화면에 보이지 않는 문서에서 PDF 첫 페이지를 읽어 논문 정보 찾기
// (background.js는 PDF 읽기 도구를 직접 쓸 수 없어서 이 문서에 맡김)
// 사용 도구: pdf.js (Mozilla, Apache-2.0) — lib/PDFJS-LICENSE
// =====================================================

import * as pdfjsLib from './lib/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('lib/pdf.worker.min.mjs');

// 내 컴퓨터 파일(file://)도 읽을 수 있도록 XHR로 파일 내용을 가져옴
// ('파일 URL에 대한 액세스 허용'이 켜져 있어야 함)
function loadBytes(url) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url);
    xhr.responseType = 'arraybuffer';
    xhr.timeout = 20000;
    xhr.onload = () => (xhr.response && xhr.response.byteLength ? resolve(new Uint8Array(xhr.response)) : reject(new Error('empty')));
    xhr.onerror = () => reject(new Error('load failed'));
    xhr.ontimeout = () => reject(new Error('timeout'));
    xhr.send();
  });
}

// 첫 페이지 글자를 줄 단위로 모음 (같은 높이의 글자 조각을 한 줄로)
async function firstPageLines(data) {
  const loadingTask = pdfjsLib.getDocument({
    data,
    cMapUrl: chrome.runtime.getURL('lib/cmaps/'),
    cMapPacked: true,
    isEvalSupported: false
  });
  const doc = await loadingTask.promise;
  try {
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const lines = [];
    let cur = '', lastY = null;
    for (const item of content.items) {
      const y = Math.round(item.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 2) { lines.push(cur); cur = ''; }
      cur += item.str;
      lastY = y;
    }
    lines.push(cur);
    return lines;
  } finally {
    loadingTask.destroy(); // 읽은 PDF를 메모리에서 정리
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type !== 'PDF_EXTRACT') return; // 다른 메시지는 background.js가 처리
  (async () => {
    try {
      const data = await loadBytes(msg.url);
      const lines = await firstPageLines(data);
      sendResponse({ ok: true, info: parsePdfFirstPage(lines) });
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  return true; // 비동기 응답
});
