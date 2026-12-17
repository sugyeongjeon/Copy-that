// =====================================================
// Copy That! - nav.js
// 모든 기능 화면 맨 위에 공통 메뉴 줄을 넣음 [제안: 동료 피드백 반영]
// 메뉴를 누르면 새 탭이 아니라 같은 탭에서 화면만 바뀜
// =====================================================

(function () {
  const MENU = [
    ['records', '기록 목록'],
    ['board', '구분판'],
    ['search', '기록 찾아보기'],
    ['references', '참고문헌 목록'],
    ['settings', '설정']
  ];
  const current = location.pathname.split('/').pop().replace('.html', '');

  const style = document.createElement('style');
  style.textContent = `
    .ct-nav { display: flex; align-items: stretch; flex-wrap: wrap; gap: 0;
      margin: 0 0 20px; border-bottom: 2px solid #000; font-size: 14px; }
    .ct-nav .ct-brand { font-weight: bold; padding: 8px 16px 8px 0; margin-right: 8px; color: #000; }
    .ct-nav a { padding: 8px 14px; color: #555; text-decoration: none; border: 1px solid transparent; border-bottom: none; }
    .ct-nav a:hover { color: #000; background: #f3f3f3; }
    .ct-nav a.active { color: #fff; background: #000; font-weight: bold; }
  `;
  document.head.appendChild(style);

  const nav = document.createElement('nav');
  nav.className = 'ct-nav';
  const brand = document.createElement('span');
  brand.className = 'ct-brand';
  brand.textContent = 'Copy That!';
  nav.appendChild(brand);
  MENU.forEach(([page, label]) => {
    const a = document.createElement('a');
    a.href = `${page}.html`;
    a.textContent = label;
    if (page === current) {
      a.className = 'active';
      a.setAttribute('aria-current', 'page');
    }
    nav.appendChild(a);
  });
  document.body.insertBefore(nav, document.body.firstChild);
})();
