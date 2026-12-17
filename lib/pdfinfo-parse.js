// =====================================================
// Copy That! - pdfinfo-parse.js
// PDF 첫 페이지 글자에서 논문 정보 읽기 (파일 이름과 상관없음)
//
// 학술지마다 첫 페이지 표기가 달라서, 한 가지 형식에 맞추지 않고 조각별로 찾음
// - DOI, DBpia 논문 번호: 첫 페이지 어디서든
// - 학술지 표기: 맨 위 몇 줄을 이어 붙여 권·호·쪽·발행일을 각각 찾음
//     '번역학연구, 26(3), 113-145 (2025년 9월 30일)'
//     '영어영문학 연구 제68권 3호' + '(2026. 9): 401-424'
//     '○○학회지 Vol. 12, No. 4, pp. 55-80, 2024'
// - 저자: '민나래(충북대학교)', '홍길동* · 김철수**', '백 지 연․나 경 희'
// - 제목: 학술지 표기 다음 ~ 저자 앞
// 확실하지 않은 항목은 비워 둠 (빈칸은 DOI 조회나 이용자 수정으로 채움)
// =====================================================

function parsePdfFirstPage(rawLines) {
  const clean = s => (s || '')
    .replace(/[\u0000-\u001f\u007f﻿]/g, ' ') // 보이지 않는 제어 문자
    .replace(/\s+/g, ' ')
    .trim();
  const lines = rawLines.map(clean).filter(Boolean);
  const head = lines.slice(0, 25);
  const wide = lines.slice(0, 60); // 저자·한글 학술지명은 첫 페이지 중간에 있는 경우도 있음
  const info = { doi: '', nodeId: '', title: '', author: '', publisher: '', volume: '', issue: '', pages: '', published: '' };

  // ---------- DOI, DBpia 논문 번호 (첫 페이지 전체) ----------
  const all = lines.join('\n');
  const doi = all.match(/10\.\d{4,9}\/[^\s"'<>]+/);
  if (doi) info.doi = doi[0].replace(/[.,;:)\]]+$/, '');
  const node = all.match(/NODE\d{5,}/);
  if (node) info.nodeId = node[0];

  // ---------- 학술지 표기 (맨 위 5줄 안에서) ----------
  const VOL = /(?:제\s*)?(\d{1,4})\s*권|vol(?:ume)?\.?\s*(\d{1,4})/i;
  const ISSUE = /(?:제\s*)?(\d{1,3})\s*호|(?:no|issue)\.?\s*(\d{1,3})|(?:^|[^\d])(\d{1,4})\s*\((\d{1,3})\)/i;
  const PAGES = /(?:pp?\.?\s*)?(\d{1,5})\s*[-–~]\s*(\d{1,5})/g;
  const isHeaderLine = l =>
    VOL.test(l) || /(?:제\s*)?\d{1,3}\s*호|no\.\s*\d/i.test(l) || /\d{1,4}\s*\(\d{1,3}\)/.test(l) ||
    /^\(?\d{4}[.\s년]/.test(l) || /:\s*\d{1,5}\s*[-–~]\s*\d{1,5}/.test(l) || /issn|doi|https?:/i.test(l);

  // 쪽 번호 줄: '- 1447 -', '90'
  const isPageNumberLine = l => /^[-–—\s]*\d{1,5}[-–—\s]*$/.test(l);

  // 학술지 표기가 끝나는 줄 (맨 위 6줄 안, 중간에 영문 학술지명 같은 한 줄이 끼어 있어도 이어서 봄)
  let headerEnd = -1;
  for (let i = 0; i < Math.min(6, head.length); i++) {
    if (isHeaderLine(head[i]) || (isPageNumberLine(head[i]) && i < 2)) headerEnd = i;
    else if (headerEnd >= 0 && i - headerEnd > 1) break;
  }

  if (headerEnd >= 0) {
    const header = head.slice(0, headerEnd + 1).join(' ');

    // 권·호: '제68권 3호' / 'Vol. 12, No. 4' / '26(3)'
    const vm = header.match(VOL);
    if (vm) info.volume = vm[1] || vm[2];
    const im = header.match(ISSUE);
    if (im) {
      if (im[3] && im[4]) { info.volume = info.volume || im[3]; info.issue = im[4]; }
      else info.issue = im[1] || im[2] || '';
    }

    // 쪽: 연도(4자리-)처럼 보이는 것은 빼고 마지막 범위 사용
    const pageRanges = [...header.matchAll(PAGES)]
      .filter(m => !(m[1].length === 4 && Number(m[1]) > 1900 && Number(m[1]) < 2100 && m[2].length <= 2));
    if (pageRanges.length) {
      const p = pageRanges[pageRanges.length - 1];
      if (Number(p[2]) >= Number(p[1])) info.pages = `${p[1]}-${p[2]}`;
    }

    // 발행일: '2025년 9월 30일' / '(2026. 9)' / '2024.03.15' / '(2023)'
    // DOI·주소 줄의 숫자(예: 2023.6.42)를 날짜로 착각하지 않도록 그 줄은 빼고 찾음
    const dateText = head.slice(0, headerEnd + 1).filter(l => !/doi|https?:|issn/i.test(l)).join(' ');
    // 쪽 범위(pp.1447-1470) 같은 숫자를 날짜로 읽지 않도록, 그럴듯한 연도가 나올 때까지 차례로 확인
    const dateText2 = dateText.replace(/pp?\.?\s*\d{1,5}\s*[-–~]\s*\d{1,5}/gi, ' ');
    const tries = [
      ...dateText2.matchAll(/(\d{4})\s*(?:년|[.\-/])\s*(\d{1,2})(?:\s*(?:월|[.\-/])\s*(\d{1,2}))?/g),
      ...dateText2.matchAll(/\((\d{4})\)/g),
      ...dateText2.matchAll(/(?:^|\D)((?:19|20)\d{2})(?=\D|$)/g)
    ];
    for (const dm of tries) {
      const y = Number(dm[1]), mo = Number(dm[2] || 1), d = Number(dm[3] || 1);
      if (!(y > 1900 && y < 2100)) continue;
      info.published = (mo >= 1 && mo <= 12 && d >= 1 && d <= 31)
        ? [dm[1], dm[2] && dm[2].padStart(2, '0'), dm[3] && dm[3].padStart(2, '0')].filter(Boolean).join('-')
        : dm[1];
      break;
    }

    // 학술지명: 학술지 표기 줄들에서 주소·권·호 앞부분을 후보로 모으고, 한글 이름을 우선
    const candidates = [];
    for (const line of head.slice(0, headerEnd + 1)) {
      if (isPageNumberLine(line)) continue;
      const noUrl = line.replace(/https?:\/\/\S+|doi\s*:?\s*10\.\S+|issn\s*:?\s*[\d-]+x?/gi, ' ').replace(/\s+/g, ' ').trim();
      const cut = noUrl.search(/[,]?\s*(?:제\s*\d|\d{1,4}\s*권|vol(?:ume)?\.?\s*\d|\d{1,4}\s*\(\d|no\.?\s*\d|\(?\d{4}[,.)\s년])/i);
      const name = (cut >= 0 ? noUrl.slice(0, cut) : noUrl).replace(/[『』「」,:\s]+$/g, '').replace(/^[『「]/, '').trim();
      if (name && /[A-Za-z가-힣]/.test(name) && !/^\d/.test(name) && name.length <= 60) candidates.push(name);
    }
    const journal = candidates.find(c => /[가-힣]/.test(c)) || candidates[0];
    if (journal) info.publisher = journal;
  }

  // ---------- 한글 학술지명 우선 ----------
  // 맨 위가 영문 표기여도, 첫 페이지 어딘가에 '컴퓨터교육학회 논문지 2026년 제29권 제3호' 같은 한글 표기가 있으면 그것을 씀
  for (const l of wide) {
    const m = l.match(/^([가-힣][가-힣A-Za-z0-9 :·&]{1,40}?)\s*(?:\(?\d{4}\s*년?[.\s]*\d{0,2}\s*월?\)?\s*)?,?\s*(?:제\s*)?(\d{1,4})\s*권\s*(?:제\s*)?(\d{1,3})?\s*호?/);
    if (m && !/doi|https?:/i.test(l)) {
      if (!/[가-힣]/.test(info.publisher)) info.publisher = m[1].replace(/[,:\s]+$/, '').trim();
      if (!info.volume) info.volume = m[2];
      if (!info.issue && m[3]) info.issue = m[3];
      break;
    }
  }

  // ---------- 발행일자 표 ----------
  // '논문투고 / 심사완료 / 게재확정 / 발행일자' 아래 날짜가 나열된 경우: 가장 늦은 날짜가 발행일
  const pubLabel = wide.findIndex(l => /발행\s*일/.test(l));
  if (pubLabel >= 0) {
    const dates = wide.slice(pubLabel, pubLabel + 12).join(' ')
      .match(/\d{4}\s*[년.\-/]\s*\d{1,2}\s*[월.\-/]\s*\d{1,2}/g) || [];
    const parsed = dates.map(d => d.match(/\d+/g)).map(([y, mo, dd]) => `${y}-${mo.padStart(2, '0')}-${dd.padStart(2, '0')}`).sort();
    const latest = parsed[parsed.length - 1];
    if (latest && (!info.published || latest.startsWith(info.published.slice(0, 4)))) info.published = latest;
  }

  // ---------- 저자 ----------
  // 글자 사이 띄어쓰기 정리: '백 지 연' → '백지연'
  const joinSpacedSyllables = l => l.replace(/(^|[\s․·ㆍ•,])([가-힣](?: [가-힣]){1,4})(?=$|[\s․·ㆍ•,*†‡(])/g,
    (m, pre, name) => pre + name.replace(/ /g, ''));
  const SEP = /\s*[,·ㆍ․•‧∙]\s*|\s{2,}/;
  const nameRe = /^[가-힣]{2,5}\s*[*†‡\d)]*\s*(\([^)]*\))?$/;
  // 영문 이름: 'Bokyung Kim', 'Jung Heun Joo', 'SeBeom Im' (대문자로 시작하는 2~4단어)
  const nameEnRe = /^[A-Z][A-Za-z'’\-]+(?: [A-Z][A-Za-z'’\-]+){1,3}\s*[*†‡\d)]*$/;
  const stripMark = p => p.replace(/\s*[*†‡\d)]*\s*(\([^)]*\))?$/, '').trim();
  const isMarkLine = l => /^[*†‡\d\s,)]+$/.test(l);                     // '*', '1)', '**'
  const isAffiliationLine = l => /^\(.*\)$/.test(l);                     // '(서원대학교․충북대학교)'
  // 이름처럼 보이지만 이름이 아닌 단어 (제목 아래 소제목 등)
  const NOT_NAMES = /^(요약|초록|국문초록|영문초록|목차|차례|서론|본론|결론|개요|요지|목적|방법|결과|논의|논문|연구|주제어|핵심어|키워드|참고문헌|부록|감사의글|저자|교신저자|공동저자|제1저자)$/;
  const isAuthorLine = l => {
    const parts = joinSpacedSyllables(l).split(SEP).filter(Boolean);
    if (parts.length === 0 || parts.length > 8) return false;
    const ko = parts.every(p => nameRe.test(p) && !NOT_NAMES.test(stripMark(p)));
    const en = parts.every(p => nameEnRe.test(p));
    return ko || en;
  };
  // 제목이 끝나는 표시: 초록·요약 같은 소제목 줄
  const isSectionLine = l => /^(요\s*약|초\s*록|국문\s*초록|abstract|목\s*차|keywords?|주제어)(?=$|[\s:：])/i.test(l);

  const start = headerEnd + 1;

  // 저자 묶음 찾기 (이름 줄 + 사이사이 각주·소속 줄). 한글 묶음과 영문 묶음이 둘 다 있으면 한글을 씀
  const isKoreanLine = l => /[가-힣]/.test(l);
  const readBlock = from => {
    const names = [];
    const korean = isKoreanLine(wide[from]); // 한 묶음 안에서는 같은 언어 이름만 (한글 저자 뒤 영문 저자 줄은 따로)
    let i = from;
    for (; i < wide.length; i++) {
      if (isAuthorLine(wide[i]) && isKoreanLine(wide[i]) === korean) {
        joinSpacedSyllables(wide[i]).split(SEP).filter(Boolean).forEach(p => names.push(stripMark(p)));
      } else if (!isMarkLine(wide[i]) && !isAffiliationLine(wide[i])) break;
    }
    return { names: [...new Set(names)], end: i - 1 };
  };
  let firstAuthor = -1;
  const blocks = [];
  for (let i = start; i < wide.length && blocks.length < 3; i++) {
    if (isAuthorLine(wide[i])) {
      if (firstAuthor < 0) firstAuthor = i;
      const b = readBlock(i);
      blocks.push(b.names);
      i = b.end;
    }
  }
  const korean = blocks.find(names => names.some(n => /[가-힣]/.test(n)));
  const chosen = korean || blocks[0];
  if (chosen) info.author = chosen.join(', ');

  // ---------- 제목: 학술지 표기 다음 ~ (저자 줄 또는 초록·요약 소제목) 앞 ----------
  // 논문으로 볼 근거(학술지 표기나 저자)가 있을 때만 제목을 찾음
  let titleEnd = firstAuthor >= 0 ? firstAuthor : -1;
  for (let i = start; i < (titleEnd >= 0 ? titleEnd : head.length); i++) {
    if (isSectionLine(wide[i])) { titleEnd = i; break; }
  }
  if ((headerEnd >= 0 || firstAuthor >= 0) && titleEnd > start) {
    const titleLines = wide.slice(start, titleEnd)
      .filter(l => !isMarkLine(l) && !/doi|https?:|issn|received|accepted|투고|심사|게재/i.test(l))
      .map(l => l.replace(/\s*[*†‡]+\s*$/, '').replace(/\s*\d\)\s*$/, ''));
    if (titleLines.length >= 1 && titleLines.length <= 4) info.title = titleLines.join(' ').trim();
  }
  return info;
}

if (typeof module !== 'undefined') module.exports = { parsePdfFirstPage };
