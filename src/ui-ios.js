
/* ===== 骨架导航 + 全局交互（页面切换、Toast、各类弹窗开合） ===== */

/* v453：脚本版本号。页面（nfo-editor-ios.html）里也有一个同值的 __PAGE_VER，
   两边不一致就说明「新页面配到了缓存里的旧脚本」——那是会把人卡在启动页的死法，
   由页面里的自愈逻辑清掉离线缓存重载一次。 */
window.__SCRIPT_VER = '540';

var currentPage = '';
var detailReturnPage = 'home';   // v501：从哪个页进的详情页，返回就回哪个（日历页专用，其余仍回首页）
/* ===== 页面转场：纯平移，不淡入淡出 =====
   进详情：详情页从屏幕右侧平移进屏；返回：向右平移出屏。进出同一时长、同一条曲线。
   v487：**取消「首页同时左推 28px」**。那点位移看着像立体，代价却是首页整层变成被
   transform 的合成层：一是它的底图/压暗层（fixed）包含块会跟着变，二是每帧都要把
   一整屏（焦点区大图 + 四排卡片 + 模糊层）重新光栅化 —— 滑到最后那一下顿就是指它。
   现在首页完全不动，相当于一张已经画好的静态底片，详情页在上面滑；手感与系统里
   「不动前一层、只推后一层」的转场一致。 */
var PAGE_SLIDE_MS = 380;
var PAGE_SLIDE_EASE = 'cubic-bezier(.32,.72,0,1)';
function clearDetailTransforms(){
  var dp = document.getElementById('page-detail');
  if (dp){ dp.style.transition = ''; dp.style.transform = ''; dp.style.boxShadow = ''; dp.style.willChange = ''; }
}
/* v465：等转场真正结束再做收尾。
   原来用的是 setTimeout(PAGE_SLIDE_MS)，和动画是「竞速」：主线程一忙，定时器就会在动画还剩最后
   一小段时抢跑，收尾里那些同步活（切页、改 DOM、重新排版）又把主线程占住，最后那几十像素就冻一下
   再消失 —— 就是「点返回，快贴边时卡一下」。改成听 transitionend，定时器只做兜底（且留足余量）。
   每次调用会作废上一个等待中的收尾（连点返回 / 返回途中又进详情时不会互相打架）。 */
var slideToken = 0;
function finishSlide(el, ms, fn){
  if (!el){ fn(); return; }
  var token = ++slideToken;
  var done = false;
  function cleanup(){ el.removeEventListener('transitionend', onEnd); }
  function run(){
    if (done || token !== slideToken){ cleanup(); return; }
    done = true;
    cleanup();
    /* 再等两帧（约 32ms）才做收尾：让「详情页彻底移出屏幕」这一帧先真正画出来。
       原来收尾和动画最后一帧挤在一起，主线程一被占住，最后那几十像素就冻在屏幕上不动，
       过一会儿才「啪」地消失 —— 手感就是返回快贴边时顿一下。 */
    setTimeout(function(){
      if (token !== slideToken) return;
      fn();
    }, 32);
  }
  function onEnd(e){
    if (e.target !== el) return;
    if (e.propertyName && e.propertyName !== 'transform') return;
    run();
  }
  el.addEventListener('transitionend', onEnd);
  setTimeout(run, ms + 320);      // 兜底：真机偶尔拿不到 transitionend
}
/* 转场结束后的重活挪到「下一帧之后再空闲时」：这一帧只负责把画面落定，DOM 重建/清缓存不抢占它。
   iOS 没有 requestIdleCallback，退化成 160ms 后（那时画面早已静止）。 */
function afterSlideIdle(fn){
  var run = function(){ try { fn(); } catch (e) {} };
  if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 500 });
  else setTimeout(run, 160);
}
/* 进详情：先摆到右侧 → 切页（此时才 display:flex）→ 下一帧落位 */
function animateDetailIn(){
  var page = document.getElementById('page-detail');
  var home = document.getElementById('page-home');
  if (!page){ switchPage('detail'); return; }
  /* 只有「首页 → 详情」才需要把首页留在下面当背景（从编辑页/自动化页回来进详情时它根本没在前台） */
  var pushHome = !!home && home.classList.contains('active');
  page.style.transition = 'none';
  page.style.transform = 'translate3d(' + window.innerWidth + 'px,0,0)';
  /* v494：不再挂 box-shadow。外阴影画在元素外面，详情页摆到右侧时它会往左扩散进屏幕，
     进去那一瞬先在右边缘留一条暗带（用户看到的「一闪而过」）；返回滑出去后更要等
     收尾清样式才消失（「页面没了右边还留一条」）。层次感交给不透明页面本身的硬边。 */
  /* v485：转场期间先「预定」一层合成层，别让浏览器在动画途中才决定要提升 —— 
     中途提升同样要重新光栅化，那一下也是掉帧。收尾时 clearDetailTransforms 会撤掉。 */
  page.style.willChange = 'transform';
  switchPage('detail');
  /* 转场期间首页要留在下面透出（switchPage 已经把 .active 摘掉了，会变成 display:none） */
  if (pushHome) home.classList.add('active');
  requestAnimationFrame(function(){
    requestAnimationFrame(function(){
      page.style.transition = 'transform ' + PAGE_SLIDE_MS + 'ms ' + PAGE_SLIDE_EASE;
      page.style.transform = 'translate3d(0,0,0)';
    });
  });
  /* v464：转场结束后**不再**把首页撤成 display:none。
     原来一撤，首页的布局/绘制全被丢掉，返回时要重新排一遍（焦点区 + 四排卡片 + 海报），
     那一整块同步开销就压在返回动画的第一帧上 —— 手感就是「点返回先愣一下再滑」。
     详情页是不透明的，盖在上面看不见；首页留在下面当缓存，返回时只是把 transform 归零。
     v465：清内联样式也改成听 transitionend，避免早于动画把最后一段砍掉。 */
  finishSlide(page, PAGE_SLIDE_MS, function(){
    clearDetailTransforms();          // 落位后把内联样式抹掉（若中途已开始返回，finishSlide 会把这次回调作废）
  });
}
function switchPage(page) {
  var from = currentPage;
  currentPage = page;
  /* v465：离开详情页的收尾工作全部推到「画面落定之后」再做。
     原来同步跑在这一帧上：停底图轮播、清空剧照区（innerHTML）、回来再重建首页，任何一项都可能让
     主线程堵上几十毫秒，正好卡在转场最后一小段上 —— 看着就是「快贴边时顿一下」。 */
  /* —— 返回流程（v494 重新梳理）——
     ① 返回按钮 / 边缘右滑：把详情页 translateX 到屏宽，380ms 转场；这期间 currentPage 仍是 detail，
        首页补回 .active 垫在下面，但**不切页**，避免动画途中重排。
     ② finishSlide 等 transitionend（再留 32ms 让最后一帧画出来）→ 才调 switchPage('home')。
        所以「详情页完全滑出去了」到「它 display:none」之间有一小段，它还挂在 DOM 上。
     ③ 下面这段收尾：先停轮播/清缓存的重活推到空闲，再切 active，最后清内联 transform。
        顺序很重要：先切 active（详情页 display:none），再清 transform —— 反过来清的话，
        .detail-topbar / .detail-top-fade / .detail-scroll 这些 fixed 子元素的包含块会
        在那一瞬间从详情页跳回视口，真机上可能漏出一帧。
     ④ 以前留在屏幕右边缘的「一条内容」来自两处：底图 .detail-bg 的 inset:-30px 外扩
        （已由 #page-detail 的 overflow:hidden 裁掉），以及画在元素外面的 box-shadow
        （已整个去掉）。现在②那一段里即使页面还在 DOM 上，也漏不出任何可见内容。 */
  if (from === 'detail' && page !== 'detail'){
    /* v487：首页不再被 transform，就没有「抹掉 transform」这件事了（顺带也省掉一次整屏重绘）。
       剩下的重活照样推到画面落定之后再做。 */
    afterSlideIdle(function(){
      if (currentPage === 'detail') return;   // 又进详情页了，不能清它的运行时状态
      stopDetailBgSlideshow();
      clearDetailShotCache();
    });
  }
  document.querySelectorAll('.page').forEach(function(p){ p.classList.toggle('active', p.id === 'page-' + page); });
  if (from === 'detail' && page !== 'detail') clearDetailTransforms();
  /* v480/v485：状态栏那一条磨砂玻璃，首页是深色海报、详情页是深色背景，
     所以给它们挂 on-dark —— 只把玻璃底色压到近乎透明，模糊照旧（海报透上来被糊掉）。 */
  var sg = document.querySelector('.status-glass');
  if (sg) sg.classList.toggle('on-dark', page === 'home' || page === 'detail');
  // 返回/进入详情页：页面已显示后再恢复底图缓慢放大，确保 transition 从 scale(1) 真正生效
  if (from && from !== 'detail' && page === 'detail') resumeDetailBgZoom();
  document.querySelectorAll('.tab-item').forEach(function(t){ t.classList.toggle('active', t.dataset.page === page); });
  var tb = document.getElementById('tabBar');
  // 离开剧集编辑页（或从未进入）时复位元素前缀，避免残留 tv_ 让公共逻辑取错元素
  if (page !== 'edit-tv') editPrefix = '';
  // 底部 tab 栏只属于三个一级页（首页 / 搜索 / 设置），其它任何二级、三级页一律隐藏。
  // 之前用「黑名单」枚举三级页，每新增一个页面就漏一次（任务详情页就这样把 tab 栏串到了二级页上）。
  var TOP_LEVEL = ['home', 'search', 'settings'];
  if (tb) tb.style.display = (TOP_LEVEL.indexOf(page) >= 0) ? '' : 'none';
  resetTabbarScroll();      // 换页时把「滚动收起」状态复位，新页面一进来栏就在位
  /* v452：从别的页面回到首页时重画（新首页由 home-hero.js 负责，数据可能已在别处变过）。
     v465：从详情页回来时同样推到画面落定后再重画（指纹没变的话它就是一次空跑）。 */
  if (page === 'home' && from === 'detail' && window.HomeHero){
    afterSlideIdle(function(){ if (currentPage === 'home' && window.HomeHero) window.HomeHero.render(); });
  } else if (page === 'home' && from && from !== 'home' && window.HomeHero){
    window.HomeHero.render();
  }
  if (page === 'search'){
    // 普通模式（themeHidden=false）强制只能用 TMDB，里模式保留上次源
    if (!state.themeHidden){
      state.metaSource = 'tmdb';
      state.overviewTab = 'movie';
    }
    syncSearchSourceUI();
    updateSearchPlaceholder();
    renderSearchHistory(); // 进搜索页时按当前源+输入状态渲染历史（内含 renderTrending）
    loadTrending();        // v520：无当天缓存时才请求一次
  }
  if (page === 'settings'){
    syncThemeHiddenSwitch(); // 进入设置页同步里模式开关状态
    renderSettingsTools();   // 顶部工具图标横排按当前档位重绘
    syncAppUpdateRow();      // v492：刷新「检查更新 / 发现新版本」这一行的状态
    swCheckForUpdate();      // v448：顺手比对一次 sw.js（60 秒内不重复）
  }
  if (page === 'calendar' && typeof renderUpdateCalendar === 'function') renderUpdateCalendar();  // v504：进入更新日历即按近 7 天重绘
}
/* —— Tab 切换滑动动画（所有 tab 通用） ——
   tabSlideIn：dir<0 从左滑入 / dir>0 从右滑入；先摘旧动画类再强制回流，保证连续切换可重播。
   tabSlideSwap：按页签从左到右的顺序自动判方向（el 上记录当前页签 data-tabcur），首次进入不播。 */
function tabSlideIn(el, dir){
  if (!el) return;
  el.classList.remove('tab-slide-l', 'tab-slide-r');
  void el.offsetWidth;
  el.classList.add(dir < 0 ? 'tab-slide-l' : 'tab-slide-r');
}
function tabSlideSwap(el, order, tab){
  if (!el) return;
  var prev = el.getAttribute('data-tabcur');
  el.setAttribute('data-tabcur', tab);
  if (!prev || prev === tab) return;
  tabSlideIn(el, order.indexOf(tab) < order.indexOf(prev) ? -1 : 1);
}
function setOverviewTab(tab, btn){
  state.overviewTab = tab;
  var seg = document.getElementById('overviewTabs');
  if (seg) seg.querySelectorAll('.seg button').forEach(function(b){ b.classList.toggle('active', b.dataset.tab === tab); });
  tabSlideSwap(document.getElementById('overviewGrid'), ['movie','xv'], tab);
  renderOverview();
}
function updateOverviewTabVisibility(){
  var tabs = document.getElementById('overviewTabs');
  var datePill = document.getElementById('datePill');
  var searchSeg = document.getElementById('searchMetaSeg');
  if (!state.themeHidden){
    // 普通模式：隐藏 影片/XV 切换与搜索源切换，只能看影片；日期标签保留
    if (tabs) tabs.style.display = 'none';
    if (datePill) datePill.style.display = '';
    if (searchSeg) searchSeg.style.display = 'none';
    state.overviewTab = 'movie';
  } else {
    // 里模式：显示 影片/XV 切换与搜索源切换；日期让位给 tab
    if (tabs) tabs.style.display = '';
    if (datePill) datePill.style.display = 'none';
    if (searchSeg) searchSeg.style.display = 'flex';
  }
  /* v452：新首页的「影片 / XV」是一个图标按钮，显隐与状态由 home-hero 自己同步 */
  if (window.HomeHero && window.HomeHero.syncHead) window.HomeHero.syncHead();
}

/* 详情页「从左边缘右滑返回首页」手势：兼容触摸与鼠标（桌面模式），与竖向滚动/下拉放大互斥 */
/* 详情页「从左边缘右滑返回首页」手势：使用 touch 事件（iOS 可靠），与竖向滚动/下拉放大互斥 */
function initEdgeSwipeBack(){
  var page = document.getElementById('page-detail');
  if (!page) return;
  var home = document.getElementById('page-home');
  var EDGE = 30;                 // 触发区：距左边缘 30px
  var startX = 0, startY = 0, dragging = false, axis = null, moved = 0;
  function threshold(){ return Math.max(60, window.innerWidth * 0.25); }
  function finish(goHome){
    if (!dragging) return;
    dragging = false; axis = null;
    freezeDetailBgZoom();          // v487：滑出这一段别让底图的 5s 缓慢放大一起跑
    page.style.transition = 'transform ' + PAGE_SLIDE_MS + 'ms ' + PAGE_SLIDE_EASE;
    if (goHome){
      page.style.transform = 'translate3d(' + window.innerWidth + 'px,0,0)';
  finishSlide(page, PAGE_SLIDE_MS, function(){
    if (currentPage !== 'detail') return;
    switchPage(detailReturnPage);
  });
    } else {
      page.style.transform = 'translate3d(0,0,0)';
      finishSlide(page, PAGE_SLIDE_MS, function(){
        clearDetailTransforms();
        page.style.userSelect = '';
        if (currentPage === 'detail' && home) home.classList.remove('active');
      });
    }
  }
  page.addEventListener('touchstart', function(e){
    if (dragging) return;
    if (!page.classList.contains('active')) return;       // 仅详情页激活时
    if (e.touches[0].clientX > EDGE) return;              // 必须从左边缘开始
    var sc = document.getElementById('detailScroll');
    if (sc && sc.scrollTop > 2) return;                    // 仅顶部允许（与下拉放大互斥）
    dragging = true; axis = null; startX = e.touches[0].clientX; startY = e.touches[0].clientY;
    page.style.transition = 'none'; moved = 0;
  }, { passive: true });
  page.addEventListener('touchmove', function(e){
    if (!dragging) return;
    var mx = e.touches[0].clientX - startX, my = e.touches[0].clientY - startY;
    if (axis === null){
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;    // 方向未定
      if (Math.abs(mx) > Math.abs(my) && mx > 0){ axis = 'h'; }
      else { axis = 'v'; dragging = false; page.style.transition = ''; return; } // 竖向/反向：放弃，交回滚动
    }
    if (axis !== 'h') return;
    if (e.cancelable) e.preventDefault();                  // 阻止原生横向滚动/橡皮筋
    var dx = Math.max(0, mx);
    moved = dx;
    page.style.userSelect = 'none';
    if (home && !home.classList.contains('active')) home.classList.add('active'); // 首页透出到背景
    page.style.transform = 'translateX(' + dx + 'px)';
  }, { passive: false });
  page.addEventListener('touchend', function(){ if (dragging) finish(moved > threshold()); });
  page.addEventListener('touchcancel', function(){ if (dragging) finish(moved > threshold()); });
}
initEdgeSwipeBack();
/* 详情页标题点击复制：
   - 单击（轻点）→ 复制【番号】（无番号时回退复制标题）
   - 双击 → 复制【标题】（仅标题，不含番号）
   与边缘右滑返回手势互不干扰（产生横向位移即视为滑动、不复制）；桌面鼠标同样支持单击/双击。 */
function initDetailTitleCopy(){
  var t = document.getElementById('detailTitle');
  if (!t || t._titleBound) return;
  t._titleBound = true;
  var sx = 0, sy = 0, st = 0, moved = false;
  var lastTapTime = 0, singleTimer = null, lastTouchEnd = 0;
  var DOUBLE_MS = 300, SINGLE_DELAY = 300; // 单击延迟 300ms 再复制番号（同时作双击判定窗口）；双击窗口 300ms
  function onStart(x, y){ sx = x; sy = y; st = Date.now(); moved = false; }
  function onMove(x, y){ if (st && (Math.abs(x - sx) > 14 || Math.abs(y - sy) > 14)) moved = true; }
  function copySingle(){ // 单击 → 复制番号；没有番号则复制标题
    var dvd = (currentDetailDvdId || '').trim();
    var txt = dvd || (currentDetailTitleFull || '').trim() || (currentDetailTitle || '').trim() || '';
    if (!txt) return;
    copyText(txt, function(ok){
      showToast(ok ? (dvd ? '已复制番号' : '已复制标题') : '复制失败', ok ? 'success' : 'error');
    });
  }
  function copyDouble(){ // 双击 → 复制标题（不附带番号；没有番号时同样复制标题）
    var title = (currentDetailTitleFull || '').trim() || (currentDetailTitle || '').trim() || '';
    if (!title) return;
    copyText(title, function(ok){ showToast(ok ? '已复制标题' : '复制失败', ok ? 'success' : 'error'); });
  }
  function clearSingle(){ if (singleTimer){ clearTimeout(singleTimer); singleTimer = null; } }
  // 在「松手」的用户手势内判定单击/双击并复制（iOS 的 clipboard API 必须处于用户手势上下文才生效）
  function onEnd(e){
    // iOS 触摸后会自动合成 mouse 事件（mousedown/mouseup，约 300ms 后）。若这次 mouseup 是触摸刚触发的同批次合成事件，直接忽略，
    // 否则一次轻点会被 touchend + 合成 mouseup 两段 onEnd 当成双击 → 误复制标题。桌面纯鼠标场景 lastTouchEnd=0，不受影响。
    if (e && e.type === 'mouseup' && Date.now() - lastTouchEnd < 700) return;
    if (!st) return;
    var now = Date.now();
    var isDouble = (now - lastTapTime) < DOUBLE_MS && !moved;
    lastTapTime = now;
    var wasMoved = moved;
    st = 0; moved = false;
    if (wasMoved) return; // 滑动返回，不复制
    if (isDouble){ clearSingle(); copyDouble(); }
    else {
      clearSingle();
      singleTimer = setTimeout(function(){ singleTimer = null; copySingle(); }, SINGLE_DELAY);
    }
  }
  // 每次打开新详情页时重置：清掉残留定时器、归零 lastTapTime（避免跨影片误判双击）、恢复标题透明度
  t._resetCopy = function(){ clearSingle(); lastTapTime = 0; };
  t.addEventListener('touchstart', function(e){ var p = e.touches && e.touches[0]; onStart(p ? p.clientX : 0, p ? p.clientY : 0); }, { passive: true });
  t.addEventListener('touchmove', function(e){ var p = e.touches && e.touches[0]; if (p) onMove(p.clientX, p.clientY); }, { passive: true });
  t.addEventListener('touchend', function(e){ lastTouchEnd = Date.now(); onEnd(e); }, { passive: true });
  t.addEventListener('touchcancel', function(){ st = 0; moved = false; clearSingle(); });
  /* 桌面：鼠标单击/双击同样支持 */
  t.addEventListener('mousedown', function(e){ onStart(e.clientX, e.clientY); });
  t.addEventListener('mousemove', function(e){ onMove(e.clientX, e.clientY); });
  t.addEventListener('mouseup', onEnd);
  t.addEventListener('mouseleave', function(){ st = 0; moved = false; clearSingle(); });
}
initDetailTitleCopy();
/* 顶部「返回」按钮：与边缘右滑一致的滑出动画（详情页向右滑出，首页原地不动、全程不淡出） */
function animateDetailBack(){
  var page = document.getElementById('page-detail');
  if (!page){ switchPage('home'); return; }
  var home = document.getElementById('page-home');
  /* v487：首页不再被推走，这里只需把它放到详情页下面（它是静止的，不需要预热一帧） */
  if (home && !home.classList.contains('active')) home.classList.add('active');
  freezeDetailBgZoom();          // v487：滑出这一段别让底图的 5s 缓慢放大一起跑
  page.style.transition = 'transform ' + PAGE_SLIDE_MS + 'ms ' + PAGE_SLIDE_EASE;
  page.style.willChange = 'transform';   // v485：转场期间保持合成层，避免动画途中才提升（会掉帧）
  page.style.transform = 'translate3d(' + window.innerWidth + 'px,0,0)';
  /* v465：收尾听 transitionend，别再和动画竞速（早跑一点就冻住最后几十像素） */
  finishSlide(page, PAGE_SLIDE_MS, function(){
    if (currentPage !== 'detail') return;    // 期间已经切到别的页，别再抢着切首页
    switchPage(detailReturnPage);
  });
}

/* ===== 编辑页元素前缀（电影页 / 剧集页 两套独立 DOM，靠前缀解析元素避免 id 冲突）=====
   editPrefix = ''     → #page-edit（电影，字段 id 无前缀）
   editPrefix = 'tv_'  → #page-edit-tv（剧集，字段/媒体/人员 id 统一 tv_ 前缀）
   共享引擎（媒体缩略图 / 人员卡片 / 各级选择行 / 保存按钮态）统一走 editEl() 取元素，
   故电影页行为与改造前完全一致（空前缀 = 原 id）。 */
var editPrefix = '';
function editEl(id){ return document.getElementById((editPrefix || '') + id); }
function switchHomeTab(tab) {
  document.querySelectorAll('.page.active .home-tab').forEach(function(b){ b.classList.toggle('active', b.dataset.tab === tab); });
  var basic = editEl('tab-basic'), cast = editEl('tab-cast'), media = editEl('tab-media');
  if (basic) basic.style.display = (tab === 'basic') ? 'block' : 'none';
  if (cast)  cast.style.display  = (tab === 'cast')  ? 'block' : 'none';
  if (media) media.style.display = (tab === 'media') ? 'block' : 'none';
  tabSlideSwap(tab === 'basic' ? basic : (tab === 'cast' ? cast : media), ['basic','cast','media'], tab);
}

function showToast(msg, type, duration) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast show' + (type ? ' ' + type : '');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(function(){ t.className = 'toast'; }, duration || 1800);
}
function copyText(text, labelOrCb){
  if (!text) return;
  var cb = (typeof labelOrCb === 'function') ? labelOrCb : null;
  var label = (typeof labelOrCb === 'string' && labelOrCb) ? labelOrCb : '内容';
  var ok = function(){ if (cb) cb(true); else showToast(label + '已复制', 'success'); };
  var fail = function(){ if (cb) cb(false); else showToast('复制失败', 'error'); };
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(ok).catch(function(){ fail(); });
  } else {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); ok(); } catch(e){ fail(); }
    document.body.removeChild(ta);
  }
}

function openSheet(id) {
  document.getElementById('sheetMask').classList.add('show');
  document.getElementById(id).classList.add('show');
  if (id === 'listSheet'){
    var body = document.getElementById('listBody');
    if (body) body.scrollTop = 0;
  }
}
var ctxIgnoreNextOutside = false;
function ctxOutsideClose(e){
  var el = document.getElementById('contextSheet');
  if (!el.classList.contains('show')) return;
  if (el.contains(e.target)) return;
  // 忽略长按抬手那次 touch，避免手指一离开就关闭弹窗
  if (ctxIgnoreNextOutside){ ctxIgnoreNextOutside = false; overviewSuppressClick = true; return; }
  closeAllSheets();
  // 本次点按随后会合成 click，拦截它，避免误进元数据页
  overviewSuppressClick = true;
}
function closeAllSheets() {
  // 应用配置弹窗关闭前自动保存
  var apiSheet = document.getElementById('apiSheet');
  if (apiSheet && apiSheet.classList.contains('show')) persistApiSettings(false);
  closeAllSwipes();
  cancelDrag();
  overviewSuppressClick = false;
  ctxIgnoreNextOutside = false;
  var cmBox = document.getElementById('detailAiReview');          // v504：关弹窗后恢复精彩评论滚动
  if (cmBox && cmBox.classList) cmBox.classList.remove('cm-paused');
  document.getElementById('sheetMask').classList.remove('show');
  document.getElementById('ctxMask').classList.remove('show');
  var aboutMask = document.getElementById('aboutMask');
  var aboutModal = document.getElementById('aboutModal');
  if (aboutMask) aboutMask.classList.remove('show');
  if (aboutModal) aboutModal.classList.remove('show');
  document.removeEventListener('touchstart', ctxOutsideClose, true);
  document.removeEventListener('mousedown', ctxOutsideClose, true);
  var sheets = document.querySelectorAll('.sheet');
  for (var i = 0; i < sheets.length; i++) sheets[i].classList.remove('show');
  // 磁力多选浮条挂在 body 上（fixed），关弹窗时要一起收走
  var selBar = document.querySelector('.magnet-selbar');
  if (selBar && selBar.parentNode) selBar.parentNode.removeChild(selBar);
  magnetSelBox = null;
}
function showAboutSheet(){
  var aboutMask = document.getElementById('aboutMask');
  var aboutModal = document.getElementById('aboutModal');
  if (aboutMask) aboutMask.classList.add('show');
  if (aboutModal) aboutModal.classList.add('show');
}
function showRestoreConfirm(){
  document.getElementById('restoreConfirmTitle').textContent = '恢复初始状态';
  document.getElementById('restoreConfirmBody').textContent = '将清空所有配置和缓存，恢复到初始状态。此操作不可撤销。';
  document.getElementById('restoreConfirmMask').classList.add('show');
  document.getElementById('restoreConfirmModal').classList.add('show');
}
function closeRestoreConfirm(){
  document.getElementById('restoreConfirmMask').classList.remove('show');
  document.getElementById('restoreConfirmModal').classList.remove('show');
}
function confirmRestore(){
  closeRestoreConfirm();
  restoreApp();
}
function restoreApp(){
  closeAllSheets();
  showToast('正在恢复初始状态…', 'success');
  var clearIDB = new Promise(function(res){
    var r = indexedDB.deleteDatabase(DB_NAME);
    r.onsuccess = res; r.onerror = res; r.onblocked = res;
  });
  var clearCaches = ('caches' in window) ? caches.keys().then(function(names){
    return Promise.all(names.map(function(n){ return caches.delete(n); }));
  }) : Promise.resolve();
  Promise.all([clearIDB, clearCaches]).then(function(){ location.reload(); }).catch(function(){ location.reload(); });
  setTimeout(function(){ location.reload(); }, 1200);
}

/* 居中列表选择器（类似截图的 iOS 单选弹窗） */
var CTX_ICONS = {
  pencil: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M6 10V8a6 6 0 0 1 12 0v2"/></svg>',
  unlock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M7 10V8a5 5 0 0 1 9.9-1"/></svg>',
  /* meta：元数据（NFO 文档）图标——替代原下载箭头，避免「实际是导出元数据」被误读成下载视频 */
  meta: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  /* clock：重置清除计时（长按菜单「重置清除」专用，与「刷新」的循环箭头区分开） */
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  /* save：剧照列表页长按菜单「存储到照片」 */
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 19h16"/></svg>'
};
function showContextSheet(title, items, anchor){
  document.getElementById('contextSheetTitle').textContent = title || '操作';
  document.getElementById('contextSheetTitle').style.display = 'none';
  var inner = document.getElementById('contextSheetInner');
  inner.innerHTML = '';
  (items || []).forEach(function(it){
    var b = document.createElement('button');
    b.className = 'action-row' + (it.danger ? ' danger' : '') + (it.disabled ? ' disabled' : '');
    var ic = (it.icon && CTX_ICONS[it.icon]) ? CTX_ICONS[it.icon] : (it.danger ? CTX_ICONS.trash : '');
    if (ic){ var is = document.createElement('span'); is.className = 'ar-ic'; is.innerHTML = ic; b.appendChild(is); }
    var ls = document.createElement('span'); ls.className = 'ar-label'; ls.textContent = it.label; b.appendChild(ls);
    if (it.disabled){
      // 置灰项：点击仅关闭弹窗，不执行任何操作（如自定义影片的「刷新」）
      b.disabled = true;
      b.onclick = function(){ closeAllSheets(); };
    } else {
      b.onclick = function(){ closeAllSheets(); it.onClick && it.onClick(); };
    }
    inner.appendChild(b);
  });
  var el = document.getElementById('contextSheet');
  var w = el.offsetWidth, h = el.offsetHeight;
  var vw = window.innerWidth, vh = window.innerHeight, pad = 10, off = 12;
  var ax = anchor ? anchor.x : vw / 2, ay = anchor ? anchor.y : vh / 2;
  var x = ax + off, y = ay + off;
  // 边界翻转：放不下则翻到另一侧
  if (x + w > vw - pad) x = ax - off - w;
  if (y + h > vh - pad) y = ay - off - h;
  x = Math.max(pad, Math.min(x, vw - w - pad));
  y = Math.max(pad, Math.min(y, vh - h - pad));
  el.style.left = x + 'px';
  el.style.top = y + 'px';
  el.classList.add('show');
  // 显示透明蒙版覆盖海报/底部栏，吸收误触；点击外部仍由 ctxOutsideClose 关闭
  document.getElementById('ctxMask').classList.add('show');
  ctxIgnoreNextOutside = true;
  setTimeout(function(){
    document.addEventListener('touchstart', ctxOutsideClose, true);
    document.addEventListener('mousedown', ctxOutsideClose, true);
  }, 60);
}

function setupBigTitle() {
  var sc = document.getElementById('editScroll');
  var bar = document.getElementById('editPageBar');
  if (!sc || !bar) return;      // v453：节点不在就直接跳过，别在启动阶段抛空指针
  sc.addEventListener('scroll', function(){
    bar.classList.toggle('shrunk', sc.scrollTop > 20);
    bar.classList.toggle('scrolled', sc.scrollTop > 10);
  });
}

/* ===== M3 移动端组件：滚轮 / 多选 / 管理 / 左滑 ===== */
var COUNTRY_DEFAULT = ['中国大陆','香港','台湾','美国','英国','法国','德国','意大利','西班牙','俄罗斯','加拿大','日本','韩国','印度','泰国','新加坡','澳大利亚','新西兰','巴西','墨西哥','阿根廷','伊朗','土耳其','波兰','瑞典','丹麦','荷兰',];
var GENRE_NORMAL = ['剧情','喜剧','动作','爱情','科幻','动画','悬疑','惊悚','恐怖','犯罪','同性','音乐','歌舞','传记','历史','战争','西部','奇幻','冒险','灾难','武侠','古装','运动','家庭','儿童','纪录片','短片','情色'];
var GENRE_ADULT = ['成人','伦理','情色','R18','AV','人妻','巨乳','口交','内射','颜射','肛交','女同','BDSM','NTR','重口','多人'];
var MPAA_LIST = ['G','PG','PG-13','R','NC-17','NR'];

var state = {
  year: '', mpaa: '', countries: [], genres: [], apiKey: '',
  magnetWorker: '',
  c115ProxyToken: '', // 115 代理令牌（应用内可配，默认回落 C115_PROXY_TOKEN）
  countryPresets: COUNTRY_DEFAULT.slice(),
  genreNormal: GENRE_NORMAL.slice(),
  genreAdult: GENRE_ADULT.slice(),
  countryDisabled: new Set(),
  genreNormalDisabled: new Set(),
  genreAdultDisabled: new Set(),
  directors: [],
  actors: [],
  studio: '', label: '', series: '', dvdId: '',
  personPhoto: null,
  poster: null, fanart: null, logo: null, detailPoster: null, hasSubtitle: false, trailer: null, tmdbId: null, collectionId: null,
  posterCandidates: [], fanartCandidates: [], gallery: [], galleryLinks: [],
  autoClear: '3d',
  appearance: 'auto',
  themeHidden: false,
  avCoverMask: false,   // v446：里模式下不显示 AV 封面（列表/首页用 浅深底+番号 占位，详情页照常）
  tier: '', activationCode: '',
  translateBaseUrl: '', translateApiKey: '', translateModel: '', // 翻译 AI 配置（OpenAI 兼容，客户端直连）
  translatingIds: new Set(), // 正在后台翻译的影片 id 集合（仅运行时，用于首页加载图标）
  translatingInFlight: new Set(), // 正在发翻译请求的 id（防重入，与 UI 图标分离）
  pendingTranslateIds: new Set(), // 已保存、待「数据加载完」后再翻译的 id
  translateFailedIds: new Set(), // 翻译失败的影片 id 集合（详情页简介下方显示「重新翻译」按钮）
  overviewTab: 'movie',
  adult: false,
  /* v424：tmdbMediaType 默认空串 = 「还不知道这次搜到的是什么」。
     搜索前不显示右上角类型切换，搜到电影/剧集后自动置为该类型并显示，用户可再切。 */
  metaSource: 'tmdb', tmdbMediaType: '',
  javCensor: 'masked', // javCensor: 'masked'(有码) | 'uncensored'(无码)，仅 metaSource==='jav' 时生效，切换 JavBus 搜索路由
  source: '',
  javbusId: null, javbusMagnets: []   // javbusId 记录番号供刷新；javbusMagnets 为详情页抓取的磁力列表；JavBus 基址由 Worker 代理地址自动推导（state.magnetWorker + '/javbus'）
};
var personState = { mode: 'actor', index: -1 }; // 'director' | 'actor'
var currentGenreTab = 'normal';

function escapeHtml(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function escapeAttr(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
/* 把 XML/HTML 实体还原（Worker 返回的 magnet 里 & 是 &amp; 形式），避免二次转义 */
function decodeXmlEntities(s){
  return String(s)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

function updateState(){
  var hasFilename = !!getVal('filename');
  var btnSave = editEl('btnSave');
  if (btnSave){ btnSave.disabled = !hasFilename; btnSave.style.opacity = hasFilename ? '1' : '0.5'; }
  updateClearButtonState();
}
function hasFormContent(){
  return !!(getVal('title') || getVal('filename') || getVal('originaltitle') || getVal('runtime') ||
    getVal('plot') || getVal('rating') || getVal('premiered') || getVal('year') || getVal('mpaa') ||
    state.countries.length || state.genres.length || state.directors.length || state.actors.length ||
    state.poster || state.fanart || state.logo || state.hasSubtitle);
}
function updateClearButtonState(){
  var btn = editEl('btnClear');
  if (!btn) return;
  btn.classList.toggle('muted', !hasFormContent());
}

/* —— 原生 select 选择器（年份 / 分级）—— */
function initNativeSelects(){
  // 电影页与剧集页两套 DOM 同时存在于文档中，故两份都填
  fillNativeSelects('');
  fillNativeSelects('tv_');
}
function fillNativeSelects(pfx){
  var saved = editPrefix; editPrefix = pfx;
  try {
    var cur = new Date().getFullYear();
    var yearHtml = '<option value="">请选择</option>';
    for (var y = cur + 3; y >= 1900; y--){
      yearHtml += '<option value="' + y + '">' + y + '</option>';
    }
    var ySel = editEl('year');
    if (ySel) ySel.innerHTML = yearHtml;

    var mSel = editEl('mpaa');
    if (mSel) {
      mSel.innerHTML = '<option value="">请选择</option>' +
        MPAA_LIST.map(function(v){ return '<option value="' + escapeHtml(v) + '">' + escapeHtml(v) + '</option>'; }).join('');
    }
  } finally { editPrefix = saved; }
}
function setYear(y){
  y = (y == null || y === '') ? '' : String(y);
  state.year = y;
  setSelectValue('year', y);
  syncSelectDisplay('year', 'yearVal');
  updateState();
}
/* 把 select 的当前值同步到行内展示文本（按 editPrefix 解析，电影/剧集两页通用） */
function syncSelectDisplay(selId, valId){
  var sel = editEl(selId), el = editEl(valId);
  if (!sel || !el) return;
  if (sel.value){ el.textContent = sel.value; el.classList.remove('empty'); }
  else { el.textContent = '请选择'; el.classList.add('empty'); }
}
function syncAllSelectDisplays(){
  syncSelectDisplay('year', 'yearVal');
  syncSelectDisplay('mpaa', 'mpaaVal');
}
/* 设置 select 值，选项不存在时动态补一个，避免静默丢值 */
function setSelectValue(selId, val){
  var sel = editEl(selId);
  if (!sel) return;
  val = val == null ? '' : String(val);
  sel.value = val;
  if (val && sel.value !== val){
    var opt = document.createElement('option');
    opt.value = val; opt.textContent = val;
    sel.appendChild(opt);
    sel.value = val;
  }
}
function onYearSelect(sel){ setYear(sel.value); }
function onMpaaSelect(sel){
  state.mpaa = sel.value;
  syncSelectDisplay('mpaa', 'mpaaVal');
  // 成人归属统一由「是否有番号（dvdId）」决定（见 applyEditMode），分级仅影响 NFO 的 mpaa 字段，不再切换影片/AV
  applyEditMode();
  updateState();
}

/* —— 多选列表（国家 / 类型，纯选择） —— */
var listState = { mode: 'multi', kind: '', items: [], tempSel: [], onConfirm: null };
function openMultiSheet(opts){
  listState.mode = 'multi';
  listState.kind = opts.kind || '';
  listState.items = opts.items;
  listState.tempSel = (opts.selected || []).slice();
  listState.extra = [];
  listState.onConfirm = opts.onConfirm;
  document.getElementById('listTitle').textContent = opts.title || '选择';
  document.getElementById('listAddWrap').style.display = 'none';
  setListSheetHeader('multi');
  renderMultiList();
  openSheet('listSheet');
}
function renderMultiList(){
  var body = document.getElementById('listBody');
  body.className = 'sheet-list bubble-grid';
  var items = (listState.items || []).concat(listState.extra || []);
  body.innerHTML = items.map(function(it){
    var on = listState.tempSel.indexOf(it) >= 0;
    return '<div class="bubble-chip' + (on ? ' on' : '') + '" onclick="toggleMulti(this)">' +
      '<span class="sr-name">' + escapeHtml(it) + '</span></div>';
  }).join('');
  var footer = document.getElementById('listFooter');
  if (footer) footer.style.display = 'block';
}
function addCustomMultiTag(){
  var label = listState.kind === 'country' ? '国家/地区' : '类型';
  var v = window.prompt('请输入自定义' + label, '');
  if (v == null) return;
  v = v.trim();
  if (!v) return;
  // 仅本次弹窗会话生效：加入临时显示列表与已选，不写入预设库
  if (!listState.extra) listState.extra = [];
  if (listState.items.indexOf(v) < 0 && listState.extra.indexOf(v) < 0) listState.extra.push(v);
  if (listState.tempSel.indexOf(v) < 0) listState.tempSel.push(v);
  renderMultiList();
}
function toggleMulti(row){
  var val = row.querySelector('.sr-name').textContent;
  var i = listState.tempSel.indexOf(val);
  if (i >= 0) listState.tempSel.splice(i, 1); else listState.tempSel.push(val);
  renderMultiList();
}
function openCountrySheet(){
  document.getElementById('listGenreSeg').style.display = 'none';
  document.getElementById('listSheet').classList.remove('sheet-tall');
  document.getElementById('listSheet').classList.add('sheet-select');
  openMultiSheet({ title: '国家/地区', kind: 'country', items: filterEnabled(state.countryPresets, state.countryDisabled), selected: state.countries,
    onConfirm: function(sel){ state.countries = sel; renderCountryChips(); updateState(); } });
}
function renderCountryChips(){
  var area = editEl('countryTags');
  var val = editEl('countryVal');
  var row = editEl('countryRow');
  if (!area || !val) return;
  if (state.countries.length){
    area.style.display = 'flex';
    area.innerHTML = state.countries.map(function(c, i){ return '<span class="tag-chip">' + escapeHtml(c) + '<span class="chip-del" onclick="removeCountry(' + i + ')">' + CHIP_CLOSE_SVG + '</span></span>'; }).join('');
    val.innerHTML = '<span style="color:var(--label)">已选 ' + state.countries.length + ' 项</span>';
    val.classList.remove('empty');
    if (row) row.classList.add('no-border');
  } else {
    area.style.display = 'none'; area.innerHTML = '';
    val.textContent = '请选择'; val.classList.add('empty');
    if (row) row.classList.remove('no-border');
  }
}
function removeCountry(idx){
  if (idx >= 0 && idx < state.countries.length) state.countries.splice(idx, 1);
  renderCountryChips();
  updateState();
}
function openGenreSheet(){
  listState.kind = 'genre';
  if (!state.themeHidden) {
    document.getElementById('listGenreSeg').style.display = 'none';
    currentGenreTab = 'normal';
  } else {
    document.getElementById('listGenreSeg').style.display = 'flex';
    switchGenreTab(currentGenreTab);
  }
  document.getElementById('listSheet').classList.remove('sheet-tall');
  document.getElementById('listSheet').classList.add('sheet-select');
  var isAdult = (currentGenreTab === 'adult' && state.themeHidden);
  var items = isAdult ? state.genreAdult : state.genreNormal;
  var disabled = isAdult ? state.genreAdultDisabled : state.genreNormalDisabled;
  openMultiSheet({ title: '类型', kind: 'genre',
    items: filterEnabled(items, disabled),
    selected: state.genres,
    onConfirm: function(sel){ state.genres = sel; renderGenreChips(); updateState(); } });
  // 本片已选、但不在当前可选项池里的分类（多为 AV 分类）仅在本次弹窗内作为临时项展示，便于勾选/取消；
  // 不写进全局预设（state.genreAdult / state.genreNormal），避免污染「类型」可选项池。
  (state.genres || []).forEach(function(g){
    if (listState.items.indexOf(g) < 0 && listState.extra.indexOf(g) < 0) listState.extra.push(g);
  });
  renderMultiList();
}
function renderGenreChips(){
  var area = editEl('genreTags');
  var val = editEl('genreVal');
  if (!area || !val) return;
  if (state.genres.length){
    area.style.display = 'flex';
    area.innerHTML = state.genres.map(function(c, i){ return '<span class="tag-chip">' + escapeHtml(c) + '<span class="chip-del" onclick="removeGenre(' + i + ')">' + CHIP_CLOSE_SVG + '</span></span>'; }).join('');
    val.innerHTML = '<span style="color:var(--label)">已选 ' + state.genres.length + ' 项</span>';
    val.classList.remove('empty');
  } else {
    area.style.display = 'none'; area.innerHTML = '';
    val.textContent = '请选择'; val.classList.add('empty');
  }
}
function removeGenre(idx){
  if (idx >= 0 && idx < state.genres.length) state.genres.splice(idx, 1);
  renderGenreChips();
  updateState();
}
function switchGenreTab(tab){
  if (!state.themeHidden && tab === 'adult') tab = 'normal';
  currentGenreTab = tab;
  var segNormal = document.getElementById('genreSegNormal');
  var segAdult = document.getElementById('genreSegAdult');
  if (segNormal) segNormal.classList.toggle('active', tab === 'normal');
  if (segAdult) segAdult.classList.toggle('active', tab === 'adult');
  if (listState.kind !== 'genre' || !document.getElementById('listSheet').classList.contains('show')) return;
  if (listState.mode === 'multi'){
    var items = (tab === 'adult') ? state.genreAdult : state.genreNormal;
    var disabled = (tab === 'adult') ? state.genreAdultDisabled : state.genreNormalDisabled;
    listState.items = filterEnabled(items, disabled);
    renderMultiList();
  } else if (listState.mode === 'manage'){
    renderManageList();
  }
}

/* —— 管理列表（新增 / 删除 / 拖动排序） —— */
var CLOSE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
var CHIP_CLOSE_SVG = '<svg viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'currentColor\' stroke-width=\'3\' stroke-linecap=\'round\' stroke-linejoin=\'round\'><path d=\'M18 6 6 18M6 6l12 12\'/></svg>';
var GRIP_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 8h12M6 12h12M6 16h12"/></svg>';
function setListSheetHeader(mode){
  var leftSlot = document.getElementById('listLeftSlot');
  var rightSlot = document.getElementById('listRightSlot');
  if (mode === 'multi'){
    leftSlot.innerHTML = '<button class="sb-icon" onclick="closeAllSheets()" aria-label="关闭">' + CLOSE_SVG + '</button>';
    rightSlot.innerHTML = '<button class="sb-pill" onclick="listSheetConfirm()">完成</button>';
  } else { // manage 模式：左侧关闭，右侧「恢复」默认标签
    leftSlot.innerHTML = '<button class="sb-icon" onclick="closeAllSheets()" aria-label="关闭">' + CLOSE_SVG + '</button>';
    var resetFn = (listState.kind === 'country') ? 'resetCountriesToDefault' : 'resetGenresToDefault';
    rightSlot.innerHTML = '<button class="sb-done" onclick="' + resetFn + '()">恢复</button>';
  }
}
function resetGenresToDefault(){
  if (listState.kind !== 'genre') return;
  if (currentGenreTab === 'adult'){
    state.genreAdult = GENRE_ADULT.slice();
    state.genreAdultDisabled.clear();
  } else {
    state.genreNormal = GENRE_NORMAL.slice();
    state.genreNormalDisabled.clear();
  }
  savePresets();
  renderManageList();
  showToast('已恢复默认', 'success');
}
function resetCountriesToDefault(){
  if (listState.kind !== 'country') return;
  state.countryPresets = COUNTRY_DEFAULT.slice();
  state.countryDisabled.clear();
  savePresets();
  renderManageList();
  showToast('已恢复默认', 'success');
}
function openCountryManage(){
  listState.mode = 'manage'; listState.kind = 'country';
  document.getElementById('listGenreSeg').style.display = 'none';
  document.getElementById('listSheet').classList.remove('sheet-select');
  document.getElementById('listSheet').classList.add('sheet-tall');
  setListSheetHeader('manage');
  document.getElementById('listTitle').textContent = '国家/地区配置';
  document.getElementById('listAddWrap').style.display = 'flex';
  document.getElementById('listAddInput').placeholder = '请输入';
  renderManageList();
  openSheet('listSheet');
}
function openGenreManage(){
  listState.mode = 'manage'; listState.kind = 'genre';
  if (!state.themeHidden) {
    document.getElementById('listGenreSeg').style.display = 'none';
    currentGenreTab = 'normal';
  } else {
    document.getElementById('listGenreSeg').style.display = 'flex';
  }
  document.getElementById('listSheet').classList.remove('sheet-select');
  document.getElementById('listSheet').classList.add('sheet-tall');
  setListSheetHeader('manage');
  switchGenreTab(currentGenreTab);
  document.getElementById('listTitle').textContent = '类型配置';
  document.getElementById('listAddWrap').style.display = 'flex';
  document.getElementById('listAddInput').placeholder = '请输入';
  renderManageList();
  openSheet('listSheet');
}
function getDisabledSet(kind, tab){
  if (kind === 'country') return state.countryDisabled;
  if (kind === 'genre') return (tab === 'adult') ? state.genreAdultDisabled : state.genreNormalDisabled;
  return new Set();
}
function filterEnabled(items, disabled){
  return items.filter(function(x){ return !disabled.has(x); });
}
function toggleManageEnabled(inp){
  var row = inp.closest('.swipe');
  if (!row) return;
  var name = row.querySelector('.mr-name');
  if (name) name.classList.toggle('disabled', !inp.checked);
  var val = row.dataset.val;
  var disabled = getDisabledSet(listState.kind, currentGenreTab);
  if (inp.checked) disabled.delete(val); else disabled.add(val);
  savePresets();
}
function renderManageList(){
  var body = document.getElementById('listBody');
  body.className = 'sheet-list';
  var footer = document.getElementById('listFooter');
  if (footer) footer.style.display = 'none';
  var items = (listState.kind === 'country')
    ? state.countryPresets
    : ((currentGenreTab === 'adult') ? state.genreAdult : state.genreNormal);
  var disabled = getDisabledSet(listState.kind, currentGenreTab);
  body.innerHTML = '';
  items.forEach(function(it){
    var checked = !disabled.has(it);
    var swipe = document.createElement('div');
    swipe.className = 'swipe';
    swipe.dataset.val = it;
    swipe.innerHTML = '<div class="swipe-inner">' +
      '<span class="mr-name ' + (checked ? '' : 'disabled') + '">' + escapeHtml(it) + '</span>' +
      '<label class="switch manage-switch" onclick="event.stopPropagation();">' +
      '<input type="checkbox"' + (checked ? ' checked' : '') + ' onchange="toggleManageEnabled(this)">' +
      '<span class="slider"></span></label>' +
      '<span class="drag-handle" aria-label="拖动排序">' + GRIP_SVG + '</span>' +
      '</div>' +
      '<div class="swipe-del" onclick="manageDelete(this)">删除</div>';
    body.appendChild(swipe);
    makeSwipeable(swipe);
    var handle = swipe.querySelector('.drag-handle');
    if (handle) bindDragHandle(handle, swipe);
  });
}
function listSheetAdd(){
  var inp = document.getElementById('listAddInput');
  var v = (inp.value || '').trim();
  if (!v) return;
  if (listState.kind === 'country'){
    if (state.countryPresets.indexOf(v) < 0) state.countryPresets.push(v);
  } else {
    var arr = (currentGenreTab === 'adult') ? state.genreAdult : state.genreNormal;
    if (arr.indexOf(v) < 0) arr.push(v);
  }
  inp.value = '';
  savePresets();
  renderManageList();
}
function manageDelete(btn){
  var row = btn.closest('.swipe');
  var val = row.dataset.val;
  if (listState.kind === 'country'){
    state.countryPresets = state.countryPresets.filter(function(x){ return x !== val; });
  } else {
    var arr = (currentGenreTab === 'adult') ? state.genreAdult : state.genreNormal;
    var i = arr.indexOf(val);
    if (i >= 0) arr.splice(i, 1);
  }
  row.style.transition = 'height .2s, opacity .2s';
  row.style.height = row.offsetHeight + 'px';
  requestAnimationFrame(function(){ row.style.height = '0'; row.style.opacity = '0'; });
  savePresets();
  setTimeout(function(){ renderManageList(); }, 200);
}

function closeAllSwipes(){
  document.querySelectorAll('.swipe-inner.swiped').forEach(function(inner){
    inner.style.transition = 'transform .25s';
    inner.style.transform = 'translateX(0)';
    inner.classList.remove('swiped');
  });
}

function makeSwipeable(sw){
  var inner = sw.querySelector('.swipe-inner');
  if (!inner) return;
  var startX = 0, dx = 0, dragging = false, opened = false;
  function onStart(e){
    if (e.target.closest('.drag-handle')) return;
    if (e.pointerType === 'touch') return;
    var p = getPoint(e);
    if (!p.x && p.x !== 0) return;
    closeAllSwipes();
    startX = p.x; dx = 0; dragging = true;
    inner.style.transition = 'none';
    if (e.type === 'pointerdown' && e.pointerId != null){
      try { inner.setPointerCapture(e.pointerId); } catch(_){}
    }
  }
  function onTouchStart(e){
    if (e.target.closest('.drag-handle')) return;
    var p = getPoint(e);
    if (!p.x && p.x !== 0) return;
    closeAllSwipes();
    startX = p.x; dx = 0; dragging = true;
    inner.style.transition = 'none';
  }
  function onMove(e){
    if (!dragging) return;
    var p = getPoint(e);
    if (!p.x && p.x !== 0) return;
    dx = p.x - startX;
    if (dx > 0) dx = 0;
    if (dx < -80) dx = -80;
    inner.style.transform = 'translateX(' + dx + 'px)';
    inner.classList.toggle('swiped', dx < -10);
  }
  function onEnd(e){
    if (!dragging) return;
    dragging = false;
    inner.style.transition = 'transform .25s';
    if (dx < -40){ inner.style.transform = 'translateX(-80px)'; opened = true; inner.classList.add('swiped'); }
    else { inner.style.transform = 'translateX(0)'; opened = false; inner.classList.remove('swiped'); }
  }
  inner.addEventListener('pointerdown', onStart);
  inner.addEventListener('pointermove', onMove);
  inner.addEventListener('pointerup', onEnd);
  inner.addEventListener('pointercancel', function(){ if (dragging){ dragging = false; inner.style.transition = 'transform .25s'; inner.style.transform = opened ? 'translateX(-80px)' : 'translateX(0)'; inner.classList.toggle('swiped', opened); } });
  inner.addEventListener('touchstart', onTouchStart, { passive: false });
  inner.addEventListener('touchmove', onMove, { passive: false });
  inner.addEventListener('touchend', onEnd);
  inner.addEventListener('touchcancel', function(){ if (dragging){ dragging = false; inner.style.transition = 'transform .25s'; inner.style.transform = opened ? 'translateX(-80px)' : 'translateX(0)'; inner.classList.toggle('swiped', opened); } });
}

/* —— 拖动排序（pointer 用于鼠标，touch 用于 iOS） —— */
var manageDrag = { row: null, list: null, inner: null, ghost: null, startY: 0, startTop: 0, handle: null, pointerId: null, lastHover: null };
function getPoint(e){
  var t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
  return t ? { x: t.clientX, y: t.clientY } : { x: e.clientX, y: e.clientY };
}
function bindDragHandle(handle, row){
  handle.addEventListener('touchstart', function(e){ onDragStart(e, handle, row); }, { passive: false });
  handle.addEventListener('pointerdown', function(e){
    if (e.pointerType === 'touch') return;
    onDragStart(e, handle, row);
  });
}
function onDragStart(e, handle, row){
  if (manageDrag.row) return;
  if (e.cancelable) e.preventDefault();
  e.stopPropagation();
  var list = row.parentNode;
  var scrollList = list ? list.parentNode : null;
  var rect = row.getBoundingClientRect();
  var inner = row.querySelector('.swipe-inner');
  var pt = getPoint(e);
  var ghost = inner.cloneNode(true);
  ghost.classList.add('dragging');
  ghost.style.position = 'fixed';
  ghost.style.left = rect.left + 'px';
  ghost.style.top = rect.top + 'px';
  ghost.style.width = rect.width + 'px';
  ghost.style.zIndex = '1000';
  document.body.appendChild(ghost);
  manageDrag = { row: row, list: list, scrollList: scrollList, inner: inner, ghost: ghost, startY: pt.y, startTop: rect.top, handle: handle, pointerId: (e.pointerId != null ? e.pointerId : null), lastHover: null };
  row.classList.add('drag-target');
  list.classList.add('dragging-list');
  if (scrollList) scrollList.classList.add('dragging-list');
  if (e.type === 'pointerdown' && manageDrag.pointerId != null){
    try { handle.setPointerCapture(manageDrag.pointerId); } catch(_){}
    handle.addEventListener('pointermove', onDragMove);
    handle.addEventListener('pointerup', onDragEnd);
    handle.addEventListener('pointercancel', onDragEnd);
  } else {
    document.addEventListener('touchmove', onDragMove, { passive: false });
    document.addEventListener('touchend', onDragEnd);
    document.addEventListener('touchcancel', onDragEnd);
  }
}
function onDragMove(e){
  if (!manageDrag.row) return;
  if (e.cancelable) e.preventDefault();
  var pt = getPoint(e);
  var dy = pt.y - manageDrag.startY;
  manageDrag.ghost.style.top = (manageDrag.startTop + dy) + 'px';
  var rows = Array.from(manageDrag.list.children);
  var hover = null;
  for (var i = 0; i < rows.length; i++){
    if (rows[i] === manageDrag.row) continue;
    var r = rows[i].getBoundingClientRect();
    if (pt.y < r.top + r.height/2){ hover = rows[i]; break; }
  }
  if (hover !== manageDrag.lastHover){
    clearReorderAnim(manageDrag.list, manageDrag.row);
    var oldTops = recordRowTops(manageDrag.list);
    if (hover) manageDrag.list.insertBefore(manageDrag.row, hover);
    else manageDrag.list.appendChild(manageDrag.row);
    applyReorderFlip(manageDrag.list, oldTops, manageDrag.row);
    manageDrag.lastHover = hover;
  }
}
function onDragEnd(e){
  if (!manageDrag.row) return;
  if (e.cancelable) e.preventDefault();
  var rows = Array.from(manageDrag.list.children);
  var vals = rows.map(function(r){ return r.dataset.val; });
  if (listState.kind === 'country'){
    state.countryPresets = vals;
  } else {
    var arr = (currentGenreTab === 'adult') ? state.genreAdult : state.genreNormal;
    arr.length = 0; vals.forEach(function(v){ arr.push(v); });
  }
  savePresets();
  manageDrag.row.classList.remove('drag-target');
  var inner = manageDrag.row.querySelector('.swipe-inner');
  if (inner) inner.classList.remove('swiped');
  manageDrag.list.classList.remove('dragging-list');
  if (manageDrag.scrollList) manageDrag.scrollList.classList.remove('dragging-list');
  manageDrag.ghost.remove();
  if (manageDrag.list) clearReorderAnim(manageDrag.list, null);
  var h = manageDrag.handle;
  if (h){
    h.removeEventListener('pointermove', onDragMove);
    h.removeEventListener('pointerup', onDragEnd);
    h.removeEventListener('pointercancel', onDragEnd);
    document.removeEventListener('touchmove', onDragMove);
    document.removeEventListener('touchend', onDragEnd);
    document.removeEventListener('touchcancel', onDragEnd);
    try { if (manageDrag.pointerId != null) h.releasePointerCapture(manageDrag.pointerId); } catch(_){}
  }
  manageDrag = { row: null, list: null, inner: null, ghost: null, startY: 0, startTop: 0, handle: null, pointerId: null, lastHover: null };
}
function cancelDrag(){
  if (!manageDrag.row) return;
  manageDrag.row.classList.remove('drag-target');
  if (manageDrag.list) manageDrag.list.classList.remove('dragging-list');
  if (manageDrag.scrollList) manageDrag.scrollList.classList.remove('dragging-list');
  if (manageDrag.ghost) manageDrag.ghost.remove();
  if (manageDrag.list) clearReorderAnim(manageDrag.list, null);
  var h = manageDrag.handle;
  if (h){
    h.removeEventListener('pointermove', onDragMove);
    h.removeEventListener('pointerup', onDragEnd);
    h.removeEventListener('pointercancel', onDragEnd);
    document.removeEventListener('touchmove', onDragMove);
    document.removeEventListener('touchend', onDragEnd);
    document.removeEventListener('touchcancel', onDragEnd);
    try { if (manageDrag.pointerId != null) h.releasePointerCapture(manageDrag.pointerId); } catch(_){}
  }
  manageDrag = { row: null, list: null, inner: null, ghost: null, startY: 0, startTop: 0, handle: null, pointerId: null, lastHover: null };
}
function recordRowTops(list){
  var map = {};
  Array.from(list.children).forEach(function(r){ map[r.dataset.val] = r.getBoundingClientRect().top; });
  return map;
}
function applyReorderFlip(list, oldTops, excludeRow){
  var moved = [];
  Array.from(list.children).forEach(function(r){
    if (r === excludeRow) return;
    var oldTop = oldTops[r.dataset.val];
    if (oldTop == null) return;
    var newTop = r.getBoundingClientRect().top;
    var delta = newTop - oldTop;
    if (Math.abs(delta) > 0.5){
      // 反相：先无过渡地把元素移回旧位置
      r.classList.remove('reorder-anim');
      r.style.transform = 'translateY(' + (-delta) + 'px)';
      moved.push(r);
    }
  });
  if (moved.length){
    list.offsetHeight; // 强制重排，提交反相位置（此时无动画）
    moved.forEach(function(r){
      r.classList.add('reorder-anim'); // 再加过渡，归零即平滑滑到新位置
      r.style.transform = 'translateY(0px)';
    });
  }
}
function clearReorderAnim(list, excludeRow){
  Array.from(list.children).forEach(function(r){
    if (r === excludeRow) return;
    r.classList.remove('reorder-anim');
    r.style.transform = '';
  });
}

/* —— 应用配置（IndexedDB 持久化）：合并 API 配置 + 翻译配置 —— */
function openApiKeySheet(){
  document.getElementById('apiKeyInput').value = state.apiKey || '';
  toggleApiClear();
  document.getElementById('activationCodeInput').value = state.activationCode || '';
  toggleActivationClear();
  document.getElementById('translateBaseUrl').value = state.translateBaseUrl || '';
  document.getElementById('translateApiKey').value = state.translateApiKey || '';
  document.getElementById('translateModel').value = state.translateModel || '';
  toggleTranslateClear();
  updateActivationStatus();
  renderQuotaInfo();
  openSheet('apiSheet');
}

/* —— 加载配置（里模式专用，IndexedDB 持久化） —— */
function syncAdultPhraseRow(){
  var row = document.getElementById('adultPhraseRow');
  if (row) row.style.display = state.themeHidden ? '' : 'none';
}
function openAdultPhraseSheet(){
  document.getElementById('adultPhraseInput').value = currentAdultPhrases.join('\n');
  updateAdultPhraseCount();
  openSheet('adultPhraseSheet');
}
function updateAdultPhraseCount(){
  var ta = document.getElementById('adultPhraseInput');
  var n = ta ? ta.value.split('\n').map(function(s){ return s.trim(); }).filter(function(s){ return s.length; }).length : 0;
  var el = document.getElementById('adultPhraseCount');
  if (el) el.textContent = '共 ' + n + ' 条';
}
function saveAdultPhrases(){
  var ta = document.getElementById('adultPhraseInput');
  var list = ta.value.split('\n').map(function(s){ return s.trim(); }).filter(function(s){ return s.length; });
  currentAdultPhrases = list;
  setAdultLoadingPhrases(currentAdultPhrases);
  closeAllSheets();
  showToast('已保存', 'success');
}
function onAdultPhraseFile(input){
  if (input.files && input.files[0]) importAdultPhrases(input.files[0]);
  input.value = '';
}
function parsePhraseText(text){
  text = (text || '').trim();
  // 支持 JSON 数组 或 {"phrases":[...]}
  try {
    var j = JSON.parse(text);
    if (Array.isArray(j)) return j.map(function(x){ return ('' + x).trim(); }).filter(function(x){ return x.length; });
    if (j && Array.isArray(j.phrases)) return j.phrases.map(function(x){ return ('' + x).trim(); }).filter(function(x){ return x.length; });
  } catch (err) {}
  // 纯文本：按行拆分
  return text.split(/\r?\n/).map(function(s){ return s.trim(); }).filter(function(s){ return s.length; });
}
function importAdultPhrases(file){
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function(e){
    var list = parsePhraseText(e.target.result);
    if (!list.length){ showToast('文件里没有可识别的短语', 'error'); return; }
    var ta = document.getElementById('adultPhraseInput');
    ta.value = list.join('\n');
    updateAdultPhraseCount();
    showToast('已导入', 'success');
  };
  reader.onerror = function(){ showToast('读取文件失败', 'error'); };
  reader.readAsText(file);
}
function toggleApiClear(){
  var btn = document.getElementById('apiClearBtn');
  var input = document.getElementById('apiKeyInput');
  if (btn && input) btn.style.display = input.value ? 'flex' : 'none';
}
function clearApiInput(){
  var input = document.getElementById('apiKeyInput');
  if (input){ input.value = ''; toggleApiClear(); input.focus(); }
}
function updateSubtitleBtn(dvdId){
  var btn = document.getElementById('dtActSub');
  // 免费 / 中级不显示字幕按钮（字幕仅满级可用，否则点了只会弹「暂不可用」）；
  // 有番号（如 JAV）的影片也不显示：字幕按标题匹配，仅无番号影片适用。
  // 仅依据当前影片自身的番号判断，不再回退全局编辑态 state.dvdId（否则会污染详情页判定：
  // 编辑/看过任意一部 AV 后 state.dvdId 残留，导致所有影片详情页字幕按钮被误隐藏）
  var hasDvdId = !!(dvdId && String(dvdId).trim());
  var isFull = (state.tier || '') === 'full';
  if (btn) btn.style.display = (isFull && !hasDvdId) ? '' : 'none';
}
/* ===== 115 网盘配置（扫码登录 + Cookie 管理） ===== */
var C115_PROXY_TOKEN = 'C115PX_7d3k9f2m5q8x1a4t'; // 与 Vercel 代理 C115_TOKEN 约定一致（可被环境变量覆盖）
var C115_APP = 'web'; // 扫码/兑换所用的 115 app 标识（与 P0 实测一致）
var C115_COOKIE_KEY = 'c115cookie'; // IndexedDB(kv) 存储键
var C115_TOKEN_KEY = 'c115token';   // IndexedDB(kv) 存储键：115 代理令牌（与 Vercel C115_TOKEN 一致，可应用内改）
var C115_DEFAULT_DIR_CID = '3311283881428122938'; // P0 实测「云下载」目录（离线下载固定到此，不让用户选）
var c115QrInstance = null;
var c115Polling = false;
var c115PollTimer = null;
var c115QrTimer = null; // 二维码每 2 分钟自动刷新（setTimeout 兜底）
var c115CountdownTimer = null; // 每秒刷新的倒计时（setInterval）
var c115QrDeadline = 0; // 下次刷新二维码的时间戳
var c115Session = null; // { uid, time, sign }

function c115ProxyBase(){
  return (state.magnetWorker || DEFAULT_WORKER || '').replace(/\/$/, '');
}
/* ---- 自适应失败退避（2026-09-08）----
   只在「连续失败」时放慢：任一请求成功即清零 → 正常路径零延迟（不拖慢自动化/上传）；
   失败才按 800ms→1.6s→3.2s→6.4s 递增 + 0~300ms 抖动，上限 6.4s+。
   目的：避免失败后零间隔连续打 115（典型的风控触发模式），而非无差别限速。 */
var c115FailStreak = 0; // 连续失败次数
function c115AdaptiveDelay(){
  if (c115FailStreak <= 0) return 0;
  var base = Math.min(800 * Math.pow(2, c115FailStreak - 1), 8000);
  return base + Math.floor(Math.random() * 300);
}
function c115Sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

/* ---- 115 请求节流闸 + 风控熔断（2026-09-10，防风控）----
   115 的风控判的是「姿态」：并发、连打、批量遍历都是典型的机器人特征（社区里挂载 115 普遍
   把速率压到 ~1 请求/秒、并要求分批）。这里做三件事，尽量贴着人类操作节奏：
     ① 串行：所有 115 请求排一条队，任何时刻只有一个在飞（并发本身就是明显特征）；
     ② 最小间隔：写操作（改名/移动/删除/建夹/导出）默认 1.2s，读操作（列目录/轮询）0.35s；
     ③ 熔断：一旦 115 回「操作过于频繁 / 系统检测异常」或 HTTP 403/405/429，立刻冷却 60s，
        期间所有请求自动排队等待 —— 不给「失败后继续猛打」的机会（那正是封号的临界点）。
   注意这是「最小间隔」而非「限速」：距上次调用已超过间隔就立即放行，不额外拖慢。 */
var C115_THROTTLE_ON = true; // 总开关（自动化流程测试会关掉：那条链路按「调用次数」编排响应）
var C115_T_WRITE = 1200;    // 写操作最小间隔（毫秒）
var C115_T_READ = 350;      // 读操作最小间隔
var C115_COOLDOWN = 60000;  // 命中风控后的冷却时长
var C115_RETRY_WAIT = 3000; // 网络层失败自动重试前的等待（流程测试会压成 0；只重试一次）
var c115LastAt = 0;         // 上一次请求发起时间
var c115CooldownUntil = 0;  // 冷却截止时间戳
var c115Queue = [];
var c115Busy = false;       // 有请求正在飞
var c115RiskHits = 0;       // 本次会话命中风控的次数（整理任务据此中止）
var c115RiskAt = 0;         // 上次提示时间（30s 内只提示一次，避免刷屏）
var C115_WRITE_RE = /files\/(edit|add|move|copy|batch_rename|batch_edit|export_dir)|rb\/delete/;
function c115IsWrite(url){ return C115_WRITE_RE.test(String(url || '')); }
/* 排队执行：任何时刻只有一个 115 请求在飞，且两次请求之间至少隔 gap（写/读不同）。
   空闲且无需等待时直接发（微任务里发，不绕 setTimeout），避免给单发请求平白加延迟。 */
function c115Call(kind, fn){
  if (!C115_THROTTLE_ON){
    try { return Promise.resolve(fn()); } catch (e){ return Promise.reject(e); }
  }
  var gap = (kind === 'write') ? C115_T_WRITE : C115_T_READ;
  var now = Date.now();
  var wait = Math.max(0, c115LastAt + gap - now, c115CooldownUntil - now);
  if (!c115Busy && !c115Queue.length && wait <= 0){
    c115Busy = true; c115LastAt = now;
    return Promise.resolve().then(fn).then(function (v){
      c115Busy = false; c115Pump(); return v;
    }, function (e){
      c115Busy = false; c115Pump(); throw e;
    });
  }
  return new Promise(function (resolve, reject){
    c115Queue.push({ kind: kind, run: fn, resolve: resolve, reject: reject });
    c115Pump();
  });
}
function c115Pump(){
  if (c115Busy || !c115Queue.length) return;
  c115Busy = true;
  var job = c115Queue[0];
  var gap = (job.kind === 'write') ? C115_T_WRITE : C115_T_READ;
  var now = Date.now();
  var wait = Math.max(0, c115LastAt + gap - now, c115CooldownUntil - now);
  setTimeout(function (){
    c115Queue.shift();
    c115LastAt = Date.now();
    Promise.resolve().then(job.run).then(function (v){
      c115Busy = false; c115Pump(); job.resolve(v);
    }, function (e){
      c115Busy = false; c115Pump(); job.reject(e);
    });
  }, wait > 0 ? wait + Math.floor(Math.random() * 180) : 0);
}
function c115RiskActive(){ return Date.now() < c115CooldownUntil; }
/* 命中风控 → 冷却 + 提示（由 c115ProxyFetch 统一调用） */
function c115RiskHit(reason){
  var now = Date.now();
  var fresh = (now - c115RiskAt) > 30000;   // 30s 内不重复计数/提示
  if (fresh){ c115RiskAt = now; c115RiskHits++; }
  c115CooldownUntil = now + C115_COOLDOWN;
  if (fresh){
    var tip = String(reason || '').slice(0, 24);
    showToast('115 提示「' + tip + '」，已自动暂停 60 秒再继续', 'error');
  }
  return fresh;
}

/* 统一经 /api/cloud/proxy 透明转发。所有参数（目标 URL、令牌、115 Cookie、POST 体）
   都放 POST body，请求 URL 完全不含 115，规避部分网络对「URL 含 115」的 fetch 拦截
   （Safari 顶层导航不受该限制，故手动测试能通，但 PWA 的 fetch 被挡）。
   不发送任何自定义请求头，避免触发 CORS 预检。返回 { ok, status, d }。 */
async function c115ProxyFetch(targetUrl, opts){
  opts = opts || {};
  var base = c115ProxyBase();
  if (!base){
    var err = new Error('未配置代理服务地址');
    err.status = 0; err.body = '';
    throw err;
  }
  var proxyUrl = base + '/api/cloud/proxy';
  var form = 'url=' + encodeURIComponent(targetUrl) + '&token=' + encodeURIComponent(state.c115ProxyToken || C115_PROXY_TOKEN);
  if (opts.headers && opts.headers['X-115-Cookie']) form += '&ck=' + encodeURIComponent(opts.headers['X-115-Cookie']);
  if (opts.ua) form += '&ua=' + encodeURIComponent(opts.ua); // UA 覆盖（浏览器 fetch 禁设 UA 头，由代理侧代设；115 上传链路需 115disk 客户端 UA）
  if (opts.xs) form += '&xs=' + encodeURIComponent(JSON.stringify(opts.xs)); // 附加请求头（OSS PUT 的 x-oss-* 签名头等，浏览器禁设的名字由代理代设）
  if (opts.noRef) form += '&noRef=1'; // 代理侧不设 Referer/Origin（参考客户端对 uplb 3.0 只发 UA+Cookie）
  if (opts.method && opts.method !== 'GET'){
    form += '&method=' + encodeURIComponent(opts.method.toUpperCase());
    if (opts.body != null) form += '&payload=' + encodeURIComponent(typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body));
    if (opts.headers && opts.headers['Content-Type']) form += '&ct=' + encodeURIComponent(opts.headers['Content-Type']);
    if (opts.b64) form += '&b64=1'; // payload 为 base64 编码的二进制（Worker 侧解码后转发）
  }
  var waitMs = c115AdaptiveDelay(); // 仅「连续失败过」才 >0，正常路径为 0
  if (waitMs > 0) await c115Sleep(waitMs);
  /* 网络层自动重试（v364）：切后台/锁屏/信号瞬断会掐断请求（Safari 报 Load failed），
     等 C115_RETRY_WAIT 毫秒悄悄重试一次；115 业务报错（有 status）不重试，避免写操作重复执行 */
  function c115FetchOnce(){
  return fetch(proxyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
    cache: 'no-store'
  }).then(function(r){
    c115FailStreak = r.ok ? 0 : Math.min(c115FailStreak + 1, 4); // 成功即复位；HTTP 失败才累加
    if (opts.raw){ /* 原始字节响应（115「导出目录树」txt 是 UTF-16，必须拿原始字节自行解码）*/
      return r.arrayBuffer().then(function(buf){
        if (!r.ok){
          var rawSnip = '';
          try { rawSnip = new TextDecoder('utf-8').decode(buf.subarray(0, 400)).replace(/\s+/g, ' ').trim(); } catch (_) {}
          if (r.status === 403 || r.status === 405 || r.status === 429) c115RiskHit('HTTP ' + r.status);
          var e2 = new Error('HTTP ' + r.status + (rawSnip ? '（' + rawSnip.slice(0, 240) + '）' : ''));
          e2.status = r.status; e2.body = rawSnip;
          throw e2;
        }
        return { ok: r.ok, status: r.status, d: {}, raw: '', bytes: new Uint8Array(buf) };
      });
    }
    if (opts.bin){ /* 二进制响应（115 4.0 加密回包）：以 base64 转交，避免 r.text() 损坏字节 */
      return r.arrayBuffer().then(function(buf){
        return { ok: r.ok, status: r.status, d: {}, raw: '', bin: c115BytesToB64(new Uint8Array(buf)) };
      });
    }
    return r.text().then(function(txt){
      var d = {};
      try { d = JSON.parse(txt); } catch(_){ d = { raw: txt.slice(0, 300) }; }
      /* 115 的「软风控」是 HTTP 200 + {state:false,error:"操作过于频繁…"} —— 必须单独识别，
         否则会被当成一条普通失败吞掉，然后继续猛打（那才是真正会被封号的动作） */
      var rk = (typeof TidyCore !== 'undefined' && TidyCore.riskText) ? TidyCore.riskText(d) : '';
      if (rk) c115RiskHit(rk);
      if (!r.ok){
        if (r.status === 403 || r.status === 405 || r.status === 429) c115RiskHit('HTTP ' + r.status);
        var errMsg = d && d.error ? d.error : ('HTTP ' + r.status + (txt ? '（' + txt.slice(0, 200).replace(/\s+/g, ' ') + '）' : ''));
        if (d && d.debug) errMsg += ' | ' + JSON.stringify(d.debug);
        var err = new Error(errMsg);
        err.status = r.status; err.body = txt.slice(0, 300); err.data = d;
        throw err;
      }
      return { ok: r.ok, status: r.status, d: d || {}, raw: txt.slice(0, 500) };
    });
  }).catch(function(e){
    if (!(e && e.status)) c115FailStreak = Math.min(c115FailStreak + 1, 4); // 网络层失败（HTTP 失败已在 then 计过，避免重复累加）
    if (e && e.status) throw e;
    var err = new Error((e && e.message ? e.message : '网络错误') + ' [' + proxyUrl + ']');
    err.network = true; err.url = proxyUrl; err.original = e;
    throw err;
  });
  }
  return c115FetchOnce().catch(function(e){
    if (e && e.network) return c115Sleep(C115_RETRY_WAIT).then(c115FetchOnce);  // 仅网络层失败重试一次
    throw e;
  });
}
function set115Status(text, type){
  var el = document.getElementById('c115Status');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'c115-status' + (type ? ' ' + type : '');
}
function open115Sheet(){
  closeAllSheets();
  var ta = document.getElementById('c115Cookie');
  if (ta) ta.value = '';
  openSheet('sheet115');
  refresh115OpenStatus(); // 回填开放平台授权状态（上传 NFO 走的是这条官方通道）
  // 异步读 Cookie，读完再决定是否展示二维码（避免用旧的 state.c115Cookie 误判）
  idbGet('kv', C115_COOKIE_KEY).then(function(v){
    var cookie = (typeof v === 'string') ? v : (v && v.cookie) || '';
    if (ta && cookie) ta.value = cookie;
    state.c115Cookie = cookie;
    updateAutoEntryBtn();    // Cookie 变了（含被清空）→ 详情页「自动化」按钮跟着显隐
    updateDetailOfflineBtn();   // v384：一键离线按钮同源显隐
    reset115QrButton(); // 始终显示【展示二维码】按钮，进入时不自动生成二维码
    auto115EnsureOpenAuth(); // 弹窗打开时，已登录则自动授权（已授权且未过期不重复）
  }).catch(function(){ reset115QrButton(); });
  // 载入 115 代理令牌（应用内可配，默认回落硬编码串）
  var tk = document.getElementById('c115TokenInput');
  if (tk) tk.value = '';
  idbGet('kv', C115_TOKEN_KEY).then(function(v){
    var t = (typeof v === 'string') ? v : (v && v.token) || '';
    if (tk && t) tk.value = t;
    state.c115ProxyToken = t || C115_PROXY_TOKEN;
  }).catch(function(){ state.c115ProxyToken = C115_PROXY_TOKEN; });
  var vEl = document.getElementById('c115Verify');
  if (vEl){ vEl.textContent = ''; vEl.className = 'c115-verify'; }
}
function start115Login(){
  if (c115QrTimer){ clearTimeout(c115QrTimer); c115QrTimer = null; }
  if (c115CountdownTimer){ clearInterval(c115CountdownTimer); c115CountdownTimer = null; }
  show115QrArea();
  var sheet = document.getElementById('sheet115');
  if (!sheet || !sheet.classList.contains('show')) return; // 弹层关闭后不再刷新
  var base = c115ProxyBase();
  if (!base){ showToast('还没设置网络服务，去「设置 → 应用配置」填一下', 'error'); return; }
  set115Status('正在生成二维码…', '');
  c115ProxyFetch('https://qrcodeapi.115.com/api/1.0/web/1.0/token/')
    .then(function(res){
      if (!res.ok || !res.d || !res.d.data || !res.d.data.uid){
        var err = new Error('获取二维码失败');
        err.status = res && res.status; err.data = res && res.d;
        throw err;
      }
      var data = res.d.data;
      c115Session = { uid: data.uid, time: data.time, sign: data.sign, app: C115_APP };
      var qrText = data.qrcode || ('https://qrcodeapi.115.com/api/1.0/web/1.0/token/?uid=' + data.uid + '&time=' + data.time + '&sign=' + data.sign + '&app=' + C115_APP);
      // 若接口返回的二维码 URL 自带 app 参数，优先与之保持一致（避免扫码 app 与兑换 app 不一致被拒）
      var m = /[?&]app=([^&]+)/.exec(qrText);
      if (m) c115Session.app = decodeURIComponent(m[1]);
      render115Qr(qrText);
      set115Status('请用 115 App 扫码并在手机上确认', '');
      start115Polling();
      start115Countdown(); // 每 2 分钟刷新二维码 + 显示倒计时
    })
    .catch(function(e){
      var info = (e && e.message ? e.message : '网络错误');
      if (e && e.status) info += ' (HTTP ' + e.status + ')';
      if (e && e.body && e.body.length < 80) info += ' ' + e.body;
      if (e && e.data) info += ' | ' + JSON.stringify(e.data).slice(0, 200);
      if (e && e.network){
        info = '连不上代理：' + info;
      }
      set115Status('生成二维码失败：' + info, 'err');
    });
}
function show115QrArea(){
  var wrap = document.getElementById('c115QrWrap'); if (wrap) wrap.style.display = '';
  var st = document.getElementById('c115Status'); if (st){ st.style.display = ''; st.textContent = '正在生成二维码…'; }
  var cd = document.getElementById('c115Countdown'); if (cd){ cd.style.display = ''; cd.textContent = ''; }
  var btn = document.getElementById('c115ShowQrBtn'); if (btn) btn.style.display = 'none';
}
function reset115QrButton(){
  if (c115CountdownTimer){ clearInterval(c115CountdownTimer); c115CountdownTimer = null; }
  if (c115QrTimer){ clearTimeout(c115QrTimer); c115QrTimer = null; }
  stop115Polling();
  var wrap = document.getElementById('c115QrWrap'); if (wrap) wrap.style.display = 'none';
  var st = document.getElementById('c115Status'); if (st){ st.style.display = 'none'; st.textContent = ''; }
  var cd = document.getElementById('c115Countdown'); if (cd){ cd.style.display = 'none'; cd.textContent = ''; }
  var btn = document.getElementById('c115ShowQrBtn'); if (btn) btn.style.display = '';
}
function start115Countdown(){
  if (c115CountdownTimer){ clearInterval(c115CountdownTimer); c115CountdownTimer = null; }
  c115QrDeadline = Date.now() + 120000;
  update115Countdown();
  c115CountdownTimer = setInterval(update115Countdown, 1000);
}
function update115Countdown(){
  var el = document.getElementById('c115Countdown');
  if (!el) return;
  var remain = Math.ceil((c115QrDeadline - Date.now()) / 1000);
  if (remain <= 0){
    if (c115CountdownTimer){ clearInterval(c115CountdownTimer); c115CountdownTimer = null; }
    start115Login(); // 到点重新生成二维码（自动重启倒计时）
    return;
  }
  el.textContent = '二维码 ' + remain + ' 秒后刷新';
}
function render115Qr(text){
  var el = document.getElementById('c115Qr');
  if (!el) return;
  el.innerHTML = '';
  if (typeof QRCode === 'undefined'){ set115Status('二维码库未加载', 'err'); return; }
  c115QrInstance = new QRCode(el, { text: text, width: 168, height: 168, correctLevel: QRCode.CorrectLevel.M });
}
function start115Polling(){
  if (c115Polling) return;
  c115Polling = true;
  c115PollOnce();
}
function c115StatusValue(res){
  if (!res || !res.d || !res.d.data) return null;
  var d = res.d.data;
  if (typeof d.status !== 'undefined' && d.status !== null) return d.status;
  if (Array.isArray(d) && d[0] && typeof d[0].status !== 'undefined') return d[0].status;
  return null;
}
function c115PollOnce(){
  if (!c115Polling || !c115Session) return;
  var s = c115Session;
  var url = 'https://qrcodeapi.115.com/get/status/?uid=' + s.uid + '&time=' + s.time + '&sign=' + encodeURIComponent(s.sign);
  c115ProxyFetch(url)
    .then(function(res){
      if (!c115Polling) return;
      var st = c115StatusValue(res);
      if (st === 0 || st === null){
        set115Status('请用 115 App 扫码并在手机上确认', '');
        c115PollTimer = setTimeout(c115PollOnce, 1800);
      } else if (st === 1){
        set115Status('已扫码，请在 115 App 上确认登录', '');
        c115PollTimer = setTimeout(c115PollOnce, 1800);
      } else if (st === 2){
        set115Status('已确认，正在换取 Cookie…', 'ok');
        stop115Polling();
        exchange115Cookie(s.uid);
      } else if (st === -1){
        set115Status('二维码已过期，请重新点击「展示二维码」', 'err');
        stop115Polling();
        if (c115CountdownTimer){ clearInterval(c115CountdownTimer); c115CountdownTimer = null; }
        var qrw = document.getElementById('c115QrWrap'); if (qrw) qrw.style.display = 'none';
        var sb = document.getElementById('c115ShowQrBtn'); if (sb) sb.style.display = '';
      } else if (st === -2){
        set115Status('已取消登录', 'err');
        stop115Polling();
        var sb2 = document.getElementById('c115ShowQrBtn'); if (sb2) sb2.style.display = '';
      } else {
        set115Status('未知状态：' + st, 'err');
        c115PollTimer = setTimeout(c115PollOnce, 1800);
      }
    })
    .catch(function(e){
      if (!c115Polling) return;
      var info = (e && e.message ? e.message : '网络错误');
      if (e && e.status) info += ' (' + e.status + ')';
      set115Status('轮询失败：' + info + '，重试中…', 'err');
      c115PollTimer = setTimeout(c115PollOnce, 2500);
    });
}
function stop115Polling(){
  c115Polling = false;
  if (c115PollTimer){ clearTimeout(c115PollTimer); c115PollTimer = null; }
  if (c115QrTimer){ clearTimeout(c115QrTimer); c115QrTimer = null; }
}
function exchange115Cookie(uid){
  var btn = document.getElementById('c115LoginBtn');
  if (btn) btn.disabled = true;
  var app = (c115Session && c115Session.app) || C115_APP;
  c115ProxyFetch('https://passportapi.115.com/app/1.0/' + app + '/1.0/login/qrcode/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'app=' + encodeURIComponent(app) + '&account=' + encodeURIComponent(uid)
  })
    .then(function(res){
      if (!res.ok || !res.d || !res.d.data || !res.d.data.cookie){
        var msg = (res.d && res.d.error) ? res.d.error : '换取 Cookie 失败';
        var err = new Error(msg); err.status = res.status; err.data = res.d;
        throw err;
      }
      var ck = res.d.data.cookie;
      var cookieStr = Object.keys(ck).map(function(k){ return k + '=' + ck[k]; }).join('; ');
      var ta = document.getElementById('c115Cookie');
      if (ta) ta.value = cookieStr;
      state.c115Cookie = cookieStr;
      return idbPut('kv', C115_COOKIE_KEY, cookieStr).then(function(){
        set115Status('登录成功，Cookie 已自动保存', 'ok');
        if (c115CountdownTimer){ clearInterval(c115CountdownTimer); c115CountdownTimer = null; }
        var sb = document.getElementById('c115ShowQrBtn'); if (sb) sb.style.display = 'none';
        showToast('115 登录成功', 'success');
        verify115();
      });
    })
    .catch(function(e){
      var info = (e && e.message ? e.message : '网络错误');
      if (e && e.status) info += ' (HTTP ' + e.status + ')';
      set115Status('换取 Cookie 失败：' + info, 'err');
      if (btn) btn.disabled = false;
    });
}
function on115TokenInput(){
  var tk = document.getElementById('c115TokenInput');
  var t = tk ? tk.value.trim() : '';
  state.c115ProxyToken = t || C115_PROXY_TOKEN;
  idbPut('kv', C115_TOKEN_KEY, t).catch(function(){});
}
function copy115Cookie(){
  var ta = document.getElementById('c115Cookie');
  var v = ta ? ta.value.trim() : '';
  if (!v){ showToast('没有可复制的登录信息', 'error'); return; }
  copyText(v, function(ok){ showToast(ok ? '已复制登录信息' : '复制失败', ok ? 'success' : 'error'); });
}
/* silent=true：启动时后台自检——不写设置页状态行（那块只属于手动自检），仅确认 Cookie 失效/令牌问题时 toast；网络类错误完全静默 */
function verify115(silent){
  var vEl = silent ? null : document.getElementById('c115Verify');
  var ta = document.getElementById('c115Cookie');
  var cookie = (ta && ta.value) ? ta.value.trim() : (state.c115Cookie || '');
  if (!cookie){ if (vEl){ vEl.textContent = '请先填写登录信息'; vEl.className = 'c115-verify err'; } return; }
  if (vEl){ vEl.textContent = '正在检查…'; vEl.className = 'c115-verify'; }
  /* 超时兜底：代理无响应时 Promise 会永久挂起，状态行将一直停在「自检中…」 */
  var timedOut = false;
  var timer = setTimeout(function(){
    timedOut = true;
    if (vEl){ vEl.textContent = '✗ 没连上，稍后再试'; vEl.className = 'c115-verify err'; }
  }, 15000);
  var done = function(){ clearTimeout(timer); };
  c115ProxyFetch('https://webapi.115.com/files?cid=0', { headers: { 'X-115-Cookie': cookie } })
    .then(function(res){
      done();
      if (timedOut) return; /* 已超时提示过，不再覆盖 */
      if (!res.ok || !res.d || res.d.state !== true){ throw new Error((res.d && (res.d.error || res.d.msg)) || 'Cookie 无效'); }
      /* 成功：silent 时静默不打扰；手动自检必须回写状态行，否则会一直卡在「自检中…」 */
      if (vEl){ vEl.textContent = '✓ 连接正常'; vEl.className = 'c115-verify ok'; }
      /* 手动自检成功即视为有效 Cookie，回写持久化（代替已移除的「保存」按钮） */
      state.c115Cookie = cookie;
      idbPut('kv', C115_COOKIE_KEY, cookie).catch(function(){});
      updateAutoEntryBtn();    // 登录成功 → 详情页「自动化」按钮随之出现
      updateDetailOfflineBtn();   // v384：一键离线按钮同源显隐
      auto115EnsureOpenAuth(); // 自检成功即自动开放平台授权（不重复授权）
    })
    .catch(function(e){
      done();
      if (timedOut) return;
      var msg = (e && e.message) ? e.message : '自检失败';
      if (vEl){ vEl.textContent = '✗ 没能连上，稍后再试'; vEl.className = 'c115-verify err'; return; }
      if (silent && /Cookie|失效|令牌|登录/.test(msg)) showToast('115 登录过期了，去设置里重新登录一下', 'error');
    });
}
/* 磁力列表一键离线：固定离线到默认目录（不让用户选目录） */
function c115OfflineFromMagnet(mrEl){
  var magnet = mrEl ? mrEl.getAttribute('data-magnet') : '';
  c115Offline(magnet);
}
/* ===== 翻译配置（OpenAI 兼容，客户端直连 LLM） ===== */
var TRANSLATE_SYSTEM_PROMPT = NfoCore.TRANSLATE_SYSTEM_PROMPT; // 翻译纯逻辑已抽至 src/core-shared.js
var TRANSLATE_CFG_KEY = 'translateConfig';
function getTranslateConfig(){
  return idbGet('kv', TRANSLATE_CFG_KEY).then(function(v){
    return (v && typeof v === 'object') ? { baseUrl: v.baseUrl||'', apiKey: v.apiKey||'', model: v.model||'' } : { baseUrl:'', apiKey:'', model:'' };
  });
}
function setTranslateConfig(cfg){
  return idbPut('kv', TRANSLATE_CFG_KEY, { baseUrl: cfg.baseUrl||'', apiKey: cfg.apiKey||'', model: cfg.model||'' });
}
function translateConfigReady(){
  return !!(state.translateBaseUrl && state.translateApiKey && state.translateModel);
}
/* 是否需要翻译 / 解析 JSON 已抽至 src/core-shared.js，此处仅转发 */
function needsTranslation(text){ return NfoCore.needsTranslation(text); }
function extractJsonObject(s){ return NfoCore.extractJsonObject(s); }
/* 翻译配置已合并到应用配置（apiSheet）；保留 openTranslateSheet 作为兼容入口 */
function openTranslateSheet(){
  openApiKeySheet();
}
function toggleTranslateClear(){
  var map = [['translateBaseUrl','translateBaseClear'],['translateApiKey','translateKeyClear'],['translateModel','translateModelClear']];
  map.forEach(function(p){
    var inp = document.getElementById(p[0]); var btn = document.getElementById(p[1]);
    if (inp && btn) btn.style.display = inp.value ? 'flex' : 'none';
  });
}
function clearTranslateBase(){ var i=document.getElementById('translateBaseUrl'); if(i){i.value='';toggleTranslateClear();i.focus();} }
function clearTranslateKey(){ var i=document.getElementById('translateApiKey'); if(i){i.value='';toggleTranslateClear();i.focus();} }
function clearTranslateModel(){ var i=document.getElementById('translateModel'); if(i){i.value='';toggleTranslateClear();i.focus();} }
/* 翻译配置已合并到应用配置；保留 persistTranslateConfig 作为兼容入口 */
function persistTranslateConfig(allowClear){
  persistApiSettings(allowClear);
}
function saveTranslateConfig(){
  try { persistTranslateConfig(true); closeAllSheets(); showToast('已保存','success'); }
  catch(e){ showToast('保存失败','error'); }
}
/* 调用 OpenAI 兼容接口翻译 title + plot：纯逻辑在 src/core-shared.js，
   此处把手机端配置（state）注入为 cfg 转发，保持 startFilmTranslation 等调用点不变 */
function translateMeta(title, plot){
  return NfoCore.translateMeta(title, plot, {
    baseUrl: state.translateBaseUrl, apiKey: state.translateApiKey, model: state.translateModel
  });
}
/* 按字段独立判断是否需要翻译：纯逻辑已抽至 src/core-shared.js，此处转发 */
function computeTranslateNeed(film){ return NfoCore.computeTranslateNeed(film); }
/* 后台翻译并覆盖更新影片记录；完成后移除首页加载图标。
   一次请求翻译 title + summary，按当前数据逐字段判定是否需要覆盖（简介可能晚于保存到达，故可重复调用）。 */
function startFilmTranslation(id){
  if (state.translatingInFlight.has(id)) return;            // 已在翻译中：由在途任务负责收尾，不重复启动
  var ownCfg = { baseUrl: state.translateBaseUrl, apiKey: state.translateApiKey, model: state.translateModel };
  // 既无自填 key、又非高级档（服务端翻译不可用）：直接结束，避免无谓请求
  if (!translateConfigReady() && (state.tier || '') !== 'full'){ finishTranslation(id); return; }
  getActivationCode().then(function(code){
    var reqOpts = { ownCfg: ownCfg, workerBase: state.magnetWorker || DEFAULT_WORKER, code: code || '' };
    loadFilm(id).then(function(f){
    if (!f){ finishTranslation(id); return; }
    var need = computeTranslateNeed(f);
    if (!need.title && !need.plot){ finishTranslation(id); return; } // 无需翻译：清掉图标，避免永久卡住
    state.translatingInFlight.add(id);
    state.translatingIds.add(id);
    if (typeof NfoCore !== 'undefined' && NfoCore.armTranslatingFallback) NfoCore.armTranslatingFallback(id); // 兜底：直呼路径（非 markPendingTranslate）也确保 60s 内消失
    renderOverview(); // 显示加载图标
    var title = (f.data && f.data.title) || f.title || '';
    var plot = (f.data && f.data.plot) || '';
    // 翻译统一入口 NfoCore.translateRequest：自填配置完整 → 直连；否则回退 Worker 代理（reqOpts 已含 ownCfg + workerBase + code）
    // 直接使用外层 reqOpts（已含 ownCfg + workerBase + code），不再重新声明，避免丢失高级档 Worker 代理路径
    NfoCore.translateRequest(title, plot, reqOpts).then(function(res){
      loadFilm(id).then(function(ff){
        if (!ff){ finishTranslation(id); return; }
        var newTitle = (typeof res.title === 'string') ? res.title : '';
        var newSummary = (typeof res.summary === 'string') ? res.summary : '';
        var changed = false;
        if (need.title && newTitle && newTitle !== title){ ff.title = newTitle; if (ff.data) ff.data.title = newTitle; changed = true; }
        if (need.plot && newSummary && newSummary !== plot){ if (ff.data) ff.data.plot = newSummary; changed = true; }
        if (!changed){ state.translateFailedIds.delete(id); updateTranslateRetryBtn(); finishTranslation(id); return; }
        saveFilm(ff).then(function(){
          // 若正在查看该影片，回写编辑态，避免后续 silentRefresh 用原始日文覆盖已翻好的中文
          if (currentFilmId === id){
            if (need.title && newTitle && newTitle !== (getVal('title')||'')) setFieldVal('title', newTitle);
            if (need.plot && newSummary && newSummary !== (getVal('plot')||'')) setFieldVal('plot', newSummary);
          }
          state.translateFailedIds.delete(id); updateTranslateRetryBtn(); finishTranslation(id); renderOverview();
          if (currentDetailFilmId === id && typeof refreshDetailPlot === 'function') refreshDetailPlot();
        }).catch(function(){ finishTranslation(id); });
      }).catch(function(){ finishTranslation(id); });
    }).catch(function(){
      state.translateFailedIds.add(id);
      finishTranslation(id);
      updateTranslateRetryBtn();
      var tDvd = (f && (f.dvdId || (f.data && f.data.dvdId))) || '';
      var tLabel = tDvd ? String(tDvd).trim() : (f && (f.title || ''));
      showToast('【' + tLabel + ' 翻译失败】', 'error');
    });
  }).catch(function(){ finishTranslation(id); });
  }).catch(function(){ finishTranslation(id); });
}
function finishTranslation(id){
  if (typeof NfoCore !== 'undefined' && NfoCore.clearTranslatingFallback) NfoCore.clearTranslatingFallback(id); // 清掉 60s 兜底计时器
  state.translatingIds.delete(id);
  state.translatingInFlight.delete(id);
  renderOverview();
}
/* 标记影片「已保存、待数据加载完后翻译」：立即显示首页刷新图标（translatingIds），
   并把 id 放入 pending；由 flushPendingTranslate 在 silentRefresh 后（数据全）触发翻译。
   saveToDisk（手动保存、无后续异步）可直接在调用后 flush；quickSaveAndHome 等 silentRefresh 触发。
   6s 兜底确保即使 silentRefresh 未跑（无图/加载失败）也不卡图标。 */
function flushPendingTranslate(id){
  if (state.pendingTranslateIds.has(id)){
    state.pendingTranslateIds.delete(id);
    startFilmTranslation(id); // 此时数据已加载完（silentRefresh 已补存），再翻译标题/简介
  }
}
/* 详情页进入兜底翻译（v379 补充）：打开详情发现标题/简介仍是日文、且当前没有翻译在跑/排队/曾失败时，
   触发一次后台翻译。为何需要：历史上任何漏入翻译队列的路径（如刷新覆盖保存）都会让日文停在原文，
   此兜底保证「只要用户看到日文就一定会被翻」。防重复三闸：pending/在途跳过（markPendingTranslate 会接管）、
   曾失败跳过（translateFailedIds，详情页简介下方有「重新翻译」手动按钮兜底）、翻译配置缺失跳过。 */
function maybeDetailFallbackTranslate(film){
  try {
    if (!film || !film.id) return;
    var id = film.id;
    if (state.pendingTranslateIds.has(id) || state.translatingInFlight.has(id) || state.translatingIds.has(id)) return;
    if (state.translateFailedIds.has(id)) return;   // 曾失败：不自动反复重试，走详情页手动「重新翻译」
    var need = computeTranslateNeed(film);
    if (!need.title && !need.plot) return;
    if (!translateConfigReady() && (state.tier || '') !== 'full') return;
    startFilmTranslation(id);   // 内部再自校验一次（在途不重入/配置把关），失败入 translateFailedIds 并 toast
  } catch(e) {}
}
/* 读取当前应用配置输入（元数据 / 激活码 / AI 翻译）并持久化到 state + IndexedDB（静默，不弹提示） */
function persistApiSettings(allowClear){
  try {
    var apiKey = (document.getElementById('apiKeyInput').value || '').trim();
    var code = (document.getElementById('activationCodeInput').value || '').trim();
    var tBase = (document.getElementById('translateBaseUrl').value || '').trim();
    var tKey = (document.getElementById('translateApiKey').value || '').trim();
    var tModel = (document.getElementById('translateModel').value || '').trim();
    // 自动保存（失焦 / 关闭面板）时，空值不覆盖已保存的非空配置，避免误清空全局设置；
    // 仅显式点「保存」(allowClear=true) 才允许用空值清空某项。
    if (allowClear || apiKey || !state.apiKey) state.apiKey = apiKey;
    var prevCode = state.activationCode;
    if (allowClear || code || !state.activationCode) state.activationCode = code;
    if (allowClear || tBase || !state.translateBaseUrl) state.translateBaseUrl = tBase;
    if (allowClear || tKey || !state.translateApiKey) state.translateApiKey = tKey;
    if (allowClear || tModel || !state.translateModel) state.translateModel = tModel;
    // 激活码清空或变更（未点验证）时档位失效：清空则真正降级为免费，变更则待验证后再生效。
    // 以「持久化后的 state.activationCode」为准——仅失焦空输入（未点保存）不会误清档位。
    if (!state.activationCode || state.activationCode !== prevCode) state.tier = '';
    Promise.all([
      setTMDBKey(state.apiKey),
      setMagnetConfig({ worker: state.magnetWorker, category: 'video' }),
      setActivationCode(state.activationCode),
      setTier(state.tier),
      setTranslateConfig({ baseUrl: state.translateBaseUrl, apiKey: state.translateApiKey, model: state.translateModel })
    ]).then(function(){ updateSubtitleBtn(); updateActivationStatus(); renderQuotaInfo(); }).catch(function(){});
  } catch(e) {}
}
function saveApiKey(){
  try {
    persistApiSettings(true);
    closeAllSheets();
    showToast('已保存', 'success');
  } catch(e) {
    showToast('保存失败', 'error');
  }
}
function toggleActivationClear(){
  var btn = document.getElementById('activationClearBtn');
  var input = document.getElementById('activationCodeInput');
  if (btn && input) btn.style.display = input.value ? 'flex' : 'none';
}
function clearActivationInput(){
  var input = document.getElementById('activationCodeInput');
  if (input){ input.value = ''; toggleActivationClear(); input.focus(); }
}
/* 按档位显隐的按钮：自动化页「字幕搜索」浮动按钮 + 详情页字幕按钮；仅满级可见 */
function updateAutoFabTier(){
  var isFull = (state.tier || '') === 'full';
  var sub = document.getElementById('autoSubBtn');
  if (sub) sub.style.display = isFull ? '' : 'none';
  // 若详情页正开着，详情页字幕按钮一并按新档位刷新（带上当前影片番号，JAV 仍不显示）
  if (typeof currentDetailFilm !== 'undefined' && currentDetailFilm){
    updateSubtitleBtn((currentDetailFilm.data || {}).dvdId);
  }
}
function updateActivationStatus(){
  updateAutoFabTier();   // 档位变化的统一出口：顺手刷新按档位显隐的按钮
  var el = document.getElementById('activationStatus');
  if (!el) return;
  if ((state.tier || '') === 'full' || (state.tier || '') === 'medium' || state.activationCode){
    el.textContent = '已激活'; el.className = 'activation-status ok';
  } else {
    el.textContent = '未激活'; el.className = 'activation-status';
  }
}
function verifyActivationCode(){
  var code = (document.getElementById('activationCodeInput').value || '').trim();
  if (!code){ showToast('请输入激活码', 'error'); return; }
  var w = state.magnetWorker || DEFAULT_WORKER;
  if (!w){ showToast('还没设置网络服务，去「设置 → 应用配置」填一下', 'error'); return; }
  showToast('验证中…', 'success');
  fetch(w.replace(/\/$/, '') + '/verify?code=' + encodeURIComponent(code), { cache: 'no-store' })
    .then(function(r){ return r.json().then(function(d){ return { ok: r.ok, d: d || null }; }).catch(function(){ return { ok: r.ok, d: null }; }); })
    .then(function(res){
      var d = res.d;
      if (d && d.ok && d.tier){
        state.tier = d.tier; state.activationCode = code;
        Promise.all([ setActivationCode(code), setTier(d.tier) ]).then(function(){
          updateActivationStatus();
          renderQuotaInfo();
          showToast('已激活', 'success');
          // 满级解锁后补载演职人员头像（TMDB _profile + JavBus 图床）；当前详情页若打开则刷新
          if ((state.tier || '') === 'full'){
            loadCurrentCastPhotos();
            if (state.actors && state.actors.length){ state.actors.forEach(function(a, i){ if (a.photo) loadJavbusActorPhoto(a.photo, i); }); }
          }
        }).catch(function(){ showToast('保存失败', 'error'); });
      } else {
        state.tier = ''; state.activationCode = '';
        setTier('').catch(function(){}); setActivationCode('').catch(function(){});
        updateActivationStatus();
        renderQuotaInfo();
        showToast('激活码无效', 'error');
      }
    })
    .catch(function(){ showToast('验证失败，请稍后重试', 'error'); });
}
/* 激活码下方「剩余次数」：免费/中级档按天显示各配额桶剩余，高级档显示已解锁；
   主行 = TMDB搜索｜TMDB保存｜文件整理；里模式追加第二行 JAV搜索｜JAV保存。
   先本地计数即时渲染，再拉服务端 /quota 覆盖为「同档位所有用户共享」的真实剩余。 */
function renderQuotaInfo(){
  var el = document.getElementById('quotaInfo');
  if (!el) return;
  var tier = (state.tier || '').trim();
  if (tier === 'full'){ el.innerHTML = ''; return; } // 高级档不限次：整块不显示
  function paint(list){
    function chip(it){
      var cls = it.remaining <= 0 ? ' quota-zero' : (it.remaining <= 3 ? ' quota-low' : '');
      return '<span class="quota-chip' + cls + '">' + it.label + ' <b>' + it.remaining + '/' + it.limit + '</b></span>';
    }
    function row(l){ return '<div class="quota-row">' + l.map(chip).join('<span class="quota-sep">｜</span>') + '</div>'; }
    var main = list.filter(function(it){ return it.field !== 'javSearch' && it.field !== 'javSave'; });
    var jav  = list.filter(function(it){ return it.field === 'javSearch' || it.field === 'javSave'; });
    var html = row(main);
    if (state.themeHidden) html += row(jav);
    el.innerHTML = '<div class="quota-head">公共额度 · 每日0点刷新</div>' + html;
  }
  var local = NfoCore.quotaData(tier || 'free');
  paint(local); // 即时：本地计数
  getActivationCode().then(function(code){
    var base = state.magnetWorker || DEFAULT_WORKER;
    return fetch(base + '/quota?code=' + encodeURIComponent(code || ''), { cache: 'no-store' }).then(function(r){ return r.json(); });
  }).then(function(d){
    if (!d || !d.ok || !d.fields || !d.fields.length) return; // 服务端不可用：保留本地值
    var map = {};
    d.fields.forEach(function(f){ map[f.field] = f; });
    paint(local.map(function(it){
      var s = map[it.field];
      if (!s) return it;
      return { field: it.field, label: it.label, limit: s.limit, remaining: s.remaining };
    }));
  }).catch(function(){ /* 网络异常：保留本地值 */ });
}
/* 纯客户端动作（如 115 整理，服务端不参与）向服务端自报一次，让 /quota 的真实剩余同步 */
function reportQuotaUse(field){
  getActivationCode().then(function(code){
    var base = state.magnetWorker || DEFAULT_WORKER;
    return fetch(base + '/quota/report?field=' + encodeURIComponent(field) + '&code=' + encodeURIComponent(code || ''), { cache: 'no-store' });
  }).then(function(){ renderQuotaInfo(); }).catch(function(){});
}
window.addEventListener('nfo:quota-changed', function(){ renderQuotaInfo(); });
/* API 分组帮助数据（中间弹窗） */
var apiGroupHelpData = {
  metadata: {
    title: '元数据',
    sections: [
      { h: 'TMDB Key', p: '访问 <a href="https://www.themoviedb.org/settings/api" target="_blank">themoviedb.org/settings/api</a>，注册并登录后创建 API Key，复制后粘贴到「TMDB Key」。' }
    ]
  },
  subtitles: {
    title: '字幕',
    sections: [
      { h: 'Assrt Token', p: '访问 <a href="https://assrt.net/usercp.php" target="_blank">assrt.net/usercp.php</a> 登录，在用户中心找到 API Token 并粘贴到「Assrt Token」。' },
      { h: 'OpenSubtitles Key', p: '访问 <a href="https://www.opensubtitles.com/en/consumers" target="_blank">opensubtitles.com/consumers</a>，注册应用后获取 API Key，粘贴到「OpenSubtitles Key」。' }
    ]
  },
  proxy: {
    title: '代理服务',
    sections: [
      { h: 'Worker 代理地址', p: '部分在线功能（如搜索、获取详情、图片代理）需要一个代理服务转发请求（如 Cloudflare Worker）。将服务的 HTTPS 地址粘贴到「Worker 代理地址」即可。JavBus 等子功能会自动复用此地址（拼接 /javbus 子路径），无需单独填写。不填则相关在线功能不可用。' }
    ]
  }
};
function openApiGroupHelp(key){
  var data = apiGroupHelpData[key];
  if (!data) return;
  var title = document.getElementById('apiGroupHelpTitle');
  var body = document.getElementById('apiGroupHelpBody');
  var overlay = document.getElementById('apiGroupHelpOverlay');
  if (title) title.textContent = data.title;
  if (body) body.innerHTML = data.sections.map(function(s){ return '<h4>' + escapeHtml(s.h) + '</h4><p>' + s.p + '</p>'; }).join('');
  if (overlay) overlay.classList.remove('api-group-help-hidden');
}
function closeApiGroupHelp(){
  var overlay = document.getElementById('apiGroupHelpOverlay');
  if (overlay) overlay.classList.add('api-group-help-hidden');
}
function closeApiHelp(){
  // API 说明关闭后回到应用配置弹窗（不关闭整个弹窗栈）
  var help = document.getElementById('apiHelpSheet');
  if (help) help.classList.remove('show');
}

/* —— 磁力搜索结果 —— */
/* ===== v425 动漫磁力源：判定「动画剧集」=====
   规则（用户拍板）：只看题材、不看地区 —— TMDB genres 含 16（Animation）且本身是剧集，才走动漫源；
   动画电影、真人剧集、番号影片一律 bt4g。判定结果按 tmdbId 记在内存里，同一部片一次会话只探一次。
   优先用搜索结果里现成的 genre_ids（零请求），没有才回落到 /tv/{id} 详情。 */
var _animeProbe = {};              // 'tv:123' -> true / false
var magnetCurrentAnime = false;    // 详情页磁力搜索：本次是否走动漫源
var ANIME_GENRE_ID = 16;           // TMDB Animation 题材 id

function animeProbeKey(id){ return 'tv:' + id; }
function animeFromGenres(genreIds){
  if (!genreIds || !genreIds.length) return false;
  for (var i = 0; i < genreIds.length; i++){ if (Number(genreIds[i]) === ANIME_GENRE_ID) return true; }
  return false;
}
/* 判定某个 tv 条目是否动画：返回 Promise<boolean>，命中过缓存就不发请求 */
function animeOfTmdbTv(tid){
  tid = String(tid == null ? '' : tid).trim();
  if (!tid) return Promise.resolve(false);
  var cacheKey = animeProbeKey(tid);
  if (_animeProbe[cacheKey] !== undefined) return Promise.resolve(_animeProbe[cacheKey]);
  return Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    return NfoCore.tmdbRequest('/tv/' + tid, { language: 'zh-CN' }, {
      ownKey: res[0] || '',
      workerBase: state.magnetWorker || DEFAULT_WORKER,
      code: res[1] || '',
      timeout: 8000
    });
  }).then(function(d){
    var g = (d && d.genres) || [];
    var isAnime = animeFromGenres(g.map(function(x){ return x.id; }));
    _animeProbe[cacheKey] = isAnime;
    return isAnime;
  }).catch(function(){ return false; });   // 探测失败就当不是动画，安全回落 bt4g
}
/* 判定某部影片是否「动画剧集」：不是剧集直接 false，不浪费请求 */
function animeOfFilm(film){
  var f = (film && film.data) || {};
  if (!f.tmdbId || !isTvFilmData(f)) return Promise.resolve(false);
  return animeOfTmdbTv(f.tmdbId);
}
var magnetCurrentFilm = null;
function openMagnetSheet(){
  document.getElementById('magnetResults').innerHTML = '<div class="tmdb-msg">输入关键词后点击「搜索」</div>';
  openMagnetCombo('search');
  var input = document.getElementById('magnetQueryInput');
  if (currentDetailFilmId){
    loadFilm(currentDetailFilmId).then(function(film){
      magnetCurrentFilm = film;
      // 进面板即开始判定是否动画剧集（通常本地就能判 / 一次详情请求），用户点搜索时已有结论
      magnetCurrentAnime = false;
      animeOfFilm(film).then(function(isAnime){
        if (magnetCurrentFilm !== film) return;   // 期间换了片子，丢弃过期结果
        magnetCurrentAnime = isAnime;
      });
      var f = (film && film.data) || {};
      var dvdId = f.dvdId || '';
      var title = f.title || '';
      var original = f.originaltitle || '';
      // 快速填充按钮：番号(有则显示) / 影片名 / 原始标题(有则显示)
      var fields = [];
      if (dvdId) fields.push({ key: 'dvd', label: '番号', val: dvdId });
      if (title) fields.push({ key: 'title', label: '影片名', val: title });
      if (original && original !== title) fields.push({ key: 'original', label: '原始标题', val: original });
      renderMagnetQuick(fields);
      // 默认填充：有番号优先番号（命中率最高），否则影片名；仅填充不自动搜索
      var def = dvdId ? fields[0] : (fields.filter(function(x){ return x.key === 'title'; })[0] || fields[0]);
      if (def){ input.value = def.val; setMagnetQuickActive(def.key); }
      else { input.value = ''; setMagnetQuickActive(null); }
      toggleMagnetClear();
    }).catch(function(){ magnetCurrentFilm = null; magnetCurrentAnime = false; input.value = ''; renderMagnetQuick([]); setMagnetQuickActive(null); toggleMagnetClear(); });
  } else {
    magnetCurrentFilm = null;
    magnetCurrentAnime = false;
    input.value = '';
    renderMagnetQuick([]);
    setMagnetQuickActive(null);
    toggleMagnetClear();
  }
}
function renderMagnetQuick(fields){
  var quick = document.getElementById('magnetQuick');
  if (!quick) return;
  quick._fields = fields || [];
  quick.innerHTML = quick._fields.map(function(x){
    return '<button type="button" class="mq-btn" data-key="' + x.key + '" onclick="fillMagnetByKey(\'' + x.key + '\')">' + escapeHtml(x.label) + '</button>';
  }).join('');
}
function fillMagnetByKey(key){
  var quick = document.getElementById('magnetQuick');
  var fields = (quick && quick._fields) || [];
  var hit = null;
  for (var i = 0; i < fields.length; i++){ if (fields[i].key === key){ hit = fields[i]; break; } }
  if (!hit) return;
  var inp = document.getElementById('magnetQueryInput');
  if (inp) inp.value = hit.val;
  setMagnetQuickActive(key);
  toggleMagnetClear();
  // 仅填充输入框，不自动搜索（由「搜索」按钮触发）
}
function setMagnetQuickActive(key){
  var quick = document.getElementById('magnetQuick');
  if (!quick) return;
  var btns = quick.querySelectorAll('.mq-btn');
  btns.forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-key') === key); });
}
function toggleMagnetClear(){
  var inp = document.getElementById('magnetQueryInput');
  var btn = document.getElementById('magnetClear');
  if (inp && btn) btn.classList.toggle('show', (inp.value || '').length > 0);
}
function clearMagnetQuery(){
  var inp = document.getElementById('magnetQueryInput');
  if (inp) inp.value = '';
  toggleMagnetClear();
  if (inp) inp.focus();
  var box = document.getElementById('magnetResults');
  if (box) box.innerHTML = '';
}
function searchMagnet(){
  magnetSearchTo((document.getElementById('magnetQueryInput').value || '').trim(), document.getElementById('magnetResults'), magnetCurrentAnime);
}
/* 磁力搜索主流程：q = 关键词，box = 结果容器（上下文版弹窗 / 工具箱通用页共用同一套逻辑）
   anime = 是否动画剧集：true 时让服务端先走动漫源（动漫花园/蜜柑聚合），搜不到自动回落 bt4g */
function magnetSearchTo(q, box, anime){
  if (!box) return;
  if (!q){ box.innerHTML = '<div class="tmdb-msg">请输入关键词</div>'; return; }
  var w = state.magnetWorker || DEFAULT_WORKER;
  if (!w){ box.innerHTML = '<div class="tmdb-msg">未配置服务地址，请先到「设置 → 应用配置」填写代理服务地址。</div>'; return; }
  box._mItems = null; box._mFansub = '';
  box.innerHTML = magnetSkeletonHtml();
  startLoadingRotator(box, magnetSkeletonHtml);
  // 番号（如 IPX-011）不限制 category（bt4g 的 cat 过滤对番号不可靠，常返回 0 结果）；
  // 普通关键词用 cat=movie 更精准。动画剧集走动漫源、且回落 bt4g 时同样不能带 cat（会挡掉 tv 分类）。
  var isDvd = /^[A-Za-z]+-?\d+/i.test(q);
  var wantAnime = !!anime && !isDvd;
  var url = w.replace(/\/$/, '') + '/?q=' + encodeURIComponent(q)
    + ((isDvd || wantAnime) ? '' : '&cat=movie')
    + '&source=' + (wantAnime ? 'anime' : 'bt4g')
    + '&order=seeders'
    + (state.activationCode ? '&code=' + encodeURIComponent(state.activationCode) : '');
  var ctrl = new AbortController();
  var to = setTimeout(function(){ ctrl.abort(); }, 35000);
  fetch(url, { signal: ctrl.signal, cache: 'no-store' })
    .then(function(r){
      return r.json().then(function(data){ return { ok: r.ok, data: data || null }; }).catch(function(){ return { ok: r.ok, data: null }; });
    })
    .then(function(res){
      var data = res.data;
      if (data && data.error){ box.innerHTML = '<div class="tmdb-msg">搜索失败：' + escapeHtml(data.error) + '</div>'; return; }
      if (!res.ok){ box.innerHTML = '<div class="tmdb-msg">搜索失败：服务返回 HTTP ' + res.status + '，请检查服务配置或稍后重试。</div>'; return; }
      renderMagnetResults(data && data.items ? data.items : [], box, q);
    })
    .catch(function(err){
      if (err && err.name === 'AbortError'){ box.innerHTML = '<div class="tmdb-msg">搜索超时（&gt;35s）：服务无响应，请稍后重试或检查服务地址。</div>'; }
      else { box.innerHTML = '<div class="tmdb-msg">搜索失败：' + escapeHtml((err&&err.message)||'网络错误') + '，请确认服务地址正确且可访问。</div>'; }
    })
    .finally(function(){ clearTimeout(to); stopLoadingRotator(); });
}
function renderMagnetResults(items, box, q){
  box = box || document.getElementById('magnetResults');
  if (!box) return;
  q = q || '';
  if (!items || !items.length){
    box.innerHTML = '<div class="tmdb-msg">没有找到「' + escapeHtml(q) + '」的结果<br>换个关键词，或去掉字幕/季集等后缀再试</div>';
    return;
  }
  loadFilterWords().then(function(words){
    var isDvd = /^[A-Za-z]+-?\d+/i.test(q);
    // 动漫源结果已在站内按标题检索过，跳过相关性层（否则中日英混排标题会被误降权）
    var fromAnime = items.length > 0 && items[0].source === 'anime';
    var r = NfoCore.filterMagnetResults(items, q, words, isDvd, fromAnime);
    box._mItems = r.keep;        // 供字幕组筛选重新渲染（不重新请求）
    box._mFansub = '';
    box._mSel = {};              // 新一次搜索：清空上轮勾选
    box._mSelOn = false;
    var staleBar = document.querySelector('.magnet-selbar');
    if (staleBar && staleBar.parentNode) staleBar.parentNode.removeChild(staleBar);
    var html;
    if (r.keep.length){
      html = '<div class="magnet-count">共找到 ' + r.keep.length + ' 条结果</div>'
        + magnetFansubBar(r.keep, fromAnime)
        + '<div class="magnet-list">' + magnetRowsHtml(r.keep, box._mSel) + '</div>';
    } else if (r.demoted.length || r.blocked.length){
      html = '<div class="tmdb-msg">没有直接匹配的结果，相关度较低或已屏蔽的见下方</div>';
    } else {
      html = '<div class="tmdb-msg">未找到磁力链接</div>';
    }
    if (r.demoted.length){
      html += '<button type="button" class="magnet-filtered-toggle" onclick="toggleMagnetBlocked(this)"'
        + ' data-label-hidden="相关度较低已折叠 ' + r.demoted.length + ' 条（点击展开）"'
        + ' data-label-shown="相关度较低 ' + r.demoted.length + ' 条（点击收起）">相关度较低已折叠 ' + r.demoted.length + ' 条（点击展开）</button>'
        + '<div class="magnet-blocked" style="display:none;">' + magnetRowsHtml(r.demoted, box._mSel) + '</div>';
    }
    if (r.blocked.length){
      html += '<button type="button" class="magnet-filtered-toggle" onclick="toggleMagnetBlocked(this)"'
        + ' data-label-hidden="已按过滤词隐藏 ' + r.blocked.length + ' 条结果（点击查看）"'
        + ' data-label-shown="已按过滤词隐藏 ' + r.blocked.length + ' 条结果（点击收起）">已按过滤词隐藏 ' + r.blocked.length + ' 条结果（点击查看）</button>'
        + '<div class="magnet-blocked" style="display:none;">' + magnetRowsHtml(r.blocked, box._mSel) + '</div>';
    }
    /* 键 → 磁力串索引：三桶（keep / 相关度较低 / 已屏蔽）都要查得到，
       否则勾了折叠区里的条目点「115 离线」会提示没勾选 */
    box._mMap = {};
    r.keep.concat(r.demoted, r.blocked).forEach(function(x){
      box._mMap[magnetRowKey(x)] = decodeXmlEntities(String(x.magnet || '').trim());
    });
    box.innerHTML = html;
  }).catch(function(){
    // 过滤词读失败也要把动漫源的筛选条画出来（否则「一定显示」在异常路径上会漏）
    box._mItems = items;
    box._mSel = {};
    box._mSelOn = false;
    box._mMap = {};
    items.forEach(function(x){ box._mMap[magnetRowKey(x)] = decodeXmlEntities(String(x.magnet || '').trim()); });
    var fAnime = items.length > 0 && items[0].source === 'anime';
    box.innerHTML = magnetFansubBar(items, fAnime) + '<div class="magnet-list">' + magnetRowsHtml(items, box._mSel) + '</div>';
  });
}
/* ===== v425 字幕组筛选（仅在动漫源结果里出现）=====
   字幕组从本次结果里聚合，不额外请求；只有 ≥2 个组时才出筛选条（1 个组筛了也没意义）。
   点击只重渲染列表，不重新搜。 */
/* 取一条结果的字幕组：优先服务端给的 fansub 字段；为空时从标题首个方括号兜底。
   发布名惯例是「[字幕组] 片名 - 08 ...」，兜底能把没字段的条目也归到组里，
   但必须挡住分辨率/编码/语言/「新番」这类标签，否则会造出假组名。 */
function magnetFansubOf(it){
  var g = String((it && it.fansub) || '').trim();
  if (g) return g;
  var m = String((it && it.title) || '').match(/^\s*[\[【]\s*([^\]】]{2,24})\s*[\]】]/);
  if (!m) return '';
  var v = m[1].trim();
  if (/\d{3,}/.test(v)) return '';   // [1080] [2160] 这类
  if (/(1080|720|2160|4k|web|bdrip|bluray|hevc|avc|x26[45]|aac|flac|chs|cht|big5|\bgb\b|简|繁|内封|外挂|双语|多语|合集|全集|raw|mp4|mkv|新番|连载|完结|剧场版|ova)/i.test(v)) return '';
  return v;
}
/* forceAnime（本次走的是动漫源）→ 一定要出筛选条：认不出组的条目算进「全部」，
   所以哪怕只认出一个组、甚至一个都认不出，也给「全部 N」这一个 chip，不让用户以为筛选丢了。 */
function magnetFansubBar(items, forceAnime){
  var map = {}, order = [];
  for (var i = 0; i < items.length; i++){
    var g = magnetFansubOf(items[i]);
    if (!g) continue;
    if (!map[g]){ map[g] = 0; order.push(g); }
    map[g]++;
  }
  if (!forceAnime && order.length < 2) return '';
  if (forceAnime && !items.length) return '';
  order.sort(function(a, b){ return map[b] - map[a]; });
  var cap = order.slice(0, 12);
  var html = '<div class="magnet-fansub-bar">';
  html += '<button type="button" class="mf-chip active" data-fansub="" onclick="magnetPickFansub(this)">全部 ' + items.length + '</button>';
  for (var j = 0; j < cap.length; j++){
    var name = cap[j];
    html += '<button type="button" class="mf-chip" data-fansub="' + escapeAttr(name) + '" onclick="magnetPickFansub(this)">'
      + escapeHtml(name) + ' <em>' + map[name] + '</em></button>';
  }
  if (order.length > cap.length) html += '<span class="mf-more">+' + (order.length - cap.length) + '</span>';
  return html + '</div>';
}
function magnetPickFansub(btn){
  var bar = btn && btn.parentNode;
  if (!bar) return;
  var box = bar.parentNode;
  var list = box ? box.querySelector('.magnet-list') : null;
  if (!list) return;
  var name = btn.getAttribute('data-fansub') || '';
  box._mFansub = name;
  var chips = bar.querySelectorAll('.mf-chip');
  for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('active', chips[i] === btn);
  var all = box._mItems || [];
  var shown = name ? all.filter(function(x){ return magnetFansubOf(x) === name; }) : all;
  list.innerHTML = magnetRowsHtml(shown, box._mSel);   // 筛选后保留已勾选状态
}
/* ===== v430 磁力结果多选 → 批量离线 =====
   每行左侧常显复选框；勾中任意一个就进多选模式（底部浮出操作条），取消或全部取消即退出。
   提交时逐条交给 115（v531 起放弃批量接口，避免假成功）。 */
function magnetBoxOf(el){
  var n = el;
  for (var i = 0; i < 10 && n; i++){
    if (n._mItems) return n;
    n = n.parentNode;
  }
  return null;
}
var magnetSelBox = null;   // 当前处于多选状态的结果容器（浮动条挂在 body 上，靠它回指）
function magnetSelCount(box){
  var sel = box._mSel || {}, n = 0;
  for (var k in sel) if (sel[k]) n++;
  return n;
}
function magnetSelSync(box){
  if (!box) return;
  magnetSelBox = box;
  var n = magnetSelCount(box);
  var bar = document.querySelector ? document.querySelector('.magnet-selbar') : null;
  if (!n){
    box._mSelOn = false;
    if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
    return;
  }
  box._mSelOn = true;
  if (!bar){
    bar = document.createElement('div');
    bar.className = 'magnet-selbar';
    bar.innerHTML = '<span class="msb-count"></span>'
      + '<button type="button" class="msb-cancel" onclick="magnetSelClear(this)">取消</button>'
      + '<button type="button" class="msb-go" onclick="magnetSelGo(this)">115 离线</button>';
    document.body.appendChild(bar);   // fixed 贴屏幕底部；挂在 body 上才不会被弹窗的 transform 影响定位
  }
  var c = bar.querySelector('.msb-count');
  if (c) c.textContent = '已选 ' + n + ' 条';
}
function magnetSelTap(ev, el){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  var box = magnetBoxOf(el);
  if (!box || !el) return;
  if (!box._mSel) box._mSel = {};
  var key = el.getAttribute('data-mkey') || '';
  if (!key) return;
  var on = !box._mSel[key];
  if (on) box._mSel[key] = 1; else delete box._mSel[key];
  el.classList.toggle('on', on);
  var row = el.parentNode;
  if (row && row.classList) row.classList.toggle('is-sel', on);
  magnetSelSync(box);
}
function magnetSelClear(from){
  var box = (from && from._mItems) ? from : (magnetBoxOf(from) || magnetSelBox);
  // from 可能是浮动条上的按钮（已挂在 body 上，向上找不到结果盒）——兜底直接全局清掉浮条
  if (!box){
    var stray = document.querySelector('.magnet-selbar');
    if (stray && stray.parentNode) stray.parentNode.removeChild(stray);
    return;
  }
  box._mSel = {};
  box._mSelOn = false;
  var bar = document.querySelector('.magnet-selbar');
  if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
  var on = box.querySelectorAll('.mr-check.on');
  for (var i = 0; i < on.length; i++){
    on[i].classList.remove('on');
    if (on[i].parentNode && on[i].parentNode.classList) on[i].parentNode.classList.remove('is-sel');
  }
}
function magnetSelGo(from){
  var box = magnetBoxOf(from) || magnetSelBox;
  if (!box) return;
  var sel = box._mSel || {};
  var map = box._mMap || {};
  var mags = [], seen = {};
  for (var key in sel){
    if (!sel[key] || seen[key]) continue;
    /* 优先查渲染时建的索引（含相关度较低 / 已屏蔽两个折叠区），没有再用 _mItems 兜底 */
    var m = String(map[key] || '').trim();
    if (!m){
      var items = box._mItems || [];
      for (var i = 0; i < items.length; i++){
        if (magnetRowKey(items[i]) === key){ m = decodeXmlEntities(String(items[i].magnet || '').trim()); break; }
      }
    }
    if (!m) continue;
    seen[key] = 1;
    mags.push(m);
  }
  if (!mags.length){ showToast('请先勾选要离线的磁力', 'error'); return; }
  magnetSelClear(box);
  // v436：有影片上下文（自动化页 / 详情页）→ 加入当前影片的自动化任务，可继续整理；
  // 磁力库那种纯离线只在没有影片上下文时才走
  if (auto115Doc){
    closeAllSheets();
    auto115AddMagnets(mags);
  } else {
    toolboxMagnetOffline(mags);   // 多条一次提交（115 支持一次传多条）
  }
}
/* 骨架屏：6 行占位，行高与真实结果一致，搜索完成时不会跳版 */
function magnetSkeletonHtml(){
  var rows = '';
  for (var i = 0; i < 6; i++){
    rows += '<div class="magnet-result sk">'
      + '<span class="mr-check sk-check"></span>'
      + '<div class="mr-info">'
      + '<div class="sk-line" style="width:' + (88 - (i % 3) * 6) + '%;"></div>'
      + '<div class="sk-line" style="width:' + (56 + (i % 2) * 10) + '%;"></div>'
      + '<div class="sk-line sm" style="width:' + (30 + (i % 2) * 12) + '%;"></div>'
      + '</div></div>';
  }
  return '<div class="magnet-skeleton">' + rows + '</div>';
}
/* 一条结果的多选键：优先 btih（同一资源不同标题算一条），没有就用整条磁力 */
function magnetRowKey(it){
  var h = '';
  try { h = auto115Btih((it && it.magnet) || ''); } catch (e) { h = ''; }
  return h ? String(h).toLowerCase() : String((it && it.magnet) || '');
}
function magnetRowsHtml(items, selMap){
  var html = '';
  selMap = selMap || {};
  for (var i = 0; i < items.length; i++){
    var it = items[i];
    var title = escapeHtml(it.title || '无标题');
    var size = escapeHtml(it.size || '');
    var srcRaw = it.source || 'bt4g';
    var src = escapeHtml(srcRaw === 'anime' ? '动漫' : srcRaw);   // anime 是内部标识，界面上叫「动漫」
    // 元信息拆成独立标签，做种数单独上色（原先把大小/做种/下载挤在一个 span 里，一长就换行）
    // 字幕组不在行内重复显示——标题里已经带了，要按组看用上方的字幕组筛选条
    var meta = [];
    if (size) meta.push('<span>' + size + '</span>');
    if (it.seeders) meta.push('<span class="mr-seed">做种 ' + escapeHtml(String(it.seeders)) + '</span>');
    if (it.leechers) meta.push('<span>下载 ' + escapeHtml(String(it.leechers)) + '</span>');
    if (!it.seeders && it.date) meta.push('<span>' + escapeHtml(String(it.date)) + '</span>');
    var magnet = escapeAttr(decodeXmlEntities(it.magnet || ''));
    // 季集标签：标题两行也未必看得出是第几季第几集，从标题里认出来单独做个 pill
    var epTag = '';
    try { epTag = NfoCore.magnetEpLabel(it.title || ''); } catch (e) { epTag = ''; }
    var mkey = magnetRowKey(it);
    var checked = selMap[mkey] ? ' on' : '';
    // 左侧固定是复选框（v430）：点它进多选、点其余部分仍是原来的单条操作层
    html += '<div class="magnet-result' + (srcRaw === 'anime' ? ' is-anime' : '') + (checked ? ' is-sel' : '') + '" data-magnet="' + magnet + '" data-mkey="' + escapeAttr(mkey) + '" onclick="openMagnetOp(this)">'
      + '<span class="mr-check' + checked + '" data-mkey="' + escapeAttr(mkey) + '" onclick="magnetSelTap(event,this)">'
      + '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 6.9"/></svg></span>'
      + '<div class="mr-info">'
      + '<div class="mr-title">' + title + '</div>'
      + '<div class="mr-meta">'
      + (epTag ? '<span class="mr-ep">' + escapeHtml(epTag) + '</span>' : '')
      + '<span class="magnet-source-badge">' + src + '</span>' + meta.join('') + '</div>'
      + '</div>'
      + '<span class="mr-go"><svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg></span>'
      + '</div>';
  }
  return html;
}
function toggleMagnetBlocked(btn){
  var box = btn.nextElementSibling;
  if (!box) return;
  var open = box.style.display !== 'none';
  box.style.display = open ? 'none' : '';
  var hid = btn.getAttribute('data-label-hidden');
  var shown = btn.getAttribute('data-label-shown');
  if (hid && shown) btn.textContent = open ? hid : shown;
}
/* ===== v418 自定义过滤词：磁力搜索页未搜索时底部「过滤词」小字进入 =====
   词库存 IndexedDB kv / magnetFilterWords（数组）；内置广告词在 core-shared.MAGNET_SPAM_WORDS，
   自定义词与内置词合并生效；番号搜索自动停用词库层（core-shared.filterMagnetResults 内）。 */
var MAGNET_FILTER_WORDS_KEY = 'magnetFilterWords';
function loadFilterWords(){
  return idbGet('kv', MAGNET_FILTER_WORDS_KEY).then(function(v){
    return Array.isArray(v) ? v : [];
  }).catch(function(){ return []; });
}
function openFilterWords(){
  loadFilterWords().then(function(words){
    var ta = document.getElementById('filterWordsInput');
    // 未自定义过 → 预填内置词，让默认词也能在这里看到/编辑
    var list = (words && words.length) ? words : (NfoCore.MAGNET_SPAM_WORDS || []);
    if (ta) ta.value = list.join('\n');
    openFilterSheet();
  }).catch(function(){
    var ta = document.getElementById('filterWordsInput');
    if (ta && NfoCore.MAGNET_SPAM_WORDS) ta.value = NfoCore.MAGNET_SPAM_WORDS.join('\n');
    openFilterSheet();
  });
}
function openFilterSheet(){
  // 从磁力搜索 tab 打开，先收起磁力弹窗，避免两层弹窗叠在一起
  var combo = document.getElementById('magnetComboSheet');
  if (combo) combo.classList.remove('show');
  openSheet('filterWordsSheet');
}
function filterWordsSave(){
  var ta = document.getElementById('filterWordsInput');
  if (!ta) return;
  var words = (ta.value || '').split(/\r?\n/).map(function(s){ return s.trim(); }).filter(Boolean);
  idbPut('kv', MAGNET_FILTER_WORDS_KEY, words).then(function(){
    closeAllSheets();
    showToast(words.length ? ('已保存 ' + words.length + ' 个过滤词') : '已保存，使用内置词', 'success');
  }).catch(function(e){
    showToast((e && e.message) || '保存失败', 'error');
  });
}
function toggleMagnetActions(el){
  // 保留兼容：改为在该条上浮操作层
  openMagnetOp(el);
}
function copyMagnet(el){
  var magnet = el.getAttribute('data-magnet');
  if (!magnet){ showToast('没有可复制的链接', 'error'); return; }
  copyText(magnet, function(ok){
    showToast(ok ? '已复制 magnet 链接' : '复制失败，请长按链接手动复制', ok ? 'success' : 'error');
  });
}
/* ===== 磁力操作层：点击某条磁力 → 该条覆盖半透明蒙版 + 复制/115离线；点其他处收起 ===== */
var magnetOpCurrent = '';
var magnetOpRow = null;
var magnetOpTitle = '';
function openMagnetOp(el){
  if (!el) return;
  // 多选模式中点整行 = 切换勾选（不弹单条操作层，避免误触「离线这一条」）
  var mbox0 = magnetBoxOf(el);
  if (mbox0 && mbox0._mSelOn){
    var chk0 = el.querySelector ? el.querySelector('.mr-check') : null;
    if (chk0){ magnetSelTap(null, chk0); return; }
  }
  var magnet = el.getAttribute('data-magnet') || el.getAttribute('data-link') || '';
  magnet = decodeXmlEntities(magnet || '');
  // 再点同一条 → 收起
  if (magnetOpRow === el && el.querySelector('.magnet-inline-actions')){ closeMagnetOp(); return; }
  closeMagnetOp();
  if (!magnet){ showToast('没有可操作的磁力链接', 'error'); return; }
  // 未登录 115：不弹蒙版，直接复制（115 离线/加入自动化按钮只在登录后出现）
  ensure115Cookie().then(function(ck){
    if (!ck){ copyText(magnet, '磁力链接'); return; }
    magnetOpCurrent = magnet;
    magnetOpRow = el;
    var titleEl = el.querySelector('.mr-title') || el.querySelector('.dm-title');
    magnetOpTitle = titleEl ? (titleEl.textContent || '').trim() : '';
    // 「115离线」两种走法（都需已登录 115）：
    //   有影片上下文（自动化页 / 详情页）→ 自动化流水线：建档 → 离线 → 建目录 → 移动 → 改名 → 清理
    //   无影片上下文（磁力管理页通用搜索）→ 纯离线到云下载根目录（不建档、不整理）
    var withFilm = !!currentDetailFilm;
    var layer = document.createElement('div');
    layer.className = 'magnet-inline-actions';
    layer.innerHTML = '<button type="button" class="magnet-inline-copy">复制</button>'
      + '<button type="button" class="magnet-inline-115">115离线</button>';
    // 蒙版与按钮均不触发整行的 openMagnetOp
    layer.addEventListener('click', function(ev){ ev.stopPropagation(); });
    layer.querySelector('.magnet-inline-copy').addEventListener('click', function(ev){ ev.stopPropagation(); magnetOpCopy(); });
    layer.querySelector('.magnet-inline-115').addEventListener('click', function(ev){
      ev.stopPropagation();
      if (withFilm){
        closeAllSheets(); /* 从磁力弹窗的搜索页发起时，顺手收起弹窗露出自动化页 */
        auto115AddFromOp();
      } else {
        magnetOpOfflinePlain(); /* 磁力管理页：纯离线，不整理 */
      }
    });
    el.appendChild(layer);
  });
}
function closeMagnetOp(){
  var all = document.querySelectorAll('.magnet-inline-actions');
  for (var i = 0; i < all.length; i++){ if (all[i].parentNode) all[i].parentNode.removeChild(all[i]); }
  magnetOpRow = null;
  magnetOpCurrent = '';
  magnetOpTitle = '';
}
// 点击页面其他位置（含另一条磁力）时收起当前蒙版
document.addEventListener('click', function(ev){
  if (!magnetOpRow) return;
  if (magnetOpRow.contains(ev.target)) return;
  closeMagnetOp();
}, true);
function magnetOpCopy(){
  var m = magnetOpCurrent;
  closeMagnetOp();
  if (!m){ showToast('没有可复制的链接', 'error'); return; }
  copyText(m, function(ok){
    showToast(ok ? '已复制 magnet 链接' : '复制失败，请长按链接手动复制', ok ? 'success' : 'error');
  });
}
/* 取 115 Cookie：内存没有就从 IndexedDB 读（首次打开 APP 未进过 115 配置页时内存是空的） */
function ensure115Cookie(){
  if (state.c115Cookie) return Promise.resolve(state.c115Cookie);
  return idbGet('kv', C115_COOKIE_KEY).then(function(v){
    var c = v ? ((typeof v === 'string') ? v : (v.cookie || '')) : '';
    if (c) state.c115Cookie = c;
    return c;
  }).catch(function(){ return ''; });
}
/* 详情页顶栏「115 自动化」按钮：没登录 115 就不显示（HTML 里默认 display:none，登录后才显形） */
function updateAutoEntryBtn(){
  var btn = document.getElementById('dtActAuto');
  if (!btn) return;
  ensure115Cookie().then(function(c){
    var el = document.getElementById('dtActAuto');
    if (el) el.style.display = c ? '' : 'none';
  }).catch(function(){ var el = document.getElementById('dtActAuto'); if (el) el.style.display = 'none'; });
}
/* 详情页动作栏「一键离线」按钮（v384；v386 从顶栏挪到动作栏「删除」左侧，统一线性图标）：
   只对「有番号 + 已有磁力列表 + 已登录 115」的影片显形，其余情况一律藏起来——
   按钮出现即代表可点即用，不做点了才报错的引导 */
function updateDetailOfflineBtn(){
  var btn = document.getElementById('dtActOffline');
  if (!btn) return;
  var film = currentDetailFilm;
  if (!film || !isAvFilm(film) || !sortDetailMagnets((film.data || {}).javbusMagnets).length){ btn.style.display = 'none'; return; }
  ensure115Cookie().then(function(c){ btn.style.display = c ? '' : 'none'; }).catch(function(){ btn.style.display = 'none'; });
}

/* ===== 115 自动化：离线 → 建目录 → 移视频 → 改名 → 清理 =====
   纯逻辑（步骤表/命名规则/季集解析/冲突决策）单点真相在 src/auto115-core.js（Auto115Core），
   本文件只留 API 调用（auto115Post/ListDir…）与 UI 渲染薄层。 */
var AUTO115_PREFIX = 'auto115:';
var AUTO115_PROBE_GAPS = Auto115Core.PROBE_GAPS;
var AUTO115_PROBE_MAX = Auto115Core.PROBE_MAX;
var AUTO115_DIR_SLACK_MS = Auto115Core.DIR_SLACK_MS;
var AUTO115_FLOW_VERSION = Auto115Core.FLOW_VERSION;
var AUTO115_STEP_DEFS = Auto115Core.STEP_DEFS;
var AUTO115_STEPS_TV = Auto115Core.STEPS_TV;
var AUTO115_STEPS_UPLOAD = Auto115Core.STEPS_UPLOAD;
var AUTO115_STEPS_MULTI = Auto115Core.STEPS_MULTI;
/* 步骤表按任务类型取；旧任务没有 type 一律按 offline 处理（兼容存量数据） */
var AUTO115_STEP_TABLE = Auto115Core.STEP_TABLE;
function auto115TaskType(t){ return Auto115Core.taskType(t); }
/* 当前是剧集任务吗？可传文档（执行绑定用）；不传读当前打开影片 */
function auto115IsTvTask(doc){ return !!(((doc != null ? doc : auto115Doc) || {}).type === 'tv'); }
function auto115StepDefs(t, doc){
  /* 多磁力分两类（v338）：剧集自动化 8 步（建季夹/移入是真节点），电影自动化 6 步；
     单磁力剧集 6 步新表（期三第 2 刀，mkdir2/move2 并入 rename） */
  if (Auto115Core.isMultiMagnet(t)) return auto115TaskIsTv(t) ? AUTO115_STEPS_TV : AUTO115_STEPS_MULTI;
  if (auto115TaskIsTv(t)) return Auto115Core.STEPS_TV_SINGLE;
  return AUTO115_STEP_TABLE[auto115TaskType(t)] || AUTO115_STEP_DEFS;
}
/* 任务级剧集判定（方案 A，v332）：tbm 任务由 t.tbmType 决定影片/剧集，不读影片详情文档；
   普通任务仍读执行绑定/当前影片文档的 type 字段 */
function auto115TaskIsTv(t){
  if (!t) return auto115IsTvTask();
  if (t.tbm) return t.tbmType === 'tv';
  return auto115IsTvTask(auto115TaskDoc(t));
}
/* 任务卡标题：上传任务没有磁力名，统一显示「上传 NFO」 */
function auto115TaskTitle(t){
  if (auto115TaskType(t) === 'upload') return '上传 NFO';
  /* 整理任务：没有磁力名，显示被整理的文件夹名；多选整理显示「N 个文件夹」 */
  if (t && t.tidy){
    if (t.srcCids && t.srcCids.length > 1) return '整理：' + t.srcCids.length + ' 个文件夹';
    return '整理：' + (t.offlineDirName || t.videoName || (auto115Doc && (auto115Doc.filmTitle || auto115Doc.dvdId)) || '文件夹');
  }
  /* tbm 任务已填整理标题 → 显示「影片/剧集：标题」 */
  if (t && t.tbm && t.tbmType && t.targetName) return (t.tbmType === 'tv' ? '剧集：' : '影片：') + t.targetName;
  /* 多磁力任务：显示条目数（如「多磁力任务（3 条）」/「磁力库·多磁力（3 条）」） */
  if (t && Auto115Core.isMultiMagnet(t)){
    var n = t.magnets.length;
    return (t.tbm ? '磁力库·多磁力' : '多磁力任务') + '（' + n + ' 条）';
  }
  var name = (t && (t.magnetTitle || auto115OfflineTitle(t && t.magnet))) || '';
  /* 没识别出番号/片名时，magnet 的 dn 可能就是一串 32~40 位哈希：
     直接当标题会顶满顶栏、压在返回键上，这里压成「磁力任务 · 前 6 位」 */
  if (name && /^[0-9A-Za-z]{32,40}$/.test(name)) name = '磁力任务 · ' + name.slice(0, 6).toUpperCase();
  return name || '磁力任务';
}
/* v525：任务卡标题清洗（只用于展示，不改已存数据）——去广告前缀/域名/magnet 前缀/trackers。
   域名特征与 core.TAIL_DOMAIN_RE 保持一致，避免两套规则一边剥一边留。 */
var AUTO115_AD_DOMAIN = '(?:www\\.)?[a-z0-9-]+(?:\\.(?:com|net|cc|xyz|tv|me|org|moe|vip|club|cn|info|top))+';
var AUTO115_AD_DOMAIN_RE = new RegExp(AUTO115_AD_DOMAIN, 'i');
/* 纯中文资源站名（无域名）——只认明确广告词，避免把 [1080p] 这类有效标记删掉 */
var AUTO115_AD_WORD_RE = /影视|电影|下载|资源|最新|发布|论坛|天堂|联盟|字幕组|出品|分享|首发|制作组|BT之家/i;
function auto115TitleClean(s){
  s = String(s || '').trim();
  if (!s) return '';
  /* magnet 链真名在 dn= 里，btih 只是哈希 */
  if (/^magnet:/i.test(s)){
    var dn = /[?&]dn=([^&]+)/i.exec(s);
    if (dn){ try { s = decodeURIComponent(dn[1].replace(/\+/g, ' ')); } catch (_) { s = dn[1]; } }
  }
  s = s.replace(/^magnet:\?xt=urn:btih:[^&\s?]+/i, '').replace(/[?&](?:xt|tr|xl|kt|xs|as)=[^&]*/ig, '');
  /* 括号广告（域名 / 中文站名）：首尾各剥最多 3 层 */
  var adBracket = new RegExp('^\\s*[\\[【(（][^\\]】)）]{0,80}(?:' + AUTO115_AD_DOMAIN + '|' + AUTO115_AD_WORD_RE.source + ')[^\\]】)）]{0,80}[\\]】)）]\\s*', 'i');
  var adBracketEnd = new RegExp('\\s*[\\[【(（][^\\]】)）]{0,80}(?:' + AUTO115_AD_DOMAIN + '|' + AUTO115_AD_WORD_RE.source + ')[^\\]】)）]{0,80}[\\]】)）]\\s*$', 'i');
  for (var i = 0; i < 3; i++){
    var before = s;
    s = s.replace(adBracket, '').replace(adBracketEnd, '');
    if (s === before) break;
  }
  /* 裸域名前缀 / 尾巴 */
  s = s.replace(new RegExp('^\\s*(?:https?:\\/\\/)?' + AUTO115_AD_DOMAIN + '\\s*[-—_:：|·.]?\\s*', 'i'), '');
  s = s.replace(new RegExp('\\s*(?:https?:\\/\\/)?' + AUTO115_AD_DOMAIN + '\\s*$', 'i'), '');
  return s.replace(/^[\s\-—_.·|]+/, '').trim();
}
/* v525：季/集短标——只认 episodeOf 的强规则，裸数字弱规则不打标（防年份误标成集号） */
function auto115TitleTags(s){
  var name = auto115TitleClean(s);
  if (!name) return null;
  var hasS = /(?:\bs\s*\d{1,2}\s*[.\-_ ]?\s*e\d{1,3}\b|\bseason\s*\d{1,2}\b|第\s*[零一二两三四五六七八九十百\d]+\s*季)/i.test(name);
  var hasE = /(?:\bs\s*\d{1,2}\s*[.\-_ ]?\s*e\s*\d{1,3}\b|\b(?:ep|e)\s*\d{1,3}\b|第\s*[零一二两三四五六七八九十百\d]+\s*(?:[-–~～至]\s*[零一二两三四五六七八九十百\d]+\s*)?[集话話])/i.test(name);
  if (!hasS && !hasE) return null;
  var ep = Auto115Core.episodeOf(name);
  if (!ep) return null;
  var out = {};
  if (hasS && ep.season) out.s = ep.season;
  if (hasE && ep.episode) out.e = ep.episode;
  var range = /e\s*(\d{1,3})\s*[-–~～至]\s*(?:e\s*)?(\d{1,3})\b/i.exec(name)
           || /第\s*(\d{1,3})\s*[-–~～至]\s*(\d{1,3})\s*[集话話]/.exec(name);
  if (range){
    var a = +range[1], b = +range[2];
    if (a > 0 && b >= a && b <= 999){ out.eMin = a; out.eMax = b; delete out.e; }
  }
  return (out.s || out.e || out.eMin) ? out : null;
}
/* v525：多磁力集范围——磁链 dn= / 任务跑起来后 115 回传的真实文件名，取不到就不标 */
function auto115MultiTags(t){
  var eps = [], seasons = [];
  function take(x){
    var tg = auto115TitleTags(x);
    if (!tg) return;
    if (tg.s) seasons.push(tg.s);
    if (tg.eMin){ eps.push(tg.eMin, tg.eMax); }
    else if (tg.e) eps.push(tg.e);
  }
  (t.magnets || []).forEach(function(m){ take(m && (m.offlineName || m.title || m.magnet)); });
  [t.offlineDirName, t.videoName, t.finalDirName].forEach(take);
  var out = {};
  if (seasons.length) out.s = seasons[0];
  if (eps.length){ out.eMin = Math.min.apply(null, eps); out.eMax = Math.max.apply(null, eps); }
  return (out.s || out.eMin) ? out : null;
}
/* v525：任务卡标题（名字 + 季/集短标），只用于 iOS 自动化页卡片；tbm 列表仍用纯文本 auto115TaskTitle */
function auto115TaskTitleHtml(t){
  var multi = Auto115Core.isMultiMagnet(t);
  /* 整理 / 上传 / tbm 已填整理名：沿用原有文案，不动 */
  if (!multi && (!t || t.tidy || auto115TaskType(t) === 'upload' || (t.tbm && t.tbmType && t.targetName)))
    return '<span class="att-name">' + escapeHtml(auto115TaskTitle(t)) + '</span>';
  var name, tags = null, multiTag = false;
  if (multi){
    var film = auto115Doc && (auto115Doc.filmTitle || auto115Doc.dvdId);
    name = film || '磁力';
    multiTag = true;   /* v530：「多」从名字文本里拆出来，单独做成标签 */
    tags = auto115MultiTags(t);
  } else {
    /* v526：115 回传真实文件名后立刻切换——整理后规范名 videoName > 离线原始名 offlineName > 入库标题；
       都拿不到才回落 magnet 清洗/哈希。真实名同样过广告清洗，标签也从真实名解析。 */
    var raw = (t && (t.videoName || t.offlineName || t.magnetTitle)) || '';
    if (!raw) raw = auto115TitleClean(t && t.magnet);
    name = auto115TitleClean(raw);
    if (!name) name = auto115OfflineTitle(t && t.magnet) || '';
    if (/^[0-9A-Za-z]{32,40}$/.test(name)) name = '磁力任务 · ' + name.slice(0, 6).toUpperCase();
    else tags = auto115TitleTags(raw);
  }
  var html = (multiTag ? '<span class="att-tag">多</span>' : '')
    + '<span class="att-name">' + escapeHtml(name || '磁力任务') + '</span>';
  if (tags){
    if (tags.s) html += '<span class="att-tag">S' + tags.s + '</span>';
    if (tags.eMin) html += '<span class="att-tag">E' + tags.eMin + '–E' + tags.eMax + '</span>';
    else if (tags.e) html += '<span class="att-tag">E' + tags.e + '</span>';
  }
  return html;
}
var auto115Doc = null;          // { filmId, filmTitle, dvdId, tasks: [] }
var auto115LibraryDoc = null;   /* tbm 磁力库文档（方案 A，v332）：filmId='tbm-library'，存工具箱磁力管理任务。
                                   与影片文档相互独立，离线下载与整理都在它名下跑，不污染任何影片文档 */
var auto115ExecDoc = null;      /* 执行绑定（v327）：正在执行的任务所属影片的文档。执行中途切到别的影片，
                                   执行器仍读写这个文档——影片身份、进度保存都不会串到别人身上 */
var auto115ProbeTimer = null;
var auto115Expanded = {};          // 已展开的任务卡 id 集合（支持多个同时展开）
var auto115TbmDetailOpen = false;  // 方案 A：是否正打开某条 tbm 任务详情页（用于进度实时刷新）
var auto115TbmDetailId = '';       // 当前打开的 tbm 任务 id
/* 进度写回时若正打开该 tbm 任务详情页，顺带刷新它（方案 A） */
function auto115TbmRefreshIfOpen(t){
  if (t && t.tbm && auto115TbmDetailOpen && auto115TbmDetailId === t.id) renderTbmTaskDetail(t.id);
}
/* tbm 磁力库文档加载（方案 A）：与影片文档同存 IndexedDB kv，加载后常驻内存，保证后台探针也能找到任务 */
function auto115EnsureLibraryDoc(){
  if (auto115LibraryDoc) return Promise.resolve(auto115LibraryDoc);
  return idbGet('kv', auto115Key('tbm-library')).then(function(v){
    auto115LibraryDoc = (v && v.tasks) ? v : { filmId: 'tbm-library', filmTitle: '磁力库', dvdId: '', originalTitle: '', year: '', type: 'library', tasks: [] };
    /* v338：磁力库多磁力旧任务是 6 步 multi 表，按「仅下载」语义清洗成 2 步（已指定整理目标的保留整理步骤） */
    var libChanged = false;
    (auto115LibraryDoc.tasks || []).forEach(function(tt){
      if (auto115NormalizeTaskSteps(tt, tt.tbmType === 'tv')) libChanged = true;
    });
    if (libChanged) auto115Save(auto115LibraryDoc);
    return auto115LibraryDoc;
  }).catch(function(){
    auto115LibraryDoc = { filmId: 'tbm-library', filmTitle: '磁力库', dvdId: '', originalTitle: '', year: '', type: 'library', tasks: [] };
    return auto115LibraryDoc;
  });
}

function auto115Key(filmId){ return AUTO115_PREFIX + filmId; }
function auto115Now(){ return Date.now(); }
function auto115Time(ts){ return Auto115Core.timeFmt(ts); }
function auto115Btih(magnet){ return Auto115Core.btih(magnet); }
function auto115IsOfflineLink(s){ return Auto115Core.isOfflineLink(s); }   /* 磁力 + ed2k 都算（115 云下载均支持） */
function auto115OfflineTitle(url){ return Auto115Core.offlineTitle(url); } /* 磁力取 btih；ed2k 取文件名 */
function auto115NewSteps(type){ return Auto115Core.newSteps(type, auto115IsTvTask()); }
/* v385：一键离线单任务链的步骤表（离线表 + 上传两步），与普通任务共用同一批步骤函数 */
function auto115NewStepsChained(type){ return Auto115Core.newStepsChained(type, auto115IsTvTask()); }
/* 一键离线链是否已进入「上传后段」：dir 之前的离线步骤全部跑完（ok/skip），且 upload 还没成功。
   用于重试定位——上传失败后点重试直接从「准备文件夹」续跑，不再把离线整理重做一遍。 */
function auto115ChainedUploadPhase(t){
  if (!t || !t.autoUpload) return false;
  var steps = t.steps || [], seenDir = false, okBefore = true;
  for (var i = 0; i < steps.length; i++){
    var s = steps[i];
    if (s.key === 'dir'){ seenDir = true; break; }
    if (s.state !== 'ok' && s.state !== 'skip') okBefore = false;
  }
  if (!seenDir || !okBefore) return false;
  var up = Auto115Core.peekStep(t, 'upload');
  return !(up && up.state === 'ok');
}
/* 存量任务步骤清洗（v338）：多磁力任务按自己的步骤表过滤 + 重排。
   背景：旧版 status() 用 getStep 高频读步骤，会把表里没有的 key 以 idle 幽灵形式
   append 进 t.steps（剧集多磁力任务被补出 mkdir2/move2 两个永远空转的节点）。
   返回 true 表示有清洗（调用方负责保存）。 */
function auto115NormalizeTaskSteps(tt, isTv){
  if (!tt || !tt.steps || !tt.steps.length) return false;
  if (!Auto115Core.isMultiMagnet(tt)) return false;
  var table;
  if (tt.tbm){
    /* 磁力库多磁力：仅下载（2 步）；已指定整理目标（tbmType）则保留其整理步骤 */
    table = (!tt.tbmType) ? null : (tt.tbmType === 'tv' ? Auto115Core.STEPS_TV : Auto115Core.STEP_DEFS);
  } else {
    table = isTv ? Auto115Core.STEPS_TV : Auto115Core.STEPS_MULTI;
  }
  if (!table){
    var keep = {};
    Auto115Core.STEPS_TBM.forEach(function(s){ keep[s.key] = 1; });
    var out0 = tt.steps.filter(function(s){ return keep[s.key]; });
    if (out0.length === tt.steps.length) return false;
    tt.steps = out0; return true;
  }
  var order = {};
  table.forEach(function(s, i){ order[s.key] = i; });
  var out = tt.steps.filter(function(s){ return order[s.key] != null; });
  out.sort(function(a, b){ return order[a.key] - order[b.key]; });
  if (out.length === tt.steps.length && out.every(function(s, i){ return s === tt.steps[i]; })) return false;
  tt.steps = out; return true;
}
function auto115Size(n){ return Auto115Core.sizeFmt(n); }
function auto115ErrText(d, res, fallback){ return Auto115Core.errText(d, res, fallback); }
/* 文档（每部影片一份，存 IndexedDB kv） */
function auto115EnsureDoc(){
  var film = currentDetailFilm;
  if (!film) return Promise.reject(new Error('未打开影片'));
  var d = film.data || {};
  // 剧集判定：影片自身持久数据优先；state.tmdbMediaType 是搜索框全局状态（残留上一次浏览的值），
  // 只在影片数据完全没标类型时兜底——否则电影/番号影片会被「上次看过的剧集」残留误判成 TV（v344）
  // v401：番号影片（有 dvdId）强制按影片处理——番号绝不是剧集；否则 AV 详情页提交的整理任务
  // 会在「影片数据没标类型 + 搜索框残留 tv」时被误判成剧集，整条走进剧集流水线（MIAB-500C 实锤踩中）
  var dvdId = (d.dvdId || d.content_id || '').toString().trim();
  var isTv;
  if (dvdId) isTv = false;
  else if (d.tmdbMediaType === 'tv' || d.media_type === 'tv') isTv = true;
  else if (d.tmdbMediaType === 'movie' || d.media_type === 'movie') isTv = false;
  else isTv = (state.tmdbMediaType === 'tv');
  // 番号只认显式字段；不再用 originaltitle 做兜底：否则像 "Madrid, 1987" 这种带年份的英文名会被误判为番号，导致普通影片被收进文件夹。
  var year = (d.year || (d.premiered || '').slice(0, 4) || '').toString().trim();
  /* v348：合集 ID——新数据存 data.collectionId；旧数据/直连 TMDB 响应兜底 belongs_to_collection */
  var collId = d.collectionId || ((d.belongs_to_collection && d.belongs_to_collection.id) ? String(d.belongs_to_collection.id) : '');
  /* v327：这部片已有执行绑定文档（正在跑/跑过）→ 直接复用同一对象，保证执行器手里的任务引用
     不被「新建文档 + 库合并」换成反序列化副本（换了引用，进度就会写到孤儿对象上） */
  if (auto115ExecDoc && auto115ExecDoc.filmId === film.id && auto115Doc !== auto115ExecDoc) auto115Doc = auto115ExecDoc;
  if (!auto115Doc){
    auto115Doc = { filmId: film.id, filmTitle: d.title || '', dvdId: dvdId, originalTitle: d.originaltitle || '', year: year, type: isTv ? 'tv' : 'movie', collectionId: collId, tmdbId: (d.tmdbId || '').toString(), tasks: [] };
  } else {
    // 内存里已有 doc 也要更新：影片可能被重新识别为剧集/单影片，或 title/year 有变化
    auto115Doc.filmId = film.id;
    auto115Doc.filmTitle = d.title || auto115Doc.filmTitle || '';
    auto115Doc.dvdId = dvdId || auto115Doc.dvdId || '';
    auto115Doc.originalTitle = d.originaltitle || '';
    auto115Doc.year = year || auto115Doc.year || '';
    auto115Doc.type = isTv ? 'tv' : 'movie';   /* v344：判定已按影片数据优先，直接覆盖（清掉历史误判落库的 'tv' 脏值） */
    auto115Doc.collectionId = collId;   /* v347：以影片当前数据为准（换识别目标后旧合集 ID 不残留） */
    auto115Doc.tmdbId = (d.tmdbId || auto115Doc.tmdbId || '').toString();   /* v349：供合集 ID 自愈查询 */
  }
  return idbGet('kv', auto115Key(film.id)).then(function(v){
    var needSave = false;
    if (v && v.tasks){
      // 上传任务独立，不应包含 offline 专用步骤（如 wait），加载时清理旧数据/异常步骤
      var uploadKeys = {};
      for (var k = 0; k < AUTO115_STEPS_UPLOAD.length; k++) uploadKeys[AUTO115_STEPS_UPLOAD[k].key] = 1;
      for (var i = 0; i < v.tasks.length; i++){
        var tt = v.tasks[i];
        if (tt.type === 'upload' && tt.steps){
          tt.steps = tt.steps.filter(function(s){ return uploadKeys[s.key]; });
        }
        // 旧流程（v1：建新文件夹/移动/删文件夹）任务整体重置——旧 offlineDirCid 语义已废弃且可能指向云下载根目录，绝不能沿用
        if (tt.fv !== AUTO115_FLOW_VERSION){
          tt.fv = AUTO115_FLOW_VERSION;
          tt.steps = Auto115Core.isMultiMagnet(tt) ? Auto115Core.newSteps('multi', isTv) : auto115NewSteps();
          delete tt.offlineDirCid; delete tt.offlineDirName;
          delete tt.videoFid; delete tt.videoName; delete tt.videoSize; delete tt.noFolder;
          tt.aborted = false;
        }
        // v346：单条磁力被误建成多磁力任务（v336 起影片页添加一律 multi）→ 未启动的迁移回单磁力形态，
        // 让单影片流程接管（普通电影平铺云下载，不再无条件建夹）；已开跑的保持原样不动
        if (tt.magnets && tt.magnets.length === 1 && tt.steps){
          var mAllIdle = tt.steps.every(function(s){ return !s.state || s.state === 'idle'; });
          if (mAllIdle){
            tt.magnet = tt.magnets[0].magnet;
            tt.magnetTitle = tt.magnets[0].title || tt.magnets[0].offlineName || '';
            delete tt.magnets; delete tt.multi;
            tt.steps = Auto115Core.newSteps('', isTv);
            needSave = true;
          }
        }
        // v338：多磁力任务按自己的步骤表清洗幽灵步骤 + 重排（旧 status() 的 getStep 补步 bug 遗留）
        if (auto115NormalizeTaskSteps(tt, isTv)) needSave = true;
      }
      // 合并持久化任务；同时用当前影片信息刷新 type/title/year（避免旧缓存 doc 把剧集当单影片）
      // ⚠️ 不能直接 auto115Doc.tasks = v.tasks：那会把内存里刚创建/正在跑的任务对象换成从数据库反序列化出来的副本，
      // 执行器手里还是旧引用 → 请求照发（115 里确实存进去了），但进度写到了「孤儿对象」上，界面永远显示「待提交」。
      auto115Doc.tasks = auto115MergeTasks(auto115Doc.tasks || [], v.tasks || []);
      auto115Doc.filmTitle = d.title || v.filmTitle || auto115Doc.filmTitle || '';
      // 以当前影片数据为准；旧缓存里的错误番号不再保留，避免普通影片被误判为 AV
      auto115Doc.dvdId = dvdId || '';
      auto115Doc.originalTitle = d.originaltitle || v.originalTitle || '';
      auto115Doc.year = year || v.year || auto115Doc.year || '';
      auto115Doc.type = isTv ? 'tv' : 'movie';   /* v344：同上，覆盖持久层里的历史误判值 */
    }
    if (needSave) auto115Save(auto115Doc);   // v338 步骤清洗落库（下次打开不再重复清洗）
    auto115RefreshDerived();
    return auto115Doc;
  }).catch(function(){ auto115RefreshDerived(); return auto115Doc; });
}
/* 派生状态：doc 只有 tasks 会持久化（重开页面其余字段会丢），所以「是否已上传 NFO」
   「平铺在云下载里的视频是哪个」每次都从任务历史重算，任务列表最新在前。 */
function auto115RefreshDerived(){
  if (!auto115Doc) return;
  var ts = auto115Doc.tasks || [];
  auto115Doc.nfoUploaded = 0;
  auto115Doc.flatVideoFid = '';
  auto115Doc.flatVideoName = '';
  var flatAt = 0;
  for (var i = 0; i < ts.length; i++){
    var t = ts[i];
    if (!t) continue;
    if (!auto115Doc.nfoUploaded && auto115TaskType(t) === 'upload' && auto115GetStep(t, 'upload').state === 'ok'){
      auto115Doc.nfoUploaded = t.updatedAt || t.createdAt || 1;
    }
    if (t.flatVideoFid && (t.createdAt || 0) >= flatAt){
      flatAt = t.createdAt || 0;
      auto115Doc.flatVideoFid = String(t.flatVideoFid);
      auto115Doc.flatVideoName = t.flatVideoName || '';
    }
  }
}
/* 单影片存放形态：AV / 已传 NFO → 文件夹；其余普通影片 → 平铺云下载根目录（纯逻辑在 Auto115Core.movieLayout） */
function auto115MovieLayout(doc){ return Auto115Core.movieLayout(doc || auto115Doc || {}); }
/* 合并任务列表：单点实现在 Auto115Core.mergeTasks（内存任务保持原引用，只补库里有、内存没有的）。 */
function auto115MergeTasks(memTasks, savedTasks){ return Auto115Core.mergeTasks(memTasks, savedTasks); }
function auto115Save(doc){
  var d = doc || auto115Doc;
  if (!d) return Promise.resolve();
  return idbPut('kv', auto115Key(d.filmId), d).catch(function(){});
}
function auto115Task(id){
  var ts = (auto115Doc && auto115Doc.tasks) || [];
  for (var i = 0; i < ts.length; i++) if (ts[i].id === id) return ts[i];
  /* 当前文档里没有 → 再找执行绑定文档（跑到一半切了影片时，任务在执行文档里） */
  if (auto115ExecDoc && auto115ExecDoc !== auto115Doc){
    ts = auto115ExecDoc.tasks || [];
    for (var j = 0; j < ts.length; j++) if (ts[j].id === id) return ts[j];
  }
  /* 再找 tbm 磁力库文档（方案 A 任务） */
  if (auto115LibraryDoc){
    ts = auto115LibraryDoc.tasks || [];
    for (var k = 0; k < ts.length; k++) if (ts[k].id === id) return ts[k];
  }
  return null;
}
/* 任务归属的文档：优先引用比对（任务对象只会在一个文档的 tasks 数组里）；
   引用失联（被反序列化副本替换）时由 auto115Run 按 filmId 归位。tbm 任务一律归属磁力库文档。 */
function auto115DocOf(t){
  if (!t) return auto115Doc;
  if (t.tbm) return auto115LibraryDoc;   /* 方案 A：tbm 任务存磁力库文档，不污染影片文档 */
  if (auto115ExecDoc && (auto115ExecDoc.tasks || []).indexOf(t) >= 0) return auto115ExecDoc;
  if (auto115Doc && (auto115Doc.tasks || []).indexOf(t) >= 0) return auto115Doc;
  return null;
}
/* v538：任务自带影片身份快照——创建任务时随任务一起持久化，改名/整理不再依赖全局「当前影片」。
   多部影片各加一条并发下载时，先完成的任务按 filmId 找不到归属文档会兜底抓当前影片（串名根因）；
   快照跟着任务走，互不干扰。老任务没有此字段，行为与原来完全一致。 */
function auto115FilmSnapOf(doc){
  doc = doc || auto115Doc || {};
  return {
    filmId: doc.filmId || '', filmTitle: doc.filmTitle || '', dvdId: doc.dvdId || '',
    originalTitle: doc.originalTitle || '', year: doc.year || '',
    type: doc.type || 'movie', collectionId: doc.collectionId || '',
    tmdbId: doc.tmdbId || '', nfoUploaded: doc.nfoUploaded || 0
  };
}
/* 执行器读影片身份：按任务实时解析归属文档（引用比对 → filmId 比对 → 任务自带快照）。
   不用全局「执行绑定」判断身份——绑定文档在探测等待期不会解除，会劫持别的影片的身份读取。
   tbm 任务：合成虚拟文档，身份（标题/剧集属性）取自任务自身 targetName，不依赖影片详情页。 */
function auto115TaskDoc(t){
  if (t && t.tbm){
    return {
      filmId: 'tbm-library',
      filmTitle: t.targetName || t.magnetTitle || '',
      dvdId: '', originalTitle: '', year: '',
      type: t.tbmType === 'tv' ? 'tv' : 'movie',
      nfoUploaded: 0,
      tasks: (auto115LibraryDoc && auto115LibraryDoc.tasks) || []
    };
  }
  var d = auto115DocOf(t);
  if (d) return d;
  if (t && t.filmId){
    if (auto115ExecDoc && auto115ExecDoc.filmId === t.filmId) return auto115ExecDoc;
    if (auto115Doc && auto115Doc.filmId === t.filmId) return auto115Doc;
  }
  /* v538：归属文档已被切走/反序列化替换 → 用任务自带快照合成身份，绝不兜底当前影片
     （并发时当前影片是最后打开的那部，兜底会把先完成的任务改成它的片名） */
  if (t && t.filmSnap){
    var s = t.filmSnap;
    return {
      filmId: s.filmId || t.filmId || '', filmTitle: s.filmTitle || '', dvdId: s.dvdId || '',
      originalTitle: s.originalTitle || '', year: s.year || '', type: s.type || 'movie',
      collectionId: s.collectionId || '', tmdbId: s.tmdbId || '', nfoUploaded: s.nfoUploaded || 0,
      tasks: (auto115Doc && auto115Doc.tasks) || []
    };
  }
  return auto115Doc;
}
function auto115GetStep(t, key){ return Auto115Core.getStep(t, key); }
function auto115Set(t, key, state, msg){
  var s = auto115GetStep(t, key);
  s.state = state; s.msg = msg || '';
  if (state !== 'idle' && state !== 'running') s.at = auto115Now();
  else if (!s.at) s.at = auto115Now();
  if (t && t.id) delete auto115ViewStep[t.id];   /* v522：进度推进 → 说明语回到当前节点 */
  renderAuto115(); auto115Save(auto115DocOf(t) || auto115Doc);   /* 进度写回任务归属的文档（防串到别的影片） */
  auto115TbmRefreshIfOpen(t);
  return s;
}
/* v522 拆步说明语：改名步「已改名为：完整名」/ 多个视频「已改名为：完整名等名称」；
   移动步在改名链内一起标完成（物理上改名+移动同一个 ExecPlan，展示上拆成两步）。peekStep 只读——
   存量任务步骤表没有 place，跳过不补建幽灵节点。 */
function auto115RenameMsg(name, videoCount){
  return '已改名为：' + (name || '') + ((videoCount || 1) > 1 ? '等名称' : '');
}
function auto115PlaceDone(t, msg){
  var s = Auto115Core.peekStep(t, 'place');
  if (s && s.state === 'idle') auto115Set(t, 'place', 'ok', msg || '文件已就位');
}
/* ===== v417 绑定文件夹：自动化页右上角链环 → 逐层选 115 目录 → 绑定存影片数据（bindCid/bindName），
   整理流水线全部成功后（auto115Finish 收口）自动把成果投递到绑定夹；解绑即回到云下载老逻辑 ===== */
var bindPick = { stack: [], items: [] };   // stack: [{cid,name}]，从 115 根（cid 0）逐层进入
function bindDirOpen(){
  if (!auto115Doc || !auto115Doc.filmId || auto115Doc.filmId === 'tbm-library'){ showToast('当前没有绑定中的影片', 'error'); return; }
  bindPick.stack = [];
  openSheet('bindDirSheet');
  bindDirLoad(0);
}
function bindDirCurCid(){ return bindPick.stack.length ? bindPick.stack[bindPick.stack.length - 1].cid : 0; }
function bindDirLoad(cid){
  var listEl = document.getElementById('bindDirList');
  document.getElementById('bindDirPath').textContent = bindPick.stack.length
    ? bindPick.stack.map(function(s){ return s.name; }).join(' / ') : '选择文件夹';
  if (listEl) listEl.innerHTML = '<div class="tmdb-msg">正在读取文件夹…</div>';
  bindPick.items = [];
  auto115ListDir(cid).then(function(list){
    var dirs = (list || []).filter(function(it){ return it && !it.fid && (it.n || it.name); });
    bindPick.items = dirs;
    if (!dirs.length) listEl.innerHTML = '<div class="tmdb-msg">这个文件夹里没有子文件夹</div>';
    else {
      var html = '';
      dirs.forEach(function(it){
        html += '<button type="button" class="bind-dir-row" data-cid="' + escapeAttr(String(it.cid || '')) + '" data-name="' + escapeAttr(it.n || it.name || '') + '" onclick="bindDirInto(this.dataset.cid, this.dataset.name)">'
          + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.1a2 2 0 0 1 1.5.7l1.3 1.5H18a2.5 2.5 0 0 1 2.5 2.5v6.8A2.5 2.5 0 0 1 18 19H5.5A2.5 2.5 0 0 1 3 16.5Z"/></svg>'
          + '<span>' + escapeHtml(it.n || it.name || '') + '</span></button>';
      });
      listEl.innerHTML = html;
    }
    bindDirSyncBtns(cid);
  }).catch(function(e){
    listEl.innerHTML = '<div class="tmdb-msg">' + escapeHtml((e && e.message) || '读取失败') + '</div>';
  });
}
function bindDirSyncBtns(cid){
  loadFilm(auto115Doc.filmId).then(function(film){
    var d = (film && film.data) || {};
    var ub = document.getElementById('bindUnbindBtn');
    var cb = document.getElementById('bindConfirmBtn');
    if (ub) ub.style.display = d.bindCid ? '' : 'none';
    if (cb){
      var atBound = d.bindCid && String(d.bindCid) === String(cid);
      var curName = bindPick.stack.length ? bindPick.stack[bindPick.stack.length - 1].name : '';
      cb.textContent = (cid === 0) ? '请先进入要绑定的文件夹' : (atBound ? '当前已是绑定文件夹' : ('绑定「' + curName + '」'));
      cb.disabled = (cid === 0) || !!atBound;
      cb.style.opacity = cb.disabled ? '.45' : '';
    }
  }).catch(function(){});
}
function bindDirInto(cid, name){
  if (!cid) return;
  bindPick.stack.push({ cid: String(cid), name: name });
  bindDirLoad(cid);
}
function bindDirUp(){
  if (!bindPick.stack.length) return;
  bindPick.stack.pop();
  bindDirLoad(bindDirCurCid());
}
function bindDirConfirm(){
  var cid = bindDirCurCid();
  if (!cid){ showToast('请先进入要绑定的文件夹', 'error'); return; }
  var name = bindPick.stack.length ? bindPick.stack[bindPick.stack.length - 1].name : '';
  loadFilm(auto115Doc.filmId).then(function(film){
    if (!film) return showToast('未找到影片', 'error');
    film.data = film.data || {};
    film.data.bindCid = String(cid);
    film.data.bindName = name;
    return saveFilm(film).then(function(){
      closeAllSheets();
      auto115RefreshBindBtn();
      showToast('已绑定，整理完成后移入「' + name + '」', 'success');
    });
  }).catch(function(e){ showToast((e && e.message) || '绑定失败', 'error'); });
}
function bindDirUnbind(){
  loadFilm(auto115Doc.filmId).then(function(film){
    if (!film) return;
    film.data = film.data || {};
    delete film.data.bindCid;
    delete film.data.bindName;
    return saveFilm(film).then(function(){
      auto115RefreshBindBtn();
      showToast('已解绑，整理结果仍放云下载', 'success');
      bindDirLoad(bindDirCurCid());
    });
  }).catch(function(e){ showToast((e && e.message) || '解绑失败', 'error'); });
}
/* topbar 链环图标态：已绑定 → 高亮 */
function auto115RefreshBindBtn(){
  var btn = document.getElementById('autoBindBtn');
  if (!btn){ return; }
  if (!auto115Doc || !auto115Doc.filmId || auto115Doc.filmId === 'tbm-library'){ btn.classList.remove('on'); return; }
  loadFilm(auto115Doc.filmId).then(function(film){
    var d = (film && film.data) || {};
    btn.classList[d.bindCid ? 'add' : 'remove']('on');
  }).catch(function(){});
}
/* ===== v417 绑定投递：任务全部成功（ab-ok）后，把成果搬到该影片绑定的 115 文件夹 =====
   电影：整个影片夹移入绑定夹；剧集：绑定夹下有与剧集名完全相同的子夹 → 只把根夹里的内容
   （文件+季子夹）并进去并删空根夹（不套娃），没有 → 整夹移入；平铺视频（无夹）→ 文件直接移入。
   搬完更新 t.finalDirCid 指向绑定夹内的最终位置，「上传元数据」自动跟进。失败不阻塞完成。 */
function auto115BindDeliver(t){
  var doc = auto115DocOf(t) || auto115Doc;
  if (!doc || !doc.filmId || doc.filmId === 'tbm-library') return Promise.resolve();
  return loadFilm(doc.filmId).then(function(film){
    var d = (film && film.data) || {};
    var bindCid = d.bindCid;
    if (!bindCid) return;
    /* v521：成果夹兜底顺序 finalDirCid → tvRootCid → 非默认目录的 offlineDirCid。
       旧版只在部分分支写 finalDirCid，文件夹名已符合/改名成功时漏写，导致投递静默跳过。 */
    var rootCid = t.finalDirCid ? String(t.finalDirCid)
      : (t.tvRootCid ? String(t.tvRootCid)
      : ((t.offlineDirCid && String(t.offlineDirCid) !== String(C115_DEFAULT_DIR_CID)) ? String(t.offlineDirCid) : ''));
    /* 平铺（视频在云下载根，没有夹）→ 文件直接移入绑定夹 */
    if (!rootCid || rootCid === String(C115_DEFAULT_DIR_CID)){
      var fids = (t.keepFids && t.keepFids.length) ? t.keepFids.slice() : (t.videoFid ? [String(t.videoFid)] : []);
      if (!fids.length){
        console.warn('[115绑定投递] 已绑定但未定位到成果文件夹或散装视频，跳过投递', t && t.id);
        showToast('已绑定，但没找到可投递的成果，结果留在云下载', 'info');
        return;
      }
      return auto115MoveFids(bindCid, fids).then(function(r){
        if (r.ok) showToast('已移入绑定文件夹「' + (d.bindName || '') + '」', 'success');
      });
    }
    if (String(rootCid) === String(bindCid)) return;   /* 已在绑定夹（如重跑），不重复搬 */
    if (auto115TaskIsTv(t)){
      var rootName = t.finalDirName || t.offlineDirName || '';
      return auto115ListDir(bindCid).then(function(list){
        var sameCid = '';
        for (var i = 0; i < (list || []).length; i++){
          var it = list[i];
          if (it && !it.fid && (it.n || it.name) === rootName){ sameCid = String(it.cid || ''); break; }
        }
        if (sameCid){
          /* v521：同名夹其实就是成果夹本身（重跑/已在绑定夹内）→ 不搬自己、不删自己 */
          if (String(sameCid) === String(rootCid)){
            t.finalDirCid = rootCid; t.finalDirName = rootName;
            showToast('剧集已在绑定文件夹「' + rootName + '」内', 'success');
            return;
          }
          /* 同名夹已存在 → 只搬根夹里的内容，不搬根夹本身（避免 剧名/剧名 套娃） */
          return auto115ListDir(rootCid).then(function(items){
            var fids = (items || []).filter(function(x){ return x && (x.fid || x.cid); })
              .map(function(x){ return String(x.fid || x.cid); });
            if (!fids.length) return bindDelRootDel(rootCid, C115_DEFAULT_DIR_CID);
            return auto115MoveFids(sameCid, fids).then(function(r){
              if (!r.ok) throw new Error(r.err || '移动失败');
              return bindDelRootDel(rootCid, C115_DEFAULT_DIR_CID);
            });
          }).then(function(){
            t.finalDirCid = sameCid;
            showToast('剧集已并入绑定文件夹「' + rootName + '」', 'success');
          });
        }
        return auto115MoveFids(bindCid, [rootCid]).then(function(r){
          if (!r.ok) throw new Error(r.err || '移动失败');
          showToast('剧集已移入绑定文件夹「' + (d.bindName || '') + '」', 'success');
        });
      });
    }
    /* 电影：整个影片夹移入绑定夹 */
    return auto115MoveFids(bindCid, [rootCid]).then(function(r){
      if (!r.ok) throw new Error(r.err || '移动失败');
      showToast('影片已移入绑定文件夹「' + (d.bindName || '') + '」', 'success');
    });
  }).catch(function(e){
    showToast('投递到绑定文件夹失败：' + ((e && e.message) || '网络错误') + '，成果留在云下载', 'info');
  });
}
function bindDelRootDel(cid, pid){
  return auto115Post('https://webapi.115.com/rb/delete', 'fid=' + encodeURIComponent(cid) + '&pid=' + encodeURIComponent(pid))
    .catch(function(){});
}

function auto115Finish(t){
  /* v417 绑定投递：全部步骤成功且不是上传任务 → 先搬成果到绑定夹（更新 finalDirCid），再走原收口
     （autoUpload 续跑在投递之后，元数据跟着进绑定夹）。失败/中止/重跑已投递过 → 直接收口。 */
  if (t && !t.bindDelivered && !t.aborted && auto115TaskType(t) !== 'upload' && auto115Status(t).cls === 'ab-ok'){
    t.bindDelivered = true;
    auto115BindDeliver(t).then(function(){ auto115FinishAfter(t); }, function(){ auto115FinishAfter(t); });
    return;
  }
  auto115FinishAfter(t);
}
function auto115FinishAfter(t){
  t.updatedAt = auto115Now();
  renderAuto115();
  auto115Save(auto115DocOf(t) || auto115Doc);
  updateAutoBadge();
  /* v385：一键离线单任务链——离线段整条成功（ab-ok）后，**同一条任务**接着跑上传两步
     （复用 auto115StepUploadDir/Files，不另建任务）。放在 AdvanceQueue 之前：此刻执行锁仍在
     本任务手上，上传节点直接续跑，不会像另建任务那样需要重新抢锁/重绑文档。
     失败/风控中止一律不续（半成品元数据别进 115），留给用户自己点「上传」。 */
  if (t && t.autoUpload && !t.autoUploadRan && auto115TaskType(t) !== 'upload' && auto115Status(t).cls === 'ab-ok'){
    var upS = Auto115Core.peekStep(t, 'upload');
    if (upS && upS.state === 'idle'){
      t.autoUploadRan = true;
      auto115TbmRefreshIfOpen(t);
      auto115DispatchStep(t, 'dir');
      return;
    }
  }
  auto115AdvanceQueue(t); auto115TbmRefreshIfOpen(t); if (auto115ExecDocIdle()) auto115ExecDoc = null;
}
/* 执行绑定文档里还有在跑/排队的任务吗？都没有就解除绑定，避免旧文档被后台续跑 */
function auto115ExecDocIdle(){
  if (!auto115ExecDoc) return true;
  var ts = auto115ExecDoc.tasks || [];
  for (var i = 0; i < ts.length; i++){
    var x = ts[i];
    if (!x || x.aborted) continue;
    if (x.queued || auto115IsActive(x)) return false;
  }
  return true;
}

/* —— 大状态合成（纯逻辑在 Auto115Core.status，isTv 由当前影片详情判定） —— */
function auto115StepLabel(key){ return Auto115Core.stepLabel(key); }
function auto115Status(t, doc){ return Auto115Core.status(t, auto115TaskIsTv(t)); }
/* 任务是否真的在跑：只要有任一步骤处于 running 就算活跃（waiting/ok/idle/skip 都不算） */
function auto115IsActive(t){ return Auto115Core.isActive(t); }
/* —— 页面渲染 —— */
function openAuto115Page(){
  return auto115EnsureDoc().then(function(){
    switchPage('auto');
    renderAuto115();
    auto115Resume();
  }).catch(function(e){ showToast((e && e.message) || '打开自动化失败', 'error'); });
}
function auto115Back(){
  /* 后台继续跑：离开自动化页面不停探测/任务，只刷新界面（探测定时器自然随任务结束终止） */
  switchPage('detail');
}
function auto115Toggle(id){ if (auto115Expanded[id]) delete auto115Expanded[id]; else auto115Expanded[id] = true; renderAuto115(); }
/* 详情页自动化图标状态点：红=有报错任务 > 黄=有未完成任务（进行中/等待/排队/待提交）> 绿=全部已完成 */
function updateAutoBadge(){
  var el = document.getElementById('autoBadge');
  if (!el) return;
  var cls = '';
  if (auto115Doc && (auto115Doc.tasks || []).length){
    var ts = auto115Doc.tasks, hasFail = false, hasActive = false, allDone = true;
    for (var i = 0; i < ts.length; i++){
      var c = auto115Status(ts[i]).cls;
      if (c === 'ab-fail') hasFail = true;
      if (c === 'ab-run' || c === 'ab-wait' || c === 'ab-idle') hasActive = true;
      if (c !== 'ab-ok') allDone = false;
    }
    if (hasFail) cls = 'auto-badge-red';
    else if (hasActive) cls = 'auto-badge-run';
    else if (allDone) cls = 'auto-badge-ok';
  }
  el.textContent = '';
  el.className = cls ? ('auto-badge ' + cls) : 'auto-badge';
  el.style.display = cls ? '' : 'none';
}
/* v522：横向步骤条——「临时查看」的步骤（点已执行节点切换；进度推进/刷新自动回到当前）。
   idle 灰节点不可点；auto115Set 每次进度写回即清掉临时查看，天然实现「推进回到当前」。 */
var auto115ViewStep = {};
function auto115PickStep(tid, key){
  auto115ViewStep[tid] = key;
  renderAuto115();
}
/* 当前节点：最后一个「已发生」的步骤（正在跑的排在后面，天然被选中）；未开跑返回第一步 */
function auto115CurStep(t){
  var steps = Auto115Core.visibleSteps(t);
  if (!steps.length) return null;
  var cur = steps[0];
  for (var i = 0; i < steps.length; i++){ if (steps[i].state && steps[i].state !== 'idle') cur = steps[i]; }
  return cur;
}
function auto115StepOps(t, s){
  var ops = '';
  if (s.state === 'fail') ops = '<button class="as-op-retry" onclick="auto115RetryStep(\'' + t.id + '\',\'' + s.key + '\')">重试</button>';
  /* v334：卡住的步骤（running 但本会话无定时器驱动，如离线中途退出后重开）也允许手动重试 */
  if (s.state === 'running' && s.key !== 'wait') ops = '<button class="as-op-retry" onclick="auto115RetryStep(\'' + t.id + '\',\'' + s.key + '\',true)">重试</button>';
  if (s.key === 'wait' && s.state === 'waiting'){
    ops = '<button class="as-op-retry" onclick="auto115ContinueProbe(\'' + t.id + '\')">继续探测</button>'
        + '<button class="as-op-ghost" onclick="auto115RetryStep(\'' + t.id + '\',\'submit\')">重新提交</button>';
  }
  if (s.key === 'wait' && s.state === 'running') ops = '<button class="as-op-ghost" onclick="auto115Abort(\'' + t.id + '\')">中止</button>';
  return ops;
}
function auto115StepHtml(t, s){
  if (s.state === 'idle') return '';                        /* v523：未开始的步骤连圆点都不显示 */
  var dot = (s.state === 'ok') ? '✓' : (s.state === 'fail') ? '!' : (s.state === 'skip') ? '–' : '';
  var note = auto115NoteStep(t);
  var viewed = note && note.key === s.key;                  /* 当前圆点 / 点到的圆点 */
  return '<div class="auto-step pickable' + (viewed ? ' viewed' : '') + '"'
    + ' onclick="auto115PickStep(\'' + t.id + '\',\'' + s.key + '\')">'
    + '<div class="as-dot ' + s.state + '">' + dot + '</div>'
    + '</div>';
}
/* v522：说明语只显示一条——默认当前节点，点了已执行节点则临时显示那一步。
   步骤推进靠 auto115Set 清 view；刷新页面内存清空自然回到当前。 */
function auto115NoteStep(t){
  var cur = auto115CurStep(t);
  var v = auto115ViewStep[t.id];
  if (v){
    var hit = null, all = t.steps || [];
    for (var i = 0; i < all.length; i++) if (all[i].key === v){ hit = all[i]; break; }
    if (hit && hit.state && hit.state !== 'idle') return hit;   /* 只回看已发生步骤 */
  }
  return cur;
}
function auto115TaskHtml(t){
  var st = auto115Status(t);
  var expanded = !!auto115Expanded[t.id];
  var html = '<div class="auto-task' + (expanded ? ' expanded' : '') + '">'
    + '<div class="auto-task-head" onclick="auto115Toggle(\'' + t.id + '\')">'
    + '<div class="auto-task-title">' + auto115TaskTitleHtml(t) + '</div>'
    + '<span class="auto-task-badge ' + st.cls + '">' + escapeHtml(st.text) + '</span>'
    /* 还没跑起来时，标题栏直接给「开始」按钮（不展开也能点），卡住时可手动点火 */
    + (st.cls === 'ab-idle'
        ? '<button type="button" class="auto-task-start" onclick="event.stopPropagation();auto115ForceStart(\'' + t.id + '\')">开始</button>'
        : '')
    + '<svg class="auto-task-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>'
    + '</div>';
  var noteStep = auto115NoteStep(t);
  var noteMsg = noteStep ? String(noteStep.msg || '').replace(/\s+/g, ' ').trim() : '';
  var noteLabel = noteStep ? auto115StepLabel(noteStep.key) : '';   /* v523：步骤名跟着说明语走 */
  /* v524：收起态只留标题 + 最后走到的步骤名，说明语只在展开态显示 */
  if (!expanded){
    var curStep = auto115CurStep(t);
    var curLabel = curStep ? auto115StepLabel(curStep.key) : '';
    if (curLabel) html += '<div class="auto-task-line">' + escapeHtml(curLabel) + '</div>';
  }
  if (expanded){
    /* 动态步骤（期三第 1 刀）：按实际进度裁剪 + tidy/upload 过滤，全部收口到 core.visibleSteps */
    var renderSteps = Auto115Core.visibleSteps(t);
    var startOp = (st.cls === 'ab-idle')
      ? '<button type="button" class="op-start" onclick="auto115ForceStart(\'' + t.id + '\')">开始</button>' : '';
    html += '<div class="auto-steps">' + renderSteps.map(function(s){ return auto115StepHtml(t, s); }).join('') + '</div>';
    /* 横向步骤条下只留一条说明语 + 该节点的操作按钮 */
    if (noteMsg || (noteStep && auto115StepOps(t, noteStep))){
      html += '<div class="auto-task-line">'
        + (noteLabel ? '<span class="as-note-label">' + escapeHtml(noteLabel) + '</span>' : '')
        + (noteMsg ? '<span class="as-note-txt">' + escapeHtml(noteMsg) + '</span>' : '')
        + (noteStep ? '<span class="as-note-ops">' + auto115StepOps(t, noteStep) + '</span>' : '')
        + '</div>';
    }
    html += '<div class="auto-task-ops">'
      + startOp
      + '<button type="button" onclick="auto115RetryTask(\'' + t.id + '\')">' + (st.cls === 'ab-ok' ? '重跑' : '重试') + '</button>'
      + '<button type="button" onclick="auto115RemoveTask(\'' + t.id + '\')">删除</button>'
      + '</div>';
  }
  return html + '</div>';
}
function renderAuto115(){
  var listEl = document.getElementById('autoTaskList');
  var emptyEl = document.getElementById('autoEmpty');
  var titleEl = document.getElementById('autoFilmTitle');
  if (!listEl || !auto115Doc) return;
  if (titleEl) titleEl.textContent = (auto115Doc.type === 'tv' ? '剧集：' : '目标：') + (auto115Doc.dvdId || auto115Doc.filmTitle || '未命名');
  var topT = document.getElementById('autoTopTitle');
  if (topT) topT.textContent = (auto115Doc.type === 'tv') ? '自动化 · TV' : '自动化';
  var tasks = auto115Doc.tasks || [];
  if (emptyEl) emptyEl.style.display = tasks.length ? 'none' : '';
  var html = '';
  if (!state.c115Cookie) html += '<div class="auto-login-tip">还没登录 115，去「设置 → 115 配置」登录后回来点「重试」</div>';
  listEl.innerHTML = html + tasks.map(auto115TaskHtml).join('');
  var clearBtn = document.getElementById('autoClearBtn');
  if (clearBtn) clearBtn.style.display = tasks.some(function(t){ return auto115Status(t).cls === 'ab-ok'; }) ? '' : 'none';
  var uploadBtn = document.getElementById('autoUploadBtn');
  if (uploadBtn) uploadBtn.style.display = tasks.some(function(t){ return auto115TaskType(t) === 'upload'; }) ? 'none' : '';
  auto115SyncFabDefault(tasks.length > 0);   // v387：按钮组默认开合（没任务展开 / 有任务收起）
  auto115RefreshBindBtn();                   // v417：右上角链环图标绑定态
  updateAutoBadge();
}
/* —— 自动化页右下角功能按钮组（v387）——
   默认只露一个开合图标；点开才展开「上传元数据 / 文件整理 / 磁力搜索 / 字幕搜索」。
   默认开合：没有任何任务 → 展开（一进页面就看得到能做什么）；有任务 → 收起（别挡任务列表）。
   用户手动点过一次后以手动为准，之后列表刷新（进度写回会频繁触发渲染）不再自动改开合。 */
var autoFabUserToggled = false;
function auto115SetFab(open){
  var pg = document.getElementById('page-auto');
  if (pg) pg.classList.toggle('fab-open', !!open);
  var tg = document.getElementById('autoFabToggle');
  if (tg) tg.setAttribute('aria-label', open ? '收起功能' : '展开功能');
}
function auto115SyncFabDefault(hasTasks){
  if (autoFabUserToggled) return;
  auto115SetFab(!hasTasks);
}
function auto115ToggleFab(){
  autoFabUserToggled = true;
  var pg = document.getElementById('page-auto');
  auto115SetFab(!(pg && pg.classList.contains('fab-open')));
}
/* —— 115 接口封装 ——
   所有请求统一走 c115Call：串行 + 最小间隔（写 1.2s / 读 0.35s）+ 风控冷却。
   这是「不触发封禁」的关键一层，别再绕过它直接 fetch。 */
function auto115Post(url, body){
  return c115Call(c115IsWrite(url) ? 'write' : 'read', function (){
    return c115ProxyFetch(url, {
      method: 'POST',
      headers: { 'X-115-Cookie': state.c115Cookie || '', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    });
  });
}
function auto115ListDir(cid, sort){
  var url = 'https://webapi.115.com/files?cid=' + encodeURIComponent(cid) + '&offset=0&limit=200&show_dir=1';
  if (sort) url += '&o=' + sort + '&asc=0';   // asc=0 倒序：最新的在前
  return c115Call('read', function (){
    return c115ProxyFetch(url, { headers: { 'X-115-Cookie': state.c115Cookie || '' } });
  }).then(function(res){
    var d = res.d || {};
    /* v403：风控/被限流时 115 回 HTTP 200 + {state:false}，此前被解析成空数组——
       「空夹判定」路径（删空来源夹/清空壳子夹）会把它当成文件夹真空了，连内容一起删进回收站。
       改为抛错：所有调用方的 catch 都按「列不到=未知=不删/失败重试」处理，绝不基于一次失败的列表删东西。 */
    if (d.state === false) throw new Error('列目录失败：' + (d.error || d.errmsg || '被 115 拒绝（疑似风控）'));
    var list = d.data || d.files || [];
    return Array.isArray(list) ? list : [];
  });
}
/* 完整列目录：按 offset 翻页补齐。
   页大小取 1000（115 上限约 1150）——同样的文件夹，请求数比原来的 200 少 5 倍，
   这是「少发请求就是最好的防风控」。终止条件改成「翻到空页为止」而不是「本页满页」，
   这样即便 115 实际没给到 1000 条（按自己的上限截断）也不会漏取，只是多花一次请求。 */
function auto115ListDirAll(cid, maxItems){
  var LIMIT = 1000, out = [], cap = maxItems || 3000;
  function page(offset, limit, prevFirst){
    var url = 'https://webapi.115.com/files?cid=' + encodeURIComponent(cid) +
              '&offset=' + offset + '&limit=' + limit + '&show_dir=1';
    return c115Call('read', function (){
      return c115ProxyFetch(url, { headers: { 'X-115-Cookie': state.c115Cookie || '' } });
    }).then(function(res){
      var d = (res && res.d) || {};
      /* v403：state:false（风控/被拒）→ 抛错，不伪装成空列表（防「空夹误判→连内容删」） */
      if (d.state === false) throw new Error('列目录失败：' + (d.error || d.errmsg || '被 115 拒绝（疑似风控）'));
      var list = d.data || d.files || [];
      if (!Array.isArray(list)) list = [];
      /* 页偏移没生效（服务端把同一页又发一次）时立刻收手，避免反复请求直到 cap */
      var first = list.length ? String(list[0].cid || list[0].fid || list[0].n || '') : '';
      if (first && prevFirst && first === prevFirst) return out;
      out = out.concat(list);
      if (!out.length && limit !== 200) return page(0, 200, '');
      var count = Number(d.count || 0);
      var more = list.length > 0 && out.length < cap && (!count || out.length < count) && out.length < 20000;
      if (more) return page(offset + list.length, limit, first);
      return out;
    });
  }
  return page(0, LIMIT, '');
}
/* 条目时间（秒时间戳/毫秒/日期字符串均兼容）→ 毫秒 */
function auto115ItemTime(it){
  var v = it && (it.t != null ? it.t : (it.pt != null ? it.pt : ''));
  if (Array.isArray(v)) v = v[0];
  var n = Number(v);
  if (!isFinite(n) || n <= 0){ var p = Date.parse(v); return isFinite(p) ? p : 0; }
  return n < 1e12 ? n * 1000 : n;
}
function auto115IsVideoName(n){ return Auto115Core.isVideoName(n); }
function auto115FindDir(parentCid, name){
  return auto115ListDir(parentCid).then(function(list){
    for (var i = 0; i < list.length; i++){
      var it = list[i];
      if ((it.n || it.name) === name) return { cid: (it.cid || it.fid || '').toString(), name: name };
    }
    return null;
  });
}
function auto115QueryTask(t){
  return auto115Post('https://115.com/web/lixian/?ct=lixian&ac=task_lists', 'page=1&page_row=100').then(function(res){
    var d = res.d || {};
    var tasks = d.tasks || (d.data && d.data.tasks) || [];
    var hash = (t.infoHash || '').toUpperCase();
    var found = null;
    for (var i = 0; i < tasks.length; i++){
      var x = tasks[i];
      var xh = ((x.info_hash || x.infohash || x.hash || '') + '').toUpperCase();
      if (hash && xh && xh === hash){ found = x; break; }
      if (!found && t.offlineName && x.name === t.offlineName) found = x;
    }
    if (!found) return null;
    var percent = (found.percentDone != null) ? found.percentDone : (found.percent != null ? found.percent : null);
    var status = found.status;
    var done = (percent === 100 || status === 2 || status === '2' || status === 'complete' || status === '已完成');
    var failed = (status === 3 || status === '3' || status === -1 || status === '-1' || status === 'failed' || status === '失败');
    return {
      done: !!done, failed: !!failed, percent: percent,
      name: found.name || '', msg: found.error_msg || found.msg || '',
      cid: (found.cid || found.dir_id || found.wp_path_id || '').toString()
    };
  });
}
/* —— 六步执行器 ——
   节点级排队（v332）：执行锁（auto115RunningId）只在「写操作突发」期间持有——
   提交离线 POST、以及下载完成后的 定位/清理/改名/移入 写链；等待下载（探针轮询）期间主动让出锁，
   让别的任务的提交/整理节点并行。多个任务可同时处于「离线下载中」，互不阻塞；
   某任务下载完成 → 探针回调抢锁 → 持锁跑完自己的写链（身份一致性由 auto115TaskDoc 按任务解析文档保证，v327 防串档不变）。
   后跑的任务仍命中并入模式（移入已有标题文件夹、改名 番号.A…），避免并发写时时间窗兜底定位错文件夹。 */
var auto115RunningId = '';
var auto115LockAt = 0;                       // 拿到锁的时刻，用于识别「占着锁但没在跑」的脏锁
var AUTO115_LOCK_GRACE = Auto115Core.LOCK_GRACE_MS;  // 宽限期：刚拿到锁的头 45s 允许还没跑到 running 步骤（读 Cookie/建目录）
/* 僵尸步骤清理：某一步卡在 running 超过 10 分钟没动静（关页面/断网/请求挂起会留下这种状态），
   它会被当成「任务还在跑」，导致执行锁不释放、别的任务永远排不上队。这里统一判死，让用户能重试。 */
var AUTO115_ZOMBIE_MS = Auto115Core.ZOMBIE_MS;
/* 广告视频阈值：非主视频且体积小于 adSizeThreshold(主视频体积) → 当广告/片头删掉。
   纯逻辑与三个常量（AD_RATIO / AD_MIN_SIZE / AD_MAX_SIZE）单点在 Auto115Core，改松紧只动那里。 */
/* 提交中标记：任务 id → true。
   「添加磁力后自动跑」和「自愈抢跑/手动点火」可能同时落到同一条任务上，两条流水线都会走到
   auto115StepSubmit，于是同一个磁力被 POST 两次 → 115 那边重复离线（或完成后又下一个同名夹）。
   这里在提交期间上标记，重复进入直接跳过。 */
var auto115Submitting = {};
/* 同一磁力去重：本影片下已有相同 info hash 且未中止的任务 → 返回它（避免重复建任务导致重复离线） */
function auto115FindSameMagnet(magnet){
  var h = auto115Btih(magnet);
  var s = String(magnet || '').trim().toLowerCase();   /* ed2k 无 btih，退整串比对 */
  if ((!h && !s) || !auto115Doc) return null;
  var ts = auto115Doc.tasks || [];
  for (var i = 0; i < ts.length; i++){
    var x = ts[i];
    if (!x || x.aborted || x.tidy) continue;
    var xm = String(x.magnet || '').trim().toLowerCase();
    if (h ? (auto115Btih(x.magnet || '') === h) : (xm === s)) return x;
  }
  return null;
}
/* 这条任务是否已经成功提交过离线（有 hash 且 submit 步骤 ok）→ 之后只能「查进度」，绝不再提交 */
function auto115Submitted(t){
  return !!(t && t.infoHash && auto115GetStep(t, 'submit').state === 'ok');
}
function auto115SweepZombies(){
  var docs = [];
  if (auto115Doc) docs.push(auto115Doc);
  if (auto115ExecDoc && auto115ExecDoc !== auto115Doc) docs.push(auto115ExecDoc);   /* 执行绑定的文档也要扫（人可能在别的影片页） */
  if (auto115LibraryDoc) docs.push(auto115LibraryDoc);   /* 方案 A：tbm 库文档也要扫僵尸 */
  var now = Date.now(), changed = false;
  for (var di = 0; di < docs.length; di++){
    var dts = docs[di].tasks || [], docChanged = false;
    for (var i = 0; i < dts.length; i++){
      var t = dts[i];
      if (!t || t.aborted) continue;
      var steps = t.steps || [];
      for (var j = 0; j < steps.length; j++){
        var s = steps[j];
        if (Auto115Core.isZombieStep(s, now)){
          s.state = 'fail'; s.msg = '这一步长时间没响应，点「重试」继续';
          changed = true; docChanged = true;
        }
      }
    }
    if (docChanged) auto115Save(docs[di]);
  }
  if (changed){ renderAuto115(); updateAutoBadge(); }
  return changed;
}
/* v334：中断重启恢复——把「孤儿 running 步骤」重置为 idle，让其能由 KickStuck 续跑。
   判定依据：本会话 auto115RunningId 为空（没有任何任务真正在跑），说明页面是「全新打开 / 从后台回来时上一轮早已结束」，
   那么所有 running 步骤背后的定时器/异步链都已随页面关闭丢失，是孤儿，必须重置，否则会永久卡在「进行中」。
   注意：仅在 auto115RunningId 为空时调用（auto115Resume 已做门控），后台返回但确实有任务在跑时不重置，避免打断进行中的流水线。 */
function auto115ResetOrphanSteps(){
  var docs = [];
  if (auto115Doc) docs.push(auto115Doc);
  if (auto115ExecDoc && auto115ExecDoc !== auto115Doc) docs.push(auto115ExecDoc);
  if (auto115LibraryDoc) docs.push(auto115LibraryDoc);   /* 方案 A：tbm 库任务也要纳入恢复 */
  var changed = false;
  for (var di = 0; di < docs.length; di++){
    var dts = docs[di].tasks || [];
    for (var i = 0; i < dts.length; i++){
      var t = dts[i];
      if (!t || t.aborted) continue;
      var st = auto115Status(t, docs[di]);
      if (st.cls === 'ab-ok' || st.cls === 'ab-fail') continue;   // 已完成/已失败不碰
      var steps = t.steps || [];
      for (var j = 0; j < steps.length; j++){
        if (steps[j].state === 'running'){
          steps[j].state = 'idle'; steps[j].msg = ''; steps[j].probes = 0; steps[j].at = 0;
          changed = true;
        }
      }
    }
  }
  if (changed){ for (var k = 0; k < docs.length; k++) auto115Save(docs[k]); }
  return changed;
}
function auto115HoldLock(t){ auto115RunningId = t.id; auto115LockAt = Date.now(); }
function auto115ReleaseLock(){ auto115RunningId = ''; auto115LockAt = 0; }
/* 节点级排队（v332 引入，v353 彻底化）：执行锁只保护「写节点」（定位/清理/改名/移入）。
   ① auto115YieldLock：等待期兜底让锁 + 顺手 kick 排队中的写节点；
   ② auto115EnsureLock：写节点入口抢锁，抢不到标记排队，等对方终态后 auto115KickStuck 拉起续跑；
   ③ auto115WriteEnter：写节点统一入口（带排队提示）。提交/等待/探测不占锁，多任务并行。 */
function auto115YieldLock(t){
  if (auto115RunningId === t.id){ auto115ReleaseLock(); auto115KickStuck(); }
}
function auto115EnsureLock(t){
  if (auto115RunningId === t.id) return true;
  if (!auto115RunningId){ auto115HoldLock(t); t.queued = false; return true; }
  if (!t.queued) t.queued = true;   /* 锁被占用：标记排队，等被 kick 续跑（wait 仍 running，探针继续） */
  return false;
}
/* v353：节点级排队——执行锁只保护「写节点」（定位/清理/改名/移入等改 115 目录的）。
   提交磁力、等待下载、进度探测不碰目录状态，完全不排队，多任务并行：
   B 的磁力立刻提交、立刻下载，只有 B 下完要写目录时才排在 A 的写链后面。 */
function auto115IsWriteKey(key){ return key !== 'submit' && key !== 'wait'; }
function auto115WriteRunning(t){
  var steps = (t && t.steps) || [];
  for (var i = 0; i < steps.length; i++){
    var s = steps[i];
    if (s && s.state === 'running' && auto115IsWriteKey(s.key)) return true;
  }
  return false;
}
function auto115WriteEnter(t, key){
  if (auto115EnsureLock(t)) return true;
  var cur = auto115Task(auto115RunningId);
  auto115Set(t, key, 'idle', '排队中：等「' + ((cur && (cur.magnetTitle || cur.offlineName)) || '其他任务') + '」的整理完成');
  auto115Save(); renderAuto115(); updateAutoBadge();
  return false;
}
/* 脏锁清理：锁指向的任务不存在 / 已中止 / 已终态 / 超过宽限期仍没有任何 running 步骤 → 释放。
   最后一条是「卡在待提交」的根因：任务拿到锁后卡在读 Cookie 等异步环节，步骤迟迟不 running，
   旧逻辑只认「已终态」不认「没在跑」，于是锁永不释放，后面所有任务全变排队（界面一直显示待提交）。 */
function auto115ClearDirtyLock(){
  if (!auto115RunningId) return;
  var cur = auto115Task(auto115RunningId);
  if (!cur || cur.aborted){ auto115ReleaseLock(); return; }
  if (auto115IsActive(cur)) return;
  var st = auto115Status(cur, auto115DocOf(cur));
  if (st.cls === 'ab-ok' || st.cls === 'ab-fail'){ auto115ReleaseLock(); return; }
  if (Date.now() - auto115LockAt > AUTO115_LOCK_GRACE) auto115ReleaseLock();
}
/* 自愈：没有任何任务在跑时，把最早一条「待开始」（待提交/排队中）的任务拉起来，避免永远停摆 */
function auto115KickStuck(){
  /* v327：先看执行绑定文档（人在别的影片页时，那边的排队任务也要能接上），再看当前打开的 */
  if (auto115ExecDoc && auto115ExecDoc !== auto115Doc) auto115KickStuckIn(auto115ExecDoc);
  if (auto115Doc) auto115KickStuckIn(auto115Doc);
  if (auto115LibraryDoc) auto115KickStuckIn(auto115LibraryDoc);   /* 方案 A：tbm 库任务也要接上调度 */
}
function auto115KickStuckIn(doc){
  if (!doc) return;
  auto115SweepZombies();                       // 先清僵尸（可能把占锁任务的 running 步骤判死）
  if (auto115RunningId) auto115ClearDirtyLock(); // 僵尸清完后锁往往就变脏了，这里顺带释放
  if (auto115RunningId) return;
  var ts = doc.tasks || [];
  /* v353：只有「写节点」在跑才不抢（避免两条写链并发改目录串档）；
     别的任务在下载/探测不拦人——提交与等待无需锁，排队中的写节点该拉就拉 */
  for (var k = 0; k < ts.length; k++) if (auto115WriteRunning(ts[k])) return;
  /* 先接排队的，再救卡在待提交的 */
  var target = null;
  for (var i = ts.length - 1; i >= 0; i--){
    if (ts[i] && ts[i].queued && !ts[i].aborted){ target = ts[i]; break; }
  }
  if (!target){
    for (var j = ts.length - 1; j >= 0; j--){
      var x = ts[j];
      if (x && !x.aborted && auto115Status(x, doc).cls === 'ab-idle'){ target = x; break; }
    }
  }
  if (!target) return;
  target.queued = false;
  auto115Run(target);
}
/* 步骤分发单点：key → 对应执行函数。「启动流水线」与「重试某步」共用，避免两处分发不一致 */
function auto115DispatchStep(t, key){
  var isTv = auto115TaskIsTv(t);   /* 执行绑定文档/任务的剧集属性，不受「当前打开哪部片」影响 */
  /* 多磁力任务（v336）：folder-level 整理，优先路由到各 *Multi 步骤。
     wait 仍走 auto115BeginWait —— 探针回调会进 auto115StepWait，由其内部守卫分流到 WaitMulti。 */
  if (Auto115Core.isMultiMagnet(t)){
    if (key === 'submit') return auto115StepSubmitMulti(t);
    if (key === 'wait') return auto115BeginWait(t);
    if (key === 'mkdir') return auto115StepMkdirMulti(t);
    if (key === 'cleanup') return auto115StepCleanupMulti(t);
    if (key === 'move') return auto115StepMoveMulti(t);
    /* v338：剧集多磁力走完整 8 步——mkdir2（建季夹）/rename（只改名）/move2（只移入）各自是真节点；
       电影多磁力没有这三步，rename 合并执行。 */
    if (key === 'mkdir2') return auto115StepTvMkdir2Multi(t);
    if (key === 'rename') return auto115StepRenameMulti(t);
    if (key === 'move2') return auto115StepMove2Multi(t);
    if (key === 'place') return isTv ? auto115StepMove2Multi(t) : Promise.resolve(null);
    return Promise.resolve(null);
  }
  if (key === 'dir') return auto115StepUploadDir(t);
  if (key === 'upload') return auto115StepUploadFiles(t);
  if (key === 'submit') return auto115StepSubmit(t);
  if (key === 'wait') return auto115BeginWait(t);
  if (key === 'mkdir') return t.tidy ? auto115StepTidyMkdir(t) : auto115StepMkdir(t);
  if (key === 'move') return isTv ? auto115StepTvCleanupFiles(t) : auto115StepMove(t);
  if (key === 'rename') return isTv ? auto115StepTvRenameVideos(t) : auto115StepRename(t);
  if (key === 'place') return isTv ? auto115TvMovePhase(t, 'place') : Promise.resolve(null);
  if (key === 'cleanup') return auto115StepCleanup(t);
  /* TV 专属步骤 */
  if (key === 'mkdir2') return auto115StepTvMkdirSeasons(t);
  if (key === 'move2') return auto115StepTvMoveVideos(t);
  return Promise.resolve(null);
}
/* 任务从哪一步开始跑（判定单点）：整理任务=定位文件夹（没有离线两步）；
   已提交过离线的任务=查进度（绝不再提交一次）；其余=步骤表第一步 */
function auto115StartKey(t){
  if (t.tidy) return 'mkdir';
  /* 一键离线链已进入上传后段（离线段早已跑完）→ 从「准备文件夹」续跑，不重做离线整理 */
  if (auto115ChainedUploadPhase(t)) return 'dir';
  return auto115Submitted(t) ? 'wait' : auto115StepDefs(t)[0].key;
}
function auto115Run(t){
  if (!t) return Promise.resolve(null);
  /* v327 引用兜底（防串档核心）：先把任务归属的文档找对，再在归属文档里按 id 换回活引用。
     此前只认「当前打开影片」的文档——任务跑到一半切到别的影片，任务会被错误收编进别人的文档，
     后续定位/改名全用错影片身份（影片 A 的文件夹被改成影片 B 的名字）。 */
  var doc = auto115DocOf(t);
  if (!doc && t.filmId){
    if (auto115ExecDoc && auto115ExecDoc.filmId === t.filmId) doc = auto115ExecDoc;
    else if (auto115Doc && auto115Doc.filmId === t.filmId) doc = auto115Doc;
  }
  if (doc){
    var live = null, dts = doc.tasks || [];
    for (var di = 0; di < dts.length; di++){ if (dts[di] && dts[di].id === t.id){ live = dts[di]; break; } }
    if (live) t = live; else { dts.unshift(t); doc.tasks = dts; }
    auto115ExecDoc = doc;   /* 执行绑定：后续所有身份读取/保存都走这个文档，切走页面也不串 */
  } else if (!t.filmId && auto115Doc){
    /* 老任务没 filmId：先按 id 在当前文档里找活引用（落库重载后手里是旧引用的场景），
       找不到才收编进去；只在「就是当前这部片」的常规场景成立 */
    var live0 = null, dts0 = auto115Doc.tasks || [];
    for (var di0 = 0; di0 < dts0.length; di0++){ if (dts0[di0] && dts0[di0].id === t.id){ live0 = dts0[di0]; break; } }
    if (live0) t = live0; else auto115Doc.tasks.unshift(t);
    auto115ExecDoc = auto115Doc;
  } else {
    /* 归属不明（带 filmId 但对不上任何文档）→ 宁可不跑也不冒串档风险 */
    showToast('这个任务已和所属影片失去关联，请回到该影片重新操作', 'error');
    return Promise.resolve(null);
  }
  /* 清理脏的 runningId：指向的任务已终态/已删除/已中止/占着锁却没在跑 → 释放队列 */
  auto115ClearDirtyLock();
  /* 本任务已经在跑（通常是自愈抢跑先起了流水线）→ 直接收手，不再开第二条，
     否则两条流水线都会走到 submit，同一个磁力被提交两次 */
  if (auto115RunningId === t.id){
    if (auto115IsActive(t)) return Promise.resolve(null);
    auto115ReleaseLock();
  }
  /* v353：不再整条排队。提交/等待/探测节点无需执行锁直接并行跑；
     写节点进函数后各自 auto115WriteEnter 抢锁，抢不到标记排队、等对方终态被踢续跑 */
  if (auto115RunningId && auto115RunningId !== t.id) auto115ClearDirtyLock();
  t.queued = false;
  var firstKey = auto115StartKey(t);
  return ensure115Cookie().then(function(ck){
    if (!ck){
      auto115Set(t, firstKey, 'fail', '还没登录 115');
      auto115Finish(t); return null;
    }
    return auto115DispatchStep(t, firstKey);
  }).catch(function(e){
    auto115Set(t, firstKey, 'fail', (e && e.message) ? e.message : '启动失败');
    auto115Finish(t); return null;
  });
}
/* 当前任务到达终态（成功/失败/中止）后释放队列，启动最早的排队任务 */
function auto115AdvanceQueue(t){
  if (auto115RunningId && (!t || t.id === auto115RunningId)) auto115ReleaseLock();
  /* 释放后如果还有脏 runningId（指向已终态/已删/占锁不跑的任务），一并清掉 */
  auto115ClearDirtyLock();
  /* 没有排队任务时，把卡住的待开始任务也拉起来（防停摆） */
  auto115KickStuck();
}
function auto115StepSubmit(t){
  /* 已提交过 → 只查进度，绝不重复 POST（115 的列表去重只在任务还在列表时有效，
     一旦上一个任务完成被清出列表，再提交一次就是真的又下一遍） */
  if (auto115Submitted(t)) return auto115BeginWait(t);
  /* 这一条正在提交中 → 由那条请求负责收尾，避免并发造成重复离线 */
  if (auto115Submitting[t.id]){
    auto115Set(t, 'submit', 'running', '正在提交到 115 云下载…');
    return Promise.resolve(null);
  }
  auto115Submitting[t.id] = true;
  auto115Set(t, 'submit', 'running', '正在提交到 115 云下载…');
  return auto115SubmitPost(t);
}
/* 真正发提交请求。提交前先查一次 115 任务列表：同一个 hash 已经在离线列表里就直接复用，
   避免「上次提交成功但响应丢了/超时被判失败」后再提交一次造成重复离线。 */
/* v531：多磁力一律逐条提交，放弃 add_task_urls 批量接口。
   批量接口会在 HTTP 200 + errno:0 时实际没建任务，被误判成「已提交」，等待阶段又拿本地算的
   hash 查不到，卡在「任务暂未出现」。逐条走 add_task_url（与单磁力同一条已验证可靠的路径），
   写操作本身受 c115Call 串行节流，慢几秒但不会假成功。 */
function auto115SubmitMultiSequential(t, ms){
  var okN = 0, failN = 0;
  return ms.reduce(function(chain, m){
    return chain.then(function(){
      return auto115SubmitOneMagnet(t, m).then(function(){ okN++; }, function(){ failN++; });
    });
  }, Promise.resolve()).then(function(){
    if (failN) throw new Error('已提交 ' + okN + ' 条，' + failN + ' 条失败');
    return true;
  });
}
function auto115SubmitPost(t){
  var body = 'url=' + encodeURIComponent(t.magnet) + '&wp_path_id=' + encodeURIComponent(C115_DEFAULT_DIR_CID);
  var hash = auto115Btih(t.magnet);
  var pre = hash ? auto115QueryTask({ infoHash: hash }).catch(function(){ return null; }) : Promise.resolve(null);
  return pre.then(function(info){
    if (info && !info.failed){
      delete auto115Submitting[t.id];
      t.infoHash = hash;
      t.offlineName = info.name || t.offlineName || t.magnetTitle || '';
      auto115Set(t, 'submit', 'ok', '任务已在 115 列表中（复用，不重复提交）');
      return auto115BeginWait(t);
    }
    return auto115Post('https://115.com/web/lixian/?ct=lixian&ac=add_task_url', body).then(function(res){
      delete auto115Submitting[t.id];
      var d = res.d || {};
      if (res.ok && (d.state === true || d.errcode === 10008 || (d.data && d.data.info_hash))){
        t.infoHash = ((d.info_hash || (d.data && d.data.info_hash) || auto115Btih(t.magnet)) || '').toUpperCase();
        t.offlineName = d.name || (d.data && d.data.name) || t.magnetTitle || '';
        auto115Set(t, 'submit', 'ok', d.errcode === 10008 ? '任务已在 115 列表中（复用）' : '已提交到云下载');
        return auto115BeginWait(t);
      }
      auto115Set(t, 'submit', 'fail', auto115ErrText(d, res, '提交失败'));
      auto115Finish(t); return null;
    });
  }).catch(function(e){
    delete auto115Submitting[t.id];
    auto115Set(t, 'submit', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
function auto115BeginWait(t){
  /* v333：等待阶段启动器。提交 / 恢复 / 重试走到「等待离线」时，首探延迟 PROBE_GAPS[0]=5s，
     不再立即探测——离线后 5s / 10s / 20s 各探一次，共 20s（与 auto115-core PROBE_GAPS 注释一致）。
     旧行为首探立即执行，会让探测时刻变成 0s / 5s / 15s。手动「继续探测」按钮仍走 auto115StepWait 立即版。
     v353：等待/探测不占执行锁（节点级排队），与其他任务的写链互不阻塞。 */
  var s = auto115Set(t, 'wait', 'running', '正在查询离线状态…');   /* 内部已按归属文档持久化（含 tbm 库文档） */
  s.probes = 0;
  auto115YieldLock(t);          /* 兜底让锁（正常路径已不持锁）；顺手 kick 排队中的写节点 */
  auto115ScheduleProbe(t);      /* 首探延迟 5s（PROBE_GAPS[0]），之后每次按已完成探测数取间隔 */
  return Promise.resolve(null);
}
function auto115StepWait(t, reset){
  /* 多磁力任务（v336）：探针回调统一走 WaitMulti 自链流程 */
  if (Auto115Core.isMultiMagnet(t)) return auto115StepWaitMulti(t, reset);
  /* v353：探测是纯读操作，不占执行锁（节点级排队）——别的任务整理写链期间照常探进度，
     探到下载完成再进 mkdir（写节点）时才抢锁排队 */
  var s = auto115Set(t, 'wait', 'running', '正在查询离线状态…');
  if (reset) s.probes = 0;
  return auto115QueryTask(t).then(function(info){
    if (!info){
      s.probes = (s.probes || 0) + 1;
      if (s.probes >= AUTO115_PROBE_MAX){
        auto115Set(t, 'wait', 'waiting', '已探测 ' + s.probes + ' 次，任务暂未出现在列表');
        auto115Finish(t); return null;
      }
      s.msg = '任务暂未出现（' + s.probes + '/' + AUTO115_PROBE_MAX + '）';
      auto115Finish(t); auto115ScheduleProbe(t); return null;
    }
    if (info.done){
      t.offlineName = info.name || t.offlineName;
      /* 注意：任务列表返回的 cid/wp_path_id 是「下载目标目录」（即云下载根目录），
         不是本任务独立的落地文件夹，绝不能拿来当删除目标。落地文件夹由步骤3 现场定位。 */
      auto115Set(t, 'wait', 'ok', '离线完成' + (info.percent != null ? '（' + info.percent + '%）' : ''));
      return auto115StepMkdir(t);
    }
    if (info.failed){
      console.warn('[115离线]', info.msg);
      auto115Set(t, 'wait', 'fail', '115 那边下载失败了');
      auto115Finish(t); return null;
    }
    s.probes = (s.probes || 0) + 1;
    if (s.probes >= AUTO115_PROBE_MAX){
      auto115Set(t, 'wait', 'waiting', '已探测 ' + s.probes + ' 次，进度 ' + (info.percent != null ? info.percent + '%' : '未知'));
      auto115Finish(t); return null;
    }
    s.msg = '离线中 ' + (info.percent != null ? info.percent + '% ' : '') + '（' + s.probes + '/' + AUTO115_PROBE_MAX + '）';
    renderAuto115(); auto115Save();
    auto115YieldLock(t);          /* 节点级排队：让出执行锁，其他任务可并行提交/整理 */
    auto115ScheduleProbe(t);
    return null;
  }).catch(function(e){
    auto115Set(t, 'wait', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
/* 步骤3：定位离线落地的文件夹（云下载目录里本次任务产生的文件夹）。
   结构字段区分：文件夹条目有 cid（自身id）无 fid；文件条目有 fid。
   绝不按扩展名判断——磁力文件夹名可能形如 xxx.mp4（种子名带扩展名）。 */
/* v354 期一：统一定位器。offline（磁力任务）与 tidy（文件整理）两条链共用，
   级联规则单点真相在 Auto115Core.locatePlan（纯函数）：
   offline：种子名精确 → 时间窗 → 相似度评分兜底；tidy：相似度评分（夹 vs 散装视频比分）。 */
function auto115LocateTarget(t, mode){
  var _doc = auto115TaskDoc(t) || {};
  return auto115ListDir(C115_DEFAULT_DIR_CID, 'user_ptime').then(function(list){
    list = list || [];
    return Auto115Core.locatePlan(
      {
        folders: list.filter(function(it){ return it && it.cid && !it.fid; }),
        files: list.filter(function(it){ return it && it.fid; }),
        vids: list.filter(function(it){ return it && it.fid && auto115IsVideoName(it.n || it.name || ''); })
      },
      {
        mode: mode,
        offlineName: t.offlineName || '',
        createdAt: t.createdAt,
        slackMs: AUTO115_DIR_SLACK_MS,
        titles: auto115TidyTitles(_doc),
        year: _doc.year,
        itemTime: auto115ItemTime
      }
    );
  });
}
function auto115StepMkdir(t){
  if (!auto115WriteEnter(t, 'mkdir')) return Promise.resolve(null);
  auto115Set(t, 'mkdir', 'running', '正在定位离线落地的文件夹…');
  return auto115LocateTarget(t, 'offline').then(function(hit){
    if (hit && hit.kind === 'dir'){
      var cid = String(hit.item.cid);
      if (cid === C115_DEFAULT_DIR_CID){ auto115Set(t, 'mkdir', 'fail', '没找到合适的文件夹'); auto115Finish(t); return null; }
      t.offlineDirCid = cid; t.offlineDirName = hit.item.n || ''; t.tidyScore = hit.score || 0;
      auto115Set(t, 'mkdir', 'ok', '已定位文件夹：' + (hit.item.n || ''));
      /* 方案 B：先改容器（第 4 步 cleanup），再整理内容 */
      return auto115StepCleanup(t);
    }
    if (hit && hit.kind === 'file'){
      t.noFolder = true;
      t.videoFid = String(hit.item.fid); t.videoName = hit.item.n || ''; t.videoSize = Number(hit.item.s) || 0;
      auto115Set(t, 'mkdir', 'ok', '单文件落地（无文件夹）：' + t.videoName);
      /* 方案 B：noFolder 也要过 cleanup 步骤（TV 在此建剧集根；单影片标记跳过） */
      return auto115StepCleanup(t);
    }
    auto115Set(t, 'mkdir', 'fail', '还没找到刚下载的内容，稍等再看看'); auto115Finish(t); return null;
  }).catch(function(e){
    auto115Set(t, 'mkdir', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
/* ===== 115 离线辅助：主视频筛选 / 影片命名 / 批量改名 ===== */
function auto115Norm(s){ return Auto115Core.norm(s); }
function auto115PartBase(name){ return Auto115Core.partBase(name); }
function auto115MovieVideoName(videoName, doc){
  /* 原文件名带清晰度标识（1080p/2160p/4k…）→ 追加在年份后面：标题.原始标题.年份.1080p */
  return Auto115Core.movieVideoName(doc || auto115Doc, videoName ? Auto115Core.qualityTag(videoName) : '');
}
/* 外部磁力任务：目标名称判定（番号 vs 标题） */
function auto115LooksDvd(s){ return Auto115Core.looksDvd(s); }
function auto115CleanName(s){ return Auto115Core.cleanName(s); }
function auto115ExternalBaseName(t){ return Auto115Core.externalBaseName(t); }
function auto115VidSize(it){ return Auto115Core.vidSize(it); }
/* v395：批量移动统一入口。115 的 files/move 对多个 fid 的参数格式不止一种（数组式 fid[0]/fid[1] 与
   逗号式 fid=a,b），不同账号/版本只认其中一种；此前 v383 只发逗号式、且不看返回体——115 拒绝时
   HTTP 仍是 200，返回体 {state:false} 被当成「移动成功」，于是文件实际没搬、任务却标 ok
   （v394 真机踩中：7 集全部改名成功，却一个都没移出原夹、来源夹也就没被删掉）。
   现在按「数组式 → 逗号式 → 逐条」依次尝试，每一段都校验 state/errno，全失败如实返回失败数。 */
function auto115MoveFids(pid, fids){
  var ids = (fids || []).map(function(f){ return String(f == null ? '' : f); }).filter(Boolean);
  if (!pid || !ids.length) return Promise.resolve({ ok: 0, fail: 0, err: '' });
  var enc = encodeURIComponent;
  function send(body){
    return auto115Post('https://webapi.115.com/files/move', body).catch(function(e){
      return { ok: false, d: {}, _net: true, _e: e };
    });
  }
  function okOf(res){
    var d = (res && res.d) || {};
    return !!(res && res.ok && (d.state === true || d.errno === 0));
  }
  function errOf(res){
    if (res && res._net) return '移动失败（网络）：' + ((res._e && res._e.message) || '网络错误');
    var t = auto115ErrText((res && res.d) || {}, res || {}, '');
    return '移动失败' + (t ? ('：' + t) : '（115 未返回原因）');
  }
  if (ids.length === 1){
    return send('fid=' + enc(ids[0]) + '&pid=' + enc(pid)).then(function(res){
      return okOf(res) ? { ok: 1, fail: 0, err: '' } : { ok: 0, fail: 1, err: errOf(res) };
    });
  }
  var arr = [];
  for (var i = 0; i < ids.length; i++) arr.push('fid[' + i + ']=' + enc(ids[i]));
  arr.push('pid=' + enc(pid));
  return send(arr.join('&')).then(function(res1){
    if (okOf(res1)) return { ok: ids.length, fail: 0, err: '' };
    return send('fid=' + enc(ids.join(',')) + '&pid=' + enc(pid)).then(function(res2){
      if (okOf(res2)) return { ok: ids.length, fail: 0, err: '' };
      /* 两种批量格式都被拒 → 逐条兜底（慢但准），让部分成功也能落地 */
      var ok = 0, fail = 0, last = errOf(res2) || errOf(res1);
      var chain = Promise.resolve();
      ids.forEach(function(id){
        chain = chain.then(function(){
          return send('fid=' + enc(id) + '&pid=' + enc(pid)).then(function(r3){
            if (okOf(r3)) ok++; else { fail++; last = errOf(r3) || last; }
          });
        });
      });
      return chain.then(function(){ return { ok: ok, fail: fail, err: last }; });
    });
  });
}
function auto115ApplyRenames(t, jobs, targetCid, mode, opts){
  /* mode（v338）：null = 移动+改名合并执行（电影多磁力）；'rename' = 只改名（剧集多磁力改名节点）；
     'move' = 只移动（剧集多磁力移入节点——改名不改 fid，直接按 job.pid 移进季夹）
     v383 批量提速：旧版逐条 files/edit + files/move，每个请求都吃 c115Call 写节流（1.2s/条），
     51 个文件要串行一分多钟——这就是整理任务「最后一步改名特别慢」的根源。
     现改为：移动按目标夹分组批量 files/move（fid 逗号拼，工具箱整理链同款）；改名走
     files/batch_rename（≤100/批，TidyCore.batchRenameBody/readRenameResult）。
     N 个文件从 N 次写请求压成「目标夹数 + ⌈N/100⌉」次。批量失败退回旧版逐条兜底，
     且不再像旧版那样一失败就中止整条链（部分成功也算成功）。
     视觉进度（用户需求）：每完成一项 auto115Set 回写「正在移动/改名…（n/total）」，
     节点文案由 opts.step（默认 'rename'）定位。 */
  opts = opts || {};
  var stepKey = opts.step || 'rename';
  var list = (jobs || []).filter(function(j){ return j && j.fid; });
  if (!list.length) return Promise.resolve();
  var total = list.length, prog = 0;
  function tick(msg){ prog++; if (total > 1) auto115Set(t, stepKey, 'running', msg + '…（' + prog + '/' + total + '）'); }
  var p = Promise.resolve();
  /* 一阶段：移动（mode!=='rename'）——按目标夹分组，一组一次批量 move */
  var mvOk = 0, mvFail = 0, mvErr = '';
  if (mode !== 'rename'){
    var byPid = {};
    list.forEach(function(j){ var pid = j.pid || targetCid; if (pid) (byPid[pid] = byPid[pid] || []).push(j); });
    Object.keys(byPid).forEach(function(pid){
      p = p.then(function(){
        var g = byPid[pid];
        /* v395：走统一入口（数组式→逗号式→逐条，逐段校验 state），失败数如实累计 */
        return auto115MoveFids(pid, g.map(function(j){ return j.fid; })).then(function(r){
          mvOk += r.ok; mvFail += r.fail; if (r.err) mvErr = r.err;
          g.forEach(function(){ tick('正在移动'); });
        });
      });
    });
    /* 一个都没搬动 → 立刻中止并报错（改名已在本节点前段完成，重试会整段重放：改名幂等、
       移动重试），不再像 v383~v394 那样静默当成功——那会让文件改了名却留在原子夹，
       来源夹因「不空」也删不掉。 */
    p = p.then(function(){
      if (mvFail && !mvOk) throw new Error(mvErr || ('移动失败：' + mvFail + ' 个文件没动，点「重试」再试一次'));
    });
  }
  /* 二阶段：改名（mode!=='move' 且名字有变化）——⌈N/100⌉ 次批量 batch_rename */
  if (mode !== 'move'){
    var rn = list.filter(function(j){ return j.orig == null || j.orig !== j.name; });
    var okN = 0, failN = 0;
    TidyCore.chunkPlan(rn, TidyCore.RENAME_BATCH).forEach(function(chunk){
      p = p.then(function(){
        return auto115Post('https://webapi.115.com/files/batch_rename', TidyCore.batchRenameBody(chunk)).then(function(res){
          var r = TidyCore.readRenameResult((res && res.d) || {}, chunk);
          okN += r.ok; failN += r.fail;
          for (var i = 0; i < chunk.length; i++) tick('正在改名');
        }).catch(function(){
          /* 批量改名失败（网络/风控）→ 退回旧版逐条 files/edit */
          return chunk.reduce(function(cp, j){
            return cp.then(function(){
              return auto115Post('https://webapi.115.com/files/edit', 'fid=' + encodeURIComponent(j.fid) + '&file_name=' + encodeURIComponent(j.name)).then(function(res2){
                var d = res2.d || {};
                if (res2.ok && (d.state === true || d.errno === 0)) okN++; else failN++;
              }).catch(function(){ failN++; }).then(function(){ tick('正在改名'); });
            });
          }, Promise.resolve());
        });
      });
    });
    p = p.then(function(){
      /* 全军覆没才报错（与旧版语义等价）；部分失败静默，节点文案照常收尾 */
      if (!okN && !mvOk && (failN + mvFail)) throw new Error('改名失败');
    });
  }
  return p;
}

/* v354 期二：统一执行漏斗。所有整理动作按计划条目 op 分派——
   mkdir → auto115EnsureDir（pid||targetCid||云下载根，拿到的 cid 写回 entry._cid 供同批后续条目引用）；
   del   → auto115DeleteBatch（按 pid 分组串行批删，返回最后一个错误消息或 undefined）；
   rename/move → auto115ApplyRenames（opts.mode 透传：null=移动+改名合并 / 'rename' 只改名 / 'move' 只移动）。
   期三步骤表收敛后，六条链的执行出口都走这里。 */
function auto115ExecPlan(t, entries, opts){
  opts = opts || {};
  var plan = Auto115Core.splitPlan(entries);
  var chain = Promise.resolve();
  plan.mkdirs.forEach(function(e){
    chain = chain.then(function(){
      return auto115EnsureDir(e.pid || opts.targetCid || C115_DEFAULT_DIR_CID, e.name).then(function(cid){ e._cid = cid || ''; return cid; });
    });
  });
  if (plan.dels.length){
    chain = chain.then(function(){
      var byPid = {};
      plan.dels.forEach(function(e){
        var p = String(e.pid || opts.targetCid || C115_DEFAULT_DIR_CID);
        (byPid[p] = byPid[p] || []).push(String(e.fid));
      });
      var p = Promise.resolve();
      Object.keys(byPid).forEach(function(pid){
        p = p.then(function(msg){ return auto115DeleteBatch(pid, byPid[pid]); });
      });
      return p;
    });
  }
  var rest = plan.renames.concat(plan.moves);
  if (rest.length) chain = chain.then(function(){ return auto115ApplyRenames(t, rest, opts.targetCid, opts.mode, opts); });
  return chain;
}
/* v356 期三收口：散装 job（{fid,name,orig,size,pid}）打 op:'move' 标转计划条目，供 ExecPlan 执行 */
function auto115PlanMoves(jobs){
  return (jobs || []).filter(Boolean).map(function(j){ j.op = 'move'; return j; });
}
/* ============ 剧集（TV）离线分支 ============ */
/* 命名/季集解析/字幕语言的纯逻辑单点真相在 Auto115Core，这里仅留转发包装。 */
function auto115CnNum(s){ return Auto115Core.cnNum(s); }
function auto115EpisodeOf(name){ return Auto115Core.episodeOf(name); }
function auto115Ext(name){ return Auto115Core.ext(name); }
function auto115Pad2(n){ return Auto115Core.pad2(n); }
function auto115IsSubtitle(name){ return Auto115Core.isSubtitle(name); }
function auto115SubLang(name){ return Auto115Core.subLang(name); }
function auto115TvDirName(showTitle){ return Auto115Core.tvDirName(showTitle); }
function auto115TvVideoName(showTitle, season, ep, ext){ return Auto115Core.tvVideoName(showTitle, season, ep, ext); }
function auto115TvSubName(showTitle, season, ep, lang, ext){ return Auto115Core.tvSubName(showTitle, season, ep, lang, ext); }
/* 纯函数：整理计划（识别季集号、字幕语言、待删清单）单点实现在 Auto115Core.tvPlan。 */
function auto115TvPlan(showTitle, items, dirSeason){ return Auto115Core.tvPlan(showTitle, items, dirSeason); }
/* 是否分季（阈值判定）单点实现在 Auto115Core.tvNeedSeasonSplit；阈值常量 SPLIT_MIN_EPISODES 也在 core。 */
var AUTO115_SPLIT_MIN_EPISODES = Auto115Core.SPLIT_MIN_EPISODES;
function auto115TvNeedSeasonSplit(plan){ return Auto115Core.tvNeedSeasonSplit(plan); }
/* 确保季文件夹 Sxx 存在，返回其 cid */
function auto115EnsureSeasonFolder(rootCid, season){
  var name = 'S' + auto115Pad2(season);
  return auto115FindDir(rootCid, name).then(function(d){
    if (d) return d.cid;
      return auto115Post('https://webapi.115.com/files/add', 'pid=' + encodeURIComponent(rootCid) + '&cname=' + encodeURIComponent(name)).then(function(res){
        var dd = res.d || {}, ddd = dd.data || {};
        var cid = String(ddd.cid || ddd.file_id || ddd.id || dd.cid || res.cid || '');
        if (!res.ok || !(dd.state === true || dd.errno === 0)) throw new Error(auto115ErrText(dd, res, '创建 ' + name + ' 失败'));
        if (!cid) throw new Error('创建 ' + name + ' 没拿到 cid');
        return cid;
      });
  });
}
/* 确保剧集根文件夹存在（在云下载根下），返回 cid */
function auto115EnsureTvRoot(showTitle){
  var name = auto115TvDirName(showTitle);
  return auto115FindDir(C115_DEFAULT_DIR_CID, name).then(function(d){
    if (d) return d.cid;
    return auto115Post('https://webapi.115.com/files/add', 'pid=' + encodeURIComponent(C115_DEFAULT_DIR_CID) + '&cname=' + encodeURIComponent(name)).then(function(res){
      var dd = res.d || {}, ddd = dd.data || {};
      var cid = String(ddd.cid || ddd.file_id || ddd.id || dd.cid || res.cid || '');
      if (!res.ok || !(dd.state === true || dd.errno === 0)) throw new Error(auto115ErrText(dd, res, '创建 ' + name + ' 失败'));
      if (!cid) throw new Error('创建 ' + name + ' 没拿到 cid');
      return cid;
    });
  });
}
/* 剧集离线流程：清除无关文件 → 修改视频名称 → 新建季文件夹 → 移入对应视频 → 修改标题文件夹 */
function auto115StepTvGetItems(t){
  if (t.noFolder) return Promise.resolve([{ fid: t.videoFid, name: t.videoName }]);
  return auto115ListDir(t.offlineDirCid).then(function(list){
    /* 始终穿透子文件夹（种子套层结构） */
    return auto115FlattenSubDirs(t, list);
  }).then(function(list){
    /* 相关夹并入（v345）：同剧多次离线落在其他夹的内容一并整理；主夹按 cid、剧集根夹名按名字排除 */
    var _doc = auto115TaskDoc(t) || {};
    var exCids = {}; exCids[String(t.offlineDirCid)] = 1;
    var exNames = {}; exNames[auto115TvDirName(_doc.filmTitle || '')] = 1;
    return auto115FindRelatedDirs(_doc.filmTitle, exCids, exNames).then(function(rel){
      if (!rel.length) return list;
      t._relatedCids = rel.map(function(r){ return r.cid; });
      return Promise.all(rel.map(function(r){
        return auto115ListDir(r.cid).then(function(l2){ return auto115FlattenSubDirs(t, l2 || []); }).catch(function(){ return []; });
      })).then(function(gs){ return list.concat.apply(list, gs); });
    });
  }).then(function(list){
    /* 只保留**文件**条目（fid）。穿透后父层那些「名字带 .mp4 的文件夹」也会留在列表里，
       若一并当视频参与识别，会先占掉集号，把真正的视频挤成「未识别」（v393 真机踩中）。 */
    return list.map(function(it){ var sz = it.s || 0; return { fid: it.fid ? String(it.fid) : null, name: it.n || it.name || '', cid: (it.cid || '').toString(), s: sz, size: sz, _season: it._season || 0 }; }).filter(function(it){ return it.fid && it.name; });
  });
}
function auto115StepTvCleanupFiles(t){
  if (!auto115WriteEnter(t, 'move')) return Promise.resolve(null);
  auto115Set(t, 'move', 'running', '正在识别并清除无关文件…');
  if (!t.offlineDirCid && !t.noFolder){ auto115Set(t, 'move', 'fail', '文件夹没定位到，点「重试」再试一次'); auto115Finish(t); return Promise.resolve(null); }
  return auto115StepTvGetItems(t).then(function(items){
    var plan = auto115TvPlan((auto115TaskDoc(t) || {}).filmTitle, items, Auto115Core.seasonOfDir(t.offlineDirName));
    if (!plan.renames.length){ auto115Set(t, 'move', 'fail', '没有可识别的视频文件，点「重试」'); auto115Finish(t); return null; }
    t.tvPlan = plan;
    var delIds = plan.deleteFids.filter(Boolean);
    if (!delIds.length){ auto115Set(t, 'move', 'ok', '没有无关文件，保留 ' + plan.renames.length + ' 个文件'); return auto115StepTvRenameVideos(t); }
    auto115Set(t, 'move', 'running', '保留 ' + plan.renames.length + ' 个文件，正在删除 ' + delIds.length + ' 项无关文件…');
    var parent = t.noFolder ? C115_DEFAULT_DIR_CID : t.offlineDirCid;
    /* v356 期三收口：删除统一走 ExecPlan（op:'del' 条目按 pid 分组批删，返回错误消息） */
    return auto115ExecPlan(t, delIds.map(function(f){ return { op: 'del', fid: f, pid: parent }; })).then(function(errMsg){
      if (errMsg){ auto115Set(t, 'move', 'fail', errMsg); auto115Finish(t); return null; }
      auto115Set(t, 'move', 'ok', '已清除 ' + delIds.length + ' 项无关文件，保留 ' + plan.renames.length + ' 个文件');
      return auto115StepTvRenameVideos(t);
    });
  }).catch(function(e){ auto115Set(t, 'move', 'fail', (e && e.message) ? e.message : '网络错误'); auto115Finish(t); return null; });
}
function auto115StepTvRenameVideos(t){
  if (!auto115WriteEnter(t, 'rename')) return Promise.resolve(null);
  /* 期三第 2 刀：本节点 = 判分季 → 建季夹 → 改名 → 冲突感知移入 → 未识别归拢 → 收尾。
     原 mkdir2（建季夹）/ move2（移入季夹）两节点并入此处；两函数保留仅供存量任务兼容分发。 */
  auto115Set(t, 'rename', 'running', '正在整理：判分季、建季夹…');
  var plan = t.tvPlan;
  if (!plan || !plan.renames.length){ auto115Set(t, 'rename', 'fail', '没有可整理的文件'); auto115Finish(t); return Promise.resolve(null); }
  var seasons = {};
  plan.renames.forEach(function(r){ var m = r.name.match(/S(\d{2})E/); if (m) seasons[m[1]] = true; });
  var seasonNums = Object.keys(seasons).sort();
  /* v401：番号包（plan.av）没有 SxxExx，不算失败——平铺改名归位即可 */
  if (!seasonNums.length && !plan.av){ auto115Set(t, 'rename', 'fail', '未能识别季号'); auto115Finish(t); return Promise.resolve(null); }
  var need = auto115TvNeedSeasonSplit(plan);
  if (!need.split){ t.tvFlat = true; t.tvSeasonMap = null; }
  else t.tvFlat = false;
  var execRenames = function(){
    var needRename = plan.renames.filter(function(r){ return r.orig !== r.name; }).length;
    var vids = plan.renames.filter(function(r){ return Auto115Core.isVideoName(r.name); });
    auto115Set(t, 'rename', 'running', plan.av ? '正在按番号重命名视频…' : (t.tvFlat ? need.reason + '，' : '') + '正在按 SxxExx 规则重命名视频/字幕…');
    /* v354 期二：改名统一走 ExecPlan（tvPlan 条目补 op:'rename'）
       v522：改名完成即把 rename 步收口为「已改名为：X/等名称」，归位/移动落到独立的 place 步 */
    return auto115ExecPlan(t, plan.renames.map(function(r){ r.op = 'rename'; return r; }), { mode: 'rename' }).then(function(){
      auto115Set(t, 'rename', 'ok', needRename
        ? auto115RenameMsg((vids[0] || plan.renames[0]).name, vids.length)
        : '文件名已符合规则，无需改名');
      return auto115TvMovePhase(t, 'place');
    });
  };
  if (t.tvFlat) return execRenames();
  auto115Set(t, 'rename', 'running', '正在新建季文件夹…');
  var parentPromise;
  if (t.tvRootCid){
    /* 并入同名剧集夹（cleanup 阶段发现）或单文件剧集：季文件夹建在已确定的剧集根内 */
    parentPromise = Promise.resolve(t.tvRootCid);
  } else if (t.noFolder){
    parentPromise = auto115EnsureTvRoot((auto115TaskDoc(t) || {}).filmTitle).then(function(cid){ if (!cid) throw new Error('创建剧集根文件夹失败'); t.tvRootCid = cid; return cid; });
  } else {
    if (!t.offlineDirCid){ parentPromise = Promise.reject(new Error('父文件夹没定位到')); }
    else { parentPromise = Promise.resolve(t.offlineDirCid); }
  }
  return parentPromise.then(function(parent){
    var p = Promise.resolve({});
    seasonNums.forEach(function(s){
      p = p.then(function(map){
        return auto115EnsureSeasonFolder(parent, parseInt(s, 10)).then(function(cid){
          if (!cid) throw new Error('创建 S' + s + ' 失败');
          map[s] = cid; return map;
        });
      });
    });
    return p.then(function(map){
      t.tvSeasonMap = map;
      return execRenames();
    });
  }).catch(function(e){ auto115Set(t, 'rename', 'fail', (e && e.message) ? e.message : '网络错误'); auto115Finish(t); return null; });
}
function auto115StepTvMkdirSeasons(t){
  if (!auto115WriteEnter(t, 'mkdir2')) return Promise.resolve(null);
  auto115Set(t, 'mkdir2', 'running', '正在判断是否分季…');
  var plan = t.tvPlan;
  if (!plan || !plan.renames.length){ auto115Set(t, 'mkdir2', 'fail', '没有可整理的文件'); auto115Finish(t); return Promise.resolve(null); }
  var seasons = {};
  plan.renames.forEach(function(r){ var m = r.name.match(/S(\d{2})E/); if (m) seasons[m[1]] = true; });
  var seasonNums = Object.keys(seasons).sort();
  if (!seasonNums.length){ auto115Set(t, 'mkdir2', 'fail', '未能识别季号'); auto115Finish(t); return Promise.resolve(null); }
  var need = auto115TvNeedSeasonSplit(plan);
  var flatName = t.finalDirName || auto115TvDirName((auto115TaskDoc(t) || {}).filmTitle);
  if (!need.split){
    /* 不分季：文件统一放在剧集根文件夹（命名仍带 SxxExx），跳过建季文件夹 */
    t.tvFlat = true;
    t.tvSeasonMap = null;
    auto115Set(t, 'mkdir2', 'skip', need.reason + '，文件统一放在「' + flatName + '」');
    return auto115StepTvRenameVideos(t);
  }
  t.tvFlat = false;
  auto115Set(t, 'mkdir2', 'running', '正在新建季文件夹…');
  var parentPromise;
  if (t.tvRootCid){
    /* 并入同名剧集夹（cleanup 阶段发现）或单文件剧集：季文件夹建在已确定的剧集根内 */
    parentPromise = Promise.resolve(t.tvRootCid);
  } else if (t.noFolder){
    parentPromise = auto115EnsureTvRoot((auto115TaskDoc(t) || {}).filmTitle).then(function(cid){ if (!cid) throw new Error('创建剧集根文件夹失败'); t.tvRootCid = cid; return cid; });
  } else {
    if (!t.offlineDirCid){ parentPromise = Promise.reject(new Error('父文件夹没定位到')); }
    else { parentPromise = Promise.resolve(t.offlineDirCid); }
  }
  return parentPromise.then(function(parent){
    var p = Promise.resolve({});
    seasonNums.forEach(function(s){
      p = p.then(function(map){
        return auto115EnsureSeasonFolder(parent, parseInt(s, 10)).then(function(cid){
          if (!cid) throw new Error('创建 S' + s + ' 失败');
          map[s] = cid; return map;
        });
      });
    });
    return p.then(function(map){
      t.tvSeasonMap = map;
      auto115Set(t, 'mkdir2', 'ok', '已新建 ' + seasonNums.length + ' 个季文件夹：' + seasonNums.map(function(s){ return 'S' + s; }).join('、'));
      return auto115StepTvRenameVideos(t);
    });
  }).catch(function(e){ auto115Set(t, 'mkdir2', 'fail', (e && e.message) ? e.message : '网络错误'); auto115Finish(t); return null; });
}
/* 把一批已改好名的文件移入目标文件夹：目标里已有同名文件时——大小相同视为同一文件直接跳过，
   大小不同则目标名加 .2 避免撞名。返回 Promise<{moved, skipped}> */
function auto115MoveInto(t, jobs, targetCid, opts){
  var res = { moved: 0, skipped: 0 };
  return auto115ListDir(targetCid).then(function(list){
    /* v395：先按 fid 认出「已经在目标夹里」的文件（例：文件本来就在剧集根、只是要改名）。
       这类绝不发起移动——115 对「移到当前所在目录」可能返回 state:false，会被下面的校验
       当成移动失败误报。already 记入 skipped（文案仍是「跳过 N 个已存在的相同文件」）。 */
    var at = {};
    (list || []).forEach(function(it){ if (it && it.fid) at[String(it.fid)] = 1; });
    var restJobs = [], already = 0;
    (jobs || []).forEach(function(j){
      if (j && j.fid && at[String(j.fid)]) already++; else restJobs.push(j);
    });
    /* 冲突决策（同名同大小跳过 / 不同加 .2）单点实现在 Auto115Core.planMoveJobs */
    var plan = Auto115Core.planMoveJobs(restJobs, list || []);
    res.skipped = plan.skipped + already;
    var todo = plan.todo;
    res.moved = todo.length;
    if (!todo.length) return res;
    return auto115ApplyRenames(t, todo, targetCid, undefined, opts).then(function(){ return res; });
  });
}
/* 剧集临时夹里的「遗留文件」：tvPlan 认不出集号但被保留的视频/字幕（v256 起不删不改名）。
   按约定**留在原夹不动**——夹里还有遗留文件时，并入收尾就不再删除临时夹。 */
function auto115TvLeftoverJobs(t, plan){
  if (!t.offlineDirCid || t.offlineDirCid === C115_DEFAULT_DIR_CID) return Promise.resolve([]);
  return auto115ListDir(t.offlineDirCid).then(function(list){
    /* 套层结构同样穿透，嵌在子夹里的遗留文件也要能看到（否则删夹时陪葬） */
    return auto115FlattenSubDirs(t, list);
  }).then(function(left){
    var done = {};
    (plan.renames || []).forEach(function(r){ done[String(r.fid)] = 1; });
    (plan.deleteFids || []).forEach(function(f){ done[String(f)] = 1; });
    return (left || []).filter(function(it){
      if (!it || !it.fid || done[String(it.fid)]) return false;
      var nm = it.n || it.name || '';
      return auto115IsVideoName(nm) || auto115IsSubtitle(nm);
    }).map(function(it){
      var nm = it.n || it.name || '';
      return { fid: String(it.fid), name: nm, orig: nm, size: it.s || 0 };
    });
  });
}
/* v531：剧集并入收尾——只删「确认空」的临时夹。列目录偶发失败（风控/网络）时再查一次，
   两次都失败就保守保留，绝不基于一次失败的列表删东西。 */
function auto115TvCleanTmpIfEmpty(t, plan){
  var clean = function(){
    return auto115TvLeftoverJobs(t, plan).then(function(leftJobs){
      if (leftJobs.length) return null;
      return auto115RemoveTmpDir(t).then(function(){ return null; });
    });
  };
  return clean().catch(function(){ return clean().catch(function(){ return null; }); });
}
/* 剧集平铺收尾：把「搬空了的子文件夹」删掉（如原有的 Outlander.S01–S05 老季夹——
   里面的视频已全部搬到剧集根）。只删**空夹**：里面还留着文件（遗留/认不出的）一律不动。 */
function auto115RemoveEmptySubDirs(t, dirCid){
  if (!dirCid || dirCid === C115_DEFAULT_DIR_CID) return Promise.resolve(null);
  return auto115ListDir(dirCid).then(function(list){
    var subs = (list || []).filter(function(it){ return it && it.cid && !it.fid; });
    if (!subs.length) return null;
    return Promise.all(subs.map(function(s){
      return auto115ListDir(s.cid).then(function(inner){
        if (inner && inner.length) return null;                    // 还有东西 → 保留
        return auto115DeleteBatch(dirCid, [String(s.cid)]).catch(function(){ return null; });
      }).catch(function(){ return null; });
    })).then(function(){ return null; });
  }).catch(function(){ return null; });
}
/* v393：多选整理收尾——只删「这次收拢进来的来源夹」里已经搬空的，其它夹一律不碰。
   与 auto115RemoveEmptySubDirs 的区别：不做全目录扫描，避免误删根夹里用户自己的空文件夹。 */
function auto115DeleteEmptySrcDirs(t, box){
  var src = (t.srcCids || []).map(String).filter(Boolean);
  if (!src.length) return Promise.resolve(null);
  return auto115ListDir(box).then(function(list){
    var alive = {};
    (list || []).forEach(function(it){ if (it && it.cid) alive[String(it.cid)] = 1; });
    var todo = src.filter(function(cid){ return alive[cid]; });   /* 已不在根里的（重试/已删）跳过 */
    return Promise.all(todo.map(function(cid){
      return auto115ListDir(cid).then(function(inner){
        if (inner && inner.length) return null;                    // 还有遗留（认不出的素材）→ 保留
        return auto115DeleteBatch(box, [cid]).catch(function(){ return null; });
      }).catch(function(){ return null; });
    }));
  }).catch(function(){ return null; });
}
function auto115StepTvMoveVideos(t){
  /* 兼容壳（期三第 2 刀）：仅供存量任务在 move2 节点续跑；新任务的移入由改名节点内的
     auto115TvMovePhase 直接接力，不再单独占一个任务卡节点 */
  if (!auto115WriteEnter(t, 'move2')) return Promise.resolve(null);
  return auto115TvMovePhase(t, 'move2');
}
/* 移入执行段（原 move2 主体）：stepKey 决定状态写到哪个步骤——新任务写 rename（合并节点），存量任务写 move2 */
function auto115TvMovePhase(t, stepKey){
  auto115Set(t, stepKey, 'running', '正在整理文件位置…');
  var plan = t.tvPlan, map = t.tvSeasonMap;
  if (!plan){ auto115Set(t, stepKey, 'fail', '缺少整理计划'); auto115Finish(t); return Promise.resolve(null); }
  var flatName = t.finalDirName || auto115TvDirName((auto115TaskDoc(t) || {}).filmTitle);
  var rootCid = t.tvRootCid;
  /* 未识别集号的视频：整条移入「未识别」文件夹，绝不臆造 SxxExx（iOS / PC 两端一致，v336） */
  var unrecPromise = Promise.resolve(null);
  if (plan.unrecognized && plan.unrecognized.length && rootCid){
    unrecPromise = auto115EnsureDir(rootCid, Auto115Core.UNRECOGNIZED_DIR).then(function(uncid){
      if (!uncid) return null;
      var jobs = plan.unrecognized.map(function(u){ return { fid: u.fid, name: u.name, orig: u.orig || u.name, size: u.size }; });
      return auto115MoveInto(t, jobs, uncid, { step: stepKey });
    }).catch(function(){ return null; });
  }
  return unrecPromise.then(function(){
  /* 不分季模式：文件统一平铺到剧集根文件夹（命名仍带 SxxExx）。
     注意文件可能嵌在根下的子文件夹里（v271 穿透扫描后种子套层很常见），
     所以**不能因为「目标=当前夹」就跳过**——照常发起移动，planMoveJobs 会把
     已在目标里同名同大小的文件自动跳过，只有真正嵌在子夹里的才会搬上来。 */
  if (t.tvFlat){
    var flatTarget = t.tvRootCid || (t.noFolder ? C115_DEFAULT_DIR_CID : t.offlineDirCid);
    if (!flatTarget || !plan.renames.length){
      auto115Set(t, stepKey, 'skip', '没有需要移动的文件');
      auto115Finish(t);
      return Promise.resolve(null);
    }
    if (t.noFolder){
      /* 散装剧集本来就在根目录且已改好名，无需移动 */
      auto115Set(t, stepKey, 'skip', '文件已在云下载根目录，无需移动');
      auto115Finish(t);
      return Promise.resolve(null);
    }
    var flatJobs = plan.renames.map(function(r){ return { fid: r.fid, name: r.name, orig: r.name, size: r.size }; });
    return auto115MoveInto(t, flatJobs, flatTarget, { step: stepKey }).then(function(res){
      /* moved=0：文件本来就都在剧集根（原地改名后同名同大小被跳过）→ 换个说法避免误导 */
      auto115Set(t, stepKey, 'ok', res.moved
        ? ('已把 ' + res.moved + ' 个文件放到「' + flatName + '」' + (res.skipped ? ('（跳过 ' + res.skipped + ' 个已存在的相同文件）') : ''))
        : ('文件已在「' + flatName + '」内，无需移动' + (res.skipped ? ('（核对 ' + res.skipped + ' 个文件）') : '')));
      auto115Finish(t);
      /* 收尾：把搬空了的老季文件夹（Outlander.S01 等）删掉；里面还有遗留文件的不动 */
      var tidy = auto115RemoveEmptySubDirs(t, t.offlineDirCid);
      /* 并入同名剧集夹：v531 用带重试的空夹清理，列目录偶发失败不再静默留下空夹 */
      if (t.tvMergeCid) return tidy.then(function(){ return auto115TvCleanTmpIfEmpty(t, plan); });
      if (t.noFolder) return auto115RemoveTmpDir(t).then(function(){ return null; });
      return Promise.resolve(null);
    }).catch(function(e){ auto115Set(t, stepKey, 'fail', (e && e.message) ? e.message : '网络错误'); auto115Finish(t); return null; });
  }
  if (!map){ auto115Set(t, stepKey, 'fail', '缺少季文件夹信息'); auto115Finish(t); return Promise.resolve(null); }
  var bySeason = {};
  plan.renames.forEach(function(r){
    var m = r.name.match(/S(\d{2})E/);
    if (!m) return;
    var s = m[1], cid = map[s];
    if (cid){ (bySeason[s] = bySeason[s] || []).push({ fid: r.fid, name: r.name, orig: r.name, size: r.size }); }
  });
  var seasonKeys = Object.keys(bySeason);
  if (!seasonKeys.length){ auto115Set(t, stepKey, 'fail', '没有可移动的文件'); auto115Finish(t); return Promise.resolve(null); }
  /* 逐季移入：季夹里已有同名文件时——大小相同视为同一文件跳过，大小不同加 .2 避免撞名 */
  var moved = 0, skipped = 0;
  var p = Promise.resolve();
  seasonKeys.forEach(function(s){
    p = p.then(function(){
      return auto115MoveInto(t, bySeason[s], map[s], { step: stepKey }).then(function(res){ moved += res.moved; skipped += res.skipped; });
    });
  });
  return p.then(function(){
    auto115Set(t, stepKey, 'ok', '已移入 ' + moved + ' 个文件到对应季文件夹' + (skipped ? ('（跳过 ' + skipped + ' 个已存在的相同文件）') : ''));
    auto115Finish(t);
    /* 并入同名剧集夹：v531 用带重试的空夹清理，列目录偶发失败不再静默留下空夹 */
    if (t.tvMergeCid) return auto115TvCleanTmpIfEmpty(t, plan);
    return Promise.resolve(null);
  }).catch(function(e){ auto115Set(t, stepKey, 'fail', (e && e.message) ? e.message : '网络错误'); auto115Finish(t); return null; });
  });
}
/* 步骤「修改标题文件夹」（方案 B 第 4 步）已并入 auto115StepCleanup 的 TV 分支；
   TvRenameFolder 保留为空壳仅为兼容旧重试分发，不再被调用。 */
/* 子文件夹穿透（v270，v271 起**始终下钻**）：115 离线的种子常是「种子名/内层夹/视频」的套层结构，
   只扫一层会漏掉嵌套的视频/字幕，且顶层有视频时子夹里也可能藏着次清晰度或合集里的其他片子。
   因此无论顶层有没有视频，都下钻子文件夹（最多 3 层、每层最多 10 个夹）把内容合并进工作列表；
   后续保留/删除/改名全部按 fid 操作，不受层级影响。EXCLUDE 名字的子夹（sample/预告…）不下钻。 */
function auto115FlattenSubDirs(t, list, depth, season){
  depth = depth || 0;
  list = list || [];
  if (depth >= 3) return Promise.resolve(list);
  var EXCL = Auto115Core.TECH_JUNK_RE;   // v368 统一清洗名单；特典/花絮夹改为下钻（v366 有内容素材约定）
  var subs = list.filter(function(it){ return it && it.cid && !it.fid && !EXCL.test(it.n || it.name || ''); });
  if (!subs.length) return Promise.resolve(list);
  return Promise.all(subs.slice(0, 10).map(function(s){
    /* v365：穿透时记住「来源季夹」的季号（S01/S02/第二季…），带给夹内文件供 tvPlan 定季，
       避免多季打平后同集号互相挤占（此前刺客伍六七 S01~S03 打平，32 个文件只认出 10 个）；
       更深层若又出现季夹名则覆盖（更具体），否则继承上层 */
    var ssn = Auto115Core.seasonOfDir(s.n || s.name || '') || season || 0;
    return auto115ListDir(s.cid).then(function(inner){
      var tagged = ssn ? (inner || []).map(function(it){ var o = Object.assign({}, it); o._season = ssn; return o; }) : inner;
      return auto115FlattenSubDirs(t, tagged, depth + 1, ssn);
    }).catch(function(){ return []; });
  })).then(function(inners){
    var merged = list.slice();
    inners.forEach(function(inner){ merged = merged.concat(inner || []); });
    return merged;
  });
}
/* 步骤4：清理文件夹内容——保留主视频（多 part 全保留），删除其余全部（含 sample/子文件夹）。
   只对该文件夹的「子项」发起删除，绝不删除文件夹本身；根目录保护双保险。 */
/* 单磁力电影：清除完无关文件后若保留多条视频（合集/系列），系列反查（v336，与多磁力共用 planMovieNames）。
   把保留的多视频当「伪磁力」传入，命中系列部名则逐条按部名改名；否则不动（沿用默认 .cdN）。
   结果以 fid→名称 / fid→扩展名 暂存到 t 上，供 auto115StepRename 取用。 */
/* v349：合集 ID 自愈——v348 之前识别的影片资料里没有 collectionId，用户未必会手动「刷新」。
   整理遇到合集包时自动查一次 TMDB 补上（优先用 tmdbId 直查详情；老文档没有 tmdbId 就按标题+年份搜索），
   查到后立即落库，之后不再重复请求。查不到返回 ''（调用方按无合集处理）。 */
function auto115EnsureCollectionId(doc){
  if (doc.collectionId) return Promise.resolve(doc.collectionId);
  if (doc.type === 'tv') return Promise.resolve('');   // 剧集没有合集概念
  return Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    var opts = { ownKey: res[0] || '', workerBase: state.magnetWorker || DEFAULT_WORKER, code: res[1] || '' };
    if (doc.tmdbId) return NfoCore.tmdbRequest('/movie/' + doc.tmdbId, { language: 'zh-CN' }, opts);
    var params = { language: 'zh-CN', query: doc.filmTitle };
    if (doc.year) params.primary_release_year = doc.year;
    return NfoCore.tmdbRequest('/search/movie', params, opts).then(function(s){
      var r = (s && s.results && s.results[0]) || null;
      return r ? NfoCore.tmdbRequest('/movie/' + r.id, { language: 'zh-CN' }, opts) : null;
    });
  }).then(function(d){
    var cid = (d && d.belongs_to_collection && d.belongs_to_collection.id) ? String(d.belongs_to_collection.id) : '';
    if (cid){ doc.collectionId = cid; if (d && d.id) doc.tmdbId = String(d.id); auto115Save(); }
    return cid;
  }).catch(function(){ return ''; });
}
function auto115MoviePrepMultiParts(t, keep, others){
  var doc = auto115TaskDoc(t) || {};
  others = others || [];
  /* v347：合集保护留下的其他视频也参与反查（此前只反查主视频多 part，合集里的其他部永远留原夹）。
     主视频批保持 planMovieNames 整批语义；其他视频逐条匹配，命中才搬，认不出的维持保护不动。 */
  if (!((keep && keep.length >= 2) || others.length >= 1)) return Promise.resolve(null);
  /* v349：collectionId 缺失时自愈补查（老影片不用手动刷新） */
  return auto115EnsureCollectionId(doc).then(function(cid){
    if (!cid) return null;
    var ms = keep.concat(others).map(function(it){ return { dirName: it.n || it.name || '', title: it.n || it.name || '' }; });
    return auto115FetchCollectionParts(cid).then(function(coll){
      if (!coll || !coll.parts || !coll.parts.length) return null;
      var parts = coll.parts;
      /* 主视频批：维持 v336 整批语义（全部命中按部名，任一落空回退后缀） */
      var keepMs = ms.slice(0, keep.length);
      var keepPlan = Auto115Core.planMovieNames(keepMs, { filmTitle: doc.filmTitle, collectionId: cid, parts: parts });
      var nameMap = {}, extMap = {};
      keep.forEach(function(it, i){
        var fid = String(it.fid);
        var ext = (/\.[a-z0-9]+$/i.exec(it.n || it.name || '') || ['.mp4'])[0];
        nameMap[fid] = keepMs[i].renameTo || doc.filmTitle;
        extMap[fid] = ext;
      });
      /* 其他视频：逐条反查；本片自己的部先占坑——其他视频命中它说明只是本片的另一版本，维持保护不搬 */
      var used = {};
      var selfPart = Auto115Core.matchCollectionPart({ dirName: doc.filmTitle, title: doc.filmTitle }, parts, {});
      if (selfPart) used[selfPart.id || selfPart.title] = true;
      var oNameMap = {}, oExtMap = {};
      others.forEach(function(it, j){
        var m = ms[keep.length + j];
        var part = Auto115Core.matchCollectionPart(m, parts, used);
        if (!part) return;
        used[part.id || part.title] = true;
        var fid = String(it.fid);
        var ext = (/\.[a-z0-9]+$/i.exec(it.n || it.name || '') || ['.mp4'])[0];
        oNameMap[fid] = part.title; oExtMap[fid] = ext;
      });
      t._keepPartNames = nameMap; t._keepExts = extMap;
      t._otherPartNames = oNameMap; t._otherExts = oExtMap;
      /* v351：合集归夹——识别成功（主批按部名 或 有其他部命中）且 TMDB 有合集名时，
         在云下载根下确保「合集名」文件夹并记到任务上，rename 把主视频与命中的其他部都归进去 */
      if (coll.name && (keepPlan.mode === 'series' || Object.keys(oNameMap).length)){
        var dirName = sanitizeName(Auto115Core.stripCollTag(coll.name));
        if (dirName){
          return auto115EnsureDir(C115_DEFAULT_DIR_CID, dirName).then(function(ccid){
            if (ccid){ t._collDirCid = String(ccid); t._collDirName = dirName; }
            return null;
          }).catch(function(){ return null; });
        }
      }
      return null;
    });
  });
}
/* v347：反查命中的合集其他视频 → 按各自部名改名，平铺搬到云下载根目录。
   返回 { jobs, moved }；无映射/全未命中返回 null（其余视频维持合集保护留原夹）。 */
/* 词干归一：去扩展名、小写、分隔符归一（v350 字幕认领用） */
function auto115SubStem(n){
  return String(n || '').replace(/\.[a-z0-9]+$/i, '').toLowerCase().replace(/[\s._\-]+/g, ' ').trim();
}
function auto115OtherPartJobs(t){
  var oNameMap = t._otherPartNames || null; t._otherPartNames = null;
  var oExtMap = t._otherExts || null; t._otherExts = null;
  if (!oNameMap || !t.keptOthers || !t.keptOthers.length) return null;
  /* v351：合集归夹——命中的部带 pid 移进合集夹（_collDirCid 在改名函数里先读走主视频用，这里消费掉） */
  var collCid = t._collDirCid || null; t._collDirCid = null;
  t._collDirName = null;
  var jobs = [], moved = {};
  var otherSubs = t.otherSubs || []; t.otherSubs = null;
  t.keptOthers.forEach(function(o){
    var fid = String(o.fid);
    var nm = oNameMap[fid];
    if (!nm) return;
    var ext = (oExtMap && oExtMap[fid]) || (/\.[a-z0-9]+$/i.exec(o.name || '') || ['.mp4'])[0];
    jobs.push({ fid: fid, name: nm + ext, orig: o.name, size: o.size || 0, pid: collCid });
    moved[fid] = true;
    /* v350：该部的字幕跟随搬出（清理阶段按词干认领的 otherSubs） */
    for (var si = 0; si < otherSubs.length; si++){
      var s = otherSubs[si];
      if (String(s.host) !== fid) continue;
      jobs.push({ fid: s.fid, name: Auto115Core.subNameForVideo(nm + ext, s.name), orig: s.name, size: s.size || 0, pid: collCid });
    }
  });
  if (!jobs.length) return null;
  return { jobs: jobs, moved: moved };
}
/* v347：其他视频搬出后收缩合集保护名单——只剩未命中的继续守临时夹（守卫语义不变） */
function auto115PruneKeptOthers(t, moved){
  if (!moved || !t.keptOthers) return 0;
  var rest = t.keptOthers.filter(function(o){ return !moved[String(o.fid)]; });
  var n = t.keptOthers.length - rest.length;
  t.keptOthers = rest;
  t.keptOtherVideos = rest.length;
  return n;
}
function auto115StepMove(t){
  if (!auto115WriteEnter(t, 'move')) return Promise.resolve(null);
  if (t.noFolder){ auto115Set(t, 'move', 'skip', '单文件落地，无需清理'); return auto115StepRename(t); }
  if (!t.offlineDirCid || t.offlineDirCid === C115_DEFAULT_DIR_CID){ auto115Set(t, 'move', 'fail', '文件夹没定位到，点「重试」再试一次'); auto115Finish(t); return Promise.resolve(null); }
  auto115Set(t, 'move', 'running', '正在扫描文件夹内容…');
  return auto115ListDir(t.offlineDirCid).then(function(list){
    /* 始终穿透子文件夹（种子套层结构，顶层有视频也可能有嵌套内容） */
    return auto115FlattenSubDirs(t, list);
  }).then(function(list){
    /* 相关夹并入（v345）：同一部片多次离线落在多个夹时，夹名含标题的其他夹内容一并参选，
       选片/版本/分碟逻辑照常处理；目标影片夹按名字排除。 */
    var _doc = auto115TaskDoc(t) || {};
    var exCids = {}; exCids[String(t.offlineDirCid)] = 1;
    var exNames = {}; exNames[sanitizeName(_doc.filmTitle || '')] = 1;
    if (_doc.filmTitle) exNames[_doc.filmTitle] = 1;
    return auto115FindRelatedDirs(_doc.filmTitle, exCids, exNames).then(function(rel){
      if (!rel.length) return list;
      t._relatedCids = rel.map(function(r){ return r.cid; });
      return Promise.all(rel.map(function(r){
        return auto115ListDir(r.cid).then(function(l2){ return auto115FlattenSubDirs(t, l2 || []); }).catch(function(){ return []; });
      })).then(function(gs){ return list.concat.apply(list, gs); });
    });
  }).then(function(list){
    var vids = list.filter(function(it){ return it && it.fid && auto115IsVideoName(it.n || it.name || ''); });
    if (!vids.length){ auto115Set(t, 'move', 'fail', '这个文件夹里没有视频'); auto115Finish(t); return null; }
    // 收集字幕文件（不删除，后续跟随主视频一起规范命名）
    var subs = list.filter(function(it){ return it && it.fid && !auto115IsVideoName(it.n || it.name || '') && auto115IsSubtitle(it.n || it.name || ''); });
    t.subInfos = subs.map(function(it){ return { fid: String(it.fid), name: it.n || it.name || '', lang: Auto115Core.subLang(it.n || it.name || '') }; });
    var subFids = (t.subInfos || []).map(function(s){ return s.fid; });
    // 排除明显非正片（宽名单 core.MOVIE_EXCLUDE_RE：含花絮/特典），不参与主视频候选
    var EXCLUDE = Auto115Core.MOVIE_EXCLUDE_RE;
    var mainCands = vids.filter(function(it){ return !EXCLUDE.test(it.n || it.name || ''); });
    var pool = mainCands.length ? mainCands : vids;
    // 强信号优先：番号（AV）走归一化子串（番号独特性强）；标题/原始标题（影片）走整词边界匹配（v262 修 V2），
    // 「赌神2.1080p」不再命中「赌神」——标题后面紧跟数字/字母视为续集，不算本片。
    var normDvd = auto115Norm((auto115TaskDoc(t) || {}).dvdId);
    var _ctx0 = auto115TaskDoc(t) || {};
    var titleList = [_ctx0.filmTitle, _ctx0.originalTitle].filter(Boolean);
    function strongHit(it){
      var nm = it.n || it.name || '';
      if (normDvd && auto115Norm(nm).indexOf(normDvd) >= 0) return true;
      if (!normDvd && titleList.length && Auto115Core.titleHit(nm, titleList)) return true;
      return false;
    }
    var keep;
    var secondPick = null;  // 次清晰度版本（v269）：跟随主视频一起改名（标题.年份.720p），最多 1 个
    var lowDelFids = {};    // 第三档及以下的清晰度（v263）：最多保留两个清晰度，其余删掉
    var strong = pool.filter(strongHit);
    if (strong.length){
      keep = strong;
      /* 强命中不止一个时分两种情况：
         ① 全部带分碟标记（cd/disc/dvd/part/碟/盘 + 数字）→ 真分碟，维持 .cdN 行为；
         ② 没带分碟标记、且清晰度混档 → 这不是分碟，是一部片的多个版本：
            最高清当主视频，次清晰度跟随改名保留（「最多保留两个清晰度，选最清晰的」），
            更低清晰度的删掉——否则「赌神.1080p.mkv + 赌神.720p.mkv」会被改名成 赌神.cd1/cd2，
            播放器当成一张碟的两半。同一清晰度有多个文件时维持原判重/分碟逻辑。 */
      if (strong.length > 1){
        var allParts = strong.every(function(it){ return Auto115Core.partMark(it.n || it.name || ''); });
        if (!allParts){
          var byRank = {}, bestRank = 0;
          strong.forEach(function(it){
            var r = Auto115Core.qualityRank(it.n || it.name || '');
            (byRank[r] = byRank[r] || []).push(it);
            if (r > bestRank) bestRank = r;
          });
          var ranks = Object.keys(byRank).map(Number).filter(function(r){ return r > 0; }).sort(function(a, b){ return b - a; });
          if (ranks.length >= 2){
            keep = byRank[bestRank].slice().sort(function(a, b){ return auto115VidSize(b) - auto115VidSize(a); });
            secondPick = byRank[ranks[1]].slice().sort(function(a, b){ return auto115VidSize(b) - auto115VidSize(a); })[0];
            for (var ri = 2; ri < ranks.length; ri++){
              byRank[ranks[ri]].forEach(function(it){ lowDelFids[String(it.fid)] = true; });
            }
          }
        }
      }
    }
    else {
      // 多 part 分组（cd/disc/part/尾随数字），同组 ≥2 视为一部片的分碟，全部保留
      var groups = {};
      pool.forEach(function(it){ var b = auto115PartBase(it.n || it.name || ''); (groups[b] = groups[b] || []).push(it); });
      var partKeys = Object.keys(groups).filter(function(b){ return groups[b].length >= 2; });
      if (partKeys.length){ keep = []; partKeys.forEach(function(b){ keep = keep.concat(groups[b]); }); }
      else { keep = [ pool.slice().sort(function(a, b){ return auto115VidSize(b) - auto115VidSize(a); })[0] ]; }
      /* 弱命中也能配对次清晰度（v269 修「zjz6 夹里 720p 没识别」）：视频名是拼音缩写、命中不了标题时，
         主视频按体积当选；此时看其余视频——名字主干与主视频一致（去掉清晰度/水印后相同）且清晰度
         明确更低 → 取最清晰的一档当次清晰度版本，跟随主视频一起改名搬出，不再当「其他视频」原地留着 */
      if (keep.length === 1){
        var mainNm = keep[0].n || keep[0].name || '';
        var mainR = Auto115Core.qualityRank(mainNm);
        if (mainR > 0){
          pool.forEach(function(it){
            if (keep.indexOf(it) >= 0) return;
            var nm2 = it.n || it.name || '';
            var r2 = Auto115Core.qualityRank(nm2);
            if (r2 > 0 && r2 < mainR && Auto115Core.sameQualityVersion(mainNm, nm2)){
              if (!secondPick || r2 > Auto115Core.qualityRank(secondPick.n || secondPick.name || '')) secondPick = it;
            }
          });
        }
      }
    }
    keep.sort(function(a, b){ return auto115VidSize(b) - auto115VidSize(a); });
    /* V1 修复：keep 判重——名称归一相同、或体积字节完全一致（差 < 1）视为同一文件的重复副本，
       只保留体积最大的那 1 个，其余进删除清单（不再当成 .cd1/.cd2 分碟，也不能落进合集保护通道）。 */
    var dedup = [], dupFids = [];
    for (var di = 0; di < keep.length; di++){
      var cand = keep[di];
      var candNm = auto115Norm(cand.n || cand.name || '');
      var candSz = auto115VidSize(cand);
      var isDup = false;
      for (var dj = 0; dj < dedup.length; dj++){
        var d2 = dedup[dj];
        var d2Nm = auto115Norm(d2.n || d2.name || '');
        if ((candNm && d2Nm && candNm === d2Nm) || (candSz > 0 && Math.abs(auto115VidSize(d2) - candSz) < 1)){ isDup = true; break; }
      }
      if (isDup){ if (cand.fid) dupFids.push(String(cand.fid)); }
      else dedup.push(cand);
    }
    keep = dedup;
    t.keepFids = keep.map(function(it){ return String(it.fid); });
    var v = keep[0];
    t.videoFid = String(v.fid); t.videoName = v.n || v.name || ''; t.videoSize = auto115VidSize(v);
    /* 次清晰度版本：记下 fid/名字/体积，rename 时跟随主视频一起改名搬出（标题.年份.720p），不算「其他视频」 */
    t.secondVersion = secondPick ? { fid: String(secondPick.fid), name: secondPick.n || secondPick.name || '', size: auto115VidSize(secondPick) } : null;
    /* 待删：① 明确非正片的视频（sample/预告/特典/花絮…）② 非视频非字幕文件 ③ 明确垃圾名的子文件夹。
       合集保护（v260）：没被选为主视频、名字里也没有排除词的【视频文件一律保留不删】——
       它很可能是合集包里的另一部片（如「赌神 2部全」里的赌神2），删掉就是真丢片。 */
    var adThreshold = Auto115Core.adSizeThreshold(auto115VidSize(keep[0]));   // 广告视频阈值（随主视频大小浮动）
    var delIds = [], keptVids = 0, keptOthers = [];
    for (var i = 0; i < list.length; i++){
      var it = list[i];
      if (!it) continue;
      var nmz = it.n || it.name || '';
      if (it.fid){
        if (t.keepFids.indexOf(String(it.fid)) >= 0 || subFids.indexOf(String(it.fid)) >= 0) continue;
        if (dupFids.indexOf(String(it.fid)) >= 0){ delIds.push(String(it.fid)); continue; }   // 判重出的重复副本 → 删
        if (lowDelFids[String(it.fid)]){ delIds.push(String(it.fid)); continue; }             // 第三档及以下清晰度 → 删（最多保留两个清晰度）
        if (t.secondVersion && String(it.fid) === t.secondVersion.fid) continue;               // 次清晰度版本跟随改名，不算其他视频
        if (auto115IsVideoName(nmz) && !Auto115Core.TECH_JUNK_RE.test(nmz)){
          var sz = auto115VidSize(it);
          // 远小于主视频（< 主视频×20%，夹在 5MB–50MB）→ 大概率是广告/片头/水印片 → 删；
          // 阈值算不出来（0）或取不到体积 → 一律保留，不冒险
          if (adThreshold > 0 && sz > 0 && sz < adThreshold){ delIds.push(String(it.fid)); continue; }
          keptVids++;
          /* 记下 fid/名字/体积：rename 收尾看到夹里还有这类视频就**不删临时夹**（v267 约定：
             其他视频留在原文件夹不动，只搬主视频） */
          keptOthers.push({ fid: String(it.fid), name: nmz, size: sz || 0 });
          continue;   // 合集保护：保留
        }
        /* v402 元数据伴随（标题.nfo / 标题-poster.jpg / 标题-fanart.jpg…）：不删，
           记下来 rename 时跟随主视频一起搬进最终文件夹（临时夹随后整体删除，留下=丢） */
        if (Auto115Core.isMetaCompanion(nmz)){ (t.metaCompanions = t.metaCompanions || []).push({ fid: String(it.fid), name: nmz }); continue; }
        delIds.push(String(it.fid));
      }
      else if (it.cid){ if (String(it.cid) !== C115_DEFAULT_DIR_CID && Auto115Core.TECH_JUNK_RE.test(nmz)) delIds.push(String(it.cid)); }
    }
    t.keptOtherVideos = keptVids;
    t.keptOthers = keptOthers;
    /* v350：其他视频的字幕不跟主片走——按词干认领摘出存 t.otherSubs，rename 时随各自视频搬出；
       没摘走的才跟主片改名（合集包里别部的字幕不再被主片劫走） */
    if (keptOthers.length){
      var _oStems = {};
      keptOthers.forEach(function(o){ _oStems[auto115SubStem(o.name)] = String(o.fid); });
      var _mainSubs = [];
      t.otherSubs = [];
      (t.subInfos || []).forEach(function(s){
        var host = _oStems[auto115SubStem(s.name)];
        if (host) t.otherSubs.push({ fid: s.fid, name: s.name, size: s.size || 0, host: host });
        else _mainSubs.push(s);
      });
      t.subInfos = _mainSubs;
    }
    /* v392 多选整理（影片）：来源分别在几个子夹里，先把要留的文件提到容器根，
       后面完全按「单夹整理」改名（否则文件会被原地改名，仍留在原来的子夹里） */
    var pullToBox = function(){
      if (t.multiBox !== 'film') return Promise.resolve(null);
      var ids = keep.map(function(it){ return String(it.fid); })
        .concat((t.subInfos || []).map(function(s){ return String(s.fid); }));
      if (t.secondVersion && t.secondVersion.fid) ids.push(String(t.secondVersion.fid));
      (t.metaCompanions || []).forEach(function(c){ ids.push(c.fid); });   /* v402 元数据伴随一并提到容器根 */
      ids = ids.filter(function(id, i){ return id && ids.indexOf(id) === i; });
      return auto115MoveAllInto(ids, t.offlineDirCid);
    };
    var subCount = (t.subInfos || []).length;
    var keptMsg = keptVids ? ('，另保留 ' + keptVids + ' 个其他视频（可能是合集，未删除）') : '';
    if (!delIds.length){ auto115Set(t, 'move', 'ok', '只有 ' + keep.length + ' 个视频' + (subCount ? '、' + subCount + ' 个字幕' : '') + keptMsg + '，无需清理'); return auto115MoviePrepMultiParts(t, keep, keptOthers).then(pullToBox).then(function(){ return auto115StepRename(t); }); }
    auto115Set(t, 'move', 'running', '保留 ' + keep.length + ' 个视频' + (subCount ? '、' + subCount + ' 个字幕' : '') + keptMsg + '，正在删除其余 ' + delIds.length + ' 项…');
    return auto115DeleteBatch(t.offlineDirCid, delIds).then(function(errMsg){
      if (errMsg){ auto115Set(t, 'move', 'fail', errMsg); auto115Finish(t); return null; }
      auto115Set(t, 'move', 'ok', '已清理 ' + delIds.length + ' 项，保留 ' + keep.length + ' 个视频（' + auto115Size(t.videoSize) + '）');
      return auto115MoviePrepMultiParts(t, keep, keptOthers).then(pullToBox).then(function(){ return auto115StepRename(t); });
    });
  }).catch(function(e){
    auto115Set(t, 'move', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
/* 批量进回收站：fid[i] 数组形式，分批每批 50 个；pid=所在父目录 */
function auto115DeleteBatch(parentCid, ids){
  var chunks = [];
  for (var i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  var p = Promise.resolve('');
  chunks.forEach(function(chunk){
    p = p.then(function(err){
      if (err) return err;
      var parts = [];
      for (var k = 0; k < chunk.length; k++) parts.push('fid[' + k + ']=' + encodeURIComponent(chunk[k]));
      parts.push('pid=' + encodeURIComponent(parentCid));
      return auto115Post('https://webapi.115.com/rb/delete', parts.join('&')).then(function(res){
        var d = res.d || {};
        return (res.ok && (d.state === true || d.errno === 0)) ? '' : auto115ErrText(d, res, '删除失败');
      });
    });
  });
  return p;
}
/* 并入目标：同影片下已有「完成态且有最终文件夹」的任务——多磁力同一部片 → 并入同一文件夹。
   返回 { cid, name }；并入过的任务（finalDirCid）优先用最终文件夹，而非已删除的临时文件夹 */
function auto115FindMergeTarget(t){
  var ts = (auto115TaskDoc(t) && auto115TaskDoc(t).tasks) || [];
  for (var i = 0; i < ts.length; i++){
    var p = ts[i];
    if (!p || p.id === t.id) continue;
    var dirCid = p.finalDirCid || p.offlineDirCid;
    var dirName = p.finalDirName || p.offlineDirName || '';
    if (p.noFolder || !dirCid || !dirName) continue;
    if (dirCid === t.offlineDirCid || dirCid === C115_DEFAULT_DIR_CID) continue;
    var sc = auto115GetStep(p, 'cleanup');
    if (sc.state === 'ok' || sc.state === 'skip') return { cid: dirCid, name: dirName };
  }
  return null;
}
/* 影片文件夹：按名字在云下载根下找，没有就建一个（供「散装视频并入」/「上传 NFO」使用） */
function auto115EnsureFilmFolder(name){
  return auto115FindDir(C115_DEFAULT_DIR_CID, name).then(function(d){
    return (d && d.cid) ? String(d.cid) : auto115Mkdir(name);
  });
}
/* 在云下载根目录里找出属于本片的散装视频：优先用之前任务记下的 fid，否则按标题相似度挑一个 */
function auto115FindFlatVideo(doc){
  var D = doc || auto115Doc;
  var titles = auto115TidyTitles(D);
  if (!titles.length) return Promise.resolve('');
  if (D && D.flatVideoFid) return Promise.resolve(String(D.flatVideoFid));
  return auto115ListDir(C115_DEFAULT_DIR_CID).then(function(list){
    var vids = (list || []).filter(function(it){ return it && it.fid && auto115IsVideoName(it.n || it.name || ''); });
    var best = '', bs = 0;
    for (var i = 0; i < vids.length; i++){
      var s = Auto115Core.tidyScore(vids[i].n || vids[i].name || '', titles, D && D.year);
      if (s > bs){ bs = s; best = String(vids[i].fid); }
    }
    return (best && bs >= Auto115Core.TIDY_ACCEPT) ? best : '';
  });
}
/* 文件夹里没有视频时，把根目录的散装视频收进来（先传 NFO 建好文件夹、影片后到的场景）。
   每个任务只试一次（t._pulled），避免反复列目录死循环。 */
function auto115PullFlatVideo(t){
  if (t._pulled) return Promise.resolve(false);
  if (!t.offlineDirCid || t.offlineDirCid === C115_DEFAULT_DIR_CID) return Promise.resolve(false);
  t._pulled = true;
  return auto115FindFlatVideo(auto115TaskDoc(t)).then(function(vfid){
    if (!vfid) return false;
    return auto115Post('https://webapi.115.com/files/move', 'fid=' + encodeURIComponent(vfid) + '&pid=' + encodeURIComponent(t.offlineDirCid)).then(function(res){
      var d = res.d || {};
      if (!(res.ok && (d.state === true || d.errno === 0))) return false;
      var D = auto115TaskDoc(t);
      if (D){ D.flatVideoFid = ''; D.flatVideoName = ''; }
      auto115Set(t, 'move', 'running', '已把云下载里的视频收进文件夹');
      return true;
    });
  }).catch(function(){ return false; });
}
/* 合集保护保下来的其他视频（赌神2 等）按约定**留在原文件夹不动**——只搬主视频，
   不把不相关视频一起搬出来。临时夹里还有这类视频时，rename 收尾就不再删除临时夹
   （删了它们就跟着进回收站）；夹里只剩主视频/已清空的才照常删。 */
function auto115HasKeptOthers(t){ return !!(t.keptOthers && t.keptOthers.length); }
/* 次清晰度版本（同片的 720p/1080p 双版本）的改名任务：影片 → 标题.年份.720p（清晰度取自原文件名），
   AV → 番号.720p。跟随主视频一起搬出。 */
function auto115SecondVersionJob(t){
  var sv = t.secondVersion;
  if (!sv || !sv.fid) return null;
  var e = (/\.[a-z0-9]+$/i.exec(sv.name) || ['.mp4'])[0];
  var sq = Auto115Core.qualityTag(sv.name);
  var D = auto115TaskDoc(t);
  if (D && D.dvdId){
    return { fid: sv.fid, name: D.dvdId + (sq ? ('.' + sq) : '') + e, orig: sv.name, size: sv.size || 0 };
  }
  return { fid: sv.fid, name: auto115MovieVideoName(sv.name, auto115TaskDoc(t)) + e, orig: sv.name, size: sv.size || 0 };
}
/* 步骤5：视频改名。
   有番号（AV）→ 番号.ext（多 part → 番号.cd1.ext / 番号.cd2.ext）
   无番号（影片）→ 标题.原始标题.年份.ext（无年份/无原始标题 → 仅标题；标题=原始标题 → 标题.年份）
   多 part 全部改名并保留；并入模式先移入已有文件夹再按占用加 .A/.B 后缀。 */
function auto115StepRename(t){
  if (!auto115WriteEnter(t, 'rename')) return Promise.resolve(null);
  if (auto115TaskIsTv(t)) return auto115StepTvRenameVideos(t);
  /* 平铺普通影片：不进文件夹，改好名直接放云下载根目录 */
  if (!t.external && !auto115MovieLayout(auto115TaskDoc(t)).folder) return auto115StepRenameFlat(t);
  if (t.external){
    if (!t.targetName){ auto115Set(t, 'rename', 'skip', '未填目标名称，保留 115 原始文件名'); auto115Finish(t); return Promise.resolve(null); }
  }
  var ext = (/\.[a-z0-9]+$/i.exec(t.videoName || '') || ['.mp4'])[0];
  var baseName = t.external ? auto115ExternalBaseName(t) : ((auto115TaskDoc(t) || {}).dvdId ? auto115TaskDoc(t).dvdId : auto115MovieVideoName(t.videoName, auto115TaskDoc(t)));
  if (!baseName){ auto115Set(t, 'rename', 'fail', '缺少名称信息，没法自动改名'); auto115Finish(t); return Promise.resolve(null); }
  var keep = (t.keepFids && t.keepFids.length) ? t.keepFids.slice() : (t.videoFid ? [t.videoFid] : []);
  if (!keep.length){ auto115Set(t, 'rename', 'fail', '未定位到视频文件，请重试'); auto115Finish(t); return Promise.resolve(null); }
  /* 单磁力电影多视频系列反查（v336）：命中系列部名的逐条按部名改名；用完即清，避免污染后续单次改名 */
  var partNameMap = t._keepPartNames || null; t._keepPartNames = null;
  var partExtMap = t._keepExts || null; t._keepExts = null;
  /* v351：合集归夹——主视频与命中的其他部一起进合集夹（先读走，OtherPartJobs 里会消费掉） */
  var collDirCid = t._collDirCid || null; t._collDirCid = null;
  var collDirName = t._collDirName || null; t._collDirName = null;
  var othersJob = auto115OtherPartJobs(t);   /* v347：反查命中的合集其他视频（按部名改名→平铺云下载根目录） */
  var multi = keep.length > 1;
  /* v403：多选整理影片夹容器 = 最终夹（同 cleanup 的保护），不找历史并入目标 */
  var prev;
  if (t.external) prev = null;
  else if (t.tidy && t.multiBox === 'film') prev = { cid: t.offlineDirCid, name: t.offlineDirName };
  else prev = (t.forcedMergeCid ? { cid: t.forcedMergeCid, name: t.finalDirName }
    : (collDirCid ? { cid: collDirCid, name: collDirName } : auto115FindMergeTarget(t)));
  if (prev){
    t.finalDirCid = prev.cid;
    t.finalDirName = prev.name;
    auto115Set(t, 'rename', 'running', '并入文件夹「' + prev.name + '」…');
    return auto115ListDir(prev.cid).then(function(list){
      var stems = {};
      for (var i = 0; i < list.length; i++){ var nm = String(list[i].n || ''); stems[nm.replace(/\.[a-z0-9]+$/i, '').toLowerCase()] = list[i].s || 0; }
      /* 目标夹已存在同目标名且大小相同的视频 → 同一文件（多为重试），直接清临时夹收尾。
         注意 stems 的 key 是无扩展名词干（下面冲突循环也是 stem 语义），此前用全名查永远是 undefined，判重从未生效过 */
      if (!multi && keep.length === 1 && t.videoSize != null){
        var dupSize = stems[baseName.toLowerCase()];
        if (dupSize != null && Math.abs((t.videoSize || 0) - dupSize) < 1){
          t.videoName = baseName + ext;
          auto115Set(t, 'rename', 'ok', auto115RenameMsg(t.videoName, 1));
          auto115PlaceDone(t, '文件已在「' + prev.name + '」中，跳过重复移动');
          /* 次清晰度版本仍要改名并入；夹里还有合集保留下来的其他视频 → 临时夹整体保留不动 */
          var dupSvJob = auto115SecondVersionJob(t);
          var dupSv = dupSvJob ? auto115ExecPlan(t, auto115PlanMoves([dupSvJob]), { targetCid: prev.cid }) : Promise.resolve(null);
          return dupSv.then(function(){
            var afterDup = function(){
              /* v402：元数据伴随也并入目标夹再收尾（临时夹随后会被整体删除） */
              var metaJobs = (t.metaCompanions || []).map(function(c){ return { fid: c.fid, name: c.name, size: 0 }; });
              var metaP = metaJobs.length ? auto115ExecPlan(t, auto115PlanMoves(metaJobs), { targetCid: prev.cid }).catch(function(){ return null; }) : Promise.resolve(null);
              return metaP.then(function(){
                if (auto115HasKeptOthers(t)){ auto115Finish(t); return null; }
                return auto115RemoveTmpDir(t).then(function(){ auto115Finish(t); return null; });
              });
            };
            /* v347：合集其他视频照搬（失败不阻塞，维持保护） */
            if (othersJob) return auto115ExecPlan(t, auto115PlanMoves(othersJob.jobs), { targetCid: C115_DEFAULT_DIR_CID }).then(function(){ auto115PruneKeptOthers(t, othersJob.moved); }).catch(function(){ return null; }).then(afterDup);
            return afterDup();
          });
        }
      }
      var jobs = keep.map(function(fid, i){
        if (partNameMap && partNameMap[fid]){
          var pe = (partExtMap && partExtMap[fid]) || ext;
          return { fid: fid, name: partNameMap[fid] + pe, size: t.videoSize };
        }
        var suffix = multi ? ('.cd' + (i + 1)) : '';
        var cand = baseName + suffix, k = 0;
        while (stems[cand.toLowerCase()] != null){
          k++;
          if (k > 26){ auto115Set(t, 'rename', 'fail', '同名文件太多啦，去 115 手动整理一下'); auto115Finish(t); return null; }
          cand = baseName + '.' + String.fromCharCode(64 + k) + suffix;
        }
        return { fid: fid, name: cand + ext, size: t.videoSize };
      });
      if (jobs.indexOf(null) >= 0){ return null; }
      var subJobs = (t.subInfos || []).map(function(s){ return { fid: s.fid, name: Auto115Core.subNameForVideo(jobs[0].name, s.name), orig: s.name, size: 0 }; });
      var svJob = auto115SecondVersionJob(t);
      /* v402 元数据伴随跟随并入目标夹（名字已是最终形态；重名同大小会被 planMoveJobs 跳过） */
      var metaJobs = (t.metaCompanions || []).map(function(c){ return { fid: c.fid, name: c.name, size: 0 }; });
      var allJobs = jobs.concat(subJobs).concat(svJob ? [svJob] : []).concat(metaJobs);
      var conflictPlan = Auto115Core.planMoveJobs(allJobs, list || []);
      jobs = conflictPlan.todo;
      var subCount = (t.subInfos || []).length;
      return auto115ExecPlan(t, auto115PlanMoves(jobs), { targetCid: prev.cid }).then(function(){
        t.videoName = jobs[0].name;
        var afterMain = function(movedN){
          auto115Set(t, 'rename', 'ok', auto115RenameMsg(jobs[0].name, keep.length));
          auto115PlaceDone(t, '已移入「' + prev.name + '」'
            + (multi || subCount ? (' ' + jobs.length + ' 个文件') : '')
            + (conflictPlan.skipped ? ('（' + conflictPlan.skipped + ' 个已存在相同文件，跳过）') : '')
            + (movedN ? ('；合集其他 ' + movedN + ' 部已归入合集文件夹') : '')
            + (auto115HasKeptOthers(t) ? ('；' + t.keptOtherVideos + ' 部未识别为合集，保留原夹') : ''));
          /* 只搬主视频（含字幕）；反查没命中的其他视频维持保护 → 临时夹也不删 */
          if (auto115HasKeptOthers(t)){ auto115Finish(t); return null; }
          return auto115RemoveTmpDir(t).then(function(){ auto115Finish(t); return null; });
        };
        /* v347：合集其他视频按部名搬出（v351 起带 pid 归入合集夹；失败不阻塞主流程，维持保护） */
        if (othersJob){
          return auto115ExecPlan(t, auto115PlanMoves(othersJob.jobs), { targetCid: collDirCid || C115_DEFAULT_DIR_CID }).then(function(){
            return afterMain(auto115PruneKeptOthers(t, othersJob.moved));
          }).catch(function(){ return afterMain(0); });
        }
        return afterMain(0);
      });
    }).catch(function(e){
      auto115Set(t, 'rename', 'fail', (e && e.message) ? e.message : '网络错误');
      auto115Finish(t); return null;
    });
  }
  var jobs = keep.map(function(fid, i){
    if (partNameMap && partNameMap[fid]){
      var pe = (partExtMap && partExtMap[fid]) || ext;
      return { fid: fid, name: partNameMap[fid] + pe, size: t.videoSize };
    }
    var suffix = multi ? ('.cd' + (i + 1)) : '';
    return { fid: fid, name: baseName + suffix + ext, size: t.videoSize };
  });
  if (jobs.length) jobs[0].orig = t.videoName; /* 首个视频的当前名，供同名跳过比对 */
  // 字幕跟随主视频一起规范命名
  var subJobs = (t.subInfos || []).map(function(s){ return { fid: s.fid, name: Auto115Core.subNameForVideo(jobs[0].name, s.name), orig: s.name, size: 0 }; });
  var svJobPlain = auto115SecondVersionJob(t);
  /* v402：非并入场景元数据伴随已在最终夹内（cleanup 把临时夹改名成了影片夹），嵌套子夹里的提到根 */
  var metaJobsPlain = (t.metaCompanions || []).map(function(c){ return { fid: c.fid, name: c.name, size: 0 }; });
  var allJobs = jobs.concat(subJobs).concat(svJobPlain ? [svJobPlain] : []).concat(metaJobsPlain);
  var conflictPlan = Auto115Core.planMoveJobs(allJobs, []);
  jobs = conflictPlan.todo;
  var subCount = (t.subInfos || []).length;
  var needRename = jobs.filter(function(j){ return j.orig == null || j.orig !== j.name; }).length;
  auto115Set(t, 'rename', 'running', needRename ? ('正在改名为：' + jobs[0].name + (multi ? (' 等 ' + jobs.length + ' 个文件') : (subCount ? (' 等 ' + (jobs.length) + ' 个文件') : ''))) : '正在核对文件名…');
  var afterRenameNoPrev = function(movedN){
    t.videoName = jobs[0].name;
    auto115Set(t, 'rename', 'ok', auto115RenameMsg(jobs[0].name, keep.length));
    auto115PlaceDone(t, '文件已整理到「' + (t.offlineDirName || '影片文件夹') + '」'
      + (multi || subCount ? (' ' + jobs.length + ' 个文件') : '')
      + (movedN ? ('；合集其他 ' + movedN + ' 部已按片名归档') : ''));
    return auto115RemoveTmpDir(t).then(function(){ auto115Finish(t); return null; });
  };
  /* 主视频改名后，v347 合集其他视频搬出（失败不阻塞主流程，维持保护） */
  return auto115ExecPlan(t, auto115PlanMoves(jobs)).then(function(){
    if (!othersJob) return afterRenameNoPrev(0);
    return auto115ExecPlan(t, auto115PlanMoves(othersJob.jobs), { targetCid: C115_DEFAULT_DIR_CID }).then(function(){
      return afterRenameNoPrev(auto115PruneKeptOthers(t, othersJob.moved));
    }).catch(function(){ return afterRenameNoPrev(0); });
  }).catch(function(e){
    auto115Set(t, 'rename', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
/* 平铺单影片的第 6 步：视频改好名后直接放「云下载」根目录（不套文件夹），
   离线落地的临时文件夹在视频移出后随即删掉。命名规则与文件夹内一致（番号 / 标题.原名.年份）。 */
function auto115StepRenameFlat(t){
  var ext = (/\.[a-z0-9]+$/i.exec(t.videoName || '') || ['.mp4'])[0];
  var baseName = auto115MovieVideoName(t.videoName, auto115TaskDoc(t));
  if (!baseName){ auto115Set(t, 'rename', 'fail', '缺少名称信息，没法自动改名'); auto115Finish(t); return Promise.resolve(null); }
  var keep = (t.keepFids && t.keepFids.length) ? t.keepFids.slice() : (t.videoFid ? [t.videoFid] : []);
  if (!keep.length){ auto115Set(t, 'rename', 'fail', '未定位到视频文件，请重试'); auto115Finish(t); return Promise.resolve(null); }
  var multi = keep.length > 1;
  /* v347：主视频多 part 也接系列反查（此前平铺分支没接，命中只能落 .cdN）+ 合集其他视频搬运 */
  var partNameMap = t._keepPartNames || null; t._keepPartNames = null;
  var partExtMap = t._keepExts || null; t._keepExts = null;
  /* v351：合集归夹——平铺分支的主视频也进合集夹（先读走，OtherPartJobs 里会消费掉） */
  var collDirCid = t._collDirCid || null; t._collDirCid = null;
  var collDirName = t._collDirName || null; t._collDirName = null;
  var othersJob = auto115OtherPartJobs(t);
  auto115Set(t, 'rename', 'running', t.noFolder && !collDirCid ? '正在核对文件名…' : (collDirCid ? '正在移入合集文件夹…' : '正在把视频移到云下载…'));
  return auto115ListDir(collDirCid || C115_DEFAULT_DIR_CID).then(function(list){
    var stems = {}, i;
    for (i = 0; i < (list || []).length; i++){
      var it = list[i];
      if (!it) continue;
      /* 只跟「文件」撞名：文件夹不参与（临时离线夹改名后马上会删掉，不该把视频挤成 .A） */
      if (!it.fid) continue;
      /* 自己不跟自己撞名（重试时视频可能已在根目录且已改好名） */
      if (keep.indexOf(String(it.fid)) >= 0) continue;
      var nm = String(it.n || '');
      stems[nm.replace(/\.[a-z0-9]+$/i, '').toLowerCase()] = it.s || 0;
    }
    /* V3 修复：云下载根目录已有「同目标名 + 大小一致」的视频 → 是同一文件（重复整理/重试），
       直接跳过不再造副本（以前会改名成 赌神.A.mp4 多存一份）。stems 的 key 是无扩展名词干。 */
    if (!multi && keep.length === 1 && t.videoSize > 0){
      var dupSize = stems[baseName.toLowerCase()];
      if (dupSize != null && Math.abs(t.videoSize - dupSize) < 1){
        t.videoName = baseName + ext;
        if (!collDirCid){ t.flatVideoFid = keep[0]; t.flatVideoName = t.videoName; }
        auto115Set(t, 'rename', 'ok', auto115RenameMsg(t.videoName, 1));
        auto115PlaceDone(t, '云下载已有同名同大小文件，跳过重复移动');
        /* 次清晰度版本仍要改名搬到根目录；夹里还有合集保留下来的其他视频 → 临时夹整体保留不动 */
        var dupSvJob = auto115SecondVersionJob(t);
        var dupSv = dupSvJob ? auto115ExecPlan(t, auto115PlanMoves([dupSvJob]), { targetCid: collDirCid || (t.noFolder ? null : C115_DEFAULT_DIR_CID) }) : Promise.resolve(null);
        return dupSv.then(function(){
          var afterDupFlat = function(){
            if (!t.noFolder && auto115HasKeptOthers(t)){ auto115RefreshDerived(); auto115Finish(t); return null; }
            return auto115RemoveTmpDir(t).then(function(){ auto115RefreshDerived(); auto115Finish(t); return null; });
          };
          /* v347：合集其他视频照搬（失败不阻塞，维持保护） */
          if (othersJob) return auto115ExecPlan(t, auto115PlanMoves(othersJob.jobs), { targetCid: C115_DEFAULT_DIR_CID }).then(function(){ auto115PruneKeptOthers(t, othersJob.moved); }).catch(function(){ return null; }).then(afterDupFlat);
          return afterDupFlat();
        });
      }
    }
    var jobs = keep.map(function(fid, idx){
      if (partNameMap && partNameMap[fid]){
        /* v347：命中系列部名 → 按部名（同样走防撞循环） */
        var pe = (partExtMap && partExtMap[fid]) || ext;
        var cand = partNameMap[fid], k = 0;
        while (stems[cand.toLowerCase()] != null){
          k++;
          if (k > 26) throw new Error('同名文件太多啦，去 115 手动整理一下');
          cand = partNameMap[fid] + '.' + String.fromCharCode(64 + k);
        }
        stems[cand.toLowerCase()] = 0;
        return { fid: fid, name: cand + pe };
      }
      var suffix = multi ? ('.cd' + (idx + 1)) : '';
      var cand = baseName + suffix, k = 0;
      while (stems[cand.toLowerCase()] != null){
        k++;
        if (k > 26) throw new Error('同名文件太多啦，去 115 手动整理一下');
        cand = baseName + '.' + String.fromCharCode(64 + k) + suffix;
      }
      stems[cand.toLowerCase()] = 0;
      return { fid: fid, name: cand + ext };
    });
    if (jobs.length) jobs[0].orig = t.videoName;   /* 首个视频的当前名，供同名跳过比对 */
    // 字幕跟随主视频一起规范命名（平铺到云下载根目录或只改名）
    var subJobs = (t.subInfos || []).map(function(s){
      var subBase = Auto115Core.subNameForVideo(jobs[0].name, s.name).replace(/\.[a-z0-9]+$/i, '');
      var subExt = (/\.[a-z0-9]+$/i.exec(s.name) || [''])[0];
      var cand = subBase, k = 0;
      while (stems[cand.toLowerCase()] != null){
        k++;
        if (k > 26) throw new Error('同名字幕太多啦，去 115 手动整理一下');
        cand = subBase + '.' + String.fromCharCode(64 + k);
      }
      stems[cand.toLowerCase()] = 0;
      return { fid: s.fid, name: cand + subExt, orig: s.name };
    });
    jobs = jobs.concat(subJobs);
    /* 次清晰度版本跟随主视频一起改名搬到根目录（标题.年份.720p） */
    var svJobFlat = auto115SecondVersionJob(t);
    if (svJobFlat) jobs = jobs.concat([svJobFlat]);
    var subCount = (t.subInfos || []).length;
    /* noFolder（散装视频本来就在根目录）只改名不移动；其余先移到根目录再改名。
       v351：合集识别成功 → 主视频连同字幕移进合集夹（noFolder 也要移动） */
    var target = collDirCid || (t.noFolder ? null : C115_DEFAULT_DIR_CID);
    t.finalDirCid = collDirCid || C115_DEFAULT_DIR_CID;
    t.finalDirName = collDirCid ? collDirName : '';
    return auto115ExecPlan(t, auto115PlanMoves(jobs), { targetCid: target }).then(function(){
      t.videoName = jobs[0].name;
      if (!collDirCid){ t.flatVideoFid = keep[0]; t.flatVideoName = jobs[0].name; }
      var afterMainFlat = function(movedN){
        auto115Set(t, 'rename', 'ok', auto115RenameMsg(jobs[0].name, keep.length));
        var msg = collDirCid ? ('已移入合集文件夹「' + collDirName + '」')
          : (t.noFolder ? '文件已在云下载根目录' : '已移到云下载');
        if (multi || subCount) msg += ' ' + jobs.length + ' 个文件';
        if (movedN) msg += '；合集其他 ' + movedN + ' 部已归入合集文件夹';
        if (!t.noFolder && auto115HasKeptOthers(t)) msg += '；' + t.keptOtherVideos + ' 部未识别为合集，保留原夹';
        auto115PlaceDone(t, msg);
        /* 反查没命中的其他视频维持保护 → 临时夹也不删 */
        if (!t.noFolder && auto115HasKeptOthers(t)){ auto115RefreshDerived(); auto115Finish(t); return null; }
        return auto115RemoveTmpDir(t).then(function(){ auto115RefreshDerived(); auto115Finish(t); return null; });
      };
      /* v347：合集其他视频按部名搬出（v351 起带 pid 归入合集夹；失败不阻塞主流程，维持保护） */
      if (othersJob){
        return auto115ExecPlan(t, auto115PlanMoves(othersJob.jobs), { targetCid: collDirCid || C115_DEFAULT_DIR_CID }).then(function(){
          return afterMainFlat(auto115PruneKeptOthers(t, othersJob.moved));
        }).catch(function(){ return afterMainFlat(0); });
      }
      return afterMainFlat(0);
    });
  }).catch(function(e){
    auto115Set(t, 'rename', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
/* ============ 多磁力任务流（v336）：每条磁力=一集/一部，合并为一条任务 ============ */
/* 查询单条磁力的离线状态，结果写回 m.state（submitting/submitted/done/fail）与 m.probes */
function auto115QueryOneMagnet(t, m){
  return auto115QueryTask(m).then(function(info){
    if (!info){
      m.probes = (m.probes || 0) + 1;
      if (m.probes >= AUTO115_PROBE_MAX) m.state = 'fail';
      return;
    }
    if (info.done){ m.offlineName = info.name || m.offlineName; m.state = 'done'; return; }
    if (info.failed){ m.state = 'fail'; return; }
    m.probes = (m.probes || 0) + 1;
    if (m.probes >= AUTO115_PROBE_MAX) m.state = 'fail';
  }).catch(function(){ m.probes = (m.probes || 0) + 1; if (m.probes >= AUTO115_PROBE_MAX) m.state = 'fail'; });
}
function auto115SubmittedMulti(t){
  var ms = Auto115Core.magnets(t);
  return ms.length && ms.every(function(m){ return m.state === 'submitted' || m.infoHash; });
}
/* 提交单条磁力（参数从 m 取，复用现有 add_task_url 逻辑） */
function auto115SubmitOneMagnet(t, m){
  m.state = 'submitting';
  var body = 'url=' + encodeURIComponent(m.magnet) + '&wp_path_id=' + encodeURIComponent(C115_DEFAULT_DIR_CID);
  var hash = auto115Btih(m.magnet);
  var pre = hash ? auto115QueryTask({ infoHash: hash }).catch(function(){ return null; }) : Promise.resolve(null);
  return pre.then(function(info){
    if (info && !info.failed){
      m.infoHash = hash; m.state = 'submitted';
      m.offlineName = info.name || m.offlineName || m.title || '';
      return;
    }
    return auto115Post('https://115.com/web/lixian/?ct=lixian&ac=add_task_url', body).then(function(res){
      var d = res.d || {};
      if (res.ok && (d.state === true || d.errcode === 10008 || (d.data && d.data.info_hash))){
        m.infoHash = ((d.info_hash || (d.data && d.data.info_hash) || auto115Btih(m.magnet)) || '').toUpperCase();
        m.offlineName = d.name || (d.data && d.data.name) || m.title || '';
        m.state = 'submitted';
        return;
      }
      m.state = 'fail';
      throw new Error(auto115ErrText(d, res, '提交失败'));
    });
  }).catch(function(e){ m.state = 'fail'; throw e; });
}
function auto115StepSubmitMulti(t){
  if (auto115SubmittedMulti(t)) return auto115BeginWait(t);
  if (auto115Submitting[t.id]){ auto115Set(t, 'submit', 'running', '正在提交到 115 云下载…'); return Promise.resolve(null); }
  auto115Submitting[t.id] = true;
  var ms = Auto115Core.magnets(t).filter(function(m){ return m.state !== 'submitted'; });
  if (!ms.length){ delete auto115Submitting[t.id]; return auto115BeginWait(t); }
  auto115Set(t, 'submit', 'running', '正在提交 ' + ms.length + ' 条磁力到 115…');
  return auto115SubmitMultiSequential(t, ms).then(function(){
    delete auto115Submitting[t.id];
    auto115Set(t, 'submit', 'ok', '已提交 ' + Auto115Core.magnets(t).length + ' 条磁力');
    return auto115BeginWait(t);
  }).catch(function(e){
    delete auto115Submitting[t.id];
    auto115Set(t, 'submit', 'fail', (e && e.message) ? e.message : '提交失败');
    auto115Finish(t); return null;
  });
}
function auto115StepWaitMulti(t, reset){
  /* v353：探测不占执行锁（节点级排队），与其他任务的写链互不阻塞 */
  var s = auto115Set(t, 'wait', 'running', '正在查询离线状态…');
  if (reset) s.probes = 0;
  var ms = Auto115Core.magnets(t);
  return Promise.all(ms.map(function(m){ return auto115QueryOneMagnet(t, m); })).then(function(){
    var done = ms.filter(function(m){ return m.state === 'done'; }).length;
    var failed = ms.filter(function(m){ return m.state === 'fail'; }).length;
    s.probes = Math.max.apply(null, ms.map(function(m){ return m.probes || 0; }).concat([0]));
    if (done === ms.length){
      auto115Set(t, 'wait', 'ok', '全部 ' + ms.length + ' 条磁力离线完成');
      return auto115StepMkdirMulti(t);
    }
    if (failed > 0 && done > 0){
      /* 部分完成：已 done 的继续定位/整理；fail 的（死种）留待单独重试 */
      auto115Set(t, 'wait', 'ok', done + '/' + ms.length + ' 条成功，' + failed + ' 条失败（可单独重试）');
      t.partialDone = true;
      return auto115StepMkdirMulti(t);
    }
    if (failed > 0 && done === 0){
      auto115Set(t, 'wait', 'fail', ms.length + ' 条磁力均离线失败（死种）');
      auto115Finish(t); return null;
    }
    s.msg = '离线中 ' + done + '/' + ms.length + ' 已就绪';
    renderAuto115(); auto115Save();
    auto115YieldLock(t);
    auto115ScheduleProbe(t);
    return null;
  }).catch(function(e){
    auto115Set(t, 'wait', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
function auto115StepMkdirMulti(t){
  if (!auto115WriteEnter(t, 'mkdir')) return Promise.resolve(null);
  auto115Set(t, 'mkdir', 'running', '正在定位离线文件夹…');
  var ms = Auto115Core.magnets(t).filter(function(m){ return m.state === 'done' && !m.dirCid && !m.noFolder; });
  if (!ms.length){
    var allHandled = Auto115Core.magnets(t).every(function(m){ return m.dirCid || m.noFolder || m.state === 'fail'; });
    if (allHandled) return auto115StepCleanupMulti(t);
  }
  return auto115ListDir(C115_DEFAULT_DIR_CID, 'user_ptime').then(function(list){
    var folders = list.filter(function(it){ return it && it.cid && !it.fid; });
    var files = list.filter(function(it){ return it && it.fid; });
    Auto115Core.magnets(t).forEach(function(m){
      if (m.state !== 'done' || m.dirCid || m.noFolder) return;
      var base = m.createdAt || t.createdAt;
      var dir = null, f = null, i;
      if (m.offlineName){
        for (i = 0; i < folders.length; i++){ if ((folders[i].n || '') === m.offlineName){ dir = folders[i]; break; } }
      }
      if (!dir){
        for (i = 0; i < folders.length; i++){ if (auto115ItemTime(folders[i]) >= base - AUTO115_DIR_SLACK_MS){ dir = folders[i]; break; } }
      }
      if (dir){ var cid = String(dir.cid); if (cid !== C115_DEFAULT_DIR_CID){ m.dirCid = cid; m.dirName = dir.n || ''; } }
      else if (m.offlineName){
        for (i = 0; i < files.length; i++){ if ((files[i].n || '') === m.offlineName){ f = files[i]; break; } }
        if (!f){ for (i = 0; i < files.length; i++){ if (auto115ItemTime(files[i]) >= base - AUTO115_DIR_SLACK_MS){ f = files[i]; break; } } }
        if (f){ m.noFolder = true; m.videoFid = String(f.fid); m.videoName = f.n || ''; m.videoSize = Number(f.s) || 0; }
      }
    });
    var stillMissing = Auto115Core.magnets(t).filter(function(m){ return m.state === 'done' && !m.dirCid && !m.noFolder; });
    if (stillMissing.length){
      auto115Set(t, 'mkdir', 'fail', '部分磁力没找到下载内容，请重试'); auto115Finish(t); return null;
    }
    auto115Set(t, 'mkdir', 'ok', '已定位 ' + Auto115Core.magnets(t).filter(function(m){ return m.dirCid || m.noFolder; }).length + ' 个文件夹');
    return auto115StepCleanupMulti(t);
  }).catch(function(e){
    auto115Set(t, 'wait', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
function auto115StepCleanupMulti(t){
  if (!auto115WriteEnter(t, 'cleanup')) return Promise.resolve(null);
  /* 多磁力：穿透整理，不在这一步动容器/删文件 */
  var isTv = auto115TaskIsTv(t);
  auto115Set(t, 'cleanup', 'skip', isTv ? '剧集夹已存在，跳过改名' : '影片夹在「重命名」步骤创建');
  return auto115StepMoveMulti(t);
}
function auto115StepMoveMulti(t){
  if (!auto115WriteEnter(t, 'move')) return Promise.resolve(null);
  auto115Set(t, 'move', 'skip', '多磁力：只提取视频/字幕，不删除源夹文件');
  /* v338：剧集多磁力接「新建季文件夹」真节点；电影多磁力直接进合并改名 */
  if (auto115TaskIsTv(t)) return auto115StepTvMkdir2Multi(t);
  return auto115StepRenameMulti(t);
}
/* 多磁力整理计划（v338）：穿透 + 建夹 + 目标名单点计算，结果按任务 id 缓存。
   mkdir2/rename/move2 三个节点共享同一份 jobs；页面重载后缓存为空会重算
   （穿透基于源夹当前内容，幂等：已改名的会跳过改名，已移走的不再出现）。 */
var auto115MultiPlans = {};
function auto115MultiPlan(t){
  var c = auto115MultiPlans[t.id];
  if (c) return Promise.resolve(c);
  var ms = Auto115Core.magnets(t).filter(function(m){ return (m.dirCid || m.noFolder) && m.state === 'done'; });
  if (!ms.length) return Promise.resolve(null);
  var isTv = auto115TaskIsTv(t);
  var doc = auto115TaskDoc(t) || {};
  var partsPromise = (!isTv && doc.collectionId) ? auto115FetchCollectionParts(doc.collectionId) : Promise.resolve(null);
  return partsPromise.then(function(coll){
    var parts = (coll && coll.parts) || null;   /* v351：FetchCollectionParts 改回 {name, parts} */
    /* 相关夹并入（v345）：扫根目录把「夹名含标题」的其他离线夹一并当源夹穿透，
       同一部片分多次离线的内容全部归拢整理；目标夹（剧集根夹/影片夹/合集夹）按名字排除。 */
    var exCids = {}, exNames = {};
    ms.forEach(function(m){ if (m.dirCid) exCids[String(m.dirCid)] = 1; });
    var targetName = isTv ? auto115TvDirName(doc.filmTitle) : sanitizeName(doc.filmTitle || '');
    if (targetName) exNames[targetName] = 1;
    if (doc.filmTitle && doc.filmTitle !== targetName) exNames[doc.filmTitle] = 1;
    /* v351：合集名夹也是目标夹，绝不能当源夹穿透 */
    if (!isTv && coll && coll.name && sanitizeName(coll.name)) exNames[sanitizeName(coll.name)] = 1;
    return auto115FindRelatedDirs(doc.filmTitle, exCids, exNames).then(function(rel){
      var all = rel.length ? ms.concat(rel.map(function(r){
        return { dirCid: r.cid, dirName: r.name, state: 'done', _related: true, title: doc.filmTitle };
      })) : ms;
      return auto115MultiPenetrate(all, t).then(function(ms2){
        return auto115ComputeMultiTargets(t, ms2, isTv, doc, coll).then(function(jobs){
          c = { ms2: ms2, jobs: jobs || [], isTv: isTv, doc: doc };
          auto115MultiPlans[t.id] = c;
          return c;
        });
      });
    });
  });
}
/* 剧集多磁力第 6 步「新建季文件夹」：穿透磁力夹 + 建 Sxx/未识别夹（ComputeMultiTargets 内完成），
   产出改名/移入清单供后两个节点使用。 */
function auto115StepTvMkdir2Multi(t){
  if (!auto115WriteEnter(t, 'mkdir2')) return Promise.resolve(null);
  auto115Set(t, 'mkdir2', 'running', '正在穿透磁力文件夹并准备季夹…');
  return auto115MultiPlan(t).then(function(plan){
    if (!plan){ auto115Set(t, 'mkdir2', 'skip', '没有可整理的磁力'); auto115Finish(t); return null; }
    if (!plan.jobs.length){ auto115Set(t, 'mkdir2', 'ok', '无需新建季文件夹'); return auto115StepRenameMulti(t); }
    /* 从目标名里收出涉及的季号，给节点一个可读结果（单季不分夹，平铺在剧集根） */
    var seasons = {};
    plan.jobs.forEach(function(j){ var mm = /\.S(\d{2})E\d{2}/.exec(j.name || ''); if (mm) seasons[Number(mm[1])] = true; });
    var sk = Object.keys(seasons).map(Number).sort(function(a, b){ return a - b; });
    auto115Set(t, 'mkdir2', 'ok', sk.length > 1
      ? '季文件夹已就绪：' + sk.map(function(s){ return 'S' + auto115Pad2(s); }).join('、')
      : '文件夹已就绪');
    return auto115StepRenameMulti(t);
  }).catch(function(e){
    auto115Set(t, 'mkdir2', 'fail', (e && e.message) ? e.message : '准备季夹失败'); auto115Finish(t); return null;
  });
}
/* 多磁力「修改视频名称」节点：
   剧集 → 只做改名（SxxExx，在源夹内），改完接「移入对应视频」节点；
   电影 → 合并执行改名+移入影片夹（6 步表没有 move2 节点）+ 清理搬空的源夹。tbm 多磁力不进此步（仅下载）。 */
function auto115StepRenameMulti(t){
  if (!auto115WriteEnter(t, 'rename')) return Promise.resolve(null);
  if (t.tbm){ auto115Set(t, 'rename', 'skip', '磁力库任务不整理'); auto115Finish(t); return Promise.resolve(null); }
  var isTv = auto115TaskIsTv(t);
  return auto115MultiPlan(t).then(function(plan){
    if (!plan){ auto115Set(t, 'rename', 'skip', '没有可整理的磁力'); auto115Finish(t); return Promise.resolve(null); }
    if (!plan.jobs.length){ auto115Set(t, 'rename', 'ok', '无需改名'); auto115Finish(t); return null; }
    if (isTv){
      var renameJobs = plan.jobs.filter(function(j){ return j.orig !== j.name; });
      if (!renameJobs.length){ auto115Set(t, 'rename', 'ok', auto115RenameMsg(plan.jobs[0].name, plan.jobs.length)); return auto115StepMove2Multi(t); }
      auto115Set(t, 'rename', 'running', '正在按 SxxExx 改名…');
      /* v354 期二：改名/移入统一走 ExecPlan（op 条目，mode 透传） */
      return auto115ExecPlan(t, renameJobs, { mode: 'rename' }).then(function(){
        auto115Set(t, 'rename', 'ok', auto115RenameMsg(renameJobs[0].name, renameJobs.length));
        return auto115StepMove2Multi(t);
      }).catch(function(e){
        auto115Set(t, 'rename', 'fail', (e && e.message) ? e.message : '改名失败'); auto115Finish(t); return null;
      });
    }
    auto115Set(t, 'rename', 'running', '正在整理…');
    return auto115ExecPlan(t, plan.jobs).then(function(){
      /* 视频/字幕已移走，清理搬空的源文件夹（里面还剩文件则不删，避免误删） */
      var srcDirs = plan.ms2.filter(function(m){ return m._srcDirCid; }).map(function(m){ return m._srcDirCid; });
      return auto115MultiCleanEmptyDirs(srcDirs).then(function(){
        var vcnt = plan.jobs.filter(function(j){ return Auto115Core.isVideoName(j.name); }).length || 1;
        auto115Set(t, 'rename', 'ok', auto115RenameMsg(plan.jobs[0].name, vcnt));
        auto115PlaceDone(t, '已把 ' + vcnt + ' 部影片移到云下载');
        auto115Finish(t); return null;
      });
    }).catch(function(e){
      auto115Set(t, 'rename', 'fail', (e && e.message) ? e.message : '改名失败'); auto115Finish(t); return null;
    });
  }).catch(function(e){
    auto115Set(t, 'rename', 'fail', (e && e.message) ? e.message : '整理失败'); auto115Finish(t); return null;
  });
}
/* 剧集多磁力第 8 步「移入对应视频」：把改好名的文件移进季夹/剧集根，然后清理搬空的源夹 */
function auto115StepMove2Multi(t){
  if (!auto115WriteEnter(t, 'move2')) return Promise.resolve(null);
  auto115Set(t, 'move2', 'running', '正在移入对应季文件夹…');
  return auto115MultiPlan(t).then(function(plan){
    if (!plan || !plan.jobs.length){ auto115Set(t, 'move2', 'ok', '没有需要移动的文件'); auto115Finish(t); return null; }
    /* v354 期二：移入统一走 ExecPlan（mode='move'，按 job.pid 移进季夹）；step 指向本节点防进度串台 */
    return auto115ExecPlan(t, plan.jobs, { mode: 'move', step: 'move2' }).then(function(){
      var srcDirs = plan.ms2.filter(function(m){ return m._srcDirCid; }).map(function(m){ return m._srcDirCid; });
      return auto115MultiCleanEmptyDirs(srcDirs).then(function(){
        auto115Set(t, 'move2', 'ok', '已移入 ' + plan.jobs.length + ' 个文件');
        auto115Finish(t); return null;
      });
    }).catch(function(e){
      auto115Set(t, 'move2', 'fail', (e && e.message) ? e.message : '移入失败'); auto115Finish(t); return null;
    });
  }).catch(function(e){
    auto115Set(t, 'move2', 'fail', (e && e.message) ? e.message : '移入失败'); auto115Finish(t); return null;
  });
}
/* 扫云下载根目录找「标题相关夹」（v345）：同一部片/剧分多次离线会落在多个夹
   （离线任务名不同、或被旧的未整理夹占名），只整理本任务定位到的夹会漏内容。
   规则：文件夹名含完整标题（≥2 字）即相关；调用方用 exCids/exNames 排除任务已知源夹与目标夹
   （剧集根夹 / 影片夹——它们是移入的目标，绝不能当源）。失败静默返回空（不影响主流程）。 */
function auto115FindRelatedDirs(title, exCids, exNames){
  var t = (title || '').trim();
  if (!t || t.length < 2) return Promise.resolve([]);
  return auto115ListDir(C115_DEFAULT_DIR_CID).then(function(list){
    return (list || []).filter(function(it){
      if (!it || !it.cid || it.fid) return false;                    /* 只要文件夹 */
      if (exCids && exCids[String(it.cid)]) return false;            /* 本任务已定位的源夹 */
      var nm = it.n || it.name || '';
      if (exNames && exNames[nm]) return false;                      /* 目标夹名 */
      return nm.indexOf(t) >= 0;
    }).map(function(it){ return { cid: String(it.cid), name: it.n || it.name || '' }; });
  }).catch(function(){ return []; });
}
/* 多磁力穿透：把每条磁力（文件夹型）里面的视频/字幕文件提取出来，转成「视频/字幕条目」视角，
   交给 auto115ComputeMultiTargets 按 SxxExx / 影片名+后缀 命名并平铺。与单磁力剧集 auto115StepTvGetItems 一致。
   返回扁平数组（一条文件夹型磁力可能拆成 视频+字幕 多条）。无媒体可提取的文件夹保留为「整夹」兜底。 */
function auto115MultiPenetrate(ms, t){
  return Promise.all(ms.map(function(m){
    if (m.noFolder || !m.dirCid){
      return Promise.resolve([{
        kind: m.noFolder ? 'video' : 'folder',
        fid: m.videoFid || m.dirCid,
        origName: m.videoName || m.dirName,
        dirName: m.dirName, title: m.title, offlineName: m.offlineName,
        isFolder: !m.noFolder, noFolder: m.noFolder,
        _srcDirCid: m.dirCid || null
      }]);
    }
    return auto115ListDir(m.dirCid).then(function(list){
      /* auto115FlattenSubDirs 是异步（返回 Promise），必须 await 再解析视频/字幕，否则拿到的是 Promise 而非数组 */
      return auto115FlattenSubDirs(t, list || []);
    }).then(function(items){
      var vids = (items || []).filter(function(it){ return it && it.fid && auto115IsVideoName(it.n || it.name || ''); });
      var subs = (items || []).filter(function(it){ return it && it.fid && auto115IsSubtitle(it.n || it.name || ''); });
      if (!vids.length && !subs.length){
        if (m._related) return [];   /* 相关夹没媒体就不产出：不做整夹兜底，防二次执行把夹里遗留文件整夹搬走 */
        return [{ kind: 'folder', fid: m.dirCid, origName: m.dirName, dirName: m.dirName, title: m.title, offlineName: m.offlineName, isFolder: true, _srcDirCid: m.dirCid }];
      }
      var out = [];
      vids.sort(function(a, b){ return (b.s || 0) - (a.s || 0); });
      vids.forEach(function(v){
        out.push({ kind: 'video', fid: String(v.fid), origName: v.n || v.name || '', s: v.s || 0, dirName: m.dirName, title: m.title, offlineName: m.offlineName, isFolder: false, _srcDirCid: m.dirCid });
      });
      subs.forEach(function(s){
        out.push({ kind: 'sub', fid: String(s.fid), origName: s.n || s.name || '', dirName: m.dirName, title: m.title, offlineName: m.offlineName, isFolder: false, _srcDirCid: m.dirCid });
      });
      return out;
    }).catch(function(){
      return [{ kind: 'folder', fid: m.dirCid, origName: m.dirName, dirName: m.dirName, title: m.title, offlineName: m.offlineName, isFolder: true, _srcDirCid: m.dirCid }];
    });
  })).then(function(groups){ return [].concat.apply([], groups); });
}
/* 清理已搬空的磁力源文件夹：listDir 为空才 rb/delete，里面还有文件（如遗留 nfo/样本）则保留，避免误删 */
function auto115MultiCleanEmptyDirs(dirCids){
  var uniq = {}; (dirCids || []).forEach(function(c){ if (c) uniq[c] = true; });
  var cids = Object.keys(uniq);
  if (!cids.length) return Promise.resolve();
  return Promise.all(cids.map(function(cid){
    return auto115ListDir(cid).then(function(list){
      if (!list || !list.length){
        return auto115Post('https://webapi.115.com/rb/delete', 'fid=' + encodeURIComponent(cid) + '&pid=' + encodeURIComponent(C115_DEFAULT_DIR_CID)).then(function(res){
          var d = res.d || {};
          return (res.ok && (d.state === true || d.errno === 0)) ? true : null;
        }).catch(function(){ return null; });
      }
      return null;
    }).catch(function(){ return null; });
  }));
}
/* 计算每条磁力的改名+移动作业（剧集/电影分支）；返回 jobs（每条带 pid=目标父目录） */
function auto115ComputeMultiTargets(t, ms, isTv, doc, parts){
  /* ms 已是由 auto115MultiPenetrate 产出的「穿透条目」：
     视频 { kind:'video',  fid, origName, dirName, isFolder:false }
     字幕 { kind:'sub',     fid, origName, dirName, isFolder:false }
     整夹 { kind:'folder', fid, origName, dirName, isFolder:true }（无媒体可提取时兜底） */
  if (isTv){
    var showTitle = doc.filmTitle || '';
    return auto115EnsureTvRoot(showTitle).then(function(showCid){
      if (!showCid) throw new Error('创建剧集根文件夹失败');
      /* 先统计：识别到的集（分季判定）+ 未识别项数量（决定要不要建「未识别」夹）。
         季夹名季号覆盖：文件名没显式写季号（如纯数字 01.mkv）时，用磁力源夹名（如「02」）的季号，不误标 S01。 */
      var effSeason = function(m, ep){
        var s = (ep && ep.season) || 1;
        if (s === 1 && !Auto115Core.explicitSeason(m.origName || '')){
          var ds = Auto115Core.seasonOfDir(m.dirName || '');
          if (ds > 0) return ds;
        }
        return s;
      };
      /* 特殊集（番外/OVA/SP…）无集号 → S00Exx：specialAssign 单点在 core，与 tvPlan 同规则 */
      var spAsg = Auto115Core.specialAssign(ms.map(function(m){ return { fid: m.fid, name: m.origName || m.dirName || m.offlineName || '' }; }));
      var seasons = {}, vids = 0, unrec = 0;
      ms.forEach(function(m, i){
        var nm0 = m.origName || m.dirName || m.offlineName || '';
        var ep = Auto115Core.detectEpisode(nm0);
        if (ep && ep.episode){ seasons[effSeason(m, ep)] = true; vids++; }
        else if (spAsg[i].special && m.kind !== 'sub'){ seasons[0] = true; vids++; }
        else if (m.kind !== 'sub' && Auto115Core.ANIME_JUNK_RE.test(nm0)){ /* v372：OP/ED 族直接删，不计未识别（不建空夹） */ }
        else if (m.kind !== 'sub' && Auto115Core.isAdPromoVideo(nm0, m.s)){ /* v381：推广广告视频（话术+体积<5MB）直接删，不计未识别 */ }
        else unrec++;
      });
      var keys = Object.keys(seasons).map(Number).sort(function(a, b){ return a - b; });
      var needSplit = keys.length > 1 && vids >= Auto115Core.SPLIT_MIN_EPISODES;
      var seasonCidMap = {};
      var ensureSeasons = needSplit
        ? Promise.all(keys.map(function(s){
            return auto115EnsureDir(showCid, 'S' + auto115Pad2(s)).then(function(c){ seasonCidMap[s] = c; });
          }))
        : Promise.resolve(null);
      /* 仅当有未识别项时才建「未识别」夹（全识别则不建，避免多一个空文件夹） */
      var ensureUnrec = unrec > 0 ? auto115EnsureDir(showCid, Auto115Core.UNRECOGNIZED_DIR) : Promise.resolve(null);
      return Promise.all([ensureSeasons, ensureUnrec]).then(function(arr){
        var uncid = arr[1] || null;
        var jobs = [];
        ms.forEach(function(m, i){
          var ep = Auto115Core.detectEpisode(m.origName || m.dirName || m.offlineName || '');
          if (ep && ep.episode){
            var s = effSeason(m, ep), e = ep.episode;
            var base = auto115TvDirName(showTitle) + '.S' + auto115Pad2(s) + 'E' + auto115Pad2(e);
            var pid = (needSplit && seasonCidMap[s]) ? seasonCidMap[s] : showCid;
            if (m.kind === 'sub'){
              var lang = auto115SubLang(m.origName || '');
              var subExt = (/\.[a-z0-9]+$/i.exec(m.origName || '') || ['.srt'])[0];
              jobs.push({ op: 'move', fid: m.fid, name: base + (lang && lang !== 'und' ? '.' + lang : '') + subExt, orig: m.origName, pid: pid });
            } else {
              var ext = (/\.[a-z0-9]+$/i.exec(m.origName || '') || ['.mp4'])[0];
              jobs.push({ op: 'move', fid: m.fid, name: base + ext, orig: m.origName, pid: pid });
            }
          } else if (spAsg[i].special && m.kind !== 'sub'){
            /* 特殊集：S00Exx（序号在统计阶段已由 specialAssign 定好） */
            var spExt = (/\.[a-z0-9]+$/i.exec(m.origName || '') || ['.mp4'])[0];
            var spPid = (needSplit && seasonCidMap[0]) ? seasonCidMap[0] : showCid;
            jobs.push({ op: 'move', fid: m.fid, name: auto115TvDirName(showTitle) + '.S00E' + auto115Pad2(spAsg[i].ep) + spExt, orig: m.origName, pid: spPid });
        } else if (m.kind !== 'sub' && Auto115Core.ANIME_JUNK_RE.test(m.origName || m.dirName || m.offlineName || '')){
          /* v372：动漫 OP/ED 族（NCOP/NCED/OP/ED/片头/片尾…）直接删——与 tvPlan 同规则（VidHub 按 SxxExx 识别，无集号 OP/ED 不保留） */
          jobs.push({ op: 'del', fid: m.fid, name: m.origName, orig: m.origName, pid: m.dirCid || showCid });
        } else if (m.kind !== 'sub' && Auto115Core.isAdPromoVideo(m.origName || m.dirName || m.offlineName || '', m.s)){
          /* v381：推广广告视频（「更多XX下载请访问/打包下载」话术+体积<5MB 双条件）直接删——与清理环节同规则 */
          jobs.push({ op: 'del', fid: m.fid, name: m.origName, orig: m.origName, pid: m.dirCid || showCid });
        } else {
          /* 识别不到集号 → 移入「未识别」夹（无未识别夹时退回剧集根，不改名） */
          jobs.push({ op: 'move', fid: m.fid, name: m.origName, orig: m.origName, pid: uncid || showCid });
        }
        });
        return jobs;
      });
    });
  }
  /* 电影：区分后缀 / 按系列改名；穿透条目统一用 fid/origName，整夹(isFolder)不追加扩展名。
     v351：合集全命中（mode=series）→ 落点改用 TMDB 合集名文件夹；否则沿用影片名文件夹 */
  var filmTitle = doc.filmTitle || '';
  var collParts = (parts && parts.parts) ? parts.parts : null;
  var planRes = Auto115Core.planMovieNames(ms, { filmTitle: filmTitle, collectionId: doc.collectionId, parts: collParts });
  var collDirName = (planRes.mode === 'series' && parts && parts.name) ? sanitizeName(Auto115Core.stripCollTag(parts.name)) : '';
  return auto115EnsureDir(C115_DEFAULT_DIR_CID, collDirName || filmTitle).then(function(filmCid){
    if (!filmCid) throw new Error('创建影片文件夹失败');
    var jobs = [];
    ms.forEach(function(m){
      var name = m.renameTo || filmTitle;
      var ext = (/\.[a-z0-9]+$/i.exec(m.origName || '') || ['.mp4'])[0];
      jobs.push({ op: 'move', fid: m.fid, name: m.isFolder ? name : (name + ext), orig: m.origName, pid: filmCid });
    });
    return jobs;
  });
}
/* 步骤「修改文件夹名称」：把 115 离线的临时目录改名为影片标题（独立任务）；并入任务跳过。删除临时目录的逻辑由 auto115RemoveTmpDir 在 rename 后自动执行，不显示在 UI。 */
function auto115StepCleanup(t){
  if (auto115TaskIsTv(t)){
    /* 剧集流程第 4 步（方案 B）：先把容器改成剧集标题；改完调 TvCleanupFiles（第 5 步） */
    var showTitle = auto115TvDirName((auto115TaskDoc(t) || {}).filmTitle);
    if (t.noFolder){
      /* 单文件剧集：离线没有落地文件夹，在这里把剧集根目录建好（后续建季/移入都用它） */
      return auto115EnsureTvRoot((auto115TaskDoc(t) || {}).filmTitle).then(function(cid){
        if (!cid){ auto115Set(t, 'cleanup', 'fail', '创建剧集根文件夹失败'); auto115Finish(t); return null; }
        t.tvRootCid = cid; t.finalDirCid = cid; t.finalDirName = showTitle;
        auto115Set(t, 'cleanup', 'ok', '剧集根目录「' + showTitle + '」就绪');
        return auto115StepTvCleanupFiles(t);
      }).catch(function(e){
        auto115Set(t, 'cleanup', 'fail', (e && e.message) ? e.message : '网络错误');
        auto115Finish(t); return null;
      });
    }
    if (!t.offlineDirCid || t.offlineDirCid === C115_DEFAULT_DIR_CID){
      auto115Set(t, 'cleanup', 'fail', '文件夹没定位到'); auto115Finish(t); return Promise.resolve(null);
    }
    if (t.offlineDirName === showTitle){
      /* v521：文件夹名已符合 → 这个夹本身就是最终剧集夹，必须记下成果 cid，
         否则绑定投递只看 finalDirCid 会误判成散装视频而静默跳过 */
      t.tvRootCid = String(t.offlineDirCid);
      t.finalDirCid = String(t.offlineDirCid);
      t.finalDirName = showTitle;
      auto115Set(t, 'cleanup', 'skip', '文件夹名已符合，无需修改');
      return auto115StepTvCleanupFiles(t);
    }
    auto115Set(t, 'cleanup', 'running', '正在把文件夹改名为「' + showTitle + '」…');
    var body = 'fid=' + encodeURIComponent(t.offlineDirCid) + '&file_name=' + encodeURIComponent(showTitle);
    return auto115Post('https://webapi.115.com/files/edit', body).then(function(res){
      var d = res.d || {};
      if (res.ok && (d.state === true || d.errno === 0)){
        t.offlineDirName = showTitle;
        /* v521：改名成功后的夹就是成果夹，写回 cid 供绑定投递使用 */
        t.tvRootCid = String(t.offlineDirCid);
        t.finalDirCid = String(t.offlineDirCid);
        t.finalDirName = showTitle;
        auto115Set(t, 'cleanup', 'ok', '文件夹已改名为：' + showTitle);
        return auto115StepTvCleanupFiles(t);
      }
      /* 改名失败（如「该目录名称已存在」）→ 找 115 根下同名剧集文件夹，找到就并入整理 */
      return auto115FindDir(C115_DEFAULT_DIR_CID, showTitle).then(function(hit){
        if (hit && hit.cid){
          t.tvMergeCid = hit.cid; t.tvRootCid = hit.cid;
          t.finalDirCid = hit.cid; t.finalDirName = showTitle;
          auto115Set(t, 'cleanup', 'ok', '同名剧集夹已存在，将在「' + showTitle + '」内整理，完成后清理临时夹');
          return auto115StepTvCleanupFiles(t);
        }
        auto115Set(t, 'cleanup', 'fail', auto115ErrText(d, res, '改名失败'));
        auto115Finish(t); return null;
      });
    }).catch(function(e){
      auto115Set(t, 'cleanup', 'fail', (e && e.message) ? e.message : '网络错误');
      auto115Finish(t); return null;
    });
  }
  /* 单影片流程第 4 步（方案 B）：先把容器改成影片名；改完调 StepMove（第 5 步） */
  /* 普通影片（无番号、没传过 NFO）→ 不建文件夹：播放器自己能刮削，视频平铺在云下载根目录 */
  var lay = auto115MovieLayout();
  if (!t.external && !lay.folder){
    auto115Set(t, 'cleanup', 'skip', '播放器能自己识别，影片直接放云下载');
    return auto115StepMove(t);
  }
  if (t.noFolder){
    /* 散装视频（直接落在云下载根目录）+ 这部片需要文件夹（AV / 已传 NFO）→ 先把文件夹准备好，
       后面 rename 会把视频移进去（典型场景：先上传 NFO 建好了文件夹，影片后到） */
    var dirName = lay.name || (auto115TaskDoc(t) && auto115TaskDoc(t).filmTitle) || '';
    dirName = dirName ? sanitizeName(dirName) : '';   // 与上传/改名同规则：非法字符 → _（/ 不净化）
    if (!t.external && lay.folder && dirName){
      auto115Set(t, 'cleanup', 'running', '正在准备文件夹「' + dirName + '」…');
      return auto115EnsureFilmFolder(dirName).then(function(cid){
        if (!cid){ auto115Set(t, 'cleanup', 'fail', '创建文件夹失败，点「重试」再试一次'); auto115Finish(t); return null; }
        t.forcedMergeCid = cid; t.finalDirCid = cid; t.finalDirName = dirName;
        auto115Set(t, 'cleanup', 'ok', '视频将并入「' + dirName + '」');
        return auto115StepMove(t);
      }).catch(function(e){
        auto115Set(t, 'cleanup', 'fail', (e && e.message) ? e.message : '网络错误');
        auto115Finish(t); return null;
      });
    }
    auto115Set(t, 'cleanup', 'skip', '单文件落地，无需改文件夹名');
    return auto115StepMove(t);
  }
  /* 并入任务：同影片已有目标文件夹，离线临时夹稍后整体删除，不改名 */
  /* v403：多选整理的容器是用户的真实影片夹（multiBox='film'）→ 它本身就是最终归宿，
     绝不并入别的历史夹——否则收尾 RemoveTmpDir 会把这个真夹当「临时夹」整体删掉
     （MISM-403 实锤：夹里的元数据、来源子夹、视频全进回收站） */
  if (t.tidy && t.multiBox === 'film'){
    t.finalDirCid = t.offlineDirCid; t.finalDirName = t.offlineDirName;
    auto115Set(t, 'cleanup', 'skip', '整理夹即影片夹「' + t.offlineDirName + '」');
    return auto115StepMove(t);
  }
  var prev = t.external ? null : auto115FindMergeTarget(t);
  if (prev){
    t.finalDirCid = prev.cid; t.finalDirName = prev.name;
    auto115Set(t, 'cleanup', 'skip', '将并入已有文件夹「' + prev.name + '」');
    return auto115StepMove(t);
  }
  if (!t.offlineDirCid || t.offlineDirCid === C115_DEFAULT_DIR_CID){ auto115Set(t, 'cleanup', 'fail', '文件夹没定位到，点「重试」再试一次'); auto115Finish(t); return Promise.resolve(null); }
  var newName;
  if (t.external){
    if (!t.targetName){
      /* v521：外部磁力保留原夹名时，这个夹就是成果夹 */
      if (t.offlineDirCid && t.offlineDirCid !== C115_DEFAULT_DIR_CID){
        t.finalDirCid = String(t.offlineDirCid); t.finalDirName = t.offlineDirName;
      }
      auto115Set(t, 'cleanup', 'skip', '未填目标名称，保留 115 文件夹名'); return auto115StepMove(t);
    }
    newName = auto115ExternalBaseName(t);
  } else {
    /* 文件夹命名：始终只取影片标题；统一走 sanitizeName（非法字符 → _，/ 不净化），
       与「上传 NFO」的 auto115UploadDirName 同一规则——否则整理改名带 /、上传找 _ 名，两边对不上 */
    var rawName = ((auto115TaskDoc(t) && (auto115TaskDoc(t).filmTitle || auto115TaskDoc(t).dvdId)) || t.offlineDirName || '').trim();
    newName = rawName ? sanitizeName(rawName) : '';
  }
  if (!newName){ auto115Set(t, 'cleanup', 'fail', '缺少名称信息，没法改名'); auto115Finish(t); return Promise.resolve(null); }
  if (newName === t.offlineDirName){
    /* v521：同上，原名已符合时补记成果 cid，绑定投递才能找到夹 */
    t.finalDirCid = String(t.offlineDirCid); t.finalDirName = newName;
    auto115Set(t, 'cleanup', 'skip', '文件夹名已符合，无需修改'); return auto115StepMove(t);
  }
  auto115Set(t, 'cleanup', 'running', '正在把文件夹改名为「' + newName + '」…');
  var body2 = 'fid=' + encodeURIComponent(t.offlineDirCid) + '&file_name=' + encodeURIComponent(newName);
  return auto115Post('https://webapi.115.com/files/edit', body2).then(function(res){
    var d = res.d || {};
    if (res.ok && (d.state === true || d.errno === 0)){
      t.offlineDirName = newName;
      /* v521：影片夹改名成功后即成果夹 */
      t.finalDirCid = String(t.offlineDirCid); t.finalDirName = newName;
      auto115Set(t, 'cleanup', 'ok', '文件夹已改名为：' + newName);
      return auto115StepMove(t);
    }
    /* 改名失败（如「该目录名称已存在」）→ 找 115 根下同名文件夹，找到就并入：视频整理进去，最后删临时夹 */
    return auto115FindDir(C115_DEFAULT_DIR_CID, newName).then(function(hit){
      if (hit && hit.cid){
        t.forcedMergeCid = hit.cid; t.finalDirCid = hit.cid; t.finalDirName = newName;
        auto115Set(t, 'cleanup', 'ok', '同名文件夹已存在，视频将并入「' + newName + '」');
        return auto115StepMove(t);
      }
      auto115Set(t, 'cleanup', 'fail', auto115ErrText(d, res, '文件夹改名失败'));
      auto115Finish(t); return null;
    });
  }).catch(function(e){
    auto115Set(t, 'cleanup', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
/* 自动删除已并入的临时离线目录（不显示在 UI，rename 完成后静默触发）。
   失败也不回退——临时目录留着用户可以手动清，不影响主流程。 */
function auto115RemoveTmpDir(t){
  /* 相关夹（v345 并入的标题相关离线夹）收尾：搬空的删掉、有遗留的留着——独立于主夹删除执行
     （单磁力剧集主夹已改名成根夹时会跳过主夹删除，但相关夹仍要清理） */
  var rel = (t && t._relatedCids) ? t._relatedCids : [];
  if (t) t._relatedCids = null;
  var main = Promise.resolve();
  /* v403：多选整理的容器是用户真实夹（film=影片夹 / tv=剧集根夹）→ 永不当「临时夹」删除；
     只有 tmp 临时容器和离线落地的临时夹才允许收尾删除 */
  var boxPermanent = !!(t.tidy && t.multiBox && t.multiBox !== 'tmp');
  if (!boxPermanent && t.finalDirCid && !t.noFolder && t.offlineDirCid && t.offlineDirCid !== C115_DEFAULT_DIR_CID && t.offlineDirCid !== t.finalDirCid){
    var delBody = 'fid=' + encodeURIComponent(t.offlineDirCid) + '&pid=' + encodeURIComponent(C115_DEFAULT_DIR_CID);
    main = auto115Post('https://webapi.115.com/rb/delete', delBody).then(function(res){
      var d = res.d || {};
      if (res.ok && d.state === true) return;   // v531：只认明确成功，errno:0 不再直接算删掉
      /* v531：115 有时回成功但夹子还在 → 回查列表为准，真删掉才静默 */
      return auto115ListDir(t.offlineDirCid).then(function(after){
        if (!after || !after.length) return;
        showToast('临时目录未删，可手动清理：' + (t.offlineDirName || ''), 'info');
      }).catch(function(){ /* 回查失败不影响主流程 */ });
    }).catch(function(){ /* 网络错误静默，不影响主流程 */ });
  }
  return main.then(function(){ return rel.length ? auto115MultiCleanEmptyDirs(rel) : null; })
    .then(function(){
      /* v392 多选整理收尾：容器里那些「原来的来源夹」搬空就删（只删空夹，有遗留的留着）；
         平铺影片用的临时容器空了一并删掉（剧集根夹/影片夹是最终归宿，永远保留） */
      if (!t || !t.srcCids || !t.srcCids.length) return null;
      var box = t.offlineDirCid;
      if (!box || box === C115_DEFAULT_DIR_CID) return null;
      if (!t.multiBox) return null;
      /* 剧集根夹是最终归宿、永远保留，但多选收拢进来的**来源子夹**搬空后要删掉，
         否则根夹里会留一堆空文件夹（v393 真机：名字还带 .mp4，看着像重复视频） */
      if (t.multiBox === 'tv') return auto115DeleteEmptySrcDirs(t, box);
      return auto115RemoveEmptySubDirs(t, box).then(function(){
        if (t.multiBox !== 'tmp') return null;
        if (t.finalDirCid && t.finalDirCid === box) return null;
        return auto115ListDir(box).then(function(l){
          if (l && l.length) return null;   /* 还有遗留（认不出的素材）→ 夹子留着 */
          return auto115DeleteBatch(C115_DEFAULT_DIR_CID, [String(box)]).catch(function(){ return null; });
        }).catch(function(){ return null; });
      });
    });
}
/* —— NFO/海报/剧照 上传（详情页自动化已完成项，手动触发）—— 115 4.0 上传协议 ——
   3.0 sampleinitupload 老通道已被 115 废弃（OSS 收下文件但回调注册端点永远回 state:false「参数错误」，
   v188-v192 四轮实测确认；T3rry7f/Fake115Upload issue#25 证实 115 强制升级 4.0）。
   参照维护中的 orzogc/fake115uploader（Go）逐行移植 4.0 流程：
   ① GET proapi.115.com/app/uploadinfo → user_id / userkey
   ② SHA1(文件)=fileID → sig=SHA1(userkey+SHA1(userID+fileID+target+"0")+"000000") 大写
      token=MD5(盐+fileID+fileSize+signKey+signVal+userID+t+MD5(userID)+appVer)
      → 表单经 ECDH P-224(115 固定公钥)+AES-CBC 加密 → POST uplb.115.com/4.0/initupload.php?k_ec=<EncodeToken>
      → 响应为 AES-CBC 密文 → LZ4 解压 → JSON
   ③ status=2 秒传命中；status=7/701 按 sign_check("start-end" 闭区间) 对文件切片补 SHA1 重提；
      status=1 → getuploadinfo → gettokenurl 取阿里云 STS →
      PUT {endpoint}/{bucket}/{object}，带 x-oss-security-token + x-oss-callback(-var) 头 + OSS V1 签名 */
/* ---- 4.0 加密层基础（MD5 / CRC32 / SHA1 / 字节工具）---- */
var C115_MD5_SALT = 'Qclm8MGWUv59TnrR0XPg';
var C115_CRC_SALT = '^j>WD3Kr?J2gLFjD4W2y@';
var C115_APPVER = '30.5.1';
var C115_UA_DISK = 'Mozilla/5.0 115disk/' + C115_APPVER;
var C115_UA_ALI = 'aliyun-sdk-android/2.9.1';
var C115_MD5_K = (function(){ var K = [], i; for (i = 0; i < 64; i++) K.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0); return K; })();
function c115Md5(input){
  var msg = (typeof input === 'string') ? new TextEncoder().encode(input) : new Uint8Array(input);
  var bitLen = msg.length * 8;
  var M = new Int32Array((((msg.length + 8) >> 6) + 1) << 4); /* 每块 64 字节 = 16 个 32 位字 */
  var i;
  for (i = 0; i < msg.length; i++) M[i >> 2] |= msg[i] << ((i % 4) * 8);
  M[msg.length >> 2] |= 0x80 << ((msg.length % 4) * 8);
  M[M.length - 2] = bitLen | 0;
  M[M.length - 1] = Math.floor(bitLen / 4294967296) | 0;
  var S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  var a0 = 0x67452301 | 0, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476 | 0;
  function rotl(x, c){ return (x << c) | (x >>> (32 - c)); }
  for (var ch = 0; ch < M.length; ch += 16){
    var A = a0, B = b0, C = c0, D = d0;
    for (var j = 0; j < 64; j++){
      var F, g;
      if (j < 16){ F = (B & C) | (~B & D); g = j; }
      else if (j < 32){ F = (D & B) | (~D & C); g = (5 * j + 1) % 16; }
      else if (j < 48){ F = B ^ C ^ D; g = (3 * j + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * j) % 16; }
      F = (F + A + C115_MD5_K[j] + M[ch + g]) | 0;
      A = D; D = C; C = B;
      B = (B + rotl(F, S[j])) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  function hx(x){ var s = ''; for (var k = 0; k < 4; k++){ var by = (x >>> (k * 8)) & 0xFF; s += (by < 16 ? '0' : '') + by.toString(16); } return s; }
  return hx(a0) + hx(b0) + hx(c0) + hx(d0);
}
var C115_CRC_TABLE = (function(){ var t = [], n, c, k; for (n = 0; n < 256; n++){ c = n; for (k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function c115Crc32(bytes){ var c = 0xFFFFFFFF, i; for (i = 0; i < bytes.length; i++) c = C115_CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
async function c115Sha1Hex(input, tag){
  var bytes = (typeof input === 'string') ? new TextEncoder().encode(input) : input;
  try {
    var buf = await crypto.subtle.digest('SHA-1', bytes);
    return Array.from(new Uint8Array(buf)).map(function(b){ return (b < 16 ? '0' : '') + b.toString(16); }).join('');
  } catch(e){
    /* WebKit 对 subtle 失败只抛 OperationError（文案「The operation failed for an operation-specific reason」），必须自己补上下文 */
    throw new Error('SHA1' + (tag ? '(' + tag + ')' : '') + '失败：' + ((e && e.message) || e) + ' len=' + bytes.length);
  }
}
async function c115HmacSha1B64(secret, msg){
  try {
    var k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    var mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg));
    return c115BytesToB64(new Uint8Array(mac));
  } catch(e){
    throw new Error('HMAC-SHA1 失败：' + ((e && e.message) || e) + ' secretLen=' + secret.length + ' msgLen=' + msg.length);
  }
}
function c115BytesToB64(bytes){ var bin = '', i; for (i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 0x8000, bytes.length))); return btoa(bin); }
function c115B64ToBytes(b64){ var bin = atob(b64), out = new Uint8Array(bin.length), i; for (i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
/* ---- secp224r1 ECDH（纯 BigInt 仿射坐标；共享密钥按 Go big.Int.Bytes() 语义去前导零）---- */
var C115_P224 = {
  p: (1n << 224n) - (1n << 96n) + 1n,
  n: 0xffffffffffffffffffffffffffff16a2e0b8f03e13dd29455c5c2a3dn,
  b: 0xb4050a850c04b3abf54132565044b0b7d7bfd8ba270b39432355ffb4n,
  gx: 0xb70e0cbd6bb4bf7f321390b94a03c1d356c21122343280d6115c1d21n,
  gy: 0xbd376388b5f723fb4c22dfe6cd4375a05a07476444d5819985007e34n
};
/* 115 固定 ECDH 远端公钥（X||Y 各 28 字节，来自 fake115uploader cipher.go） */
var C115_REMOTE_PUB = [0x57,0xA2,0x92,0x57,0xCD,0x23,0x20,0xE5,0xD6,0xD1,0x43,0x32,0x2F,0xA4,0xBB,0x8A,0x3C,0xF9,0xD3,0xCC,0x62,0x3E,0xF5,0xED,0xAC,0x62,0xB7,0x67,0x8A,0x89,0xC9,0x1A,0x83,0xBA,0x80,0x0D,0x61,0x29,0xF5,0x22,0xD0,0x34,0xC8,0x95,0xDD,0x24,0x65,0x24,0x3A,0xDD,0xC2,0x50,0x95,0x3B,0xEE,0xBA];
function c115ModInv(a, m){
  var oldR = ((a % m) + m) % m, r = m, oldS = 1n, s = 0n, q, tmp;
  while (r !== 0n){
    q = oldR / r;
    tmp = oldR - q * r; oldR = r; r = tmp;
    tmp = oldS - q * s; oldS = s; s = tmp;
  }
  return ((oldS % m) + m) % m;
}
function c115P224IsOnCurve(P){
  if (!P) return true;
  var p = C115_P224.p;
  var y2 = (P.y * P.y) % p;
  var rhs = ((P.x * P.x % p) * P.x - 3n * P.x + C115_P224.b) % p;
  return ((y2 - rhs) % p + p) % p === 0n;
}
function c115P224Double(P){
  if (!P || P.y === 0n) return null;
  var p = C115_P224.p;
  var l = (3n * P.x % p * P.x + (p - 3n)) % p * c115ModInv(2n * P.y % p, p) % p;
  var x = (l * l - 2n * P.x) % p;
  var y = (l * (P.x - x) - P.y) % p;
  return { x: (x % p + p) % p, y: (y % p + p) % p };
}
function c115P224Add(P, Q){
  if (!P) return Q;
  if (!Q) return P;
  var p = C115_P224.p;
  if (P.x === Q.x){
    if ((P.y + Q.y) % p === 0n) return null;
    return c115P224Double(P);
  }
  var l = ((Q.y - P.y) % p) * c115ModInv((Q.x - P.x) % p, p) % p;
  var x = (l * l - P.x - Q.x) % p;
  var y = (l * (P.x - x) - P.y) % p;
  return { x: (x % p + p) % p, y: (y % p + p) % p };
}
function c115P224Mul(k, P){
  var R = null, Q = P;
  while (k > 0n){
    if (k & 1n) R = c115P224Add(R, Q);
    Q = c115P224Double(Q);
    k >>= 1n;
  }
  return R;
}
function c115BigToFixedBytes(x, len){
  var hex = x.toString(16);
  while (hex.length < len * 2) hex = '0' + hex;
  var out = new Uint8Array(len), i;
  for (i = 0; i < len; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
function c115BigMinBytes(x){ /* Go big.Int.Bytes()：去前导零 */
  if (x === 0n) return new Uint8Array(0);
  var hex = x.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  var out = new Uint8Array(hex.length / 2), i;
  for (i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
var c115Ecdh = null; /* 会话级复用（与 Go 版一致：一次会话一组 key/iv） */
async function c115EcdhGet(){
  if (c115Ecdh) return c115Ecdh;
  var remote = { x: 0n, y: 0n }, i;
  for (i = 0; i < 28; i++) remote.x = remote.x * 256n + BigInt(C115_REMOTE_PUB[i]);
  for (i = 28; i < 56; i++) remote.y = remote.y * 256n + BigInt(C115_REMOTE_PUB[i]);
  if (!c115P224IsOnCurve(remote)) throw new Error('ECDH 远端公钥不在曲线上');
  var rand = new Uint8Array(28), d = 0n;
  crypto.getRandomValues(rand);
  for (i = 0; i < 28; i++) d = d * 256n + BigInt(rand[i]);
  d = d % (C115_P224.n - 1n) + 1n;
  var pub = c115P224Mul(d, { x: C115_P224.gx, y: C115_P224.gy });
  var sharedX = c115P224Mul(d, remote).x;
  var sBytes = c115BigMinBytes(sharedX);        /* Go big.Int.Bytes() 语义：去前导零 */
  var s28 = c115BigToFixedBytes(sharedX, 28);   /* Go crypto/ecdh 语义：固定 28 字节（保留前导零） */
  var x28 = c115BigToFixedBytes(pub.x, 28);
  var pubBuf = new Uint8Array(30);
  pubBuf[0] = 29; pubBuf[1] = ((pub.y & 1n) === 1n) ? 0x03 : 0x02;
  pubBuf.set(x28, 2);
  /* 变体顺序：参考实现（orzogc/fake115uploader）用 aead/ecdh 固定 28 字节共享密钥 → fixed28 为准；
     strip（big.Int 去前导零语义）留作兜底。解密失败自动切换变体并命中 JSON 判据后，会话级切换。 */
  var variants = [ { name: 'fixed28', key: s28.slice(0, 16), iv: s28.slice(12, 28) } ];
  if (sBytes.length >= 16) variants.push({ name: 'strip', key: sBytes.slice(0, 16), iv: sBytes.slice(sBytes.length - 16) });
  c115Ecdh = { pub: pubBuf, variants: variants, active: 0 };
  return c115Ecdh;
}
function c115EcdhVariant(){ return c115Ecdh.variants[c115Ecdh.active]; }
async function c115AesCbc(key, iv, data, encrypt, tag){
  try {
    var k = await crypto.subtle.importKey('raw', key, { name: 'AES-CBC' }, false, [encrypt ? 'encrypt' : 'decrypt']);
    var out = encrypt
      ? await crypto.subtle.encrypt({ name: 'AES-CBC', iv: iv }, k, data)
      : await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv }, k, data);
    return new Uint8Array(out);
  } catch(e){
    /* WebKit OperationError 无细节，补上派生名与长度方便定位 */
    throw new Error('AES-CBC' + (encrypt ? '加密' : '解密') + (tag ? '[' + tag + ']' : '') + '失败：' + ((e && e.message) || e) + ' keyLen=' + key.length + ' ivLen=' + iv.length + ' dataLen=' + data.length);
  }
}
/* ---- 纯 JS AES-128 块解密 + CBC（不校验填充，语义与 Go cipher.NewCBCDecrypter 一致）----
   用途：WebCrypto subtle.decrypt 强制校验 PKCS7 填充，服务端若非 PKCS7 会永远失败；
   此兜底直接按 CBC 裸解。S 盒按 GF(2^8) 求逆 + 仿射变换运行时生成，避免手抄 256 常量出错 */
var C115_AES_SBOX = (function(){
  var sbox = new Uint8Array(256), alog = new Uint8Array(255), lg = new Uint8Array(256);
  var x = 1, i, b, s, r;
  for (i = 0; i < 255; i++){ alog[i] = x; lg[x] = i; x = (x ^ ((x << 1) ^ (x & 0x80 ? 0x1b : 0))) & 255; } /* x *= 3 */
  for (i = 0; i < 256; i++){
    b = (i === 0) ? 0 : alog[(255 - lg[i]) % 255]; /* GF(2^8) 乘法逆元 */
    s = b;
    for (r = 0; r < 4; r++){ b = ((b << 1) | (b >>> 7)) & 255; s ^= b; } /* 仿射 b^b<<<1^b<<<2^b<<<3^b<<<4 */
    sbox[i] = (s ^ 0x63) & 255;
  }
  return sbox;
})();
var C115_AES_INV = (function(){ var t = new Uint8Array(256), i; for (i = 0; i < 256; i++) t[C115_AES_SBOX[i]] = i; return t; })();
function c115Gmul(a, b){
  var r = 0;
  while (b){ if (b & 1) r ^= a; a = ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 255; b >>= 1; }
  return r & 255;
}
function c115AesExpandKey(key){
  var w = new Uint32Array(44), i, t, rcon = 1;
  for (i = 0; i < 4; i++) w[i] = ((key[4*i] << 24) | (key[4*i+1] << 16) | (key[4*i+2] << 8) | key[4*i+3]) >>> 0;
  for (i = 4; i < 44; i++){
    t = w[i - 1];
    if (i % 4 === 0){
      t = (((t << 8) | (t >>> 24)) >>> 0) >>> 0; /* RotWord */
      t = (((C115_AES_SBOX[(t >>> 24) & 255] << 24) | (C115_AES_SBOX[(t >>> 16) & 255] << 16) | (C115_AES_SBOX[(t >>> 8) & 255] << 8) | C115_AES_SBOX[t & 255]) >>> 0);
      t = (t ^ ((rcon << 24) >>> 0)) >>> 0;
      rcon = ((rcon << 1) ^ (rcon & 0x80 ? 0x1b : 0)) & 255;
    }
    w[i] = (w[i - 4] ^ t) >>> 0;
  }
  return w;
}
function c115AesAddRoundKey(s, w, rnd){
  for (var c = 0; c < 4; c++){
    var k = w[rnd * 4 + c];
    s[4*c] ^= (k >>> 24) & 255; s[4*c+1] ^= (k >>> 16) & 255; s[4*c+2] ^= (k >>> 8) & 255; s[4*c+3] ^= k & 255;
  }
}
function c115AesInvShiftRows(s){
  for (var r = 1; r < 4; r++){
    var t = [s[r], s[r+4], s[r+8], s[r+12]];
    for (var c = 0; c < 4; c++) s[r + 4*c] = t[(c + 4 - r) % 4]; /* 行右移 r（InvShiftRows） */
  }
}
function c115AesInvMixColumns(s){
  for (var c = 0; c < 4; c++){
    var a0 = s[4*c], a1 = s[4*c+1], a2 = s[4*c+2], a3 = s[4*c+3];
    s[4*c]   = c115Gmul(a0,14) ^ c115Gmul(a1,11) ^ c115Gmul(a2,13) ^ c115Gmul(a3,9);
    s[4*c+1] = c115Gmul(a0,9)  ^ c115Gmul(a1,14) ^ c115Gmul(a2,11) ^ c115Gmul(a3,13);
    s[4*c+2] = c115Gmul(a0,13) ^ c115Gmul(a1,9)  ^ c115Gmul(a2,14) ^ c115Gmul(a3,11);
    s[4*c+3] = c115Gmul(a0,11) ^ c115Gmul(a1,13) ^ c115Gmul(a2,9)  ^ c115Gmul(a3,14);
  }
}
function c115AesDecryptBlock(inBytes, w){
  var s = new Uint8Array(inBytes), round;
  c115AesAddRoundKey(s, w, 10);
  for (round = 9; round >= 1; round--){
    c115AesInvShiftRows(s); c115AesInvSubBytes(s); c115AesAddRoundKey(s, w, round); c115AesInvMixColumns(s);
  }
  c115AesInvShiftRows(s); c115AesInvSubBytes(s); c115AesAddRoundKey(s, w, 0);
  return s;
}
function c115AesInvSubBytes(s){ for (var i = 0; i < 16; i++) s[i] = C115_AES_INV[s[i]]; }
function c115CbcDecryptManual(key, iv, ct){
  var w = c115AesExpandKey(key);
  var out = new Uint8Array(ct.length);
  var prev = new Uint8Array(iv);
  for (var off = 0; off + 16 <= ct.length; off += 16){
    var dec = c115AesDecryptBlock(ct.subarray(off, off + 16), w);
    for (var i = 0; i < 16; i++) out[off + i] = dec[i] ^ prev[i];
    prev = ct.subarray(off, off + 16);
  }
  return out;
}
function c115Lz4Decompress(src){
  var out = [], i = 0;
  while (i < src.length){
    var token = src[i++];
    var litLen = token >> 4;
    if (litLen === 15){ var b; do { b = src[i++]; litLen += b; } while (b === 255); }
    for (var l = 0; l < litLen && i < src.length; l++) out.push(src[i++]);
    if (i >= src.length) break;
    var offset = src[i] | (src[i + 1] << 8); i += 2;
    var mLen = token & 0xF;
    if (mLen === 15){ var b2; do { b2 = src[i++]; mLen += b2; } while (b2 === 255); }
    mLen += 4;
    var ref = out.length - offset;
    if (ref < 0) throw new Error('LZ4 偏移越界');
    for (var m = 0; m < mLen; m++) out.push(out[ref++]);
  }
  return Uint8Array.from(out);
}
/* EncodeToken：k_ec 参数（pubKey 变换 + 时间戳 + CRC32，共 48 字节 base64） */
async function c115EncodeToken(t){
  var e = await c115EcdhGet();
  var r1 = Math.floor(Math.random() * 256), r2 = Math.floor(Math.random() * 256);
  var tmp = [], i;
  for (i = 0; i < 15; i++) tmp.push(e.pub[i] ^ r1);
  tmp.push(r1, 0x73 ^ r1);
  for (i = 0; i < 3; i++) tmp.push(r1);
  var time = [(t >>> 24) & 255, (t >>> 16) & 255, (t >>> 8) & 255, t & 255];
  for (i = 0; i < 4; i++) tmp.push(r1 ^ time[3 - i]);
  for (i = 15; i < e.pub.length; i++) tmp.push(e.pub[i] ^ r2);
  tmp.push(r2, 0x01 ^ r2);
  for (i = 0; i < 3; i++) tmp.push(r2);
  var salt = new TextEncoder().encode(C115_CRC_SALT);
  var crcIn = new Uint8Array(salt.length + tmp.length);
  crcIn.set(salt, 0);
  for (i = 0; i < tmp.length; i++) crcIn[salt.length + i] = tmp[i] & 255;
  var crc = c115Crc32(crcIn);
  tmp.push(crc & 255, (crc >>> 8) & 255, (crc >>> 16) & 255, (crc >>> 24) & 255);
  return c115BytesToB64(new Uint8Array(tmp));
}
function c115BytesToHex(bytes){ var s = '', i; for (i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16); return s; }
async function c115EcdhEncrypt(str){ var v = c115EcdhVariant(); return c115AesCbc(v.key, v.iv, new TextEncoder().encode(str), true, v.name); }
function c115LooksJson(text){ var h = text.replace(/^\s+/, '').charAt(0); return h === '{' || h === '['; }
function c115PlainToJson(plain){
  var len = plain[0] | (plain[1] << 8);
  return new TextDecoder().decode(c115Lz4Decompress(plain.subarray(2, Math.min(2 + len, plain.length))));
}
async function c115EcdhDecrypt(bytes){
  var e = await c115EcdhGet();
  /* 服务端可能返回明文 JSON 错误（如「表单解密失败」），先按明文试读直接透出 */
  try {
    var asText = new TextDecoder().decode(bytes);
    if (/^\s*\{/.test(asText)) return asText;
  } catch(_){ /* 二进制，继续走解密 */ }
  /* 关键：回包长度可能不是 16 的倍数（真机实测 ctLen=156），
     参考实现先截断到 16 的倍数再 CBC 解密（cipherText[:len-len%16]） */
  var ct = (bytes.length % 16) ? bytes.subarray(0, bytes.length - (bytes.length % 16)) : bytes;
  var order = [e.active], i;
  for (i = 0; i < e.variants.length; i++){ if (i !== e.active) order.push(i); }
  var lastErr = null, text = null;
  /* 主路：WebCrypto CBC（服务端为 PKCS7 填充时直接成功） */
  for (var oi = 0; oi < order.length; oi++){
    var v = e.variants[order[oi]];
    text = null;
    try { text = c115PlainToJson(await c115AesCbc(v.key, v.iv, ct, false, v.name)); }
    catch(err){ lastErr = err; }
    if (text && c115LooksJson(text)){
      if (order[oi] !== e.active) e.active = order[oi];
      return text;
    }
    if (text) lastErr = new Error('解出非 JSON（' + v.name + '）：' + text.slice(0, 120));
  }
  /* 兜底：subtle.decrypt 强制校验 PKCS7，服务端填充不一致时会全挂；
     改走纯 JS CBC 裸解（不校验填充，与 Go cipher.NewCBCDecrypter 语义一致） */
  for (var oj = 0; oj < order.length; oj++){
    var v2 = e.variants[order[oj]];
    text = null;
    try { text = c115PlainToJson(c115CbcDecryptManual(v2.key, v2.iv, ct)); }
    catch(err2){ lastErr = err2; }
    if (text && c115LooksJson(text)){
      if (order[oj] !== e.active) e.active = order[oj];
      return text;
    }
    if (text) lastErr = new Error('解出非 JSON（' + v2.name + '）：' + text.slice(0, 120));
  }
  throw new Error('initupload 回包解密失败：' + ((lastErr && lastErr.message) || '') + ' ctLen=' + bytes.length + ' truncLen=' + ct.length + ' ctHead=' + c115BytesToHex(bytes.subarray(0, 16)));
}
/* ---- 4.0 上传流程 ---- */
var c115UserKeyCache = null;
async function c115GetUserKey(){
  if (c115UserKeyCache) return c115UserKeyCache;
  var res = await c115ProxyFetch('https://proapi.115.com/app/uploadinfo', { headers: { 'X-115-Cookie': state.c115Cookie || '' }, ua: C115_UA_DISK });
  var d = res.d || {};
  if (!d.user_id || !d.userkey) throw new Error('获取 userkey 失败（Cookie 可能失效）：' + (res.raw || '').slice(0, 80));
  c115UserKeyCache = { userID: String(d.user_id), userKey: String(d.userkey) };
  return c115UserKeyCache;
}
async function c115InitUpload(u, fileSize, fileID, fileName, target, sig, signKey, signVal){
  var encTried = {};
  for (var attempt = 0; attempt < 4; attempt++){
    var e = await c115EcdhGet();
    var t = Math.floor(Date.now() / 1000);
    var token = c115Md5(C115_MD5_SALT + fileID + fileSize + signKey + signVal + u.userID + t + c115Md5(u.userID) + C115_APPVER);
    var kEc = await c115EncodeToken(t);
    var pairs = [
      ['appid', '0'], ['appversion', C115_APPVER], ['userid', u.userID],
      ['filename', fileName], ['filesize', fileSize], ['fileid', fileID],
      ['target', target], ['sig', sig], ['t', String(t)], ['token', token],
      ['topupload', 'true'] /* 115driver 同款字段 */
    ];
    if (signKey){ pairs.push(['sign_key', signKey], ['sign_val', signVal]); }
    pairs.sort(function(a, b){ return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0); });
    var form = pairs.map(function(p){ return p[0] + '=' + encodeURIComponent(p[1]); }).join('&');
    encTried[e.variants[e.active].name] = 1;
    var enc = await c115EcdhEncrypt(form);
    var res = await c115ProxyFetch('https://uplb.115.com/4.0/initupload.php?k_ec=' + encodeURIComponent(kEc), {
      method: 'POST', body: c115BytesToB64(enc), b64: true, bin: true,
      ua: C115_UA_DISK, xs: { 'Content-Type': 'application/x-www-form-urlencoded' },
      headers: { 'X-115-Cookie': state.c115Cookie || '' }
    });
    if (!res.bin || !res.bin.length) throw new Error('initupload 响应为空：HTTP ' + res.status + ' ' + (res.raw || '').slice(0, 100));
    if (!res.ok){
      /* Worker/上游错误以明文透出（之前被当密文解密 → OperationError 无细节） */
      var errHead = new TextDecoder().decode(c115B64ToBytes(res.bin).slice(0, 160));
      throw new Error('initupload HTTP ' + res.status + '：' + errHead);
    }
    var before = (await c115EcdhGet()).active;
    var text = await c115EcdhDecrypt(c115B64ToBytes(res.bin));
    var after = (await c115EcdhGet()).active;
    var parsed;
    try { parsed = JSON.parse(text); }
    catch(err){ throw new Error('initupload 响应非 JSON：' + text.slice(0, 160)); }
    /* 解密侧自动纠正了 key/iv 派生方式 → 表单需以服务端认可的密钥重发一次 */
    if (after !== before && !encTried[e.variants[after].name]) continue;
    /* 服务端报字段无效 → 很可能是它解表单用的派生与回包加密不一致，换另一套派生重发一次 */
    if (Number(parsed.status) === 4 && Number(parsed.statuscode) === 402){
      var other = 1 - after;
      if (e.variants[other] && !encTried[e.variants[other].name]){ e.active = other; continue; }
    }
    return parsed;
  }
  return null;
}
/* ============ 115 开放平台通道（官方 OAuth，绕开逆向 4.0 的客户端指纹 403）============
   逆向 4.0 通道（uplb.115.com）会甄别客户端指纹，从 Worker 出口（Node fetch + 海外 IP）请求长期 403；
   开放平台（proapi.115.com）是官方给第三方应用的通道，只认 Bearer token，无指纹校验，且表单是明文
   （不需要 ECDH/AES/LZ4/sig 那套加密）。client_id 借用社区公开 AppID，无需实名入驻。
   token 存储：kv['c115open'] = { access, refresh, appId, exp }；access 2 小时、refresh 1 年。 */
var C115_OPEN_KEY = 'c115open';
function c115OpenForm(o){
  return Object.keys(o).map(function(k){ return k + '=' + encodeURIComponent(o[k]); }).join('&');
}
/* 开放平台请求：envelope 为 { state, data }，出错抛 message */
async function c115OpenReq(url, method, body, auth){
  var opts = { method: method || 'GET', xs: auth, ua: C115_UA_DISK };
  if (body != null){ opts.body = body; opts.headers = { 'Content-Type': 'application/x-www-form-urlencoded' }; }
  var r = await c115ProxyFetch(url, opts);
  var d = r.d || {};
  if (d.state === false) throw new Error('开放平台拒绝：' + (d.message || d.error || JSON.stringify(d).slice(0, 120)));
  return d.data || d;
}
/* 授权：Worker 借社区 AppID + 现有 Cookie 静默换取 token（无需扫码、无需实名申请） */
async function c115OpenAuthorize(){
  var base = c115ProxyBase();
  if (!base) throw new Error('未配置代理服务地址');
  var cookie = state.c115Cookie || '';
  if (!cookie) throw new Error('未登录 115（无 Cookie）');
  var r = await fetch(base + '/open115/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'token=' + encodeURIComponent(state.c115ProxyToken || C115_PROXY_TOKEN) + '&ck=' + encodeURIComponent(cookie),
    cache: 'no-store'
  });
  var j = {};
  try { j = await r.json(); } catch(_){ throw new Error('授权响应解析失败（HTTP ' + r.status + '）'); }
  if (!j.ok) {
    /* needLogin 时 Worker 已返回 hint + redirectTo，给出可执行的诊断信息而不是干瘪的「Cookie 未登录」 */
    var extra = '';
    if (j.hint) extra += '\n诊断：' + j.hint;
    if (j.redirectTo) extra += '\n服务端 Location：' + j.redirectTo;
    throw new Error((j.error || '授权失败') + extra);
  }
  var rec = { access: j.access_token, refresh: j.refresh_token, appId: j.app_id || '', exp: Date.now() + 7000 * 1000 };
  try { await idbPut('kv', C115_OPEN_KEY, rec); } catch(_){ /* 存储失败不阻断本次上传 */ }
  state.c115Open = rec;
  return rec;
}
/* 取可用 access_token：过期自动 refresh，无记录则走一次授权 */
async function c115OpenToken(){
  var t = state.c115Open;
  if (!t || !t.access){
    try { t = await idbGet('kv', C115_OPEN_KEY); } catch(_){ t = null; }
    if (t && t.access) state.c115Open = t;
  }
  if (t && t.access && t.exp && Date.now() < t.exp - 60000) return t.access;
  if (t && t.refresh){
    try {
      var res = await c115ProxyFetch('https://passportapi.115.com/open/refreshToken', {
        method: 'POST', body: 'refresh_token=' + encodeURIComponent(t.refresh),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, ua: C115_UA_DISK, noRef: 1
      });
      var d = res.d || {}, dd = d.data || d;
      if (dd && dd.access_token){
        var rec = { access: dd.access_token, refresh: dd.refresh_token || t.refresh, appId: t.appId, exp: Date.now() + 7000 * 1000 };
        try { await idbPut('kv', C115_OPEN_KEY, rec); } catch(_){}
        state.c115Open = rec;
        return rec.access;
      }
    } catch(e){ /* 续期失败 → 重新授权 */ }
  }
  var fresh = await c115OpenAuthorize();
  return fresh.access;
}
/* 开放平台上传：init → get_token → OSS PUT（三步，全部明文表单） */
async function c115OpenUploadFile(cid, fileName, bytes, mime){
  var at = await c115OpenToken();
  var auth = { 'Authorization': 'Bearer ' + at };
  var fileID = (await c115Sha1Hex(bytes, 'file')).toUpperCase();
  var preID = (await c115Sha1Hex(bytes.subarray(0, Math.min(bytes.length, 131072)), 'preid')).toUpperCase();
  var payload = {
    file_name: fileName,
    file_size: String(bytes.length),
    target: 'U_1_' + cid,
    fileid: fileID,
    preid: preID,
    topupload: '0'
  };
  var d = await c115OpenReq('https://proapi.115.com/open/upload/init', 'POST', c115OpenForm(payload), auth);
  var status = Number(d.status), code = Number(d.code || 0);
  if ((code === 700 && status === 6) || (code === 701 && status === 7)){
    /* 二次签名：sign_check = "start-end"（闭区间），对切片算 SHA1 后重提 */
    var sc = String(d.sign_check || '').split('-');
    var s0 = parseInt(sc[0], 10), s1 = parseInt(sc[1], 10);
    if (isNaN(s0) || isNaN(s1) || s0 < 0 || s1 < s0) throw new Error('sign_check 范围异常：' + d.sign_check);
    payload.sign_key = String(d.sign_key || '');
    payload.sign_val = (await c115Sha1Hex(bytes.subarray(s0, s1 + 1), 'signVal')).toUpperCase();
    d = await c115OpenReq('https://proapi.115.com/open/upload/init', 'POST', c115OpenForm(payload), auth);
    status = Number(d.status); code = Number(d.code || 0);
  }
  if (code === 702 && status === 8) throw new Error('文件签名认证失败（702）');
  if (status === 2) return ''; /* 秒传命中 */
  if (status !== 1) throw new Error('上传初始化失败：' + (d.message || JSON.stringify(d).slice(0, 120)));
  var bucket = d.bucket, object = d.object, cb = d.callback || {};
  if (!bucket || !object || !cb.callback) throw new Error('初始化响应缺少 OSS 参数：' + JSON.stringify(d).slice(0, 120));
  var sts = await c115OpenReq('https://proapi.115.com/open/upload/get_token', 'GET', null, auth);
  if (!sts.endpoint || !sts.AccessKeyId || !sts.AccessKeySecret || !sts.SecurityToken) throw new Error('获取 OSS 临时凭证失败：' + JSON.stringify(sts).slice(0, 120));
  /* OSS V1 签名 PUT（callback 经 x-oss-callback 头携带） */
  mime = mime || 'application/octet-stream';
  var date = new Date().toUTCString();
  var xs = {
    'x-oss-security-token': sts.SecurityToken,
    'x-oss-callback': btoa(unescape(encodeURIComponent(cb.callback))),
    'x-oss-callback-var': btoa(unescape(encodeURIComponent(cb.callback_var || ''))),
    'x-oss-date': date
  };
  var canonical = ['x-oss-callback', 'x-oss-callback-var', 'x-oss-date', 'x-oss-security-token']
    .map(function(k){ return k + ':' + xs[k] + '\n'; }).join('');
  var strToSign = 'PUT\n\n' + mime + '\n' + date + '\n' + canonical + '/' + bucket + '/' + object;
  xs['Authorization'] = 'OSS ' + sts.AccessKeyId + ':' + (await c115HmacSha1B64(sts.AccessKeySecret, strToSign));
  var putUrl = String(sts.endpoint).replace(/\/+$/, '').replace(/^https?:\/\//, function(m){ return m; });
  if (!/^https?:\/\//.test(putUrl)) putUrl = 'https://' + putUrl;
  putUrl = putUrl.replace(/^(https?:\/\/)([^/]+)$/, '$1' + bucket + '.$2');
  if (putUrl.indexOf('/' + bucket + '.') < 0 && putUrl.indexOf(bucket + '.') < 0){
    putUrl = putUrl.replace(/^(https?:\/\/)/, '$1' + bucket + '.');
  }
  putUrl = putUrl.replace(/\/+$/, '') + '/' + object;
  var putRes = await c115ProxyFetch(putUrl, {
    method: 'PUT', body: c115BytesToB64(bytes), b64: true, ua: C115_UA_ALI, xs: xs,
    headers: { 'Content-Type': mime }
  });
  var pd = putRes.d || {};
  if (pd.state === true || putRes.status === 200) return '';
  throw new Error('OSS PUT 失败（HTTP ' + putRes.status + '）：' + (pd.message || pd.error || (putRes.raw || '').slice(0, 110)));
}
/* 上传入口：只走官方开放平台通道（2026-09-08 停用 4.0 逆向回退）。
   停用原因：① 开放平台通道已真机实测跑通（init→get_token→OSS PUT→回调 state:true）；
             ② 逆向 4.0 通道（uplb.115.com）在 Vercel 海外出口必 403，失败时等于白撞 WAF；
             ③ 逆向私有协议是 115 风控重点，保留回退反而徒增风险。
   需恢复时：把函数体换回「try 开放平台 → catch 回退 c115UploadFileLegacy」即可（Legacy 函数保留未删）。
   注：失败重试退避由统一出口 c115ProxyFetch 的自适应退避兜底，无需在此单独 sleep。 */
async function c115UploadFileAsync(cid, fileName, bytes, mime){
  return await c115OpenUploadFile(cid, fileName, bytes, mime);
}
/* 逆向 4.0 通道（保留为回退）：uplb initupload(ECDH+AES) → getuploadinfo → gettoken → OSS PUT */
async function c115UploadFileLegacy(cid, fileName, bytes, mime){
  var u = await c115GetUserKey();
  var fileID = (await c115Sha1Hex(bytes, 'file')).toUpperCase();
  var fileSize = String(bytes.length);
  var target = 'U_1_' + cid;
  var inner = await c115Sha1Hex(u.userID + fileID + target + '0', 'inner');
  var sig = (await c115Sha1Hex(u.userKey + inner + '000000', 'sig')).toUpperCase();
  var res = await c115InitUpload(u, fileSize, fileID, fileName, target, sig, '', '');
  if (Number(res.status) === 7 && Number(res.statuscode) === 701){
    /* sign 校验：sign_check = "start-end"（闭区间），对文件切片算 SHA1 大写后重提 */
    var sc = String(res.sign_check || '').split('-');
    var start = parseInt(sc[0], 10), end = parseInt(sc[1], 10);
    if (isNaN(start) || isNaN(end) || start < 0 || end < start || end >= bytes.length) throw new Error('sign_check 范围异常：' + res.sign_check);
    var signVal = (await c115Sha1Hex(bytes.subarray(start, end + 1), 'signVal')).toUpperCase();
    res = await c115InitUpload(u, fileSize, fileID, fileName, target, sig, String(res.sign_key || ''), signVal);
  }
  if (Number(res.status) === 2 && Number(res.statuscode) === 0) return ''; /* 秒传命中，文件已在 115 */
  if (!(Number(res.status) === 1 && Number(res.statuscode) === 0)){
    /* 两套派生均被拒时 res=null；带出非敏感字段值便于定位（userid/target/filesize） */
    throw new Error('上传初始化失败：status=' + (res && res.status) + ' statuscode=' + (res && res.statuscode) + ' ' + ((res && res.statusmsg) || '') + ' userid=' + u.userID + ' filesize=' + fileSize + ' target=' + target + ' file=' + fileName);
  }
  var cb = res.callback || {};
  if (!res.bucket || !res.object || !cb.callback) throw new Error('初始化响应缺少 OSS 参数：' + JSON.stringify(res).slice(0, 120));
  /* STS 临时凭证：参考实现为普通 GET（UA+Cookie）。改走 POST 减弱 115 反爬（POST 是 4.0 上传协议的标准调用方式，GET getuploadinfo 是兼容层，对 Worker 出口的甄别比 4.0 POST 严得多）。
     Worker 已对 uplb.115.com 自动应用「上传专用」headers（UA=115disk + 无 Accept/Ref/Origin）；前端显式 ua/noRef 仅保留作 override 入口。 */
  function upInfoOpts(method, tag){ return { method: method, noRef: 1, headers: { 'X-115-Cookie': state.c115Cookie || '' }, ua: C115_UA_DISK, tag: tag }; }
  var infoRes;
  try { infoRes = await c115ProxyFetch('https://uplb.115.com/3.0/getuploadinfo.php', upInfoOpts('POST', 'getuploadinfo')); }
  catch(e1){
    infoRes = await c115ProxyFetch('https://uplb.115.com/3.0/getuploadinfo.php', upInfoOpts('POST', 'getuploadinfo-retry')).catch(function(e2){
      throw new Error('[getuploadinfo] ' + e1.message + ' | ' + e2.message);
    });
  }
  var info = infoRes.d || {};
  if (!info.endpoint || !info.gettokenurl) throw new Error('获取上传信息失败：' + JSON.stringify(info).slice(0, 120));
  var tokRes;
  try { tokRes = await c115ProxyFetch(info.gettokenurl, upInfoOpts('POST', 'gettoken')); }
  catch(e1){
    tokRes = await c115ProxyFetch(info.gettokenurl, upInfoOpts('POST', 'gettoken-retry')).catch(function(e2){
      throw new Error('[gettoken] ' + e1.message + ' | ' + e2.message);
    });
  }
  var tok = tokRes.d || {};
  /* OSS V1 签名 PUT（callback 经 x-oss-callback 头携带） */
  mime = mime || 'application/octet-stream';
  var date = new Date().toUTCString();
  var xs = {
    'x-oss-security-token': tok.SecurityToken,
    'x-oss-callback': btoa(unescape(encodeURIComponent(cb.callback))),
    'x-oss-callback-var': btoa(unescape(encodeURIComponent(cb.callback_var || ''))),
    'x-oss-date': date
  };
  var canonical = ['x-oss-callback', 'x-oss-callback-var', 'x-oss-date', 'x-oss-security-token']
    .map(function(k){ return k + ':' + xs[k] + '\n'; }).join('');
  var strToSign = 'PUT\n\n' + mime + '\n\n' + canonical + '/' + res.bucket + '/' + res.object;
  xs['Authorization'] = 'OSS ' + tok.AccessKeyId + ':' + (await c115HmacSha1B64(tok.AccessKeySecret, strToSign));
  var putUrl = info.endpoint.replace(/\/+$/, '') + '/' + res.bucket + '/' + res.object;
  var putRes = await c115ProxyFetch(putUrl, {
    method: 'PUT', body: c115BytesToB64(bytes), b64: true, ua: C115_UA_ALI, xs: xs,
    headers: { 'X-115-Cookie': state.c115Cookie || '', 'Content-Type': mime }
  });
  var d = putRes.d || {};
  if (d.state === true) return '';
  throw new Error('OSS PUT 上传失败（HTTP ' + putRes.status + '）：' + (d.message || d.error || (d.raw || putRes.raw || '').slice(0, 110)));
}
/* 115 配置页「上传授权 → 授权」按钮：借社区 AppID + 现有 Cookie 换 token */
async function c115OpenAuthUI(){
  var el = document.getElementById('c115OpenStatus');
  function set(t){ if (el) el.textContent = t; }
  set('正在授权…');
  try {
    await ensure115Cookie();
    var rec = await c115OpenAuthorize();
    var txt = '已授权（AppID ' + (rec.appId || '-') + '）· access 约 2 小时 · refresh 1 年';
    set(txt);
    showToast('开放平台授权成功', 'success');
  } catch(e){
    var msg = (e && e.message) ? e.message : String(e);
    set('授权失败：' + msg);
    console.warn('[115授权]', msg); showToast('115 授权没成功，稍后再试一次', 'error');
  }
}
/* 自动开放平台授权：已登录且未过期则不重复授权；无 Cookie 则跳过（等用户扫码/填登录信息）。
   供「自检成功」与「弹窗打开」两处调用，替代原手动「授权」按钮（已移除）。 */
async function auto115EnsureOpenAuth(){
  var existing;
  try { existing = await idbGet('kv', C115_OPEN_KEY); } catch(_){ existing = null; }
  /* 已有授权且未过期（exp > 0 且未临近过期）：不重复授权，仅刷新底部状态显示 */
  if (existing && existing.access && existing.exp && existing.exp > 0 && Date.now() < existing.exp - 60000){
    refresh115OpenStatus();
    return;
  }
  /* 取 Cookie：优先 state，其次输入框当前值 */
  var cookie = state.c115Cookie || '';
  if (!cookie){ var ta = document.getElementById('c115Cookie'); if (ta && ta.value) cookie = ta.value.trim(); }
  if (!cookie) return; // 未登录，暂不授权
  state.c115Cookie = cookie;
  try { await c115OpenAuthorize(); refresh115OpenStatus(); }
  catch(e){ /* 静默：授权失败不影响主流程，底部状态保持未授权 */ }
}
/* 打开 115 配置页时回填开放平台授权状态 */
function refresh115OpenStatus(){
  var el = document.getElementById('c115OpenStatus');
  if (!el) return;
  idbGet('kv', C115_OPEN_KEY).then(function(v){
    if (!v || !v.access){ el.textContent = '未授权'; return; }
    var left = v.exp ? Math.max(0, Math.round((v.exp - Date.now()) / 60000)) : 0;
    el.textContent = '已授权（AppID ' + (v.appId || '-') + '）· token 剩余约 ' + left + ' 分钟';
  }).catch(function(){ el.textContent = '未授权'; });
}
function c115UploadFile(cid, fileName, bytes, mime){
  return c115UploadFileAsync(cid, fileName, bytes, mime).catch(function(e){
    throw new Error((e && e.message ? e.message : '上传失败') + '〔v201〕');
  });
}
/* 已完成任务 → 把 NFO + 海报 + 剧照上传到最终文件夹（并入任务用 finalDirCid；独立任务即改名后的落地文件夹，cid 不变） */
/* ===== 上传任务（type=upload）：独立于离线，随时可传 =====
   文件夹：统一用影片标题，且只在云下载目录里操作——先找同名文件夹，没有才创建。
   文件名：沿用番号优先（番号.nfo / 番号-poster.jpg），与 NFO 命名惯例一致。 */
function auto115UploadDirName(doc){
  var D = doc || auto115Doc;
  return sanitizeName((D && D.filmTitle) || '') || '';
}
/* 在云下载目录里按名找文件夹（只认文件夹条目）：先第一页 200 条，没命中再翻页补齐。
   云下载条目一多，目标夹常落在后面几页；此前只看第一页，把「有」当「没有」，
   接着去建同名夹被 115 拒，最后就报「文件夹没准备好 / 找不到文件夹」。 */
function auto115FindUploadDir(name){
  function pick(list){
    for (var i = 0; i < (list || []).length; i++){
      var it = list[i];
      if (!it || it.fid || !it.cid) continue;              /* 只要文件夹条目 */
      var fn = it.n || it.name || '';
      if (fn === name || sanitizeName(fn) === name) return { cid: String(it.cid), name: fn };
    }
    return null;
  }
  return auto115ListDir(C115_DEFAULT_DIR_CID).then(function(list){
    var hit = pick(list);
    if (hit) return hit;
    return auto115ListDirAll(C115_DEFAULT_DIR_CID, 5000).then(pick);
  });
}
/* 在云下载目录下建文件夹，返回新目录 cid。
   v397：不再只认 cid —— 115 对「同名已存在」会回 state:false 且不带 cid，旧代码直接抛
   「建文件夹没成功」；现在先把目录再找一遍（夹可能刚好没在第一页），找到就复用，
   确实建不出来才把 115 的原话抛给上层显示 */
function auto115Mkdir(name){
  return auto115Post('https://webapi.115.com/files/add',
    'pid=' + encodeURIComponent(C115_DEFAULT_DIR_CID) + '&cname=' + encodeURIComponent(name)
  ).then(function(res){
    var d = res.d || {}, dd = d.data || d;
    var cid = String((dd && (dd.cid || dd.file_id || dd.id)) || d.cid || '');
    var ok = res.ok && (d.state === true || d.errno === 0);
    if (ok && cid) return cid;
    return auto115ListDirAll(C115_DEFAULT_DIR_CID, 5000).then(function(list){
      var hit = null;
      (list || []).forEach(function(it){
        if (hit || !it || it.fid || !it.cid) return;
        var fn = it.n || it.name || '';
        if (fn === name || sanitizeName(fn) === name) hit = String(it.cid);
      });
      if (hit) return hit;
      throw new Error(auto115ErrText(dd, res, '建文件夹「' + name + '」失败'));
    });
  });
}
/* 确保某父目录下的子文件夹存在（先找后建），返回其 cid */
function auto115EnsureDir(parentCid, name){
  return auto115FindDir(parentCid, name).then(function(d){
    if (d) return d.cid;
    return auto115Post('https://webapi.115.com/files/add', 'pid=' + encodeURIComponent(parentCid) + '&cname=' + encodeURIComponent(name)).then(function(res){
      /* 与 auto115EnsureTvRoot / auto115EnsureSeasonFolder 保持一致：state 在响应顶层，cid 在 data 内 */
      var dd = res.d || {}, ddd = dd.data || {};
      var cid = String(ddd.cid || ddd.file_id || ddd.id || dd.cid || res.cid || '');
      if (!res.ok || !(dd.state === true || dd.errno === 0) || !cid) throw new Error(auto115ErrText(ddd, res, '创建 ' + name + ' 失败'));
      return cid;
    });
  });
}
/* 系列反查：拉取 TMDB collection 的 parts 列表（按序号升序）。尽力而为，任何失败返回 null（调用方回退后缀模式） */
function auto115FetchCollectionParts(collectionId){
  if (!collectionId) return Promise.resolve(null);
  /* v347：补 TMDB 请求参数（自填 key 直连 / 无则走 Worker 代理）——此前传空 opts 必报「未配置 TMDB」，反查从未真正跑通过 */
  return Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    var opts = { ownKey: res[0] || '', workerBase: state.magnetWorker || DEFAULT_WORKER, code: res[1] || '' };
    return NfoCore.tmdbRequest('/collection/' + collectionId, { language: 'zh-CN' }, opts);
  }).then(function(d){
    var parts = (d && d.parts) || [];
    /* v348：带上原文名（original_title）——磁力文件名常是英文（Police.Academy.1984…），只有中文标题会匹配不上 */
    /* v351：同时带回合集名称（d.name）——合集归夹用文件夹名 */
    return {
      name: (d && d.name) || '',
      parts: parts.map(function(p){ return { id: p.id, title: p.title || '', originalTitle: p.original_title || p.original_name || '', release_date: p.release_date || '' }; })
    };
  }).catch(function(){ return null; });
}
/* 上传 NFO 之后：普通影片本来平铺在云下载根目录，现在有了文件夹，把对应的视频也移进去 */
function auto115MoveFlatVideoInto(t){
  if (!t.uploadDirCid) return Promise.resolve(false);
  if (auto115MovieLayout(auto115TaskDoc(t)).folder) return Promise.resolve(false);   // AV / 之前传过 NFO：本来就在文件夹里，不用动
  return auto115FindFlatVideo(auto115TaskDoc(t)).then(function(vfid){
    if (!vfid) return false;
    return auto115Post('https://webapi.115.com/files/move', 'fid=' + encodeURIComponent(vfid) + '&pid=' + encodeURIComponent(t.uploadDirCid)).then(function(res){
      var d = res.d || {};
      if (!(res.ok && (d.state === true || d.errno === 0))) return false;
      /* 视频已进文件夹 → 清掉平铺记录，以后整理按「有文件夹」处理 */
      var D = auto115TaskDoc(t);
      if (D){ D.flatVideoFid = ''; D.flatVideoName = ''; }
      var ts = (D && D.tasks) || [];
      for (var i = 0; i < ts.length; i++){
        if (ts[i] && String(ts[i].flatVideoFid) === String(vfid)){ delete ts[i].flatVideoFid; delete ts[i].flatVideoName; }
      }
      return true;
    });
  }).catch(function(){ return false; });
}
/* 步骤1：准备文件夹（按标题查找 → 没有则创建） */
function auto115StepUploadDir(t){
  if (!auto115WriteEnter(t, 'dir')) return Promise.resolve(null);
  var name = auto115UploadDirName(auto115TaskDoc(t));
  if (!name){
    auto115Set(t, 'dir', 'fail', '这部影片没有标题，不知道传到哪儿');
    auto115Finish(t); return Promise.resolve(null);
  }
  /* v417：影片绑定了 115 文件夹 → 元数据直接进绑定夹：
     平铺视频（无夹）→ 绑定夹根（与视频同层）；有夹 → 绑定夹下的「标题」夹（先找后建）。
     未绑定 → 走云下载原逻辑。 */
  var _upTaskDoc = auto115TaskDoc(t) || {};
  return loadFilm(_upTaskDoc.filmId).then(function(film){
    var bd = (film && film.data && film.data.bindCid)
      ? { cid: String(film.data.bindCid), name: film.data.bindName || '' } : null;
    if (!bd) return auto115UploadDirCloud(t, name);
    var flat = !auto115MovieLayout(_upTaskDoc).folder;
    auto115Set(t, 'dir', 'running', '目标绑定文件夹「' + (flat ? bd.name : name) + '」…');
    renderAuto115();
    var target = flat ? Promise.resolve(bd.cid) : auto115EnsureDir(bd.cid, name);
    return target.then(function(cid){
      t.uploadDirCid = cid; t.uploadDirName = flat ? bd.name : name;
      auto115Set(t, 'dir', 'ok', flat ? '已定位绑定文件夹「' + bd.name + '」' : '已准备绑定文件夹「' + name + '」');
      return auto115StepUploadFiles(t);
    });
  }).catch(function(e){
    console.warn('[115上传]', e);
    var why = (e && e.message) ? String(e.message).slice(0, 90) : '';
    auto115Set(t, 'dir', 'fail', '文件夹没准备好' + (why ? '：' + why : '，点「重试」再来一次'));
    auto115Finish(t); return null;
  });
}
/* 云下载原逻辑（未绑定时）：按标题找夹 → 没有则建 */
function auto115UploadDirCloud(t, name){
  auto115Set(t, 'dir', 'running', '正在 115 里找「' + name + '」…');
  renderAuto115();
  return auto115FindUploadDir(name).then(function(hit){
    if (!hit){
      auto115Set(t, 'dir', 'running', '没找到，正在创建「' + name + '」…');
      renderAuto115();
      return auto115Mkdir(name).then(function(cid){
        t.uploadDirCid = cid; t.uploadDirName = name;
        auto115Set(t, 'dir', 'ok', '已创建「' + name + '」');
        return auto115StepUploadFiles(t);
      });
    }
    t.uploadDirCid = hit.cid; t.uploadDirName = hit.name;
    auto115Set(t, 'dir', 'ok', '已找到「' + hit.name + '」');
    /* 旧版整理用原始标题改过夹名（带 / 等），净化后比对才对得上，
       找到后顺手把夹名改成规范名（失败不影响上传），避免每次上传都对不上号 */
    if (hit.name !== name){
      auto115Post('https://webapi.115.com/files/edit', 'fid=' + encodeURIComponent(hit.cid) + '&file_name=' + encodeURIComponent(name))
        .then(function(){ t.uploadDirName = name; }).catch(function(){});
    }
    return auto115StepUploadFiles(t);
  }).catch(function(e){
    console.warn('[115上传]', e);
    /* 把真实原因带出来：此前统一显示「文件夹没准备好」，等于把 115 的拒绝理由吞掉了 */
    var why = (e && e.message) ? String(e.message).slice(0, 90) : '';
    auto115Set(t, 'dir', 'fail', '文件夹没准备好' + (why ? '：' + why : '，点「重试」再来一次'));
    auto115Finish(t); return null;
  });
}
/* 步骤2：逐个上传（nfo / poster / fanart），每传完一个刷新进度，慢也能看到在动 */
function auto115StepUploadFiles(t){
  if (!auto115WriteEnter(t, 'upload')) return Promise.resolve(null);
  if (!t.uploadDirCid){
    auto115Set(t, 'upload', 'fail', '还没确定传到哪个文件夹');
    auto115Finish(t); return Promise.resolve(null);
  }
  auto115Set(t, 'upload', 'running', '正在准备文件…');
  renderAuto115();
  return loadFilm((auto115TaskDoc(t) || {}).filmId).then(function(film){
    if (!film) throw new Error('没找到影片信息');
    var d = film.data || {};
    // 字幕标记兜底：老版本保存的影片可能漏标 hasSubtitle（当时磁力扫描失败就丢了）；
    // 上传前用持久化的磁力列表再判一次，保证「首页有字幕角标 / 磁力带字幕 → NFO 一定带 <subtitles> 标签」
    if (!d.hasSubtitle && (d.javbusMagnets || []).some(isSubtitledMagnet)) d.hasSubtitle = true;
    var _upDoc = auto115TaskDoc(t) || {};
    var base = _upDoc.dvdId || sanitizeName(_upDoc.filmTitle || '') || 'movie';
    var files = [{ name: nfoEntryName(d, base), mime: 'application/octet-stream', bytes: new TextEncoder().encode(buildFilmXml(d)) }];
    // 海报/剧照：带字幕时先烘焙「字幕」角标再上传（与「下载元数据」zip 同款处理，不污染原图数据）
    var bakeJobs = [];
    if (typeof d.poster === 'string'){
      var upj = Promise.resolve(d.poster);
      if (d.hasSubtitle) upj = upj.then(drawSubtitleBadge);
      bakeJobs.push(upj.then(function(u){ var b = dataUrlToBytesSync(u); if (b) files.push({ name: base + '-poster.jpg', mime: 'image/jpeg', bytes: b }); }));
    }
    if (typeof d.fanart === 'string'){
      var ufj = Promise.resolve(d.fanart);
      if (d.hasSubtitle) ufj = ufj.then(drawSubtitleBadge);
      bakeJobs.push(ufj.then(function(u){ var b = dataUrlToBytesSync(u); if (b) files.push({ name: base + '-fanart.jpg', mime: 'image/jpeg', bytes: b }); }));
    }
    return Promise.all(bakeJobs).then(function(){
      /* v402 幂等上传：先列目标夹，同名文件跳过只传缺的（列目录失败就当没有，退回全传）。
         元数据以名字为准——重跑任务/重复上传不再产生两份 nfo、两张海报。 */
      return auto115ListDir(t.uploadDirCid).catch(function(){ return []; }).then(function(list){
        var have = {};
        (list || []).forEach(function(it){ if (it && it.fid) have[String(it.n || '').toLowerCase()] = 1; });
        var skipped = files.filter(function(f){ return have[f.name.toLowerCase()]; }).length;
        files = files.filter(function(f){ return !have[f.name.toLowerCase()]; });
        var total = files.length, idx = 0;
        if (!total){
          /* 全部已存在：不重复上传，但平铺在云下载的视频仍要归位进夹 */
          t.nfoUploaded = auto115Now();
          return auto115MoveFlatVideoInto(t).then(function(){
            var msg = skipped + ' 个元数据文件都已存在，无需重复上传';
            var _upDoc2 = auto115TaskDoc(t);
            if (_upDoc2) _upDoc2.nfoUploaded = auto115Now();
            auto115Set(t, 'upload', 'ok', msg);
            auto115Finish(t);
            showToast(msg, 'success');
            return null;
          });
        }
        function next(){
          if (idx >= total) return Promise.resolve();
          var f = files[idx];
          auto115Set(t, 'upload', 'running', '上传中 (' + (idx + 1) + '/' + total + ')：' + f.name);
          renderAuto115();
          return c115UploadFile(t.uploadDirCid, f.name, f.bytes, f.mime).then(function(){
            idx++; return next();
          });
        }
        return next().then(function(){
          t.nfoUploaded = auto115Now();
          /* 这部片原本平铺在云下载（普通影片默认形态）→ 现在有了文件夹，把视频也移进去 */
          return auto115MoveFlatVideoInto(t).then(function(moved){
            var msg = '已上传 ' + total + ' 个文件到「' + (t.uploadDirName || '') + '」'
              + (skipped ? ('（' + skipped + ' 个已存在跳过）') : '') + (moved ? '，视频也移进去了' : '');
            var _upDoc2 = auto115TaskDoc(t);
            if (_upDoc2) _upDoc2.nfoUploaded = auto115Now();
            auto115Set(t, 'upload', 'ok', msg);
            auto115Finish(t);
            showToast(msg, 'success');
          });
        });
      });
    });
  }).catch(function(e){
    console.warn('[115上传]', e);
    var why2 = (e && e.message) ? String(e.message).slice(0, 90) : '';
    auto115Set(t, 'upload', 'fail', (why2 ? '没传成功：' + why2 : '没传成功，点「重试」再来一次'));
    auto115Finish(t);
  });
}
/* 入口：新建一个上传任务（不依赖离线，随时可传） */
function auto115AddUploadTask(){
  auto115EnsureDoc().then(function(doc){
    var ts = doc.tasks || [];
    for (var i = 0; i < ts.length; i++){
      if (auto115TaskType(ts[i]) === 'upload' && auto115Status(ts[i]).cls === 'ab-run'){
        showToast('正在上传中，等一下就好', 'info'); return null;
      }
    }
    var t = {
      id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
      type: 'upload', steps: auto115NewSteps('upload'), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
      filmId: auto115Doc && auto115Doc.filmId,   /* v327 归属快照：执行期防串档 */
      filmSnap: auto115FilmSnapOf(doc)   /* v538：影片身份随任务存，并发不串档 */
    };
    ts.unshift(t); doc.tasks = ts;
    auto115Expanded[t.id] = true;
    return auto115Save().then(function(){
      return openAuto115Page().then(function(){ return auto115Run(t); });
    });
  }).catch(function(e){ showToast((e && e.message) || '没能开始上传', 'error'); });
}
/* —— 探测调度 —— */
function stopAuto115Probe(){ if (auto115ProbeTimer){ clearTimeout(auto115ProbeTimer); auto115ProbeTimer = null; } }
/* 已完成 probes 次探测 → 下一次探测前的等待间隔（5s/10s/20s，超出取最后一档） */
function auto115ProbeDelay(doneProbes){ return Auto115Core.probeDelay(doneProbes); }
function auto115ScheduleProbe(t){
  stopAuto115Probe();
  var delay = AUTO115_PROBE_GAPS[0];
  function waitRunning(doc){ return ((doc && doc.tasks) || []).filter(function(x){ return auto115GetStep(x, 'wait').state === 'running'; }); }
  if (t){
    delay = auto115ProbeDelay(auto115GetStep(t, 'wait').probes);
  } else {
    /* 群体调度（Resume/无具体任务）：取所有进行中任务下一次探测的最早时刻。
       v327：执行绑定文档里在等待的任务也算（人可能正开在别的影片页） */
    var pend = waitRunning(auto115Doc);
    if (auto115ExecDoc && auto115ExecDoc !== auto115Doc) pend = pend.concat(waitRunning(auto115ExecDoc));
    for (var i = 0; i < pend.length; i++) delay = Math.min(delay, auto115ProbeDelay(auto115GetStep(pend[i], 'wait').probes));
  }
  auto115ProbeTimer = setTimeout(function(){
    auto115ProbeTimer = null;
    var pending = waitRunning(auto115Doc);
    if (auto115ExecDoc && auto115ExecDoc !== auto115Doc) pending = pending.concat(waitRunning(auto115ExecDoc));
    if (auto115LibraryDoc) pending = pending.concat(waitRunning(auto115LibraryDoc));   /* v333：tbm 库任务也要被全局轮询扫到 */
    if (!pending.length) return;
    ensure115Cookie().then(function(ck){
      if (!ck) return;
      pending.forEach(function(x){ auto115StepWait(x, false); });
    });
  }, delay);
}
function auto115Resume(){
  if (!auto115Doc) return;
  auto115SweepZombies();
  /* 清理脏 runningId：页面重新打开时如果它指向已终态/已删/占锁不跑的任务，必须释放 */
  auto115ClearDirtyLock();
  /* v334：本会话没有任何任务在跑（全新打开 / 后台返回时上轮早已结束）→ 上轮遗留的 running 步骤都是孤儿（定时器随页面关闭已丢失），
     先重置再续跑，避免永久卡在「进行中」无法继续 */
  if (!auto115RunningId) auto115ResetOrphanSteps();
  var hasRunning = !!auto115RunningId || (auto115Doc.tasks || []).some(function(x){ return auto115IsActive(x); });
  if (hasRunning) auto115ScheduleProbe();
  /* 上次会话遗留的排队任务 或 卡在待提交的任务：没有正在跑的任务时自动接着跑 */
  if (!auto115RunningId) auto115KickStuck();
}
/* —— 任务操作 —— */
function auto115AddFromOp(){
  var magnet = magnetOpCurrent;
  var title = magnetOpTitle;
  closeMagnetOp();
  if (!magnet){ showToast('没有可操作的磁力链接', 'error'); return; }
  auto115EnsureDoc().then(function(doc){
    /* 同一个磁力已经在这部片子的列表里 → 不再新建（否则会再离线一遍） */
    if (auto115FindSameMagnet(magnet)){
      showToast('这个磁力已经在自动化列表里了', 'info');
      return openAuto115Page();
    }
    var t = {
      id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
      magnet: magnet, magnetTitle: title || auto115OfflineTitle(magnet),
      steps: auto115NewSteps(), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
      filmId: auto115Doc && auto115Doc.filmId,   /* v327 归属快照：执行期防串档 */
      filmSnap: auto115FilmSnapOf(doc)   /* v538：影片身份随任务存，并发改名不串档 */
    };
    doc.tasks.unshift(t);
    auto115Expanded[t.id] = true;
    return auto115Save().then(function(){
      showToast('已加入自动化', 'success');
      return openAuto115Page().then(function(){ return auto115Run(t); });
    });
  }).catch(function(e){ showToast((e && e.message) || '加入失败', 'error'); });
}
/* 详情页「一键离线」（v384/v385）：取详情页磁力列表**排序后的第一条**（①高清+字幕 ②字幕 ③高清 ④其余）
   建一条离线整理任务并立即开跑。v385 起**离线与上传拼成同一条任务**：步骤表 = 现有离线表 + 现有上传两步
   （dir/upload），离线段整条成功后由同一条任务接着跑上传（见 auto115Finish 的单任务续跑），
   不再另建「上传元数据」任务。与「115 离线」+「上传元数据」两个入口跑的是同一批步骤函数。 */
function oneClickOffline(){
  var film = currentDetailFilm;
  if (!film){ showToast('没有打开的影片', 'error'); return; }
  if (!isAvFilm(film)){ showToast('只有番号影片支持一键离线', 'info'); return; }
  var mags = sortDetailMagnets((film.data || {}).javbusMagnets);
  if (!mags.length){ showToast('这部影片还没有磁力链接，先刷新一下', 'info'); return; }
  ensure115Cookie().then(function(ck){
    if (!ck){ showToast('还没登录 115，先去「我的 · 115」登录', 'info'); return; }
    var magnet = mags[0].link;
    return auto115EnsureDoc().then(function(doc){
      /* 同一个磁力已在这部片子的列表里 → 不重复离线，直接带用户去看进度 */
      if (auto115FindSameMagnet(magnet)){
        showToast('这个磁力已经在自动化列表里了', 'info');
        return openAuto115Page();
      }
      var t = {
        id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
        magnet: magnet, magnetTitle: mags[0].title || auto115OfflineTitle(magnet),
        steps: auto115NewStepsChained(), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
        filmId: doc && doc.filmId,
        filmSnap: auto115FilmSnapOf(doc),   /* v538：影片身份随任务存，并发改名不串档 */
        autoUpload: true   /* 离线段跑完 → 同一条任务接着上传元数据 */
      };
      doc.tasks.unshift(t);
      auto115Expanded[t.id] = true;
      return auto115Save(doc).then(function(){
        showToast('已开始一键离线', 'success');
        return openAuto115Page().then(function(){ return auto115Run(t); });
      });
    });
  }).catch(function(e){ showToast((e && e.message) || '一键离线失败', 'error'); });
}
/* 添加磁力 弹窗：手动粘贴磁力链做 115 离线——与「115 离线」入口等价，只是磁力来源是用户粘贴而非数据源；绑定当前影片，改名/整理按详情页标题·番号 */
function openMagnetCombo(tab){
  // 磁力搜索（服务端 bt4g）仅高级档：非高级隐藏「搜索」页签，只留「添加磁力」（该功能对三档开放）
  var isFull = (state.tier || '') === 'full';
  var tabs = document.querySelectorAll('#magnetComboSheet .mc-tab');
  for (var i = 0; i < tabs.length; i++){
    if (tabs[i].getAttribute('data-tab') === 'search') tabs[i].style.display = isFull ? '' : 'none';
  }
  var want = (tab === 'search' && isFull) ? 'search' : 'add';
  switchMagnetComboTab(want);
  // 添加磁力：每次进入都用全新的 composer（清空上次残留），不残留上次粘贴的内容
  if (want !== 'search') auto115ComposerReset('magnetComposer');
  syncMagnetModeBtn();
  openSheet('magnetComboSheet');
}
function fillMagnetQuery(type){
  var qInp = document.getElementById('magnetQueryInput');
  if (!qInp || !auto115Doc) return;
  var q = '';
  if (type === 'dvdId') q = auto115Doc.dvdId || '';
  else if (type === 'title') q = auto115Doc.filmTitle || '';
  else if (type === 'original') q = auto115Doc.originalTitle || '';
  qInp.value = q;
  toggleMagnetClear();
}
/* v436：把原来「番号 / 影片名 / 原始标题」三个 chip 收成搜索框内的一个切换按钮（类似片名/原名切换），
   点一下换一种取词来源并直接填进输入框；只有一种可取的值时不显示按钮（切了也没变化）。 */
var MAGNET_QUERY_MODES = [
  { key: 'dvdId', label: '番号' },
  { key: 'title', label: '影片名' },
  { key: 'original', label: '原名' }
];
function magnetQueryModeHas(key){
  if (!auto115Doc) return false;
  if (key === 'dvdId') return !!auto115Doc.dvdId;
  if (key === 'title') return !!auto115Doc.filmTitle;
  if (key === 'original') return !!auto115Doc.originalTitle;
  return false;
}
function syncMagnetModeBtn(){
  var btn = document.getElementById('magnetModeBtn');
  if (!btn) return;
  var avail = MAGNET_QUERY_MODES.filter(function(m){ return magnetQueryModeHas(m.key); });
  if (avail.length < 2){ btn.style.display = 'none'; return; }
  var cur = state.magnetQueryMode || avail[0].key;
  var hit = avail.filter(function(m){ return m.key === cur; })[0] || avail[0];
  btn.style.display = '';
  btn.textContent = hit.label;
  btn.setAttribute('data-mode', hit.key);
}
function cycleMagnetQueryMode(){
  var btn = document.getElementById('magnetModeBtn');
  var avail = MAGNET_QUERY_MODES.filter(function(m){ return magnetQueryModeHas(m.key); });
  if (avail.length < 2) return;
  var cur = btn ? btn.getAttribute('data-mode') : '';
  var idx = -1;
  for (var i = 0; i < avail.length; i++){ if (avail[i].key === cur) idx = i; }
  var next = avail[(idx + 1) % avail.length];
  state.magnetQueryMode = next.key;
  fillMagnetQuery(next.key);
  if (btn){
    btn.textContent = next.label;
    btn.setAttribute('data-mode', next.key);
    btn.classList.remove('flip');
    void btn.offsetWidth;
    btn.classList.add('flip');
  }
}
function switchMagnetComboTab(tab){
  var add = document.getElementById('magnetComboAdd');
  var search = document.getElementById('magnetComboSearch');
  var tabs = document.querySelectorAll('#magnetComboSheet .mc-tab');
  for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === tab);
  if (add) add.style.display = (tab === 'add') ? '' : 'none';
  if (search) search.style.display = (tab === 'search') ? '' : 'none';
  var fEntry = document.getElementById('magnetFilterEntry');
  if (fEntry) fEntry.style.display = (tab === 'search') ? '' : 'none';
  tabSlideSwap(tab === 'add' ? add : search, ['add','search'], tab);
  // 每次进入搜索页：一律重新读取当前影片的番号（无则标题）填入（不触发搜索），
  // 并清掉上一次的搜索结果，避免残留别的片子搜过的内容
  if (tab === 'search'){
    var qInp = document.getElementById('magnetQueryInput');
    // v436：默认取番号（有的话），没有就影片名；搜索框右侧按钮显示当前取词来源
    state.magnetQueryMode = (auto115Doc && auto115Doc.dvdId) ? 'dvdId' : 'title';
    if (qInp){
      qInp.value = auto115Doc ? (auto115Doc.dvdId || auto115Doc.filmTitle || '') : '';
      toggleMagnetClear();
    }
    syncMagnetModeBtn();
    var resBox = document.getElementById('magnetResults');
    if (resBox) resBox.innerHTML = '<div class="tmdb-msg">输入关键词后点击「搜索」</div>';
    /* v425：进搜索页先判定当前影片是不是「动画剧集」—— 决定这次走动漫源还是 bt4g。
       只看题材不看地区；不是剧集 / 探测失败一律当普通影片走 bt4g。不提供手动切换。 */
    magnetCurrentAnime = false;
    var animeTid = (auto115Doc && auto115Doc.type === 'tv') ? auto115Doc.tmdbId : '';
    if (animeTid){
      animeOfTmdbTv(animeTid).then(function(isAnime){
        // 期间换了片子或关掉了面板，丢弃过期结论
        if (!auto115Doc || String(auto115Doc.tmdbId || '') !== String(animeTid)) return;
        magnetCurrentAnime = isAnime;
      });
    }
  }
}
function auto115OpenMagnetModal(){
  openMagnetCombo('add');
}
function auto115CloseMagnetModal(){
  closeAllSheets();
}
function auto115PasteMagnet(){
  var box = document.getElementById('magnetComposer');
  if (!box) return;
  var inp = box.querySelector('.mc-input');
  if (navigator.clipboard && navigator.clipboard.readText){
    navigator.clipboard.readText().then(function(txt){
      var val = (txt || '').trim();
      if (!val){ showToast('剪贴板为空', 'info'); return; }
      inp.value = val;
      auto115ComposerAdd('magnetComposer');
    }).catch(function(){
      showToast('剪贴板为空', 'info');
    });
  } else {
    showToast('剪贴板为空', 'info');
  }
}
/* ============ 多磁力 composer（v336）：默认单框 + 添加按钮；点添加后该磁力收起成紧凑 chip，可继续加多条 ============ */
/* 两入口（影片自动化 modal / 磁力库添加 tab）各自挂一个容器，读值统一走 auto115ComposerValues。 */
/* v432：空状态也能点 + ——没内容时追加一个新的空输入框，有内容时才收成 chip */
function auto115ComposerNewRow(box){
  var inputRow = document.createElement('div'); inputRow.className = 'mc-input-row';
  var ta = document.createElement('textarea'); ta.className = 'mc-input'; ta.rows = 1;
  ta.readOnly = true;   /* 禁止唤起键盘：点按自动读剪贴板填充（仅识别磁力/ed2k），长按仍可原生粘贴 */
  ta.placeholder = '点按粘贴磁力链接';
  ta.onclick = function(){
    if ((ta.value || '').trim()) return;
    if (!(navigator.clipboard && navigator.clipboard.readText)) return;
    navigator.clipboard.readText().then(function(txt){
      txt = (txt || '').trim();
      if (/^(magnet:\?|ed2k:\/\/)/i.test(txt)) ta.value = txt;
    }).catch(function(){});
  };
  inputRow.appendChild(ta);
  // v436：多行输入时每行可单独删掉；只剩一行时点 × 只清空内容，不删框
  var del = document.createElement('button');
  del.type = 'button'; del.className = 'mc-del'; del.textContent = '×';
  del.setAttribute('aria-label', '删除这一行');
  del.onclick = function(){
    var rows = box.querySelectorAll('.mc-input-row');
    if (rows.length <= 1){ ta.value = ''; return; }
    if (inputRow.parentNode) inputRow.parentNode.removeChild(inputRow);
  };
  inputRow.appendChild(del);
  box.appendChild(inputRow);
  return inputRow;
}
function renderMagnetComposer(containerId){
  var box = document.getElementById(containerId);
  if (!box || box.getAttribute('data-composed') === '1') return;   /* 已初始化不重渲染（避免清掉已有值） */
  box.setAttribute('data-composed', '1');
  box.classList.add('magnet-composer');
  box.innerHTML = '';
  var rows = document.createElement('div'); rows.className = 'mc-rows';
  box.appendChild(rows);
  auto115ComposerNewRow(box);   /* 默认一行；点 + 继续追加 */
}
function auto115ComposerAdd(containerId){
  var box = document.getElementById(containerId); if (!box) return;
  var inputs = box.querySelectorAll('.mc-input');
  var ta = inputs.length ? inputs[inputs.length - 1] : null;
  var lines = ta ? (ta.value || '').split(/\r?\n/).map(function(s){ return s.trim(); }).filter(Boolean) : [];
  // 没粘贴内容也给出新输入框（用户要求：空着点 + 也要有反应），点确定时有几条传几条
  if (!lines.length){ auto115ComposerNewRow(box); return; }
  var rows = box.querySelector('.mc-rows');
  lines.forEach(function(line){
    var chip = document.createElement('div'); chip.className = 'mc-chip';
    var span = document.createElement('span'); span.className = 'mc-text'; span.textContent = line;
    var x = document.createElement('button'); x.type = 'button'; x.className = 'mc-x'; x.textContent = '×';
    x.onclick = function(){ chip.remove(); };
    chip.appendChild(span); chip.appendChild(x);
    if (rows) rows.appendChild(chip);
  });
  ta.value = '';   // 收成 chip 后原框清空，继续用这一行粘贴下一条
}
function auto115ComposerValues(containerId){
  var box = document.getElementById(containerId); if (!box) return [];
  var out = [];
  var chips = box.querySelectorAll('.mc-chip .mc-text');
  for (var i = 0; i < chips.length; i++){ var v = (chips[i].textContent || '').trim(); if (v) out.push(v); }
  // 多个输入框全部收集（空框自动跳过）
  var inputs = box.querySelectorAll('.mc-input');
  for (var j = 0; j < inputs.length; j++){
    (inputs[j].value || '').split(/\r?\n/).forEach(function(s){ s = (s || '').trim(); if (s) out.push(s); });
  }
  return out;
}
function auto115ComposerReset(containerId){
  var box = document.getElementById(containerId); if (!box) return;
  box.removeAttribute('data-composed');
  box.innerHTML = '';
  renderMagnetComposer(containerId);
}
function auto115AddMagnetTask(){
  var mags = auto115ComposerValues('magnetComposer').filter(Boolean);
  if (!mags.length){ showToast('请先添加磁力链接', 'error'); return; }
  if (mags.some(function(m){ return !auto115IsOfflineLink(m); })){ showToast('存在无效链接，请检查', 'error'); return; }
  auto115CloseMagnetModal();
  auto115AddMagnets(mags);
}
/* v436：加入自动化的统一入口——弹窗「确定」与磁力结果多选都走这里，
   都挂到当前影片的任务列表（不是磁力库），单条走经典单磁力任务、多条走 multi。 */
function auto115AddMagnets(mags){
  mags = (mags || []).filter(Boolean);
  if (!mags.length){ showToast('请先添加磁力链接', 'error'); return; }
  auto115EnsureDoc().then(function(doc){
    /* 去重：批内重复 / 已在该影片列表里 → 跳过 */
    var seen = {}, kept = [], dupExist = false;
    mags.forEach(function(m){
      var k = auto115Btih(m) || m.trim().toLowerCase();
      if (seen[k]) return; seen[k] = 1;
      if (auto115FindSameMagnet(m)){ dupExist = true; return; }
      kept.push(m);
    });
    if (dupExist) showToast('部分磁力已在该影片列表里，已跳过', 'info');
    if (!kept.length){ showToast('没有新的磁力可加入', 'info'); return openAuto115Page(); }
    /* v346：单条磁力走经典单磁力任务（不强制 multi）——单影片流程会按 movieLayout
       决定存放形态（普通电影平铺云下载 / AV·NFO 收夹），多磁力流程是无条件建夹的 */
    var t;
    if (kept.length === 1){
      t = {
        id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
        magnet: kept[0], magnetTitle: auto115OfflineTitle(kept[0]),
        steps: auto115NewSteps(), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
        filmId: auto115Doc && auto115Doc.filmId,   /* v327 归属快照：执行期防串档 */
        filmSnap: auto115FilmSnapOf(doc)   /* v538：影片身份随任务存，并发改名不串档 */
      };
    } else {
      var ms = kept.map(function(m){ return { magnet: m, title: auto115OfflineTitle(m), state: 'idle' }; });
      t = {
        id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
        type: 'offline', multi: true,
        magnets: ms,
        steps: Auto115Core.newSteps('multi', auto115IsTvTask()), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
        filmId: auto115Doc && auto115Doc.filmId,   /* v327 归属快照：执行期防串档 */
        filmSnap: auto115FilmSnapOf(doc)   /* v538：影片身份随任务存，并发改名不串档 */
      };
    }
    doc.tasks.unshift(t);
    auto115Expanded[t.id] = true;
    return auto115Save(doc).then(function(){
      showToast('已加入自动化' + (kept.length > 1 ? '（' + kept.length + ' 条磁力）' : ''), 'success');
      auto115ComposerReset('magnetComposer');
      return openAuto115Page().then(function(){ return auto115Run(t); });
    });
  }).catch(function(e){ showToast((e && e.message) || '加入失败', 'error'); });
}
function auto115RetryStep(tid, key, force){
  var t = auto115Task(tid);
  if (!t) return Promise.resolve(null);
  return ensure115Cookie().then(function(ck){
    if (!ck){ showToast('请先到「设置 → 115 配置」登录', 'error'); return; }
    if (force){
      /* 兜底强启：不管队列里有没有别的任务，直接抢锁跑这一条（用户手动点火用） */
      auto115HoldLock(t);
      t.queued = false;
    } else {
      /* 清理脏的 runningId */
      auto115ClearDirtyLock();
      /* 有别的任务正在跑 → 本任务转为排队，等它终态后自动续跑 */
      if (auto115RunningId && auto115RunningId !== t.id && auto115Task(auto115RunningId)){
        t.queued = true;
        var cur = auto115Task(auto115RunningId);
        auto115Set(t, key, 'idle', '排队中：等「' + auto115TaskTitle(cur) + '」完成');
        auto115Save(); renderAuto115(); updateAutoBadge();
        return;
      }
      auto115HoldLock(t);
      t.queued = false;
    }
    var defs = auto115StepDefs(t); /* 按任务类型取步骤表：上传任务是 dir/upload，不是离线六步 */
    /* 已成功提交过离线的任务：重试/强启一律从「查进度」起步，不重置 submit、不再提交一次 */
    var keepSubmit = (key === 'submit' && auto115Submitted(t));
    var idx = -1;
    for (var i = 0; i < defs.length; i++) if (defs[i].key === key) idx = i;
    if (idx < 0) return;
    if (!keepSubmit){
      for (var j = idx; j < defs.length; j++){
        var s = auto115GetStep(t, defs[j].key);
        s.state = 'idle'; s.msg = ''; s.probes = 0; s.at = 0;
      }
    } else {
      var ws = auto115GetStep(t, 'wait');
      ws.state = 'idle'; ws.msg = ''; ws.probes = 0; ws.at = 0;
    }
    t.aborted = false;
    auto115Save(); renderAuto115(); auto115TbmRefreshIfOpen(t);
    if (keepSubmit) return auto115BeginWait(t);
    return auto115DispatchStep(t, key);
  }).catch(function(e){ showToast((e && e.message) || '重试失败', 'error'); });
}
/* 手动点火：任务卡在「待提交 / 排队中」时直接抢锁从第一步开始跑 */
function auto115ForceStart(tid){
  var t = auto115Task(tid);
  if (!t) return;
  showToast('立即开始…', 'info');
  /* 起始步骤判定收口在 auto115StartKey：整理=定位；已提交=查进度；其余=第一步 */
  return auto115RetryStep(tid, auto115StartKey(t), true);
}
function auto115RetryTask(tid){
  var t = auto115Task(tid);
  if (!t) return;
  var steps = t.steps || [];
  for (var i = 0; i < steps.length; i++){
    if (steps[i].state === 'fail') return auto115RetryStep(tid, steps[i].key);
  }
  var st = auto115Status(t);
  /* v396：已完成的任务也支持重试——整条重置后从起始步骤重跑。
     场景：任务被误判成功（v394「移动静默失败」就是改名成功、文件没搬），
     用户需要再跑一遍才能收尾；整理/离线链本身幂等（收拢、识别、改名、移动重复执行无害）。 */
  if (st.cls === 'ab-ok') return auto115RetryWhole(tid);
  /* 没有失败步骤：待提交/排队/已中止/卡在「进行中」→ 直接从头强启，不再干等队列（v334：覆盖 ab-run/ab-wait 卡死场景） */
  if (st.cls !== 'ab-fail') return auto115ForceStart(tid);
  showToast('没有失败的步骤', 'info');
}
/* 整条重跑（v396）：所有步骤清回 idle，再从 auto115StartKey 起步。
   - 整理任务：submit/wait 本来就 skip，保持不动；从「定位文件夹」重来。
   - 离线任务：已提交过则 startKey=wait（不会重复提交磁力），否则从 submit 开始。 */
function auto115RetryWhole(tid){
  var t = auto115Task(tid);
  if (!t) return Promise.resolve(null);
  var defs = auto115StepDefs(t);
  for (var i = 0; i < defs.length; i++){
    var key = defs[i].key;
    if (t.tidy && (key === 'submit' || key === 'wait')) continue;   // 整理任务没有下载段
    var s = auto115GetStep(t, key);
    if (!s) continue;
    s.state = 'idle'; s.msg = ''; s.probes = 0; s.at = 0;
  }
  t.aborted = false;
  t._collectErr = '';
  /* 清派生缓存（上次跑留下的整理计划/季夹映射/平铺标记）：重跑要按当前磁盘真实状态重新识别，
     否则 rename 会拿旧 plan 里的旧文件名去改（上次已改过名 → 撞名或回退）。 */
  delete t.tvPlan; delete t.tvSeasonMap; delete t.tvFlat;
  delete t.bindDelivered;   /* v417：重跑后要重新投递到绑定文件夹 */
  auto115Save();
  showToast('重新执行整条任务…', 'info');
  return auto115RetryStep(tid, auto115StartKey(t), true);
}
function auto115ContinueProbe(tid){
  var t = auto115Task(tid);
  if (!t) return Promise.resolve(null);
  return ensure115Cookie().then(function(ck){
    if (!ck){ showToast('请先登录 115', 'error'); return null; }
    return auto115StepWait(t, true);
  });
}
function auto115Abort(tid){
  var t = auto115Task(tid);
  if (!t) return;
  t.aborted = true;
  var w = auto115GetStep(t, 'wait');
  if (w.state === 'running'){ w.state = 'idle'; w.msg = '已手动中止'; }
  stopAuto115Probe();
  auto115Finish(t);
}
function auto115RemoveTask(tid){
  var t = auto115Task(tid);
  if (!t) return;
  var doc = auto115DocOf(t);
  if (!doc) return;
  doc.tasks = (doc.tasks || []).filter(function(x){ return x.id !== tid; });
  if (auto115RunningId === tid) auto115AdvanceQueue(null); // 删的是正在跑的任务 → 释放队列
  auto115Save(doc).then(function(){
    if (t.tbm && auto115TbmDetailOpen){ auto115TbmDetailOpen = false; auto115TbmDetailId = ''; switchPage('toolbox-magnet'); switchTbmTab('tasks'); }
    renderAuto115();
  });
}
/* ==========================================================
 * 文件整理：云下载里已经有这个片子（自己下的、以前下的），只是文件名和夹名不规范
 *   → 跳过「提交离线 / 等待离线」，从定位文件夹开始，复用后面改名整理的整套流程。
 * 定位靠标题相似度（夹名常常带 1080p、压制组、年份），匹配不唯一时弹候选让用户挑。
 * ========================================================== */
function auto115TidyTitles(doc){
  var out = [];
  var a = (doc && (doc.filmTitle || doc.dvdId)) || '';
  var b = (doc && doc.originalTitle) || '';
  var c = (doc && doc.dvdId) || '';
  if (a && out.indexOf(a) < 0) out.push(a);
  if (b && out.indexOf(b) < 0) out.push(b);
  if (c && out.indexOf(c) < 0) out.push(c);
  return out;
}
var tidyDirPending = [];
var tidyDirPicked = {};        /* cid/fid → true，已勾选的项 */
function auto115OpenTidy(){
  if (!currentDetailFilm){ showToast('请先打开一部影片', 'error'); return; }
  ensure115Cookie().then(function(ck){
    if (!ck){ showToast('请先到「设置 → 115 配置」登录', 'error'); return null; }
    return auto115EnsureDoc().then(function(){
      showToast('正在云下载里查找…', 'info');
      return auto115ListDir(C115_DEFAULT_DIR_CID, 'user_ptime');
    }).then(function(list){
      /* 两种形态都要能整理：① 装在文件夹里 ② 散在云下载根目录、名字不规范的单视频 */
      var folders = (list || []).filter(function(it){ return it && it.cid && !it.fid; });
      var vids = (list || []).filter(function(it){ return it && it.fid && auto115IsVideoName(it.n || it.name || ''); });
      var titles = auto115TidyTitles(auto115Doc);
      if (!titles.length){ showToast('缺少影片标题，没法匹配', 'error'); return null; }
      var m = Auto115Core.matchTidyDir(folders, titles, auto115Doc && auto115Doc.year);
      var mv = Auto115Core.matchTidyDir(vids, titles, auto115Doc && auto115Doc.year);
      /* V5 修复：文件夹与散装视频同场竞技，分高者赢（原来文件夹优先，散装视频哪怕 100 分也不看） */
      var bestF = (m.ok && m.best) ? m.best : null;
      var bestV = (mv.ok && mv.best) ? mv.best : null;
      /* v396：先把 ≥TIDY_PEER(80) 的相似项全部摘出来。即便命中一条满分也不再直接开跑——
         电视剧常是「剧名根夹 100 分 + 每集子夹 85 分」，只挑最高分那条会把整季漏在外面。
         只有「≥80 的仅一条」时才维持原来的一键直接整理，不打扰单夹影片。 */
      var cands = m.candidates.concat(mv.candidates);
      cands.forEach(function(c, i){ if (c._i == null) c._i = i; });
      var peers = cands.filter(function(c){ return Number(c.score) >= Auto115Core.TIDY_PEER; });
      if (peers.length > 1) return auto115ShowTidyCandidates(peers, true);
      if (bestF && (!bestV || bestF.score >= bestV.score)) return auto115StartTidy(bestF);
      if (bestV) return auto115StartTidy(bestV);
      /* v390：一个相似的都没有 → 不再直接报错，改为列出云下载目录下的**全部文件夹**让用户自己挑；
         名字不规范的散装视频也一并附在列表里（带「视频」标记），否则
         「片子散在云下载根目录、名字又认不出」这种情况就完全没路可走。
         两个入口都是 v391 的多选列表：相似候选与全部文件夹共用同一套勾选 UI */
      if (!cands.length) return auto115ShowTidyAllDirs(folders, vids);
      auto115ShowTidyCandidates(cands);
      return null;
    });
  }).catch(function(e){ showToast((e && e.message) || '查找失败', 'error'); });
}
/* 相似候选弹窗（v391）：与兜底列表统一成**多选**——电视剧常常一集一个文件夹，
   相邻几集分数几乎一样（拉开不到 TIDY_GAP）必然走到这条路，得能一次勾多个一起整理。
   v396：preselect=true 时默认勾上最像的那条（≥80 分的「高分多候选」场景）。
   ⚠️ 必须在排序之后取首项，否则勾到的是未排序前的第一条 */
function auto115ShowTidyCandidates(list, preselect){
  var items = (list || []).map(function(it, i){
    return { cid: String(it.cid), fid: it.fid ? String(it.fid) : '', n: it.n || '',
             size: Number(it.size) || 0, kind: it.fid ? '视频' : '', score: Number(it.score) || 0, _i: (it._i == null ? i : it._i) };
  }).filter(function(it){ return it.cid || it.fid; });
  if (!items.length){ showToast('没有可整理的候选', 'error'); return null; }
  items.sort(function(a, b){ return (b.score - a.score) || (a._i - b._i); });
  var tip = preselect
    ? ('找到 ' + items.length + ' 个高度相似的项，已勾选最像的，可再勾其它一起整理：')
    : '没自动认出来，勾选要整理的（可多选，百分比是相似程度）：';
  return auto115OpenTidyPick(items, tip, preselect ? items[0] : null);
}
/* 两个入口（相似候选 / 全部文件夹）共用的开窗：列表 + 勾选 + 「开始整理」确认 */
function auto115OpenTidyPick(list, tip, preselect){
  tidyDirPicked = {}; tidyDirPending = list || [];
  /* v396：可选预勾选（高分多候选场景默认勾最像的一条，用户只需补勾其它） */
  if (preselect && preselect.cid) tidyDirPicked[String(preselect.cid)] = true;
  var mask = document.getElementById('tidyDirMask');
  var sheet = document.getElementById('tidyDirSheet');
  var tipEl = document.getElementById('tidyDirTip');
  if (!mask || !sheet) return null;
  if (tipEl) tipEl.textContent = tip;
  renderTidyDirList();
  updateTidyDirOkBtn();
  mask.classList.add('show');
  sheet.classList.add('show');
  return null;
}
/* v390：一个相似的都认不出时的兜底 —— 列出云下载目录里的**全部文件夹**（名字不规范的散装视频
   附在后面、带「视频」标记）；有相似度的排前面，最可能的那个一眼可见 */
function auto115ShowTidyAllDirs(folders, vids){
  var titles = auto115TidyTitles(auto115Doc);
  var year = auto115Doc && auto115Doc.year;
  var list = [];
  (folders || []).forEach(function(it){
    if (!it || !it.cid) return;
    var n = it.n || it.name || '';
    list.push({ cid: String(it.cid), fid: '', n: n, size: 0, kind: '', score: Auto115Core.tidyScore(n, titles, year) });
  });
  (vids || []).forEach(function(it){
    if (!it || !it.fid) return;
    var n = it.n || it.name || '';
    list.push({ cid: String(it.fid), fid: String(it.fid), n: n, size: Number(it.s) || 0, kind: '视频', score: Auto115Core.tidyScore(n, titles, year) });
  });
  if (!list.length){ showToast('云下载里没有可整理的文件夹', 'error'); return null; }
  /* 记原始次序：同分时保持云下载原有顺序（Array.sort 不保证稳定） */
  list.forEach(function(it, i){ it._i = i; });
  list.sort(function(a, b){ return (b.score - a.score) || (a._i - b._i); });
  return auto115OpenTidyPick(list, '没自动认出来，从云下载里勾选要整理的（共 ' + list.length + ' 个，可多选）：');
}
/* 列表渲染：整行点按 = 切换勾选；右侧「分数 + 勾选圈」（分数为 0 的不显示百分比） */
function renderTidyDirList(){
  var listEl = document.getElementById('tidyDirList');
  if (!listEl) return;
  var check = '<span class="tidy-dir-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></span>';
  listEl.innerHTML = tidyDirPending.map(function(it, i){
    var cid = String(it.cid).replace(/[^0-9A-Za-z_-]/g, '');   /* 防御：只留安全字符再拼进 onclick */
    var on = !!tidyDirPicked[it.cid];
    /* best 只用于把「最像的那条」的百分比点成主题色（有分数才点） */
    var cls = 'tidy-dir-item multi' + (on ? ' on' : '') + ((i === 0 && it.score) ? ' best' : '');
    var score = it.score ? '<span class="tidy-dir-score">' + it.score + '%</span>' : '';
    return '<button type="button" class="' + cls + '" onclick="auto115ToggleTidyDir(\'' + cid + '\')">'
      + '<span class="tidy-dir-name">' + escapeHtml(it.n || '')
      + (it.kind ? '<span class="tidy-dir-kind">' + escapeHtml(it.kind) + '</span>' : '') + '</span>'
      + '<span class="tidy-dir-right">' + score + check + '</span>'
      + '</button>';
  }).join('');
}
/* 按列表顺序（相似度优先）取出已勾选项：建任务的先后顺序符合直觉 */
function tidyDirPickedList(){
  var out = [];
  for (var i = 0; i < tidyDirPending.length; i++){
    var it = tidyDirPending[i];
    if (it && tidyDirPicked[it.cid]) out.push(it);
  }
  return out;
}
function updateTidyDirOkBtn(){
  var b = document.getElementById('tidyDirOk');
  if (!b) return;
  var n = tidyDirPickedList().length;
  b.disabled = !n;
  b.style.opacity = n ? '' : '.45';
  b.textContent = n > 1 ? ('开始整理 ' + n + ' 个') : '开始整理';
}
function auto115ToggleTidyDir(cid){
  var key = String(cid);
  if (tidyDirPicked[key]) delete tidyDirPicked[key]; else tidyDirPicked[key] = true;
  renderTidyDirList();
  updateTidyDirOkBtn();
}
function auto115ConfirmTidyDirs(){
  var picked = tidyDirPickedList();
  if (!picked.length){ showToast('先勾选要整理的文件夹', 'info'); return; }
  auto115CloseTidyDirModal();
  auto115StartTidyMulti(picked);
}
function auto115CloseTidyDirModal(){
  var mask = document.getElementById('tidyDirMask');
  var sheet = document.getElementById('tidyDirSheet');
  if (mask) mask.classList.remove('show');
  if (sheet) sheet.classList.remove('show');
  tidyDirPicked = {};
  updateTidyDirOkBtn();
}
function auto115StartTidy(dir){ return auto115StartTidyMulti([dir]); }
/* 从目录条目构造一条整理任务（不含保存/启动）——单选与多选共用，保证两条路的字段完全一致 */
function auto115TidyTaskOf(doc, dir){
  var t = {
    id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: 'tidy', tidy: true,
    steps: auto115NewSteps('offline'), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
    filmId: (doc && doc.filmId) || (auto115Doc && auto115Doc.filmId),   /* v327 归属快照：执行期防串档 */
    filmSnap: auto115FilmSnapOf(doc)   /* v538：影片身份随任务存，并发不串档 */
  };
  /* 整理任务复用离线任务那张步骤表，但前两步（提交/等待）不走，标记为跳过 */
  auto115Set(t, 'submit', 'skip', '已有文件，跳过离线下载');
  auto115Set(t, 'wait', 'skip', '已有文件，跳过离线下载');
  if (dir && dir.fid){
    /* 选中散装视频：没有文件夹，后续只改名（需要文件夹的片会在 cleanup 阶段建好再并入） */
    t.noFolder = true;
    t.videoFid = String(dir.fid);
    t.videoName = dir.n || '';
    t.videoSize = Number(dir.size) || 0;
    t.keepFids = [t.videoFid];
  } else {
    t.offlineDirCid = String((dir && dir.cid) || '');
    t.offlineDirName = (dir && dir.n) || '';
  }
  t.tidyScore = (dir && dir.score) || 0;
  return t;
}
/* 建整理任务并开跑。dirs 允许多条（v390 多选）：第一条立即跑，其余标记排队，
   等前一条到终态后由 auto115AdvanceQueue → auto115KickStuck 依次续跑（沿用 115 队列约定）。
   注意：排队文案直接写步骤字段（不走 auto115Set，避免 N 条各存一次库），最后统一 save 一次。 */
function auto115StartTidyMulti(dirs){
  var list = (dirs || []).filter(function(d){ return d && (d.fid || d.cid); });
  if (!list.length){ showToast('没选中文件夹', 'error'); return Promise.resolve(null); }
  list.forEach(function(){ NfoCore.quotaInc('tidy115'); reportQuotaUse('tidy115'); });
  return auto115EnsureDoc().then(function(doc){
    /* v392：多选 = **一条任务**（选中的几个夹当成同一父夹下的多个子夹），不再是 N 条任务 */
    var t = (list.length === 1) ? auto115TidyTaskOf(doc, list[0]) : auto115TidyMultiTaskOf(doc, list);
    auto115Expanded[t.id] = true;
    doc.tasks.unshift(t);
    var headName = t.noFolder ? t.videoName : (t.offlineDirName || (list[0] && list[0].n) || '');
    return auto115Save().then(function(){
      showToast(list.length > 1 ? ('已收拢 ' + list.length + ' 个文件夹，开始整理')
                              : ('已定位「' + headName + '」，开始整理'), 'success');
      renderAuto115();
      return auto115Run(t);
    });
  }).catch(function(e){ showToast((e && e.message) || '整理失败', 'error'); });
}
/* 多选整理任务（v392）：来源记在 t.srcCids，执行时先收进同一个容器夹，之后完全走单夹流水线。
   条目结构：{cid, fid, n, size, kind, score}；散装视频的 cid 就是 fid（两个选择弹窗都这么填）。 */
function auto115TidyMultiTaskOf(doc, dirs){
  var list = (dirs || []).filter(function(d){ return d && (d.cid || d.fid); });
  var t = {
    id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
    type: 'tidy', tidy: true,
    steps: auto115NewSteps('offline'), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
    filmId: (doc && doc.filmId) || (auto115Doc && auto115Doc.filmId),   /* v327 归属快照：执行期防串档 */
    filmSnap: auto115FilmSnapOf(doc)   /* v538：影片身份随任务存，并发不串档 */
  };
  /* 复用离线步骤表，但前两步（提交/等待）不走 */
  auto115Set(t, 'submit', 'skip', '已有文件，跳过离线下载');
  auto115Set(t, 'wait', 'skip', '已有文件，跳过离线下载');
  t.srcCids = list.map(function(d){ return String(d.cid || d.fid); });
  t.srcNames = list.map(function(d){ return d.n || ''; });
  t.tidyScore = list.reduce(function(m, d){ return Math.max(m, Number(d.score) || 0); }, 0);
  return t;
}
/* 整理任务的第 3 步：定位文件夹（多数情况在点击时已定位好，这里直接确认；丢了就按标题重找一次） */
function auto115StepTidyMkdir(t){
  if (!auto115WriteEnter(t, 'mkdir')) return Promise.resolve(null);
  auto115Set(t, 'mkdir', 'running', '正在定位要整理的文件夹…');
  /* v392 多选整理：先把选中的几项收进同一个容器夹（剧集根夹 / 影片夹），之后一切按单夹流水线走 */
  if (t.srcCids && t.srcCids.length){
    return auto115TidyCollectSources(t).then(function(ok){
      if (!ok){
        auto115Set(t, 'mkdir', 'fail', t._collectErr || '收拢文件夹失败，点「重试」再试一次');
        auto115Finish(t); return null;
      }
      auto115Set(t, 'mkdir', 'ok', '已收拢 ' + t.srcCids.length + ' 项到「' + (t.offlineDirName || '整理夹') + '」');
      return auto115StepCleanup(t);
    }).catch(function(e){
      auto115Set(t, 'mkdir', 'fail', (e && e.message) ? e.message : '网络错误');
      auto115Finish(t); return null;
    });
  }
  /* 重试定位快路径：上次已定位过的直接放行（散装视频 / 已定文件夹） */
  if (t.noFolder && t.videoFid){
    auto115Set(t, 'mkdir', 'ok', '已定位视频：' + (t.videoName || ''));
    return auto115StepCleanup(t);
  }
  if (t.offlineDirCid && t.offlineDirCid !== C115_DEFAULT_DIR_CID){
    auto115Set(t, 'mkdir', 'ok', '已定位文件夹：' + (t.offlineDirName || ''));
    return auto115StepCleanup(t);
  }
  var _doc = auto115TaskDoc(t) || {};   /* v335：每任务自身身份（tbm→targetName、影片→归属文档），不读全局 auto115Doc —— 否则切走页面/多任务排队时全读同一个（错的）影片导致集体定位失败 */
  if (!auto115TidyTitles(_doc).length){ auto115Set(t, 'mkdir', 'fail', '缺少影片标题，没法定位'); auto115Finish(t); return Promise.resolve(null); }
  /* v354 期一：级联规则与磁力任务共用 Auto115Core.locatePlan（相似度评分，夹 vs 散装视频比分） */
  return auto115LocateTarget(t, 'tidy').then(function(hit){
    if (hit && hit.kind === 'file'){
      /* 散装视频赢 → 本任务切换为「无文件夹」模式，只改名 */
      t.noFolder = true;
      t.videoFid = String(hit.item.fid);
      t.videoName = hit.item.n || '';
      t.videoSize = Number(hit.item.size) || 0;
      t.keepFids = [t.videoFid];
      t.tidyScore = hit.score || 0;
      auto115Set(t, 'mkdir', 'ok', '已定位视频：' + t.videoName);
      return auto115StepCleanup(t);
    }
    if (hit && hit.kind === 'dir'){
      t.offlineDirCid = String(hit.item.cid); t.offlineDirName = hit.item.n || ''; t.tidyScore = hit.score || 0;
      auto115Set(t, 'mkdir', 'ok', '已定位文件夹：' + t.offlineDirName);
      return auto115StepCleanup(t);
    }
    auto115Set(t, 'mkdir', 'fail', '云下载里没找到相似的文件夹或视频'); auto115Finish(t); return null;
  }).catch(function(e){
    auto115Set(t, 'mkdir', 'fail', (e && e.message) ? e.message : '网络错误');
    auto115Finish(t); return null;
  });
}
/* 多选整理的「收拢」（v392）：先定容器夹，再把选中的几项移进去。容器按任务性质选：
   剧集 → 剧集根夹（同名直接复用）；AV / 已传 NFO 影片 → 影片夹；普通影片（播放器自己刮削、
   本来就不建文件夹）→ 临时夹（收尾清空后自动删）。收拢完正好符合「一个父夹里若干子夹」的心智模型，
   后续清理/识别/改名/建季夹全部复用既有单夹流水线。
   已经收进去的（重试/重复执行）不再重复移；失败直接让任务失败，不做「部分收拢」。 */
function auto115TidyCollectSources(t){
  var doc = auto115TaskDoc(t) || {};
  var isTv = auto115TaskIsTv(t);
  var ids = (t.srcCids || []).map(String).filter(Boolean);
  if (!ids.length){ t._collectErr = '没有可整理的来源'; return Promise.resolve(false); }
  /* 重试快路径：容器已就绪 → 只补移还没进去的 */
  var boxP;
  if (t.offlineDirCid && t.offlineDirCid !== C115_DEFAULT_DIR_CID && t.offlineDirName){
    boxP = Promise.resolve({ cid: String(t.offlineDirCid), name: t.offlineDirName });
  } else if (isTv && doc.filmTitle){
    boxP = auto115EnsureTvRoot(doc.filmTitle).then(function(cid){
      if (!cid) return null;
      t.multiBox = 'tv';
      return { cid: String(cid), name: auto115TvDirName(doc.filmTitle) };
    });
  } else {
    var nm = sanitizeName(doc.filmTitle || doc.dvdId || '');
    var lay = auto115MovieLayout(doc);
    if (lay.folder && nm){
      boxP = auto115EnsureFilmFolder(nm).then(function(cid){
        if (!cid) return null;
        t.multiBox = 'film';
        return { cid: String(cid), name: nm };
      });
    } else {
      var tmpName = (nm || '待整理') + '（整理中）';
      boxP = auto115Mkdir(tmpName).then(function(cid){
        if (!cid) return null;
        t.multiBox = 'tmp';
        return { cid: String(cid), name: tmpName };
      });
    }
  }
  return boxP.then(function(box){
    if (!box || !box.cid){ t._collectErr = '创建整理夹失败'; return false; }
    t.offlineDirCid = box.cid; t.offlineDirName = box.name;
    if (isTv) t.tvRootCid = t.tvRootCid || box.cid;
    return auto115ListDir(box.cid).then(function(inner){
      var inside = {};
      (inner || []).forEach(function(it){
        if (!it) return;
        if (it.fid) inside[String(it.fid)] = 1;
        if (it.cid) inside[String(it.cid)] = 1;
      });
      var todo = ids.filter(function(id){ return id !== box.cid && !inside[id]; });
      if (!todo.length) return true;
      return auto115MoveAllInto(todo, box.cid);
    });
  }).then(function(ok){
    if (!ok && !t._collectErr) t._collectErr = '把文件夹移进「' + (t.offlineDirName || '整理夹') + '」失败';
    return !!ok;
  });
}
/* 批量移入：v395 起统一走 auto115MoveFids（数组式→逗号式→逐条，逐段校验 state）；全部成功才算成功 */
function auto115MoveAllInto(ids, pid){
  var list = (ids || []).map(String).filter(Boolean);
  if (!list.length) return Promise.resolve(true);
  return auto115MoveFids(pid, list).then(function(r){ return r.fail === 0 && r.ok > 0; });
}

/* ============ 字幕搜索 / 下载 ============ */
var subCurrentLang = 'all';
var subCurrentSrc = 'assrt';   // 'assrt' 伪射手 | 'os' OpenSubtitles
var subCtrl = null;
var subResultsCache = [];
var subTitleMode = 'title';
var subTitleVal = '';
var subOrigVal = '';
var subYear = '';
var subUserEdited = false;
var subtitleReturnPage = 'settings';
/* 从详情页进入：带入当前影片 */
function openSubtitleSheet(){
  subtitleReturnPage = 'detail';
  openSubtitlePage(true);
}
/* 独立字幕下载页：fromDetail=true 时带入当前影片，否则留空可手输 */
function openSubtitlePage(fromDetail){
  var w = state.magnetWorker || DEFAULT_WORKER;
  // 字幕搜索仅满级可用（免费 / 中等不显示按钮、不可搜）；未满足时统一提示暂不可用，不暴露档位
  if (!state.activationCode || (state.tier || '') !== 'full'){ showToast('字幕功能暂不可用，请稍后再试。', 'error'); return; }
  if (!w){ showToast('字幕功能暂不可用，请稍后再试。', 'error'); return; }
  if (!fromDetail) subtitleReturnPage = 'settings';
  switchPage('subtitle');
  document.getElementById('subResults').innerHTML = '<div class="tmdb-msg">输入关键词后点击「搜索」</div>';
  subCurrentLang = 'all'; syncSubLangSelect();
  subCurrentSrc = 'assrt'; syncSubSrcBtn();
  subTitleMode = 'title'; syncSubTitleSeg();
  var fill = function(t, orig){
    subTitleVal = t || ''; subOrigVal = orig || ''; subYear = '';
    subUserEdited = false;
    var init = (subTitleMode === 'original') ? (subOrigVal || subTitleVal) : (subTitleVal || subOrigVal);
    document.getElementById('subQueryInput').value = init;
    onSubQueryChange();
    subUserEdited = false;
    // 仅填充输入框，不自动搜索（由「搜索」按钮触发）
  };
  if (fromDetail && currentDetailFilmId){
    loadFilm(currentDetailFilmId).then(function(film){
      var f = (film && film.data) || {};
      fill(f.title || currentDetailTitle || '', f.originaltitle || '');
    }).catch(function(){ fill(currentDetailTitle || '', ''); });
  } else if (fromDetail){
    fill(currentDetailTitle || '', '');
  } else {
    fill('', '');
  }
}
function closeSubtitlePage(){
  switchPage(subtitleReturnPage || 'settings');
}
function selectSubTitleMode(mode){
  subTitleMode = mode; syncSubTitleSeg();
  // 切换仅改输入框内容，不自动搜索（由「搜索」按钮触发）
  var v = (mode === 'original') ? (subOrigVal || subTitleVal) : (subTitleVal || subOrigVal);
  var input = document.getElementById('subQueryInput');
  input.value = v;
  onSubQueryChange();
  subUserEdited = false;
}
function syncSubTitleSeg(){
  var chips = document.querySelectorAll('#subCtrlRow .sub-seg-chip');
  chips.forEach(function(c){ c.classList.toggle('active', c.getAttribute('data-mode') === subTitleMode); });
}
function onSubQueryChange(){
  subUserEdited = true;
  var btn = document.getElementById('subQueryClear');
  var input = document.getElementById('subQueryInput');
  if (btn && input) btn.style.display = input.value ? 'flex' : 'none';
}
function clearSubQuery(){
  var input = document.getElementById('subQueryInput');
  if (input){ input.value = ''; onSubQueryChange(); input.focus(); }
}
function selectSubLang(lang){
  subCurrentLang = lang;
  syncSubLangSelect();
  // 仅切换语言筛选，不自动搜索（由「搜索」按钮触发）
}
function syncSubLangSelect(){
  var sel = document.getElementById('subLangSelect');
  if (sel) sel.value = subCurrentLang;
}
function onSubLangSelect(sel){ selectSubLang(sel.value); }
function cycleSubSrc(){
  var next = subCurrentSrc === 'os' ? 'assrt' : 'os';
  var btn = document.getElementById('subSrcBtn');
  if (!btn) return;
  var curEl = btn.querySelector('.flip-type-layer.is-current');
  var inEl = btn.querySelector('.flip-type-layer.is-incoming');
  if (!curEl || !inEl) return;
  inEl.textContent = subSrcLabel(next);
  requestAnimationFrame(function(){ btn.classList.add('animating'); });
  setTimeout(function(){
    subCurrentSrc = next;
    btn.classList.add('no-transition');
    curEl.textContent = subSrcLabel(next);
    btn.classList.remove('animating');
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ btn.classList.remove('no-transition'); }); });
  }, 260);
}
function syncSubSrcBtn(){
  var btn = document.getElementById('subSrcBtn');
  if (!btn) return;
  var curEl = btn.querySelector('.flip-type-layer.is-current');
  btn.classList.remove('animating');
  if (curEl) curEl.textContent = subSrcLabel(subCurrentSrc);
}
function subSrcLabel(src){ return src === 'os' ? 'Sub' : '伪射手'; }
function searchSubtitles(){
  var rawQ = (document.getElementById('subQueryInput').value || '').trim();
  var box = document.getElementById('subResults');
  if (!rawQ){ box.innerHTML = '<div class="tmdb-msg">请输入关键词</div>'; return; }
  if (!state.activationCode){ box.innerHTML = '<div class="tmdb-msg">字幕功能暂不可用，请稍后再试。</div>'; return; }
  var w = state.magnetWorker || DEFAULT_WORKER;
  if (!w){ box.innerHTML = '<div class="tmdb-msg">字幕功能暂不可用，请稍后再试。</div>'; return; }
  box.innerHTML = tmdbLoadingHtml(); startLoadingRotator(box, tmdbLoadingHtml);
  if (subCtrl) subCtrl.abort();
  subCtrl = new AbortController();
  // 年份从词中剥离，单独走 year 参数；代理再拼成「名称.年份」（点）。移除年份后清掉尾部多余的 . 和空格
  var yearMatch = rawQ.match(/\b(19|20)\d{2}\b/);
  var year = yearMatch ? yearMatch[1] : '';
  var q = rawQ.replace(/\b(19|20)\d{2}\b/g, '').replace(/[.\s]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!q) q = rawQ.replace(/\b(19|20)\d{2}\b/g, '').trim(); // 极端情况：整个词就是年份时退回原值
  var url = w.replace(/\/$/, '') + '/subtitles?action=search'
    + '&q=' + encodeURIComponent(q)
    + '&year=' + encodeURIComponent(year)
    + '&lang=' + encodeURIComponent(subCurrentLang)
    + '&code=' + encodeURIComponent(state.activationCode);
  var to = setTimeout(function(){ subCtrl.abort(); }, 35000);
  fetch(url, { signal: subCtrl.signal, cache: 'no-store' })
    .then(function(r){ return r.json().then(function(d){ return { ok: r.ok, d: d || null }; }).catch(function(){ return { ok: r.ok, d: null }; }); })
    .then(function(res){
      var d = res.d;
      if (d && d.error){ box.innerHTML = '<div class="tmdb-msg">搜索失败：' + escapeHtml(d.error) + '</div>'; return; }
      if (!res.ok){ box.innerHTML = '<div class="tmdb-msg">搜索失败：HTTP ' + res.status + '</div>'; return; }
      renderSubtitleResults(d && d.items ? d.items : [], (d && d.warnings) ? d.warnings : []);
    })
    .catch(function(err){
      if (err && err.name === 'AbortError'){ box.innerHTML = '<div class="tmdb-msg">搜索超时，请重试</div>'; }
      else { box.innerHTML = '<div class="tmdb-msg">搜索失败：' + escapeHtml((err&&err.message)||'网络错误') + '</div>'; }
    })
    .finally(function(){ clearTimeout(to); stopLoadingRotator(); });
}
function renderSubtitleResults(items, warnings){
  // 优先展示伪射手（同语言下伪射手排在 OpenSubtitles 之前）；Array.sort 在现代引擎稳定
  if (items && items.length){
    items = items.slice().sort(function(a, b){
      return (a.source === 'assrt' ? 0 : 1) - (b.source === 'assrt' ? 0 : 1);
    });
  }
  /* 缓存必须与**显示顺序**一致：downloadSubtitle(i) 用行号索引这份数组。
     以前在排序前赋值，点第 N 行会取到排序前的第 N 项（常常是上一行）→ 下载错字幕。 */
  subResultsCache = items || [];
  var box = document.getElementById('subResults');
  if (!items || !items.length){
    // 若某源报错（如 token 无效/配额用尽），把真实原因显式展示出来，而不是笼统显示「未找到字幕」
    if (warnings && warnings.length){
      box.innerHTML = '<div class="tmdb-msg">未找到字幕。<br><span style="font-size:12px;opacity:.72;line-height:1.5;display:block;margin-top:6px;">' + escapeHtml(warnings.join('；')) + '</span></div>';
    } else {
      box.innerHTML = '<div class="tmdb-msg">未找到字幕</div>';
    }
    return;
  }
  var html = '';
  if (warnings && warnings.length){
    html += '<div class="sub-warn">' + escapeHtml(warnings.join('；')) + '</div>';
  }
  for (var i = 0; i < items.length; i++){
    var it = items[i];
    var title = escapeHtml(it.title || '无标题');
    var src = it.source === 'assrt' ? '伪射手' : 'OS';
    var srcCls = it.source === 'assrt' ? 'sub-badge-assrt' : 'sub-badge-os';
    var lang = escapeHtml(it.langDesc || it.lang || '');
    var meta = [];
    if (it.downloads) meta.push('下载 ' + it.downloads);
    if (it.meta) meta.push(it.meta);
    html += '<div class="sub-item" onclick="downloadSubtitle(' + i + ')">'
      + '<span class="sub-badge ' + srcCls + '">' + src + '</span>'
      + '<div class="sub-info"><div class="sub-title">' + title + '</div>'
      + '<div class="sub-meta"><span class="sub-lang">' + lang + '</span>' + (meta.length ? '<span>' + meta.join(' · ') + '</span>' : '') + '</div></div>'
      + '<span class="sub-dl">\u2193</span>'
      + '</div>';
  }
  box.innerHTML = html;
}
function downloadSubtitle(idx){
  var it = subResultsCache[idx];
  if (!it) return;
  if ((state.tier || '') !== 'full'){ showToast('字幕下载暂不可用', 'error'); return; }
  var base = (state.magnetWorker || DEFAULT_WORKER).replace(/\/$/, '');
  if (!base){ showToast('字幕下载暂不可用', 'error'); return; }
  var name = (it.title || 'subtitle').replace(/[\\/:*?"<>|]/g, '_');
  var url = base + '/subtitles?action=download'
    + '&source=' + encodeURIComponent(it.source)
    + '&id=' + encodeURIComponent(it.id)
    + '&name=' + encodeURIComponent(name)
    + '&ext=' + encodeURIComponent(it.ext || 'srt')
    + '&code=' + encodeURIComponent(state.activationCode);
  showToast('下载中…', 'success');
  fetch(url, { cache: 'no-store' })
    .then(function(r){
      if (!r.ok) return r.json().then(function(d){ throw new Error((d&&d.error)||('HTTP '+r.status)); });
      // 代理对下载失败也可能返回 HTTP 200 + application/json 错误体；若不拦截会被当成字幕
      // 存成 .json（iOS 还会按 MIME 类型命名）。遇到 JSON 响应体直接解析并报错。
      var ct = (r.headers && r.headers.get) ? (r.headers.get('Content-Type') || '') : '';
      if (ct.indexOf('application/json') >= 0) {
        return r.json().then(function(d){ throw new Error((d&&d.error)||'下载失败'); });
      }
      return r.blob();
    })
    .then(function(blob){
      var bn = name + '.' + (it.ext || 'srt');
      var burl = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = burl; a.download = bn;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(burl); }, 4000);
      showToast('已下载，可在「文件」App 中查看', 'success');
    })
    .catch(function(err){ showToast('下载失败：' + escapeHtml((err&&err.message)||'网络错误'), 'error'); });
}

/* 文件名只读，自动同步：优先番号，无番号则同步影片名 */
function syncFilename(){
  var dvdidEl = editEl('dvdid');
  var titleEl = editEl('title');
  var fnEl = editEl('filename');
  if (!fnEl) return;
  var dvdid = (dvdidEl && dvdidEl.value || '').trim();
  var title = (titleEl && titleEl.value || '').trim();
  fnEl.value = dvdid || title || '';
}
function onTitleChanged(el){
  syncFilename();
  updateState();
}
function onDvdidInput(el){
  syncFilename();
  updateState();
}
function onPremieredChange(input){
  var valEl = editEl('premieredVal');
  if (valEl){
    if (input.value){
      valEl.textContent = input.value;
      valEl.classList.remove('empty');
    } else {
      valEl.textContent = '请选择';
      valEl.classList.add('empty');
    }
  }
  autoFillYear();
}
function autoFillYear(){
  var pel = editEl('premiered');
  var d = pel ? (pel.value || '') : '';
  if (d){ setYear(d.slice(0, 4)); }
  else { updateState(); }
}
function validateRating(el){
  var v = parseFloat(el.value);
  if (isNaN(v)) return;
  if (v < 0) el.value = '0';
  if (v > 10) el.value = '10';
}
/* ===== 字幕角标（影片级 hasSubtitle）：显示用 DOM overlay，导出用 canvas 烘焙，均不污染原图 ===== */
// 判断某条磁力是否带中文字幕（结构化 hasSubtitle 或标题含关键词兜底）
function isSubtitledMagnet(m){ return !!(m && (m.hasSubtitle || /字幕|中字|中文|双语|CC字幕/i.test(m.title || ''))); }
// 当前影片是否带字幕
function currentFilmHasSubtitle(){ return !!state.hasSubtitle; }
// 在容器（poster/fanart col 或卡片图）左上角加/移除字幕角标
function ensureSubtitleOverlay(container, on){
  if (!container) return;
  var old = container.querySelector(':scope > .img-sub-badge');
  if (on){
    if (!old){
      var b = document.createElement('div');
      b.className = 'img-sub-badge';
      b.textContent = '字幕';
      container.appendChild(b);
    }
  } else if (old){ old.remove(); }
}
// 刷新编辑页海报+剧照角标（关开关立即恢复，原图不动）
function refreshSubtitleBadges(){
  var on = currentFilmHasSubtitle();
  ensureSubtitleOverlay(editEl('posterUpload'), on);
  ensureSubtitleOverlay(editEl('fanartUpload'), on);
}
// 圆角胶囊路径
function roundRectPath(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
// 在图片 dataURL 左上角烘焙字幕角标，返回新 dataURL（失败/非 dataURL 则原样返回）
function drawSubtitleBadge(dataUrl){
  return new Promise(function(resolve){
    try {
      if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:') !== 0){ resolve(dataUrl); return; }
      var img = new Image();
      img.onload = function(){
        try {
          var w = img.naturalWidth, h = img.naturalHeight;
          if (!w || !h){ resolve(dataUrl); return; }
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          var ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          var base = Math.min(w, h);
          var pad = Math.max(8, Math.round(base * 0.03));
          var bw = Math.max(48, Math.round(base * 0.24));
          var bh = Math.max(22, Math.round(base * 0.095));
          var r = bh / 2;
          ctx.save();
          ctx.fillStyle = 'rgba(52,199,89,0.92)';
          roundRectPath(ctx, pad, pad, bw, bh, r);
          ctx.fill();
          var fs = Math.round(bh * 0.62);
          ctx.font = '700 ' + fs + 'px -apple-system, "PingFang SC", "Helvetica Neue", sans-serif';
          ctx.fillStyle = '#fff';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText('字幕', pad + bw / 2, pad + bh / 2 + 1);
          ctx.restore();
          resolve(c.toDataURL('image/jpeg', 0.92));
        } catch (e){ resolve(dataUrl); }
      };
      img.onerror = function(){ resolve(dataUrl); };
      img.src = dataUrl;
    } catch (e){ resolve(dataUrl); }
  });
}
function toggleSubtitle(){ var hs = editEl('hasSubtitle'); state.hasSubtitle = !!(hs && hs.checked); updateState(); refreshSubtitleBadges(); }
/* 人员头像属于共享弹窗（与编辑页无关），始终用无前缀的 personInput；海报/剧照/Logo 按编辑页前缀取 */
function triggerUpload(type){
  var el = (type === 'person') ? document.getElementById('personInput') : editEl(type + 'Input');
  if (el) el.click();
}
function replaceMedia(type){ triggerUpload(type); }
function onMediaColClick(type){
  if (state && state[type]) openImagePreview(type);
  else triggerUpload(type);
}
var previewType = '', previewList = [], previewIndex = 0;
var previewBound = false;
function buildPreviewTrack(){
  var track = document.getElementById('imagePreviewTrack');
  if (!track) return;
  track.innerHTML = previewList.map(function(url){
    return '<div class="ip-slide"><img src="' + escapeAttr(NfoCore.stillDisplayUrl(url)) + '" alt="预览" loading="lazy"></div>';
  }).join('');
}
function scrollPreviewTo(i, smooth){
  var track = document.getElementById('imagePreviewTrack');
  if (!track) return;
  var w = track.clientWidth;
  if (!w) return;
  track.scrollTo({ left: i * w, behavior: smooth ? 'smooth' : 'auto' });
}
function openImagePreview(type){
  var cur = state[type];
  if (!cur) return;
  previewType = type;
  var cands = state[type + 'Candidates'];
  previewList = (cands && cands.length > 1) ? cands.slice() : [cur];
  previewIndex = previewList.indexOf(cur);
  if (previewIndex < 0) previewIndex = 0;
  buildPreviewTrack();
  renderPreviewDots();
  setupImagePreviewSwipe();
  setupImagePreviewZoom();
  resetPreviewZoom();
  document.getElementById('imagePreviewMask').classList.add('show');
  document.getElementById('imagePreviewModal').classList.add('show');
  scrollPreviewTo(previewIndex, false);
}
function renderPreviewDots(){
  var box = document.getElementById('previewDots');
  if (!box) return;
  if (previewList.length <= 1){ box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = 'flex';
  box.innerHTML = '<span class="page-num">' + (previewIndex + 1) + ' / ' + previewList.length + '</span>';
}
/* 全屏图片缩放/平移状态与手势 */
var previewZoom = { scale: 1, tx: 0, ty: 0 };
function getCurrentPreviewImg(){
  var track = document.getElementById('imagePreviewTrack');
  if (!track) return null;
  var slide = track.querySelector('.ip-slide:nth-child(' + (previewIndex + 1) + ')');
  return slide ? slide.querySelector('img') : null;
}
function resetPreviewZoom(){
  var img = getCurrentPreviewImg();
  if (img) img.style.transition = '';
  previewZoom = { scale: 1, tx: 0, ty: 0 };
  applyPreviewZoom();
}
function applyPreviewZoom(){
  var img = getCurrentPreviewImg();
  var resetBtn = document.getElementById('resetZoomBtn');
  if (img){
    img.style.transform = 'translate3d(' + previewZoom.tx + 'px,' + previewZoom.ty + 'px,0) scale(' + previewZoom.scale + ')';
  }
  // 恢复按钮仅在放大时显示；下载按钮常驻（不在 actions 层控制显隐）
  if (resetBtn){
    resetBtn.classList.toggle('hidden', previewZoom.scale <= 1.05);
  }
}
function clampPreviewPan(){
  if (previewZoom.scale <= 1.05){
    previewZoom.tx = 0; previewZoom.ty = 0; previewZoom.scale = 1; return;
  }
  var track = document.getElementById('imagePreviewTrack');
  if (!track) return;
  var maxX = Math.max(0, track.clientWidth * (previewZoom.scale - 1) / 2);
  var maxY = Math.max(0, track.clientHeight * (previewZoom.scale - 1) / 2);
  previewZoom.tx = Math.max(-maxX, Math.min(maxX, previewZoom.tx));
  previewZoom.ty = Math.max(-maxY, Math.min(maxY, previewZoom.ty));
}
function getPinchDist(touches){
  var dx = touches[0].clientX - touches[1].clientX;
  var dy = touches[0].clientY - touches[1].clientY;
  return Math.sqrt(dx*dx + dy*dy);
}
function getPinchMid(touches){
  return { x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 };
}
var zoomRAF = false;
function scheduleApplyZoom(){
  if (zoomRAF) return;
  zoomRAF = true;
  requestAnimationFrame(function(){ zoomRAF = false; applyPreviewZoom(); });
}
function setupImagePreviewZoom(){
  var track = document.getElementById('imagePreviewTrack');
  if (!track || track.zoomBound) return;
  track.zoomBound = true;
  var startDist = 0, startScale = 1;
  var startMid = { x: 0, y: 0 }, trackCenter = { x: 0, y: 0 };
  var startX = 0, startY = 0, startTx = 0, startTy = 0;
  var panning = false;
  var lastTap = 0;
  function setZoomTransition(on){
    var img = getCurrentPreviewImg();
    if (img) img.style.transition = on ? '' : 'none';
  }
  track.addEventListener('touchstart', function(e){
    var img = getCurrentPreviewImg();
    if (!img) return;
    if (e.touches.length === 2){
      e.preventDefault();
      var rect = track.getBoundingClientRect();
      trackCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      startDist = getPinchDist(e.touches);
      startScale = previewZoom.scale;
      startMid = getPinchMid(e.touches);
      panning = false;
      setZoomTransition(false); // 手势过程中关掉过渡，跟手不拖尾
    } else if (e.touches.length === 1){
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startTx = previewZoom.tx;
      startTy = previewZoom.ty;
      panning = previewZoom.scale > 1.05;
      if (panning) setZoomTransition(false);
    }
  }, { passive: false });
  track.addEventListener('touchmove', function(e){
    if (e.touches.length === 2){
      e.preventDefault();
      var dist = getPinchDist(e.touches);
      if (startDist > 0){
        // 以双指中点为焦点缩放：图片不脱离手指，手感自然
        var newScale = Math.max(1, Math.min(5, startScale * (dist / startDist)));
        var f = newScale / startScale;
        var mid = getPinchMid(e.touches);
        previewZoom.scale = newScale;
        previewZoom.tx = (mid.x - trackCenter.x) - (startMid.x - trackCenter.x) * f;
        previewZoom.ty = (mid.y - trackCenter.y) - (startMid.y - trackCenter.y) * f;
        clampPreviewPan();
        scheduleApplyZoom();
      }
    } else if (e.touches.length === 1 && panning){
      e.preventDefault();
      var dx = e.touches[0].clientX - startX;
      var dy = e.touches[0].clientY - startY;
      previewZoom.tx = startTx + dx;
      previewZoom.ty = startTy + dy;
      clampPreviewPan();
      scheduleApplyZoom();
    }
  }, { passive: false });
  track.addEventListener('touchend', function(e){
    if (e.touches.length === 0){
      clampPreviewPan();
      applyPreviewZoom();
      panning = false;
    } else if (e.touches.length === 1){
      // 双指松一指后切换为单指平移
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startTx = previewZoom.tx;
      startTy = previewZoom.ty;
      panning = previewZoom.scale > 1.05;
    }
  });
  // 双击放大/恢复（带动画过渡）
  track.addEventListener('click', function(e){
    var now = Date.now();
    if (now - lastTap < 300){
      setZoomTransition(true);
      if (previewZoom.scale > 1.05) resetPreviewZoom();
      else {
        previewZoom.scale = 2.5;
        previewZoom.tx = 0; previewZoom.ty = 0;
        clampPreviewPan();
        applyPreviewZoom();
      }
    }
    lastTap = now;
  });
}
function downloadCurrentPreview(){
  var url = previewList[previewIndex];
  if (!url) return;
  var filename = 'nfo-image-' + (previewIndex + 1) + '.jpg';
  // 尝试从 URL 取真实后缀
  var extMatch = (url.split('?')[0] || '').match(/\.(jpe?g|png|gif|webp|bmp)$/i);
  if (extMatch) filename = 'nfo-image-' + (previewIndex + 1) + '.' + extMatch[1].toLowerCase();
  function doAnchor(blobOrDataUrl){
    if (typeof blobOrDataUrl === 'string'){
      var a = document.createElement('a');
      a.href = blobOrDataUrl; a.download = filename; a.click();
      return;
    }
    var objUrl = URL.createObjectURL(blobOrDataUrl);
    var a = document.createElement('a');
    a.href = objUrl; a.download = filename; a.click();
    setTimeout(function(){ URL.revokeObjectURL(objUrl); }, 5000);
  }
  // iOS 用 Web Share（files）可直接在系统分享面板里「存储到照片」；其余环境回退下载
  function shareOrDownload(blob){
    try {
      if (navigator.canShare && typeof File !== 'undefined' &&
          navigator.canShare({ files: [ new File([blob], filename, { type: blob.type || 'image/jpeg' }) ] })){
        navigator.share({ files: [ new File([blob], filename, { type: blob.type || 'image/jpeg' }) ] })
          .catch(function(){ doAnchor(blob); });
        return;
      }
    } catch (_) {}
    doAnchor(blob);
  }
  if (url.indexOf('data:') === 0){
    fetch(url).then(function(r){ return r.blob(); }).then(function(b){ shareOrDownload(b); }).catch(function(){ doAnchor(url); });
    return;
  }
  fetch(NfoCore.stillDisplayUrl(url))
    .then(function(r){ return r.blob(); })
    .then(function(blob){ shareOrDownload(blob); })
    .catch(function(err){
      showToast('下载失败：' + (err && err.message ? err.message : '网络错误'));
    });
}
/* 用原生的横向 scroll-snap 轮播替代手动拖拽 transform：iOS 惯性滚动丝滑，
   滚动停止后用 rAF 计算最近一页更新索引与指示点（裁剪态下同步 state） */
function setupImagePreviewSwipe(){
  var track = document.getElementById('imagePreviewTrack');
  if (!track || previewBound) return;
  previewBound = true;
  var ticking = false;
  track.addEventListener('scroll', function(){
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function(){
      ticking = false;
      var w = track.clientWidth;
      if (!w) return;
      var i = Math.round(track.scrollLeft / w);
      if (i === previewIndex || i < 0 || i >= previewList.length) return;
      previewIndex = i;
      resetPreviewZoom();
      renderPreviewDots();
      if (previewType){
        var durl = previewList[i];
        cropOriginals[previewType] = durl;
        state[previewType] = durl;
        renderMediaThumb(previewType, durl);
      }
    });
  }, { passive: true });
}
function closeImagePreview(){
  resetPreviewZoom();
  document.getElementById('imagePreviewMask').classList.remove('show');
  document.getElementById('imagePreviewModal').classList.remove('show');
  var track = document.getElementById('imagePreviewTrack');
  if (track) track.innerHTML = '';
}
/* ===== v509：剧照列表页长按 → 「存储到照片」 =====
   复用首页卡片那套 520ms 长按手势 + showContextSheet 浮动菜单，菜单只有一项。
   touchstart 就预取图片 blob：iOS 的 navigator.share(files) 必须在用户手势里同步调用，
   等点击菜单项再 fetch 会丢手势，分享面板就弹不出来（只能退回下载到文件）。 */
var ssLongPressBlob = null;
function ssShotFilename(idx, url){
  var ext = (String(url || '').split('?')[0] || '').match(/\.(jpe?g|png|gif|webp|bmp)$/i);
  return 'nfo-image-' + (idx + 1) + '.' + (ext ? ext[1].toLowerCase() : 'jpg');
}
function ssPrefetchShot(idx){
  ssLongPressBlob = null;
  var url = (previewList || [])[idx];
  if (!url) return;
  var src = (String(url).indexOf('data:') === 0) ? url : NfoCore.stillDisplayUrl(url);
  var filename = ssShotFilename(idx, src);
  fetch(src).then(function(r){ return r.blob(); }).then(function(blob){
    if (blob && blob.size) ssLongPressBlob = { idx: idx, blob: blob, filename: filename };
  }).catch(function(){});
}
function ssSaveShotToPhotos(idx){
  previewIndex = idx;                        // 回退到通用下载函数时按下标取图
  var rec = ssLongPressBlob;
  if (rec && rec.idx === idx){
    ssLongPressBlob = null;
    try {
      var f = new File([rec.blob], rec.filename, { type: rec.blob.type || 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [f] })){
        navigator.share({ files: [f] }).catch(function(){});   // 用户取消分享：静默
        return;
      }
    } catch (_) {}
  }
  downloadCurrentPreview();                  // 不支持文件分享 / 预取未完成 → 走原有兜底
}
function bindStillsStreamLongPress(){
  var track = document.getElementById('stillsStreamTrack');
  if (!track || track.getAttribute('data-lp-bound')) return;
  track.setAttribute('data-lp-bound', '1');    // track.innerHTML 每次重建，事件委托只绑一次
  var timer = null, sx = 0, sy = 0, fired = false;
  function point(e){
    var t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;
    return { x: t.clientX || 0, y: t.clientY || 0 };
  }
  function shotIdx(e){
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || !/(^|\s)ss-img(\s|$)/.test(t.className || '')) return -1;
    var i = parseInt(t.getAttribute('data-idx'), 10);
    return isNaN(i) ? -1 : i;
  }
  track.addEventListener('touchstart', function(e){
    var idx = shotIdx(e);
    if (idx < 0) return;
    var ctx = document.getElementById('contextSheet');
    if (ctx && ctx.classList.contains('show')) return;   // 菜单已开，交给外部点击关闭
    var p = point(e); sx = p.x; sy = p.y; fired = false;
    ssPrefetchShot(idx);
    clearTimeout(timer);
    (function(curIdx, ax, ay){
      timer = setTimeout(function(){
        fired = true;
        if (navigator.vibrate) navigator.vibrate(15);
        showContextSheet('', [
          { label: '存储到照片', icon: 'save', onClick: function(){ ssSaveShotToPhotos(curIdx); } }
        ], { x: ax, y: ay });
      }, 520);
    })(idx, p.x, p.y);
  }, { passive: true });
  track.addEventListener('touchmove', function(e){
    if (timer == null) return;
    var p = point(e);
    if (Math.abs(p.x - sx) > 10 || Math.abs(p.y - sy) > 10){ clearTimeout(timer); timer = null; }
  }, { passive: true });
  function end(e){
    clearTimeout(timer); timer = null;
    if (fired && e.cancelable) e.preventDefault();   // 抑制合成 click
  }
  track.addEventListener('touchend', end, { passive: false });
  track.addEventListener('touchcancel', end, { passive: true });
  track.addEventListener('contextmenu', function(e){ e.preventDefault(); });
}
function openStillsStream(idx){
  if (!currentDetailShots || !currentDetailShots.length) return;
  previewType = '';   // 不关联编辑态字段，仅预览
  previewList = currentDetailShots.slice();
  previewIndex = Math.max(0, Math.min(idx, previewList.length - 1));
  var track = document.getElementById('stillsStreamTrack');
  if (!track) return;
  // 竖向瀑布流：首张上方黑块 + 每张剧照 + 张间黑块（最后一张下方自然也有黑块）
  var html = '<div class="stills-stream-block ss-block-top"></div>';
  for (var i = 0; i < previewList.length; i++){
    html += '<img class="ss-img" data-idx="' + i + '" src="' + escapeAttr(NfoCore.stillDisplayUrl(previewList[i])) +
            '" alt="剧照' + (i + 1) + '" loading="' + (i < 4 ? 'eager' : 'lazy') + '">';
    var blockCls = (i === previewList.length - 1) ? 'stills-stream-block ss-block-edge' : 'stills-stream-block';
    html += '<div class="' + blockCls + '"></div>';
  }
  track.innerHTML = html;
  bindStillsStreamLongPress();
  document.getElementById('stillsStreamMask').classList.add('show');
  document.getElementById('stillsStreamModal').classList.add('show');
  document.documentElement.classList.add('stills-open');
  // 滚动到点击的剧照（顶部留一点黑块间距）
  var target = track.querySelector('img.ss-img[data-idx="' + previewIndex + '"]');
  if (target) track.scrollTop = Math.max(0, target.offsetTop - 8);
}
function closeStillsStream(){
  ssLongPressBlob = null;
  var ctx = document.getElementById('contextSheet');
  if (ctx && ctx.classList.contains('show')) closeAllSheets();   // 菜单还开着就一起收掉
  document.getElementById('stillsStreamMask').classList.remove('show');
  document.getElementById('stillsStreamModal').classList.remove('show');
  document.documentElement.classList.remove('stills-open');
  var track = document.getElementById('stillsStreamTrack');
  if (track){ track.innerHTML = ''; track.onscroll = null; }
}
function renderMediaThumb(type, url){
  var col = editEl(type + 'Upload');
  if (!col) return;
  col.style.backgroundImage = 'url(' + url + ')';
  col.style.backgroundSize = 'cover';
  col.style.backgroundPosition = 'center';
  col.style.borderRadius = 'var(--radius-sm)';
  var box = col.querySelector('.media-add-box');
  if (box) box.style.display = 'none';
  var toolbar = editEl(type + 'Toolbar');
  if (toolbar) toolbar.style.display = 'flex';
  var close = editEl(type + 'Close');
  if (close) close.style.display = 'flex';
  var bar = editEl(type + 'Bar');
  if (bar) bar.style.display = 'flex';
  refreshSubtitleBadges();   // 渲染图片后按 hasSubtitle 叠加/移除角标
}
function deleteMedia(type){
  if (!state[type]) return;
  state[type] = null;
  delete cropOriginals[type];
  clearMediaThumb(type);
  updateState();
  showToast('已清除' + (type === 'poster' ? '海报' : (type === 'fanart' ? '剧照' : '图片')), 'success');
}
function handleImageUpload(e, type){
  var file = e.target.files && e.target.files[0];
  if (!file) return e.target.value = '';
  var reader = new FileReader();
  reader.onload = function(ev){
    var raw = ev.target.result;
    var origKey = getCropOriginalKey(type);
    if (type === 'poster' || type === 'fanart' || type === 'person'){
      cropOriginals[origKey] = raw; // 缓存原图，便于二次裁剪
    }
    if (type === 'poster' || type === 'fanart'){
      state[type] = raw;
      openCrop(type);
    } else if (type === 'person'){
      state.personPhoto = raw;
      openCrop('person');
    } else {
      state[type] = raw;
      renderMediaThumb(type, raw);
      updateState();
    }
  };
  reader.readAsDataURL(file);
  e.target.value = '';
}
function handleNfoImport(e){
  var file = e.target.files && e.target.files[0];
  if (!file) return e.target.value = '';
  var reader = new FileReader();
  reader.onload = function(ev){
    try {
      var xml = new DOMParser().parseFromString(ev.target.result, 'application/xml');
      var g = function(tag){ var n = xml.querySelector(tag); return n ? n.textContent : ''; };
      setFieldVal('title', g('title'));
      setFieldVal('dvdid', g('dvdid'));
      syncFilename();                        // 文件名只读：优先番号，无番号用片名
      setFieldVal('originaltitle', g('originaltitle'));
      setFieldVal('premiered', g('premiered'));
      if (g('premiered')) onPremieredChange({ value: g('premiered') }); else setYear(g('year'));
      setFieldVal('runtime', g('runtime'));
      setFieldVal('plot', g('plot'));
      setFieldVal('rating', g('rating'));
      var m = g('mpaa'); if (m) setMpaa(m);
      var genres = Array.prototype.slice.call(xml.querySelectorAll('genre')).map(function(n){ return n.textContent; });
      state.genres = genres.slice(); genres.forEach(function(x){ if (state.genreNormal.indexOf(x) < 0) state.genreNormal.push(x); }); savePresets(); renderGenreChips();
      var countries = Array.prototype.slice.call(xml.querySelectorAll('country')).map(function(n){ return n.textContent; });
      state.countries = countries.slice(); renderCountryChips();
      var directors = Array.prototype.slice.call(xml.querySelectorAll('director')).map(function(n){ return { name: n.textContent, role: '导演', photo: null }; });
      var actors = Array.prototype.slice.call(xml.querySelectorAll('actor')).map(function(n){ return { name: (n.querySelector('name')||{}).textContent||'', role: (n.querySelector('role')||{}).textContent||'', photo: null }; });
      state.directors = directors; state.actors = actors; renderCast();
      showToast('已导入 NFO', 'success');
    } catch(err){ showToast('NFO 解析失败', 'error'); }
  };
  reader.readAsText(file);
  e.target.value = '';
}

/* —— 人员管理 —— */
function renderCast(){
  renderCastGroup((editPrefix || '') + 'directorCard', state.directors, 'director');
  renderCastGroup((editPrefix || '') + 'actorCards', state.actors, 'actor');
}
function onPersonDeptChange(sel){ document.getElementById('personDeptVal').textContent = sel.value; }
function renderCastGroup(containerId, items, mode){
  var container = document.getElementById(containerId);
  var html = items.map(function(p, idx){
    var avatar = p.photo
      ? '<div class="ci-avatar" style="background-image:url(' + escapeAttr(p.photo) + ')" onclick="editCastAvatar(\'' + mode + '\',' + idx + ')"></div>'
      : '<div class="ci-avatar" onclick="editCastAvatar(\'' + mode + '\',' + idx + ')"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>';
    var role = mode === 'director' ? (p.dept || '导演') : (p.role || '演员');
    return '<div class="cast-item" onclick="openPersonSheet(\'' + mode + '\',' + idx + ')">' +
      avatar + '<span class="ci-del" onclick="event.stopPropagation();deleteCastItem(\'' + mode + '\',' + idx + ')">×</span>' +
      '<div class="ci-name">' + escapeHtml(p.name || '未命名') + '</div>' +
      '<div class="ci-role">' + escapeHtml(role) + '</div></div>';
  }).join('');
  var addLabel = mode === 'director' ? '添加' : '添加';
  html += '<div class="cast-add" onclick="openPersonSheet(\'' + mode + '\',-1)">' +
    '<div class="ca-box"><span>＋</span></div>' +
    '<div class="ca-label">' + addLabel + '</div></div>';
  container.innerHTML = html;
}
function deleteCastItem(mode, idx){
  var arr = mode === 'director' ? state.directors : state.actors;
  arr.splice(idx, 1);
  renderCast();
  showToast('已删除');
}
/* 点击演员头像：已有头像直接进入裁剪，无头像则打开人员编辑上传 */
function editCastAvatar(mode, idx){
  if (event && event.stopPropagation) event.stopPropagation();
  var arr = mode === 'director' ? state.directors : state.actors;
  var p = arr[idx];
  if (!p) return;
  personState.mode = mode;
  personState.index = idx;
  if (p.photo){
    state.personPhoto = p.photo;
    cropOriginals[getCropOriginalKey('person')] = p.photo;
    openCrop('person');
  } else {
    openPersonSheet(mode, idx);
  }
}
function openPersonSheet(mode, index){
  personState.mode = mode;
  personState.index = (typeof index === 'number') ? index : -1;
  var isEdit = personState.index >= 0;
  var title = (mode === 'director' ? (isEdit ? '编辑职员' : '添加职员') : (isEdit ? '编辑演员' : '添加演员'));
  document.getElementById('personSheetTitle').textContent = title;
  var p = isEdit
    ? (mode === 'director' ? state.directors[personState.index] : state.actors[personState.index])
    : { name: '', role: '', dept: '导演', photo: '' };
  document.getElementById('personName').value = p.name || '';
  var dept = p.dept || '导演';
  document.getElementById('personDept').value = dept;
  document.getElementById('personDeptVal').textContent = dept;
  document.getElementById('personDeptRow').style.display = (mode === 'director') ? 'flex' : 'none';
  document.getElementById('personRole').value = p.role || '';
  document.getElementById('personRoleRow').style.display = (mode === 'director') ? 'none' : 'flex';
  state.personPhoto = p.photo || null;
  cropOriginals[getCropOriginalKey('person')] = p.photo || null;
  var preview = document.getElementById('personAvatarPreview');
  if (p.photo){
    preview.style.backgroundImage = 'url(' + p.photo + ')';
    preview.classList.add('has-photo');
  } else {
    preview.style.backgroundImage = '';
    preview.classList.remove('has-photo');
  }
  document.getElementById('personDelBtn').style.display = isEdit ? 'block' : 'none';
  openSheet('personSheet');
}
function savePerson(){
  var name = (document.getElementById('personName').value || '').trim();
  if (!name) return showToast('请输入姓名');
  var role = (document.getElementById('personRole').value || '').trim();
  var photo = state.personPhoto || '';
  var item;
  if (personState.mode === 'director'){
    var dept = document.getElementById('personDept').value || '导演';
    item = { name: name, dept: dept, role: '', photo: photo };
  } else {
    item = { name: name, role: role, photo: photo };
  }
  var arr = personState.mode === 'director' ? state.directors : state.actors;
  if (personState.index >= 0){
    arr[personState.index] = item;
  } else {
    arr.push(item);
  }
  state.personPhoto = null;
  renderCast();
  closeAllSheets();
  showToast('已保存', 'success');
}
function deletePerson(){
  if (personState.index < 0) return;
  var arr = personState.mode === 'director' ? state.directors : state.actors;
  arr.splice(personState.index, 1);
  state.personPhoto = null;
  renderCast();
  closeAllSheets();
  showToast('已删除');
}
function saveToDisk(){
  /* v490：点「保存」= 一次用户动作，保存后连带的元数据/封面补拉都算这一次的额度。 */
  if (NfoCore.beginTmdbAction) NfoCore.beginTmdbAction();
  var title = getVal('title');
  var filename = getVal('filename');
  if (!filename && !title){ showToast('请先填写影片名或文件名', 'error'); return; }
  var film = NfoCore.buildFilmFromCurrent();
  saveFilm(film).then(function(){
    currentFilmId = film.id;
    // 保存后回到首页对应的 影片/XV 列表（按分级自动归属）
    state.overviewTab = isAvFilm(film) ? 'xv' : 'movie';
    var tabs = document.getElementById('overviewTabs');
    if (tabs) tabs.querySelectorAll('.seg button').forEach(function(b){ b.classList.toggle('active', b.dataset.tab === state.overviewTab); });
    goAfterEdit(film.id);
    renderOverview();
    // 保存完成后按配置自动清理过期缓存
    clearExpiredFilms();
    showToast('已保存', 'success');
    // 保存后检查影片数量，达到上限附近时提醒（延迟以免覆盖保存提示）
    checkFilmCap(1500);
    // 先存原文；保存时即显示首页剧照刷新图标，等数据加载完再翻译（手动编辑无后续异步，立即 flush）
    NfoCore.markPendingTranslate(film.id);
    flushPendingTranslate(film.id);
    maybeFetchAiReview(film.id);       // v502：保存时生成精彩评论（幂等）
  }).catch(function(err){
    showToast('保存失败：' + ((err && err.message) || '存储不可用'), 'error');
  });
}
/* 搜索结果点击：抓到元数据后立即保存并跳首页对应 tab（图片后台加载完再静默补存，见 silentRefreshCurrentFilm） */
function quickSaveAndHome(){
  var title = getVal('title'); var filename = getVal('filename');
  if (!filename && !title){ showToast('缺少影片名，无法保存', 'error'); return Promise.resolve(); }
  // 行为计费（v500）：「保存到首页」是一次保存行为，先核减 TMDB保存 额度；超额拦截
  return consumeSaveQuota().then(function(gate){
    if (!gate.ok){
      showToast('今日保存次数已用完，请明日再试', 'error');
      return Promise.resolve();
    }
    NfoCore.quotaInc('tmdbSave');   // 即时本地显示（服务端已在 /quota/consume 核减）
    var film = NfoCore.buildFilmFromCurrent();
    return saveFilmWithMerge(film).then(function(result){
      var saved = result.film;
      currentFilmId = saved.id;
      // 保存后回到首页对应的 影片/XV 列表（按分级自动归属）
      state.overviewTab = isAvFilm(saved) ? 'xv' : 'movie';
      var tabs = document.getElementById('overviewTabs');
      if (tabs) tabs.querySelectorAll('.seg button').forEach(function(b){ b.classList.toggle('active', b.dataset.tab === state.overviewTab); });
      renderOverview(); clearExpiredFilms();
      goAfterEdit(saved.id);
      showToast(result.merged ? '已合并更新并保存' : '已保存，返回首页', 'success');
      checkFilmCap(1500);
      // 先存原文；保存时即显示首页剧照刷新图标，等 silentRefresh（图片/简介加载完）后由 flushPendingTranslate 翻译
      NfoCore.markPendingTranslate(saved.id);
      maybeFetchAiReview(saved.id);    // v502：保存时生成精彩评论（幂等）
    }).catch(function(err){
      showToast('保存失败：' + ((err && err.message) || '存储不可用'), 'error');
    });
  });
}
/* 行为计费（v500）：向服务端 /quota/consume 核减一次 TMDB保存 额度；返回 {ok}。
   超额 ok:false（拦截保存）；网络异常 fail-open 放行，避免误伤。 */
function consumeSaveQuota(){
  return getActivationCode().then(function(code){
    var base = state.magnetWorker || DEFAULT_WORKER;
    return fetch(base + '/quota/consume?field=tmdbSave&code=' + encodeURIComponent(code || ''), { cache: 'no-store' })
      .then(function(r){ return r.json(); })
      .then(function(d){
        if (!d) return { ok: true };
        if (d.unlimited) return { ok: true };
        return { ok: d.ok !== false && (d.remaining === undefined || d.remaining > 0) };
      });
  }).catch(function(){ return { ok: true }; });
}
/* 图片加载完成后，用当前编辑态覆盖保存一次，补全 poster/fanart 等，并刷新首页（无提示） */
function silentRefreshCurrentFilm(){
  if (!currentFilmId) return;
  var film = NfoCore.buildFilmFromCurrent();
  film.id = currentFilmId;
  saveFilm(film).then(function(){
    renderOverview();
    // 图片/元数据刷新完成后，再翻译标题/简介（此时数据已全，避免保存到一半就翻、简介还没到）
    flushPendingTranslate(currentFilmId);
  }).catch(function(){});
}

/* 列表 sheet 完成按钮 */
function listSheetConfirm(){
  if (listState.mode === 'multi'){
    var sel = listState.tempSel.slice();
    closeAllSheets();
    if (listState.onConfirm) listState.onConfirm(sel);
  } else {
    closeAllSheets();
  }
}
var HEALING_PHRASES = [
  '慢慢变好就行','今天也要开心','一切都会好的','愿你温柔以待','日子清净无忧',
  '所求皆能如愿','所行皆是坦途','心若向阳花开','岁月静好安然','万物皆可期待',
  '保持热爱前行','不负时光馈赠','做自己的太阳','生活值得期待','每一天都发光',
  '温柔且有力量','眼里藏着星光','心中有爱无畏','踏实走过每天','好运正在路上',
  '微笑面对生活','当下即是美好','珍惜每个今天','简单就是幸福','被爱包围的人',
  '勇敢奔赴山海','平凡亦有光芒','累了就歇一歇','相信自己可以','世界因你可爱',
  '得失都是风景','静待花开有时','人间值得热爱','心事终将散去','愿你喜乐安宁',
  '脚步温柔坚定','把日子过成诗','风吹过的夏天','阳光洒满窗台','月亮也在陪伴',
  '星星为你闪烁','雨后会见彩虹','云朵知道答案','风也为你停留','花会沿路盛开',
  '未来闪闪发光','想要的都会来','被幸福追着跑','今天比昨天好','明天又是新生'
];
function tmdbLoadingHtml(){
  return '<div class="tmdb-msg"><span class="flower-spin">🌸</span>' + (state.themeHidden ? randomAdultLoadingPhrase() : '搜索中') + '</div>';
}
var _loadingRotTimer = null;
function startLoadingRotator(el, render){
  stopLoadingRotator();
  if (!el) return;
  _loadingRotTimer = setInterval(function(){
    if (!el || !el.isConnected){ stopLoadingRotator(); return; }
    el.innerHTML = render();
  }, 3000);
}
function stopLoadingRotator(){
  if (_loadingRotTimer){ clearInterval(_loadingRotTimer); _loadingRotTimer = null; }
}
function randomAdultLoadingPhrase(){
  if (!currentAdultPhrases.length) return '';
  return currentAdultPhrases[Math.floor(Math.random() * currentAdultPhrases.length)];
}
// 运行时缓存：启动时从 IndexedDB 载入用户自定义短语；应用不内置短语，未导入则为空
var currentAdultPhrases = [];
var ADULT_PHRASES_KEY = 'adultLoadingPhrases';
function getAdultLoadingPhrases(){
  return idbGet('kv', ADULT_PHRASES_KEY).then(function(v){
    return (v && Array.isArray(v.list) && v.list.length) ? v.list : [];
  });
}
function setAdultLoadingPhrases(list){
  return idbPut('kv', ADULT_PHRASES_KEY, { list: list });
}
var lastPhraseText = '';
function pickRandomPhrase(){
  var pool = HEALING_PHRASES;
  if (pool.length <= 1) return pool[0] || '';
  var p;
  do { p = pool[Math.floor(Math.random() * pool.length)]; }
  while (p === lastPhraseText);
  lastPhraseText = p;
  return p;
}
/* v462：首页左上胶囊 = 时段问候 + 「·」 + 六字短语 + ✨（例：早上好·所求皆能如愿✨）。
   短语按 30 分钟一个 slot 换一句，同一 slot 内反复渲染都返回同一句，切回首页不会跳字。 */
function greetWordOfHour(h){
  if (h >= 6 && h < 8) return '早上好';
  if (h >= 8 && h < 11) return '上午好';
  if (h >= 11 && h < 14) return '中午好';
  if (h >= 14 && h < 17) return '下午好';
  if (h >= 17 && h < 19) return '傍晚好';
  if (h >= 19 && h < 23) return '晚上好';
  if (h >= 23 || h < 5) return '夜深了';
  return '天要亮了';
}
var greetPhraseCache = { slot: -1, text: '' };
function currentGreetingPhrase(){
  var now = new Date();
  var slot = Math.floor((now.getHours() * 60 + now.getMinutes()) / 30);
  if (slot !== greetPhraseCache.slot || !greetPhraseCache.text){
    greetPhraseCache.slot = slot;
    greetPhraseCache.text = pickRandomPhrase();
  }
  return greetPhraseCache.text;
}
/* 停在首页半小时也要换词：只重写那几个字，60 秒一次，代价可以忽略 */
setInterval(function(){
  if (window.HomeHero && window.HomeHero.syncHead) window.HomeHero.syncHead();
}, 60000);
function setWelcome(){
  var h = new Date().getHours();
  var greet = greetWordOfHour(h);
  /* v452：新首页的问候语在 hero 顶部的胶囊里，交给 home-hero 同步；
     旧的 welcomeSub / welcomeTitle / datePill 节点已经不在了，取不到就跳过，别再空指针。 */
  if (window.HomeHero && window.HomeHero.syncHead) window.HomeHero.syncHead();
  var sub = document.getElementById('welcomeSub');
  if (sub) sub.textContent = greet + '，';
  var titleEl = document.getElementById('welcomeTitle');
  if (titleEl && titleEl.firstChild && titleEl.firstChild.nodeType === 3) titleEl.firstChild.textContent = currentGreetingPhrase() + ' ';
  var now = new Date();
  var wd = ['周日','周一','周二','周三','周四','周五','周六'][now.getDay()];
  var pill = document.getElementById('datePill');
  if (pill) pill.textContent = (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + wd;
}
/* 「即将清除」遮罩判定：仅 14d/3d 模式（6h 窗口太短、预警无意义），距清除剩不足 1 天且未锁定；
   已过期的影片由 clearExpiredFilms 直接删除，等不到遮罩 */
function isFilmExpiringSoon(f){
  var ms = (state.autoClear === '14d') ? 14 * 864e5 : (state.autoClear === '3d') ? 3 * 864e5 : 0;
  if (!ms || f.locked) return false;
  var remain = (f.updatedAt || 0) + ms - Date.now();
  return remain > 0 && remain < 864e5;
}
/* 长按菜单「重置清除」：仅把 updatedAt 归到当前时间，让清除计时从头再走（14d/3d 模式剩不足 1 天时菜单出现此；
   注意不是刷新——不做任何网络请求，影片元数据/封面/锁定状态全部原样保留）。重置后遮罩立即消失 */
function resetExpireTimer(id){
  loadFilm(id).then(function(film){
    if (!film) return;
    film.updatedAt = Date.now();
    return saveFilm(film).then(function(){
      showToast('已重置清除计时', 'success');
      renderOverview();
    });
  }).catch(function(){ showToast('重置失败，请再试', 'error'); });
}
var hiResPool = {};            // 影片id → 高清封面 dataURL：不再整段 base64 塞进 HTML 属性（方案二），渲染字符串瘦身
var renderOverviewSeq = 0;     // 分帧渲染防串台：新一轮渲染开始后，旧渲染还没铺完的批次自动作废
/* v452：首页整块交给 home-hero.js（海报焦点 + 三排横滑 + 二级「全部」页）。
   这个函数是所有「数据变了要刷新首页」的公共入口，保留原签名，内部转调新模块；
   拿不到新模块（比如被裁掉的构建）时才退回旧的三列网格。 */
function renderOverview(){
  /* v453：这里被 bootApp 放在 rAF 里调用，同步抛错会让那个 Promise 永远不 resolve，
     启动页就一直停着。所以整段都兜住，出错也返回一个已完成的 Promise。 */
  try {
    if (window.HomeHero && document.getElementById('homeRows')){
      return Promise.resolve(window.HomeHero.render());
    }
  } catch (e) {}
  var grid = document.getElementById('overviewGrid');
  var empty = document.getElementById('overviewEmpty');
  if (!grid) return Promise.resolve();
  var seq = ++renderOverviewSeq;
  return listFilms().then(function(films){
    if (seq !== renderOverviewSeq) return;
    if (!state.themeHidden) films = films.filter(function(f){ return !isAvFilm(f); });
    else if (state.overviewTab === 'xv') films = films.filter(function(f){ return isAvFilm(f); });
    else films = films.filter(function(f){ return !isAvFilm(f); });
    if (!films.length){
      grid.innerHTML = '';
      empty.style.display = '';
      return;
    }
    empty.style.display = 'none';
    hiResPool = {};
    /* 单卡 HTML（原内联构建抽出，内容不变） */
    function ovCardHtml(f){
      var enc = escapeAttr(encodeURIComponent(f.id));
      var subOn = !!(f.data && f.data.hasSubtitle);   // 持久化字幕标记
      var d0 = f.data || {};
      var avMask = !!state.avCoverMask && isAvFilm(f);   // v446：里模式下 AV 卡片只露番号，不露封面
      var lightUrl = d0.poster || f.posterDataUrl || '';   // 轻量封面（搜索列表自带的小图）优先秒显
      var hiRes = f.posterDataUrl || '';                    // 高清大图：只进 hiResPool，渲染完由 applyOverviewHiResSwap 后台换图
      if (!avMask && hiRes && hiRes !== lightUrl) hiResPool[f.id] = hiRes;   // 屏蔽封面时不排高清图，省流量
      var posterCls = (isAvFilm(f) && lightUrl && !avMask) ? 'mc-poster av-poster' : 'mc-poster';
      var poster = avMask
        ? '<div class="mc-poster av-cover-mask">' + avCoverMaskHtml(d0.dvdId || f.title || f.id) + (subOn ? '<div class="img-sub-badge">字幕</div>' : '') + '</div>'
        : (lightUrl
          ? '<div class="' + posterCls + '"' + (hiRes && hiRes !== lightUrl ? ' data-hrid="' + enc + '"' : '') + ' style="background-image:url(' + escapeAttr(lightUrl) + ')">' + (subOn ? '<div class="img-sub-badge">字幕</div>' : '') + '</div>'
          : '<div class="mc-poster" style="background:linear-gradient(135deg,#cfd0da,#a9aab8);"></div>');
      var hasTrailer = !!(f.data && f.data.trailer);
      var badgeHtml = '';
      if (f.rating) badgeHtml += '<div class="mc-rating">' + escapeHtml(f.rating) + '</div>';
      if (hasTrailer) badgeHtml += '<div class="mc-trailer"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></div>';
      var badges = badgeHtml ? '<div class="mc-badges">' + badgeHtml + '</div>' : '';
      var lock = f.locked ? '<div class="mc-lock"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10V8a6 6 0 1 1 12 0v2"/><rect x="4" y="10" width="16" height="11" rx="2"/></svg></div>' : '';
      var trBadge = (state.translatingIds && state.translatingIds.has(f.id)) ? '<div class="mc-translating"><span class="tr-spin"></span></div>' : '';
      var expMask = isFilmExpiringSoon(f) ? '<div class="mc-expire-mask"><span>即将清除该影片</span></div>' : '';
      var cardTitle = (isAvFilm(f) && f.data && f.data.dvdId) ? (f.data.dvdId || '').toUpperCase() : (f.title || f.id);
      var title = '<div class="mc-title">' + escapeHtml(cardTitle) + '</div>';
      // 注意：点击走 addEventListener 绑定（见 bindOverviewLongPress），不在此内联 onclick 嵌入 id，
      // 避免片名含单引号时 escapeAttr 转义破坏 JS 字符串导致点击失效。
      return '<div class="movie-card-wrap" data-id="' + enc + '">'
           + '<div class="movie-card">' + poster + badges + lock + trBadge + expMask + '</div>' + title + '</div>';
    }
    /* 分帧渲染（用户拍板「前九个秒出+其余异步加载」）：先铺前 9 张（一屏）立即可见，
       其余分批异步补齐——整墙卡片一次性 innerHTML 重建是 tab 切换卡顿的主因 */
    var BATCH = 9, idx = 0;
    function afterChunk(startIdx){
      bindOverviewLongPress(startIdx);
      applyOverviewPosterCrop();
      applyOverviewHiResSwap();
    }
    function nextChunk(){
      if (seq !== renderOverviewSeq || idx >= films.length) return;
      var slice = films.slice(idx, idx + BATCH);
      var startIdx = idx;
      grid.insertAdjacentHTML('beforeend', slice.map(ovCardHtml).join(''));
      idx += slice.length;
      afterChunk(startIdx);
      if (idx < films.length){
        // 首批铺完等真正上屏一帧再补后续批（后续批用 0 延时连续铺）
        if (startIdx === 0) requestAnimationFrame(function(){ setTimeout(nextChunk, 0); });
        else setTimeout(nextChunk, 0);
      }
    }
    grid.innerHTML = '';
    nextChunk();
  }).catch(function(){
    if (seq !== renderOverviewSeq) return;   // 旧渲染的失败不得清掉新一轮内容
    grid.innerHTML = '';
    empty.style.display = '';
  });
}
/* 首页 AV 封面方向感知：宽海报裁右半部分使用，竖海报直接使用（复用 cropRightHalfAuto）；
   分帧渲染会多次调用，cropDone 标记防同一张重复裁（cropRightHalfAuto 无缓存，重跑就是重复画布开销） */
function applyOverviewPosterCrop(){
  var nodes = document.querySelectorAll('.mc-poster.av-poster');
  if (!nodes || !nodes.length) return;
  nodes.forEach(function(el){
    if (el.dataset.cropDone) return;
    el.dataset.cropDone = '1';
    var bg = el.style.backgroundImage || '';
    var m = bg.match(/url\(["']?([^"')]+)["']?\)/);
    if (!m) return;
    var url = m[1];
    cropRightHalfAuto(url).then(function(cropped){
      if (cropped && cropped !== url) el.style.backgroundImage = 'url(' + cropped + ')';
    }).catch(function(){});
  });
}
/* 首页封面：轻量图秒显后，后台加载高清 dataURL 并替换（AV 同步重裁右半）；
   高清 dataURL 存 hiResPool（渲染时填充），HTML 里只放 data-hrid 影片id 引用 */
function applyOverviewHiResSwap(){
  var nodes = document.querySelectorAll('.mc-poster[data-hrid]');
  if (!nodes || !nodes.length) return;
  nodes.forEach(function(el){
    if (el.dataset.hrGo) return;   // 分帧多次调用防重复加载
    var wrap = el.closest('.movie-card-wrap');
    if (!wrap) return;
    var hr = hiResPool[decodeURIComponent(wrap.getAttribute('data-id') || '')];
    if (!hr) return;
    el.dataset.hrGo = '1';
    var setBg = function(u){ el.style.backgroundImage = 'url(' + escapeAttr(u) + ')'; };
    var img = new Image();
    img.onload = function(){
      if (el.classList.contains('av-poster')){
        cropRightHalfAuto(hr).then(function(c){ setBg((c && c !== hr) ? c : hr); }).catch(function(){ setBg(hr); });
      } else {
        setBg(hr);
      }
    };
    img.onerror = function(){};
    img.src = hr;
  });
}

/* ===== M4：持久化 / TMDB / 裁剪 / NFO / 导出 / 概览 ===== */

/* —— IndexedDB（NFOEditorFS：仅 kv store，存影片与配置）—— */
var currentFilmId = null;
var currentFilmLocked = false;
var DB_NAME = 'NFOEditorFS', DB_VERSION = 2;
function openDB(){
  if (openDB._p) return openDB._p;   // 缓存 Promise，避免初始化时并发重复 open
  openDB._p = new Promise(function(res, rej){
    var req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = function(){
      var db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = function(){ res(req.result); };
    req.onerror = function(){ rej(req.error); };
  });
  return openDB._p;
}
function idbGet(store, key){
  return openDB().then(function(db){
    return new Promise(function(res, rej){
      var tx = db.transaction(store, 'readonly');
      var r = tx.objectStore(store).get(key);
      r.onsuccess = function(){ res(r.result); };
      r.onerror = function(){ rej(r.error); };
    });
  });
}
function idbPut(store, key, val){
  return openDB().then(function(db){
    return new Promise(function(res, rej){
      var tx = db.transaction(store, 'readwrite');
      var req = tx.objectStore(store).put(val, key);
      req.onsuccess = function(){ res(); };
      req.onerror = function(){ rej(req.error || tx.error); };
      tx.onerror = function(){ rej(tx.error); };
    });
  });
}
function idbDelete(store, key){
  return openDB().then(function(db){
    return new Promise(function(res, rej){
      var tx = db.transaction(store, 'readwrite');
      var req = tx.objectStore(store).delete(key);
      req.onsuccess = function(){ res(); };
      req.onerror = function(){ rej(req.error || tx.error); };
      tx.onerror = function(){ rej(tx.error); };
    });
  });
}
function idbGetAll(store){
  return openDB().then(function(db){
    return new Promise(function(res, rej){
      var tx = db.transaction(store, 'readonly');
      var r = tx.objectStore(store).getAll();
      r.onsuccess = function(){ res(r.result || []); };
      r.onerror = function(){ rej(r.error); };
    });
  });
}

/* —— 标签预设库 + 禁用状态持久化 —— */
function savePresets(){
  idbPut('kv', 'presets', {
    countryPresets: state.countryPresets,
    genreNormal: state.genreNormal,
    genreAdult: state.genreAdult,
    countryDisabled: Array.from(state.countryDisabled),
    genreNormalDisabled: Array.from(state.genreNormalDisabled),
    genreAdultDisabled: Array.from(state.genreAdultDisabled)
  }).catch(function(){});
}
function loadPresets(){
  return idbGet('kv', 'presets').then(function(v){
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v.countryPresets)) state.countryPresets = v.countryPresets;
    if (Array.isArray(v.genreNormal)) state.genreNormal = v.genreNormal;
    if (Array.isArray(v.genreAdult)) state.genreAdult = v.genreAdult;
    if (Array.isArray(v.countryDisabled)) state.countryDisabled = new Set(v.countryDisabled);
    if (Array.isArray(v.genreNormalDisabled)) state.genreNormalDisabled = new Set(v.genreNormalDisabled);
    if (Array.isArray(v.genreAdultDisabled)) state.genreAdultDisabled = new Set(v.genreAdultDisabled);
  });
}

/* —— 影片记录（kv store，key = film:<id>） —— */
/* v540：影片列表内存缓存。listFilms 原先每次都 idbGetAll('kv') 把整个库（含每部片的 base64
   封面大图）全量反序列化进内存；首页渲染 / 保存后刷新 / 60 秒定时刷新 / 容量检查都会各来一次，
   存片多时是继启动之后的第二个卡顿与内存热点。这里缓存首次读到的影片数组，写入时统一失效。
   返回数组用 slice() 浅拷贝，避免调用方 sort/reverse 污染缓存（元素本身只读，已被就地修改均走 loadFilm→saveFilm）。 */
var _filmsCache = null;
function invalidateFilmsCache(){ _filmsCache = null; }
function saveFilm(film){
  return idbPut('kv', NfoCore.filmKey(film.id), film).then(function(r){ invalidateFilmsCache(); return r; });
}
function loadFilm(id){ return idbGet('kv', NfoCore.filmKey(id)); }
function deleteFilm(id){
  /* 影片删除时一并清除其 115 自动化记录：否则记录会残留成孤儿（任务列表/已完成项仍能点开、上传 NFO 指向已删影片） */
  if (auto115Doc && auto115Doc.filmId === id){ auto115Doc = null; auto115ReleaseLock(); }
  if (auto115ExecDoc && auto115ExecDoc.filmId === id) auto115ExecDoc = null;
  return Promise.all([
    idbDelete('kv', NfoCore.filmKey(id)),
    idbDelete('kv', auto115Key(id)).catch(function(){}) // 无自动化记录时忽略
  ]).then(function(r){ invalidateFilmsCache(); return r; });
}
function listFilms(){
  if (_filmsCache) return Promise.resolve(_filmsCache.slice());
  return idbGetAll('kv').then(function(all){
    var films = (all || []).filter(function(v){ return v && typeof v === 'object' && v.__type === 'film'; })
      .sort(function(a,b){ return (b.updatedAt||0) - (a.updatedAt||0); });
    _filmsCache = films;
    return films.slice();
  });
}

/* —— 搜索结果保存时跨源去重合并 —— */
function normalizeDvdId(id){ return String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function hasMergeValue(v){
  if (v === null || v === undefined) return false;
  if (typeof v === 'string' && !v.trim()) return false;
  if (Array.isArray(v) && v.length === 0) return false;
  if (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) return false;
  return true;
}
/* 查找已存在的同部影片：优先按番号，无番号按片名 */
function findExistingFilm(film){
  return listFilms().then(function(films){
    var d = film.data || {};
    if (d.dvdId){
      var needle = normalizeDvdId(d.dvdId);
      for (var i = 0; i < films.length; i++){
        var fd = films[i].data || {};
        if (fd.dvdId && normalizeDvdId(fd.dvdId) === needle) return films[i];
      }
    }
    var title = (d.title || film.title || '').trim();
    if (title){
      var needleTitle = title.toLowerCase();
      for (var i = 0; i < films.length; i++){
        var ft = ((films[i].data && films[i].data.title) || films[i].title || '').trim().toLowerCase();
        if (ft === needleTitle) return films[i];
      }
    }
    return null;
  });
}
/* 合并两部影片：新数据有值则替换，空值保留旧数据；锁定状态始终保留旧值 */
function mergeFilmData(oldFilm, newFilm){
  var merged = JSON.parse(JSON.stringify(oldFilm));
  merged.updatedAt = newFilm.updatedAt || Date.now();
  if (newFilm.source) merged.source = newFilm.source;
  if (newFilm.adult !== undefined) merged.adult = newFilm.adult;
  ['title','rating','posterDataUrl'].forEach(function(k){
    if (hasMergeValue(newFilm[k])) merged[k] = newFilm[k];
  });
  var oldD = merged.data || {};
  var newD = newFilm.data || {};
  Object.keys(newD).forEach(function(k){
    if (hasMergeValue(newD[k])) oldD[k] = newD[k];
  });
  merged.data = oldD;
  return merged;
}
/* 保存并自动合并：搜索页点击保存时调用，编辑页 saveToDisk 保持独立不清空 */
function saveFilmWithMerge(film){
  return findExistingFilm(film).then(function(existing){
    if (!existing) return saveFilm(film).then(function(){ return { film: film, merged: false }; });
    var merged = mergeFilmData(existing, film);
    return saveFilm(merged).then(function(){ return { film: merged, merged: true }; });
  });
}

/* —— API Key（kv store） —— */
function getTMDBKey(){ return idbGet('kv', 'apiKey').then(function(v){ return v || ''; }); }
function setTMDBKey(k){ return idbPut('kv', 'apiKey', k || ''); }
function getMagnetConfig(){ return idbGet('kv', 'magnetConfig').then(function(v){ return v || null; }); }
function getActivationCode(){ return idbGet('kv', 'activationCode').then(function(v){ return v || ''; }); }
function setActivationCode(v){ return idbPut('kv', 'activationCode', v || ''); }
function getTier(){ return idbGet('kv', 'tier').then(function(v){ return v || ''; }); }
function setTier(v){ return idbPut('kv', 'tier', v || ''); }
/* 剧照档位上限：免费 1 张、中等 5 张、高级 8 张（高级不卡上限，可看全部；仅高级出现「加载更多」） */
function getShotCap(){ var t = state.tier || ''; if (t === 'full') return 8; if (t === 'medium') return 5; return 1; }
function setMagnetConfig(cfg){ return idbPut('kv', 'magnetConfig', cfg || {}); }
/* JavBus 基址：由「Worker 代理地址」自动推导（state.magnetWorker + '/javbus'），无需单独配置输入框。
   必须带 DEFAULT_WORKER 兜底：否则未填 Worker 地址时 base 变成相对路径 /javbus，
   请求会打到 GitHub Pages 自己域名（Pages 404），而 TMDB/磁力/字幕都有兜底唯独 javbus 挂 */
function javbusApiBase(){ return (state.magnetWorker || DEFAULT_WORKER || '').replace(/\/+$/, '') + '/javbus'; }

/* ===== v534：D1 元数据补缺（只读，失败静默）=====
   日常以 JavBus 为主，D1 只补 JavBus 没有的字段。番号归一化（去横杠小写）由后台变体匹配，
   结果按 queryCode 回填。任何失败都返回空对象，绝不影响搜索/详情主流程。 */
function d1NormCode(code){ return String(code || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
var d1Cache = {};   // 归一化番号 → item；本次会话内查过的不再重复请求
function fetchD1Meta(codes){
  var need = [], seen = {};
  (codes || []).forEach(function(c){
    var k = d1NormCode(c);
    if (k && !seen[k] && !(k in d1Cache)){ seen[k] = 1; need.push(k); }
  });
  if (!need.length){
    var hit = {};
    (codes || []).forEach(function(c){ var k = d1NormCode(c); if (k in d1Cache) hit[k] = d1Cache[k]; });
    return Promise.resolve(hit);
  }
  var base = javbusApiBase();
  return javFetchRetry(base + '/api/d1?codes=' + encodeURIComponent(need.join(',')) + '&_=' + Date.now(), { cache: 'no-store' })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){
      var hit = {};
      (j && j.items || []).forEach(function(it){ if (it.queryCode){ d1Cache[it.queryCode] = it; hit[it.queryCode] = it; } });
      (codes || []).forEach(function(c){ var k = d1NormCode(c); if (k in d1Cache && !hit[k]) hit[k] = d1Cache[k]; });
      return hit;
    })
    .catch(function(){
      var hit = {};
      (codes || []).forEach(function(c){ var k = d1NormCode(c); if (k in d1Cache) hit[k] = d1Cache[k]; });
      return hit;
    });
}
/* v535：D1 关键词搜索（JavBus 无结果时的兜底）。番号/片名/演员模糊匹配，失败静默返回空数组。
   命中结果同时塞进 d1Cache，卡片进详情补字段时可零请求复用。 */
function fetchD1Search(q){
  q = String(q || '').trim();
  if (!q) return Promise.resolve([]);
  var base = javbusApiBase();
  return javFetchRetry(base + '/api/d1/search?q=' + encodeURIComponent(q) + '&_=' + Date.now(), { cache: 'no-store' })
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){
      var items = (j && j.items) || [];
      items.forEach(function(it){
        var k = it.queryCode || d1NormCode(it.code);
        if (k && !d1Cache[k]) d1Cache[k] = it;
      });
      return items;
    })
    .catch(function(){ return []; });
}

/* —— TMDB 常量 —— */
var TMDB_API_BASE = 'https://api.themoviedb.org/3';
/* TMDB_IMG_BASE 已迁入共享核心 src/core-shared.js（经 NfoCore.tmdbImgUrl 引用）；此处不再定义本地常量 */
/* 部署者填写的公共 Worker 地址（磁力 / 字幕 / JavBus / 图片代理通用）。
   留空则回落到用户在「设置 → 应用配置 → 代理服务」自行填写的 Worker；
   填了之后普通用户无需配置即可使用受限功能。手机端与 PC 端共用同一地址。 */
var DEFAULT_WORKER = 'https://nfo-magnet-proxy-vercel.vercel.app';
/* 拼 TMDB 图片地址。image.tmdb.org 自带 Access-Control-Allow-Origin:*，
   浏览器可直接 fetch+blob+canvas 转 dataURL 存 IndexedDB（省 Worker 流量，免费档刷剧照不占额度）。始终直连。 */
function tmdbImgUrl(path, size){ return NfoCore.tmdbImgUrl(path, size); }
/* CC_MAP（ISO 3166-1 → 中文国名）已迁入共享核心 src/core-shared.js（NfoCore.CC_MAP）；populateFromTMDB 改调 NfoCore.normalizeTmdbFilm，本地不再引用 CC_MAP */

/* ===== v424 智能搜索（只动 TMDB 影视搜索；JAV / 磁力搜索不涉及）=====
   一次点击 = 一次额度：同批次内并发 movie / tv / person 多个请求共享一个 qid（见 core-shared.tmdbRequest）。
   流程：并发搜电影 + 剧集 → 命中哪类就只显示哪类（不合并）→ 两类都空才去搜人物。
   切换类型：按钮立即翻牌 + 结果区立即进 loading，防抖窗口过后才真正发请求（连点只发最后一次）；
   另一类的结果刚才已经拿到、在缓存里，就直接渲染，0 请求。
   请求序号兜底：过期结果一律丢弃，慢的电影结果不会覆盖后来的剧集结果。 */
var TMDB_RESEARCH_DELAY = 400;   // 切换类型后的防抖窗口（连点只保留最后一次）；想更慢改成 1000 即可
var _tmdbResearchTimer = null;
var _tmdbSearchSeq = 0;
var _tmdbCache = {};      // 当前关键词下已拿到的结果：{ movie:[], tv:[], person:[] }
var _tmdbCacheQ = '';     // 缓存归属的关键词，换词即失效

function tmdbPath(type){ return type === 'tv' ? '/search/tv' : (type === 'person' ? '/search/person' : '/search/movie'); }
function tmdbNewQid(){ return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function cancelTmdbResearch(){
  if (_tmdbResearchTimer){ clearTimeout(_tmdbResearchTimer); _tmdbResearchTimer = null; }
}
function tmdbResetCache(q){ if (_tmdbCacheQ !== q){ _tmdbCache = {}; _tmdbCacheQ = q; } }
function tmdbReqBase(key, code, qid){
  return { ownKey: key, workerBase: state.magnetWorker || DEFAULT_WORKER, code: code, qid: qid };
}
/* 渲染某一类型的结果（只渲染这一类，不合并另一类） */
function renderTmdbType(list, type, py){
  state.tmdbMediaType = type;
  syncRightSideControls();          // 命中后才让右上角的类型切换出现
  if (type === 'person'){ renderTMDBPersonResults(list || []); return; }
  if (!list || !list.length){
    var box = document.getElementById('tmdbResults');
    if (box) box.innerHTML = '<div class="tmdb-msg">没有找到匹配的' + tmdbTypeLabel(type) + '结果<br>可以切到其它类型再看看</div>';
    return;
  }
  renderTMDBResults(NfoCore.rankTitleYearResults(list, py));
}
/* 点「搜索」/ 回车：自动判定类型的一次点击 */
var _lastSearchSig = '', _lastSearchTs = 0;
function searchTMDB(fallbackOrig){
  var q = (document.getElementById('tmdbQuery').value || '').trim();
  if (!q){ showToast('请输入影片名', 'error'); return; }
  var py = NfoCore.parseTitleYear(q);
  var sig = (py.title + ' ' + (py.year || '')).toLowerCase().trim();
  var now = Date.now();
  // 行为计费（v500）：同词 3 秒内重复点击搜索不计数、不复搜（防误触双连点）
  if (sig && sig === _lastSearchSig && (now - _lastSearchTs) < 3000) return;
  _lastSearchSig = sig; _lastSearchTs = now;
  cancelTmdbResearch();
  tmdbResetCache(q);
  addSearchHistory(q);
  // 新的一次搜索：类型未知 → 先把右上角切换藏起来，等命中再决定显示什么
  state.tmdbMediaType = '';
  syncRightSideControls();
  var seq = ++_tmdbSearchSeq;
  var box = document.getElementById('tmdbResults');
  box.innerHTML = tmdbLoadingHtml(); startLoadingRotator(box, tmdbLoadingHtml);
  Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    var key = res[0] || '', code = res[1] || '';
    var adult = state.themeHidden ? 'true' : 'false';   // 里模式解锁后包含成人内容
    var base = tmdbReqBase(key, code, tmdbNewQid());    // 整个点击共用一个 qid = 只算一次额度
    var py = NfoCore.parseTitleYear(q);                 // v398：「标题.年份」拆开搜、命中置顶
    var params = { language: 'zh-CN', include_adult: adult, query: py.title };
    // 单类失败不影响另一类；ok=false 的结果不进缓存（下次切换会真的重试，不会误报「没有结果」）
    function req(type, query){
      var p = { language: 'zh-CN', include_adult: adult, query: (query || py.title) };
      return NfoCore.tmdbRequest(tmdbPath(type), p, base)
        .then(function(d){ return { ok: true, list: (d && d.results) || [] }; })
        .catch(function(){ return { ok: false, list: [] }; });
    }
    // v520：趋势词中文名没命中时，用原名再搜一次电影+剧集（同一 base/qid，不多扣次数）
    function fallbackByOriginal(orig){
      if (!orig || orig.toLowerCase() === py.title.toLowerCase()) return null;
      return Promise.all([req('movie', orig), req('tv', orig)]).then(function(f){
        if (seq !== _tmdbSearchSeq) return;
        var fm = f[0] && f[0].list, ft = f[1] && f[1].list;
        var fc = NfoCore.classifyTmdbResults(fm, ft, orig);
        if (fc.primary === 'movie' || fc.primary === 'tv'){
          var fpy = NfoCore.parseTitleYear(orig);
          if (f[0] && f[0].ok) _tmdbCache.movie = fm;
          if (f[1] && f[1].ok) _tmdbCache.tv = ft;
          renderTmdbType(fc.primary === 'movie' ? fm : ft, fc.primary, fpy);
          return true;
        }
        return false;
      });
    }
    return Promise.all([req('movie'), req('tv')]).then(function(r){
      if (seq !== _tmdbSearchSeq) return;               // 期间又切了 / 又搜了 → 本批结果作废
      var mv = r[0].list, tv = r[1].list;
      if (r[0].ok) _tmdbCache.movie = mv;
      if (r[1].ok) _tmdbCache.tv = tv;
      var cls = NfoCore.classifyTmdbResults(mv, tv, py.title);
      if (cls.primary === 'movie' || cls.primary === 'tv'){
        renderTmdbType(cls.primary === 'movie' ? mv : tv, cls.primary, py);
        return;
      }
      // 电影、剧集都没命中 → 才轮到搜人物
      return req('person').then(function(pr){
        if (seq !== _tmdbSearchSeq) return;
        if (pr.ok) _tmdbCache.person = pr.list;
        if (pr.list.length){ renderTmdbType(pr.list, 'person', py); return; }
        // v520：人物也没有 → 最后用原名兜底重搜一次（趋势词中文名搜不到时用）
        return Promise.resolve(fallbackByOriginal(fallbackOrig)).then(function(hit){
          if (seq !== _tmdbSearchSeq || hit) return;
          box.innerHTML = '<div class="tmdb-msg">未找到匹配结果</div>';
        });
      });
    });
  }).catch(function(err){
    if (seq !== _tmdbSearchSeq) return;
    box.innerHTML = '<div class="tmdb-msg">搜索失败：' + escapeHtml((err && err.message) || '请求失败') + '</div>';
  }).finally(function(){ if (seq === _tmdbSearchSeq) stopLoadingRotator(); });
}
/* 按指定类型搜（切换类型后走这里） */
function tmdbSearchByType(type){
  var q = (document.getElementById('tmdbQuery').value || '').trim();
  if (!q) return;
  tmdbResetCache(q);
  var seq = ++_tmdbSearchSeq;
  var box = document.getElementById('tmdbResults');
  stopLoadingRotator();
  box.innerHTML = tmdbLoadingHtml(); startLoadingRotator(box, tmdbLoadingHtml);
  Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    var key = res[0] || '', code = res[1] || '';
    var adult = state.themeHidden ? 'true' : 'false';
    var base = tmdbReqBase(key, code, tmdbNewQid());    // 切换算一次新的点击 → 新 qid = 再计一次
    var py = NfoCore.parseTitleYear(q);
    return NfoCore.tmdbRequest(tmdbPath(type), { language: 'zh-CN', include_adult: adult, query: py.title }, base)
      .then(function(d){
        if (seq !== _tmdbSearchSeq) return;
        var list = (d && d.results) || [];
        _tmdbCache[type] = list;
        if (!list.length){ box.innerHTML = '<div class="tmdb-msg">没有找到匹配的' + tmdbTypeLabel(type) + '结果</div>'; return; }
        renderTmdbType(list, type, py);
      });
  }).catch(function(err){
    if (seq !== _tmdbSearchSeq) return;
    box.innerHTML = '<div class="tmdb-msg">搜索失败：' + escapeHtml((err && err.message) || '请求失败') + '</div>';
  }).finally(function(){ if (seq === _tmdbSearchSeq) stopLoadingRotator(); });
}
/* 切换类型后的调度：立即给反馈（按钮已翻牌 + 结果区 loading），防抖后再真正发请求。
   窗口内又切了一次 → 清掉定时器重新计时，只搜最后一次。 */
function scheduleTmdbTypeSearch(){
  cancelTmdbResearch();
  var box = document.getElementById('tmdbResults');
  if (box){ stopLoadingRotator(); box.innerHTML = tmdbLoadingHtml(); startLoadingRotator(box, tmdbLoadingHtml); }
  _tmdbSearchSeq++;                       // 让在途的旧请求立刻作废，别在等待窗口里插队渲染
  _tmdbResearchTimer = setTimeout(function(){
    _tmdbResearchTimer = null;
    tmdbSearchByType(state.tmdbMediaType);
  }, TMDB_RESEARCH_DELAY);
}

/* ===== R18.dev 元数据搜索（AV 元数据来源，经 Worker 代理） ===== */
/* R18 字段形态混杂（maker={name}、director=字符串、actresses[].name 可能是 name_kanji/name），
   统一安全转字符串，避免 [object Object]。优先取日文（name_ja/name_kanji），回退英文/原始。 */
/* JAV 解析 helper / 映射表已抽至共享核心 src/core-shared.js（单点真相）；此处仅留转发包装 */
function javStr(v){ return NfoCore.javStr(v); }
function javName(v){ return NfoCore.javName(v); }
function mapGenreEnToZh(en){ return NfoCore.mapGenreEnToZh(en); }
function mapActressEnToZh(en){ return NfoCore.mapActressEnToZh(en); }

function normalizeTextField(v){
  if (v == null || v === '') return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object'){
    var s = v.name_ja || v.name_en || v.name || v.title || v.label || v.studio || v.series || v.maker_name_ja || v.maker_name_en || v.maker || v.label_name_ja || v.label_name_en || v.series_name_ja || v.series_name_en || v.text || '';
    if (s) return s;
  }
  return String(v);
}
function setMetaSource(src, btn){
  state.metaSource = src;
  /* v445：先重置类型状态再同步右侧控件——原来同步在上、重置在下，切到 JAV 时会把上一次的
     「有码/无码」药丸留在输入框右边 */
  state.tmdbMediaType = '';
  _javCensorKnown = false; _javLastFc2 = false;
  if (btn && btn.parentNode){
    btn.parentNode.querySelectorAll('button[data-source]').forEach(function(b){ b.classList.toggle('active', b === btn); });
  } else {
    syncSearchSourceUI();
  }
  syncRightSideControls();
  // 切换源时清空输入框（不同源搜索词不通用），并回到历史视图
  var qEl = document.getElementById('tmdbQuery');
  if (qEl) qEl.value = '';
  var sc = document.getElementById('searchClear');
  if (sc) sc.classList.remove('show');
  document.getElementById('tmdbResults').innerHTML = '';
  if (src === 'jav') updateJavPlaceholder();
  else updateSearchPlaceholder();
  renderSearchHistory(); // 切源后按当前源刷新历史（输入框已清空→显示历史）
}
function updateJavPlaceholder(){
  document.getElementById('tmdbQuery').placeholder = '番号/关键词';
  syncSearchPh();          // 番号源用原生 placeholder，翻滚浮层收起来
}
/* v495：搜索框空态提示语 = 随机高分片名，每 3 秒翻一条。
   原生 placeholder 做不了动画，所以用一层浮层（#searchPh，两段文本上下翻），
   动画与「电影/剧集」那个 flip-type 同一套参数，手感一致。
   真 placeholder 平时置空；只有 JAV 源（番号/关键词）还用原生。 */
var SEARCH_PH_TITLES = [
  '肖申克的救赎','教父','教父2','教父3','黑暗骑士','蝙蝠侠：侠影之谜','蝙蝠侠：黑暗骑士崛起',
  '低俗小说','辛德勒的名单','十二怒汉','指环王：护戒使者','指环王：双塔奇兵','指环王：王者无敌',
  '黄金三镖客','搏击俱乐部','阿甘正传','盗梦空间','黑客帝国','星球大战：新希望','星球大战：帝国反击战',
  '好家伙','飞越疯人院','七宗罪','上帝之城','沉默的羔羊','生活多美好','美丽人生','这个杀手不太冷',
  '七武士','拯救大兵瑞恩','星际穿越','城市之光','摩登时代','美国往事','狮子王','回到未来','异形','异形2',
  '终结者2：审判日','闪灵','2001太空漫游','发条橙','全金属外壳','出租车司机','愤怒的公牛','洛奇',
  '阿拉伯的劳伦斯','桂河大桥','卡萨布兰卡','迷魂记','后窗','惊魂记','西北偏北','大白鲨','侏罗纪公园',
  'E.T.外星人','夺宝奇兵','虎胆龙威','生死时速','碟中谍','谍影重重','007：大战皇家赌场','小丑','守望者',
  '钢铁侠','复仇者联盟3：无限战争','复仇者联盟4：终局之战','蜘蛛侠：平行宇宙','银河护卫队','死侍',
  '金刚狼3：殊死一战','X战警：逆转未来','银翼杀手','银翼杀手2049','降临','沙丘','星际迷航','第九区',
  '机械姬','她','致命魔术','记忆碎片','敦刻尔克','奥本海默','血战钢锯岭','黑鹰坠落','野战排','猎鹿人',
  '现代启示录','钢琴家','穿条纹睡衣的男孩','美丽心灵的永恒阳光','楚门的世界','死亡诗社','心灵捕手',
  '当幸福来敲门','绿皮书','三块广告牌','消失的爱人','社交网络','爆裂鼓手','爱乐之城','疯狂动物城',
  '玩具总动员3','寻梦环游记','飞屋环游记','千与千寻','龙猫','天空之城','哈尔的移动城堡','幽灵公主',
  '你的名字','攻壳机动队','未麻的部屋','千年女优','东京物语','罗生门','影子武士','花样年华','重庆森林',
  '春光乍泄','一一','牯岭街少年杀人事件','悲情城市','饮食男女','喜宴','卧虎藏龙','无间道','功夫',
  '让子弹飞','霸王别姬','活着','阳光灿烂的日子','大红灯笼高高挂','鬼子来了','一代宗师','罗马假日',
  '蒂凡尼的早餐','乱世佳人','音乐之声','雨中曲','桃色公寓','热情似火','日落大道','公民凯恩','四百击',
  '八部半','偷自行车的人','野草莓','第七封印','芬妮与亚历山大','狩猎','荒蛮故事','谜一样的双眼',
  '中央车站','摩托日记','潘神的迷宫','小鞋子','何处是我朋友的家','一次别离','天堂电影院',
  '西西里的美丽传说','海上钢琴师','布达佩斯大饭店','月升王国','少年时代','爱在黎明破晓前',
  '爱在日落黄昏时','爱在午夜降临前','婚姻故事','海边的曼彻斯特','月光男孩','为奴十二年','逃离德黑兰',
  '聚焦','大空头','华尔街之狼','美国丽人','冰血暴','老无所依','落水狗','杀死比尔','无耻混蛋',
  '被解救的姜戈','八恶人','好莱坞往事','阿凡达','疯狂的麦克斯4：狂暴之路','猩球崛起','人工智能','月球',
  '彗星来的那一夜','恐怖游轮','逃出绝命镇','驱魔人'
];
/* 防手误重复：同名只留一条，免得随机到两次一样的 */
SEARCH_PH_TITLES = SEARCH_PH_TITLES.filter(function(t, i, a){ return a.indexOf(t) === i; });
var searchPhTimer = null, searchPhIdx = -1, searchPhBusy = false;

function searchPhBox(){ return document.getElementById('searchPh'); }
/* 随机一条，且不与上一条重复（连续翻到同名会像卡住了） */
function searchPhPick(){
  var n = Math.floor(Math.random() * SEARCH_PH_TITLES.length);
  if (SEARCH_PH_TITLES.length > 1 && n === searchPhIdx) n = (n + 1) % SEARCH_PH_TITLES.length;
  searchPhIdx = n;
  return SEARCH_PH_TITLES[n];
}
/* 什么时候该显示：搜索页在前台、不是 JAV 源、输入框是空的 */
function searchPhShouldShow(){
  var el = document.getElementById('tmdbQuery');
  var pg = document.getElementById('page-search');
  if (!el || !pg || !pg.classList.contains('active')) return false;
  if (state.metaSource === 'jav') return false;
  return !(el.value || '').length;
}
function syncSearchPh(){
  var box = searchPhBox();
  if (box) box.style.display = searchPhShouldShow() ? '' : 'none';
}
function rotateSearchPh(first){
  var box = searchPhBox();
  if (!box) return;
  var cur = box.querySelector('.is-current'), inc = box.querySelector('.is-incoming');
  if (!cur || !inc) return;
  if (first){ cur.textContent = searchPhPick(); box.classList.remove('animating'); return; }
  if (searchPhBusy || !searchPhShouldShow()) return;
  inc.textContent = searchPhPick();
  searchPhBusy = true;
  requestAnimationFrame(function(){ box.classList.add('animating'); });
  setTimeout(function(){
    /* 翻完把新词落成「当前」，然后关掉过渡复位，别让下一轮从半路开始 */
    box.classList.add('no-transition');
    cur.textContent = inc.textContent;
    box.classList.remove('animating');
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ box.classList.remove('no-transition'); }); });
    searchPhBusy = false;
  }, 260);
}
function startSearchPhRotate(){
  if (searchPhTimer) return;
  searchPhTimer = setInterval(function(){ rotateSearchPh(false); }, 3000);
}
function updateSearchPlaceholder(){
  var el = document.getElementById('tmdbQuery');
  if (!el) return;
  if (state.metaSource === 'jav'){ updateJavPlaceholder(); syncSearchPh(); return; }
  /* v432：提示语统一成片名；v495：换成会翻滚的浮层，原生 placeholder 让位 */
  el.placeholder = '';
  startSearchPhRotate();
  rotateSearchPh(true);
  syncSearchPh();
}
/* 点「搜索」时先把键盘收掉 —— 不然结果被键盘挡着，看着像没反应 */
function dismissSearchKeyboard(){
  var el = document.getElementById('tmdbQuery');
  if (el){ try { el.blur(); } catch (e) {} }
  syncSearchPh();
}
/* 点「搜索」= 直接搜输入框里现在的内容。
   输入框空着时，就用框里正显示的那条推荐片名（它看着就是框里的内容），顺手填进去再搜。 */
function onSearchBtnTap(){
  var el = document.getElementById('tmdbQuery');
  if (el && !(el.value || '').trim()){
    var box = searchPhBox();
    var cur = box ? box.querySelector('.is-current') : null;
    var sug = cur ? (cur.textContent || '').trim() : '';
    if (sug && state.metaSource !== 'jav'){
      el.value = sug;
      toggleSearchClear();
    }
  }
  syncSearchPh();
  searchMeta();
}
/* TMDB 搜索的类型切换：复用 flip-type 翻转动画。
   v424：按钮不再常显——类型未知时隐藏，搜到电影/剧集/人物后自动出现并指向命中的类型；
   三态保留（电影 → 剧集 → 人物）。切换时【保留关键词】直接重搜，不再清空输入框。 */
function tmdbTypeLabel(mt){ return mt === 'tv' ? '剧集' : (mt === 'person' ? '人物' : '电影'); }
function cycleTmdbType(){
  var order = ['movie','tv','person'];
  var idx = order.indexOf(state.tmdbMediaType); if (idx < 0) idx = 0;
  var next = order[(idx + 1) % 3];
  var btn = document.getElementById('tmdbTypeBtn');
  if (!btn) return;
  var curEl = btn.querySelector('.flip-type-layer.is-current');
  var inEl = btn.querySelector('.flip-type-layer.is-incoming');
  if (!curEl || !inEl) return;
  inEl.textContent = tmdbTypeLabel(next);
  requestAnimationFrame(function(){ btn.classList.add('animating'); });
  setTimeout(function(){
    state.tmdbMediaType = next;
    updateSearchPlaceholder();
    btn.classList.add('no-transition');
    curEl.textContent = tmdbTypeLabel(next);
    btn.classList.remove('animating');
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ btn.classList.remove('no-transition'); }); });
    var q = (document.getElementById('tmdbQuery').value || '').trim();
    // 另一类刚才并发搜过、结果已经在缓存里 → 直接渲染，不等防抖、不发请求
    if (q && _tmdbCacheQ === q && _tmdbCache[next]){
      cancelTmdbResearch();
      stopLoadingRotator();
      _tmdbSearchSeq++;
      renderTmdbType(_tmdbCache[next], next, NfoCore.parseTitleYear(q));
      return;
    }
    scheduleTmdbTypeSearch();
  }, 260);
}
function javCensorLabel(c){ return c === 'uncensored' ? '无码' : '有码'; }
/* v443：有码/无码不再让用户预先选。判定标记 + 本次是否走的 FC2 专用源（FC2 没有有码/无码之分，药丸不显示） */
var _javCensorKnown = false;
var _javLastFc2 = false;
function cycleJavCensor(){
  var next = state.javCensor === 'uncensored' ? 'masked' : 'uncensored';
  var btn = document.getElementById('javCensorBtn');
  if (!btn) return;
  var curEl = btn.querySelector('.flip-type-layer.is-current');
  var inEl = btn.querySelector('.flip-type-layer.is-incoming');
  if (!curEl || !inEl) return;
  inEl.textContent = javCensorLabel(next);
  requestAnimationFrame(function(){ btn.classList.add('animating'); });
  setTimeout(function(){
    state.javCensor = next;
    _javCensorKnown = true;
    btn.classList.add('no-transition');
    curEl.textContent = javCensorLabel(next);
    btn.classList.remove('animating');
    requestAnimationFrame(function(){ requestAnimationFrame(function(){ btn.classList.remove('no-transition'); }); });
    javResearchAs(next);   // v443：换区后立刻用同一关键词重搜（手动指定，不再自动转区）
  }, 260);
}
/* 手动换区重搜：只搜指定的区，空就空（不自动回落另一个区，否则点一下又弹回原区像按钮失灵） */
function javResearchAs(zone){
  var q = (document.getElementById('tmdbQuery').value || '').trim();
  var box = document.getElementById('tmdbResults');
  if (!q || !box) return;
  box.innerHTML = tmdbLoadingHtml(); startLoadingRotator(box, tmdbLoadingHtml);
  fetchJavbusSearch(q, box, { censor: zone });
}
function syncTmdbTypeBtn(){
  var btn = document.getElementById('tmdbTypeBtn');
  if (!btn) return;
  var curEl = btn.querySelector('.flip-type-layer.is-current');
  /* 类型未知（还没搜索 / 刚换了关键词）→ 不显示切换按钮。
     用户不该在搜索之前就先做一个自己也不知道对错的选择；搜到了再显示且直接写对。 */
  var known = state.metaSource === 'tmdb'
    && (state.tmdbMediaType === 'movie' || state.tmdbMediaType === 'tv' || state.tmdbMediaType === 'person');
  if (known){
    btn.style.display = '';
    btn.classList.remove('animating');
    if (curEl) curEl.textContent = tmdbTypeLabel(state.tmdbMediaType);
  } else {
    btn.style.display = 'none';
  }
}
function syncJavCensorBtn(){
  var btn = document.getElementById('javCensorBtn');
  if (!btn) return;
  var curEl = btn.querySelector('.flip-type-layer.is-current');
  /* v443：与 TMDB 同款——没搜过不显示；搜过之后显示「本次实际出结果的区」，点一下换区重搜。
     FC2 走专用源，没有有码/无码之分，一律不显示。
     v445：再多一道「结果区有内容」判定——刚进搜索页 / 换源清空结果时输入框右侧必须干净，
     只有下面真的挂着结果（含「未找到」提示）时才出现。 */
  var box = document.getElementById('tmdbResults');
  var hasOut = !!(box && box.firstChild);
  var show = state.metaSource === 'jav' && _javCensorKnown && !_javLastFc2 && hasOut;
  if (show){
    btn.style.display = '';
    btn.classList.remove('animating');
    if (curEl) curEl.textContent = javCensorLabel(state.javCensor);
  } else {
    btn.style.display = 'none';
  }
}
/* 统一同步搜索框右侧控件：TMDB 电影/剧集 与 JAV 有码/无码 互斥显示，并维护 has-type-label（让清除×与药丸不重叠） */
function syncRightSideControls(){
  syncTmdbTypeBtn();
  syncJavCensorBtn();
  var input = document.getElementById('tmdbQuery');
  var wrap = input ? input.parentNode : null;
  // 右侧是否真有控件显示，决定清除×和药丸的避让距离（类型未知时按钮是隐藏的）
  var tb = document.getElementById('tmdbTypeBtn');
  var jb = document.getElementById('javCensorBtn');
  var anyShown = !!((tb && tb.style.display !== 'none') || (jb && jb.style.display !== 'none'));
  if (wrap) wrap.classList.toggle('has-type-label', anyShown);
}
function syncSearchSourceUI(){
  var seg = document.querySelector('#searchMetaSeg .seg');
  if (seg){
    seg.querySelectorAll('button[data-source]').forEach(function(b){
      b.classList.toggle('active', b.dataset.source === state.metaSource);
    });
  }
  syncRightSideControls();
}
function searchMeta(){
  if (!state.themeHidden) state.metaSource = 'tmdb';
  if (state.metaSource === 'jav') searchJAV();
  else searchTMDB();
}
function searchJAV(){
  var q = document.getElementById('tmdbQuery').value.trim();
  if (!q){ showToast('请输入番号或关键词', 'error'); return; }
  addSearchHistory(q);
  var box = document.getElementById('tmdbResults');
  var base = javbusApiBase();
  if (!base){
    box.innerHTML = '<div class="tmdb-msg">先去「设置 → 应用配置」填一下网络服务地址</div>';
    showToast('先去「设置 → 应用配置」填网络服务地址', 'error');
    return;
  }
  // 仅走 JavBus（已去掉 R18 兜底，便于单独验证 JavBus 搜索）
  /* v443/v444：不再让用户先选有码/无码——无论输入什么一律先搜有码区，有码 0 结果再自动搜无码区；
     判定结果写回 state.javCensor，搜完药丸显示实际出结果的那个区 */
  _javCensorKnown = false;
  _javLastFc2 = false;
  state.javCensor = 'masked';
  syncRightSideControls();
  box.innerHTML = tmdbLoadingHtml(); startLoadingRotator(box, tmdbLoadingHtml);
  fetchJavbusSearch(q, box);
}
/* FC2 番号归一：FC2-PPV-123 / FC2PPV123 / FC2-123 / FC2 123 → '123'；裸数字(5-10位)也按 FC2；非 FC2 返回 '' */
function fc2Num(q){
  var s = (q || '').trim();
  var m = /^fc2[-_ ]?(?:ppv)?[-_ ]?(\d{3,10})$/i.exec(s);
  if (m) return m[1];
  if (/^\d{5,10}$/.test(s)) return s;
  return '';
}
/* AV 搜索网络层失败自动重试（同 v364 思路）：切后台/锁屏/信号瞬断会掐断请求（iOS 报 Load failed），
   等 3s 悄悄重试一次；有 HTTP 状态码的业务错（4xx/5xx）不重试，避免重复计配额 */
function javFetchRetry(url, opts){
  opts = opts || {};
  var retried = false;
  return new Promise(function(resolve, reject){
    var run = function(){
      fetch(url, opts).then(resolve).catch(function(e){
        // 仅网络层失败（无响应：Load failed/网络中断）重试一次；AbortError 不重试
        if (!retried && e && e.name !== 'AbortError' && (e.name === 'TypeError' || /load failed|network|无法连接/i.test(String(e.message || '')))){
          retried = true;
          setTimeout(run, 3000);
          return;
        }
        reject(e);
      });
    };
    run();
  });
}
/* FC2 专用搜索链（javbus 搜不到 FC2PPV，实测确认）：番号分流到 javbus-scraper /api/fc2/search
   （fc2ppvdb 双域直查 + 站内搜索 best-effort）→ 空结果再直查 /api/meta（getFc2Meta 级联 + DMM 兜底） */
function fetchFc2Search(num, box, jbCode){
  var base = javbusApiBase();
  var url = base + '/api/fc2/search?keyword=' + encodeURIComponent(num) + (jbCode || '') + '&_=' + Date.now();
  javFetchRetry(url, { cache: 'no-store' })
    .then(function(r){
      if (!r.ok) {
        return r.text().then(function(txt){
          var msg = txt || ('HTTP ' + r.status);
          try { var j = JSON.parse(txt); if (j && j.error) msg = j.error + ' (HTTP ' + r.status + ')'; } catch (e) {}
          throw new Error(msg);
        });
      }
      return r.json();
    })
    .then(function(res){
      if (res && res.error){ box.innerHTML = '<div class="tmdb-msg">FC2 出错：' + escapeHtml(res.error) + '</div>'; return; }
      var movies = (res && res.movies) || [];
      if (movies.length){ renderJavbusResults(movies, box); return; }
      javFetchRetry(base + '/api/meta?dvd_id=' + encodeURIComponent('FC2-' + num) + (jbCode || '') + '&_=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d && d.id) renderJavbusResults([{ id: d.id, title: d.title, img: d.img, date: d.date, tags: [] }], box);
          else box.innerHTML = '<div class="tmdb-msg">未找到：FC2-' + escapeHtml(num) + '</div>';
        })
        .catch(function () { box.innerHTML = '<div class="tmdb-msg">未找到：FC2-' + escapeHtml(num) + '</div>'; });
    })
    .catch(function(e){
      // 网络层失败（重试后仍失败）给一句人话；业务错误原样展示
      var m = (e && e.message) || '';
      var friendly = /load failed|network|无法连接/i.test(m) ? '网络波动，请再点一次搜索' : m;
      box.innerHTML = '<div class="tmdb-msg">FC2 出错：' + escapeHtml(friendly || '未知错误') + '</div>';
    }).finally(function(){ stopLoadingRotator(); });
}
/* JavBus 搜索（仅 JavBus，无 R18 兜底）：关键词/番号 → 列表 */
/* v443：单个区发一次搜索请求。成功返回影片数组（可能为空），硬失败抛错。
   有码/无码是两个独立路由：javbus.com/search 与 javbus.com/uncensored/search */
function javSearchZone(base, q, zone, jbCode){
  var path = zone === 'uncensored' ? '/api/movies/uncensored/search' : '/api/movies/search';
  var url = base + path + '?keyword=' + encodeURIComponent(q) + jbCode + '&_=' + Date.now();
  return javFetchRetry(url, { cache: 'no-store' })
    .then(function(r){
      if (!r.ok) {
        // 把服务端返回的错误正文也读出来，便于定位（如 unknown route / JavBus 代理请求失败）
        return r.text().then(function(txt){
          var msg = txt || ('HTTP ' + r.status);
          try { var j = JSON.parse(txt); if (j && j.error) msg = j.error + ' (HTTP ' + r.status + ')'; } catch (e) {}
          throw new Error(msg);
        });
      }
      return r.json();
    })
    .then(function(res){
      if (res && res.error) throw new Error(res.error);
      return (res && res.movies) || [];
    });
}
/* v443：两个区都空时的最后兜底：FC2/HEYZO/D2Pass 不在 JavBus 搜索结果内，
   像番号的输入直查 /api/meta，以补全 JavBus 无但 DMM 有的数据（片名仍按未找到处理） */
function javMetaFallback(q, base, jbCode, box){
  var notFound = function(){
    box.innerHTML = '<div class="tmdb-msg">未找到：' + escapeHtml(q) + '（有码 / 无码区都搜过了）</div>';
  };
  var looksLikeId = /^(fc2|heyzo|d2pass)[-\s_]?\d+$/i.test(q) || /^[a-z]{2,6}[-\s_]?\d{2,5}$/i.test(q);
  if (!looksLikeId){ notFound(); return Promise.resolve(); }
  return javFetchRetry(base + '/api/meta?dvd_id=' + encodeURIComponent(q) + jbCode + '&_=' + Date.now(), { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (d && d.id) renderJavbusResults([{ id: d.id, title: d.title, img: d.img, date: d.date, tags: [] }], box);
      else notFound();
    })
    .catch(notFound);
}
function fetchJavbusSearch(q, box, opts){
  opts = opts || {};
  var base = javbusApiBase();
  /* 与 115/AI 整理一致：把已填的激活码拼到 Worker 请求上，让 jav 搜索走个人配额桶，
     否则一律走匿名桶（15 次/天），填了激活码的用户搜满后会被拦截成「未找到」 */
  var jbCode = state.activationCode ? ('&code=' + encodeURIComponent(state.activationCode)) : '';
  /* FC2 番号分流：javbus 搜不到 FC2PPV，一律走 FC2 专用链（fc2ppvdb）；它没有有码/无码之分 */
  var fc2n = fc2Num(q);
  if (fc2n){
    _javCensorKnown = true; _javLastFc2 = true;
    state.javCensor = 'uncensored';   // v508：FC2 无有码/无码之分，一律按无码 → 不生成 AV 评论
    syncRightSideControls();
    fetchFc2Search(fc2n, box, jbCode);
    return;
  }
  /* v535：D1 关键词搜索与 JavBus 并行发起。JavBus 有结果时命中项进 d1Cache 供补数据零请求复用；
     JavBus 全空时用这批结果兜底出卡片。失败静默返回空，不影响主流程。 */
  var d1P = fetchD1Search(q);
  /* v443：opts.censor 是用户手动指定的区（点药丸换区，只搜它、不回落）；
     否则按 javZoneOrder 自动依次试两个区——一个区 0 结果就换另一个区，都空才兜底 / 未找到 */
  var zones = opts.censor ? [opts.censor] : NfoCore.javZoneOrder(q);
  var err = null, errCount = 0;

  function runFrom(i){
    if (i >= zones.length) return Promise.resolve(false);
    return javSearchZone(base, q, zones[i], jbCode).then(function(movies){
      if (movies && movies.length){
        state.javCensor = zones[i];   // 药丸显示「实际出结果」的那个区
        _javCensorKnown = true;
        _javLastFc2 = false;
        renderJavbusResults(movies, box);   // 先出结果再同步药丸（药丸要求结果区有内容才显示）
        syncRightSideControls();
        return true;
      }
      return runFrom(i + 1);
    }, function(e){
      err = e; errCount++;
      return runFrom(i + 1);
    });
  }

  runFrom(0).then(function(hit){
    if (hit) return;
    _javCensorKnown = true;   // 没搜到也算判定过，用户可以直接点药丸换区再试
    _javLastFc2 = false;
    syncRightSideControls();
    /* 只有所有区都硬失败（网络/接口错）才报错；只要有一个区正常返回空，就按「未找到」处理 */
    if (err && errCount >= zones.length){
      box.innerHTML = '<div class="tmdb-msg">JavBus 出错：' + escapeHtml((err && err.message) ? err.message : '未知错误') + '</div>';
      return;
    }
    /* v535：JavBus 两区都空 → 等并行的 D1 搜索；有结果就出 D1 卡片（中文标题优先、可进详情），
       没有再回落原 FC2/HEYZO 番号直查与「未找到」。 */
    return d1P.then(function(d1Items){
      if (d1Items && d1Items.length){
        state.javCensor = 'uncensored';   // D1 全为 AV，药丸显示无码区
        _javLastFc2 = false;
        syncRightSideControls();
        renderD1Results(d1Items, box);
        return true;
      }
      return javMetaFallback(q, base, jbCode, box);
    });
  }).catch(function(e){
    box.innerHTML = '<div class="tmdb-msg">JavBus 出错：' + escapeHtml((e && e.message) ? e.message : '未知错误') + '</div>';
  }).finally(function(){ stopLoadingRotator(); });
}
/* 封面域名 pics.dmm.co.jp 无 CORS 头，已配 Worker 时经 /img 路由代理以绕跨域。
   搜索列表与保存导入共用同一代理 URL，浏览器即可命中缓存、避免重复拉取 */
function javCoverUrl(raw){ return NfoCore.javCoverUrl(raw, state.magnetWorker || DEFAULT_WORKER); }
function javbusImgUrl(raw){ return NfoCore.proxyImgUrl(raw, state.magnetWorker || DEFAULT_WORKER); }
/* JavBus 搜索结果列表渲染 + 点选拉详情 */
var lastJavbusResults = [];
function renderJavbusResults(items, box){
  lastJavbusResults = items;
  var html = items.slice(0, 20).map(function(it, i){
    var title = it.title || it.id || '未命名';
    var id = it.id || '';
    var date = it.date || '';
    var cover = javbusImgUrl(it.img);
    /* v446：里模式「不显示 AV 封面」——列表左侧改为 浅深底 + 番号 占位（不拉图，省流量也更隐蔽） */
    var coverHtml = state.avCoverMask
      ? '<div class="tr-cover av-cover-mask">' + avCoverMaskHtml(id || title) + '</div>'
      : (cover ? '<img class="tr-cover" src="' + escapeAttr(cover) + '" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '<div class="tr-ph"></div>');
    // 搜索接口 tags 数组含「高清/字幕/新种」三类；海报不加角标，标签放到标题下方独立一行
    var tags = (it.tags && it.tags.indexOf) ? it.tags.slice() : [];
    var tagBadges = tags.length ? tags.map(function(t){
      var cls = t === '字幕' ? 'sub-badge-sub' : (t === '高清' ? 'sub-badge-hd' : (t === '新种' ? 'sub-badge-new' : 'sub-badge-other'));
      return '<span class="sub-badge ' + cls + '">' + escapeHtml(t) + '</span>';
    }).join('') : '';
    var metaParts = [];
    if (date) metaParts.push(date);
    if (id) metaParts.push(id);
    var meta = metaParts.join(' · ');
    var norm = d1NormCode(id);
    return '<div class="tmdb-result" data-d1code="' + escapeAttr(norm) + '" onclick="applyJavbusResult(' + i + ')">'
      + coverHtml
      + '<div class="tr-info"><div class="tr-title">'
      + '<span class="tr-title-text" data-role="jav-title">' + escapeHtml(title) + '</span>'
      + '<span class="tr-title-zh" data-role="d1-zh" hidden></span>'
      + '</div>'
      + (tagBadges ? '<div class="tr-tags">' + tagBadges + '</div>' : '')
      + (meta ? '<div class="tr-meta">' + escapeHtml(meta) + '</div>' : '')
      + '</div></div>';
  }).join('');
  box.innerHTML = html;
  patchSearchFromD1(box, items);
}
/* v534：搜索列表补 D1 中文译名——中文为主显示，原日文标题降为小字。
   只填 JavBus 没给的译名；查不到/失败完全不动原卡片。异步回填，不重绘整块。 */
function patchSearchFromD1(box, items){
  var codes = items.map(function(it){ return it.id || ''; }).filter(Boolean);
  if (!codes.length) return;
  fetchD1Meta(codes).then(function(hit){
    if (!box || !box.isConnected) return;
    var cards = box.querySelectorAll('.tmdb-result[data-d1code]');
    Array.prototype.forEach.call(cards, function(card){
      var k = card.getAttribute('data-d1code');
      var d = hit[k];
      if (!d || !d.title_zh) return;
      var javEl = card.querySelector('[data-role="jav-title"]');
      var zhEl = card.querySelector('[data-role="d1-zh"]');
      if (!javEl || !zhEl) return;
      if (javEl.dataset.d1Applied) return;
      // 原日文标题降为小字，中文译名作主标题
      javEl.classList.add('tr-title-orig');
      zhEl.textContent = d.title_zh;
      zhEl.hidden = false;
      javEl.dataset.d1Applied = '1';
    });
  });
}
function applyJavbusResult(i){
  var it = lastJavbusResults[i];
  if (!it) return;
  var id = it.id;
  if (!id){
    // 列表已含基本信息，直接填充
    var imgP0 = populateFromJavbus(it, it.tags);
    // 保存前先把搜索列表已加载的封面转成本地海报（首页初始保存即有图，不用等高清封面慢加载）
    prefetchJavbusPoster(it.img).then(function(){ return quickSaveAndHome(); })
      .then(function(){ return imgP0; }).then(silentRefreshCurrentFilm).catch(function(){});
    return;
  }
  var base = javbusApiBase();
  var jbCode = state.activationCode ? ('&code=' + encodeURIComponent(state.activationCode)) : '';
  showToast('加载详情中…');
  fetch(base + '/api/meta?dvd_id=' + encodeURIComponent(id) + jbCode)
    .then(function(r){ if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function(d){
      if (!d || !d.id) throw new Error('无详情数据');
      // 详情接口不返回搜索时的「字幕/高清」标签 → 从搜索卡片带过来（字幕标记不断链）
      var imgP = populateFromJavbus(d, it.tags);
      // 同上：先用搜索列表已加载封面当初始海报，高清封面后台加载完再静默覆盖
      prefetchJavbusPoster(it.img).then(function(){ return quickSaveAndHome(); })
        .then(function(){ return imgP; }).then(silentRefreshCurrentFilm).catch(function(){});
    })
    .catch(function(e){
      showToast('加载详情失败：' + ((e && e.message) || '未知'), 'error');
    });
}
/* ===== v535：D1 兜底搜索结果（JavBus 两区都空时显示）=====
   列表标题中文优先：有 D1 中文译名就用中文作主标题、日文原名降为小字；
   没有译名才用原始标题。卡片点选进详情走 applyD1Result。 */
var lastD1Results = [];
function renderD1Results(items, box){
  lastD1Results = items;
  var html = items.slice(0, 20).map(function(it, i){
    var zh = String(it.title_zh || '').trim();
    var orig = String(it.title || it.code || '').trim();
    var mainTitle = zh || orig || '未命名';
    var id = it.code || '';
    var date = it.date || '';
    var cover = javbusImgUrl(it.cover);
    var coverHtml = state.avCoverMask
      ? '<div class="tr-cover av-cover-mask">' + avCoverMaskHtml(id || mainTitle) + '</div>'
      : (cover ? '<img class="tr-cover" src="' + escapeAttr(cover) + '" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '<div class="tr-ph"></div>');
    var metaParts = [];
    if (date) metaParts.push(date);
    if (id) metaParts.push(id.toUpperCase());
    var meta = metaParts.join(' · ');
    // 有中文译名时：主标题中文，日文原名降小字（复用 v534 回填后的同款 DOM，零新增 CSS）
    var titleHtml = zh
      ? '<span class="tr-title-zh">' + escapeHtml(mainTitle) + '</span>'
        + '<span class="tr-title-text tr-title-orig">' + escapeHtml(orig) + '</span>'
      : '<span class="tr-title-text">' + escapeHtml(mainTitle) + '</span>';
    return '<div class="tmdb-result" data-d1code="' + escapeAttr(d1NormCode(id)) + '" onclick="applyD1Result(' + i + ')">'
      + coverHtml
      + '<div class="tr-info"><div class="tr-title">' + titleHtml + '</div>'
      + (meta ? '<div class="tr-meta">' + escapeHtml(meta) + '</div>' : '')
      + '</div></div>';
  }).join('');
  box.innerHTML = html;
}
/* D1 item → JavBus 详情结构 → 复用 populateFromJavbus 填充表单并进详情。
   D1 没有的字段（剧情/评分/磁力/预告/剧照）留空；中文小字由 renderFilmDetail 末尾的
   patchDetailFromD1 从 d1Cache 自动补（fetchD1Search 已把结果塞进缓存，零请求）。 */
function applyD1Result(i){
  var it = lastD1Results[i];
  if (!it) return;
  var arr = function(x){ return Array.isArray(x) ? x : []; };
  var d = {
    id: it.code || '',
    title: String(it.title || it.code || '').trim(),   // 日文原名；中文小字交给 patchDetailFromD1
    date: it.date || '',
    img: it.cover || '',
    videoLength: it.duration || '',
    plot: '',
    rating: '',
    genres: arr(it.genres).map(function(g){ return { name: String(g || '') }; }),
    stars: arr(it.actors).map(function(a){ return { name: String((a && a.name) || '') }; }),
    director: arr(it.directors).length ? { name: String(it.directors[0] || '') } : null,
    producer: arr(it.makers).length ? { name: String(it.makers[0] || '') } : null,
    publisher: arr(it.labels).length ? { name: String(it.labels[0] || '') } : null,
    series: arr(it.series).length ? { name: String(it.series[0] || '') } : null,
    magnets: []
  };
  showToast('加载详情中…');
  var imgP = populateFromJavbus(d, []);
  prefetchJavbusPoster(it.cover).then(function(){ return quickSaveAndHome(); })
    .then(function(){ return imgP; }).then(silentRefreshCurrentFilm).catch(function(){});
}
/* 保存时直接复用搜索列表已加载的封面（URL 相同 → 浏览器缓存秒回）：转 dataURL 并按海报方向裁切，
   作为初始海报让首页立刻有图；高清封面在后台加载完后由 silentRefresh 覆盖升级 */
function prefetchJavbusPoster(rawImg){
  if (!rawImg) return Promise.resolve();
  var url = javbusImgUrl(rawImg);
  return NfoCore.fetchImageToDataURL(url)
    .then(function(durl){ return cropRightHalfAuto(durl); })
    .then(function(cropped){ if (!state.poster) state.poster = cropped; })
    .catch(function(){});
}
/* 切换元数据源前统一重置：防止上一个源残留的字段污染下一个源的影片（如 AV 的磁力/封面混入 TMDB） */
function resetSourceState(){
  ['title','originaltitle','premiered','runtime','plot','rating','filename','dvdid','studio','label','series'].forEach(function(id){
    var el = document.getElementById(id); if (el) el.value = '';
  });
  var pv = document.getElementById('premieredVal'); if (pv){ pv.textContent = '请选择'; pv.classList.add('empty'); }
  var yv = document.getElementById('year'); if (yv) yv.value = '';
  var yvv = document.getElementById('yearVal'); if (yvv){ yvv.textContent = '请选择'; yvv.classList.add('empty'); }
  var mv = document.getElementById('mpaaVal'); if (mv){ mv.textContent = '请选择'; mv.classList.add('empty'); }
  state.year = ''; state.mpaa = ''; state.countries = []; state.genres = [];
  state.directors = []; state.actors = []; state.adult = false;
  state.dvdId = ''; state.studio = ''; state.label = ''; state.series = '';
  state.trailer = null; state.tmdbId = null; state.collectionId = null; state.javbusId = null;
  state.javbusMagnets = []; state.source = '';
  state.poster = null; state.fanart = null; state.logo = null; state.detailPoster = null; state.originalPoster = null;
  state.posterCandidates = []; state.fanartCandidates = []; state.gallery = []; state.galleryLinks = []; state.hasSubtitle = false;
  cropOriginals.poster = null; cropOriginals.fanart = null; cropOriginals.logo = null; cropOriginals.detailPoster = null;
  clearMediaThumb('poster'); clearMediaThumb('fanart'); clearMediaThumb('logo');
}
function populateFromJAV(d){
  resetSourceState();
  state.adult = true;
  state.source = 'jav';   // 记录来源，供「刷新」按源刷新
  var n = NfoCore.normalizeJavFilm(d, { workerBase: state.magnetWorker || DEFAULT_WORKER });

  setFieldVal('title', n.title);
  setFieldVal('originaltitle', n.title);   // 原始标题 = 原标题
  setFieldVal('dvdid', n.dvdId);           // 番号存独立字段
  syncFilename();                          // 文件名只读：优先番号，无番号用片名
  setFieldVal('premiered', n.date);
  if (n.date){ onPremieredChange({ value: n.date }); } else { setYear(n.year); }
  setFieldVal('runtime', n.runtime);
  setFieldVal('plot', n.overview);
  setFieldVal('rating', n.rating);
  setMpaa('NR');   // JAV 默认 NR 分级 → 保存时自动归 18+（XV）

  state.countries = n.countries.slice();
  renderCountryChips();
  savePresets();
  state.genres = n.genres.slice();
  renderGenreChips();

  state.actors = n.actors.slice(0, 5);     // 手机端显示上限 5（与旧一致）
  state.directors = n.directors.slice(0, 5);
  state.studio = n.studio;
  state.label = n.label;
  state.series = n.series;
  state.dvdId = n.dvdId;
  state.trailer = n.trailer;
  renderCast();

  // 封面/剧照：n.galleryLinks 为去重后代理 URL 全量列表；仅前 8 张转 dataURL 持久化
  var galleryUrls = n.galleryLinks.slice();
  state.galleryLinks = galleryUrls.slice();
  var cachedUrls = galleryUrls.slice(0, 8);
  state.gallery = cachedUrls.slice();
  state.fanart = cachedUrls[0] || '';
  state.fanartCandidates = cachedUrls.slice(1);
  var imgPromises = [];
  if (n.cover) imgPromises.push(NfoCore.loadImageFromURL(n.cover, 'poster', 2/3, 'right'));   // 海报：右裁
  imgPromises.push(
    Promise.all(cachedUrls.map(function(u){ return NfoCore.fetchImageToDataURL(u).catch(function(){ return null; }); }))
      .then(function(urls){
        var dataUrls = urls.filter(Boolean);
        if (!dataUrls.length) dataUrls = cachedUrls.slice(); // 转换全失败时回退远程 URL，至少能显示
        state.gallery = dataUrls;
        state.fanart = dataUrls[0] || state.fanart || '';
        state.fanartCandidates = dataUrls.slice(1);
      })
  );
  setFieldVal('studio', state.studio); setFieldVal('label', state.label); setFieldVal('series', state.series);
  applyEditMode();
  updateState();
  return Promise.all(imgPromises);
}

/* —— JavBus 元数据填充：归一化自建 javbus-scraper 返回（与 populateFromJAV 对齐）——
   scraper 详情字段：id(番号) / title / img(封面) / date / videoLength(分钟) /
   director{id,name} / producer{id,name}(制作商) / publisher{id,name}(发行商) /
   series{id,name} / genres[{id,name}] / stars[{id,name}](演员) / samples[{id,thumbnail,src,alt}](剧照) */
function populateFromJavbus(d, hintTags){
  resetSourceState();
  state.adult = true;   // JavBus 内容均为成人 → 编辑页显示 AV 字段
  state.source = 'javbus';   // 记录来源，供「刷新」按源刷新
  state.javbusId = (d && (d.id)) || state.dvdId || null;   // 记录番号，供刷新重新拉取
  var n = NfoCore.normalizeJavbusFilm(d, { workerBase: state.magnetWorker || DEFAULT_WORKER });

  setFieldVal('title', n.title);
  setFieldVal('originaltitle', n.title);
  setFieldVal('dvdid', n.dvdId);
  syncFilename();                        // 文件名只读：优先番号，无番号用片名
  setFieldVal('premiered', n.date);
  if (n.date){ onPremieredChange({ value: n.date }); } else { setYear(n.year); }
  setFieldVal('runtime', n.runtime);
  setFieldVal('plot', n.overview);
  setFieldVal('rating', n.rating);
  setMpaa('NR');   // JavBus 内容均为成人 → 保存时自动归 18+（XV）

  state.countries = n.countries.slice();
  renderCountryChips();
  savePresets();
  state.genres = n.genres.slice();
  renderGenreChips();

  state.actors = n.actors.slice(0, 5);
  state.actors.forEach(function(a, i){
    if ((state.tier || '') === 'full' && a.photo) loadJavbusActorPhoto(a.photo, i);
  });
  state.directors = n.directors.slice(0, 5);
  state.studio = n.studio;
  state.label = n.label;
  state.series = n.series;
  state.dvdId = n.dvdId;
  state.javbusMagnets = (d.magnets || []).slice();   // JavBus 详情页抓取的磁力列表
  // 字幕自动判定：任一磁力带中文字幕标记（hasSubtitle 或标题关键词）→ 影片标记字幕。
  // 补充：磁力请求失败/该片无磁力行时，搜索列表与详情接口都可能带「字幕」标签（hintTags 由搜索卡片/上次保存传入），同样认定带字幕
  var subHints = (hintTags || []).concat(d.tags || []);
  if (state.javbusMagnets.some(isSubtitledMagnet) || subHints.indexOf('字幕') >= 0){
    state.hasSubtitle = true;
    var _hs = document.getElementById('hasSubtitle'); if (_hs) _hs.checked = true;
  }
  state.trailer = d.trailer || '';   // /meta 已带回预告片（DMM 动态签名 / 无码源预览，best-effort）
  renderCast();

  // 封面/剧照：n.galleryLinks 为去重后代理 URL 全量列表；仅前 8 张转 dataURL 持久化
  var galleryUrls = n.galleryLinks.slice();
  state.galleryLinks = galleryUrls.slice();
  var cachedUrls = galleryUrls.slice(0, 8);
  state.gallery = cachedUrls.slice();
  state.fanart = cachedUrls[0] || '';
  state.fanartCandidates = cachedUrls.slice(1);
  var imgPromises = [];
  if (n.cover) imgPromises.push(NfoCore.loadImageFromURL(n.cover, 'poster', 2/3, 'right'));   // 海报：右裁
  imgPromises.push(
    Promise.all(cachedUrls.map(function(u){ return NfoCore.fetchImageToDataURL(u).catch(function(){ return null; }); }))
      .then(function(urls){
        var dataUrls = urls.filter(Boolean);
        if (!dataUrls.length) dataUrls = cachedUrls.slice(); // 转换全失败时回退远程 URL，至少能显示
        state.gallery = dataUrls;
        state.fanart = dataUrls[0] || state.fanart || '';
        state.fanartCandidates = dataUrls.slice(1);
      })
  );
  setFieldVal('studio', state.studio); setFieldVal('label', state.label); setFieldVal('series', state.series);
  applyEditMode();
  updateState();
  return Promise.all(imgPromises);
}

/* ===== v520：今日趋势（搜索页历史上方，TMDB /trending/all/day）=====
   电影+剧集按 TMDB 原热度顺序混排（已在 NfoCore.trendingItems 里过滤人物），中文片名胶囊，点击即搜。
   当天缓存一次（localStorage）；拿不到整块不显示；只在 TMDB 源、输入框空时显示。
   趋势是读取类请求（路径不含 /search），不扣搜索次数；中文搜不到时用原名兜底重搜，复用同一 qid 也不多扣。 */
var TRENDING_CACHE_KEY = 'nfo_trending_v1';
var _trendLoading = false;
function trendingDay(){ var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function loadTrendingCache(){
  try {
    var o = JSON.parse(localStorage.getItem(TRENDING_CACHE_KEY) || 'null');
    if (o && o.day === trendingDay() && Array.isArray(o.list) && o.list.length) return o.list;
  } catch (e){}
  return null;
}
function saveTrendingCache(list){
  try { localStorage.setItem(TRENDING_CACHE_KEY, JSON.stringify({ day: trendingDay(), list: list })); } catch (e){}
}
function renderTrending(){
  var box = document.getElementById('trendingBox');
  var list = document.getElementById('trendingList');
  if (!box || !list) return;
  var el = document.getElementById('tmdbQuery');
  if (state.metaSource === 'jav' || (el && el.value.trim())){ box.style.display = 'none'; return; }
  var arr = loadTrendingCache();
  if (!arr){ box.style.display = 'none'; list.innerHTML = ''; return; }
  box.style.display = '';
  list.innerHTML = arr.map(function(it){
    return '<button type="button" class="trend-chip" data-cn="' + escapeAttr(it.zh) + '" data-orig="' + escapeAttr(it.orig || '') + '" onclick="applyTrendChip(this)">'
      + '<span class="trend-chip-text">' + escapeHtml(it.zh) + '</span></button>';
  }).join('');
}
function applyTrendChip(btn){
  var cn = btn.getAttribute('data-cn') || '';
  var orig = btn.getAttribute('data-orig') || '';
  var el = document.getElementById('tmdbQuery');
  if (el) el.value = cn;
  toggleSearchClear();                  // 有内容→历史/趋势都隐藏；内部会调 renderTrending
  if (state.metaSource === 'jav') searchMeta();
  else searchTMDB(orig);                // 中文名直搜；没命中再用原名兜底（同一 qid，不多扣次数）
}
function loadTrending(){
  if (state.metaSource === 'jav') return;
  if (loadTrendingCache()){ renderTrending(); return; }
  if (_trendLoading) return;
  _trendLoading = true;
  Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    var key = res[0] || '', code = res[1] || '';
    var base = tmdbReqBase(key, code, tmdbNewQid());   // 趋势路径不含 /search，qid 不计数
    return NfoCore.tmdbRequest('/trending/all/day', { language: 'zh-CN' }, base);
  }).then(function(d){
    var arr = NfoCore.trendingItems(d, 12);
    if (arr.length) saveTrendingCache(arr);
  }).catch(function(){ /* 静默：拿不到就整块不显示 */ })
    .finally(function(){ _trendLoading = false; renderTrending(); });
}

/* ===== 搜索历史（TMDB / JAV 各自独立，互不串） ===== */
var SEARCH_HISTORY_KEY = 'nfo_search_history';
var SEARCH_HISTORY_MAX = 18;
function currentHistoryKey(){
  if (state.metaSource === 'jav') return 'jav';
  return 'tmdb';
}
function loadSearchHistory(){
  try {
    var raw = localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return { tmdb: [], jav: [] };
    var obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return { tmdb: [], jav: [] };
    if (!Array.isArray(obj.tmdb)) obj.tmdb = [];
    if (!Array.isArray(obj.jav)) obj.jav = [];
    return obj;
  } catch(e){ return { tmdb: [], jav: [] }; }
}
function saveSearchHistory(obj){
  try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(obj)); } catch(e){}
}
function addSearchHistory(term){
  term = (term || '').trim();
  if (!term) return;
  var obj = loadSearchHistory();
  var key = currentHistoryKey();
  var arr = obj[key] || [];
  arr = arr.filter(function(t){ return t !== term; }); // 去重
  arr.unshift(term);                                    // 置顶
  if (arr.length > SEARCH_HISTORY_MAX) arr = arr.slice(0, SEARCH_HISTORY_MAX);
  obj[key] = arr;
  saveSearchHistory(obj);
  renderSearchHistory();
}
function renderSearchHistory(){
  var wrap = document.getElementById('searchHistory');
  var list = document.getElementById('searchHistoryList');
  if (!wrap || !list) return;
  renderTrending(); // v520：趋势与历史共用同一批显示时机（源切换/输入清空/删除等）同步显隐
  var el = document.getElementById('tmdbQuery');
  // 输入框有内容 → 隐藏历史、显示结果
  if (el && el.value.trim().length){
    wrap.style.display = 'none';
    return;
  }
  var key = currentHistoryKey();
  var arr = loadSearchHistory()[key] || [];
  if (!arr.length){ wrap.style.display = 'none'; list.innerHTML = ''; return; }
  wrap.style.display = '';
  list.innerHTML = arr.map(function(t){
    return '<button type="button" class="hist-chip" data-term="' + escapeAttr(t) + '" onclick="applyHistoryFromChip(this)">'
      + '<span class="hist-chip-text">' + escapeHtml(t) + '</span>'
      + '<span class="hist-chip-del" onclick="deleteHistoryItem(event,this)" aria-label="删除">×</span>'
      + '</button>';
  }).join('');
}
function applyHistoryFromChip(btn){
  var term = btn.getAttribute('data-term') || '';
  var el = document.getElementById('tmdbQuery');
  if (el) el.value = term;
  toggleSearchClear();
  searchMeta();
}
function deleteHistoryItem(ev, span){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  var chip = span.parentNode;
  var term = chip ? (chip.getAttribute('data-term') || '') : '';
  if (!term) return;
  var key = currentHistoryKey();
  var obj = loadSearchHistory();
  obj[key] = (obj[key] || []).filter(function(t){ return t !== term; });
  saveSearchHistory(obj);
  renderSearchHistory();
}
function clearHistory(){
  var key = currentHistoryKey();
  var obj = loadSearchHistory();
  if (!(obj[key] && obj[key].length)) return;
  obj[key] = [];
  saveSearchHistory(obj);
  renderSearchHistory();
}
function toggleSearchClear(){
  var el = document.getElementById('tmdbQuery');
  var btn = document.getElementById('searchClear');
  if (el.value.length) btn.classList.add('show'); else btn.classList.remove('show');
  syncSearchPh();          // v495：有内容就藏起提示语浮层，清空后又露出来
  renderSearchHistory(); // 输入有内容→隐藏历史；清空→显示历史
}
function clearSearch(wantsFocus){
  var el = document.getElementById('tmdbQuery');
  el.value = '';
  document.getElementById('searchClear').classList.remove('show');
  document.getElementById('tmdbResults').innerHTML = '';
  // 清空 = 下一次是新的搜索：类型回到未知，右上角切换收起
  state.tmdbMediaType = '';
  _javCensorKnown = false; _javLastFc2 = false;   // v443：JAV 的药丸同理收起
  syncRightSideControls();
  updateSearchPlaceholder();   // 提示语跟着回默认，别停在上次搜的类型上
  /* v486：传 false 时不唤键盘（双击 tab 清列表用，别顺带弹个键盘上来） */
  if (wantsFocus === false){ try { el.blur(); } catch (e) {} }
  else { el.focus(); }
  renderSearchHistory(); // 清空后回到历史视图
}
function renderTMDBResults(results){
  var box = document.getElementById('tmdbResults');
  if (!results.length){ box.innerHTML = '<div class="tmdb-msg">未找到匹配结果</div>'; return; }
  var html = '';
  var mt = state.tmdbMediaType;
  results.slice(0, 20).forEach(function(item){
    var name = item.title || item.name || item.original_title || item.original_name || '';
    var orig = item.original_title || item.original_name || '';
    var date = item.release_date || item.first_air_date || '';
    var poster = item.poster_path ? tmdbImgUrl(item.poster_path, 'w154') : '';
    var overview = item.overview || '';
    var metaParts = [];
    if (date) metaParts.push(date);
    if (orig && orig !== name) metaParts.push(orig);
    var meta = metaParts.join(' · ');
    /* 类型以结果自己携带的 media_type 为准（多类型混排时不会串）；没有则用当前搜索类型兜底 */
    var itemType = (item.media_type === 'tv' || item.media_type === 'movie') ? item.media_type : (mt || 'movie');
    /* v425：搜索结果自带 genre_ids，顺手记下「是不是动画剧集」（零请求），详情页磁力搜索直接查表 */
    if (itemType === 'tv' && item.genre_ids) _animeProbe[animeProbeKey(item.id)] = animeFromGenres(item.genre_ids);
    html += '<div class="tmdb-result" data-tmdb-id="' + item.id + '" data-tmdb-type="' + itemType + '" data-poster-path="' + escapeAttr(item.poster_path || '') + '" onclick="selectTMDB(' + item.id + ')">';
    html += poster ? '<img src="' + poster + '" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '<div class="tr-ph"></div>';
    html += '<div class="tr-info">';
    html += '<div class="tr-title">' + escapeHtml(name) + (item.adult ? '<span class="adult-tag">18+</span>' : '') + '</div>';
    if (meta) html += '<div class="tr-meta">' + escapeHtml(meta) + '</div>';
    if (overview) html += '<div class="tr-overview">' + escapeHtml(overview) + '</div>';
    html += '</div></div>';
  });
  box.innerHTML = html;
  // A+B+C：限并发拉取每个结果的预告信息，按 tmdb id 缓存到 IndexedDB，列表先渲染后懒加载点亮角标
  // v424：只渲染单一类型，这里统一用本次列表的类型（mt 为空时按电影处理）
  fetchTrailersForResults(results.slice(0, 20), mt || 'movie');
}
/* ===== TMDB 人物搜索（仅手机端 v329+）：搜人物 → 反查参演作品 → 点作品直接保存影片 ===== */
var _tmdbPersonPrevHtml = '';
var _tmdbPersonName = '';
function renderTMDBPersonResults(results){
  var box = document.getElementById('tmdbResults');
  if (!results.length){ box.innerHTML = '<div class="tmdb-msg">未找到匹配人物</div>'; return; }
  var html = '';
  results.slice(0, 20).forEach(function(p){
    var name = p.name || p.original_name || '';
    var dept = p.known_for_department || '';
    var deptZh = ({ Acting:'演员', Directing:'导演', Production:'制片', Writing:'编剧', Sound:'音效', Cinematography:'摄影', Editing:'剪辑', Art:'美术', Costume:'服装', MakeUp:'化妆', VisualEffects:'视效' })[dept] || dept;
    var avatar = p.profile_path ? tmdbImgUrl(p.profile_path, 'w185') : '';
    var knownFor = (p.known_for || []).map(function(k){ return k.title || k.name || ''; }).filter(Boolean).slice(0, 3).join('、');
    html += '<div class="tmdb-result tr-person" data-person-id="' + p.id + '" onclick="openPersonCredits(' + p.id + ',\'' + escapeAttr(name) + '\')">';
    html += avatar ? '<img src="' + avatar + '" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '<div class="tr-ph tr-ph-round"></div>';
    html += '<div class="tr-info">';
    html += '<div class="tr-title">' + escapeHtml(name) + '</div>';
    if (deptZh || knownFor) html += '<div class="tr-meta">' + escapeHtml(deptZh) + (knownFor ? (' · 代表作：' + escapeHtml(knownFor)) : '') + '</div>';
    html += '</div></div>';
  });
  box.innerHTML = html;
}
function personCreditsBackBar(){
  return '<div class="tmdb-back" onclick="backToPersonList()">← 返回人物' + (_tmdbPersonName ? ('：' + escapeHtml(_tmdbPersonName)) : '') + '</div>';
}
function openPersonCredits(personId, personName){
  var box = document.getElementById('tmdbResults');
  _tmdbPersonPrevHtml = box.innerHTML;
  _tmdbPersonName = personName || '';
  box.innerHTML = personCreditsBackBar() + tmdbLoadingHtml();
  startLoadingRotator(box, tmdbLoadingHtml);
  Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    var key = res[0] || '', code = res[1] || '';
    var opts = { ownKey: key, workerBase: state.magnetWorker || DEFAULT_WORKER, code: code };
    NfoCore.tmdbRequest('/person/' + personId + '/movie_credits', { language: 'zh-CN' }, opts)
      .then(function(data){
        var cast = (data && data.cast) || [];
        renderPersonCredits(cast);
      })
      .catch(function(err){ box.innerHTML = personCreditsBackBar() + '<div class="tmdb-msg">获取作品失败：' + escapeHtml((err && err.message) || '请求失败') + '</div>'; })
      .finally(function(){ stopLoadingRotator(); });
  }).catch(function(){ stopLoadingRotator(); });
}
function renderPersonCredits(cast){
  var box = document.getElementById('tmdbResults');
  if (!cast.length){ box.innerHTML = personCreditsBackBar() + '<div class="tmdb-msg">该人物暂无参演作品记录</div>'; return; }
  var html = personCreditsBackBar();
  cast.slice(0, 30).forEach(function(item){
    var name = item.title || item.name || '';
    var date = item.release_date || item.first_air_date || '';
    var poster = item.poster_path ? tmdbImgUrl(item.poster_path, 'w154') : '';
    var mt = item.media_type === 'tv' ? 'tv' : 'movie';
    html += '<div class="tmdb-result" data-tmdb-id="' + item.id + '" data-tmdb-type="' + mt + '" data-poster-path="' + escapeAttr(item.poster_path || '') + '" onclick="selectTMDB(' + item.id + ')">';
    html += poster ? '<img src="' + poster + '" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '<div class="tr-ph"></div>';
    html += '<div class="tr-info">';
    html += '<div class="tr-title">' + escapeHtml(name) + (mt === 'tv' ? '<span class="adult-tag">剧集</span>' : '') + '</div>';
    if (date) html += '<div class="tr-meta">' + escapeHtml(date) + '</div>';
    html += '</div></div>';
  });
  box.innerHTML = html;
}
function backToPersonList(){
  var box = document.getElementById('tmdbResults');
  box.innerHTML = _tmdbPersonPrevHtml || '';
}
function selectTMDB(id){
  // 从搜索结果卡片读取已展示的 poster_path（属性已转义），保存时直接复用已加载封面
  var pp = null;
  var el = document.querySelector('.tmdb-result[data-tmdb-id="' + id + '"]');
  if (el) pp = el.getAttribute('data-poster-path') || null;
  var mt = el ? (el.getAttribute('data-tmdb-type') || 'movie') : 'movie';
  applyTMDBById(id, null, true, pp, mt);
}
// 按 TMDB id 拉取影片详情并填充编辑态；afterApply（可选）在图片加载完成后回调
// posterHint：搜索列表已展示过的 poster_path，用于保存时直接复用已加载封面、免去再次拉取
function applyTMDBById(id, afterApply, quick, posterHint, mediaType){
  /* v490：从「选搜索结果」这一步起算一次用户动作。后面拉详情、英文兜底、别名、分级……
     好几个请求都归到这一次点击的额度里（以前每个请求各自扣一次「TMDB保存」）。 */
  if (NfoCore.beginTmdbAction) NfoCore.beginTmdbAction();
  mediaType = mediaType || state.tmdbMediaType || 'movie';
  // 「一个激活码搞定」：自填 TMDB Key 优先（直连），无则走 Worker /tmdb 代理（需激活码档位配额）
  Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    var key = res[0] || '', code = res[1] || '';
    var opts = { ownKey: key, workerBase: state.magnetWorker || DEFAULT_WORKER, code: code };
    var dp = (mediaType === 'tv' ? '/tv/' : '/movie/') + id;
    showToast('正在获取详情…', 'success');
    NfoCore.tmdbRequest(dp, { language:'zh-CN', include_adult:true, append_to_response:'images,release_dates,content_ratings,credits,videos', include_image_language:'null,en,zh' }, opts)
      .then(function(d){
        // 语言兜底：zh-CN 无剧情简介（或标题）时回落 en-US，避免简介变空白
        var p = Promise.resolve(d);
        if (!d.overview || !d.overview.trim()){
          p = NfoCore.tmdbRequest(dp, { language:'en-US', include_adult:true }, opts)
            .then(function(en){ if (en){ if (!d.overview || !d.overview.trim()) d.overview = en.overview || ''; if (!d.title || !d.title.trim()) d.title = en.title || d.title; } return d; })
            .catch(function(){ return d; });
        }
        return p.then(function(d2){
          return fetchVideosMerged([
            { path: dp + '/videos', params: {} },
            { path: dp + '/videos', params: { language:'zh-CN' } }
          ], opts).then(function(merged){
            if (merged.length) d2.videos = { results: merged };
            return d2;
          }).catch(function(){ return d2; });
        });
      })
      .then(function(d2){
        state.tmdbMediaType = mediaType;
        /* 华语片原始标题一律取英文标题（v274）：多拉一次 alternative_titles 挂上，
           normalizeTmdbFilm（共享核心）从中挑 US/GB 等英文区标题填原始标题 */
        if (NfoCore.tmdbIsChinese(d2)){
          return NfoCore.tmdbRequest(dp + '/alternative_titles', {}, opts)
            .then(function(at){ d2.alternative_titles = at || {}; return d2; })
            .catch(function(){ return d2; });
        }
        return d2;
      })
      .then(function(d2){
        state.tmdbMediaType = mediaType;
        var imgP = populateFromTMDB(d2);
        if (quick){
          // 文本元数据已填充完成：先把搜索列表已加载的封面（浏览器缓存）即时带进首页，
          // 再保存并跳回；w780 高清图在后台加载完由 silentRefreshCurrentFilm 静默升级覆盖
          // 先完成保存（设置好 currentFilmId），再等图片加载完补存；二者串行，避免补存用错 id 覆盖上一部影片
          prefetchSearchPoster(posterHint).then(quickSaveAndHome).catch(quickSaveAndHome)
            .then(function(){ return imgP; }).then(silentRefreshCurrentFilm).catch(function(){});
          if (afterApply) afterApply();
          return;
        }
        return imgP.then(function(){ if (afterApply) afterApply(); }).catch(function(){ if (afterApply) afterApply(); });
      })
      .catch(function(err){ showToast('获取详情失败：' + ((err&&err.message)||'请求失败'), 'error'); });
  }).catch(function(err){ showToast('获取详情失败：' + ((err&&err.message)||'请求失败'), 'error'); });
}
// 长按菜单「刷新」总入口：按影片来源 source 路由到对应源的刷新逻辑；
// 自定义（custom）来源在菜单里已置灰不可点，不会走到这里
function refreshFilm(id){
  loadFilm(id).then(function(film){
    if (!film) return showToast('未找到影片', 'error');
    // 来源优先级：film.source > 旧数据按是否含番号兜底（有番号→JavBus，否则→TMDB）
    var src = (film.source) || (isAvFilm(film) ? 'jav' : 'tmdb');
    if (src === 'javbus') return refreshFromJavbus(film);
    if (src === 'jav') return refreshFromJavbus(film);
    return refreshFromTMDB(film);
  });
}
// 长按菜单「刷新」：用已关联的 TMDB id 重新拉取并覆盖保存该影片元数据；
// 若未关联 TMDB，则后台静默按标题搜索，取最相关（第一项）结果继续刷新
function refreshFromTMDB(film){
  if (!film) return showToast('未找到影片', 'error');
  var mt = (film.data && film.data.tmdbMediaType) || 'movie';
  var tid = (film.data && film.data.tmdbId) || null;
  if (tid) return doApplyRefresh(film, tid, mt);
  // 未关联 TMDB：后台按标题静默搜索，取最相关项
  var q = ((film.data && (film.data.title || film.data.originaltitle)) || '').trim();
  if (!q) return showToast('此影片未关联 TMDB 且无标题，无法刷新', 'error');
  searchTMDBIdByTitle(q, function(resolvedId){
    if (!resolvedId) return showToast('未找到匹配的影片，无法刷新', 'error');
    doApplyRefresh(film, resolvedId, mt);
  }, mt);
}
// 按标题在 TMDB 静默搜索：优先取标题（title/original_title）与当前标题一致的项，
// 没有一致的再取搜索结果第一项。回调返回选中的 id，未找到返回 null
function searchTMDBIdByTitle(q, cb, mediaType){
  Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
    var key = res[0] || '', code = res[1] || '';
    var adult = state.themeHidden ? 'true' : 'false';
    var type = mediaType || 'movie';
    var path = type === 'tv' ? '/search/tv' : '/search/movie';
    var opts = { ownKey: key, workerBase: state.magnetWorker || DEFAULT_WORKER, code: code };
    /* v398：query 只带标题搜索；带年份时先按「标题对+年份对」排序，再沿用「标题完全一致优先」取 id */
    var py = NfoCore.parseTitleYear(q);
    NfoCore.tmdbRequest(path, { language: 'zh-CN', include_adult: adult, query: py.title }, opts)
      .then(function(data){
        var results = NfoCore.rankTitleYearResults((data && data.results) || [], py);
        if (!results.length){ cb(null); return; }
        var qNorm = py.title.trim().toLowerCase();
        var exact = null;
        for (var i = 0; i < results.length; i++) {
          var r = results[i];
          var tl = (r.title || r.name || '').trim().toLowerCase();
          var og = (r.original_title || r.original_name || '').trim().toLowerCase();
          if (tl === qNorm || og === qNorm) { exact = r; break; }
        }
        cb((exact || results[0]).id);
      })
      .catch(function(){ cb(null); });
  }).catch(function(){ cb(null); });
}
// 用给定 TMDB id 重新拉取并覆盖保存该影片元数据
function doApplyRefresh(film, tid, mediaType){
  currentFilmId = film.id;
  currentFilmLocked = !!film.locked;
  applyTMDBById(tid, function(){
    var f = NfoCore.buildFilmFromCurrent();
    f.id = film.id;            // 强制覆盖原影片，避免 id 变化生成新条目
    f.locked = !!film.locked;
    saveFilm(f).then(function(){
      renderOverview();
      showToast('已从 TMDB 刷新元数据', 'success');
    });
  }, false, null, mediaType);
}
// JavBus 影片刷新：用已记录的番号（data.javbusId）从自建 JavBus 服务重新拉取并覆盖保存（保持原影片 id）
function refreshFromJavbus(film){
  var data = film.data || {};
  var id = data.javbusId || state.javbusId || '';
  if (!id) return showToast('此影片未记录番号，无法从 JavBus 刷新', 'error');
  var base = javbusApiBase();
  if (!base) return showToast('先去「设置 → 应用配置」填网络服务地址', 'error');
  showToast('正在从 JavBus 刷新…', 'success');
  currentFilmId = film.id;
  currentFilmLocked = !!film.locked;
  return fetch(base + '/api/meta?dvd_id=' + encodeURIComponent(id))
    .then(function(r){ if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(function(d){
      if (!d || (!d.title && !d.id)) throw new Error('无详情数据');
      state.javbusId = d.id || id;   // 刷新时回填番号，保证后续可再刷
      // 已知带字幕的影片刷新时保留标记（磁力这次抓不到也不会把字幕标签刷丢）
      var subHint = (film.data && film.data.hasSubtitle) ? ['字幕'] : [];
      var imgP = populateFromJavbus(d, subHint);   // 内部重设 state.source='javbus'、state.javbusId
      var f = NfoCore.buildFilmFromCurrent();
      f.id = film.id;            // 强制覆盖原影片，避免生成新条目
      f.locked = !!film.locked;
      return saveFilm(f).then(function(){
        renderOverview();
        showToast('已从 JavBus 刷新元数据', 'success');
        /* 刷新覆盖保存后日文标题/简介重新排队翻译：与首次保存同链路（markPendingTranslate 内部
           已按 metaSource/翻译配置把关，TMDB 来源与无翻译配置时自动跳过），6s 自flush 兜底 +
           silentRefreshCurrentFilm 的 flushPendingTranslate 双保险 */
        NfoCore.markPendingTranslate(film.id);
        return imgP;   // 继续等待封面/剧照加载
      }).then(function(){ return silentRefreshCurrentFilm(); });
    })
    .catch(function(err){
      showToast(err && err.message ? err.message : '刷新失败', 'error');
    });
}
function fetchVideosMerged(specs, opts){
  return Promise.all((specs || []).map(function(s){
    return NfoCore.tmdbRequest(s.path, s.params || {}, opts)
      .then(function(j){ return (j && j.results) || []; })
      .catch(function(){ return []; });
  })).then(function(lists){
    var seen = {}, out = [];
    lists.forEach(function(list){
      (list || []).forEach(function(v){
        if (v && v.site === 'YouTube' && v.key && !seen[v.key]){ seen[v.key] = 1; out.push(v); }
      });
    });
    return out;
  });
}
// ===== 搜索结果「预告」角标：A 限并发拉取 + B 按 tmdb id 缓存 + C 懒加载点亮 =====
var TR_FILM_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 14h4M17 9h4M17 14h4M7 12h10"/></svg>';
// 并发受限的任务池：worker(item) 返回 Promise
function runPool(items, limit, worker){
  var results = new Array(items.length), idx = 0;
  function runOne(){
    if (idx >= items.length) return Promise.resolve();
    var cur = idx++;
    return Promise.resolve(worker(items[cur], cur)).catch(function(){ /* 单个失败不影响其余 */ }).then(runOne);
  }
  var runners = [], n = Math.min(limit, items.length);
  for (var k = 0; k < n; k++) runners.push(runOne());
  return Promise.all(runners).then(function(){ return results; });
}
function trailerCacheKey(id, mediaType){ return 'trailer:' + ((mediaType === 'tv') ? 'tv:' : 'mv:') + id; }
// 返回 Promise<boolean>：true 表示该影片有 YouTube 预告。先查缓存，未命中则拉取并写回缓存
function ensureTrailerHas(id, mediaType){
  var type = mediaType || 'movie';
  return idbGet('kv', trailerCacheKey(id, type)).then(function(cached){
    if (cached && typeof cached.has === 'boolean') return cached.has;
    return Promise.all([getTMDBKey(), getActivationCode()]).then(function(res){
      var key = res[0] || '', code = res[1] || '';
      var opts = { ownKey: key, workerBase: state.magnetWorker || DEFAULT_WORKER, code: code };
      // 不带 language 参数：返回全部语言的 videos，覆盖中文/英文预告
      var dp = '/' + type + '/' + id + '/videos';
      return NfoCore.tmdbRequest(dp, {}, opts)
        .then(function(j){
          var has = !!(j && j.results && j.results.some(function(v){ return v.site === 'YouTube' && v.key; }));
          idbPut('kv', trailerCacheKey(id, type), { has: has }).catch(function(){});
          return has;
        }).catch(function(){ return false; });
    }).catch(function(){ return false; });
  });
}
// 列表渲染完成后，后台并发解析每个结果的预告状态，命中后点亮角标
function fetchTrailersForResults(results, mediaType){
  var items = (results || []).slice(0, 20);
  runPool(items, 4, function(item){
    return ensureTrailerHas(item.id, mediaType).then(function(has){
      if (!has) return;
      var titleEl = document.querySelector('.tmdb-result[data-tmdb-id="' + item.id + '"] .tr-title');
      if (!titleEl || titleEl.querySelector('.tr-trailer-tag')) return;
      var tag = document.createElement('span');
      tag.className = 'tr-trailer-tag';
      tag.innerHTML = TR_FILM_ICON;
      titleEl.appendChild(tag);
      void tag.offsetWidth;          // 强制重排，触发过渡动画
      tag.classList.add('show');
    });
  });
}
function populateFromTMDB(d){
  resetSourceState();
  // 注：不再用 TMDB 的 d.adult 标记决定影片/AV——统一按是否有番号（dvdId）区分
  state.source = 'tmdb';   // 记录来源，供「刷新」按源刷新

  // TMDB 字段归一化已抽至共享核心 src/core-shared.js（纯逻辑，不读全局 state）
  var n = NfoCore.normalizeTmdbFilm(d, { isTV: state.tmdbMediaType === 'tv', actorLimit: 5 });
  /* v348：合集 ID 只在 TMDB 原始响应里有（belongs_to_collection），归一化后必须在这里捕获存进 state，
     否则保存时 buildFilmFromCurrent 拿不到 → 合集反查永远空转 */
  state.collectionId = (d && d.belongs_to_collection && d.belongs_to_collection.id) ? String(d.belongs_to_collection.id) : null;
  var title = n.title, orig = n.originaltitle, date = n.date, year = n.year,
      runtime = n.runtime, overview = n.overview, rating = n.rating,
      countries = n.countries, genres = n.genres, cert = n.cert;

  setFieldVal('title', title);
  syncFilename();                        // 文件名只读：优先番号（TMDB 通常无），无番号用片名
  setFieldVal('originaltitle', orig);
  setFieldVal('premiered', date);
  if (date){ onPremieredChange({ value: date }); } else { setYear(year); }
  setFieldVal('runtime', runtime);
  setFieldVal('plot', overview);
  setFieldVal('rating', rating);

  if (cert){ setMpaa(cert); }

  state.countries = countries.slice();
  renderCountryChips();
  genres.forEach(function(g){ if (state.genreNormal.indexOf(g) < 0) state.genreNormal.push(g); });
  savePresets();
  state.genres = genres.slice();
  renderGenreChips();

  state.directors = n.directors;
  state.actors = n.actors;
  renderCast();

  var imgPromises = [];
  state.posterCandidates = [];
  state.fanartCandidates = [];
  // 海报：优先用 images.posters（多张），回退到 d.poster_path；最多缓存 3 张
  if (n.posterPaths.length) imgPromises = imgPromises.concat(loadMediaCandidates(n.posterPaths, 'poster', 'w780'));
  // 剧照：用 images.backdrops（多张），最多缓存 8 张；注意：无 backdrops 时不再回退到海报，避免「剧照」变成海报
  if (n.backdropPaths.length){
    imgPromises = imgPromises.concat(loadMediaCandidates(n.backdropPaths, 'fanart', 'w1280'));
    // 同时把原比例剧照存进 state.gallery（数组，不裁剪），供详情页「剧照」区展示
    state.galleryLinks = n.galleryLinks;  // 全量链接（w1280 直连 URL，已含 CORS 直连）
    var galleryPromises = n.backdropPaths.slice(0, 8).map(function(p){
      var url = NfoCore.tmdbImgUrl(p, 'w1280');
      var pr = fetch(url)
        .then(function(r){ return r.ok ? r.blob() : null; })
        .then(function(blob){
          if (!blob) return null;
          return new Promise(function(res){ var rd = new FileReader(); rd.onload = function(e){ res(e.target.result); }; rd.readAsDataURL(blob); });
        })
        .catch(function(){ return null; });
      imgPromises.push(pr);
      return pr;
    });
    Promise.all(galleryPromises).then(function(urls){ state.gallery = urls.filter(Boolean); });
  }
  if (n.logoPath){
    imgPromises.push(loadImageFromTMDB(n.logoPath, 'logo', 'w500'));
  }
  // 预告片：语言无关合并后的 YouTube 视频，优先官方 Trailer
  var trailerKey = n.trailerKey;
  state.trailer = trailerKey;
  var tEl = document.getElementById('trailer');
  if (tEl){ tEl.value = trailerKey || ''; var th = document.getElementById('trailerHint'); if (th){ th.textContent = trailerKey ? ('已识别预告片 ID：' + trailerKey) : ''; th.className = 'trailer-hint' + (trailerKey ? ' ok' : ''); } }

  loadCurrentCastPhotos();

  // 记录 TMDB id，供「刷新」功能重新拉取元数据
  if (n.tmdbId != null) state.tmdbId = n.tmdbId;

  applyEditMode();
  updateState();
  return Promise.all(imgPromises);
}
/* 保存时直接复用搜索列表已加载的封面（w154，浏览器已缓存）：即时转为 dataURL 作初始封面，
   让首页立刻有图；后续 w780 高清图在后台加载完再静默升级覆盖 */
function prefetchSearchPoster(posterPath){
  if (!posterPath) return Promise.resolve();
  var url = tmdbImgUrl(posterPath, 'w154');
  return NfoCore.fetchImageToDataURL(url)
    .then(function(durl){ return cropToRatio(durl, 2/3); })
    .then(function(cropped){ if (!state.poster) state.poster = cropped; })
    .catch(function(){});
}
function loadImageFromTMDB(posterPath, type, size){
  size = size || 'original';
  var url = tmdbImgUrl(posterPath, size);
  return fetch(url).then(function(r){ if (!r.ok) throw new Error('img'); return r.blob(); })
    .then(function(blob){
      return new Promise(function(resolve){
        var reader = new FileReader();
        reader.onload = function(evt){
          cropOriginals[type] = evt.target.result; // 缓存 TMDB 原图，便于二次裁剪
          cropToRatio(evt.target.result, (type === 'poster') ? 2/3 : (type === 'fanart' ? 4/3 : 0)).then(function(cropped){
            state[type] = cropped;
            renderMediaThumb(type, cropped);
            resolve();
          });
        };
        reader.readAsDataURL(blob);
      });
    }).catch(function(){ /* 图片拉取失败不阻塞导入 */ });
}
/* 批量拉取某类图片的多张候选（最多 3 张），第 1 张裁剪后作为当前选中图，其余缓存到 state[type+'Candidates'] 供全屏轮播 */
function loadMediaCandidates(paths, type, size){
  var list = (paths || []).slice(0, 3);
  var promises = [];
  if (!list.length) return promises;
  var ratio = (type === 'poster') ? 2/3 : (type === 'fanart' ? 4/3 : 0);
  state[type + 'Candidates'] = list.map(function(){ return null; });
  var done = 0;
  list.forEach(function(p, i){
    var url = tmdbImgUrl(p, size);
    var pr = fetch(url)
      .then(function(r){ return r.ok ? r.blob() : null; })
      .then(function(blob){
        if (!blob) return null;
        return new Promise(function(res){ var rd = new FileReader(); rd.onload = function(e){ res(e.target.result); }; rd.readAsDataURL(blob); });
      })
      .then(function(durl){
        if (!durl) return;
        cropOriginals[type] = durl; // 原图缓存供裁剪按钮使用
        return cropToRatio(durl, ratio).then(function(cropped){
          state[type + 'Candidates'][i] = cropped; // 候选存裁剪后（与 state[type] 一致）
          if (i === 0){ state[type] = cropped; renderMediaThumb(type, cropped); }
        });
      })
      .catch(function(){})
      .then(function(){
        done++;
        if (done === list.length){
          state[type + 'Candidates'] = state[type + 'Candidates'].filter(Boolean);
          if (type === 'poster'){ state.detailPoster = state.posterCandidates[1] || null; cropOriginals.detailPoster = state.detailPoster; }
        }
      });
    promises.push(pr);
  });
  return promises;
}
function loadPersonPhotoFromTMDB(profilePath, mode, idx){
  if ((state.tier || '') !== 'full') return;  // 演职人员头像仅满级加载
  var url = tmdbImgUrl(profilePath, 'w185');
  fetch(url).then(function(r){ if (!r.ok) throw new Error('img'); return r.blob(); })
    .then(function(blob){
      var reader = new FileReader();
      reader.onload = function(evt){
        cropToRatio(evt.target.result, 1).then(function(cropped){
          var arr = mode === 'director' ? state.directors : state.actors;
          if (arr[idx]){ arr[idx].photo = cropped; renderCast(); }
        }).catch(function(){
          var arr = mode === 'director' ? state.directors : state.actors;
          if (arr[idx]){ arr[idx].photo = evt.target.result; renderCast(); }
        });
      };
      reader.readAsDataURL(blob);
    }).catch(function(){});
}

/* JavBus 女优头像：经 Worker /img 代理抓图床，转 dataURL 写回 actors[idx].photo 并刷新 */
function loadJavbusActorPhoto(photoUrl, idx){
  if ((state.tier || '') !== 'full') return;  // 女优头像仅满级加载
  var url = javbusImgUrl(photoUrl);
  fetch(url).then(function(r){ if (!r.ok) throw new Error('img'); return r.blob(); })
    .then(function(blob){
      var reader = new FileReader();
      reader.onload = function(evt){
        var arr = state.actors;
        if (arr[idx]){ arr[idx].photo = evt.target.result; renderCast(); }
      };
      reader.readAsDataURL(blob);
    }).catch(function(){});
}
/* 统一补载当前影片演职人员头像（仅满级生效）：TMDB _profile（导演/演员）+ JavBus 图床（女优）。
   非满级时跳过，并保留 _profile 供激活满级后再补；JavBus 头像来源 a.photo 同样受控。 */
function loadCurrentCastPhotos(){
  if ((state.tier || '') !== 'full') return;
  state.directors.forEach(function(dir, i){ if (dir._profile){ loadPersonPhotoFromTMDB(dir._profile, 'director', i); dir._profile = null; } });
  state.actors.forEach(function(a, i){ if (a._profile){ loadPersonPhotoFromTMDB(a._profile, 'actor', i); a._profile = null; } });
}
/* —— 图片裁剪（居中按比例；ratio=0 不裁剪） —— */
function cropToRatio(dataUrl, ratio){
  return new Promise(function(resolve){
    if (!ratio){ resolve(dataUrl); return; }
    var img = new Image();
    img.onload = function(){
      var sw = img.width, sh = img.height;
      var target = sw / sh, cw, ch;
      if (target > ratio){ cw = sh * ratio; ch = sh; } else { cw = sw; ch = sw / ratio; }
      var cx = (sw - cw) / 2, cy = (sh - ch) / 2;
      var canvas = document.createElement('canvas');
      canvas.width = Math.round(cw); canvas.height = Math.round(ch);
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, cx, cy, cw, ch, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.92));
    };
    img.onerror = function(){ resolve(dataUrl); };
    img.src = dataUrl;
  });
}
/* —— AV 海报默认裁封面右侧 1/2（x 从宽度一半起、取右半幅、整高） —— */
function cropRightHalf(dataUrl){
  return new Promise(function(resolve){
    var img = new Image();
    img.onload = function(){
      var sw = img.width, sh = img.height;
      var cw = Math.max(1, Math.round(sw / 2)), ch = sh;
      var canvas = document.createElement('canvas');
      canvas.width = cw; canvas.height = ch;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(img, Math.round(sw / 2), 0, cw, ch, 0, 0, cw, ch);
      resolve(canvas.toDataURL('image/jpeg', 0.95));
    };
    img.onerror = function(){ resolve(dataUrl); };
    img.src = dataUrl;
  });
}
// 方向感知：竖图（高>=宽）直接取整张，避免右切把竖图切成奇怪的窄条；横图才右切去标题
function cropRightHalfAuto(dataUrl){
  return new Promise(function(resolve){
    var img = new Image();
    img.onload = function(){
      if (img.height >= img.width) resolve(dataUrl);   // 竖图：原图
      else cropRightHalf(dataUrl).then(resolve);
    };
    img.onerror = function(){ resolve(dataUrl); };
    img.src = dataUrl;
  });
}

/* —— 字段写入辅助 —— */
function setFieldVal(id, val){
  // 注意：val 为空/null 时直接 return，不会清空已有值。需要清空表单时请显式把各字段设为空（见 populateFromTMDB / newFilm）。
  var el = editEl(id);
  if (!el || val == null || val === '') return;
  if (el.tagName === 'SELECT'){ setSelectValue(id, val); return; }
  el.value = val;
}
function setMpaa(val){
  state.mpaa = val || '';
  setSelectValue('mpaa', state.mpaa);
  syncSelectDisplay('mpaa', 'mpaaVal');
}

/* —— NFO 生成 —— */
var escapeXml = NfoCore.escapeXml;
function getVal(id){ var el = editEl(id); return el ? el.value.trim() : ''; }
var sanitizeName = NfoCore.sanitizeName;
var isAvFilm = NfoCore.isAvFilm;   // 影片/AV 唯一区分标准：是否有番号（dvdId）
function generateNFOMovie(){
  var d = {
    title: getVal('title'), originaltitle: getVal('originaltitle'),
    year: getVal('year'), premiered: getVal('premiered'),
    runtime: getVal('runtime'), plot: getVal('plot'), rating: getVal('rating'), mpaa: getVal('mpaa'),
    genres: state.genres || [], countries: state.countries || [],
    directors: state.directors || [], actors: state.actors || [],
    // 字幕标记兜底：老记录可能漏标（当时磁力扫描失败），编辑态用持久化磁力列表再判一次
    hasSubtitle: !!state.hasSubtitle || (state.javbusMagnets || []).some(isSubtitledMagnet)
  };
  return NfoCore.buildMovieXml(d);
}

/* —— 字幕角标绘制（导出图用） —— */

/* —— 图片导出为 blob（带字幕角标） —— */
/* —— 当前影片 ↔ 记录 互转 —— */
/* 从 YouTube 链接或原始 ID 中解析出 11 位视频 ID */
function parseYouTubeId(str){
  if (!str) return '';
  str = String(str).trim();
  var m = str.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|v\/)|youtu\.be\/)([\w-]{11})/);
  if (m) return m[1];
  if (/^[\w-]{11}$/.test(str)) return str;
  return '';
}
function onTrailerInput(el){
  var raw = el.value || '';
  var id = parseYouTubeId(raw);
  var hint = document.getElementById('trailerHint');
  if (hint){
    if (!raw.trim()){ hint.textContent = ''; hint.className = 'trailer-hint'; }
    else if (id){ hint.textContent = '已识别预告片 ID：' + id; hint.className = 'trailer-hint ok'; }
    else { hint.textContent = '无法识别该链接，请粘贴 YouTube 分享链接或 11 位视频 ID'; hint.className = 'trailer-hint err'; }
  }
  state.trailer = id;
  updateState();
}
function applyFilmData(film){
  currentFilmLocked = !!film.locked;
  // 编辑态 adult 同步为「是否含番号」，与统一规则一致（applyEditMode 现按 dvdId 显隐字段）
  state.adult = !!(film.data && film.data.dvdId);
  var d = film.data || {};
  state.source = film.source || '';   // 还原来源，编辑后保存保持原来源
  state.javCensor = d.javCensor || ''; // v508：老片无此字段 → 空，AV 评论按番号格式兜底判定
  state.javbusId = d.javbusId || null;
  state.javbusMagnets = (d.javbusMagnets || []).slice();   // 还原 JavBus 磁力列表
  state.tmdbMediaType = d.tmdbMediaType || 'movie';   // 还原 TMDB 媒体类型（电影/剧集），旧数据无此字段默认电影
  setFieldVal('title', d.title);
  setFieldVal('originaltitle', d.originaltitle);
  // 兼容旧数据：AV 且 dvdId 为空、originaltitle 形如番号时，将番号归位到独立 dvdId 字段，
  // 原始标题恢复为日文原标题，避免番号同时出现在两个字段
  state.dvdId = d.dvdId || '';
  if (isAvFilm(film) && !state.dvdId && d.originaltitle && /[A-Za-z]/.test(d.originaltitle) && /\d/.test(d.originaltitle)){
    state.dvdId = d.originaltitle;
    state.originaltitle = d.title || '';
    setFieldVal('originaltitle', state.originaltitle);
  }
  setFieldVal('dvdid', state.dvdId);
  syncFilename();                        // 文件名只读：优先番号，无番号用片名
  setFieldVal('premiered', d.premiered);
  if (d.premiered) onPremieredChange({ value: d.premiered }); else setYear(d.year);
  setFieldVal('runtime', d.runtime);
  setFieldVal('plot', d.plot);
  setFieldVal('rating', d.rating);
  if (d.mpaa) setMpaa(d.mpaa);
  // 数据迁移保护：旧版成人影片分级为空，重新编辑保存时会因「无番号」而掉回影片；
  // 故载入含番号的影片且分级为空时默认补 NR，确保重存仍归 18+
  else if (isAvFilm(film)) setMpaa('NR');
  state.countries = (d.countries || []).slice(); renderCountryChips();
  state.genres = (d.genres || []).slice(); renderGenreChips();
  state.directors = d.directors || []; state.actors = d.actors || []; renderCast();
  state.studio = normalizeTextField(d.studio);
  state.label = normalizeTextField(d.label);
  state.series = normalizeTextField(d.series);
  // 显式写入输入框（空值也清空，避免上一部影片的字段残留）：setFieldVal 对空值会跳过
  var _se = editEl('studio'); if (_se) _se.value = state.studio || '';
  var _le = editEl('label'); if (_le) _le.value = state.label || '';
  var _sce = editEl('series'); if (_sce) _sce.value = state.series || '';
  var _de = editEl('dvdid'); if (_de) _de.value = state.dvdId || '';
  state.poster = d.poster || null; state.originalPoster = d.originalPoster || null; state.fanart = d.fanart || null; state.logo = d.logo || null; state.detailPoster = d.detailPoster || null;
  state.posterCandidates = d.posterCandidates || []; state.fanartCandidates = d.fanartCandidates || [];
  // 兼容旧数据：gallery 字段可能被存成单个字符串
  state.gallery = Array.isArray(d.gallery) ? d.gallery : (d.gallery ? [d.gallery] : []);
  state.galleryLinks = Array.isArray(d.galleryLinks) ? d.galleryLinks : [];
  cropOriginals.poster = state.poster;
  cropOriginals.fanart = state.fanart;
  cropOriginals.logo = state.logo;
  cropOriginals.detailPoster = state.detailPoster;
  state.trailer = d.trailer || null;
  state.tmdbId = d.tmdbId || null;
  state.collectionId = d.collectionId || null;   /* v348：回填合集 ID（重存/刷新时不丢） */
  var tEl = document.getElementById('trailer');
  if (tEl){ tEl.value = state.trailer || ''; var th = document.getElementById('trailerHint'); if (th){ th.textContent = state.trailer ? ('已识别预告片 ID：' + state.trailer) : ''; th.className = 'trailer-hint' + (state.trailer ? ' ok' : ''); } }
  if (state.poster) renderMediaThumb('poster', state.poster); else clearMediaThumb('poster');
  if (state.fanart) renderMediaThumb('fanart', state.fanart); else clearMediaThumb('fanart');
  if (state.logo) renderMediaThumb('logo', state.logo); else clearMediaThumb('logo');
  state.hasSubtitle = !!d.hasSubtitle;
  var _hsEl = editEl('hasSubtitle'); if (_hsEl) _hsEl.checked = state.hasSubtitle;
  refreshSubtitleBadges();   // 载入影片后按 hasSubtitle 叠加/移除海报+剧照角标
  applyEditMode();
  updateState();
}
/* —— 编辑页字段按 影片 / AV 自适应 —— */
function applyEditMode(){
  // 编辑页字段显隐（女优/演员、导演区）统一由「是否含番号（dvdId）」决定，与首页分类一致
  var adult = !!state.dvdId;
  // 前缀感知：剧集页（editPrefix='tv_'）须取 tv_ 元素，否则会误改电影页的标签/分区
  var ot = document.querySelector('label[for="' + (editPrefix || '') + 'originaltitle"]');
  if (ot) ot.textContent = '原始标题';
  // 番号 / 制作商 / 发行商 / 系列 现在作为通用字段始终显示，不再按 adult 隐藏
  var dirSec = editEl('directorSection');
  if (dirSec) dirSec.style.display = adult ? 'none' : '';
  var actH = editEl('actorHeading');
  if (actH) actH.textContent = adult ? '女优' : '演员';
}
function clearMediaThumb(type){
  var col = editEl(type + 'Upload');
  if (!col) return;
  col.style.backgroundImage = '';
  var box = col.querySelector('.media-add-box');
  if (box) box.style.display = 'flex';
  var toolbar = editEl(type + 'Toolbar');
  if (toolbar) toolbar.style.display = 'flex';
  var close = editEl(type + 'Close');
  if (close) close.style.display = 'none';
  var bar = editEl(type + 'Bar');
  if (bar) bar.style.display = 'none';
}

/* —— 图片裁剪：裁剪框固定居中，移动/缩放图片取景 —— */
var cropType = null, cropRatio = 0, cropDrag = null, fanartRatio = 16/9;
var cropOriginals = {};
function getCropOriginalKey(type){
  if (type === 'person'){
    return 'person:' + personState.mode + ':' + (personState.index >= 0 ? personState.index : 'new');
  }
  return type;
}
function openCrop(type){
  var srcKey = (type === 'person') ? 'personPhoto' : type;
  var origKey = getCropOriginalKey(type);
  var orig = cropOriginals[origKey];
  if (!orig && !state[srcKey]) return;
  cropType = type;
  if (type === 'poster') cropRatio = 2/3;
  else if (type === 'fanart') cropRatio = fanartRatio;
  else if (type === 'person') cropRatio = 1;
  else cropRatio = 0;
  var img = document.getElementById('cropImg');
  img.onload = function(){ resetCropTransform(); };
  img.src = orig || state[srcKey];
  document.getElementById('cropMask').classList.add('show');
  document.getElementById('cropModal').classList.add('show');
  var ratios = document.getElementById('cropRatios');
  if (ratios) ratios.style.display = (type === 'fanart') ? 'flex' : 'none';
  attachCropGestures();
}
function setFanartRatio(r, btn){
  fanartRatio = (r === '16:9') ? 16/9 : (r === '3:2') ? 3/2 : 4/3;
  cropRatio = fanartRatio;
  if (btn && btn.parentNode){
    var btns = btn.parentNode.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('active', btns[i] === btn);
  }
  resetCropTransform();
}
function getCropBoxSize(){
  var stage = document.getElementById('cropStage');
  var st = stage.getBoundingClientRect();
  var sw = st.width - 32, sh = st.height - 32; // 留边距
  var boxW, boxH;
  if (cropRatio){
    if (sw / sh > cropRatio){ boxH = sh; boxW = sh * cropRatio; }
    else { boxW = sw; boxH = sw / cropRatio; }
  } else { boxW = sw; boxH = sh; }
  return { w: Math.max(40, boxW), h: Math.max(40, boxH), cx: st.width/2, cy: st.height/2 };
}
function resetCropTransform(){
  var img = document.getElementById('cropImg');
  var box = getCropBoxSize();
  var viewport = document.getElementById('cropViewport');
  viewport.style.width = box.w + 'px';
  viewport.style.height = box.h + 'px';
  // 初始 scale：让图片短边恰好铺满裁剪框
  var nw = img.naturalWidth || box.w, nh = img.naturalHeight || box.h;
  var scale = Math.max(box.w / nw, box.h / nh);
  if (!isFinite(scale) || scale <= 0) scale = 1;
  img._crop = { x: 0, y: 0, scale: scale, minScale: scale };
  applyCropTransform();
  clampCropTransform();
  applyCropTransform();
}
function applyCropTransform(){
  var img = document.getElementById('cropImg');
  var t = img._crop || { x:0, y:0, scale:1 };
  img.style.transform = 'translate(calc(-50% + ' + t.x + 'px), calc(-50% + ' + t.y + 'px)) scale(' + t.scale + ')';
}
function clampCropTransform(){
  var img = document.getElementById('cropImg');
  var t = img._crop; if (!t) return;
  var box = getCropBoxSize();
  var nw = img.naturalWidth, nh = img.naturalHeight;
  var scaledW = nw * t.scale, scaledH = nh * t.scale;
  // scale 不能小于初始铺满值
  t.scale = Math.max(t.minScale, t.scale);
  t.scale = Math.min(t.scale, 4); // 最大放大 4 倍
  scaledW = nw * t.scale; scaledH = nh * t.scale;
  // 平移限制：裁剪框内始终有图
  var halfBoxW = box.w / 2, halfBoxH = box.h / 2;
  var halfImgW = scaledW / 2, halfImgH = scaledH / 2;
  t.x = Math.min(halfImgW - halfBoxW, Math.max(halfBoxW - halfImgW, t.x));
  t.y = Math.min(halfImgH - halfBoxH, Math.max(halfBoxH - halfImgH, t.y));
}
function attachCropGestures(){
  var stage = document.getElementById('cropStage');
  if (stage._cropBound) return;
  stage._cropBound = true;
  stage.addEventListener('pointerdown', onCropPointerDown, { passive: false });
  stage.addEventListener('touchstart', onCropTouchStart, { passive: false });
  stage.addEventListener('touchmove', onCropTouchMove, { passive: false });
  stage.addEventListener('touchend', onCropTouchEnd, { passive: false });
}
function setCropOverlay(show){
  var box = document.getElementById('cropBox');
  var vp = document.getElementById('cropViewport');
  if (box) box.classList.toggle('active', !!show);
  if (vp) vp.classList.toggle('show-outside', !!show);
}
function onCropPointerDown(e){
  if (e.pointerType === 'touch') return; // touch 用 pinch+pan
  e.preventDefault();
  setCropOverlay(true);
  var img = document.getElementById('cropImg');
  cropDrag = { type: 'pan', startX: e.clientX, startY: e.clientY, ox: img._crop.x, oy: img._crop.y };
  document.addEventListener('pointermove', onCropPointerMove, { passive: false });
  document.addEventListener('pointerup', onCropPointerUp);
  document.addEventListener('pointercancel', onCropPointerUp);
}
function onCropPointerMove(e){
  if (!cropDrag || cropDrag.type !== 'pan') return;
  e.preventDefault();
  var img = document.getElementById('cropImg');
  var dx = e.clientX - cropDrag.startX, dy = e.clientY - cropDrag.startY;
  img._crop.x = cropDrag.ox + dx;
  img._crop.y = cropDrag.oy + dy;
  clampCropTransform();
  applyCropTransform();
}
function onCropPointerUp(){
  cropDrag = null;
  setCropOverlay(false);
  document.removeEventListener('pointermove', onCropPointerMove);
  document.removeEventListener('pointerup', onCropPointerUp);
  document.removeEventListener('pointercancel', onCropPointerUp);
}
var cropPinch = null;
function onCropTouchStart(e){
  var img = document.getElementById('cropImg');
  if (!img || !img._crop) return;
  setCropOverlay(true);
  if (e.touches.length === 2){
    e.preventDefault();
    var t0 = e.touches[0], t1 = e.touches[1];
    cropPinch = {
      startD: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
      startScale: img._crop.scale,
      cx: (t0.clientX + t1.clientX) / 2,
      cy: (t0.clientY + t1.clientY) / 2
    };
  } else if (e.touches.length === 1 && !cropPinch){
    e.preventDefault();
    cropDrag = { type: 'pan-touch', startX: e.touches[0].clientX, startY: e.touches[0].clientY, ox: img._crop.x, oy: img._crop.y };
  }
}
function onCropTouchMove(e){
  if (cropPinch && e.touches.length === 2){
    e.preventDefault();
    var img = document.getElementById('cropImg');
    var t0 = e.touches[0], t1 = e.touches[1];
    var d = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
    var ratio = d / cropPinch.startD;
    if (isFinite(ratio) && ratio > 0){
      img._crop.scale = cropPinch.startScale * ratio;
      clampCropTransform();
      applyCropTransform();
    }
  } else if (cropDrag && cropDrag.type === 'pan-touch' && e.touches.length === 1){
    e.preventDefault();
    var img = document.getElementById('cropImg');
    var dx = e.touches[0].clientX - cropDrag.startX;
    var dy = e.touches[0].clientY - cropDrag.startY;
    img._crop.x = cropDrag.ox + dx;
    img._crop.y = cropDrag.oy + dy;
    clampCropTransform();
    applyCropTransform();
  }
}
function onCropTouchEnd(e){
  if (cropPinch && e.touches.length < 2) cropPinch = null;
  if (cropDrag && cropDrag.type === 'pan-touch' && e.touches.length === 0) cropDrag = null;
  if (!cropPinch && !cropDrag) setCropOverlay(false);
}
function applyCrop(){
  var img = document.getElementById('cropImg');
  var box = document.getElementById('cropBox');
  if (!img || !box || !img.naturalWidth) return;
  // 直接读取真实 DOM 矩形：裁剪框在图片可视区域内的部分即导出区域（所见即所得）
  var imgRect = img.getBoundingClientRect();
  var boxRect = box.getBoundingClientRect();
  if (!imgRect.width || !imgRect.height) return;
  var sx = img.naturalWidth / imgRect.width;   // 自然像素 / 视觉像素（modal 缩放两端抵消）
  var sy = img.naturalHeight / imgRect.height;
  var cropLeft = (boxRect.left - imgRect.left) * sx;
  var cropTop  = (boxRect.top - imgRect.top) * sy;
  var srcW = boxRect.width * sx;
  var srcH = boxRect.height * sy;
  var canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(srcW));
  canvas.height = Math.max(1, Math.round(srcH));
  var ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, cropLeft, cropTop, srcW, srcH, 0, 0, canvas.width, canvas.height);
  var out = canvas.toDataURL('image/jpeg', 0.92);
  if (cropType === 'person'){
    state.personPhoto = out;
    var preview = document.getElementById('personAvatarPreview');
    if (preview){ preview.style.backgroundImage = 'url(' + out + ')'; preview.classList.add('has-photo'); }
  } else {
    state[cropType] = out;
    renderMediaThumb(cropType, out);
  }
  updateState();
  closeCrop();
}
function closeCrop(){
  document.getElementById('cropMask').classList.remove('show');
  document.getElementById('cropModal').classList.remove('show');
  cropDrag = null;
  cropPinch = null;
  setCropOverlay(false);
}
function openFilm(encId){
  if (overviewSuppressClick){ overviewSuppressClick = false; return; }
  var id = decodeURIComponent(encId);
  loadFilm(id).then(function(film){
    if (!film) return showToast('未找到影片', 'error');
    // 剧集 → 剧集编辑页；电影/AV → 电影编辑页（两页 DOM 与表单分开，不共用）
    if (film.data && film.data.tmdbMediaType === 'tv'){
      tvResetForm();          // 清空剧集页所有项（内部已置 editPrefix='tv_'）
      tvApplyFilmData(film);  // 再填充该剧集数据
      currentFilmId = film.id;
      switchPage('edit-tv');
      return;
    }
    newFilm();            // 进编辑页先清空表单所有项，消除上一次影片的残留字段（setFieldVal 对空值会跳过）
    applyFilmData(film);  // 再填充当前影片数据
    currentFilmId = film.id;
    switchPage('edit');
  });
}
var currentDetailFilmId = null;
var currentDetailFilm = null;  // 当前详情页影片对象（AV 预告片跳转用）
var currentDetailTitle = '';   // 详情页长按复制用的标题文本（即便显示 logo 也能取到 d.title）
var currentDetailDvdId = '';   // 详情页复制用的番号（单击复制）
var currentDetailTitleFull = '';   // 详情页复制用的真实标题（双击复制标题；无番号时单击也用它）
var currentDetailShots = [];   // 当前详情页剧照列表（用于全屏查看）
function openFilmDetail(encId){
  if (overviewSuppressClick){ overviewSuppressClick = false; return; }
  detailReturnPage = (currentPage === 'calendar') ? 'calendar' : 'home';   // v501：从日历进详情，返回回到日历
  var id = decodeURIComponent(encId);
  loadFilm(id).then(function(film){
    if (!film) return showToast('未找到影片', 'error');
    currentDetailFilmId = film.id;
    renderFilmDetail(film);
    maybeRefetchPlot(film);               // v449：简介为空时进详情页补取一次（正在更新的剧集常见）
    maybeDetailFallbackTranslate(film);   // 兜底：详情页看到日文且没在翻 → 触发一次后台翻译（翻完自动刷新详情简介）
    animateDetailIn();                    // v462：详情页从右侧平移进屏（首页同时往左轻推）
    auto115Doc = null;                 // 切影片：重置自动化文档，按新影片重新载入并刷新角标
    auto115EnsureDoc().then(updateAutoBadge).catch(function(){});
    maybeFetchAiReview(film);           // v502：下次进入时补一次（幂等，在途/冷却会自动跳过）
  });
}

/* ===== v513：精彩评论（保存时生成，剧照上方展示；AV 在磁力列表上方）=====
   状态放独立 kv 键，不写进 film.data —— buildFilmFromCurrent() 每次从表单重建 film，
   会覆盖 data 里的额外字段。普通影片键 aiReview3:<id>，AV 键 aiReviewAv3:<id>（互不混用；
   v511 由 aiReviewAv: → aiReviewAv2:，v512 再由 aiReviewAv2: → aiReviewAv3:，
   v513 普通片由 aiReview2: → aiReview3:；每次改对应提示词就换键，令旧语气评论自然作废、按新提示词重生成一次），
   值 = { list:[...], at }。
   规则（v532 起按天刷新）：
   ① 评论不足 3 条 → 区块不出现（全程静默：无「生成中」占位、失败不提示）
   ② 每部影片当天第一次打开详情时刷新一批（有旧评论也重新生成），当天再开不重复
   ③ at 在「发起时」就落库，跨天即视为新的一天；同日连点由 at + 在途标记挡住，不受旧 120 秒冷却影响
   ④ 新评论成功才替换旧评论；失败 / 返回空则保留旧评论、页面不动、不提示
   ⑤ AV 用独立提示词 + 只发番号和片名（模型自行联网查作品内容）；无码片 / 拿不准的一律跳过（见 aiReviewAllowed） */
var aiReviewInFlight = {};              // filmId → true（本会话内，防打断）
var aiReviewShowing = [];               // 当前详情页的评论，供弹窗展示
/* v532：按本机日历日比较「是不是同一天」，跟 App 其它日期逻辑一致 */
function aiReviewSameDay(ts, now){
  var a = new Date(ts), b = new Date(now == null ? Date.now() : now);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
/* v513：普通片换键 aiReview3 —— 提示词改成聊天吐槽语气，旧评论不重生成就不会变；
   AV 的 aiReviewAv3 保持不变（v512 已换过），两边互不影响。 */
function aiReviewKey(id, av){ return (av ? 'aiReviewAv3:' : 'aiReview3:') + id; }
function aiReviewGet(id, av){
  return idbGet('kv', aiReviewKey(id, av)).then(function(v){
    var list = (v && Array.isArray(v.list))
      ? v.list.filter(function(s){ return typeof s === 'string' && s.trim(); }) : [];
    return { list: list, at: (v && v.at) || 0 };
  }).catch(function(){ return { list: [], at: 0 }; });
}
function aiReviewSet(id, rec, av){
  return idbPut('kv', aiReviewKey(id, av), rec).catch(function(){});
}
/* v508：AV 评论只给「明确有码的番号片」生成。
   有码/无码从 v508 起由 buildFilmFromCurrent 落到 data.javCensor（JavBus 搜索区）；
   老片没这个字段就按番号格式粗判 —— 拿不准的一律当无码，跳过不调 AI。 */
function aiReviewMaskedByCode(code){
  var s = String(code || '').trim();
  if (!s) return false;
  // 典型无码厂牌 / FC2 / 东京热 / 明确标注无码，一律不算有码
  if (/(fc2|ppv|heyzo|carib|pondo|paco|d2pass|tokyo.?hot|xxx.?av|uncen|无码|^n\d{3,})/i.test(s)) return false;
  if (/^\d{4,}[-_]\d{2,5}$/.test(s)) return false;   // 加勒比/一本道「日期-编号」纯数字形式
  // 只认最典型的有码番号：字母前缀 + 分隔符 + 2~5 位数字，可带中文字幕后缀 C/ch；
  // 带 U/UC/UP（无码后缀）、无分隔符、格式奇怪的一律视为拿不准 → 不生成
  return /^[A-Za-z]{2,6}[-_]\d{2,5}(?:[-_]?(?:c|ch))?$/i.test(s);
}
function aiReviewAllowed(film){
  if (!NfoCore.isAvFilm(film)) return true;            // 普通影片不受此限制
  var d = (film && film.data) || {};
  var censor = String(d.javCensor || '').trim();
  if (censor && censor !== 'masked') return false;     // 明确无码或未知值 → 跳过
  return aiReviewMaskedByCode(d.dvdId);                // 老片无 javCensor：格式拿不准 → 当无码
}
function aiReviewConfigReady(){
  /* 自填 AI 配置 → 直连 LLM；否则高级档 → Worker /ai/review 兜底 */
  return translateConfigReady() || (state.tier || '') === 'full';
}
function aiReviewInfoOf(film){
  var d = (film && film.data) || {};
  /* v511：AV 只发番号 + 片名（片名仅作检索锚点）；简介、分类标签、日期一律不发，
     由模型自行联网查作品内容，避免照着简介复述、也避免绕着厂商/番号字母空写。 */
  if (NfoCore.isAvFilm(film)) {
    return {
      av: true,
      dvdId: String(d.dvdId || '').trim().slice(0, 60),
      title: String(d.title || (film && film.title) || '').trim().slice(0, 200)
    };
  }
  /* 普通影片：只发片名 / 原始名 / 完整上映日期，资料交由模型自行查阅 */
  return {
    title: String(d.title || (film && film.title) || '').slice(0, 200),
    originaltitle: String(d.originaltitle || '').slice(0, 200),
    date: String(d.premiered || d.year || '').slice(0, 20)
  };
}
/* 三行循环滚动：打乱 → 轮流分到三行 → 速度/起始位置随机、方向按行固定，
   序列复制两份做无缝循环（track 移到 -50% 正好回到起点）。
   v506：第一行/第三行从右向左（normal，内容左移），第二行从左向右（reverse）。 */
function cmShuffle(a){
  var r = a.slice();
  for (var i = r.length - 1; i > 0; i--){
    var j = Math.floor(Math.random() * (i + 1));
    var t = r[i]; r[i] = r[j]; r[j] = t;
  }
  return r;
}
function cmLaneHtml(items, row){
  var seq = items.map(function(s){ return '<span class="cm-bubble">' + escapeHtml(s) + '</span>'; }).join('');
  var dur = 32 + Math.floor(Math.random() * 26);        // 32~57s，缓慢不抢眼
  var dir = (row === 1) ? 'reverse' : 'normal';         // 第 1/3 行右→左，第 2 行左→右
  var delay = -(Math.random() * dur);                   // 负延迟 = 随机起始位置
  return '<div class="cm-lane"><div class="cm-track" style="--cm-dur:' + dur + 's;--cm-dir:' + dir + ';--cm-delay:' + delay.toFixed(1) + 's">'
       + '<div class="cm-seq">' + seq + '</div><div class="cm-seq">' + seq + '</div>'
       + '</div></div>';
}
/* 只改评论这一个区块，不重绘整页（避免底图/滚动位置丢失） */
function paintAiReview(id, list){
  var box = document.getElementById('detailAiReview');
  if (!box || currentDetailFilmId !== id) return;
  var arr = (list || []).filter(function(s){ return typeof s === 'string' && s.trim(); });
  if (arr.length < 3){ box.innerHTML = ''; box.style.display = 'none'; return; }
  aiReviewShowing = arr.slice();
  var lanes = [[], [], []];
  cmShuffle(arr).forEach(function(s, k){ lanes[k % 3].push(s); });
  if (box.classList && box.classList.remove) box.classList.remove('cm-paused');
  box.innerHTML = '<div class="cm-head">精彩评论</div>'
    + '<div class="cm-lanes">' + lanes.map(function(items, i){ return cmLaneHtml(items, i); }).join('') + '</div>';
  box.onclick = function(){ openCommentsWall(); };   // v514：改成进整屏弹幕墙
  box.style.display = '';
}
/* ===== v514：弹幕墙（点详情页评论区块进入的整屏独立页）=====
   详情页那块三行滚动气泡一个字不改，只把点击目标从底部浮层换成这里。
   规则：① 气泡最多两行（CSS line-clamp 兜底 + 按字数选字号档，正常 15~40 字自然两行内）
        ② 三档字号 cw-lg/cw-md/cw-sm；大字不透明，中/小字随机 cw-o75 或 cw-o45（只作用于文字，白底与尖角保持实心）
        ③ 七彩 cw-c1..cw-c7 随机取色（相邻避让不同色）；每行一条、围绕中轴小幅左右偏移；对话框圆角 + 底部小尖（左右交替）
        ④ 浅/深两套色板跟随 App 现有主题，不另加开关；静态错落，不做飘动 */
function cwSizeOf(s){
  var n = String(s || '').length;
  var t = n <= 22 ? 3 : (n <= 32 ? 2 : 1);
  if (t > 1 && Math.random() < 0.3) t -= 1;   // 三成降一档打散规律；只会更小，仍保证两行内
  return t === 3 ? 'cw-lg' : (t === 2 ? 'cw-md' : 'cw-sm');
}
function cwHtml(list){
  var arr = (list || []).filter(function(s){ return typeof s === 'string' && s.trim(); });
  var prevColor = 0, out = [];
  for (var i = 0; i < arr.length; i++){
    var s = arr[i];
    var size = cwSizeOf(s);
    var op = (size === 'cw-lg') ? '' : (Math.random() < 0.5 ? ' cw-o75' : ' cw-o45');
    /* v516：颜色改随机取七彩之一（不再按序号循环），相邻两条避让不同色 */
    var color = 1 + Math.floor(Math.random() * 7);
    if (color === prevColor) color = (color % 7) + 1;
    prevColor = color;
    var dx = Math.round((Math.random() * 2 - 1) * 36);
    out.push('<div class="cw-row" data-cw-x="' + dx + '" style="transform:translateX(' + dx + 'px)">'
      + '<div class="cw-b ' + size + '"><span class="cw-t cw-c' + color + op + '">' + escapeHtml(s) + '</span></div>'
      + '</div>');
  }
  return out.join('');
}
/* v516：气泡左右缓慢漂移，碰到屏幕（容器）边就反向。三档慢速各气泡随机取一档；
   每次进入弹幕墙方向/速度/初始位置都重新随机；离开页面即停，不空转耗电。
   漂移范围按「气泡本体贴到容器边」计算——气泡几乎占满整行（范围 <4px）就保持静止。
   上下位置不参与，纵向滚动不受影响。 */
var CW_SPEEDS = [0.12, 0.25, 0.45];   // px/帧（约 60fps，即 7 / 15 / 27 px 每秒）
var cwDriftRaf = 0;
var cwDriftItems = [];
function cwStopDrift(){
  if (cwDriftRaf){ cancelAnimationFrame(cwDriftRaf); cwDriftRaf = 0; }
  cwDriftItems = [];
}
function cwStartDrift(){
  cwStopDrift();
  var rows = document.querySelectorAll('#commentsWallList .cw-row');
  for (var i = 0; i < rows.length; i++){
    var b = rows[i].firstElementChild;
    if (!b) continue;
    var half = (rows[i].clientWidth - b.offsetWidth) / 2;
    if (half < 4) continue;
    var it = {
      row: rows[i],
      x: Math.max(-half, Math.min(half, Number(rows[i].getAttribute('data-cw-x')) || 0)),
      dir: Math.random() < 0.5 ? -1 : 1,
      speed: CW_SPEEDS[Math.floor(Math.random() * CW_SPEEDS.length)],
      min: -half, max: half
    };
    rows[i].style.transform = 'translateX(' + it.x + 'px)';
    cwDriftItems.push(it);
  }
  if (!cwDriftItems.length) return;
  var step = function(){
    for (var j = 0; j < cwDriftItems.length; j++){
      var t = cwDriftItems[j];
      t.x += t.dir * t.speed;
      if (t.x >= t.max){ t.x = t.max; t.dir = -1; }
      else if (t.x <= t.min){ t.x = t.min; t.dir = 1; }
      t.row.style.transform = 'translateX(' + t.x.toFixed(1) + 'px)';
    }
    cwDriftRaf = requestAnimationFrame(step);
  };
  cwDriftRaf = requestAnimationFrame(step);
}
function openCommentsWall(){
  if (!aiReviewShowing.length) return;
  var box = document.getElementById('detailAiReview');
  if (box && box.classList && box.classList.add) box.classList.add('cm-paused');
  var wall = document.getElementById('commentsWall');
  var body = document.getElementById('commentsWallList');
  if (!wall || !body) return;
  body.innerHTML = cwHtml(aiReviewShowing);
  body.scrollTop = 0;
  wall.classList.add('show');
  document.documentElement.classList.add('cw-open');
  cwStartDrift();          // v516：墙已显示、气泡有宽度后才量范围并起漂移
}
function closeCommentsWall(){
  cwStopDrift();           // v516：离开弹幕墙立刻停 rAF
  var wall = document.getElementById('commentsWall');
  if (wall) wall.classList.remove('show');
  document.documentElement.classList.remove('cw-open');
  var box = document.getElementById('detailAiReview');
  if (box && box.classList && box.classList.remove) box.classList.remove('cm-paused');
  var body = document.getElementById('commentsWallList');
  if (body) body.innerHTML = '';
}
function renderAiReview(film){
  var box = document.getElementById('detailAiReview');
  if (!box) return;
  box.innerHTML = ''; box.style.display = 'none'; box.onclick = null; aiReviewShowing = [];  // 切换影片先清空，防串片
  if (!film || !film.id) return;
  if (!aiReviewAllowed(film)) return;   // v508：无码片连旧缓存也不显示
  var id = film.id;
  aiReviewGet(id, NfoCore.isAvFilm(film)).then(function(rec){
    if (currentDetailFilmId !== id) return;
    if (rec.list.length) paintAiReview(id, rec.list);
  }).catch(function(){});
}
/* 幂等触发：当日已发起 / 在途 / 配置未就绪 / 数据未齐 / 无码片 都会静默跳过 */
function maybeFetchAiReview(filmOrId){
  var id = (filmOrId && typeof filmOrId === 'object') ? filmOrId.id : filmOrId;
  if (!id || aiReviewInFlight[id] || !aiReviewConfigReady()) return;
  // v508：先读库拿到最新资料，才能判断是不是 AV、是不是无码，再选对应缓存键
  return loadFilm(id).then(function(film){
    if (!film || aiReviewInFlight[id]) return;
    if (!aiReviewAllowed(film)) return;                   // 无码 / 拿不准 → 静默跳过
    var av = NfoCore.isAvFilm(film);
    var info = aiReviewInfoOf(film);
    if (av ? !info.dvdId : !info.title) return;           // 数据未齐不落 at，避免白打一次 AI
    return aiReviewGet(id, av).then(function(rec){
      if (aiReviewInFlight[id]) return;                   // 并发重入（连点两次）挡在这里
      var now = Date.now();
      /* v532：按天刷新 —— at 是今天（无论成功/失败）当天不再重复；跨天或从未发起才刷新一批 */
      if (rec.at && aiReviewSameDay(rec.at, now)) return;
      aiReviewInFlight[id] = true;
      /* v532：先落 at 并保留旧评论（失败也不清空，下次打开仍显示旧的） */
      return aiReviewSet(id, { list: rec.list, at: now }, av)
        .then(function(){
          return getActivationCode().then(function(code){
            return NfoCore.reviewRequest(info, {
              ownCfg: { baseUrl: state.translateBaseUrl, apiKey: state.translateApiKey, model: state.translateModel },
              workerBase: state.magnetWorker || DEFAULT_WORKER,
              code: code || ''
            });
          });
        }).then(function(list){
          if (!list || !list.length) return;
          return aiReviewSet(id, { list: list, at: now }, av).then(function(){
            paintAiReview(id, list);                       // 详情页正开着 → 局部插入
          });
        }).catch(function(){
          /* ① 失败静默：旧评论原样保留（发起时没清），不显示、不提示 */
        }).then(function(){ delete aiReviewInFlight[id]; });
    });
  }).catch(function(){});
}

/* ===== v504：更新日历（首页右上角日期胶囊进入的二级页） =====
   数据 = 影片库里每部剧集/动漫的「下一集开播日」(data.tvAir.next.date)。
   窗口 = 昨天 + 今天 + 未来 5 天（共 7 天）；没有更新的日子整栏不显示。 */
var CAL_WD = ['周日','周一','周二','周三','周四','周五','周六'];
function calPad2(n){ return (n < 10 ? '0' : '') + n; }
function calAddDays(d, n){ return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function calIsoToDate(s){ var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; }
function calDateToIso(d){ return d.getFullYear() + '-' + calPad2(d.getMonth() + 1) + '-' + calPad2(d.getDate()); }
function calDataOf(f){ return (f && f.data) || {}; }
function calTitleOf(f){ var d = calDataOf(f); return d.title || f.title || ''; }
function calYearOf(f){ var d = calDataOf(f); var y = d.premiered || d.release_date || d.first_air_date || ''; return y ? String(y).slice(0, 4) : ''; }
function calPosterOf(f){ var d = calDataOf(f); return d.poster || d.posterUrl || ''; }
function calCardHtml(f){
  var id = encodeURIComponent(f.id);
  var poster = calPosterOf(f);
  var avMask = (!!state.avCoverMask && NfoCore.isAvFilm(f));
  var media = avMask
    ? '<div class="hc-poster av-cover-mask">' + avCoverMaskHtml(calDataOf(f).dvdId || calTitleOf(f)) + '</div>'
    : '<div class="hc-poster"' + (poster ? ' style="background-image:url(' + escapeAttr(poster) + ')"' : '') + '></div>';
  var y = calYearOf(f);
  return '<div class="movie-card-wrap home-card" data-id="' + escapeAttr(id) + '">'
    + media
    + '<div class="hc-title">' + escapeAttr(calTitleOf(f)) + '</div>'
    + (y ? '<div class="hc-year">' + escapeAttr(y) + '</div>' : '')
    + '</div>';
}
function openUpdateCalendar(){ switchPage('calendar'); }   // switchPage 末尾会调 renderUpdateCalendar
function closeUpdateCalendar(){ switchPage('home'); }
function renderUpdateCalendar(){
  var grid = document.getElementById('calGrid');
  if (!grid) return;
  grid.innerHTML = '<div class="cal-loading">加载中…</div>';
  var today = new Date();
  var today0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  var start = calAddDays(today0, -1);        // 昨天
  var end = calAddDays(today0, 5);           // 未来第 5 天
  var todayIso = calDateToIso(today0);
  listFilms().then(function(all){
    var byDate = {};
    (all || []).forEach(function(f){
      var air = calDataOf(f).tvAir;
      var date = air && air.next && air.next.date;
      if (!date) return;
      var dt = calIsoToDate(date);
      if (!dt) return;
      if (dt < start || dt > end) return;   // 只收昨天 ~ 未来 5 天
      (byDate[date] = byDate[date] || []).push(f);
    });
    var html = '';
    for (var i = 0; i < 7; i++){
      var day = calAddDays(start, i);
      var iso = calDateToIso(day);
      var films = byDate[iso] || [];
      if (!films.length) continue;          // 没有更新 → 标题、日期、分隔线整栏都不出现
      var isToday = (iso === todayIso);
      html += '<div class="cal-day' + (isToday ? ' cal-today' : '') + '">'
            + '<div class="cal-day-head"><span class="cal-wd">' + CAL_WD[day.getDay()] + '</span>'
            + '<span class="cal-md">' + (day.getMonth() + 1) + '/' + day.getDate() + '</span>'
            + (isToday ? '<span class="cal-today-tag">今天</span>' : '')
            + '</div>'
            + '<div class="home-strip cal-strip">' + films.map(calCardHtml).join('') + '</div>'
            + '</div>';
    }
    grid.innerHTML = html;
    // 点卡片进详情（与首页一致）
    grid.querySelectorAll('.movie-card-wrap').forEach(function(c){
      c.addEventListener('click', function(){
        var id = c.getAttribute('data-id');
        if (id) openFilmDetail(id);
      });
    });
  }).catch(function(){
    if (grid) grid.innerHTML = '<div class="cal-loading">读取失败</div>';
  });
}
function toggleLock(id){
  loadFilm(id).then(function(film){
    if (!film) return showToast('未找到影片', 'error');
    if (film.locked){
      film.locked = false;
      saveFilm(film).then(function(){
        renderOverview();
        showToast('已解锁', 'success');
      });
      return;
    }
    // 锁定前检查上限
    listFilms().then(function(all){
      var lockedCount = all.filter(function(f){ return f.locked; }).length;
      if (lockedCount >= LOCK_CAP){
        showToast('锁定数量已达上限', 'error');
        return;
      }
      film.locked = true;
      saveFilm(film).then(function(){
        renderOverview();
        showToast('已锁定', 'success');
      });
    });
  });
}
var buildNFOMovieXml = NfoCore.buildMovieXml;
var buildNFOTvXml = NfoCore.buildTvShowXml;
/* 按影片类型选 NFO 生成器：剧集（tmdbMediaType==='tv'）→ <tvshow>；其余 → <movie> */
/* v403：番号影片（有 dvdId/content_id）的数据可能带着脏的 tmdbMediaType:'tv'（识别/搜索期写入），
   导致 AV 传成 tvshow.nfo + 剧集格式 XML（MISM-403 实锤）。番号绝不是剧集，dvdId 一票否决。 */
function isTvFilmData(d){ return !!(d && d.tmdbMediaType === 'tv' && !(d.dvdId || d.content_id)); }
function buildFilmXml(d){ return isTvFilmData(d) ? buildNFOTvXml(d) : buildNFOMovieXml(d); }
/* Kodi 规范：剧集信息文件名固定 tvshow.nfo；电影沿用「影片名.nfo」 */
function nfoEntryName(d, base){ return isTvFilmData(d) ? 'tvshow.nfo' : ((base || 'movie') + '.nfo'); }
/* 首页/详情页「下载元数据」：直接把该影片已存的元数据导出为 NFO + 图片的 zip 并下载，不再跳转到 TMDB 搜索 */
function downloadMetadata(id){
  loadFilm(id).then(function(film){
    if (!film) return showToast('未找到影片', 'error');
    var d = film.data || {};
    // 字幕标记兜底：老记录漏标时用持久化磁力列表再判一次（NFO 标签与图片角标共用）
    if (!d.hasSubtitle && (d.javbusMagnets || []).some(isSubtitledMagnet)) d.hasSubtitle = true;
    var filename = sanitizeName(d.filename || d.title || film.title || film.id || 'movie');
    var zipFiles = [];
    zipFiles.push({ name: nfoEntryName(d, filename), data: new TextEncoder().encode(buildFilmXml(d)) });
    // 图片：仅处理已存为 data URL 的字符串；远程 URL 无法离线打包，跳过（与导出页行为一致）
    var bakeJobs = [];
    // poster / fanart：带字幕时先烘焙角标再入包；原 d.poster/d.fanart 不改变
    if (typeof d.poster === 'string'){
      var pj = Promise.resolve(d.poster);
      if (d.hasSubtitle) pj = pj.then(drawSubtitleBadge);
      bakeJobs.push(pj.then(function(u){ var b = dataUrlToBytesSync(u); if (b) zipFiles.push({ name: filename + '-poster.jpg', data: b }); }));
    }
    if (typeof d.fanart === 'string'){
      var fj = Promise.resolve(d.fanart);
      if (d.hasSubtitle) fj = fj.then(drawSubtitleBadge);
      bakeJobs.push(fj.then(function(u){ var b = dataUrlToBytesSync(u); if (b) zipFiles.push({ name: filename + '-fanart.jpg', data: b }); }));
    }
    if (typeof d.logo === 'string'){ var lb = dataUrlToBytesSync(d.logo); if (lb) zipFiles.push({ name: filename + '-clearlogo.png', data: lb }); }
    Promise.all(bakeJobs).then(function(){
      if (!zipFiles.length) return showToast('没有可导出的元数据', 'error');
      var zipBlob;
      try { zipBlob = new Blob([makeZip(zipFiles)], { type: 'application/zip' }); }
      catch (e) { return showToast('生成下载文件失败：' + ((e && e.message) || e), 'error'); }
      directDownload(zipBlob, filename + '.zip');
    });
  }).catch(function(){ showToast('读取影片失败', 'error'); });
}
var currentDetailTrailer = '';
// 从海报图采样平均色，压暗后写入 --dt-r/g/b，作为底部渐变/叠加层的海报色（保证文字可读又保留色相）。
// 失败时（CORS 污染、解码错误）静默回退到 CSS 默认黑色。bgEl 由调用方传入，避免重复查询 DOM。
function applyDetailTint(url, bgEl){
  if (!url || !bgEl) return;
  var img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = function(){
    try {
      var c = document.createElement('canvas'); c.width = 16; c.height = 16;
      var ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, 16, 16);
      var px = ctx.getImageData(0, 0, 16, 16).data;
      var r = 0, g = 0, b = 0, n = 0;
      for (var i = 0; i < px.length; i += 4){ r += px[i]; g += px[i+1]; b += px[i+2]; n++; }
      // 压暗到约 42%，保证底部剧情文字可读，同时保留海报色相
      r = Math.round(r / n * 0.42); g = Math.round(g / n * 0.42); b = Math.round(b / n * 0.42);
      bgEl.style.setProperty('--dt-r', r);
      bgEl.style.setProperty('--dt-g', g);
      bgEl.style.setProperty('--dt-b', b);
    } catch (e) { /* CORS 污染或解码失败：保持默认黑色渐变 */ }
  };
  img.onerror = function(){};
  img.src = url;
}
function updateTranslateRetryBtn(){
  var box = document.getElementById('detailTranslateRetry');
  if (!box) return;
  box.style.display = (currentDetailFilmId && state.translateFailedIds && state.translateFailedIds.has(currentDetailFilmId)) ? '' : 'none';
}
/* 翻译完成后动态刷新详情页简介：仅当详情页正显示该影片时，从最新记录重取 plot 更新 DOM
   （不重渲染整页，避免底图/滚动闪烁）。iOS 此前缺失该函数 → 翻译完成后详情页要重进才看到新简介。 */
function refreshDetailPlot(){
  if (!currentDetailFilmId) return;
  loadFilm(currentDetailFilmId).then(function(film){
    if (!film || film.id !== currentDetailFilmId) return;
    var d = film.data || {};
    var plotText = '[' + (d.title || film.id) + ']' + (d.plot ? ' ' + d.plot : '');
    var plotEl = document.getElementById('detailPlot');
    if (plotEl){
      plotEl.textContent = plotText;
      plotEl.onclick = openPlotSheet;
    }
    updateTranslateRetryBtn();
  }).catch(function(){});
}
/* ===== v449 详情页补简介 =====
   正在更新的剧集在添加时常常还没有 overview（TMDB 后来才补），老记录就一直空着。
   进详情页发现简介为空 → 静默重取一次（zh-CN 空再回落 en-US），拿到就写库并就地刷新简介，
   不用重进页面、也不用重新保存整部影片。同一条记录 6 小时内只试一次，避免每次进详情都打 TMDB。 */
var PLOT_REFETCH_GAP = 6 * 3600 * 1000;   // 重试间隔（毫秒）
var _plotRetryAt = {};                     // filmId → 上次尝试时间（仅本会话，兜住「库里还没写标记」的那次）
function maybeRefetchPlot(film){
  if (!film || !film.id) return;
  var d = film.data || {};
  if (String(d.plot || '').trim()) return;            // 已有简介：什么都不做
  if (!d.tmdbId) return;                               // 没有 TMDB id 无从补（老 AV / 手填记录）
  var now = Date.now();
  if (d.plotFetchAt && now - d.plotFetchAt < PLOT_REFETCH_GAP) return;
  if (_plotRetryAt[film.id] && now - _plotRetryAt[film.id] < PLOT_REFETCH_GAP) return;
  _plotRetryAt[film.id] = now;
  var path = (d.tmdbMediaType === 'tv' ? '/tv/' : '/movie/') + d.tmdbId;
  dsOpts().then(function(opts){
    return NfoCore.tmdbRequest(path, { language: 'zh-CN' }, opts).then(function(zh){
      var ov = String((zh && zh.overview) || '').trim();
      if (ov) return ov;
      // 中文条目还没有简介（新剧最常见）→ 回落英文原文，有就先存上
      return NfoCore.tmdbRequest(path, { language: 'en-US' }, opts)
        .then(function(en){ return String((en && en.overview) || '').trim(); })
        .catch(function(){ return ''; });
    });
  }).then(function(ov){
    // 重新读一遍再写：避免覆盖用户在此期间对海报/季集等做的其它改动
    return loadFilm(film.id).then(function(fresh){
      if (!fresh || !fresh.data) return '';
      fresh.data.plotFetchAt = Date.now();              // 无论有没有拿到都记一笔，免得反复打接口
      if (ov && !String(fresh.data.plot || '').trim()) fresh.data.plot = ov;
      return saveFilm(fresh).then(function(){ return ov; });
    });
  }).then(function(ov){
    if (!ov) return;
    if (currentDetailFilmId !== film.id) return;        // 已经切到别的影片了：只存库，不动界面
    refreshDetailPlot();
    if (currentDetailFilm) currentDetailFilm.data.plot = ov;
    // 简介弹窗正开着、且当时是「暂无简介」→ 就地补上正文
    var modal = document.getElementById('plotModal');
    if (modal && modal.classList.contains('on') && !document.getElementById('plotSheetText')) openPlotSheet();
    showToast('已补全简介', 'success');
  }).catch(function(){});
}
function retryTranslate(){
  if (!currentDetailFilmId) return;
  if (state.translateFailedIds) state.translateFailedIds.delete(currentDetailFilmId);
  updateTranslateRetryBtn();
  startFilmTranslation(currentDetailFilmId);
}
/* ===== v439 剧情全文弹窗 =====
   详情页简介默认压到 3 行（CSS line-clamp），点一下弹居中卡片看全文。
   卡片里三个动作：复制 / 翻译 / 关闭 —— 外部不再「点一下就复制」，原来的交互太容易误触。
   翻译按钮只在简介「不是中文」时出现（NfoCore.isChineseText 判定，日/英/韩/俄等都会出现）；
   调用与自动翻译同一条链路：自填 AI 配置直连，否则高级档走 Worker /translate。
   译文只缓存在本会话（plotTrCache），不改写影片数据 —— 弹窗里看是「阅读辅助」，不该悄悄改库。 */
var plotSheetSrc = '';        // 当前弹窗的原文（复制/翻译都以它为准，防止拿译文再翻一次）
var plotTrCache = {};         // { filmId: 译文 }
var plotTrBusy = false;

function openPlotSheet(){
  if (!currentDetailFilmId) return;
  loadFilm(currentDetailFilmId).then(function(film){
    if (!film) return;
    var d = film.data || {};
    var plot = String(d.plot || '').trim();
    var head = (d.title || film.id || '');
    var yr = String(d.premiered || d.year || '').slice(0, 4);
    if (yr) head += '（' + yr + '）';
    plotSheetSrc = plot;
    var html = '<div class="ep-title">' + escapeHtml(head) + '</div>';
    if (plot){
      html += '<div class="ep-plot" id="plotSheetText">' + escapeHtml(plot) + '</div>';
    } else {
      html += '<div class="ep-empty">暂无简介</div>';
    }
    // 非中文且有正文才给翻译按钮（中文片翻成中文没意义）
    var canTr = !!plot && !NfoCore.isChineseText(plot);
    html += '<div class="ep-acts">'
      + '<button type="button" class="ep-btn ghost" onclick="copyPlotSheet()"' + (plot ? '' : ' disabled') + '>复制</button>'
      + (canTr ? '<button type="button" class="ep-btn primary" id="plotTrBtn" onclick="translatePlotSheet()">翻译</button>' : '')
      + '<button type="button" class="ep-btn ghost" onclick="closePlotSheet()">关闭</button>'
      + '</div>';
    var body = document.getElementById('plotSheetBody');
    if (body) body.innerHTML = html;
    var hit = film.id ? plotTrCache[film.id] : '';
    if (hit) paintPlotTranslated(hit);
    var mask = document.getElementById('plotMask'), modal = document.getElementById('plotModal');
    if (mask) mask.classList.add('on');
    if (modal) modal.classList.add('on');
  }).catch(function(){});
}
function closePlotSheet(){
  var mask = document.getElementById('plotMask'), modal = document.getElementById('plotModal');
  if (mask) mask.classList.remove('on');
  if (modal) modal.classList.remove('on');
}
function copyPlotSheet(){
  var el = document.getElementById('plotSheetText');
  var text = (el ? el.textContent : plotSheetSrc) || '';
  if (!String(text).trim()){ showToast('没有可复制的简介', 'info'); return; }
  copyText(text, '简介');
}
function paintPlotTranslated(tr){
  var el = document.getElementById('plotSheetText');
  if (el) el.textContent = tr;
  var btn = document.getElementById('plotTrBtn');
  if (btn){
    btn.disabled = true;
    btn.textContent = '已翻译';
    btn.classList.remove('primary');
    btn.classList.add('ghost');
  }
}
function translatePlotSheet(){
  if (plotTrBusy) return;
  if (!String(plotSheetSrc || '').trim()) return;
  var btn = document.getElementById('plotTrBtn');
  var ownCfg = { baseUrl: state.translateBaseUrl, apiKey: state.translateApiKey, model: state.translateModel };
  if (!translateConfigReady() && (state.tier || '') !== 'full'){
    showToast('翻译需高级档，或在「设置 → 应用配置」填 AI 接口', 'error');
    return;
  }
  var uid = currentDetailFilmId;
  plotTrBusy = true;
  if (btn){ btn.disabled = true; btn.textContent = '翻译中…'; }
  function fail(e){
    plotTrBusy = false;
    if (btn){ btn.disabled = false; btn.textContent = '翻译'; }
    showToast('翻译失败：' + ((e && e.message) || '请求失败'), 'error');
  }
  getActivationCode().then(function(code){
    var reqOpts = { ownCfg: ownCfg, workerBase: state.magnetWorker || DEFAULT_WORKER, code: code || '' };
    NfoCore.translateRequest('', plotSheetSrc, reqOpts).then(function(res){
      var out = (res && typeof res.summary === 'string') ? res.summary : '';
      if (!String(out).trim()) throw new Error('返回为空');
      plotTrBusy = false;
      if (uid) plotTrCache[uid] = out;
      if (document.getElementById('plotSheetText')) paintPlotTranslated(out);
    }).catch(fail);
  }).catch(fail);
}
/* ===== 剧集「选集」：每季每集简介（v404；v405 改横向滑动卡片） =====
   数据源 TMDB：首次 /tv/{id} 取季列表，之后 /tv/{id}/season/{n} 取该季每集简介。
   结果写回影片数据（d.tvSeasonMeta / d.tvSeasons），下次打开秒出、断网也能看。
   请求策略：进详情页只拉「当前季」一次，不预拉全部季；切季再拉一次。
   中文简介大面积缺失（TMDB 中文条目常见）时才补一次英文，逐集只补空的那几条并标「原文」。
   v405 交互：卡片横向左右滑动（每张 75% 屏宽、固定高：标题 1 行 + 简介 4 行），
   点卡片居中弹窗看全文；超 10 集在卡片下方出快速定位组（1～10 / 11～20…），点击滚到该组首集。 */
var dsSelSeason = {};       // { filmId: season } 当前正在看的季（进详情页即重置，不跨会话记忆）
var dsRenderSeq = 0;        // 请求串台防护（切影片/切季/重试都会 +1）

function dsPad2(n){ n = Number(n) || 0; return (n < 10 ? '0' : '') + n; }
function dsCode(n, ep){ return 'S' + dsPad2(n) + 'E' + dsPad2(ep); }
function dsHasSeasons(d){ return isTvFilmData(d) && !!d.tmdbId; }
function dsOpts(){
  return Promise.all([getTMDBKey(), getActivationCode()]).then(function(r){
    return { ownKey: r[0] || '', workerBase: state.magnetWorker || DEFAULT_WORKER, code: r[1] || '' };
  });
}
function dsNormEps(raw){
  return ((raw && raw.episodes) || []).filter(function(e){ return e && e.episode_number; }).map(function(e){
    return {
      ep: e.episode_number,
      name: (e.name || '').trim(),
      overview: (e.overview || '').trim(),
      still: e.still_path || '',
      air: e.air_date || '',
      runtime: Number(e.runtime) || 0,
      vote: Number(e.vote_average) || 0,
      en: false
    };
  }).sort(function(a, b){ return a.ep - b.ep; });
}
function dsPack(raw, eps, hasEn){
  return { n: (raw && raw.season_number), name: (raw && raw.name) || '', episodes: eps, en: !!hasEn, at: Date.now() };
}
/* ===== v498 播出信息：连载中的剧集在选集标题右侧标「每周X更新，下次更新为…」 =====
   数据来自 /tv/{id} 的 next_episode_to_air / last_episode_to_air / status，
   这个响应本来就是拉季列表时顺手回来的，不发额外请求。
   只认 status === 'Returning Series' 且确实有下一集；已完结 / 停播 / 待续一律不显示。 */
var DS_AIR_TTL = 12 * 3600 * 1000;   // 播出信息 12 小时过期：这集播完 next 就换下集了
/* 日期 → 天序号。故意用 Date.UTC：air_date 本身就是「当地日期」，
   如果拿本地时区再解一次，西半球会整体退一天，周几就错了。 */
function tvDayNum(ymd){
  var m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : NaN;
}
function tvWeeklyLabel(d){
  var a = d && d.tvAir;
  if (!a || !a.next || !a.next.date) return '';
  if (a.status !== 'Returning Series') return '';
  if (a.isAnime !== true) return '';          // 只标动画剧集；想让所有连载剧都显示，删掉这一行
  var n = tvDayNum(a.next.date);
  if (isNaN(n)) return '';
  /* 隔周更 / 一次放全季：与上一集不是正好 7 天就别谎称「每周」 */
  if (a.last && a.last.date){
    var gap = n - tvDayNum(a.last.date);
    if (isNaN(gap) || Math.round(gap) !== 7) return '';
  }
  var wd = new Date(n * 86400000).getUTCDay();          // 0 = 周日
  var md = a.next.date.match(/^\d{4}-(\d{2})-(\d{2})$/);
  var when = md ? ((+md[1]) + '月' + (+md[2]) + '日') : '';
  return '每周' + '日一二三四五六'.charAt(wd) + '更新' + (when ? ('，下次更新为' + when) : '');
}
function dsAirFresh(d){ return !!(d && d.tvAir && (Date.now() - d.tvAir.at < DS_AIR_TTL)); }
/* v499：新集联动 —— 缓存的集列表是不是已经落后于 TMDB 的「最新已播」。
   两种情况算落后：
   ① last_episode_to_air 属于这一季、集号比缓存里最大集还大（最准，TMDB 播完就更新）；
   ② 下一集的日期已经到了（该播了）但缓存里没这集 —— 兜底，防 TMDB 的 last 字段更新滞后。
   任一命中就在打开详情页时强制重拉这一季，新集的简介也就跟着进来了。 */
function tvTodayYmd(){
  var dt = new Date(), m = dt.getMonth() + 1, d = dt.getDate();
  return dt.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
}
function dsDatePassed(ymd){
  var n = tvDayNum(ymd), t = tvDayNum(tvTodayYmd());
  return !isNaN(n) && !isNaN(t) && n <= t;
}
function dsNeedRefreshSeason(d, n){
  var pack = (d && d.tvSeasons) ? d.tvSeasons[String(n)] : null;
  if (!pack || !pack.episodes || !pack.episodes.length) return false;   // 没缓存本来就会去拉
  var a = d && d.tvAir;
  if (!a) return false;
  var maxEp = 0;
  pack.episodes.forEach(function(e){ if (Number(e.ep) > maxEp) maxEp = Number(e.ep); });
  var last = a.last, next = a.next;
  if (last && Number(last.s) === Number(n) && Number(last.e) > maxEp) return true;
  if (next && Number(next.s) === Number(n) && Number(next.e) > maxEp && dsDatePassed(next.date)) return true;
  return false;
}
/* 季列表：只请求一次；播出信息 12 小时刷一次（顺带更新季列表，新季不会漏） */
function dsEnsureMeta(film){
  var d = (film && film.data) || {};
  var hasMeta = !!(d.tvSeasonMeta && d.tvSeasonMeta.length);
  if (hasMeta && dsAirFresh(d)) return Promise.resolve(d.tvSeasonMeta);
  return dsOpts().then(function(opts){
    return NfoCore.tmdbRequest('/tv/' + d.tmdbId, { language: 'zh-CN' }, opts);
  }).then(function(tv){
    var arr = ((tv && tv.seasons) || []).filter(function(s){ return s && typeof s.season_number === 'number'; })
      .map(function(s){
        return {
          n: s.season_number,
          name: (s.name || '').trim() || (s.season_number ? ('第 ' + s.season_number + ' 季') : '特别篇'),
          count: Number(s.episode_count) || 0
        };
      }).sort(function(a, b){ return a.n - b.n; });
    /* 同一次响应里就有播出信息，顺手存下来（零额外请求） */
    var nxt = tv && tv.next_episode_to_air;
    var lst = tv && tv.last_episode_to_air;
    d.tvAir = {
      status: (tv && tv.status) || '',
      isAnime: ((tv && tv.genres) || []).some(function(g){ return Number(g && g.id) === 16; }),
      next: nxt ? { date: nxt.air_date || '', s: Number(nxt.season_number) || 0, e: Number(nxt.episode_number) || 0 } : null,
      last: lst ? { date: lst.air_date || '', s: Number(lst.season_number) || 0, e: Number(lst.episode_number) || 0 } : null,
      at: Date.now()
    };
    if (!arr.length){
      if (hasMeta) return saveFilm(film).then(function(){ return d.tvSeasonMeta; }, function(){ return d.tvSeasonMeta; });
      throw new Error('没有季信息');
    }
    d.tvSeasonMeta = arr;
    return saveFilm(film).then(function(){ return arr; }, function(){ return arr; });
  });
}
/* 某一季的每集简介：缓存优先，缺了才请求；force=true 时忽略缓存重拉（新集播出后用） */
function dsLoadSeason(film, n, force){
  var d = (film && film.data) || {};
  d.tvSeasons = d.tvSeasons || {};
  var hit = d.tvSeasons[String(n)];
  /* v499：force = 已播了新集，缓存不可信，直接重拉这一季 */
  if (!force && hit && hit.episodes && hit.episodes.length) return Promise.resolve(hit);
  return dsOpts().then(function(opts){
    function get(lang){
      return NfoCore.tmdbRequest('/tv/' + d.tmdbId + '/season/' + n, { language: lang }, opts);
    }
    return get('zh-CN').then(function(zh){
      var eps = dsNormEps(zh);
      var empty = eps.filter(function(e){ return !e.overview; }).length;
      /* 一半以上没简介才补英文：正常中文条目不该白花这一次请求 */
      if (!eps.length || empty < Math.ceil(eps.length / 2)) return dsPack(zh, eps, false);
      return get('en-US').then(function(en){
        var byEp = {};
        dsNormEps(en).forEach(function(e){ byEp[e.ep] = e; });
        eps.forEach(function(e){
          var enEp = byEp[e.ep];
          if (!e.overview && enEp && enEp.overview){ e.overview = enEp.overview; e.en = true; }
        });
        return dsPack(zh, eps, true);
      }).catch(function(){ return dsPack(zh, eps, false); });
    });
  }).then(function(pack){
    d.tvSeasons[String(n)] = pack;
    return saveFilm(film).then(function(){ return pack; }, function(){ return pack; });
  });
}
/* 默认季：v414 起每次进详情页都刷新定位——直接取最新一季（季号最大的非特别篇），不记忆上次选择；兜底第一个非特别篇 */
function dsStartSeason(film){
  var meta = ((film && film.data) || {}).tvSeasonMeta || [];
  var latest = null;
  for (var j = 0; j < meta.length; j++){
    if (meta[j].n !== 0 && (latest === null || meta[j].n > latest)) latest = meta[j].n;
  }
  if (latest !== null) return latest;
  return meta.length ? meta[0].n : 1;
}
function dsSkeletonRowsHtml(){
  var r = '';
  for (var i = 0; i < 2; i++){
    r += '<div class="ds-skel-card"><div class="ds-skel w60" style="height:14px;"></div>'
      + '<div class="ds-skel w90"></div><div class="ds-skel w90"></div><div class="ds-skel w60"></div><div class="ds-skel w60" style="width:40%;margin-bottom:0;"></div></div>';
  }
  return '<div class="ds-list">' + r + '</div>';
}
function dsEpRowHtml(n, e, isLast){
  var plot = e.overview
    ? '<div class="ds-plot">' + (e.en ? '<span class="ds-lang">原文</span>' : '') + escapeHtml(e.overview) + '</div>'
    : '<div class="ds-plot"></div>';   /* 空简介也占位 4 行，卡片等高 */
  return '<div class="ds-ep' + (isLast ? ' ds-ep-last' : '') + '" data-ep="' + e.ep + '" onclick="openEpSheet(' + n + ',' + e.ep + ')">'
    + '<div class="ds-name"><span class="ds-code">' + dsCode(n, e.ep) + '</span>'
    + escapeHtml(e.name || ('第 ' + e.ep + ' 集')) + '</div>' + plot + '</div>';
}
/* 快速定位组：每 10 集一组「1～10 / 11～20…」，末组不满 10 按实际集数（12 集 → 1～10 / 11～12） */
function dsJumpGroupsHtml(n, total){
  if (total <= 10) return '';
  var html = '<div class="ds-jumps">';
  for (var s = 1; s <= total; s += 10){
    var end = Math.min(s + 9, total);
    html += '<button type="button" class="ds-jump" data-jump="' + s + '" onclick="dsJumpTo(' + n + ',' + s + ')">'
      + s + '～' + end + '</button>';
  }
  return html + '</div>';
}
function dsPaintEps(box, film, head, n, pack){
  var eps = (pack && pack.episodes) || [];
  var html = head + '<div class="ds-list">';
  for (var i = 0; i < eps.length; i++){
    html += dsEpRowHtml(n, eps[i], i === eps.length - 1);
  }
  html += '</div>' + dsJumpGroupsHtml(n, eps.length);
  box.innerHTML = html;
  dsBindScroll(box);
  dsScrollTick(box);   /* v412：一进来默认高亮第一组（当前可见卡=首卡） */
}
/* v498：选集标题右侧那一段 —— 「每周X更新，下次更新为…」放切季胶囊左边；
   单季没有胶囊时，靠 .ds-head 的 space-between 自动贴到最右。 */
function dsHeadRightHtml(d, pillHtml){
  var label = tvWeeklyLabel(d);
  if (!label && !pillHtml) return '';
  return '<div class="ds-head-right">'
    + (label ? '<span class="ds-air">' + escapeHtml(label) + '</span>' : '')
    + (pillHtml || '')
    + '</div>';
}
/* 播出信息过期后后台刷新完，只改那一行小字，不重绘选集（否则滚动位置会丢）。
   原来没标签、刷新后变成连载中的情况，这里负责把标签补建出来。 */
function dsSyncAirLabel(film){
  var box = document.getElementById('detailSeasons');
  var head = box && box.querySelector('.ds-head');
  if (!head) return;
  var label = tvWeeklyLabel((film && film.data) || {});
  var el = box.querySelector('.ds-air');
  if (!el){
    if (!label) return;
    var right = head.querySelector('.ds-head-right');
    if (!right){
      right = document.createElement('div');
      right.className = 'ds-head-right';
      head.appendChild(right);
    }
    el = document.createElement('span');
    el.className = 'ds-air';
    right.insertBefore(el, right.firstChild);   // 始终排在切季胶囊左边
  }
  el.textContent = label;
  el.style.display = label ? '' : 'none';
}
function dsPaintSeason(box, film, n, seq){
  if (!box) return;
  var d = film.data || {};
  var meta = d.tvSeasonMeta || [];
  var info = null;
  meta.forEach(function(m){ if (m.n === n) info = m; });
  dsSelSeason[film.id] = n;
  var multi = meta.length > 1;
  var head = '<div class="ds-head"><div class="ds-title">选集'
    + (multi ? '' : ((info && info.count) ? '<span class="ds-count"> · ' + info.count + ' 集</span>' : ''))
    + '</div>'
    + dsHeadRightHtml(d, multi ? dsSeasonPillHtml(meta, n) : '')
    + '</div>';
  var cache = (d.tvSeasons || {})[String(n)];
  if (!cache || !cache.episodes || !cache.episodes.length){
    box.innerHTML = head + dsSkeletonRowsHtml();
    dsLoadSeason(film, n).then(function(pack){
      if (seq !== dsRenderSeq || dsSelSeason[film.id] !== n) return;
      dsPaintEps(box, film, head, n, pack);
    }).catch(function(){
      if (seq !== dsRenderSeq || dsSelSeason[film.id] !== n) return;
      box.innerHTML = head + '<button type="button" class="ds-retry" onclick="dsRetrySeason(' + n + ')">本季简介加载失败，点击重试</button>';
    });
    return;
  }
  dsPaintEps(box, film, head, n, cache);
}
function renderDetailSeasons(film){
  var box = document.getElementById('detailSeasons');
  if (!box) return;
  var d = (film && film.data) || {};
  if (!dsHasSeasons(d)){ box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = '';
  delete dsSelSeason[film.id];   /* v414：每次进详情页刷新定位记录，默认回到最新一季 */
  var seq = ++dsRenderSeq;
  if (d.tvSeasonMeta && d.tvSeasonMeta.length){
    /* 先按缓存把选集画出来（零等待），播出信息过期了再后台补一次。
       回来只改那行小字 —— 不重绘选集、不丢滚动位置。
       v499：如果这时发现已经播了新集（缓存落后），再把这一季强制重拉一次，补齐新集简介。 */
    var n0 = dsStartSeason(film);
    dsPaintSeason(box, film, n0, seq);
    if (!dsAirFresh(d) || dsNeedRefreshSeason(d, n0)){
      dsEnsureMeta(film).then(function(){
        if (seq !== dsRenderSeq) return;
        dsSyncAirLabel(film);
        var n = dsSelSeason[film.id] || n0;
        if (!dsNeedRefreshSeason(d, n)) return;
        return dsLoadSeason(film, n, true).then(function(){
          if (seq !== dsRenderSeq) return;
          dsPaintSeason(box, film, n, seq);
        });
      }).catch(function(){});
    }
    return;
  }
  box.innerHTML = '<div class="ds-head"><div class="ds-title">选集</div></div>' + dsSkeletonRowsHtml();
  dsEnsureMeta(film).then(function(){
    if (seq !== dsRenderSeq) return;
    dsPaintSeason(box, film, dsStartSeason(film), seq);
  }).catch(function(){
    if (seq !== dsRenderSeq) return;
    box.innerHTML = '<div class="ds-head"><div class="ds-title">选集</div></div>'
      + '<button type="button" class="ds-retry" onclick="renderDetailSeasons(currentDetailFilm)">选集加载失败，点击重试</button>';
  });
}
/* 快速定位：只滚卡片带本身（不用 scrollIntoView——它会把祖先容器一起滚，导致整页内容左移），
   对齐到与首卡相同的左侧位置（scroll-padding-left 20px）并高亮该组 */
function dsJumpTo(n, ep){
  var box = document.getElementById('detailSeasons');
  if (!box) return;
  var list = box.querySelector('.ds-list');
  var card = list && list.querySelector('.ds-ep[data-ep="' + ep + '"]');
  if (list && card){
    var delta = card.getBoundingClientRect().left - list.getBoundingClientRect().left;
    list.scrollTo({ left: list.scrollLeft + delta - 20, behavior: 'smooth' });   /* 20 = .ds-list padding-left/scroll-padding-left */
  }
  dsMarkJump(box, ep);
}
/* 高亮「集数落在哪一组」的定位按钮 */
function dsMarkJump(box, ep){
  var jumps = box.querySelectorAll('.ds-jump');
  for (var j = 0; j < jumps.length; j++){
    var s = Number(jumps[j].getAttribute('data-jump'));
    var on = ep >= s && ep < s + 10;
    jumps[j].classList[on ? 'add' : 'remove']('on');
  }
}
/* v406 滚动跟随：卡片带滚停后，按当前可见卡（滚动位置压住的那张）所属组切换高亮 */
function dsScrollTick(box){
  var list = box.querySelector('.ds-list');
  if (!list) return;
  var cards = list.querySelectorAll('.ds-ep[data-ep]');
  if (!cards.length) return;
  var target = cards[0];
  for (var i = 0; i < cards.length; i++){
    /* offsetLeft 基准取首卡差值（offsetParent 不一定是 list，相对比较才可靠） */
    if (cards[i].offsetLeft - cards[0].offsetLeft <= list.scrollLeft + 8) target = cards[i];
    else break;
  }
  dsMarkJump(box, Number(target.getAttribute('data-ep')));
}
function dsBindScroll(box){
  var list = box.querySelector('.ds-list');
  if (!list) return;
  var tid = 0;
  list.onscroll = function(){
    if (tid) clearTimeout(tid);
    tid = setTimeout(function(){ tid = 0; dsScrollTick(box); }, 120);
  };
}
function dsRetrySeason(n){
  var film = currentDetailFilm; if (!film) return;
  var d = film.data || {};
  if (d.tvSeasons) delete d.tvSeasons[String(n)];
  dsRenderSeq++;
  dsPaintSeason(document.getElementById('detailSeasons'), film, n, dsRenderSeq);
}
/* 季切换（v409 改 iOS 原生滚轮）：透明 select 覆盖在胶囊上，点胶囊弹系统选择器。
   与设置页 select-row 同一模式（真·iOS 滚轮，无需自绘弹层）；单季或不含特别篇时不显示。 */
function dsSeasonPillHtml(meta, n){
  var info = null;
  meta.forEach(function(m){ if (m.n === n) info = m; });
  var opts = '';
  meta.forEach(function(m){
    opts += '<option value="' + m.n + '"' + (m.n === n ? ' selected' : '') + '>'
      + escapeHtml(m.name + (m.count ? ('（' + m.count + ' 集）') : '')) + '</option>';
  });
  return '<span class="ds-pill-wrap"><span class="ds-pill">'
    + escapeHtml(info ? info.name : ('第 ' + n + ' 季'))
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>'
    + '<select class="ds-season-overlay" onchange="dsSeasonChanged(this)">' + opts + '</select></span>';
}
function dsSeasonChanged(sel){
  var n = Number(sel.value);
  if (typeof n !== 'number' || isNaN(n)) return;
  dsPickSeason(n);
}
function dsPickSeason(n){
  var film = currentDetailFilm; if (!film) return;
  dsSelSeason[film.id] = n;
  dsRenderSeq++;
  dsPaintSeason(document.getElementById('detailSeasons'), film, n, dsRenderSeq);
}
/* 单集简介弹层：剧照 + 集名 + 日期/时长/评分 + 全文 + 复制 */
var epSheetKey = '';   // 当前弹窗对应的「影片:季:集」——补简介回来时据此判断要不要重画
function openEpSheet(n, ep){
  var film = currentDetailFilm; if (!film) return;
  var pack = ((film.data || {}).tvSeasons || {})[String(n)];
  if (!pack) return;
  var e = null;
  (pack.episodes || []).forEach(function(x){ if (x.ep === ep) e = x; });
  if (!e) return;
  var title = dsCode(n, ep) + ' · ' + (e.name || ('第 ' + ep + ' 集'));
  var meta = [];
  if (e.air) meta.push(e.air);
  if (e.runtime > 0) meta.push(e.runtime + ' 分钟');
  if (e.vote > 0) meta.push((Math.round(e.vote * 10) / 10) + ' 分');
  var html = '';
  html += '<div class="ep-title">' + escapeHtml(title) + '</div>';
  if (meta.length) html += '<div class="ep-meta">' + escapeHtml(meta.join(' ｜ ')) + '</div>';
  if (e.overview){
    html += '<div class="ep-plot">' + (e.en ? '<span class="ep-lang">原文</span>' : '') + escapeHtml(e.overview) + '</div>';
  } else {
    /* v451：简介为空就直接说没有——补取在后台静默进行，查到后自己补上，不做「正在获取」这种占位提示 */
    html += '<div class="ep-empty">本集暂无简介</div>';
  }
  html += '<div class="ep-acts">'
    + '<button type="button" class="ep-btn ghost" onclick="dsCloseEp()">关闭</button>'
    + '</div>';
  document.getElementById('epSheetBody').innerHTML = html;
  /* v405：居中弹窗（不再是底部 sheet） */
  var mask = document.getElementById('epMask'), modal = document.getElementById('epModal');
  if (mask) mask.classList.add('on');
  if (modal) modal.classList.add('on');
  epSheetKey = film.id + ':' + n + ':' + ep;
  maybeRefetchEpPlot(film, n, ep);   // v450：本集简介为空 → 点开时补取一次
}
function dsCloseEp(){
  var mask = document.getElementById('epMask'), modal = document.getElementById('epModal');
  if (mask) mask.classList.remove('on');
  if (modal) modal.classList.remove('on');
  epSheetKey = '';
}

/* ===== v450 某一集简介为空时补取 =====
   正在更新的剧集，最新几集常常还没有 overview（TMDB 过几天才补），选集卡片就一直是空的。
   点开某一集的卡片时，只针对这一集发一次 /tv/<id>/season/<n>/episode/<ep>：
   zh-CN 没有简介再回落 en-US；拿到就写进影片的季缓存、原地补上卡片与弹窗，不用重进页面。
   v451：全程静默——弹窗直接显示「本集暂无简介」，查到后自己补上，不弹提示。
   同一集 6 小时内只试一次，避免反复打 TMDB。 */
var EP_PLOT_GAP = 6 * 3600 * 1000;
var _epPlotBusy = {};
function maybeRefetchEpPlot(film, n, ep){
  if (!film || !film.id) return;
  var d = film.data || {};
  if (d.tmdbMediaType !== 'tv' || !d.tmdbId) return;      // 只有剧集能补单集
  var pack = (d.tvSeasons || {})[String(n)];
  var target = null;
  ((pack && pack.episodes) || []).forEach(function(x){ if (x.ep === ep) target = x; });
  if (!target) return;
  if (String(target.overview || '').trim()) return;        // 已有简介：什么都不做
  var now = Date.now();
  if (target.plotFetchAt && now - target.plotFetchAt < EP_PLOT_GAP) return;
  var key = film.id + ':' + n + ':' + ep;
  if (_epPlotBusy[key]) return;
  _epPlotBusy[key] = true;
  var path = '/tv/' + d.tmdbId + '/season/' + n + '/episode/' + ep;
  dsOpts().then(function(opts){
    return NfoCore.tmdbRequest(path, { language: 'zh-CN' }, opts).then(function(zh){
      var ov = String((zh && zh.overview) || '').trim();
      if (ov) return { ov: ov, en: false };
      return NfoCore.tmdbRequest(path, { language: 'en-US' }, opts).then(function(en){
        return { ov: String((en && en.overview) || '').trim(), en: true };
      }).catch(function(){ return { ov: '', en: false }; });
    });
  }).then(function(res){
    delete _epPlotBusy[key];
    var got = !!res.ov;
    target.plotFetchAt = Date.now();                       // 无论有没有拿到都记一笔，6 小时内不再试
    if (got){ target.overview = res.ov; target.en = !!res.en; }
    if (currentDetailFilmId === film.id){
      if (got){
        patchEpCard(film, n, ep, target);                    // 卡片就地上字，不重排列表、滚动不跳
        /* v451：静默补全——不弹提示；只有真的拿到简介、且弹窗仍停在这一集时才重画，
           没拿到就保持「本集暂无简介」原样，不重画（避免无谓闪烁、丢滚动位置） */
        var modal = document.getElementById('epModal');
        if (epSheetKey === key && modal && modal.classList.contains('on')) openEpSheet(n, ep);
      }
    }
    // 写库：重新读一遍再改，避免覆盖这期间其它改动
    return loadFilm(film.id).then(function(fresh){
      if (!fresh || !fresh.data) return;
      var p2 = (fresh.data.tvSeasons || {})[String(n)];
      var t2 = null;
      ((p2 && p2.episodes) || []).forEach(function(x){ if (x.ep === ep) t2 = x; });
      if (!t2) return;
      t2.plotFetchAt = Date.now();
      if (got && !String(t2.overview || '').trim()){ t2.overview = res.ov; t2.en = !!res.en; }
      return saveFilm(fresh);
    });
  }).catch(function(){ delete _epPlotBusy[key]; });
}
/* 只改那张卡片里的简介，不动整个列表（dsPaintEps 重排会丢滚动位置） */
function patchEpCard(film, n, ep, e){
  if (!film || !e || !e.overview) return;
  if (dsSelSeason[film.id] !== n) return;                  // 已切到别的季：别把上一季的简介写进同名集号
  var box = document.getElementById('detailSeasons');
  if (!box) return;
  var card = box.querySelector('.ds-ep[data-ep="' + ep + '"]');
  if (!card) return;
  var plotEl = card.querySelector('.ds-plot');
  if (!plotEl) return;
  plotEl.innerHTML = (e.en ? '<span class="ds-lang">原文</span>' : '') + escapeHtml(e.overview);
}


/* ===== v438 多平台评分行（仅高级档）=====
   位置：详情页「类型」那一行下面。数据来自自建 Worker /scores：
   IMDb（Cinemeta）+ 烂番茄番茄度 + 爆米花 + Metacritic。
   番号影片 / 无 tmdbId / 非高级档 → 整行不出现（不占位、不显示空行）。
   客户端按 tmdbId 缓存 30 天：评分一个月内几乎不变，没必要每次进详情都打网络。 */
var DETAIL_RATINGS_TTL = 30 * 24 * 3600 * 1000;
var _detailRatingsSeq = 0;
// 剧集判定：与自动化建档同一套规则（番号一票否决 → 影片自身标类型 → 搜索框状态兜底）
function detailIsTv(d){
  d = d || {};
  var dvdId = (d.dvdId || d.content_id || '').toString().trim();
  if (dvdId) return false;
  if (d.tmdbMediaType === 'tv' || d.media_type === 'tv') return true;
  if (d.tmdbMediaType === 'movie' || d.media_type === 'movie') return false;
  return state.tmdbMediaType === 'tv';
}
function detailRatingsHtml(data){
  data = data || {};
  var items = [];
  // 只有「图标 + 分数」：IMDb 与 MC 的图标是纯 CSS 画的小色块，🍅/🍿 用 emoji
  if (data.imdb && data.imdb.rating != null){
    items.push('<span class="dr-item"><i class="dr-imdb-ico">IMDb</i><b>' + Number(data.imdb.rating).toFixed(1) + '</b></span>');
  }
  var rt = data.rottenTomatoes || {};
  if (rt.critics && rt.critics.score != null){
    items.push('<span class="dr-item"><i>🍅</i><b>' + rt.critics.score + '%</b></span>');
  }
  if (rt.audience && rt.audience.score != null){
    items.push('<span class="dr-item"><i>🍿</i><b>' + rt.audience.score + '%</b></span>');
  }
  if (data.metacritic && data.metacritic.critics && data.metacritic.critics.score != null){
    items.push('<span class="dr-item"><i class="dr-mc-ico">MC</i><b>' + data.metacritic.critics.score + '</b></span>');
  }
  return items.join('');
}
function renderDetailRatings(d){
  var box = document.getElementById('detailRatings');
  if (!box) return;
  box.innerHTML = '';
  box.style.display = 'none';
  if ((state.tier || '') !== 'full') return;
  d = d || {};
  if ((d.dvdId || d.content_id || '').toString().trim()) return;   // 番号片没有 IMDb，直接不占行
  var tmdbId = (d.tmdbId || '').toString().trim();
  if (!/^\d+$/.test(tmdbId)) tmdbId = '';
  var type = detailIsTv(d) ? 'tv' : 'movie';
  var rawTitle = (d.originaltitle || d.title || '').toString().trim();
  var year = (d.year || (d.premiered || '').slice(0, 4) || '').toString().trim();
  // 老影片常常没存 tmdbId：只要还有片名，就照样去补一次（Worker 会用片名反查 TMDB）
  if (!tmdbId && !rawTitle) return;
  // 缓存键带上影片 id + 识别目标，换识别目标后不会拿旧片的分
  var key = 'detailRatings:v2:' + (currentDetailFilmId || '-') + ':' + (tmdbId || (rawTitle + '|' + year));
  var seq = ++_detailRatingsSeq;
  function paint(data){
    if (seq !== _detailRatingsSeq) return;   // 期间换片/关页 → 丢弃过期结果
    var html = detailRatingsHtml(data);
    box.innerHTML = html;
    box.style.display = html ? '' : 'none';
  }
  idbGet('kv', key).then(function(v){
    if (v && v.data && (Date.now() - (v.ts || 0)) < DETAIL_RATINGS_TTL){ paint(v.data); return true; }
    return false;
  }).catch(function(){ return false; }).then(function(hit){
    if (hit) return;
    var w = state.magnetWorker || DEFAULT_WORKER;
    if (!w) return;
    var url = w.replace(/\/$/, '') + '/scores?type=' + type
      + (tmdbId ? '&tmdb=' + encodeURIComponent(tmdbId) : '')
      + '&title=' + encodeURIComponent(rawTitle)
      + '&year=' + encodeURIComponent(year)
      + (state.activationCode ? '&code=' + encodeURIComponent(state.activationCode) : '');
    var ctrl = new AbortController();
    var to = setTimeout(function(){ ctrl.abort(); }, 20000);
    fetch(url, { signal: ctrl.signal, cache: 'no-store' })
      .then(function(r){ return r.json().catch(function(){ return null; }); })
      .then(function(data){
        clearTimeout(to);
        if (!data || !data.ok) return;      // 拿不到就保持不显示，不打扰用户
        paint(data);
        // 三家全空就别写缓存 —— 下次进详情页再试一次（源站抖动是常事）
        var s = data.sources || {};
        if (s.imdb || s.rottenTomatoes || s.metacritic) idbPut('kv', key, { ts: Date.now(), data: data }).catch(function(){});
      })
      .catch(function(){ clearTimeout(to); });
  });
}
function renderFilmDetail(film){
  /* v490：打开一部片的详情 = 一次用户动作。里面拉季列表 / 补简介等请求共用这次额度。 */
  if (NfoCore.beginTmdbAction) NfoCore.beginTmdbAction();
  currentDetailFilm = film || null;
  renderAiReview(film);              // v502：先清空影评区，再按独立 kv 记录异步回填
  // 切换影片时重置自动化文档缓存（跨影片残留防护），并刷新角标
  if (!auto115Doc || auto115Doc.filmId !== (film && film.id)){ auto115Doc = null; }
  updateAutoBadge();
  if (film){ auto115EnsureDoc().then(updateAutoBadge).catch(function(){}); }
  detailRenderSeq++;   // 本次渲染代号；任何上一部影片的延迟(still probe onload)回调都会被判定为过期而丢弃，避免污染当前影片
  var d = film.data || {};
  var adult = isAvFilm(film);   // 详情页：影片/AV 由番号决定（当前渲染未再直接使用，保留语义一致性）
  // 进入详情页时底图先用「海报」，再回退到 fanart/剧照；海报为竖版，按 80% 屏高顶对齐、缓缓放大
  var bgUrl = d.poster || film.posterDataUrl || d.fanart || (d.fanartCandidates && d.fanartCandidates[0]) || d.detailPoster || '';
  var bgIsLandscape = !!(d.fanart || (d.fanartCandidates && d.fanartCandidates[0]));
  var bgEl = document.getElementById('detailBg');
  var pe = document.getElementById('detailPoster');
  stopDetailBgSlideshow();                           // 停掉上一部影片的轮播并复位两层
  if (pe){
    pe.style.transition = 'none';
    pe.style.opacity = '1';
    pe.style.transform = 'scale(1)';
    applyBgImage(pe, bgUrl, bgIsLandscape);          // 初始底图：海报优先，80% 屏高、顶对齐、缓缓放大
    if (bgUrl){
      // 基线缓缓放大：即使只有单张底图也缓慢放大到 110%（多张时由轮播持续放大 + 切换）
      // 用「双 rAF」而非单 rAF：进详情页前页面是 display:none，单 rAF 会在页面首帧绘制前就把
      // scale(1.1) 一次性应用，导致看不到放大过程；外圈 rAF 先让页面以 scale(1) 完成首帧，
      // 内圈 rAF 再切到 scale(1.1) 并带过渡，浏览器才会真正从 1 动画到 1.1。
      requestAnimationFrame(function(){
        requestAnimationFrame(function(){
          void pe.offsetWidth; // 强制重排：确保 scale(1) 起始状态已提交，transition 才会从 1 动画到 1.1
          pe.style.transition = 'transform 5s ease-out, filter .15s linear';
          pe.style.transform = 'scale(1.1)';
        });
      });
    }
  }
  bgEl.style.setProperty('--dt-alpha', '0');          // 顶部：海报色叠加透明度归零（画面清晰）
  bgEl.style.setProperty('--dt-glass', '0px');        // 磨砂玻璃归零
  bgEl.style.removeProperty('--dt-r'); bgEl.style.removeProperty('--dt-g'); bgEl.style.removeProperty('--dt-b'); // 底色回退默认黑，待下面重算
  applyDetailTint(bgUrl, bgEl);
  // 标题：优先级 LOGO → 番号 → 标题（没有就用下一项）
  var titleEl = document.getElementById('detailTitle');
  initDetailTitleCopy(); // 幂等：仅首次绑定；每次打开详情页重置复制状态，避免跨影片把单击误判成双击
  if (titleEl && titleEl._resetCopy) titleEl._resetCopy();
  // 用于显示的「番号」：只认显式番号字段 d.dvdId / d.content_id。
  // 不再用 originaltitle 兜底：否则像 "Madrid, 1987" 这类带年份的英文名会被误当成番号显示并复制。
  var effectiveDvdId = (d.dvdId || d.content_id || '').toString().trim();
  if (d.logo){
    titleEl.className = 'detail-title';
    titleEl.innerHTML = '<img class="detail-logo-img" src="' + escapeAttr(d.logo) + '" alt="' + escapeAttr(d.title || film.id) + '">';
  } else if (effectiveDvdId){
    titleEl.className = 'detail-title detail-title-av';
    titleEl.textContent = effectiveDvdId.toUpperCase();
  } else {
    titleEl.className = 'detail-title';
    titleEl.textContent = (d.title || film.id);
  }
  currentDetailTitle = d.logo ? (d.title || film.id) : (effectiveDvdId ? effectiveDvdId.toUpperCase() : (d.title || film.id));   // 供单击复制（无番号时回退标题）
  currentDetailDvdId = effectiveDvdId;   // AV 详情页：单击复制番号（d.dvdId 缺失时兜底 film.id）
  currentDetailTitleFull = (d.title || film.id);   // AV 详情页：双击复制标题
  // 第一行：⭐️评分 | 时长 | 日期 | 国家 | 分级
  var info1 = [];
  if (d.rating) info1.push('<span class="dt-star">⭐️</span> ' + escapeHtml(d.rating));
  var rtMin = parseInt(d.runtime, 10);
  if (rtMin > 0) info1.push(rtMin + ' 分钟');
  if (d.premiered) info1.push(escapeHtml(d.premiered));
  if (d.countries && d.countries.length) info1.push(escapeHtml(d.countries.join(' / ')));
  if (d.mpaa) info1.push(escapeHtml(d.mpaa));
  var el1 = document.getElementById('detailInfo1');
  el1.innerHTML = info1.join(' ｜ ');
  el1.style.display = info1.length ? '' : 'none';
  // 制作商 ｜ 发行商 ｜ 系列 —— 所有影片统一显示，缺哪项不补占位符
  var avParts = [d.studio, d.label, d.series].map(normalizeTextField).filter(function(x){ return x; });
  var elAv = document.getElementById('detailInfoAv');
  if (elAv){ elAv.innerHTML = avParts.map(escapeHtml).join(' ｜ '); elAv.style.display = avParts.length ? '' : 'none'; }
  // 第二行：类型/标签（逗号分割，最多前 6 个）—— 所有影片都显示
  var tags = (d.genres && d.genres.length) ? d.genres.slice(0, 6) : [];
  var el2 = document.getElementById('detailInfo2');
  el2.textContent = tags.length ? tags.join(', ') : '';
  el2.style.display = tags.length ? '' : 'none';
  renderDetailRatings(d);   // v438：类型下面那行多平台评分（IMDb / 番茄 / 爆米花 / MC）
  // 播放预告按钮：后端 /meta 已带回真实 DMM 预览 mp4（d.trailer）则应用内播放；没有则禁用，绝不回退外跳 missav
  currentDetailTrailer = (typeof d.trailer === 'string' && d.trailer) ? d.trailer : '';   // 仅接受字符串；后端若误回非字符串（如 {}）一律当无预告片处理，杜绝 YouTube 误弹窗
  // 预告片改走 Worker 流式代理：DMM/R18 CDN 手机直连会被墙或 TLS 失败（2026-10-10 实测 awspv3001.r18.com
  // ERR_SSL_PROTOCOL_ERROR），且 r18 老域名已半死。包代理后所有播放/外开统一走 /javbus/api/video（Worker 对其豁免配额）
  if (currentDetailTrailer && isDirectVideoUrl(currentDetailTrailer)){
    currentDetailTrailer = javbusApiBase() + '/api/video?url=' + encodeURIComponent(currentDetailTrailer);
  }
  // 播放预告按钮：仅当后端 /meta 真带回可播放的预告片（DMM 动态签名 mp4 或 YouTube ID）时才启用；
  // 没有预告片则禁用并提示「暂无预告片」，绝不显示「播放预告片」却不响应（此前 isAvTrailer 误把无预告片的 AV 也启用，点击无反应）。
  var extBtn = document.getElementById('trailerExtBtn');
  if (extBtn) extBtn.textContent = (currentDetailTrailer && isDirectVideoUrl(currentDetailTrailer)) ? '在浏览器打开' : '在 YouTube 打开';
  var tb = document.getElementById('detailTrailer');
  var tbt = document.getElementById('detailTrailerText');
  if (tb) {
    if (currentDetailTrailer) {
      tb.removeAttribute('disabled');
      if (tbt) tbt.textContent = '播放预告片';
    } else {
      tb.setAttribute('disabled', 'disabled');
      if (tbt) tbt.textContent = '暂无预告片';
    }
    tb.style.display = 'flex';
  }
  // v533：官方网站圆钮 —— 能拼出地址才显示（AV 靠封面 cid / 普通片靠 TMDB id），拿不到就隐藏，胶囊仍占满 80%
  var ob = document.getElementById('detailOfficialBtn');
  if (ob) ob.style.display = officialPageUrlOf(film) ? 'flex' : 'none';
  // 磁力按钮：需有激活码且 Worker 可用
  var mb = document.getElementById('dtActMagnet');
  if (mb) mb.style.display = (state.activationCode && (state.magnetWorker || DEFAULT_WORKER)) ? '' : 'none';
  // 字幕按钮：需有激活码；有番号（JAV）不显示
  updateSubtitleBtn(d.dvdId);
  updateAutoEntryBtn();   // 未登录 115 时，顶栏「自动化」按钮不显示
  updateDetailOfflineBtn();   // v384：「一键离线」按钮（有番号+有磁力+已登录 115 才显形）
  // 剧情：最前方增加 [番号 标题]；无番号则显示 [标题]
  var plotTitle = (d.title || film.id);
  var plotText = '[' + plotTitle + ']' + (d.plot ? ' ' + d.plot : '');
  var plotEl0 = document.getElementById('detailPlot');
  plotEl0.textContent = plotText;
  plotEl0.onclick = openPlotSheet;   // v439：点简介弹全文弹窗（复制移到弹窗里，避免误触）
  updateTranslateRetryBtn();
  renderDetailSeasons(film);
  ensurePosterFromShots(film);   // v408：无海报兜底——读第一张剧照设为海报，首页灰框变图
  // 演职人员：演员在前，导演统一放最后；所有影片统一标题「演职人员」
  var people = [];
  (d.actors || []).forEach(function(p){ people.push({ name: p.name || '', role: p.role || '', photo: p.photo }); });
  (d.directors || []).forEach(function(p){ people.push({ name: p.name || '', role: '导演', photo: p.photo }); });
  var castEl = document.getElementById('detailCast');
  if (people.length){
    var ch = '<div class="detail-cast-title">演职人员</div><div class="detail-cast-row"><div class="detail-cast-spacer"></div>';
    people.forEach(function(p){
      var nm = p.name || '?';
      var ini = escapeHtml(nm.charAt(0) || '?');
      // 女优头像走 Worker /img 代理（兼容保存前未转 dataURL 的原始 URL）
      var photoUrl = p.photo ? javbusImgUrl(p.photo) : null;
      var ph = !photoUrl;
      var avaCls = 'dp-ava' + (ph ? ' ph' : '');
      var avaAttr = photoUrl ? ' style="background-image:url(' + escapeAttr(photoUrl) + ');background-size:cover;background-position:center;"' : '';
      var roleLabel = (p.role === '导演') ? '导演名' : '演员名';
      var copyAttr = ' data-name="' + escapeAttr(nm) + '" onclick="copyText(this.dataset.name, \'' + roleLabel + '\');event.stopPropagation();"';
      ch += '<div class="detail-person">'
          + '<div class="' + avaCls + '"' + avaAttr + copyAttr + '>' + (ph ? ini : '') + '</div>'
          + '<div class="dp-name"' + copyAttr + '>' + escapeHtml(nm) + '</div>'
          + (p.role ? '<div class="dp-role">' + escapeHtml(p.role) + '</div>' : '')
          + '</div>';
    });
    ch += '<div class="detail-cast-spacer"></div></div>';
    castEl.innerHTML = ch;
  } else {
    castEl.innerHTML = '';
  }
  // 磁力（JavBus 抓取）：在演职人员下方展示
  var magEl = document.getElementById('detailMagnets');
  if (magEl){
    detailMagnetItems = sortDetailMagnets(d.javbusMagnets);
    if (detailMagnetItems.length){
      detailMagnetVisibleCount = Math.min(MAGNET_INITIAL, detailMagnetItems.length);
      var total = detailMagnetItems.length;
      var itemsHtml = detailMagnetItems.map(function(m, i){
        var magTitle = stripMagnetTitle(m.title) || '磁力链接';
        return '<div class="detail-magnet" data-idx="' + i + '" style="display:' + (i < detailMagnetVisibleCount ? '' : 'none') + '" data-link="' + escapeAttr(m.link) + '" onclick="openMagnetOp(this)">'
            + renderMagnetItemInner(m)
            + '</div>';
      }).join('');
      // 展开/收起按钮放在全部磁力后方；总数<=3 时不显示
      magEl.innerHTML = '<div class="detail-cast-title">磁力链接</div><div class="detail-magnet-list">' + itemsHtml + renderMagnetToggleHtml() + '</div>';
      magEl.style.display = '';
    } else {
      magEl.innerHTML = ''; magEl.style.display = 'none';
    }
  }
  /* 剧照：逐张加载，按两列逻辑高度插入最矮列（加载更多零重排、不整体重排） */
  var shotEl = document.getElementById('detailShots');
  if (shotEl){
    var shots = [];
    if (d.originalPoster) shots.push(d.originalPoster);
    else if (d.poster) shots.push(d.poster);
    var galleryArr = Array.isArray(d.gallery) ? d.gallery : (d.gallery ? [d.gallery] : []);
    var links = Array.isArray(d.galleryLinks) ? d.galleryLinks : [];
    // 剧照以「全量链接」为准展示所有张数；能命中已缓存 dataURL（前 6 张）则优先用缓存（离线可见），其余走远程链接
    var stillSrc = (links.length ? links : galleryArr).slice();
    var stills = stillSrc.map(function(url, i){ return (galleryArr[i] && String(galleryArr[i]).indexOf('data:') === 0) ? galleryArr[i] : url; });
    if (!stills.length){
      if (d.fanart) stills.push(d.fanart);
      if (d.fanartCandidates && d.fanartCandidates.length) stills = stills.concat(d.fanartCandidates);
    }
    shots = shots.concat(stills);
    /* 过滤太小的图（<25KB，多为缩略图/占位图）：dataURL 可同步算字节；远程 URL 在 queueShot 加载时按实际字节过滤 */
    shots = shots.filter(function(u){ return String(u).indexOf('data:') !== 0 || dataUrlBytes(u) >= SHOT_MIN_BYTES; });
    var seen = {};
    var fullShots = shots.filter(function(s){ if (!s || seen[s]) return false; seen[s] = 1; return true; });
    detailFullShots = fullShots;
    currentDetailShots = fullShots.slice();
    if (fullShots.length){
      detailShotQueueIndex = 0;
      detailShotColH = [0, 0];
      detailShotRevealQueue = [];
      detailShotRevealing = false;
      detailPlacedShotEls = [];
      var html = '<div class="detail-shots-title">剧照</div><div class="detail-shots-row"><div class="detail-shots-col" id="detailShotsCol0"></div><div class="detail-shots-col" id="detailShotsCol1"></div></div>';
      if (state.tier === 'full' && fullShots.length > getShotCap()){
        html += '<button class="detail-shots-more" onclick="loadMoreShots()">加载更多</button>';
      }
      shotEl.innerHTML = html;
      shotEl.style.display = '';
      detailShotCols = [document.getElementById('detailShotsCol0'), document.getElementById('detailShotsCol1')];
      requestAnimationFrame(function(){
        var colsWrap = shotEl.querySelector('.detail-shots-row');
        detailShotColW = colsWrap ? Math.max(1, (colsWrap.clientWidth - 10) / 2) : 200; // 2 列 gap 10
        var initN = Math.min(getShotCap(), fullShots.length);
        for (var q = 0; q < initN; q++) queueShot(q, NfoCore.stillDisplayUrl(fullShots[q]));
        detailShotQueueIndex = initN; // 初始已入队 initN 张，推进游标避免「加载更多」重复加载前 initN 张
      });
    } else {
      shotEl.innerHTML = '';
      shotEl.style.display = 'none';
    }
  }
  // 内容初始位置归顶：每次打开从顶部开始
  requestAnimationFrame(function(){
    var sc = document.getElementById('detailScroll');
    if (sc) sc.scrollTop = 0;
  });
  patchDetailFromD1(film, d);   // v534：D1 补缺（只填空不覆盖，异步局部更新，失败静默）
}
/* v534：详情页 D1 补缺——以 JavBus 为主，只用 D1 填 JavBus 没给的字段。
   查不到 / 失败 / 非 AV 片一律静默跳过。只读当前影片番号，命中后逐项填空：
   中文译名（番号下方小字）、发行日期、演员、标签、片商、时长。不主动存盘，用户保存时自然带入。
   磁力链（D1 为 ed2k 老链接、覆盖率极低）不并入磁力区，避免污染 JavBus 主链。 */
function patchDetailFromD1(film, d){
  if (!film || !d) return;
  var code = (d.dvdId || d.content_id || film.id || '').toString().trim();
  if (!code) return;   // 普通片（TMDB）无番号，不走 D1
  var seq = detailRenderSeq;   // 渲染代号：查询回来时若已切到别的片，丢弃结果
  fetchD1Meta([code]).then(function(hit){
    var it = hit[d1NormCode(code)];
    if (!it || !it.title_zh) return;   // D1 无译名视为未命中，整块跳过
    if (seq !== detailRenderSeq || currentDetailFilm !== film) return;
    if (currentDetailFilm && currentDetailFilm.data === d) applyD1FieldsToDetail(d, it);
  });
}
function applyD1FieldsToDetail(d, it){
  var normText = function(x){ return (x == null ? '' : String(x)).trim(); };
  var zh = normText(it.title_zh);
  // ① 中文译名：番号标题下方加一行小字（只加一次）
  var titleEl = document.getElementById('detailTitle');
  if (titleEl && zh){
    var sub = titleEl.parentNode.querySelector('.detail-title-zh-d1');
    if (!sub){
      sub = document.createElement('div');
      sub.className = 'detail-title-zh-d1';
      titleEl.parentNode.insertBefore(sub, titleEl.nextSibling);
    }
    sub.textContent = zh;
    sub.hidden = false;
    d.title_zh = zh;
  }
  // ② 时长：info1 缺时长才补（D1 形如「120分」「150分 （HD版：150分）」）
  if (!parseInt(d.runtime, 10) && it.duration){
    var mm = String(it.duration).match(/(\d+)\s*分/);
    if (mm){ d.runtime = mm[1]; patchDetailInfoLines(d); }
  }
  // ③ 发行日期：缺 premiered 才补（D1 形如 2023/08/18 → 2023-08-18）
  if (!normText(d.premiered) && it.date){
    var iso = String(it.date).replace(/\//g, '-');
    d.premiered = iso; patchDetailInfoLines(d);
  }
  // ④ 演员：缺演员才补
  if (!(d.actors && d.actors.length) && it.actors && it.actors.length){
    d.actors = it.actors.map(function(a){ return { name: normText(a.name), role: normText(a.role) || 'actress' }; });
    patchDetailCast(d);
  }
  // ⑤ 标签：缺标签才补
  if (!(d.genres && d.genres.length) && it.genres && it.genres.length){
    d.genres = it.genres.slice(); patchDetailInfoLines(d);
  }
  // ⑥ 片商：缺片商才补（D1 makers 为数组）
  if (!normText(d.studio) && it.makers && it.makers.length){
    d.studio = normText(it.makers[0]); patchDetailInfoLines(d);
  }
}
function patchDetailInfoLines(d){
  var info1 = [], rtMin = parseInt(d.runtime, 10);
  if (d.rating) info1.push('<span class="dt-star">⭐️</span> ' + escapeHtml(d.rating));
  if (rtMin > 0) info1.push(rtMin + ' 分钟');
  if (d.premiered) info1.push(escapeHtml(d.premiered));
  if (d.countries && d.countries.length) info1.push(escapeHtml(d.countries.join(' / ')));
  if (d.mpaa) info1.push(escapeHtml(d.mpaa));
  var el1 = document.getElementById('detailInfo1');
  if (el1){ el1.innerHTML = info1.join(' ｜ '); el1.style.display = info1.length ? '' : 'none'; }
  var avParts = [d.studio, d.label, d.series].map(normalizeTextField).filter(function(x){ return x; });
  var elAv = document.getElementById('detailInfoAv');
  if (elAv){ elAv.innerHTML = avParts.map(escapeHtml).join(' ｜ '); elAv.style.display = avParts.length ? '' : 'none'; }
  var tags = (d.genres && d.genres.length) ? d.genres.slice(0, 6) : [];
  var el2 = document.getElementById('detailInfo2');
  if (el2){ el2.textContent = tags.length ? tags.join(', ') : ''; el2.style.display = tags.length ? '' : 'none'; }
}
function patchDetailCast(d){
  var castEl = document.getElementById('detailCast');
  if (!castEl) return;
  var people = [];
  (d.actors || []).forEach(function(p){ people.push({ name: p.name || '', role: p.role || '', photo: p.photo }); });
  (d.directors || []).forEach(function(p){ people.push({ name: p.name || '', role: '导演', photo: p.photo }); });
  if (!people.length){ castEl.innerHTML = ''; return; }
  var ch = '<div class="detail-cast-title">演职人员</div><div class="detail-cast-row"><div class="detail-cast-spacer"></div>';
  people.forEach(function(p){
    var nm = p.name || '?';
    var ini = escapeHtml(nm.charAt(0) || '?');
    var ph = !p.photo;
    var avaCls = 'dp-ava' + (ph ? ' ph' : '');
    var avaAttr = p.photo ? ' style="background-image:url(' + escapeAttr(javbusImgUrl(p.photo)) + ');background-size:cover;background-position:center;"' : '';
    var roleLabel = (p.role === '导演') ? '导演名' : '演员名';
    var copyAttr = ' data-name="' + escapeAttr(nm) + '" onclick="copyText(this.dataset.name, \'' + roleLabel + '\');event.stopPropagation();"';
    ch += '<div class="detail-person"><div class="' + avaCls + '"' + avaAttr + copyAttr + '>' + (ph ? ini : '') + '</div>'
        + '<div class="dp-name"' + copyAttr + '>' + escapeHtml(nm) + '</div>'
        + (p.role ? '<div class="dp-role">' + escapeHtml(p.role) + '</div>' : '') + '</div>';
  });
  ch += '<div class="detail-cast-spacer"></div></div>';
  castEl.innerHTML = ch;
}
/* v408：无海报兜底——有的影片没有海报（首页灰框），读第一张剧照设为海报并写回影片数据。
   顺序：gallery 已缓存 dataURL（≥25KB 非缩略图）→ galleryLinks 首张远程（AV 图走 /img 代理）下载转本地 → fanart。
   只把本地 dataURL 写入 d.poster（离线可用/可导出/可上传）；下载失败静默，不阻塞详情页；
   写回后刷新首页，灰框变图。触发点在详情页打开时，一次补齐永久生效。 */
function ensurePosterFromShots(film){
  var d = (film && film.data) || {};
  if (d.poster) return;
  var g = Array.isArray(d.gallery) ? d.gallery : (d.gallery ? [d.gallery] : []);
  var cand = '';
  for (var i = 0; i < g.length; i++){
    if (g[i] && String(g[i]).indexOf('data:') === 0 && dataUrlBytes(g[i]) >= SHOT_MIN_BYTES){ cand = g[i]; break; }
  }
  if (!cand && Array.isArray(d.galleryLinks) && d.galleryLinks[0]) cand = d.galleryLinks[0];
  if (!cand && d.fanart) cand = d.fanart;
  if (!cand) return;
  function done(url){
    if (!url || String(url).indexOf('data:') !== 0 || d.poster) return;
    d.poster = url;
    saveFilm(film).then(function(){ renderOverview(); }).catch(function(){});
  }
  if (String(cand).indexOf('data:') === 0) return done(cand);
  NfoCore.fetchImageToDataURL(NfoCore.stillDisplayUrl(cand)).then(done).catch(function(){});
}

// 磁力展开/收起：详情页级全局，renderFilmDetail 每次重设
var detailMagnetItems = [];
var detailMagnetVisibleCount = 0;
var MAGNET_INITIAL = 3;
var MAGNET_BATCH = 10;
/* 详情页磁力排序：①高清+字幕 ②字幕 ③高清 ④其余（档内保持原始顺序）。
   单点实现——详情页列表渲染与「一键离线」取第一条共用同一套优先级 */
function sortDetailMagnets(items){
  return (items || []).filter(function(m){ return m && m.link; }).sort(function(a, b){
    function tier(m){ var s = 0; if (m.hasSubtitle) s += 1; if (m.isHD) s += 2; return s; }   // 3=高清+字幕,1=字幕,2=高清,0=其余
    var order = { 3: 0, 1: 1, 2: 2, 0: 3 };
    return order[tier(a)] - order[tier(b)];
  });
}
function stripMagnetTitle(t){
  if (!t) return t;
  // 去除与 HD/字幕 标签重复的中文标记，避免标题出现 "RKI-481 高清 字幕"
  return t.replace(/(?:^|\s)(高清|字幕)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
}
function renderMagnetItemInner(m){
  var tags = [];
  if (m.isHD) tags.push('<span class="dm-tag dm-hd">HD</span>');
  if (m.hasSubtitle) tags.push('<span class="dm-tag dm-sub">字幕</span>');
  var tagHtml = tags.length ? '<span class="dm-tags">' + tags.join('') + '</span>' : '';
  var rawTitle = stripMagnetTitle(m.title) || '磁力链接';
  // 省略号完全交给 CSS text-overflow:ellipsis，不再手动拼接
  return '<div class="dm-row"><div class="dm-title" title="' + escapeAttr(rawTitle) + '">' + escapeHtml(rawTitle) + '</div>' + tagHtml + '</div>'
      + '<div class="dm-line"><span class="dm-size">' + (m.size ? escapeHtml(m.size) : '') + '</span><span class="dm-date">' + (m.shareDate ? escapeHtml(m.shareDate) : '') + '</span></div>';
}
function renderMagnetToggleHtml(){
  var total = detailMagnetItems.length;
  if (total <= MAGNET_INITIAL) return '';
  var remaining = total - detailMagnetVisibleCount;
  var expandBtn = remaining > 0 ? '<div class="detail-magnet-toggle detail-magnet-expand" onclick="expandMagnets()">展开（' + remaining + '）</div>' : '';
  var collapseBtn = detailMagnetVisibleCount > MAGNET_INITIAL ? '<div class="detail-magnet-toggle detail-magnet-collapse" onclick="collapseMagnets()">收起</div>' : '';
  if (!expandBtn && !collapseBtn) return '';
  return '<div class="detail-magnet-toggle-row">' + expandBtn + collapseBtn + '</div>';
}
function updateMagnetVisibility(){
  var magEl = document.getElementById('detailMagnets');
  if (!magEl) return;
  var items = magEl.querySelectorAll('.detail-magnet');
  for (var i = 0; i < items.length; i++){
    var idx = parseInt(items[i].getAttribute('data-idx'), 10);
    items[i].style.display = idx < detailMagnetVisibleCount ? '' : 'none';
  }
  var row = magEl.querySelector('.detail-magnet-toggle-row');
  if (row) row.outerHTML = renderMagnetToggleHtml();
}
function expandMagnets(){
  if (detailMagnetVisibleCount >= detailMagnetItems.length) return;
  detailMagnetVisibleCount = Math.min(detailMagnetVisibleCount + MAGNET_BATCH, detailMagnetItems.length);
  updateMagnetVisibility();
}
function collapseMagnets(){
  detailMagnetVisibleCount = Math.min(MAGNET_INITIAL, detailMagnetItems.length);
  updateMagnetVisibility();
}
// 剧照懒加载：完整列表 + 队列索引 + 两列逻辑高度（详情页级全局，renderFilmDetail 每次重设）
var detailFullShots = [];
var detailShotCols = [];
var detailShotColH = [0, 0];
var detailShotColW = 200;
var detailShotQueueIndex = 0;
var detailShotRevealQueue = [];
var detailShotRevealing = false;
var detailPlacedShotEls = [];   // 已放置剧照 {el, src}：dropShot 剔除小图后重排 data-idx 用（renderFilmDetail 每次重置）
var SHOTS_BATCH = 8;
var SHOT_REVEAL_MS = 150;
var detailRenderSeq = 0;   // 详情页渲染代号：每次 renderFilmDetail +1，用于丢弃上一部影片的延迟 still 加载回调，防止剧照污染不同影片
function loadMoreShots(){
  if (state.tier !== 'full') return;   // 仅高级用户可加载更多（付费墙）
  if (!detailShotCols.length) return;
  // 续入队下一批尚未加载的剧照，走同一 queueShot/placeShot，前面已放置的图零重排。
  // 注意：不受 getShotCap() 限制（getShotCap 只决定初始展示几张），点击应能逐步揭示全部未加载剧照，直到没有更多为止。
  var end = Math.min(detailShotQueueIndex + SHOTS_BATCH, detailFullShots.length);
  for (; detailShotQueueIndex < end; detailShotQueueIndex++){
    queueShot(detailShotQueueIndex, NfoCore.stillDisplayUrl(detailFullShots[detailShotQueueIndex]));
  }
  var btn = document.querySelector('.detail-shots-more');
  if (btn) btn.style.display = (detailShotQueueIndex >= detailFullShots.length) ? 'none' : '';
}
/* 剧照尺寸过滤阈值：小于 25KB 视为缩略图/占位图，不进列表 */
var SHOT_MIN_BYTES = 25 * 1024;
function dataUrlBytes(u){
  var i = String(u).indexOf(',');
  if (i < 0) return 0;
  return Math.floor(String(u).slice(i + 1).length * 3 / 4);
}
function queueShot(idx, src){
  // 用 Image() 预载探测尺寸，onload 后再插入最矮列，避免占位导致整体重排。
  // 捕获本次渲染代号，旧影片的延迟 onload 会因代号不匹配而被 placeShot 丢弃，杜绝跨影片污染。
  var seq = detailRenderSeq;
  src = String(src);
  if (src.indexOf('data:') === 0){ probeShot(seq, idx, src); return; }   // dataURL 已在列表构建期按字节过滤
  /* 远程图：先 fetch 实测字节（走 /img 代理有 CORS；force-cache 让随后的 Image 探测复用缓存），
     <25KB 直接丢弃（同步从列表剔除并对齐全屏预览索引），失败则不拦截按原逻辑显示 */
  fetch(src, { cache: 'force-cache' }).then(function(r){
    return r.ok ? r.blob() : null;
  }).then(function(blob){
    if (seq !== detailRenderSeq) return;
    if (blob && blob.size < SHOT_MIN_BYTES){ dropShot(seq, src); return; }
    probeShot(seq, idx, src);
  }).catch(function(){
    if (seq === detailRenderSeq) probeShot(seq, idx, src);   // 测不了大小就不拦截
  });
}
function probeShot(seq, idx, src){
  var probe = new Image();
  probe.onload = function(){ placeShot(seq, idx, src, probe.naturalWidth, probe.naturalHeight); };
  probe.onerror = function(){ placeShot(seq, idx, src, 0, 0); };
  probe.src = src;
}
/* 远程图实测过小被过滤：从两个列表剔除，并重排已放置元素的 data-idx（全屏预览按 currentDetailShots 索引） */
function dropShot(seq, src){
  if (seq !== detailRenderSeq) return;
  var arrs = [detailFullShots, currentDetailShots];
  for (var a = 0; a < arrs.length; a++){
    var i = arrs[a].indexOf(src);
    if (i >= 0) arrs[a].splice(i, 1);
  }
  for (var j = 0; j < detailPlacedShotEls.length; j++){
    var it = detailPlacedShotEls[j];
    var ni = currentDetailShots.indexOf(it.src);
    if (ni >= 0) it.el.setAttribute('data-idx', String(ni));
  }
}
function placeShot(seq, idx, src, nw, nh){
  if (seq !== detailRenderSeq) return;   // 上一部影片的延迟加载回调：直接丢弃，不写入当前影片的剧照 DOM / 底图轮播池
  if (!detailShotCols.length) return;
  src = String(src);
  // 索引按当前列表实时对齐（远程小图被 dropShot 剔除后 idx 会偏移）
  var di = currentDetailShots.indexOf(src);
  var useIdx = di >= 0 ? di : idx;
  // 选当前逻辑高度最矮的列（iOS 仅两列）
  var c = 0;
  if (detailShotColH[1] < detailShotColH[0]) c = 1;
  var el = document.createElement('div');
  el.className = 'detail-shot';
  el.setAttribute('data-idx', String(useIdx));
  el.addEventListener('click', function(){ openStillsStream(parseInt(this.getAttribute('data-idx'), 10) || 0); });
  var img = document.createElement('img');
  img.loading = 'lazy';
  img.alt = '';
  img.onload = function(){ this.classList.add('shot-loaded'); };
  img.src = src;
  el.appendChild(img);
  detailShotCols[c].appendChild(el);
  detailPlacedShotEls.push({ el: el, src: src });
  // 累加该列逻辑高度（按列宽等比缩放），用于后续最矮列判断
  var estH = (nw && nh) ? (detailShotColW * nh / nw) : 200;
  detailShotColH[c] += estH + 10; // iOS 列间距 10
  // 先保持隐藏，交给串行揭示队列，确保「一张接一张」逐张出现（即便多图同时 onload 也严格串行）
  el.classList.remove('shot-in');
  detailShotRevealQueue.push(el);
  pumpShotReveal();
  /* 已显示的剧照进入底图轮播候选池（带真实尺寸，无需再全量预载）；池扩大时自动重算横版 */
  detailVisibleShots.push({ url: src, w: nw, h: nh });
  refreshDetailBgPool();
}
function pumpShotReveal(){
  if (detailShotRevealing) return;
  if (!detailShotRevealQueue.length) return;
  detailShotRevealing = true;
  var el = detailShotRevealQueue.shift();
  requestAnimationFrame(function(){ el.classList.add('shot-in'); });
  // 等本张淡入动画基本结束，再揭示下一张
  setTimeout(function(){ detailShotRevealing = false; pumpShotReveal(); }, SHOT_REVEAL_MS);
}
function openTrailer(){
  // 有可直接播放的视频（AV 真实 DMM 预览 / R18 sample 等）→ 用 App 内视频窗口播放，不跳新页面
  if (currentDetailTrailer && isDirectVideoUrl(currentDetailTrailer)){
    showTrailerModal();
    return;
  }
  if (!currentDetailTrailer) return;
  // YouTube 视频 ID：内嵌播放，不跳新页面
  showTrailerModal();
}
function isDirectVideoUrl(s){
  return /^https?:\/\//i.test(s) && !/(?:youtube\.com|youtu\.be|youtube-nocookie\.com)/i.test(s);
}
function openTrailerExternal(){
  if (!currentDetailTrailer) return;
  // 直接视频链接（如 R18 sample）直接打开；YouTube ID 则拼 YouTube 链接
  window.open(isDirectVideoUrl(currentDetailTrailer) ? currentDetailTrailer : ('https://www.youtube.com/watch?v=' + currentDetailTrailer), '_blank');
}
/* v533：官方网站地址。
   AV：从封面代理链接解出 DMM cid，拼 DMM 商品详情页（约九成 DMM 片能拼出；MGStage 等拼不出→返回空，按钮隐藏）。
   普通片：TMDB 电影/剧集页，用 tmdbId + tmdbMediaType。
   拿不到地址返回空 → 圆钮隐藏 → 预告片胶囊自动撑满整行仍占 80% 宽。 */
function officialPageUrlOf(film){
  var d = (film && film.data) || {};
  var dvdId = (d.dvdId || '').toString().trim();
  if (dvdId){
    var links = (d.galleryLinks || []).concat(d.posterCandidates || []);
    if (d.originalPoster) links.unshift(d.originalPoster);
    for (var i = 0; i < links.length; i++){
      var u = String(links[i] || '');
      var q = /[?&]url=([^&]+)/.exec(u);                 // 代理链接 worker/img?url=<encoded>
      var raw = q ? decodeURIComponent(q[1]) : u;
      var m = /pics\.dmm\.co\.jp\/digital\/(?:video|videoc)\/([^\/?]+)\//i.exec(raw);
      if (m) return 'https://www.dmm.co.jp/digital/videoa/-/detail/=/cid=' + m[1] + '/';
    }
    return '';
  }
  var tid = (d.tmdbId || '').toString().trim();
  if (!/^\d+$/.test(tid)) return '';
  return 'https://www.themoviedb.org/' + (d.tmdbMediaType === 'tv' ? 'tv' : 'movie') + '/' + tid;
}
function openOfficialPage(){
  var url = officialPageUrlOf(currentDetailFilm);
  if (url) window.open(url, '_blank');
}
function showTrailerModal(){
  var frame = document.getElementById('trailerFrame');
  var url = currentDetailTrailer || '';
  var container = frame.parentNode;
  // 清理上一次遗留的 <video>
  var oldV = container.querySelector('video.trailer-video');
  if (oldV) oldV.remove();
  if (isDirectVideoUrl(url)){
    // 直接视频（AV 预告/R18 sample）：用 <video> 内嵌播放，不走 YouTube
    frame.removeAttribute('src');
    frame.style.display = 'none';
    var v = document.createElement('video');
    v.className = 'trailer-video';
    v.src = url;
    v.controls = true;
    v.autoplay = true;
    v.setAttribute('playsinline', '');
    v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;background:#000;';
    container.appendChild(v);
  } else {
    // YouTube 视频 ID：普通 youtube.com 内嵌（带登录状态，避免「确认你不是机器人」弹窗）
    frame.style.display = '';
    frame.src = 'https://www.youtube.com/embed/' + encodeURIComponent(url) + '?autoplay=1&rel=0';
  }
  document.getElementById('trailerMask').classList.add('show');
  document.getElementById('trailerModal').classList.add('show');
}
function closeTrailer(){
  document.getElementById('trailerMask').classList.remove('show');
  document.getElementById('trailerModal').classList.remove('show');
  var frame = document.getElementById('trailerFrame');
  frame.src = '';
  frame.style.display = '';
  var container = frame.parentNode;
  var v = container.querySelector('video.trailer-video');
  if (v){ try { v.pause(); } catch(e){} v.remove(); }
}
/* —— 详情页底部胶囊按钮下的图标操作 —— */
var editReturnToDetail = false;
var editReturnToToolbox = false; // 从工具箱「新增 NFO」进入编辑页 → 返回时回工具箱（而非搜索页）
function goAfterEdit(id){
  if (editReturnToDetail && id){
    editReturnToDetail = false;
    openFilmDetail(encodeURIComponent(id));
  } else {
    switchPage('home');
  }
}
function editPageBack(){
  if (editReturnToToolbox){   // 从工具箱进来 → 回工具箱（顺带刷新卡片，配额可能已变）
    editReturnToToolbox = false;
    renderToolbox();
    switchPage('toolbox');
    return;
  }
  if (editReturnToDetail && currentFilmId){
    editReturnToDetail = false;
    openFilmDetail(encodeURIComponent(currentFilmId));
  } else {
    switchPage('search');
  }
}
function detailEdit(){
  if (!currentDetailFilmId) return;
  editReturnToDetail = true;
  openFilm(encodeURIComponent(currentDetailFilmId));
}
function detailDownloadMeta(){
  if (!currentDetailFilmId) return;
  downloadMetadata(currentDetailFilmId);
}
function showDeleteConfirm(){
  if (!currentDetailFilmId) return;
  document.getElementById('deleteConfirmTitle').textContent = '确认删除该影片？';
  document.getElementById('deleteConfirmBody').textContent = '此操作不可撤销。';
  document.getElementById('deleteConfirmMask').classList.add('show');
  document.getElementById('deleteConfirmModal').classList.add('show');
}
function closeDeleteConfirm(){
  document.getElementById('deleteConfirmMask').classList.remove('show');
  document.getElementById('deleteConfirmModal').classList.remove('show');
}
function confirmDelete(){
  if (!currentDetailFilmId) return;
  closeDeleteConfirm();
  deleteFilm(currentDetailFilmId).then(function(){
    showToast('已删除');
    currentDetailFilmId = null;
    currentDetailFilm = null;
    switchPage('home');
    renderOverview();
  });
}
function detailDelete(){
  showDeleteConfirm();
}
function newFilm(adult){
  editPrefix = '';           // 电影编辑页：无前缀（两页 DOM 并存，必须先复位再操作）
  currentFilmId = null;
  currentFilmLocked = false;
  var film = NfoCore.createEmptyFilm({ adult: adult });
  if (adult) film.adult = true;
  applyFilmData(film);
  state.gallery = [];
  ['title','originaltitle','premiered','year','runtime','plot','rating','filename','mpaa','dvdid','studio','label','series'].forEach(function(id){
    var el = editEl(id); if (el) el.value = '';
  });
  var pv = editEl('premieredVal'); if (pv){ pv.textContent = '请选择'; pv.classList.add('empty'); }
  var mv = editEl('mpaaVal'); if (mv){ mv.textContent = '请选择'; mv.classList.add('empty'); }
  state.mpaa = '';
  state.dvdId = ''; state.studio = ''; state.label = ''; state.series = '';
  state.trailer = null; state.tmdbId = null;
  updateState();
}
/* —— 新增 NFO：统一入口（搜索页「自定义」/ 工具箱「新增 NFO」都先弹类型选择）—— */
function openCustomEdit(){ openNfoTypePicker(); }
function openNfoTypePicker(){ openSheet('nfoTypeSheet'); }
function pickNfoType(type){
  closeAllSheets();
  if (type === 'tv') openTvEditNew();
  else openMovieEditNew();
}
function openMovieEditNew(){
  newFilm(false);
  state.source = 'custom';   // 自定义添加：来源标记为 custom，刷新置灰不可点
  editReturnToToolbox = (currentPage === 'toolbox'); // 从工具箱进来的：返回时回工具箱
  switchPage('edit');
}

/* ===== 剧集编辑页（#page-edit-tv）：与电影编辑页两套独立 DOM，不共用表单 =====
   剧集页元素 id 一律 tv_ 前缀；editPrefix='tv_' 让共享引擎（媒体缩略图/人员卡片/年份分级行/
   保存按钮态）自动取到剧集页元素，电影页（空前缀）行为完全不变。
   剧集专属：连载状态 / 季号 / 总集数；NFO 走 <tvshow>（见 core-shared.buildTvShowXml）。 */
var TV_STATUS_LABELS = { Continuing: '连载中', Ended: '已完结' };
function tvResetForm(){
  editPrefix = 'tv_';
  currentFilmId = null;
  currentFilmLocked = false;
  var film = NfoCore.createEmptyFilm({ adult: false });
  film.data = film.data || {};
  film.data.tmdbMediaType = 'tv';
  applyFilmData(film);
  state.gallery = [];
  ['title','originaltitle','premiered','year','runtime','plot','rating','filename','mpaa','season','episode'].forEach(function(id){
    var el = editEl(id); if (el) el.value = '';
  });
  var pv = editEl('premieredVal'); if (pv){ pv.textContent = '请选择'; pv.classList.add('empty'); }
  var mv = editEl('mpaaVal'); if (mv){ mv.textContent = '请选择'; mv.classList.add('empty'); }
  var sv = editEl('status'); if (sv) sv.value = '';
  state.mpaa = ''; state.status = ''; state.season = ''; state.episode = '';
  state.dvdId = ''; state.studio = ''; state.label = ''; state.series = '';
  state.trailer = null; state.tmdbId = null;
  tvSyncStatusDisplay();
  switchHomeTab('basic');   // 回到「基础」页签
  updateState();
}
function openTvEditNew(){
  tvResetForm();
  state.source = 'custom';   // 自定义添加：来源标记为 custom，刷新置灰不可点
  editReturnToToolbox = (currentPage === 'toolbox'); // 从工具箱进来的：返回时回工具箱
  switchPage('edit-tv');
}
/* 载入已有剧集 → 填充剧集页（applyFilmData 已按 editPrefix 走 tv_ 元素） */
function tvApplyFilmData(film){
  editPrefix = 'tv_';
  applyFilmData(film);
  var d = film.data || {};
  state.status = d.status || ''; state.season = d.season || ''; state.episode = d.episode || '';
  setFieldVal('status', d.status);
  setFieldVal('season', d.season);
  setFieldVal('episode', d.episode);
  tvSyncStatusDisplay();
  renderCountryChips(); renderGenreChips();
  updateState();
}
/* 连载状态是「英文值 → 中文显示」的 select，不能直接用 syncSelectDisplay（会显示 Continuing） */
function tvSyncStatusDisplay(){
  var sel = editEl('status'), el = editEl('statusVal');
  if (!sel || !el) return;
  var v = sel.value || '';
  if (v){ el.textContent = TV_STATUS_LABELS[v] || v; el.classList.remove('empty'); }
  else { el.textContent = '请选择'; el.classList.add('empty'); }
}
function tvOnStatusSelect(sel){ state.status = sel.value; tvSyncStatusDisplay(); updateState(); }
function tvOnTitleChanged(el){ syncFilename(); updateState(); }
/* 剧集记录：在共享 buildFilmFromCurrent 基础上强制剧集类型 + 补剧集专属字段 + 清掉电影/AV 专属字段 */
function tvBuildFilmFromCurrent(){
  var film = NfoCore.buildFilmFromCurrent();
  film.data.tmdbMediaType = 'tv';
  film.data.status = getVal('status');
  film.data.season = getVal('season');
  film.data.episode = getVal('episode');
  film.data.studio = ''; film.data.label = ''; film.data.series = ''; film.data.dvdId = null;
  film.adult = false;
  return film;
}
function tvSaveToDisk(){
  if (NfoCore.beginTmdbAction) NfoCore.beginTmdbAction();   // v490：同上，一次点击算一次
  var title = getVal('title');
  var filename = getVal('filename');
  if (!filename && !title){ showToast('请先填写剧集名或文件名', 'error'); return; }
  var film = tvBuildFilmFromCurrent();
  saveFilm(film).then(function(){
    currentFilmId = film.id;
    state.overviewTab = 'movie';
    var tabs = document.getElementById('overviewTabs');
    if (tabs) tabs.querySelectorAll('.seg button').forEach(function(b){ b.classList.toggle('active', b.dataset.tab === 'movie'); });
    if (editReturnToToolbox){ editReturnToToolbox = false; renderToolbox(); switchPage('toolbox'); }
    else if (editReturnToDetail && film.id){ editReturnToDetail = false; openFilmDetail(encodeURIComponent(film.id)); }
    else { switchPage('home'); }
    renderOverview(); clearExpiredFilms();
    showToast('已保存', 'success');
    checkFilmCap(1500);
    NfoCore.markPendingTranslate(film.id);
    flushPendingTranslate(film.id);
    maybeFetchAiReview(film.id);       // v502：剧集编辑保存也生成影评（幂等）
  }).catch(function(err){
    showToast('保存失败：' + ((err && err.message) || '存储不可用'), 'error');
  });
}
function tvEditPageBack(){
  if (editReturnToToolbox){ editReturnToToolbox = false; renderToolbox(); switchPage('toolbox'); return; }
  if (editReturnToDetail && currentFilmId){ editReturnToDetail = false; openFilmDetail(encodeURIComponent(currentFilmId)); return; }
  switchPage('search');
}

/* ===== 工具箱（M2）：读注册表 → 渲染卡片 → 点击分发 =====
   纯逻辑在 src/toolbox-core.js（注册表 + canUse）；本处只做渲染与跳转。
   卡片两态：可用 / 灰态（右上角「即将上线」角标，未实现与未达档位统一显示此文案）；
   灰态卡片不隐藏，点击给提示（留转化口子）。卡片只显示 图标 + 名称，不显示小字说明。 */
/* v494：双色线形图标。每个图标拆成 main（主体，单色线条）+ accent（只有一条线段上色）。
   原来是一整块彩色圆角底 + 白色线条，太重；现在主体跟着页面文字色走（深浅色自适应），
   只留一条线用该工具的识别色，既有区分度又保持线形/极简。 */
var TOOL_ICONS = {
  doc: {
    main:   '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/>',
    accent: '<path d="M14 3v5h5"/>'                       // 右上折角
  },
  sub: {
    main:   '<rect x="3" y="5" width="18" height="13" rx="2"/><path d="M7 10h4M14 10h3"/>',
    accent: '<path d="M7 13.5h6"/>'                       // 中间那行字幕
  },
  magnet: {
    main:   '<path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15"/>',
    accent: '<path d="m5 8 4 4"/>'                        // 磁铁中间的斜线
  },
  folder: {
    main:   '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.1a2 2 0 0 1 1.5.7l1.3 1.5H18a2.5 2.5 0 0 1 2.5 2.5v6.8A2.5 2.5 0 0 1 18 19H5.5A2.5 2.5 0 0 1 3 16.5Z"/><path d="M7.5 15h6"/>',
    accent: '<path d="M7.5 11.5h9"/>'                     // 夹内第一条横线
  },
  image: {
    main:   '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/>',
    accent: '<path d="m4 17 5-5 4 4 3-2 4 4"/>'           // 山形折线
  }
};
var TOOL_ICON_COLORS = { doc: '#5856D6', sub: '#0A84FF', magnet: '#FF6B00', folder: '#34C759', image: '#AF52DE' };
function toolboxUsage(){
  return (typeof NfoCore !== 'undefined' && NfoCore.quotaData) ? NfoCore.quotaData(state.tier || 'free') : null;
}
function toolboxIconHtml(key){
  var ico = TOOL_ICONS[key] || TOOL_ICONS.doc;
  var color = TOOL_ICON_COLORS[key] || '#8E8E93';
  /* 主体用 currentColor（由 .tc-icon 的 color 给，深浅色自动跟随）；
     彩色只作用在 accent 这一组线上。颜色直接写进 stroke 属性，不用 CSS 变量
     （SVG 的 presentation attribute 里 var() 不生效）。
     v495：图形放大到 28px，线宽从 1.8 收到 1.7，放大后不至于显得莽。 */
  return '<span class="tc-icon">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
      ico.main +
      '<g stroke="' + color + '">' + ico.accent + '</g>' +
    '</svg></span>';
}
function renderToolbox(){
  var grid = document.getElementById('toolGrid');
  if (!grid || typeof ToolboxCore === 'undefined') return;
  var list = ToolboxCore.visibleTools(state.tier || '', toolboxUsage());
  grid.innerHTML = list.map(function(item){
    var t = item.tool;
    // 卡片 = 图标 + 名称（不显示小字说明）；不可用时右上角角标显示原因（即将上线 / 今日次数已用完）
    var badge = item.ok ? '' : '<span class="tc-soon">' + escapeHtml(item.reason || '即将上线') + '</span>';
    return '<button class="tool-card' + (item.ok ? '' : ' locked') + '" onclick="toolboxOpen(\'' + t.id + '\')">' +
      badge + toolboxIconHtml(t.icon) +
      '<span class="tc-name">' + t.name + '</span>' +
      '</button>';
  }).join('');
}
function openToolbox(){
  renderToolbox();
  switchPage('toolbox');
}
/* 设置页顶部工具图标横排：直接进入各工具（取代原「工具箱」列表行入口） */
function renderSettingsTools(){
  var row = document.getElementById('settingsToolRow');
  if (!row || typeof ToolboxCore === 'undefined') return;
  var list = ToolboxCore.visibleTools(state.tier || '', toolboxUsage());
  var head = document.getElementById('settingsToolsHeading');
  if (head) head.style.display = list.length ? '' : 'none';   // 没有工具时连标题一起收掉
  row.style.display = list.length ? '' : 'none';
  row.innerHTML = list.map(function(item){
    var t = item.tool;
    var badge = item.ok ? '' : '<span class="tc-soon">' + escapeHtml(item.reason || '即将上线') + '</span>';
    return '<button class="settings-tool' + (item.ok ? '' : ' locked') + '" onclick="toolboxOpen(\'' + t.id + '\')">' +
      badge + toolboxIconHtml(t.icon) +
      '<span class="st-name">' + escapeHtml(t.name) + '</span>' +
      '</button>';
  }).join('');
}
function toolboxOpen(id){
  if (typeof ToolboxCore === 'undefined') return;
  var hit = null;
  ToolboxCore.visibleTools(state.tier || '', toolboxUsage()).forEach(function(item){ if (item.tool.id === id) hit = item; });
  if (!hit){ showToast('未知工具', 'error'); return; }
  if (!hit.ok){ showToast(hit.reason || '暂不可用', 'success'); return; }
  switch (hit.tool.page){
    case 'newNfo': openCustomEdit(); return;           // T1 新增 NFO：复用「自定义添加」动线（清空 → 编辑页）
    case 'subtitle': openSubtitlePage(); return;        // T2 字幕下载：独立页（关键词搜索 + 下载到本地）
    case 'magnet': openToolboxMagnet(); return;         // T3 磁力搜索 · 通用版（M3）：不绑影片的关键词搜索页
    case 'tidy115': openTidy(); return;                 // T4 文件整理（M4）：选文件夹 → AI 整理 / 规则整理
    default: showToast('即将上线', 'success'); return;  // 其余在后续接入
  }
}
/* ============================================================
 * 文件整理（M4）：入口页 / 任务列表 / AI 对话 / 规则页
 * ------------------------------------------------------------
 * 纯逻辑（水印清洗 + 规则注册表）在 src/tidy-core.js；本处只做
 * 页面渲染、115 交互（列目录 / 改名）与本地持久化。
 * 会话与任务都存 localStorage：条目少、结构简单，不值得上 IndexedDB。
 * ============================================================ */
var TIDY_FOLDER_KEY = 'nfo_tidy_folder';       // 上次选中的文件夹
var TIDY_WM_KEY = 'nfo_tidy_watermarks';       // 用户编辑过的水印表
var TIDY_TASKS_KEY = 'nfo_tidy_tasks';         // 任务列表（AI 会话 + 规则执行）
var TIDY_CHAT_PREFIX = 'nfo_tidy_chat_';       // 单条会话消息：nfo_tidy_chat_<id>
var TIDY_TASK_MAX = 50;

var tidyState = {
  folder: null,      // { cid, name, path }
  pick: null,        // 文件夹选择器：{ cid, name, stack:[{cid,name}] }
  wm: null,          // 水印列表（内存态，保存才落盘）
  ruleId: 'watermark',
  chatId: null,      // 当前对话任务 id（空 = 草稿态，一次消息都没发）
  chatDraft: null,   // 草稿态消息（没发过消息就返回 → 不建任务、不留记录）
  tree: '',          // 本次会话手动获取到的目录树文本
  json: null,        // 导入的 JSON 清单解析结果 { ok, root, items }
  jsonEntry: false,  // 这次选 JSON 是从入口页点的（选完直接进预览，不回规则页）
  preview: null,     // 预览待执行的 op 列表
  open: {},          // 任务列表展开态 { taskId: true }
  pendingTask: null, // 已开始「读取+计划」但还没点执行的规则任务 id
  pendingKind: null, // 上面这个任务属于哪一类：rule / json / ai（ai 取消时不能删任务，会话要留着）
  treeFetching: false,// 正在获取目录树（防连点）
  chatSending: false, // AI 正在应答（防连发）
  aiPlan: null        // AI 给出的待执行整理清单（用于执行时判定任务类型）
};

function tidyLoad(key, fallback){
  try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return (v == null) ? fallback : v; } catch (e) { return fallback; }
}
function tidyStore(key, val){ try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
function tidyTimeFmt(ts){
  var d = new Date(ts || 0), p = function (n) { return n < 10 ? '0' + n : '' + n; };
  return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function tidySheetOpen(maskId, sheetId){
  var m = document.getElementById(maskId), s = document.getElementById(sheetId);
  if (m) m.classList.add('show');
  if (s) s.classList.add('show');
}
function tidySheetClose(maskId, sheetId){
  var m = document.getElementById(maskId), s = document.getElementById(sheetId);
  if (m) m.classList.remove('show');
  if (s) s.classList.remove('show');
}

/* 路径短显：层级多时折中间（纯逻辑在 TidyCore.pathBrief，这里只加降级兜底） */
function tidyPathBrief(path, maxSeg){
  if (typeof TidyCore !== 'undefined' && TidyCore.pathBrief) return TidyCore.pathBrief(path, maxSeg);
  return String(path == null ? '' : path);
}

/* —— 入口页 —— */
function openTidy(){
  if (!tidyState.folder) tidyState.folder = tidyLoad(TIDY_FOLDER_KEY, null);
  renderTidy();
  switchPage('tidy');
}
function renderTidy(){
  var f = tidyState.folder;
  var btn = document.getElementById('tidyFolderCard');
  var nameEl = document.getElementById('tidyFolderName');
  if (nameEl) nameEl.textContent = f ? tidyPathBrief(f.path || f.name, 2) : '选择要整理的文件夹';
  if (btn) btn.classList.toggle('empty', !f);
  renderTidyTarget();
}
/* 当前目标文件夹的短名（任务标题用，避免一行放不下完整路径） */
function tidyFolderName(){ return tidyState.folder ? (tidyState.folder.name || '未命名') : '未选文件夹'; }
/* 规则 id → 中文名（任务标题用） */
function tidyRuleName(ruleId){
  if (typeof TidyCore === 'undefined' || !TidyCore.RULE_GROUPS) return '规则整理';
  var hit = TidyCore.findRule ? TidyCore.findRule(ruleId) : null;
  if (hit && hit.rule) return hit.rule.name;
  if (hit && hit.name) return hit.name;
  return '规则整理';
}
/* 规则页顶部的「目标文件夹」说明（与入口页共用 tidyState.folder） */
function renderTidyTarget(){
  var el = document.getElementById('tidyTargetName');
  if (!el) return;
  var f = tidyState.folder;
  el.textContent = f ? tidyPathBrief(f.path || f.name, 2) : '未选择，点这里选择';
  el.classList.toggle('empty', !f);
}

/* —— 文件夹选择（115 逐层浏览，选中返回 cid） —— */
function openTidyFolderPicker(){
  ensure115Cookie().then(function (ck){
    if (!ck){ showToast('请先到「设置 → 应用配置 → 115 配置」登录', 'error'); return; }
    tidyState.pick = { cid: '0', name: '根目录', stack: [], page: 0, noMore: false };
    tidyState.pickCache = {};   /* 会话内页缓存随每次打开重置，避免用到旧数据 */
    tidyPickLoad();
    tidySheetOpen('tidyFolderMask', 'tidyFolderSheet');
  });
}
function closeTidyFolderPicker(){ tidySheetClose('tidyFolderMask', 'tidyFolderSheet'); }
/* 每页条数（文件夹 + 文件混排，文件夹在前）。用 115 原生分页，不把整个目录拉下来 */
var TIDY_PICK_PAGE_SIZE = 50;
/* 读一页 → { items, count }；count 是 115 给的总条数（0 = 没给，只能用「本页是否满」推断还有没有） */
function tidyPickFetchPage(cid, page){
  var url = 'https://webapi.115.com/files?cid=' + encodeURIComponent(cid) +
            '&offset=' + (page * TIDY_PICK_PAGE_SIZE) + '&limit=' + TIDY_PICK_PAGE_SIZE + '&show_dir=1';
  return c115Call('read', function (){
    return c115ProxyFetch(url, { headers: { 'X-115-Cookie': state.c115Cookie || '' } });
  }).then(function (res){
    var d = (res && res.d) || {};
    var list = d.data || d.files || [];
    if (!Array.isArray(list)) list = [];
    return { items: list, count: Number(d.count || 0) || 0 };
  });
}
/* 文件体积文本（文件行右侧小字） */
function tidyPickSize(it){
  var n = Number(it && (it.s != null ? it.s : it.size));
  if (!isFinite(n) || n <= 0) return '';
  var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
  while (n >= 1024 && i < u.length - 1){ n = n / 1024; i++; }
  return (i === 0 ? String(Math.round(n)) : n.toFixed(n >= 100 ? 0 : 1)) + ' ' + u[i];
}
var TIDY_PICK_BACK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
var TIDY_PICK_DIR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.1a2 2 0 0 1 1.5.7l1.3 1.5H18a2.5 2.5 0 0 1 2.5 2.5v6.8A2.5 2.5 0 0 1 18 19H5.5A2.5 2.5 0 0 1 3 16.5Z"/></svg>';
var TIDY_PICK_FILE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7.5A1.5 1.5 0 0 0 6 4.5v15A1.5 1.5 0 0 0 7.5 21h9a1.5 1.5 0 0 0 1.5-1.5V7z"/><path d="M14 3v4h4"/></svg>';
/* 渲染一页：文件夹可点下钻，文件置灰只展示（选择器只选文件夹）。
   每页内排序：文件夹在上、文件在下（各自保持 115 原顺序）。 */
function tidyPickListHtml(items, pick, err){
  var html = '';
  if (pick.stack.length){
    html += '<button class="tidy-pick-item" onclick="tidyPickUp()">' +
      '<span class="tpi-ic">' + TIDY_PICK_BACK_SVG + '</span>' +
      '<span class="tpi-name tpi-up">返回上一级</span></button>';
  }
  if (err){ return html + '<div class="tmdb-msg">读取失败：' + escapeHtml(err) + '</div>'; }
  if (!items.length) html += '<div class="tmdb-msg">这个文件夹是空的</div>';
  var sorted = items.slice().sort(function (a, b){
    var da = (a && a.cid && !a.fid) ? 0 : 1, db = (b && b.cid && !b.fid) ? 0 : 1;
    return da - db;
  });
  html += sorted.map(function (it){
    var nm = (it && (it.n || it.name)) || '';
    if (it && it.cid && !it.fid){
      return '<button class="tidy-pick-item" onclick="tidyPickEnter(\'' + escapeAttr(String(it.cid)) + '\',\'' + escapeAttr(nm) + '\')">' +
        '<span class="tpi-ic">' + TIDY_PICK_DIR_SVG + '</span>' +
        '<span class="tpi-name">' + escapeHtml(nm) + '</span>' +
        '<span class="tpi-go"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span></button>';
    }
    var sz = tidyPickSize(it);
    return '<div class="tidy-pick-item disabled">' +
      '<span class="tpi-ic">' + TIDY_PICK_FILE_SVG + '</span>' +
      '<span class="tpi-name">' + escapeHtml(nm) + '</span>' +
      (sz ? '<span class="tpi-size">' + sz + '</span>' : '') + '</div>';
  }).join('');
  return html;
}
/* 底部翻页：只有一页就不显示 */
function tidyPickPagerHtml(pick, page){
  if (!pick.hasMore && page <= 0) return '';
  var total = Number(pick.total || 0);
  var label = total > 0
    ? '第 ' + (page + 1) + ' / ' + Math.max(1, Math.ceil(total / TIDY_PICK_PAGE_SIZE)) + ' 页'
    : '第 ' + (page + 1) + ' 页';
  return '<button class="tpp-btn" onclick="tidyPickPrev()"' + (page <= 0 ? ' disabled' : '') + '>上一页</button>' +
    '<span class="tpp-info">' + label + '</span>' +
    '<button class="tpp-btn" onclick="tidyPickNext()"' + (pick.hasMore ? '' : ' disabled') + '>下一页</button>';
}
/* 真正把一页画上去（total/hasMore 判定 + 列表 + 翻页条） */
function tidyPickPaint(pick, page, items, count, err){
  var listEl = document.getElementById('tidyPickList');
  var pgEl = document.getElementById('tidyPickPager');
  if (!listEl) return;
  pick.total = count;
  pick.hasMore = pick.noMore ? false
    : (count ? (page + 1) * TIDY_PICK_PAGE_SIZE < count : items.length >= TIDY_PICK_PAGE_SIZE);
  listEl.innerHTML = tidyPickListHtml(items, pick, err);
  listEl.scrollTop = 0;
  if (pgEl) pgEl.innerHTML = tidyPickPagerHtml(pick, page);
}
function tidyPickLoad(){
  var listEl = document.getElementById('tidyPickList');
  var pathEl = document.getElementById('tidyPickPath');
  var pgEl = document.getElementById('tidyPickPager');
  var pick = tidyState.pick;
  if (!listEl || !pick) return;
  var page = pick.page || 0;
  var trail = pick.stack.map(function (s) { return s.name; }).concat([pick.name]).join('/');
  if (pathEl) pathEl.textContent = tidyPathBrief(trail, 3);
  if (pgEl) pgEl.innerHTML = '';
  /* 会话内页缓存：看过的文件夹/页码即时回显，进退与翻页零等待（卡顿的主因是每次都白屏等网络） */
  var cache = tidyState.pickCache || (tidyState.pickCache = {});
  var c = cache[pick.cid];
  if (c && c.pages && c.pages[page]){
    tidyPickPaint(pick, page, c.pages[page], c.count, '');
    return;
  }
  /* 没看过才真正去取：旧内容保留只调暗（不再整页换成「正在读取…」，消除闪一下的卡顿感） */
  listEl.classList.add('loading');
  tidyPickFetchPage(pick.cid, page).then(function (r){
    cache[pick.cid] = { pages: (c && c.pages) || {}, count: r.count };
    cache[pick.cid].pages[page] = r.items;
    /* 翻过头了（末页刚好被翻走）→ 退回上一页，并记住没有下一页 */
    if (!r.items.length && page > 0){
      delete cache[pick.cid].pages[page];
      pick.page = page - 1; pick.noMore = true; tidyPickLoad(); return;
    }
    tidyPickPaint(pick, page, r.items, r.count, '');
  }).catch(function (e){
    tidyPickPaint(pick, page, [], 0, (e && e.message) || '网络错误');
  }).then(function (){
    listEl.classList.remove('loading');
  });
}
/* 翻页 */
function tidyPickGo(page){
  var pick = tidyState.pick;
  if (!pick || page < 0) return;
  pick.page = page;
  tidyPickLoad();
}
function tidyPickPrev(){ var p = tidyState.pick; if (p && (p.page || 0) > 0) tidyPickGo(p.page - 1); }
function tidyPickNext(){ var p = tidyState.pick; if (p && p.hasMore) tidyPickGo((p.page || 0) + 1); }
function tidyPickEnter(cid, name){
  var pick = tidyState.pick;
  if (!pick) return;
  pick.stack.push({ cid: pick.cid, name: pick.name });
  pick.cid = String(cid); pick.name = name;
  pick.page = 0; pick.noMore = false;
  tidyPickLoad();
}
function tidyPickUp(){
  var pick = tidyState.pick;
  if (!pick || !pick.stack.length) return;
  var prev = pick.stack.pop();
  pick.cid = prev.cid; pick.name = prev.name;
  pick.page = 0; pick.noMore = false;
  tidyPickLoad();
}
function tidyPickHere(){
  var pick = tidyState.pick;
  if (!pick) return;
  var path = pick.stack.map(function (s) { return s.name; }).concat([pick.name]).join('/');
  tidyState.folder = { cid: pick.cid, name: pick.name, path: pick.name === '根目录' ? '网盘根目录' : path };
  tidyStore(TIDY_FOLDER_KEY, tidyState.folder);
  closeTidyFolderPicker();
  renderTidy();
  showToast('已选择：' + tidyState.folder.name, 'success');
}

/* —— 任务列表 —— */
function tidyTasks(){ var l = tidyLoad(TIDY_TASKS_KEY, []); return Array.isArray(l) ? l : []; }
function tidySaveTasks(list){ tidyStore(TIDY_TASKS_KEY, (list || []).slice(0, TIDY_TASK_MAX)); }
/* 建任务。title = 最终定位的文件夹名；stepsKind 决定步骤模板（rule / json / ai） */
function tidyNewTask(type, title, stepsKind){
  var list = tidyTasks();
  var kind = stepsKind || type;
  var task = {
    id: 't' + Date.now() + Math.floor(Math.random() * 1000),
    type: type,                         // 'ai' | 'rule'
    stepsKind: kind,
    title: title || tidyFolderName(),
    folderCid: tidyState.folder ? tidyState.folder.cid : '',
    folderPath: tidyState.folder ? (tidyState.folder.path || tidyState.folder.name) : '',
    state: 'run',                       // run | done | fail
    detail: '',
    steps: (typeof TidyCore !== 'undefined' && TidyCore.newSteps) ? TidyCore.newSteps(kind) : [],
    at: Date.now()
  };
  list.unshift(task);
  tidySaveTasks(list);
  return task;
}
function tidyUpdateTask(id, patch){
  var list = tidyTasks();
  for (var i = 0; i < list.length; i++){
    if (list[i].id === id){ for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) list[i][k] = patch[k]; break; }
  }
  tidySaveTasks(list);
}
function tidyTaskGet(id){
  var list = tidyTasks();
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}
/* 更新某任务的一步；state 用 hit==='idle'|'running'|'ok'|'fail'|'skip'（与 pure 层一致） */
function tidyTaskStep(id, key, state, msg){
  var list = tidyTasks();
  for (var i = 0; i < list.length; i++){
    if (list[i].id !== id) continue;
    if (!list[i].steps) list[i].steps = [];
    for (var j = 0; j < list[i].steps.length; j++){
      if (list[i].steps[j].key === key){
        list[i].steps[j].state = state;
        list[i].steps[j].at = Date.now();
        if (msg !== undefined) list[i].steps[j].msg = msg;
        break;
      }
    }
    break;
  }
  tidySaveTasks(list);
  if (currentPage === 'tidy-tasks') renderTidyTasks();
  if (currentPage === 'tidy-json') renderTidyJsonList();
}
function tidyTaskToggle(id){
  tidyState.open = tidyState.open || {};
  tidyState.open[id] = !tidyState.open[id];
  renderTidyTasks();
  renderTidyJsonList();
}
function tidyTaskRemove(id){
  tidySaveTasks(tidyTasks().filter(function (t){ return t.id !== id; }));
  try { localStorage.removeItem(TIDY_CHAT_PREFIX + id); } catch (e) {}
  renderTidyTasks();
  renderTidyJsonList();
}
function openTidyTasks(){ renderTidyTasks(); switchPage('tidy-tasks'); }
function renderTidyTasks(){
  var box = document.getElementById('tidyTaskList');
  if (!box) return;
  var list = tidyTasks();
  if (!list.length){ box.innerHTML = '<div class="tidy-empty">还没有整理任务。<br>从「AI 整理」或「规则整理」开始吧。</div>'; return; }
  var open = tidyState.open || {};
  box.innerHTML = list.map(function (t){
    var isAi = t.type === 'ai';
    var color = isAi ? '#5856D6' : '#FF9500';
    /* AI 任务用文字「AI」当图标；规则 / JSON 任务用列表图标 */
    var iconHtml = isAi
      ? '<span class="ttk-ai">AI</span>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>';
    var stateCls = t.state === 'done' ? 'done' : (t.state === 'fail' ? 'fail' : 'run');
    var stateTx = t.state === 'done' ? '已完成' : (t.state === 'fail' ? '失败' : '进行中');
    var expanded = !!open[t.id];
    /* 折叠态：类型图标 + 标题（最终定位的文件夹）+ 状态 + 箭头，就一行 */
    var head = '<div class="tidy-task-head" onclick="tidyTaskToggle(\'' + t.id + '\')">' +
      '<span class="ttk-icon" style="background:' + color + ';">' + iconHtml + '</span>' +
      '<span class="tidy-task-title">' + escapeHtml(t.title) + '</span>' +
      '<span class="tti-state ' + stateCls + '">' + stateTx + '</span>' +
      '<svg class="tidy-task-arrow' + (expanded ? ' on' : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' +
      '</div>';
    if (!expanded) return '<div class="tidy-task">' + head + '</div>';
    var steps = t.steps || [];
    /* 展开态：分隔线下方第一行是完整路径，然后才是步骤流 */
    var body = '<div class="tidy-task-body">' +
      '<div class="tidy-task-path">' + escapeHtml(t.folderPath || '未记录路径') + '</div>' +
      (steps.length ? '<div class="tidy-steps">' + steps.map(tidyStepHtml).join('') + '</div>' : '') +
      '</div>';
    var ops = '<div class="tidy-task-ops">' +
      (isAi ? '<button class="op-chat" onclick="tidyTaskChat(\'' + t.id + '\')">进入对话</button>' : '') +
      '<button onclick="tidyTaskRemove(\'' + t.id + '\')">删除</button>' +
      '</div>';
    return '<div class="tidy-task expanded">' + head + body + ops + '</div>';
  }).join('');
}
function tidyStepHtml(s){
  var dot = (s.state === 'ok') ? '✓' : (s.state === 'fail') ? '!' : (s.state === 'skip') ? '–' : '';
  var dotCls = (s.state === 'running') ? 'run' : s.state;
  var label = s.label + (s.state === 'running' ? '…' : '');
  return '<div class="auto-step">' +
    '<div class="as-dot ' + dotCls + '">' + dot + '</div>' +
    '<div class="as-body">' +
    '<div class="as-label' + (s.state === 'idle' ? ' dim' : '') + '">' + escapeHtml(label) +
    (s.at ? '<span class="as-time">' + tidyTimeFmt(s.at) + '</span>' : '') + '</div>' +
    (s.msg ? '<div class="as-msg' + (s.state === 'fail' ? ' err' : '') + '">' + escapeHtml(s.msg) + '</div>' : '') +
    '</div></div>';
}
/* AI 任务：展开体的「进入对话」入口 */
function tidyTaskChat(id){
  var t = tidyTaskGet(id);
  if (!t){ showToast('任务不存在', 'error'); return; }
  openTidyChat(id);
}

/* —— AI 对话 ——
   会话生命周期：从入口进 = 草稿态（不建任务）；发出第一条消息才落盘成任务；
   返回时若一次都没发过消息，就什么都不留。带 taskId 进来 = 回到任务列表里的旧会话。 */
function tidyChatLoad(id){ return tidyLoad(TIDY_CHAT_PREFIX + id, []); }
function tidyChatStore(id, msgs){ tidyStore(TIDY_CHAT_PREFIX + id, msgs || []); }
function tidyChatMsgs(){
  return tidyState.chatId ? tidyChatLoad(tidyState.chatId) : (tidyState.chatDraft || []);
}
function tidyChatSetMsgs(msgs){
  if (tidyState.chatId) tidyChatStore(tidyState.chatId, msgs);
  else tidyState.chatDraft = msgs;
}
function openTidyChat(taskId){
  if (taskId){
    var t = tidyTaskGet(taskId);
    if (!t){ showToast('会话不存在', 'error'); return; }
    tidyState.chatId = t.id;
    tidyState.chatDraft = null;
  } else {
    /* 草稿态：还没发消息，不占任务列表 */
    tidyState.chatId = null;
    tidyState.chatDraft = [
      { role: 'sys', text: tidyState.folder ? ('目标文件夹：' + (tidyState.folder.path || tidyState.folder.name)) : '尚未选择文件夹（可先返回选择）' },
      { role: 'ai', text: '① 点右上角「获取目录树」，把当前文件夹的结构读出来；② 告诉我你想怎么整理（比如「把文件名里的站点水印清掉」「番号统一大写」「按剧集分季」）；③ 聊满意后点下方「确认结果」，我才会生成整理清单。' }
    ];
  }
  tidyState.tree = '';
  tidyState.chatSending = false;
  var titleEl = document.getElementById('tidyChatTitle');
  if (titleEl) titleEl.textContent = tidyFolderName();
  renderTidyChat();
  switchPage('tidy-chat');
}
/* 返回：回文件整理入口页；没发过消息就不留记录 */
function tidyChatBack(){
  var id = tidyState.chatId;
  if (id){
    var hasMe = tidyChatLoad(id).some(function (m){ return m && m.role === 'me'; });
    if (!hasMe) tidyTaskRemove(id);
  }
  tidyState.chatId = null;
  tidyState.chatDraft = null;
  tidyState.tree = '';
  openTidy();
}
var tidyPlanRegistry = {};   /* mi（消息下标）→ 该卡片对应的 plan 对象；确保「导出」抓的永远和卡片显示的是同一份 */
function renderTidyChat(){
  var box = document.getElementById('tidyChatScroll');
  if (!box) return;
  tidyPlanRegistry = {};
  box.innerHTML = tidyChatMsgs().map(function (m, mi){
    if (!m) return '';
    if (m.role === 'tree'){
      /* 目录树本身太长，气泡里只放一行摘要卡片；点卡片看完整结构（完整文本留 m.text，发送时随请求带给 AI） */
      var tlines = m.lines || 0;
      return '<div class="tidy-msg plan tree" onclick="tidyTreePreview(' + mi + ')">' +
        '<span class="tp-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 12h18"/></svg></span>' +
        '<span class="tp-body"><b class="tp-tx">目录树 · ' + tlines + ' 行</b>' +
        '<small class="tp-sub">点击查看完整目录结构</small></span>' +
        '<span class="tp-go"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>' +
        '</div>';
    }
    if (m.role === 'plan'){
      /* 清单不铺在聊天里，收成一张可点的小卡片（像附件文件）：点开 = 预览并执行。
         卡片带上自己在消息里的位置 mi —— 一段对话出过多批清单时，每张卡都能回看自己的那份。
         同时把 plan 记进注册表，导出按钮直接按 mi 取，绝不会错位成别的批次。 */
      tidyPlanRegistry[mi] = m.plan;
      var n = (m.plan && m.plan.items) ? m.plan.items.length : (m.count || 0);
      var total = (m.plan && m.plan.total) ? m.plan.total : n;
      var more = total > n ? (total - n) : 0;
      var sub = more ? ('共 ' + total + ' 项，还有 ' + more + ' 项未列出 · 点开预览') : '点击预览，可逐项改名后执行';
      return '<div class="tidy-msg plan" onclick="tidyAiPlanOpen(' + mi + ')">' +
        '<span class="tp-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6.5A2.5 2.5 0 0 0 4 4.5v15A2.5 2.5 0 0 0 6.5 22h11a2.5 2.5 0 0 0 2.5-2.5V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg></span>' +
        '<span class="tp-body"><b class="tp-tx">整理方案 · ' + n + ' 项</b><small class="tp-sub">' + sub + '</small></span>' +
        '<button class="tp-dl" onclick="tidyPlanExport(event,' + mi + ')">导出</button>' +
        '<span class="tp-go"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>' +
        '</div>';
    }
    /* 自动补齐这类消息是 App 代发的，按系统提示样式显示，不伪装成用户自己说的话 */
    var cls = m.role === 'me' ? (m.auto ? 'sys' : 'me') : (m.role === 'ai' ? 'ai' : 'sys');
    var txt = String((m.auto && m.disp) ? m.disp : (m.text == null ? '' : m.text));
    if (!txt.trim()) return '';                              /* 空消息不渲染，避免出现一条空白行 */
    /* AI 回复里的 ```json 清单不进气泡（清单另以卡片呈现），气泡只留人话 */
    if (m.role === 'ai' && typeof TidyCore !== 'undefined' && TidyCore.stripJsonBlock){
      txt = TidyCore.stripJsonBlock(txt);
      if (!txt) return '';
    }
    if (m.role !== 'me') txt = txt.replace(/\n{2,}/g, '\n'); /* AI / 系统消息里的连续空行压掉 */
    return '<div class="tidy-msg ' + cls + '">' + escapeHtml(txt) + '</div>';
  }).join('');
  box.scrollTop = box.scrollHeight;
  tidyConfirmLabel();
}
function tidyChatAppend(msg){
  var msgs = tidyChatMsgs();
  msgs.push(msg);
  tidyChatSetMsgs(msgs);
  renderTidyChat();
}
/* —— 目录树卡片预览（点卡片，底部弹窗看完整目录结构，可复制） —— */
function tidyTreePreview(mi){
  var msgs = tidyChatMsgs();
  var m = msgs[mi];
  if (!m || m.role !== 'tree'){ return; }
  var text = typeof m.text === 'string' ? m.text : '';
  var lines = m.lines || 0;
  var title = document.getElementById('tidyTreeTitle');
  var pre = document.getElementById('tidyTreeText');
  if (title) title.textContent = '目录树 · ' + lines + ' 行';
  if (pre) pre.textContent = text;
  tidySheetOpen('tidyTreeMask', 'tidyTreeSheet');
}
function closeTidyTreePreview(){
  tidySheetClose('tidyTreeMask', 'tidyTreeSheet');
}
function tidyTreeCopy(){
  var pre = document.getElementById('tidyTreeText');
  if (!pre) return;
  try { navigator.clipboard.writeText(pre.textContent); showToast('目录树已复制', 'success'); }
  catch (e){ showToast('复制失败', 'error'); }
}
/* 就地替换第 idx 条（用于「正在…」这类会被结果覆盖的占位消息） */
function tidyChatReplace(idx, msg){
  var msgs = tidyChatMsgs();
  if (idx < 0 || idx >= msgs.length) msgs.push(msg); else msgs[idx] = msg;
  tidyChatSetMsgs(msgs);
  renderTidyChat();
}
/* ================= 获取目录树（用户手动触发）=================
   只走 115 官方「导出目录树」接口：
     ① POST webapi.115.com/files/export_dir  { file_ids, target=U_1_0 }  → export_id
     ② GET  同地址 ?export_id= 轮询 → { file_id, file_name, pick_code }
     ③ GET  webapi.115.com/files/download?pickcode= → 115 一般回 JSON（里面给 file_url），
        据此再取原始字节；个别情况直接回字节 —— 两种形态都认。产物是 UTF-16，自行解码。
     ④ 下载结束（成功或失败）之后才把产物删掉（丢回收站，可恢复），免得根目录堆「目录树.txt」
   ⚠️ ③ 必须早于 ④：先删再下 = 下载那一刻产物已进回收站，115 回
      {state:false,msg:"文件不存在或已删除",msg_code:70005}（v303 之前就是这个顺序 bug）。
   注意：115 同一时间只允许一个导出任务，且超时不会自动取消 —— 失败就如实报错、让用户稍后重试，
   不做「逐层递归读取」的兜底（那条路风控高、对大库也慢）。 */
var TIDY_TREE_POLL_MS = 3000;   // 轮询间隔（放慢到 3s：导出是异步任务，没必要 2s 一探）
var TIDY_TREE_POLL_MAX = 30;    // 最多轮询 30 次（约 90 秒）
var TIDY_TREE_CHAR_CAP = 20000; // 发给 AI 的目录树字符上限（服务端还会再兜一层）

/* ① 提交导出任务 → export_id */
function tidyExportStart(cid){
  return auto115Post('https://webapi.115.com/files/export_dir',
    'file_ids=' + encodeURIComponent(cid || '0') + '&target=' + encodeURIComponent('U_1_0')
  ).then(function (res){
    var d = (res && res.d) || {};
    var eid = d.export_id || (d.data && d.data.export_id);
    if (!eid) throw new Error('提交导出任务被拒绝：' + (d.error || d.msg || '115 未返回 export_id') + (d.msg_code ? '（' + d.msg_code + '）' : ''));
    return String(eid);
  });
}
/* ② 轮询导出状态 → { pickCode, fileId, fileName } */
function tidyExportPoll(eid, left){
  var url = 'https://webapi.115.com/files/export_dir?export_id=' + encodeURIComponent(eid);
  return c115Call('read', function (){
    return c115ProxyFetch(url, { headers: { 'X-115-Cookie': state.c115Cookie || '' } });
  }).then(function (res){
    var d = (res && res.d) || {};
    var info = d.data || d;
    if (info && (info.pick_code || info.pickcode)) {
      return { pickCode: String(info.pick_code || info.pickcode), fileId: String(info.file_id || ''), fileName: String(info.file_name || '') };
    }
    /* 115 明确回绝（state:false / 带 msg）→ 当场如实报错，不白等两分半。
       正常「任务进行中」是 state:true + data 为空，会继续往下轮询。 */
    if (d && (d.state === false || d.state === 0) && (d.msg || d.error)){
      var m0 = String(d.msg || d.error);
      /* 那句话本身表示「还在跑」就继续轮询（别把正常流程误判成失败） */
      if (!/进行中|处理中|导出中|等待|正在|请稍/.test(m0)){
        throw new Error('115：' + m0 + (d.msg_code ? '（' + d.msg_code + '）' : ''));
      }
    }
    if (left <= 0) throw new Error('导出超时：115 后台导出没在两分半内完成，稍后再点一次（同一时间只允许一个导出任务）');
    return c115Sleep(TIDY_TREE_POLL_MS).then(function (){ return tidyExportPoll(eid, left - 1); });
  });
}
/* 取任意地址的原始字节（115 给的 CDN 下载地址也走同一条代理通道）。
   115 的 CDN 会按「像不像浏览器」拦截服务器侧下载，且常见甩一个空 body 的 403。
   逐一试不同伪装组合，命中即止（读请求风控低，失败才继续）：
     ① 浏览器 UA + 去 Referer（代理默认可能是 Node UA，被 CDN 当爬虫）
     ② 浏览器 UA + 带 115 的 Referer/Origin（部分 CDN 要求同源来源）
     ③ 浏览器 UA + 去 Referer + 不带 Cookie（部分 CDN 拒绝携带 webapi Cookie 的请求） */
function tidyExportFetchBytes(url){
  var UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  var ck = state.c115Cookie || '';
  var plans = [
    { ck: true,  opts: { raw: true, noRef: true, ua: UA } },
    { ck: true,  opts: { raw: true, ua: UA, xs: { 'Referer': 'https://115.com/', 'Origin': 'https://115.com' } } },
    { ck: false, opts: { raw: true, noRef: true, ua: UA } }
  ];
  function go(i){
    if (i >= plans.length){
      var e = new Error('115 CDN 仍拒绝（已试 UA / 115 来源 / 去 Cookie 三种方式）');
      e.status = 403;
      throw e;
    }
    var p = plans[i];
    var opts = { raw: true, noRef: p.opts.noRef, ua: p.opts.ua };
    if (p.opts.xs) opts.xs = p.opts.xs;
    if (p.ck) opts.headers = { 'X-115-Cookie': ck };
    return c115Call('read', function (){ return c115ProxyFetch(url, opts); })
      .then(function (res){
        var u8 = (res && res.bytes) || new Uint8Array(0);
        if (u8.length) return u8;
        throw new Error('空响应');
      })
      .catch(function (){ return go(i + 1); });
  }
  return go(0);
}
/* ③ 按提取码取产物内容 → 文本。
   115 的 files/download 正常回 JSON（{state:true,file_url:"…"}），异常也回 JSON
   （{state:false,msg,msg_code}）；个别情况下直接回文件字节。三种都认：
     · 给地址 → 顺地址取字节   · 明确拒绝 → 如实抛出 115 的中文原因   · 就是字节 → 直接用 */
function tidyExportDownload(pickCode){
  return c115Call('read', function (){
    return c115ProxyFetch('https://webapi.115.com/files/download?pickcode=' + encodeURIComponent(pickCode),
      { headers: { 'X-115-Cookie': state.c115Cookie || '' }, raw: true, noRef: true });
  }).then(function (res){
    var u8 = (res && res.bytes) || new Uint8Array(0);
    if (!u8.length) throw new Error('115 没返回内容（下载产物为空）');
    var head = '';
    try { head = new TextDecoder('utf-8').decode(u8.subarray(0, Math.min(u8.length, 400))); } catch (_){ head = ''; }
    if (/^\s*[\[{]/.test(head)){
      var j = null;
      try { j = JSON.parse(new TextDecoder('utf-8').decode(u8)); } catch (_){ j = null; }
      var u = (j && (j.file_url || (j.data && (j.data.file_url || j.data.url)))) || '';
      if (u) return tidyStep(tidyExportFetchBytes(u), '按下载地址取字节');
      var why = (j && (j.msg || j.error)) || '没给下载地址';
      throw new Error('115 拒绝提供下载：' + why + ((j && j.msg_code) ? '（' + j.msg_code + '）' : ''));
    }
    return u8;   // 直接就是文件内容
  }).then(function (u8){
    if (!u8.length) throw new Error('下载到的目录树是空的');
    var txt = (typeof TidyCore !== 'undefined' && TidyCore.decodeTreeBytes)
      ? TidyCore.decodeTreeBytes(u8)
      : new TextDecoder('utf-16le').decode(u8);
    if (!txt) {
      var sniff = (function(){ try { return new TextDecoder('utf-16le').decode(u8).replace(/\s+/g,' ').slice(0,160).trim(); } catch(e){ return ''; } })();
      throw new Error('目录树解码失败' + (sniff ? '（UTF-16LE 试解开头：' + sniff + '）' : ''));
    }
    return txt;
  });
}
/* ④ 删掉导出产物（失败不影响主流程；走回收站，可恢复） */
function tidyExportCleanup(fileId){
  if (!fileId) return;
  auto115Post('https://webapi.115.com/rb/delete', 'fid=' + encodeURIComponent(fileId) + '&pid=0')
    .catch(function (){ /* 删不掉就留着，不打扰用户 */ });
}
/* 真实树 → 文本。不再走「拍平成导出格式 → 再启发式解析」的老路（那次来回会靠
   「有无子节点」反推目录、靠缩进猜层级，文件/空目录会误判、层级猜错兄弟全挂错父级）。
   递归列目录时手里就有真实 dir 标记（来自 115 接口），直接渲染，永不变形。
   规模自适应：默认完整渲染（不按深度折叠）；只有大到超出字符上限，才按节点预算逐步收紧。 */
function tidyTreeFromNode(root){
  var T = (typeof TidyCore !== 'undefined') ? TidyCore : null;
  if (!T || !T.renderTreeText) return { text: '', count: 0 };
  var caps = [999999, 4000, 2500, 1600, 1000, 700, 500, 350, 250, 160, 100, 60];
  var text = '';
  for (var i = 0; i < caps.length; i++){
    var tr = T.trimTree(root, { maxDepth: TIDY_TREE_MAX_DEPTH + 1, maxNodes: caps[i] });
    text = T.renderTreeText(tr, { maxLines: 4000 }) || '';
    if (text.length <= TIDY_TREE_CHAR_CAP) break;
  }
  if (text.length > TIDY_TREE_CHAR_CAP) text = text.slice(0, TIDY_TREE_CHAR_CAP) + '\n…（已截断）';
  return { text: text, count: T.countNodes(root) };
}

/* 给每一步的失败加上步骤名，便于用户一眼看出卡在「提交/轮询/下载」哪一步 */
function tidyStep(p, label){
  return Promise.resolve(p).catch(function (e){
    var msg = (e && e.message) ? e.message : '网络错误';
    var err = new Error(label + '失败：' + msg);
    if (e && e.status) err.status = e.status;
    if (e && e.body) err.body = e.body;
    throw err;
  });
}

/* ================= 目录树获取（B 方案：递归列目录拼树，绕开 CDN 403） ================= */
var TIDY_TREE_MAX_FILES = 10000;  // 收集到的文件总数上限（只影响记进树的文件名数量，不增加请求）
var TIDY_TREE_MAX_DIRS  = 300;    // 递归钻取的目录数上限（= 请求次数上限，直接决定耗时与风控姿态）
var TIDY_TREE_MAX_DEPTH = 8;      // 递归深度上限
var TIDY_TREE_MAX_NODES = 12000;  // 总节点（目录 + 文件）兜底上限，须 ≥ 文件上限才不会被提前截断
/* 获取目录树：递归列目录拼树，绕开 115 的 CDN 文件下载（机房 IP 被 403 拦） */
function tidyTreeFetch(){
  if (!tidyState.folder){ showToast('请先选择要整理的文件夹', 'error'); return; }
  if (!(state.c115Cookie || '')){ showToast('请先到「设置 → 应用配置 → 115 配置」登录', 'error'); return; }
  if (tidyState.treeFetching) return;
  tidyState.treeFetching = true;
  var id = tidyState.chatId;
  if (id) tidyTaskStep(id, 'tree', 'running', '正在获取');
  var btn = document.getElementById('tidyTreeBtn');
  if (btn){ btn.disabled = true; btn.textContent = '获取中…'; }
  var idx = tidyChatMsgs().length;
  tidyChatAppend({ role: 'sys', text: '正在逐层读取目录…' });
  function say(t){ tidyChatReplace(idx, { role: 'sys', text: t }); }
  function finish(){
    tidyState.treeFetching = false;
    if (btn){ btn.disabled = false; btn.textContent = '获取目录树'; }
  }
  /* 递归列目录自己拼树：彻底绕开 115 的 CDN 文件下载（机房 IP 被 403 拦）。
     复用 auto115ListDirAll（已走防风控节流闸，所有 115 请求串行 0.35s 间隔）。
     硬上限防超大目录卡死/过慢：文件 10000 / 目录 300 / 深度 8。
     目录数 = 请求次数，直接决定耗时与「批量遍历」的风控姿态；文件数只影响记进树的文件名，不增加请求。 */
  function isDirItem(it){ return !it.fid; }
  var stats = { files: 0, nodes: 0, dirs: 0, omitted: 0, truncated: false };
  function rec(cid, name, depth){
    if (stats.truncated || depth > TIDY_TREE_MAX_DEPTH) return Promise.resolve(null);
    if (stats.dirs >= TIDY_TREE_MAX_DIRS) { stats.omitted++; return Promise.resolve(null); }
    stats.dirs++; stats.nodes++;
    var node = { name: name, dir: true, children: [] };
    return auto115ListDirAll(cid, 12000).then(function (list){
      var dirs = [], files = [];
      for (var i = 0; i < list.length; i++){
        var it = list[i], nm = it.n || it.name || '';
        if (!nm) continue;
        if (isDirItem(it)){
          if (stats.dirs < TIDY_TREE_MAX_DIRS && depth + 1 <= TIDY_TREE_MAX_DEPTH) dirs.push({ cid: it.cid || it.fid, nm: nm });
          else stats.omitted++;
        } else if (stats.files < TIDY_TREE_MAX_FILES){
          files.push(nm); stats.files++;
        } else { stats.omitted++; stats.truncated = true; }
      }
      var chain = Promise.resolve();
      dirs.forEach(function (d){
        chain = chain.then(function (){
          if (stats.truncated) return;
          return rec(d.cid, d.nm, depth + 1).then(function (child){ if (child) node.children.push(child); },
            function (){ /* 单个目录读取失败不致命，继续 */ });
        });
      });
      return chain.then(function (){
        for (var j = 0; j < files.length; j++){
          if (stats.nodes >= TIDY_TREE_MAX_NODES){ stats.truncated = true; break; }
          node.children.push({ name: files[j], dir: false, children: [] });
          stats.nodes++;
        }
        if (stats.truncated) node.note = '…（已达上限，还有约 ' + stats.omitted + ' 项未列出）';
        return node;
      });
    }, function (){ node.note = '读取失败'; return node; });
  }
  say('正在逐层读取目录（最多约 ' + TIDY_TREE_MAX_FILES + ' 个文件）…');
  rec(tidyState.folder.cid, tidyState.folder.name || '根目录', 0).then(function (root){
    if (!root) throw new Error('递归读取目录树失败（目录可能为空或无权访问）');
    say('已读取 ' + stats.dirs + ' 个目录、' + stats.files + ' 个文件' + (stats.truncated ? '（已达上限，部分未列出）' : '') + '，正在生成目录树…');
    var r = tidyTreeFromNode(root);
    if (!r.text) throw new Error('目录树解析结果为空（' + (stats.files + stats.dirs) + ' 项，但未产出可读文本）');
    var lines = r.text.split('\n').length;
    tidyState.tree = r.text;
    say('读取完成：共 ' + stats.dirs + ' 个目录、' + stats.files + ' 个文件' + (stats.truncated ? '（已截断到上限）' : '，结构完整未折叠'));
    /* 同一会话只留最新一份目录树，反复获取时不会越堆越多 */
    var msgs = tidyChatMsgs().filter(function (m){ return m && m.role !== 'tree'; });
    msgs.push({ role: 'tree', text: r.text, lines: lines });
    tidyChatSetMsgs(msgs);
    renderTidyChat();
    if (id) tidyTaskStep(id, 'tree', 'ok', lines + ' 行');
    showToast('目录树已就绪（' + lines + ' 行）', 'success');
    finish();
  }).catch(function (e){
    var m = (e && e.message) || '网络错误';
    /* 只在真正跟「导出任务」有关时才加那句提示（以前无脑追加，会把编码/权限类失败也说成任务占用） */
    var hint = /导出|任务|频繁/.test(m) ? '\n（115 同一时间只允许一个导出任务，稍等一会儿再点一次）' : '';
    say('获取失败：' + m + hint);
    if (id) tidyTaskStep(id, 'tree', 'fail', m);
    showToast('获取目录树失败：' + m, 'error');
    finish();
  });
}
/* 本次会话的目录树文本：优先内存，其次从会话里最后一条 tree 消息取回
   （从任务列表回到旧会话时内存是空的，靠这条回捞） */
function tidyCurrentTree(){
  if (tidyState.tree) return tidyState.tree;
  var msgs = tidyChatMsgs(), hit = '';
  for (var i = 0; i < msgs.length; i++) if (msgs[i] && msgs[i].role === 'tree') hit = msgs[i].text || '';
  return hit;
}
/* AI 整理请求：把「目录树 + 目标文件夹 + 整段对话」一起发给 Worker 的 /ai/tidy。
   无状态多轮：每轮都把完整 messages 带回去，服务端不存会话。 */
function tidyAiRequest(){
  var base = (state.magnetWorker || DEFAULT_WORKER || '').replace(/\/+$/, '');
  if (!base) return Promise.reject(new Error('未配置 Worker 代理地址'));
  var hist = tidyChatMsgs().filter(function (m){ return m && (m.role === 'me' || m.role === 'ai'); })
    .map(function (m){ return { role: m.role === 'me' ? 'user' : 'assistant', content: m.text }; });
  if (!hist.length || hist[hist.length - 1].role !== 'user') return Promise.reject(new Error('没有可发送的内容'));
  /* v504：提示词由客户端单点提供（含目标文件夹与目录树），Worker 只做校验与转发 */
  var tidyFolder = tidyState.folder ? (tidyState.folder.path || tidyState.folder.name) : '';
  var tidyTree = tidyCurrentTree();
  var tidySys = NfoCore.AI_PROMPTS.tidy
    + '\n\n【目标文件夹】' + (tidyFolder || '（未命名）')
    + '\n【目录树】\n' + (tidyTree || '（用户还没获取目录树，请先提醒他点右上角「获取目录树」）');
  var payload = {
    prompt: tidySys.slice(0, 32000),
    messages: hist
  };
  return getActivationCode().then(function (code){
    var url = base + '/ai/tidy' + (code ? ('?code=' + encodeURIComponent(code)) : '');
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store'
    });
  }).then(function (r){ return r.json(); }).then(function (d){
    if (d && d.error) throw new Error(d.error);
    if (!d || !d.ok) throw new Error('整理服务没有正常返回');
    return d;
  });
}
function tidyChatSend(){
  var inp = document.getElementById('tidyChatInput');
  if (!inp) return;
  var text = (inp.value || '').trim();
  if (!text) return;
  inp.value = '';
  tidyChatSendText(text);
}
/* 自动补齐：AI 分批给清单时，剩余只剩少许就不再让用户手点「继续」——
   自动再问一轮并并进同一张卡片。剩余很多（或连补两轮还没完）才交回人工决定。 */
var TIDY_AUTO_MERGE_MAX = 20;    /* 剩余不超过这么多条：自动补齐，不再显示「继续出下一批」 */
var TIDY_AUTO_ROUNDS_MAX = 2;    /* 最多自动补两轮，防模型一直报「还有几项」时反复发请求 */

/* 真正发一条（输入框「发送」与输入框上方「确认结果」共用）
   opts.auto / opts.mergeMi：App 代发的「继续」，结果并进 mergeMi 那张已有方案卡 */
function tidyChatSendText(text, opts){
  opts = opts || {};
  text = String(text || '').trim();
  if (!text) return;
  if (tidyState.chatSending){ showToast('AI 正在回答，稍等一下', 'info'); return; }
  var msgs = tidyChatMsgs();
  msgs.push({ role: 'me', text: text, auto: !!opts.auto, disp: opts.disp || '' });
  /* 第一条消息发出时才真正建任务（此前返回 = 不留任何记录） */
  if (!tidyState.chatId){
    var task = tidyNewTask('ai', tidyFolderName(), 'ai');
    tidyState.chatId = task.id;
    tidyState.chatDraft = null;
    if (tidyCurrentTree()) tidyTaskStep(task.id, 'tree', 'ok', '');
    tidyTaskStep(task.id, 'chat', 'running', '');
  }
  tidyChatSetMsgs(msgs);
  tidyUpdateTask(tidyState.chatId, { detail: (opts.auto && opts.disp) ? opts.disp : text.slice(0, 40) });
  renderTidyChat();

  var cid = tidyState.chatId;
  var idx = tidyChatMsgs().length;
  tidyChatAppend({ role: 'sys', text: 'AI 正在思考…' });
  tidyState.chatSending = true;
  var sendBtn = document.getElementById('tidyChatSendBtn');
  if (sendBtn) sendBtn.disabled = true;
  tidyConfirmLabel();

  var autoNext = null;   /* 需要自动补齐时，等本轮收尾（状态复位）后再发下一轮 */
  tidyAiRequest().then(function (res){
    /* 完整回复照旧落盘（下一轮要带回去给 AI 当上下文），只是渲染时把 JSON 块藏起来 */
    tidyChatReplace(idx, { role: 'ai', text: res.reply || '（AI 没有给出内容）' });
    if (typeof NfoCore !== 'undefined' && NfoCore.quotaInc) NfoCore.quotaInc('tidy115');
    var items = (res.plan && res.plan.items) ? res.plan.items : [];
    if (!items.length){ tidyTaskStep(cid, 'chat', 'ok', ''); return; }
    /* 清单可能很长，落盘前先截断，避免把 localStorage 撑爆（total 记原总数，用于「还有 N 项」） */
    var total = (res.plan.total && res.plan.total > items.length) ? res.plan.total : items.length;
    var capped = items.slice(0, 800);
    var mi, all = tidyChatMsgs();
    if (opts.mergeMi != null && all[opts.mergeMi] && all[opts.mergeMi].role === 'plan' && all[opts.mergeMi].plan){
      /* 自动补齐的这一批：并进原来那张卡，聊天里不新开卡片 */
      all[opts.mergeMi].plan.items = all[opts.mergeMi].plan.items.concat(capped);
      all[opts.mergeMi].plan.total = Math.max(total, all[opts.mergeMi].plan.items.length);
      all[opts.mergeMi].count = all[opts.mergeMi].plan.items.length;
      tidyChatSetMsgs(all);
      renderTidyChat();
      mi = opts.mergeMi;
    } else {
      tidyChatAppend({ role: 'plan', text: '整理清单', count: capped.length, plan: { root: res.plan.root || '', total: total, items: capped } });
      mi = tidyChatMsgs().length - 1;
    }
    var got = tidyChatMsgs()[mi].plan.items.length;
    var want = tidyChatMsgs()[mi].plan.total;
    var left = want > got ? (want - got) : 0;
    tidyTaskStep(cid, 'chat', 'ok', '');
    tidyTaskStep(cid, 'plan', 'ok', got + ' 项');
    var round = opts.round || 0;
    if (left && left <= TIDY_AUTO_MERGE_MAX && round < TIDY_AUTO_ROUNDS_MAX){
      /* 只剩几项：静默再要一轮，别为两三条让用户专门去点一次按钮 */
      autoNext = { mi: mi, round: round + 1, left: left };
      showToast('已生成 ' + got + ' 项，正在自动补齐剩余 ' + left + ' 项…', 'info');
    } else {
      showToast(left
        ? ('已生成 ' + got + ' 项（共 ' + want + ' 项），可继续出下一批')
        : ('AI 已生成整理清单（' + got + ' 项）'), 'success');
    }
  }, function (e){
    var m = (e && e.message) || '网络错误';
    tidyChatReplace(idx, { role: 'ai', text: '出错了：' + m });
    tidyTaskStep(cid, 'chat', 'fail', m);
  }).then(function (){
    tidyState.chatSending = false;
    if (sendBtn) sendBtn.disabled = false;
    tidyConfirmLabel();
    if (autoNext){
      tidyChatSendText('继续，出后面还没列的清单（已经列过的前 ' + tidyChatMsgs()[autoNext.mi].plan.items.length + ' 条不用重复）。',
        { auto: true, mergeMi: autoNext.mi, round: autoNext.round, disp: '自动补齐剩余 ' + autoNext.left + ' 项…' });
    }
  });
}
/* 取最近一张清单卡片里的 plan */
function tidyLastPlan(){
  var msgs = tidyChatMsgs();
  for (var i = msgs.length - 1; i >= 0; i--){
    if (msgs[i] && msgs[i].role === 'plan' && msgs[i].plan) return msgs[i].plan;
  }
  return null;
}
/* 输入框上方那颗按钮的文案：还有没列出的条目时，变成「继续出下一批」 */
function tidyConfirmLabel(){
  var btn = document.getElementById('tidyConfirmBtn');
  if (!btn) return;
  btn.disabled = !!tidyState.chatSending;
  var p = tidyLastPlan();
  var n = (p && p.items) ? p.items.length : 0;
  var total = (p && p.total) ? p.total : n;
  var more = total > n ? (total - n) : 0;
  btn.textContent = more ? ('继续出下一批（还有 ' + more + ' 项）') : '确认结果，生成整理清单';
}
/* 「确认结果」：点了才让 AI 出清单 —— 平时只聊天，不吐 JSON */
function tidyChatConfirm(){
  if (tidyState.chatSending){ showToast('AI 正在回答，稍等一下', 'info'); return; }
  if (!tidyState.folder){ showToast('请先选择目标文件夹', 'error'); return; }
  if (!tidyCurrentTree()){ showToast('请先点右上角「获取目录树」', 'error'); return; }
  var hasMe = tidyChatMsgs().some(function (m){ return m && m.role === 'me'; });
  if (!hasMe){ showToast('先说说你想怎么整理，再点确认', 'error'); return; }
  var p = tidyLastPlan();
  var n = (p && p.items) ? p.items.length : 0;
  var total = (p && p.total) ? p.total : n;
  tidyChatSendText(total > n
    ? ('继续，出后面的清单（已经列过的前 ' + n + ' 条不用重复）。')
    : '确认结果，出清单。');
}
/* 把清单导出成 .json 文件（留档 / 给外部 AI 复用）；不支持下载时退回「复制到剪贴板」 */
function tidyPlanExport(ev, mi){
  if (ev && ev.stopPropagation) ev.stopPropagation();
  if (ev && ev.preventDefault) ev.preventDefault();
  /* 导出跟随被点的那张卡片：优先用渲染期建好的 mi→plan 注册表（与卡片显示严格一致），
     再退到 msgs[mi]，最后才退回最近一张 —— 避免多批次时导出错位成别的清单 */
  var msgs = tidyChatMsgs(), p = null;
  if (mi != null && tidyPlanRegistry[mi]) p = tidyPlanRegistry[mi];
  if (!p && mi != null && msgs[mi] && msgs[mi].role === 'plan' && msgs[mi].plan) p = msgs[mi].plan;
  if (!p) p = tidyLastPlan();
  if (!p || !p.items || !p.items.length){ showToast('没有可导出的清单', 'error'); return; }
  var txt = (typeof TidyCore !== 'undefined' && TidyCore.planToJson) ? TidyCore.planToJson(p) : JSON.stringify(p, null, 2);
  var safe = String(tidyFolderName() || '未命名').replace(/[\\/:*?"<>|]/g, '_');
  var name = '整理清单_' + safe + '.json';
  var done = false;
  try {
    var url = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function (){ URL.revokeObjectURL(url); }, 3000);
    done = true;
  } catch (e){ done = false; }
  if (done){ showToast('清单已导出：' + name, 'success'); return; }
  try {
    navigator.clipboard.writeText(txt);
    showToast('已复制清单内容（可粘贴进文件保存）', 'success');
  } catch (e2){ showToast('导出失败', 'error'); }
}

/* —— 规则页 —— */
function openTidyRules(){
  if (!tidyState.folder) tidyState.folder = tidyLoad(TIDY_FOLDER_KEY, null);
  tidyState.preview = null;
  renderTidyRules();
  switchPage('tidy-rules');
}
function renderTidyRules(){
  renderTidyTarget();
  var box = document.getElementById('tidyRuleGroups');
  if (!box || typeof TidyCore === 'undefined') return;
  box.innerHTML = TidyCore.RULE_GROUPS.map(function (g){
    var items = g.rules.map(function (r){
      var on = (r.id === tidyState.ruleId && r.done);
      var cfg = '';
      if (r.id === 'watermark'){
        cfg = '<button class="tri-cfg" onclick="event.stopPropagation();openTidyWatermarkSheet()">水印管理</button>';
      } else if (r.id === 'jsonPlan'){
        var hasJson = !!(tidyState.json && tidyState.json.items && tidyState.json.items.length);
        cfg = '<button class="tri-cfg" onclick="event.stopPropagation();tidyJsonPick()">' +
          (hasJson ? ('已导入 ' + tidyState.json.items.length + ' 条') : '上传 JSON') + '</button>';
      }
      var right = r.done
        ? cfg + '<span class="tri-check"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg></span>'
        : '<span class="tri-soon">即将上线</span>';
      var info = '<button type="button" class="tri-info" aria-label="规则说明" onclick="event.stopPropagation();tidyRuleInfo(\'' + r.id + '\')">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.2"/><path d="M12 11v5"/><circle cx="12" cy="7.6" r="0.9" fill="currentColor" stroke="none"/></svg></button>';
      return '<div class="tidy-rule-item' + (r.done ? (on ? ' on' : '') : ' locked') + '"' +
        (r.done ? ' onclick="tidyToggleRule(\'' + r.id + '\')"' : '') + '>' +
        '<span class="tri-label">' + escapeHtml(r.name) + '</span>' + info + right + '</div>';
    }).join('');
    return '<div class="tidy-rule-group-head">' + escapeHtml(g.name) + ' <small>' + escapeHtml(g.riskLabel) + '</small></div>' +
      '<div class="tidy-rule-group-box">' + items + '</div>';
  }).join('');
  var btn = document.getElementById('tidyRunBtn');
  if (btn) btn.classList.toggle('disabled', !tidyState.ruleId);
}
function tidyToggleRule(id){
  tidyState.ruleId = (tidyState.ruleId === id) ? '' : id;
  tidyState.preview = null;
  renderTidyRules();
}

/* —— 规则说明弹窗（点「?」图标，居中弹出，说明 + 举例） —— */
function tidyRuleInfo(id){
  var info = (typeof TidyCore !== 'undefined' && TidyCore.RULE_INFO) ? TidyCore.RULE_INFO[id] : null;
  if (!info){ showToast('该规则暂无说明', 'info'); return; }
  var title = id;
  if (typeof TidyCore !== 'undefined' && TidyCore.RULE_GROUPS){
    var stop = false;
    for (var i = 0; i < TidyCore.RULE_GROUPS.length && !stop; i++){
      var rs = TidyCore.RULE_GROUPS[i].rules;
      for (var j = 0; j < rs.length; j++){ if (rs[j].id === id){ title = rs[j].name; stop = true; break; } }
    }
  }
  var mask = document.getElementById('tidyRuleInfoMask');
  if (!mask){
    mask = document.createElement('div');
    mask.id = 'tidyRuleInfoMask';
    mask.className = 'tidy-info-mask';
    mask.setAttribute('onclick', 'tidyRuleInfoClose()');
    mask.innerHTML =
      '<div class="tidy-info-pop" onclick="event.stopPropagation()">' +
        '<div class="tipop-head"><b id="tidyInfoTitle"></b>' +
          '<button type="button" class="tipop-x" aria-label="关闭" onclick="tidyRuleInfoClose()">✕</button></div>' +
        '<div class="tipop-body"><p id="tidyInfoDesc"></p>' +
          '<div class="tipop-ex"><span class="tipop-ex-l">举例</span><code id="tidyInfoExample"></code></div></div>' +
        '<div class="tipop-bar"><button type="button" class="tipop-ok" onclick="tidyRuleInfoClose()">知道了</button></div>' +
      '</div>';
    document.body.appendChild(mask);
  }
  document.getElementById('tidyInfoTitle').textContent = title;
  document.getElementById('tidyInfoDesc').textContent = info.desc;
  document.getElementById('tidyInfoExample').textContent = info.example;
  mask.classList.add('show');
  requestAnimationFrame(function (){ mask.classList.add('vis'); });
}
function tidyRuleInfoClose(){
  var mask = document.getElementById('tidyRuleInfoMask');
  if (!mask) return;
  mask.classList.remove('vis');
  setTimeout(function (){ mask.classList.remove('show'); }, 200);
}

/* —— JSON 整理（导入外部方案：定位文件/文件夹、原名称、改后名称） ——
   JSON 形态（四字段）：{ root?: '影视/云下载', items:[
     { 旧文件路径:'相对目录', 旧名:'原名称', 新文件路径:'相对目录', 新名:'改后名称' } ] }
   旧文件路径/新文件路径 = 文件所在父目录（相对目标文件夹，可填完整路径自动剥文件名）；
   旧名/新名 = 文件原名/改后名。也接受旧三字段 { dir, from, to }（等同旧路径=新路径=dir）。 */
function tidyJsonPick(fromEntry){
  tidyState.jsonEntry = !!fromEntry;   // 从入口页点的：选完直接进预览；从规则页点的：只导入
  var inp = document.getElementById('tidyJsonFile');
  if (inp){ inp.value = ''; inp.click(); }
}
/* 入口页的「JSON 整理」按钮：先确认已选目标文件夹 → 选文件 → 直接进预览 */
function tidyJsonEntry(){
  if (!tidyState.folder || !tidyState.folder.cid){
    showToast('请先选择目标文件夹', 'error');
    openTidyFolderPicker();
    return;
  }
  tidyJsonPick(true);
}
/* —— JSON 整理页：上方上传清单，下方是该页生成的任务记录（标题 = 文件名） —— */
function openTidyJsonPage(){
  renderTidyJsonList();
  switchPage('tidy-json');
}
/* JSON 页上传按钮：同样要求先选目标文件夹（定位的根） */
function tidyJsonUpload(){
  if (!tidyState.folder || !tidyState.folder.cid){
    showToast('请先回上一页选择目标文件夹', 'error');
    openTidyFolderPicker();
    return;
  }
  tidyJsonPick(true);
}
/* JSON 页的任务记录列表：只列 stepsKind === 'json' 的任务，卡片结构复用任务页那套 */
function renderTidyJsonList(){
  var box = document.getElementById('tidyJsonTaskList');
  if (!box) return;
  var list = tidyTasks().filter(function (t){ return t.stepsKind === 'json'; });
  if (!list.length){ box.innerHTML = '<div class="tidy-empty">还没有 JSON 整理记录。<br>点上方「上传 JSON 清单」开始。</div>'; return; }
  var open = tidyState.open || {};
  box.innerHTML = list.map(function (t){
    var color = '#3478F6';
    var iconHtml = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6.5A2.5 2.5 0 0 0 4 4.5v15A2.5 2.5 0 0 0 6.5 22h11a2.5 2.5 0 0 0 2.5-2.5V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>';
    var stateCls = t.state === 'done' ? 'done' : (t.state === 'fail' ? 'fail' : 'run');
    var stateTx = t.state === 'done' ? '已完成' : (t.state === 'fail' ? '失败' : '进行中');
    var expanded = !!open[t.id];
    var head = '<div class="tidy-task-head" onclick="tidyTaskToggle(\'' + t.id + '\')">' +
      '<span class="ttk-icon" style="background:' + color + ';">' + iconHtml + '</span>' +
      '<span class="tidy-task-title">' + escapeHtml(t.title) + '</span>' +
      '<span class="tti-state ' + stateCls + '">' + stateTx + '</span>' +
      '<svg class="tidy-task-arrow' + (expanded ? ' on' : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' +
      '</div>';
    if (!expanded) return '<div class="tidy-task">' + head + '</div>';
    var steps = t.steps || [];
    var body = '<div class="tidy-task-body">' +
      '<div class="tidy-task-path">' + escapeHtml(t.folderPath || '未记录路径') + '</div>' +
      (steps.length ? '<div class="tidy-steps">' + steps.map(tidyStepHtml).join('') + '</div>' : '') +
      '</div>';
    var ops = '<div class="tidy-task-ops">' +
      '<button onclick="tidyTaskRemove(\'' + t.id + '\')">删除</button>' +
      '</div>';
    return '<div class="tidy-task expanded">' + head + body + ops + '</div>';
  }).join('');
}
function tidyJsonFileChosen(input){
  var f = input && input.files && input.files[0];
  if (!f) return;
  var fromEntry = !!tidyState.jsonEntry;
  tidyState.jsonEntry = false;
  var reader = new FileReader();
  reader.onload = function (){
    var parsed = TidyCore.parseTidyJson(String(reader.result || ''));
    if (!parsed.ok){ showToast(parsed.reason, 'error'); return; }
    tidyState.json = parsed;
    if (tidyState.ruleId !== 'jsonPlan') tidyState.ruleId = 'jsonPlan';
    if (fromEntry){
      /* JSON 页上传：以文件名为标题生成一条任务记录，随后定位 → 预览 */
      var title = String(f.name || '').replace(/\.[^.]+$/, '') || 'JSON 清单';
      var task = tidyNewTask('rule', title, 'json');
      tidyState.pendingTask = task.id;
      tidyState.pendingKind = 'json';
      renderTidyJsonList();
      showToast('已导入 ' + parsed.items.length + ' 条清单，正在定位…', 'info');
      tidyJsonRun(task);
      return;
    }
    renderTidyRules();
    showToast('已导入 ' + parsed.items.length + ' 条清单' + (parsed.skipped ? ('（跳过 ' + parsed.skipped + ' 条不完整）') : ''), 'success');
  };
  reader.onerror = function (){ showToast('读取文件失败', 'error'); };
  reader.readAsText(f, 'utf-8');
}
/* 相对目录 → cid（逐层下钻；空字符串 = 目标文件夹本身）；找不到返回 null */
/* 解析相对路径到 115 目录 cid。
   createIfMissing=true（默认）：沿路径逐段找已有子目录，找不到就当场 files/add 建好再往下走
   —— 这样「移动到新文件夹」也能成立（AI/规则整理里想把文件挪进尚不存在的目录时不再报「找不到文件」）。
   onCreated(段名) 在每新建一个目录段时回调（用于统计新建了几个夹、给个提示）。
   建夹每步都走 c115Call 写闸（与改名/移动同一套节流），命中已有目录则零额外请求。 */
function tidyResolveDir(rootCid, relPath, createIfMissing, onCreated){
  if (createIfMissing === undefined) createIfMissing = true;
  var segs = String(relPath || '').split('/').filter(function (s){ return !!s; });
  var chain = Promise.resolve(rootCid);
  segs.forEach(function (seg){
    chain = chain.then(function (cid){
      if (!cid) return null;
      return auto115FindDir(cid, seg).then(function (hit){
        if (hit) return hit.cid;
        if (!createIfMissing) return null;
        /* 不存在 → 建一个，拿回新 cid 继续往下走 */
        return auto115Post('https://webapi.115.com/files/add',
          'pid=' + encodeURIComponent(cid) + '&cname=' + encodeURIComponent(seg)
        ).then(function (res){
          var d = (res && res.d) || {}, dd = d.data || d;
          var newCid = String((dd && (dd.cid || dd.file_id || dd.id)) || '');
          if (!newCid) throw new Error('建文件夹「' + seg + '」失败');
          if (typeof onCreated === 'function') onCreated(seg);
          return newCid;
        });
      });
    });
  });
  return chain;
}
/* 把 JSON 涉及到的所有目录（旧路径 + 新路径）各拉一份快照
   → { byDir: {相对路径:[条目]}, dirCid: {相对路径: cid|null} } */
function tidyJsonSnapshots(rootCid, entries){
  var dirs = [], seen = {};
  (entries || []).forEach(function (en){
    [en.oldDir, en.newDir].forEach(function (d){
      d = String(d || '').replace(/^\/+|\/+$/g, '');
      if (!seen[d]){ seen[d] = 1; dirs.push(d); }
    });
  });
  var byDir = {}, dirCid = {};
  var chain = Promise.resolve();
  dirs.forEach(function (d){
    chain = chain.then(function (){
      return tidyResolveDir(rootCid, d, false).then(function (cid){
        dirCid[d] = cid || null;
        if (!cid){ byDir[d] = []; return; }
        return auto115ListDirAll(cid, 1200).then(function (list){
          byDir[d] = (list || []).map(function (it){
            return { fid: it.fid ? String(it.fid) : '', cid: it.cid ? String(it.cid) : '', name: it.n || it.name || '' };
          });
        });
      }).catch(function (){ byDir[d] = []; dirCid[d] = null; });
    });
  });
  return chain.then(function (){ return { byDir: byDir, dirCid: dirCid }; });
}
/* JSON 整理的完整动线：读清单 → 定位 → 预览 → 执行。
   preTask：调用方（JSON 页上传）已建好任务时传入，标题用文件名；不传则按旧规矩建（标题 = 目标文件夹名）。 */
function tidyJsonRun(preTask){
  var j = tidyState.json;
  var task = preTask || tidyNewTask('rule', tidyFolderName(), 'json');
  tidyState.pendingTask = task.id;
  tidyState.pendingKind = 'json';
  tidyTaskStep(task.id, 'read', 'ok', '共 ' + j.items.length + ' 条清单');
  tidyTaskStep(task.id, 'locate', 'running', '');
  showToast('正在定位清单里的文件…', 'info');
  tidyJsonSnapshots(tidyState.folder.cid, j.items).then(function (snap){
    var plan = TidyCore.planRule('jsonPlan', [], { entries: j.items, root: j.root, byDir: snap.byDir, dirCid: snap.dirCid });
    var miss = plan.miss || [];
    if (!plan.ops.length){
      tidyTaskStep(task.id, 'locate', 'fail', '没匹配到文件');
      tidyUpdateTask(task.id, { state: 'fail', detail: '没匹配到可改名的文件' });
      tidyState.pendingTask = null; tidyState.pendingKind = null;
      showToast('没匹配到：清单里的文件在当前文件夹找不到', 'error');
      return;
    }
    tidyTaskStep(task.id, 'locate', 'ok', '待整理 ' + plan.ops.length + ' 项' + (miss.length ? ('，未匹配 ' + miss.length + ' 项') : ''));
    tidyState.preview = plan.ops;
    tidyState.pvPage = 1;
    renderTidyPreview(plan.ops);
    tidySheetOpen('tidyPreviewMask', 'tidyPreviewSheet');
  }).catch(function (e){
    var m = (e && e.message) || '网络错误';
    tidyTaskStep(task.id, 'locate', 'fail', m);
    tidyUpdateTask(task.id, { state: 'fail', detail: '定位失败' });
    tidyState.pendingTask = null; tidyState.pendingKind = null;
    showToast('定位失败：' + m, 'error');
  });
}

/* —— AI 整理：把 AI 给的清单落到「定位 → 预览 → 执行」这条同动线上 ——
   清单结构和 JSON 整理完全一致（{ root, items:[{dir,from,to}] }），所以直接复用那一套。
   mi = 被点卡片在消息里的位置：一段对话出过多批清单时每张卡都能回看自己的那份，不是只认最新一张。 */
function tidyAiPlanOpen(mi){
  var msgs = tidyChatMsgs(), plan = null;
  if (mi != null && msgs[mi] && msgs[mi].role === 'plan' && msgs[mi].plan) plan = msgs[mi].plan;
  else {
    for (var i = msgs.length - 1; i >= 0; i--){
      if (msgs[i] && msgs[i].role === 'plan' && msgs[i].plan){ plan = msgs[i].plan; break; }
    }
  }
  if (!plan || !plan.items || !plan.items.length){ showToast('没有可执行的清单', 'error'); return; }
  if (!tidyState.folder){ showToast('请先选择目标文件夹', 'error'); return; }
  tidyState.aiPlan = plan;
  /* 点了立刻开弹窗：先给加载态，定位在后台跑，结果回来再逐步铺列表（tidyAiRun 内核对 token） */
  var tok = tidyPvBegin();
  tidyPreviewLoading('正在定位清单里的文件…');
  tidySheetOpen('tidyPreviewMask', 'tidyPreviewSheet');
  tidyAiRun(plan, { token: tok });
}
/* 清单里的目录可能带、也可能不带目标文件夹名（AI 两种写法都常见），统一剥掉，保证能落到真实目录。
   兼容旧三字段 {dir,from,to} 与新四字段 {oldDir,oldName,newDir,newName}（AI 当前只改名，newDir 等同 oldDir）。 */
function tidyNormalizeAiEntries(plan){
  var root = String(plan.root || '').replace(/^\/+|\/+$/g, '');
  var fname = (tidyState.folder && tidyState.folder.name) ? tidyState.folder.name : '';
  function strip(d){
    d = String(d || '').replace(/^\/+|\/+$/g, '');
    [root, fname].forEach(function (pre){
      if (!pre) return;
      if (d === pre) d = '';
      else if (d.indexOf(pre + '/') === 0) d = d.slice(pre.length + 1);
    });
    return d;
  }
  return (plan.items || []).map(function (en){
    var d = strip(en.dir != null ? en.dir : (en.oldDir != null ? en.oldDir : en.newDir || ''));
    var nd = (en.newDir != null && en.newDir !== '') ? strip(en.newDir) : d;
    var from = en.from != null ? en.from : (en.oldName || '');
    var to = en.to != null ? en.to : (en.newName || '');
    return { oldDir: d, oldName: from, newDir: nd, newName: to };
  });
}
function tidyAiRun(plan, opt){
  /* opt.token：弹窗已经先一步打开（点卡片直接进预览）。定位结果回来时先核对 token，
     用户中途关掉弹窗就不再回填、也不重新开窗；失败也只在弹窗还开着时负责关它。 */
  opt = opt || {};
  var taskId = tidyState.chatId;
  if (!taskId){ taskId = tidyNewTask('ai', tidyFolderName(), 'ai').id; tidyState.chatId = taskId; }
  tidyState.pendingTask = taskId;
  tidyState.pendingKind = 'ai';
  tidyTaskStep(taskId, 'tree', 'ok', '');
  tidyTaskStep(taskId, 'chat', 'ok', '');
  tidyTaskStep(taskId, 'plan', 'ok', '共 ' + plan.items.length + ' 项');
  tidyTaskStep(taskId, 'exec', 'running', '正在定位文件');
  if (opt.token == null) showToast('正在定位清单里的文件…', 'info');
  var entries = tidyNormalizeAiEntries(plan);
  tidyJsonSnapshots(tidyState.folder.cid, entries).then(function (snap){
    var res = TidyCore.planRule('jsonPlan', [], { entries: entries, root: '', byDir: snap.byDir, dirCid: snap.dirCid });
    var miss = res.miss || [];
    if (!res.ops.length){
      tidyTaskStep(taskId, 'exec', 'fail', '没匹配到文件');
      tidyUpdateTask(taskId, { state: 'fail', detail: '清单里的名字在当前文件夹找不到' });
      tidyState.pendingTask = null; tidyState.pendingKind = null;
      if (opt.token != null && tidyPvAlive(opt.token)) tidySheetClose('tidyPreviewMask', 'tidyPreviewSheet');
      showToast('没匹配到：清单里的名字在当前文件夹找不到', 'error');
      return;
    }
    tidyTaskStep(taskId, 'exec', 'running', '待整理 ' + res.ops.length + ' 项' + (miss.length ? ('，未匹配 ' + miss.length + ' 项') : ''));
    if (opt.token != null && !tidyPvAlive(opt.token)) return;   // 用户已关掉弹窗：定位白跑一次，不再打扰
    tidyState.preview = res.ops;
    tidyState.pvPage = 1;
    renderTidyPreview(res.ops);
    if (opt.token == null) tidySheetOpen('tidyPreviewMask', 'tidyPreviewSheet');
    if (miss.length) showToast('有 ' + miss.length + ' 项名字在文件夹里找不到，已跳过', 'info');
  }).catch(function (e){
    var m = (e && e.message) || '网络错误';
    tidyTaskStep(taskId, 'exec', 'fail', m);
    tidyUpdateTask(taskId, { state: 'fail', detail: '定位失败' });
    tidyState.pendingTask = null; tidyState.pendingKind = null;
    if (opt.token != null && tidyPvAlive(opt.token)) tidySheetClose('tidyPreviewMask', 'tidyPreviewSheet');
    showToast('定位失败：' + m, 'error');
  });
}

/* —— 水印管理（内置多条，可增删改） —— */
function tidyWatermarks(){
  if (!tidyState.wm){
    var saved = tidyLoad(TIDY_WM_KEY, null);
    tidyState.wm = (saved && saved.length) ? saved : (typeof TidyCore !== 'undefined' ? TidyCore.defaultWatermarks() : []);
  }
  return tidyState.wm;
}
function openTidyWatermarkSheet(){ renderTidyWm(); tidySheetOpen('tidyWmMask', 'tidyWmSheet'); }
function closeTidyWatermarkSheet(){ tidySheetClose('tidyWmMask', 'tidyWmSheet'); }
function renderTidyWm(){
  var box = document.getElementById('tidyWmList');
  if (!box) return;
  var list = tidyWatermarks();
  box.innerHTML = list.map(function (w, i){
    var on = w.on !== false;
    return '<div class="tidy-wm-row' + (on ? '' : ' off') + '">' +
      '<span class="twm-label">规则' + (i + 1) + '</span>' +
      '<input class="twm-src" type="text" value="' + escapeAttr(w.src || '') + '" oninput="tidyWmEdit(' + i + ',\'src\',this.value)" spellcheck="false">' +
      '<button class="twm-sw' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="启用规则' + (i + 1) + '" onclick="tidyWmToggle(' + i + ')"><i></i></button>' +
      '<button class="twm-del" onclick="tidyWmDel(' + i + ')" aria-label="删除">×</button></div>';
  }).join('') || '<div class="tmdb-msg">没有水印条目</div>';
}
function tidyWmEdit(i, key, val){
  var list = tidyWatermarks();
  if (list[i]) list[i][key] = val;
}
function tidyWmToggle(i){
  var list = tidyWatermarks();
  if (!list[i]) return;
  list[i].on = (list[i].on === false);   // 关 → 开，开 → 关
  renderTidyWm();
}
function tidyWmDel(i){ var list = tidyWatermarks(); list.splice(i, 1); renderTidyWm(); }
function tidyWmAdd(){
  var list = tidyWatermarks();
  list.push({ id: 'u' + Date.now(), label: '', on: true, src: '' });
  renderTidyWm();
}
function tidyWmReset(){
  if (typeof TidyCore === 'undefined') return;
  tidyState.wm = TidyCore.defaultWatermarks();
  renderTidyWm();
  showToast('已恢复默认水印', 'success');
}
function tidyWmSave(){
  var list = tidyWatermarks().filter(function (w) { return w && w.src; });
  tidyState.wm = list;
  tidyStore(TIDY_WM_KEY, list);
  closeTidyWatermarkSheet();
  showToast('水印已保存（' + list.length + ' 条）', 'success');
}

/* —— 预览 + 执行 —— */
function tidyPreviewRun(){
  if (!tidyState.folder){ showToast('请先选择文件夹', 'error'); return; }
  if (!tidyState.ruleId){ showToast('请先选择一条规则', 'error'); return; }
  var ruleId = tidyState.ruleId;
  /* JSON 整理走另一条取数路径：清单 → 定位 → 列目录 */
  if (ruleId === 'jsonPlan'){
    if (!tidyState.json || !tidyState.json.items.length){ showToast('请先上传 JSON 清单', 'error'); tidyJsonPick(); return; }
    tidyJsonRun();
    return;
  }
  var task = tidyNewTask('rule', tidyFolderName(), 'rule');
  tidyState.pendingTask = task.id;
  tidyState.pendingKind = 'rule';
  tidyTaskStep(task.id, 'scan', 'running', '');
  showToast('正在读取文件夹…', 'info');
  auto115ListDirAll(tidyState.folder.cid).then(function (list){
    var items = (list || []).map(function (it){
      return { fid: it.fid ? String(it.fid) : '', cid: it.cid ? String(it.cid) : '', name: it.n || it.name || '' };
    });
    tidyTaskStep(task.id, 'scan', 'ok', '读到 ' + items.length + ' 项');
    tidyTaskStep(task.id, 'plan', 'running', '');
    var plan = TidyCore.planRule(ruleId, items, { watermarks: tidyWatermarks() });
    if (!plan.ok){
      tidyTaskStep(task.id, 'plan', 'fail', plan.reason || '该规则暂不可用');
      tidyUpdateTask(task.id, { state: 'fail', detail: plan.reason || '该规则暂不可用' });
      tidyState.pendingTask = null; tidyState.pendingKind = null;
      showToast(plan.reason || '该规则暂不可用', 'error'); return;
    }
    if (!plan.ops.length){
      tidyTaskStep(task.id, 'plan', 'ok', '无需整理');
      tidyTaskStep(task.id, 'exec', 'skip', '没有需要整理的项目');
      tidyUpdateTask(task.id, { state: 'done', detail: '没有需要整理的项目' });
      tidyState.pendingTask = null; tidyState.pendingKind = null;
      showToast('没有需要整理的项目', 'success'); return;
    }
    tidyTaskStep(task.id, 'plan', 'ok', '待整理 ' + plan.ops.length + ' 项');
    tidyState.preview = plan.ops;
    tidyState.pvPage = 1;
    renderTidyPreview(plan.ops);
    tidySheetOpen('tidyPreviewMask', 'tidyPreviewSheet');
  }).catch(function (e){
    var m = (e && e.message) || '网络错误';
    tidyTaskStep(task.id, 'scan', 'fail', m);
    tidyUpdateTask(task.id, { state: 'fail', detail: '读取失败' });
    tidyState.pendingTask = null; tidyState.pendingKind = null;
    showToast('读取失败：' + m, 'error');
  });
}
function closeTidyPreview(){
  tidyPvToken++;   // 作废所有在途的预览回填（点卡片后正在后台定位的那份，回来时发现 token 变了就不再开窗）
  tidySheetClose('tidyPreviewMask', 'tidyPreviewSheet');
  /* 用户在预览里点了取消：这次整理没发生。
     规则 / JSON 任务是为这一次整理建的 → 直接删掉；
     AI 任务承载着整段对话 → 必须保留，只把「执行」步复位。 */
  var id = tidyState.pendingTask, kind = tidyState.pendingKind;
  if (id){
    if (kind === 'ai') tidyTaskStep(id, 'exec', 'idle', '');
    else tidyTaskRemove(id);
  }
  tidyState.pendingTask = null;
  tidyState.pendingKind = null;
}
/* —— 预览弹窗的「先开窗后加载」支撑 ——
   tidyPvBegin 发新票（旧的一律作废），tidyPvAlive 验票：异步结果回来时只有票还有效才回填。 */
var tidyPvToken = 0;
function tidyPvBegin(){ return ++tidyPvToken; }
function tidyPvAlive(tok){ return tok === tidyPvToken; }
/* 预览弹窗加载态：点开立刻有反馈，定位在后台跑，避免「点了没反应」的空窗 */
function tidyPreviewLoading(hint){
  var box = document.getElementById('tidyPreviewList');
  var title = document.getElementById('tidyPreviewTitle');
  if (title) title.textContent = '整理预览';
  tidyState.pvPage = 1;
  if (box) box.innerHTML = '<div class="tidy-pv-loading"><span class="tidy-pv-spin"></span>' + escapeHtml(hint || '正在准备预览…') + '</div>';
  var btn = document.getElementById('tidyExecBtn');
  if (btn){ btn.disabled = true; btn.textContent = '定位中…'; }
}
var TIDY_PV_PAGE_SIZE = 100;   /* 预览每页行数；超过一页时底部翻页 */
function renderTidyPreview(ops){
  var box = document.getElementById('tidyPreviewList');
  var title = document.getElementById('tidyPreviewTitle');
  if (title) title.textContent = '整理预览（' + ops.length + ' 项）';
  if (!box) return;
  var PEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  var btn = document.getElementById('tidyExecBtn');
  if (btn){ btn.disabled = false; btn.textContent = '执行整理（' + ops.length + ' 项）'; }
  /* 翻页：页码存在 tidyState.pvPage（新数据回填前由调用方重置为 1） */
  var pages = Math.max(1, Math.ceil(ops.length / TIDY_PV_PAGE_SIZE));
  var page = Math.min(Math.max(1, tidyState.pvPage || 1), pages);
  tidyState.pvPage = page;
  var start = (page - 1) * TIDY_PV_PAGE_SIZE;
  var show = ops.slice(start, start + TIDY_PV_PAGE_SIZE);
  function rowAt(i){
    var o = show[i];
    var oldTxt = (o.oldDir ? o.oldDir + '/' : '') + o.orig;
    var newTxt = (o.op === 'move' && o.newDir ? o.newDir + '/' : '') + o.name;
    /* 传全局索引 start+i：第 2 页起的「编辑」也要对回 ops 里正确的那一项 */
    return '<button type="button" class="tidy-pv-row" onclick="tidyPreviewEdit(' + (start + i) + ')">' +
      '<span class="pv-main"><span class="pv-old">' + escapeHtml(oldTxt) + '</span>' +
      '<span class="pv-new">' + escapeHtml(newTxt) + '</span></span>' +
      '<span class="pv-edit">' + PEN + '</span></button>';
  }
  /* 翻页条 + 风控提示（>200 项时说清分批节奏） */
  var notes = '';
  if (pages > 1){
    notes += '<div class="tidy-pv-pager">' +
      '<button type="button" class="pv-pg-btn" onclick="tidyPvGo(-1)"' + (page <= 1 ? ' disabled' : '') + '>上一页</button>' +
      '<span class="pv-pg-info">第 ' + page + ' / ' + pages + ' 页 · 共 ' + ops.length + ' 项</span>' +
      '<button type="button" class="pv-pg-btn" onclick="tidyPvGo(1)"' + (page >= pages ? ' disabled' : '') + '>下一页</button>' +
      '</div>';
  }
  if (ops.length > 200){
    var est = Math.max(2, Math.round(Math.ceil(ops.length / 100) * 1.6));
    notes += '<div class="tidy-pv-more">为避开 115 风控，会分批提交（每 100 项一次请求），预计约 ' + est +
      ' 秒；期间请保持页面在前台、不要反复点执行。</div>';
  }
  /* 首屏先铺 20 行，剩下的分帧补上：弹窗一开就有内容，长列表不再整块卡一下 */
  var CHUNK = 20;
  var made = Math.min(CHUNK, show.length);
  box.innerHTML = show.slice(0, made).map(function (_, i){ return rowAt(i); }).join('') + notes;
  (function more(){
    if (made >= show.length) return;
    var to = Math.min(show.length, made + CHUNK);
    var html = '';
    for (var i = made; i < to; i++) html += rowAt(i);
    var anchor = box.querySelector('.tidy-pv-pager') || box.querySelector('.tidy-pv-more');
    if (anchor) anchor.insertAdjacentHTML('beforebegin', html);
    else box.insertAdjacentHTML('beforeend', html);
    made = to;
    if (made < show.length) setTimeout(more, 16);
  })();
}
/* 预览翻页：±1 翻页并滚回顶部；边界 clamp */
function tidyPvGo(d){
  var ops = tidyState.preview || [];
  var pages = Math.max(1, Math.ceil(ops.length / TIDY_PV_PAGE_SIZE));
  var p = Math.min(Math.max(1, (tidyState.pvPage || 1) + d), pages);
  if (p === tidyState.pvPage) return;
  tidyState.pvPage = p;
  renderTidyPreview(ops);
  var box = document.getElementById('tidyPreviewList');
  if (box) box.scrollTop = 0;
}
/* —— 预览项改名：点预览里某一行 → 弹输入框，手动改这一项的新名 —— */
function tidyPreviewEdit(idx){
  var ops = tidyState.preview || [];
  var o = ops[idx];
  if (!o) return;
  tidyState.editIdx = idx;
  var oldDirEl = document.getElementById('tidyNameOldDir');
  var oldEl = document.getElementById('tidyNameOld');
  var newDirInp = document.getElementById('tidyNameNewDir');
  var inp = document.getElementById('tidyNameInput');
  var title = document.getElementById('tidyNameTitle');
  if (oldDirEl){ oldDirEl.textContent = o.oldDir || ''; oldDirEl.classList.toggle('empty', !o.oldDir); }
  if (oldEl) oldEl.textContent = o.orig || '';
  if (newDirInp) newDirInp.value = (o.newDir || '');
  if (title) title.textContent = (o.op === 'move') ? '修改名称与路径（并移动到新文件夹）' : '修改名称与路径';
  if (inp) inp.value = o.name || '';
  tidySheetOpen('tidyNameMask', 'tidyNameSheet');
  /* 弹窗动画结束后聚焦并把光标放到末尾，方便直接改 */
  setTimeout(function (){
    try { if (inp){ inp.focus(); var n = inp.value.length; inp.setSelectionRange(n, n); } } catch (e) {}
  }, 320);
}
function closeTidyNameEdit(){
  tidySheetClose('tidyNameMask', 'tidyNameSheet');
  tidyState.editIdx = null;
}
function tidyNameSave(){
  var i = tidyState.editIdx;
  var ops = tidyState.preview || [];
  if (i == null || !ops[i]){ closeTidyNameEdit(); return; }
  var newDirInp = document.getElementById('tidyNameNewDir');
  var inp = document.getElementById('tidyNameInput');
  var o = ops[i];
  var oldDir = String(o.oldDir || '').replace(/\/+$/, '').replace(/^\/+/, '');
  /* 新路径：去掉首尾斜杠；为空＝留在原目录 */
  var nd = newDirInp ? String(newDirInp.value || '').trim().replace(/\/+$/, '').replace(/^\/+/, '') : oldDir;
  if (/[\\:*?"<>|]/.test(nd)){ showToast('路径不能包含 \\ : * ? " < > |', 'error'); return; }
  var v = inp ? String(inp.value || '').trim() : '';
  if (!v){ showToast('名称不能为空', 'error'); return; }
  if (/[\\/:*?"<>|]/.test(v)){ showToast('名称不能包含 \\ / : * ? " < > |', 'error'); return; }
  /* 路径变了 → 变成移动（执行时再解析目标目录 cid）；没变 → 原地改名 */
  if (nd !== oldDir){
    o.op = 'move';
    o.newDir = nd;
    o.toDir = nd;
    o.toCid = '__resolve__';    // 标记：执行前需按新路径重新向 115 解析 cid
  } else {
    o.op = (o.op === 'move') ? 'rename' : o.op;
    o.newDir = oldDir;
    o.toDir = undefined;
    o.toCid = undefined;
  }
  if (v !== o.name) o.name = v;
  closeTidyNameEdit();
  renderTidyPreview(ops);
}
function tidyExecute(){
  var ops = tidyState.preview;
  if (!ops || !ops.length){ closeTidyPreview(); return; }
  var btn = document.getElementById('tidyExecBtn');
  if (btn){ btn.disabled = true; btn.textContent = '正在整理…'; }
  /* 任务在「预览」阶段就已建好（读取/计划两步已完成），这里接着跑执行步 */
  var taskId = tidyState.pendingTask;
  var kind = tidyState.pendingKind || 'rule';
  tidyState.pendingTask = null;
  tidyState.pendingKind = null;
  if (!taskId){
    var t0 = tidyNewTask(kind === 'ai' ? 'ai' : 'rule', tidyFolderName(), kind);
    taskId = t0.id;
    if (kind === 'json'){
      tidyTaskStep(taskId, 'read', 'ok', '');
      tidyTaskStep(taskId, 'locate', 'ok', '待整理 ' + ops.length + ' 项');
    } else if (kind === 'ai'){
      tidyTaskStep(taskId, 'tree', 'ok', '');
      tidyTaskStep(taskId, 'chat', 'ok', '');
      tidyTaskStep(taskId, 'plan', 'ok', '待整理 ' + ops.length + ' 项');
    } else {
      tidyTaskStep(taskId, 'scan', 'ok', '');
      tidyTaskStep(taskId, 'plan', 'ok', '待整理 ' + ops.length + ' 项');
    }
  }
  /* 执行分两类 op：
     rename → 走 115「批量改名」接口 files/batch_rename（一批最多 100 条，把 N 次请求压成 ceil(N/100) 次）
     move   → 走 115「移动」接口 files/move（fid → 目标目录），移动后再对需要改名的补一次 batch_rename
     两类都由 c115Call 串行 + 最小间隔控制；一旦命中风控立刻中止，剩下的留给用户稍后重跑。 */
  var renameOps = ops.filter(function (o){ return o.op !== 'move'; });
  var moveOps = ops.filter(function (o){ return o.op === 'move'; });
  var total = ops.length, done = 0, failed = 0;
  var riskAtStart = c115RiskHits, aborted = false;
  tidyTaskStep(taskId, 'exec', 'running', '0/' + total);
  function finishExec(){
    var detail = '成功 ' + done + ' 项' + (failed ? '，失败 ' + failed + ' 项' : '');
    if (aborted) detail = '成功 ' + done + ' 项，115 提示操作频繁已中止（剩 ' + Math.max(0, total - done - failed) + ' 项未处理，稍后可再跑一次）';
    var bad = !!(failed || aborted);
    tidyTaskStep(taskId, 'exec', bad ? 'fail' : 'ok', detail);
    tidyUpdateTask(taskId, { state: bad ? 'fail' : 'done', detail: detail });
    /* 规则 / JSON 整理是纯客户端动作（服务端不参与）→ 由客户端自报一次「文件整理」配额；
       AI 整理在对话那一步已经由服务端计过数，这里不重复计。 */
    if (kind !== 'ai' && done > 0){ NfoCore.quotaInc('tidy115'); reportQuotaUse('tidy115'); }
    tidyState.preview = null;
    tidyState.aiPlan = null;
    closeTidyPreview();
    if (btn){ btn.disabled = false; btn.textContent = '预览并整理'; }
    showToast('整理完成：' + detail, bad ? 'error' : 'success');
    if (currentPage === 'tidy-tasks') renderTidyTasks();
  }
  function riskHitNow(){ return c115RiskActive() && c115RiskHits > riskAtStart; }
  /* 0 阶段：move 条目的目标 cid 标了 '__resolve__'（来源有两处：①用户在改名弹窗改了新路径；
     ②清单里目标目录在快照时还不存在）→ 执行前按新路径向 115 解析真实 cid；
     沿途缺失的目录段当场建好（tidyResolveDir 负责）。同一条目标路径只解析一次，避免重复建夹。 */
  function resolvePendingMoves(){
    var pending = moveOps.filter(function (o){ return o.toCid === '__resolve__'; });
    if (!pending.length) return Promise.resolve();
    var rootCid = (tidyState.folder && tidyState.folder.cid) || '0';
    var cache = {}, created = 0;
    function resolveOne(path){
      if (cache[path]) return cache[path];
      var p = tidyResolveDir(rootCid, path, true, function (){ created++; });
      cache[path] = p;
      return p;
    }
    return Promise.all(pending.map(function (o){
      return resolveOne(o.newDir).then(function (cid){
        o.toCid = cid || null;
      }).catch(function (){ o.toCid = null; });
    })).then(function (){
      if (created) showToast('已自动新建 ' + created + ' 个文件夹', 'success');
    });
  }
  /* 第一阶段：原地改名（rename）—— 复用既有的批量改名 + 批间留余量逻辑 */
  function runRenameBatches(){
    if (!renameOps.length) return Promise.resolve();
    var batches = TidyCore.chunkPlan(renameOps, TidyCore.RENAME_BATCH || 100);
    return new Promise(function (resolve){
      var bi = 0;
      (function next(){
        if (bi >= batches.length || riskHitNow()){ if (riskHitNow()) aborted = true; resolve(); return; }
        var chunk = batches[bi++];
        var valid = chunk.filter(function (o){ return o && o.fid; });
        failed += chunk.length - valid.length;                 // 没有 fid 的条目直接计失败
        if (!valid.length){ next(); return; }
        var body = TidyCore.batchRenameBody(valid);
        auto115Post('https://webapi.115.com/files/batch_rename', body).then(function (res){
          var d = (res && res.d) || {};
          var r = TidyCore.readRenameResult(d, valid);
          done += r.ok; failed += r.fail;
        }).catch(function (){ failed += valid.length; }).then(function (){
          tidyTaskStep(taskId, 'exec', 'running', (done + failed) + '/' + total);
          if (riskHitNow()){ aborted = true; resolve(); return; }
          if (bi < batches.length) c115Sleep(400).then(next); else next();
        });
      })();
    });
  }
  /* 第二阶段：跨目录移动（move）—— 先移到目标目录，需要改名的再补一次改名 */
  function runMoveGroups(){
    if (!moveOps.length) return Promise.resolve();
    var groups = {};
    moveOps.forEach(function (o){ (groups[o.toCid] = groups[o.toCid] || []).push(o); });
    /* 建夹失败 / 解析不到的 move：toCid 仍为 null，单独计失败，避免被静默吞掉、误导成「全成功」 */
    var badGroup = groups['null'] || groups[undefined] || groups['undefined'];
    if (badGroup && badGroup.length) failed += badGroup.length;
    var keys = Object.keys(groups).filter(function (k){ return k && k !== 'null' && k !== 'undefined'; });
    return new Promise(function (resolve){
      var gi = 0;
      (function next(){
        if (gi >= keys.length || riskHitNow()){ if (riskHitNow()) aborted = true; resolve(); return; }
        var cid = keys[gi++];
        var group = groups[cid];
        var valid = group.filter(function (o){ return o && o.fid && o.toCid; });
        failed += group.length - valid.length;
        if (!valid.length){ next(); return; }
        var fids = valid.map(function (o){ return o.fid; }).join(',');
        auto115Post('https://webapi.115.com/files/move', 'fid=' + encodeURIComponent(fids) + '&pid=' + encodeURIComponent(cid)).then(function (){
          var rn = valid.filter(function (o){ return o.name && o.name !== o.orig; });
          if (!rn.length){ done += valid.length; return; }
          return auto115Post('https://webapi.115.com/files/batch_rename', TidyCore.batchRenameBody(rn)).then(function (res){
            var d = (res && res.d) || {};
            var r = TidyCore.readRenameResult(d, rn);
            done += r.ok; failed += r.fail;
          }).catch(function (){ failed += rn.length; });
        }).catch(function (){ failed += valid.length; }).then(function (){
          tidyTaskStep(taskId, 'exec', 'running', (done + failed) + '/' + total);
          if (riskHitNow()){ aborted = true; resolve(); return; }
          if (gi < keys.length) c115Sleep(500).then(next); else next();
        });
      })();
    });
  }
  resolvePendingMoves().then(runRenameBatches).then(runMoveGroups).then(finishExec);
}

/* —— 工具箱 · 磁力管理（M3 通用版 / M3.1 加手动添加）：不绑影片 ——
   ① 添加磁力：粘贴自有磁力链 → 纯离线到 115 云下载根目录（不建档、不整理；需已配 115）
   ② 搜索磁力：bt4g 关键词搜索（仅高级档；卡片本身即 full-only，故页内无需再判档） —— */
function openToolboxMagnet(){
  var inp = document.getElementById('tbmQueryInput');
  var box = document.getElementById('tbmResults');
  var minp = document.getElementById('tbmMagnetInput');
  if (inp) inp.value = '';
  if (minp) minp.value = '';
  toggleTbmAddClear();
  if (box) box.innerHTML = '<div class="tmdb-msg">输入关键词后点击「搜索」</div>';
  toggleTbmClear();
  refreshTbmAddState();
  switchTbmTab('add');   /* 每次进页回到「添加」tab */
  switchPage('toolbox-magnet');
}
/* 磁力管理页 tab：添加 / 搜索 / 任务（iOS 分段控件样式，与磁力弹窗一致） */
function switchTbmTab(tab){
  var add = document.getElementById('tbmPanelAdd');
  var search = document.getElementById('tbmPanelSearch');
  var tasks = document.getElementById('tbmPanelTasks');
  if (!add || !search || !tasks) return;
  add.style.display = tab === 'add' ? '' : 'none';
  search.style.display = tab === 'search' ? '' : 'none';
  tasks.style.display = tab === 'tasks' ? '' : 'none';
  var panel = tab === 'add' ? add : (tab === 'search' ? search : tasks);
  tabSlideSwap(panel, ['add','search','tasks'], tab);
  var tabs = document.querySelectorAll('#page-toolbox-magnet .mc-tab');
  for (var i = 0; i < tabs.length; i++){
    tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tbm') === tab);
  }
  var fEntry = document.getElementById('tbmFilterEntry');
  if (fEntry) fEntry.style.display = (tab === 'search') ? '' : 'none';
  if (tab === 'tasks') renderTbmTasks();
  if (tab === 'add') renderMagnetComposer('tbmMagnetComposer');
}
/* 添加区可用性：未配置 115 Cookie → 灰态 + 提示（提交前还会再兜一次） */
function refreshTbmAddState(){
  ensure115Cookie().then(function(ck){
    var has = !!ck;
    var btn = document.getElementById('tbmOfflineBtn');
    var tip = document.getElementById('tbmAddTip');
    var box = document.getElementById('tbmAdd');
    if (btn){ btn.disabled = !has; btn.classList.toggle('disabled', !has); }
    if (box) box.classList.toggle('disabled', !has);
    if (tip){
      tip.style.display = has ? 'none' : '';
      if (!has) tip.textContent = '需先在「设置 → 应用配置 → 115 配置」登录 115';
    }
  });
}
/* 添加区输入框：可手动编辑/粘贴（原生长按），有内容时右下角显示清除按钮 */
function toggleTbmAddClear(){
  var inp = document.getElementById('tbmMagnetInput');
  var btn = document.getElementById('tbmAddClear');
  if (inp && btn) btn.classList.toggle('show', (inp.value || '').length > 0);
}
function clearTbmAddInput(){
  var inp = document.getElementById('tbmMagnetInput');
  if (inp){ inp.value = ''; inp.focus(); }
  toggleTbmAddClear();
}
/* 方案 A（v332）：工具箱磁力管理「离线到 115」= 建一条 tbm 任务（存磁力库文档）并自动跑 submit/wait。
   支持多磁力（v336）：composer 里的多条磁力合成一条 multi 任务，下载完停在「待整理」即可（tbm 不整理）。 */
function toolboxMagnetOffline(magnet){
  var mags;
  // 支持传数组：磁力搜索结果勾选多条后一次性提交（v430）
  if (Object.prototype.toString.call(magnet) === '[object Array]'){
    mags = magnet.map(function(x){ return String(x || '').trim(); }).filter(Boolean);
  } else if (magnet != null){
    mags = [String(magnet).trim()].filter(Boolean);
  } else {
    mags = auto115ComposerValues('tbmMagnetComposer').filter(Boolean);
  }
  if (!mags.length){ showToast('请先添加磁力链接', 'error'); return; }
  if (mags.some(function(m){ return !auto115IsOfflineLink(m); })){ showToast('存在无效链接，请检查', 'error'); return; }
  ensure115Cookie().then(function(ck){
    if (!ck){ showToast('请先到「设置 → 应用配置 → 115 配置」登录', 'error'); refreshTbmAddState(); return; }
    return auto115EnsureLibraryDoc().then(function(lib){
      /* 去重：同一磁力已在库里（未中止）→ 不重复建任务、不重复离线 */
      var dup = false;
      mags.forEach(function(m){
        var h = auto115Btih(m), s = m.toLowerCase();
        (lib.tasks || []).forEach(function(x){
          if (!x || x.aborted || !x.tbm) return;
          var xm = (x.magnet || '').toLowerCase();
          if (h ? (auto115Btih(x.magnet || '') === h) : (xm === s)) dup = true;
        });
      });
      if (dup){ showToast('部分磁力已经在任务列表里了', 'info'); }
      var kept = mags.filter(function(m){
        var h = auto115Btih(m), s = m.toLowerCase(), hit = false;
        (lib.tasks || []).forEach(function(x){
          if (!x || x.aborted || !x.tbm) return;
          var xm = (x.magnet || '').toLowerCase();
          if (h ? (auto115Btih(x.magnet || '') === h) : (xm === s)) hit = true;
        });
        return !hit;
      });
      if (!kept.length){ showToast('没有新的磁力可加入', 'info'); return; }
      var t;
      if (kept.length === 1){
        var m0 = kept[0];
        t = {
          id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
          tbm: true, type: 'tbm', external: true,   /* external：整理阶段复用「外部磁力」改名路径（按手输标题改名，不调 TMDB） */
          magnet: m0, magnetTitle: auto115OfflineTitle(m0),
          infoHash: auto115Btih(m0) || '', offlineName: '',
          steps: Auto115Core.newSteps('tbm'), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
          filmId: 'tbm-library'
        };
      } else {
        var ms = kept.map(function(m){ return { magnet: m, title: auto115OfflineTitle(m), state: 'idle' }; });
        t = {
          id: 't' + auto115Now().toString(36) + Math.random().toString(36).slice(2, 6),
          tbm: true, type: 'tbm', external: true, multi: true,
          magnets: ms,
          steps: Auto115Core.newSteps('tbm'), createdAt: auto115Now(), fv: AUTO115_FLOW_VERSION,
          filmId: 'tbm-library'
        };
      }
      lib.tasks.unshift(t);
      return auto115Save(lib).then(function(){
        auto115ComposerReset('tbmMagnetComposer');
        showToast('已加入离线任务（' + kept.length + ' 条），下载中…', 'success');
        switchTbmTab('tasks'); renderTbmTasks();   /* 跳到任务列表，让用户看到进度 */
        return auto115Run(t);                        /* 自动跑 submit/wait */
      });
    });
  }).catch(function(e){ showToast((e && e.message) || '网络错误，请稍后重试', 'error'); });
}
function magnetOpOfflinePlain(){
  var m = magnetOpCurrent;
  closeMagnetOp();
  toolboxMagnetOffline(m);
}
function toggleTbmClear(){
  var inp = document.getElementById('tbmQueryInput');
  var btn = document.getElementById('tbmClear');
  if (inp && btn) btn.classList.toggle('show', (inp.value || '').length > 0);
}
function clearTbmQuery(){
  var inp = document.getElementById('tbmQueryInput');
  if (inp){ inp.value = ''; inp.focus(); }
  var box = document.getElementById('tbmResults');
  if (box) box.innerHTML = '';
  toggleTbmClear();
}
function toolboxMagnetSearch(){
  var inp = document.getElementById('tbmQueryInput');
  magnetSearchTo(((inp && inp.value) || '').trim(), document.getElementById('tbmResults'));
}

/* —— 方案 A（v332）：tbm 磁力库任务列表 + 任务详情页 —— */
var tbmOrganizeType = 'movie';   // 整理表单当前选中的类型（影片/剧集）
function renderTbmTasks(){
  var box = document.getElementById('tbmTaskList');
  if (!box) return;
  var lib = auto115LibraryDoc;
  var ts = (lib && lib.tasks) || [];
  if (!ts.length){
    box.innerHTML = '<div class="tmdb-msg">还没有离线任务。去「添加」粘贴磁力链离线到 115 吧。</div>';
    return;
  }
  box.innerHTML = ts.map(function(t){
    var st = auto115Status(t);
    var title = auto115TaskTitle(t);
    var sub = (t.tbmType ? '' : (t.magnetTitle || auto115OfflineTitle(t.magnet) || ''));
    return '<div class="tbm-task-row" onclick="openTbmTaskDetail(\'' + t.id + '\')">'
      + '<div class="tbm-task-row-main">'
      + '<div class="tbm-task-row-title">' + escapeHtml(title) + '</div>'
      + (sub ? '<div class="tbm-task-row-sub">' + escapeHtml(sub) + '</div>' : '')
      + '</div>'
      + '<span class="auto-task-badge ' + st.cls + '">' + escapeHtml(st.text) + '</span>'
      + '<svg class="auto-task-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>'
      + '</div>';
  }).join('');
}
/* 打开某条 tbm 任务的详情子页 */
function openTbmTaskDetail(id){
  var t = auto115Task(id);
  if (!t){ showToast('任务不存在', 'error'); return; }
  auto115TbmDetailOpen = true;
  auto115TbmDetailId = id;
  switchPage('toolbox-tbm-task');
  renderTbmTaskDetail(id);
}
function tbmCloseDetail(){
  auto115TbmDetailOpen = false;
  auto115TbmDetailId = '';
  switchPage('toolbox-magnet');
  switchTbmTab('tasks');
}
/* —— 任务详情：节点流程横排（v423） ——
   一排圆点把整条流程走完（✓ 已完成 / ! 失败 / – 跳过 / 数字 待跑 / 蓝色脉冲 进行中），
   连接线走完一段绿一段；圆点下方只显示「当前节点」的时间和说明，节点一变就跟着变。
   不再纵向堆 6~8 行「✓ + 时间 + 说明」——那是日志，不是状态。 */
function tbmFlowHtml(t){
  var steps = Auto115Core.visibleSteps(t);
  if (!steps.length) return '<div class="tmdb-msg">暂无步骤</div>';
  var cur = auto115CurStep(t);
  var track = '';
  for (var i = 0; i < steps.length; i++){
    var s = steps[i], st = s.state || 'idle';
    var glyph = st === 'ok' ? '✓' : st === 'fail' ? '!' : st === 'skip' ? '–' : String(i + 1);
    track += '<div class="tf-node ' + st + '"><span class="tf-dot">' + glyph + '</span></div>';
    if (i < steps.length - 1){
      track += '<div class="tf-line ' + ((st === 'ok' || st === 'skip') ? 'done' : '') + '"></div>';
    }
  }
  var stc = cur ? (cur.state || 'idle') : 'idle';
  var label = cur ? (auto115StepLabel(cur.key) + (stc === 'running' ? '…' : '')) : '';
  var time = (cur && cur.at) ? auto115Time(cur.at) : '';
  var msg = cur ? String(cur.msg || '').replace(/\s+/g, ' ').trim() : '';
  return '<div class="tbm-flow">'
    + '<div class="tf-track">' + track + '</div>'
    + '<div class="tf-now">'
    + '<div class="tf-now-head">'
    + '<span class="tf-now-label ' + stc + '">' + escapeHtml(label) + '</span>'
    + (time ? '<span class="tf-now-time">' + escapeHtml(time) + '</span>' : '')
    + '</div>'
    + (msg ? '<div class="tf-now-msg ' + (stc === 'fail' ? 'err' : '') + '">' + escapeHtml(msg) + '</div>' : '')
    + '</div>'
    + '</div>';
}
/* 渲染任务详情：节点流程 + 重试/删除 + 整理表单（仅在「下载完成 · 待整理」时显示） */
function renderTbmTaskDetail(id){
  var t = auto115Task(id);
  if (!t) return;
  var titleEl = document.getElementById('tbmTaskTitle');
  if (titleEl) titleEl.textContent = auto115TaskTitle(t);
  var stepsEl = document.getElementById('tbmTaskSteps');
  if (stepsEl) stepsEl.innerHTML = tbmFlowHtml(t);
  /* 整理表单：仅当「下载完成且尚未整理」（wait=ok && 无 tbmType）时显示 */
  var orgBox = document.getElementById('tbmOrganizeBox');
  if (orgBox){
    var canOrganize = !!(t.tbm && Auto115Core.getStep(t, 'wait').state === 'ok' && !t.tbmType);
    orgBox.style.display = canOrganize ? '' : 'none';
    if (canOrganize){
      var input = document.getElementById('tbmTargetName');
      if (input) input.value = t.targetName || '';
      tbmSetType(t.tbmType || 'movie');
      tbmSyncConfirm();   // 有预填标题就直接可点，空标题则按钮置灰
    }
  }
}
/* 整理按钮：标题为空时置灰不可点，避免点下去弹「请输入标题」 */
function tbmSyncConfirm(){
  var input = document.getElementById('tbmTargetName');
  var btn = document.getElementById('tbmConfirmBtn');
  if (!input || !btn) return;
  btn.disabled = !String(input.value || '').trim();
}
/* 整理表单：切换影片/剧集 */
function tbmSetType(type){
  tbmOrganizeType = type;
  var btns = document.querySelectorAll('#tbmOrganizeBox .mc-tab');
  for (var i = 0; i < btns.length; i++){
    btns[i].classList.toggle('active', btns[i].getAttribute('data-ot') === type);
  }
}
/* 确认整理：写 tbmType/targetName，追加整理步骤（影片：定位/清理/移动/改名；剧集：定位/清理/移动/建季/改名/移入），从整理阶段重跑 */
function tbmConfirmOrganize(){
  var id = auto115TbmDetailId;
  var t = auto115Task(id);
  if (!t) return;
  var input = document.getElementById('tbmTargetName');
  var name = (input && input.value || '').trim();
  /* v338：磁力库多磁力仅下载（2 步表）；自动整理需按每条磁力定位落点，尚未支持，先明确拦住不静默走坏 */
  if (Auto115Core.isMultiMagnet(t)){
    showToast('多磁力任务的自动整理还没支持，请先在对应影片/剧集页整理', 'info');
    return;
  }
  if (!name){ showToast('请输入影片或剧集标题', 'error'); if (input) input.focus(); return; }
  t.tbmType = tbmOrganizeType;        // 'movie' | 'tv'
  t.type = tbmOrganizeType;           // 让 auto115TaskType 走对应步骤表（movie/tv）
  t.targetName = name;                // 整理身份（外部磁力改名路径用）
  t.tidy = true;                     // v335：标记整理任务，dispatch 走 auto115StepTidyMkdir（按标题定位），而非离线定位（按磁力 offlineName 匹配，对 tbm 整理永远失败）
  /* 追加整理步骤：跳过 submit/wait（已跑完），从定位文件夹起步。
     期三第 2 刀：剧集不再追加 mkdir2/move2（并入 rename 合并节点），影片/剧集 key 一致 */
  ['mkdir','cleanup','move','rename'].forEach(function(k){
    if (!Auto115Core.hasStep(t, k)) Auto115Core.getStep(t, k);   // 不存在才追加（重试整理幂等）
  });
  auto115Save(auto115DocOf(t)).then(function(){
    showToast('开始整理…', 'info');
    renderTbmTaskDetail(id);
    return auto115Run(t);             // 自动跑整理写链（wait 已 ok → 重查进度后接定位/清理/改名）
  });
}
/* 详情页通用操作：重试/删除（复用全局 auto115RetryTask / auto115RemoveTask，已库文档化） */
function tbmRetryTask(id){ auto115RetryTask(id); }
function tbmRemoveTask(id){ auto115RemoveTask(id); }
function tbmAbortTask(id){ auto115Abort(id); }

/* —— 概览长按操作：iOS 原生风格底部 Action Sheet —— */
var overviewSuppressClick = false;
/* container：可选，卡片所在的容器节点。首页三排横滑（#homeRows）与二级「全部」页（#allGrid）
   也用同一套长按菜单，所以不能再写死 #overviewGrid。 */
function bindOverviewLongPress(startIdx, container){
  var root = container || document.getElementById('overviewGrid');
  if (!root) return;
  var cards = root.querySelectorAll('.movie-card-wrap');
  for (var i = (startIdx || 0); i < cards.length; i++){
    (function(card){
      if (card.getAttribute('data-lp-bound')) return;   // 分批渲染会重复调用，绑过就别再绑（否则长按弹两次）
      card.setAttribute('data-lp-bound', '1');
      var timer = null, startX = 0, startY = 0, triggered = false;
      function getPoint(e){
        var t = e.touches && e.touches[0] ? e.touches[0] : (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0] : e);
        return { x: t.clientX || 0, y: t.clientY || 0 };
      }
      function start(e){
        triggered = false;
        var pt = getPoint(e);
        startX = pt.x; startY = pt.y;
        clearTimeout(timer);
        timer = setTimeout(function(){
          triggered = true;
          overviewSuppressClick = true;
          if (navigator.vibrate) navigator.vibrate(15);
          var id = decodeURIComponent(card.getAttribute('data-id'));
          loadFilm(id).then(function(film){
            var locked = film && film.locked;
            var isCustom = film && film.source === 'custom';
            var sheet = [
              { label: '编辑', icon: 'pencil', onClick: function(){ editReturnToDetail = true; newFilm(); openFilm(encodeURIComponent(id)); } },
              { label: '刷新', icon: 'refresh', onClick: function(){ refreshFilm(id); }, disabled: isCustom },
              { label: '下载元数据', icon: 'meta', onClick: function(){ downloadMetadata(id); } },
              { label: locked ? '解锁' : '锁定', icon: locked ? 'unlock' : 'lock', onClick: function(){ toggleLock(id); } },
              { label: '删除', danger: true, onClick: function(){
                  deleteFilm(id).then(function(){ showToast('已删除'); renderOverview(); });
                } }
            ];
            /* 仅「即将清除」影片出现：重置的是清除计时（updatedAt 归零重来），不刷新影片数据 */
            if (film && isFilmExpiringSoon(film)) sheet.splice(2, 0, { label: '重置清除', icon: 'clock', onClick: function(){ resetExpireTimer(id); } });
            showContextSheet('影片操作', sheet, { x: startX, y: startY });
          }).catch(function(){
            showContextSheet('影片操作', [
              { label: '编辑', icon: 'pencil', onClick: function(){ editReturnToDetail = true; newFilm(); openFilm(encodeURIComponent(id)); } },
              { label: '刷新', icon: 'refresh', onClick: function(){ refreshFilm(id); }, disabled: true },
              { label: '下载元数据', icon: 'meta', onClick: function(){ downloadMetadata(id); } },
              { label: '锁定', icon: 'lock', onClick: function(){ toggleLock(id); } },
              { label: '删除', danger: true, onClick: function(){
                  deleteFilm(id).then(function(){ showToast('已删除'); renderOverview(); });
                } }
            ], { x: startX, y: startY });
          });
        }, 520);
      }
      function move(e){
        if (timer == null) return;
        var pt = getPoint(e);
        if (Math.abs(pt.x - startX) > 10 || Math.abs(pt.y - startY) > 10){ clearTimeout(timer); timer = null; }
      }
      function end(e){
        clearTimeout(timer); timer = null;
        if (triggered){ e.preventDefault(); }
      }
      card.addEventListener('touchstart', start, { passive: true });
      card.addEventListener('touchmove', move, { passive: true });
      card.addEventListener('touchend', end, { passive: false });
      card.addEventListener('touchcancel', end, { passive: true });
      card.addEventListener('contextmenu', function(e){ e.preventDefault(); });
      // 点击打开详情：从 data-id 读取并走 openFilmDetail，避免内联 onclick 因片名特殊字符转义失败
      card.addEventListener('click', function(){
        var rawId = card.getAttribute('data-id');
        if (!rawId) return;
        openFilmDetail(rawId);
      });
    })(cards[i]);
  }
}

/* —— ZIP 打包工具：crc32 / utf8Bytes / gbkBytes / makeZip（store 模式，GBK 文件名编码，单文件离线可用）—— */
function crc32(buf){
  var table = crc32.table || (crc32.table = (function(){
    var t = []; for (var n = 0; n < 256; n++){ var c = n; for (var k = 0; k < 8; k++){ c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); } t[n] = c >>> 0; }
    return t;
  })());
  var crc = 0xFFFFFFFF;
  for (var i = 0; i < buf.length; i++){ crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xFF]; }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function utf8Bytes(s){
  // JS UTF-16 字符串手工编码为 UTF-8 字节（含代理对处理），用于 ZIP 中文文件名
  var out = [];
  for (var i = 0; i < s.length; i++){
    var c = s.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
    else if (c >= 0xD800 && c <= 0xDBFF){ var c2 = s.charCodeAt(++i); var cp = 0x10000 + ((c & 0x3FF) << 10) + (c2 & 0x3FF); out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F)); }
    else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
  }
  return out;
}
/* —— GBK 文件名编码：内联 Unicode→GBK 码表，使 Windows 资源管理器(GBK 代码页)正确显示中文名；不设 0x0800 UTF-8 标志位 —— */
var GBK_RAW="00a4a1e800a7a1ec00a8a1a700b0a1e300b1a1c000b7a1a400d7a1c100e0a8a400e1a8a200e8a8a800e9a8a600eaa8ba00eca8ac00eda8aa00f2a8b000f3a8ae00f7a1c200f9a8b400faa8b200fca8b90101a8a10113a8a5011ba8a7012ba8a90144a8bd0148a8be014da8ad016ba8b101cea8a301d0a8ab01d2a8af01d4a8b301d6a8b501d8a8b601daa8b701dca8b80251a8bb0261a8c002c7a1a602c9a1a502caa84002cba84102d9a8420391a6a10392a6a20393a6a30394a6a40395a6a50396a6a60397a6a70398a6a80399a6a9039aa6aa039ba6ab039ca6ac039da6ad039ea6ae039fa6af03a0a6b003a1a6b103a3a6b203a4a6b303a5a6b403a6a6b503a7a6b603a8a6b703a9a6b803b1a6c103b2a6c203b3a6c303b4a6c403b5a6c503b6a6c603b7a6c703b8a6c803b9a6c903baa6ca03bba6cb03bca6cc03bda6cd03bea6ce03bfa6cf03c0a6d003c1a6d103c3a6d203c4a6d303c5a6d403c6a6d503c7a6d603c8a6d703c9a6d80401a7a70410a7a10411a7a20412a7a30413a7a40414a7a50415a7a60416a7a80417a7a90418a7aa0419a7ab041aa7ac041ba7ad041ca7ae041da7af041ea7b0041fa7b10420a7b20421a7b30422a7b40423a7b50424a7b60425a7b70426a7b80427a7b90428a7ba0429a7bb042aa7bc042ba7bd042ca7be042da7bf042ea7c0042fa7c10430a7d10431a7d20432a7d30433a7d40434a7d50435a7d60436a7d80437a7d90438a7da0439a7db043aa7dc043ba7dd043ca7de043da7df043ea7e0043fa7e10440a7e20441a7e30442a7e40443a7e50444a7e60445a7e70446a7e80447a7e90448a7ea0449a7eb044aa7ec044ba7ed044ca7ee044da7ef044ea7f0044fa7f10451a7d72010a95c2013a8432014a1aa2015a8442016a1ac2018a1ae2019a1af201ca1b0201da1b12025a8452026a1ad2030a1eb2032a1e42033a1e52035a846203ba1f92103a1e62105a8472109a8482116a1ed2121a9592160a2f12161a2f22162a2f32163a2f42164a2f52165a2f62166a2f72167a2f82168a2f92169a2fa216aa2fb216ba2fc2170a2a12171a2a22172a2a32173a2a42174a2a52175a2a62176a2a72177a2a82178a2a92179a2aa2190a1fb2191a1fc2192a1fa2193a1fd2196a8492197a84a2198a84b2199a84c2208a1ca220fa1c72211a1c62215a84d221aa1cc221da1d8221ea1de221fa84e2220a1cf2223a84f2225a1ce2227a1c42228a1c52229a1c9222aa1c8222ba1d2222ea1d32234a1e02235a1df2236a1c32237a1cb223da1d72248a1d6224ca1d52252a8502260a1d92261a1d42264a1dc2265a1dd2266a8512267a852226ea1da226fa1db2295a8922299a1d122a5a1cd22bfa8532312a1d02460a2d92461a2da2462a2db2463a2dc2464a2dd2465a2de2466a2df2467a2e02468a2e12469a2e22474a2c52475a2c62476a2c72477a2c82478a2c92479a2ca247aa2cb247ba2cc247ca2cd247da2ce247ea2cf247fa2d02480a2d12481a2d22482a2d32483a2d42484a2d52485a2d62486a2d72487a2d82488a2b12489a2b2248aa2b3248ba2b4248ca2b5248da2b6248ea2b7248fa2b82490a2b92491a2ba2492a2bb2493a2bc2494a2bd2495a2be2496a2bf2497a2c02498a2c12499a2c2249aa2c3249ba2c42500a9a42501a9a52502a9a62503a9a72504a9a82505a9a92506a9aa2507a9ab2508a9ac2509a9ad250aa9ae250ba9af250ca9b0250da9b1250ea9b2250fa9b32510a9b42511a9b52512a9b62513a9b72514a9b82515a9b92516a9ba2517a9bb2518a9bc2519a9bd251aa9be251ba9bf251ca9c0251da9c1251ea9c2251fa9c32520a9c42521a9c52522a9c62523a9c72524a9c82525a9c92526a9ca2527a9cb2528a9cc2529a9cd252aa9ce252ba9cf252ca9d0252da9d1252ea9d2252fa9d32530a9d42531a9d52532a9d62533a9d72534a9d82535a9d92536a9da2537a9db2538a9dc2539a9dd253aa9de253ba9df253ca9e0253da9e1253ea9e2253fa9e32540a9e42541a9e52542a9e62543a9e72544a9e82545a9e92546a9ea2547a9eb2548a9ec2549a9ed254aa9ee254ba9ef2550a8542551a8552552a8562553a8572554a8582555a8592556a85a2557a85b2558a85c2559a85d255aa85e255ba85f255ca860255da861255ea862255fa8632560a8642561a8652562a8662563a8672564a8682565a8692566a86a2567a86b2568a86c2569a86d256aa86e256ba86f256ca870256da871256ea872256fa8732570a8742571a8752572a8762573a8772581a8782582a8792583a87a2584a87b2585a87c2586a87d2587a87e2588a8802589a881258aa882258ba883258ca884258da885258ea886258fa8872593a8882594a8892595a88a25a0a1f625a1a1f525b2a1f825b3a1f725bca88b25bda88c25c6a1f425c7a1f325cba1f025cea1f225cfa1f125e2a88d25e3a88e25e4a88f25e5a8902605a1ef2606a1ee2609a8912640a1e22642a1e13000a1a13001a1a23002a1a33003a1a83005a1a93006a9653007a9963008a1b43009a1b5300aa1b6300ba1b7300ca1b8300da1b9300ea1ba300fa1bb3010a1be3011a1bf3012a8933013a1fe3014a1b23015a1b33016a1bc3017a1bd301da894301ea8953021a9403022a9413023a9423024a9433025a9443026a9453027a9463028a9473029a9483041a4a13042a4a23043a4a33044a4a43045a4a53046a4a63047a4a73048a4a83049a4a9304aa4aa304ba4ab304ca4ac304da4ad304ea4ae304fa4af3050a4b03051a4b13052a4b23053a4b33054a4b43055a4b53056a4b63057a4b73058a4b83059a4b9305aa4ba305ba4bb305ca4bc305da4bd305ea4be305fa4bf3060a4c03061a4c13062a4c23063a4c33064a4c43065a4c53066a4c63067a4c73068a4c83069a4c9306aa4ca306ba4cb306ca4cc306da4cd306ea4ce306fa4cf3070a4d03071a4d13072a4d23073a4d33074a4d43075a4d53076a4d63077a4d73078a4d83079a4d9307aa4da307ba4db307ca4dc307da4dd307ea4de307fa4df3080a4e03081a4e13082a4e23083a4e33084a4e43085a4e53086a4e63087a4e73088a4e83089a4e9308aa4ea308ba4eb308ca4ec308da4ed308ea4ee308fa4ef3090a4f03091a4f13092a4f23093a4f3309ba961309ca962309da966309ea96730a1a5a130a2a5a230a3a5a330a4a5a430a5a5a530a6a5a630a7a5a730a8a5a830a9a5a930aaa5aa30aba5ab30aca5ac30ada5ad30aea5ae30afa5af30b0a5b030b1a5b130b2a5b230b3a5b330b4a5b430b5a5b530b6a5b630b7a5b730b8a5b830b9a5b930baa5ba30bba5bb30bca5bc30bda5bd30bea5be30bfa5bf30c0a5c030c1a5c130c2a5c230c3a5c330c4a5c430c5a5c530c6a5c630c7a5c730c8a5c830c9a5c930caa5ca30cba5cb30cca5cc30cda5cd30cea5ce30cfa5cf30d0a5d030d1a5d130d2a5d230d3a5d330d4a5d430d5a5d530d6a5d630d7a5d730d8a5d830d9a5d930daa5da30dba5db30dca5dc30dda5dd30dea5de30dfa5df30e0a5e030e1a5e130e2a5e230e3a5e330e4a5e430e5a5e530e6a5e630e7a5e730e8a5e830e9a5e930eaa5ea30eba5eb30eca5ec30eda5ed30eea5ee30efa5ef30f0a5f030f1a5f130f2a5f230f3a5f330f4a5f430f5a5f530f6a5f630fca96030fda96330fea9643105a8c53106a8c63107a8c73108a8c83109a8c9310aa8ca310ba8cb310ca8cc310da8cd310ea8ce310fa8cf3110a8d03111a8d13112a8d23113a8d33114a8d43115a8d53116a8d63117a8d73118a8d83119a8d9311aa8da311ba8db311ca8dc311da8dd311ea8de311fa8df3120a8e03121a8e13122a8e23123a8e33124a8e43125a8e53126a8e63127a8e73128a8e83129a8e93220a2e53221a2e63222a2e73223a2e83224a2e93225a2ea3226a2eb3227a2ec3228a2ed3229a2ee3231a95a32a3a949338ea94a338fa94b339ca94c339da94d339ea94e33a1a94f33c4a95033cea95133d1a95233d2a95333d5a9544e00d2bb4e01b6a14e0281404e03c6df4e0481414e0581424e0681434e07cdf24e08d5c94e09c8fd4e0ac9cf4e0bcfc24e0cd8a24e0db2bb4e0ed3eb4e0f81444e10d8a44e11b3f34e1281454e13d7a84e14c7d24e15d8a74e16cac04e1781464e18c7f04e19b1fb4e1ad2b54e1bb4d44e1cb6ab4e1dcbbf4e1ed8a94e1f81474e2081484e2181494e22b6aa4e23814a4e24c1bd4e25d1cf4e26814b4e27c9a54e28d8ad4e29814c4e2ab8f64e2bd1be4e2ce3dc4e2dd6d04e2e814d4e2f814e4e30b7e14e31814f4e32b4ae4e3381504e34c1d94e3581514e36d8bc4e3781524e38cde84e39b5a44e3aceaa4e3bd6f74e3c81534e3dc0f64e3ebed94e3fd8af4e4081544e4181554e4281564e43c4cb4e4481574e45bec34e4681584e47d8b14e48c3b44e49d2e54e4a81594e4bd6ae4e4cceda4e4dd5a74e4ebaf54e4fb7a64e50c0d64e51815a4e52c6b94e53c5d24e54c7c74e55815b4e56b9d44e57815c4e58b3cb4e59d2d24e5a815d4e5b815e4e5cd8bf4e5dbec54e5ec6f24e5fd2b24e60cfb04e61cfe74e62815f4e6381604e6481614e6581624e66cae94e6781634e6881644e69d8c04e6a81654e6b81664e6c81674e6d81684e6e81694e6f816a4e70c2f24e71c2d24e72816b4e73c8e94e74816c4e75816d4e76816e4e77816f4e7881704e7981714e7a81724e7b81734e7c81744e7d81754e7ec7ac4e7f81764e8081774e8181784e8281794e83817a4e84817b4e85817c4e86c1cb4e87817d4e88d3e84e89d5f94e8a817e4e8bcac24e8cb6fe4e8dd8a14e8ed3da4e8fbff74e9081804e91d4c64e92bba54e93d8c14e94cee54e95beae4e9681814e9781824e98d8a84e9981834e9ad1c74e9bd0a94e9c81844e9d81854e9e81864e9fd8bd4ea0d9ef4ea1cdf64ea2bfba4ea381874ea4bdbb4ea5baa54ea6d2e04ea7b2fa4ea8bae04ea9c4b64eaa81884eabcfed4eacbea94eadcda44eaec1c14eaf81894eb0818a4eb1818b4eb2c7d74eb3d9f14eb4818c4eb5d9f44eb6818d4eb7818e4eb8818f4eb981904ebac8cb4ebbd8e94ebc81914ebd81924ebe81934ebfd2da4ec0cab24ec1c8ca4ec2d8ec4ec3d8ea4ec4d8c64ec5bdf64ec6c6cd4ec7b3f04ec881944ec9d8eb4ecabdf14ecbbde94ecc81954ecdc8d44eceb4d34ecf81964ed081974ed1c2d84ed281984ed3b2d64ed4d7d04ed5cacb4ed6cbfb4ed7d5cc4ed8b8b64ed9cfc94eda81994edb819a4edc819b4eddd9da4eded8f04edfc7aa4ee0819c4ee1d8ee4ee2819d4ee3b4fa4ee4c1ee4ee5d2d44ee6819e4ee7819f4ee8d8ed4ee981a04eead2c74eebd8ef4eecc3c74eed81a14eee81a24eef81a34ef0d1f64ef181a44ef2d6d94ef3d8f24ef481a54ef5d8f54ef6bcfe4ef7bcdb4ef881a64ef981a74efa81a84efbc8ce4efc81a94efdb7dd4efe81aa4effb7c24f0081ab4f01c6f34f0281ac4f0381ad4f0481ae4f0581af4f0681b04f0781b14f0881b24f09d8f84f0ad2c14f0b81b34f0c81b44f0dcee94f0ebcbf4f0fb7fc4f10b7a54f11d0dd4f1281b54f1381b64f1481b74f1581b84f1681b94f17d6da4f18d3c54f19bbef4f1abbe14f1bd8f14f1c81ba4f1d81bb4f1ec9a14f1fceb04f20b4ab4f2181bc4f22d8f34f2381bd4f24c9cb4f25d8f64f26c2d74f27d8f74f2881be4f2981bf4f2aceb14f2bd8f94f2c81c04f2d81c14f2e81c24f2fb2ae4f30b9c04f3181c34f32d9a34f3381c44f34b0e94f3581c54f36c1e64f3781c64f38c9ec4f3981c74f3acbc54f3b81c84f3ccbc64f3dd9a44f3e81c94f3f81ca4f4081cb4f4181cc4f4281cd4f43b5e84f4481ce4f4581cf4f46b5ab4f4781d04f4881d14f4981d24f4a81d34f4b81d44f4c81d54f4dcebb4f4eb5cd4f4fd7a14f50d7f44f51d3d34f5281d64f53cce54f5481d74f55bace4f5681d84f57d9a24f58d9dc4f59d3e04f5ad8fd4f5bb7f04f5cd7f74f5dd8fe4f5ed8fa4f5fd9a14f60c4e34f6181d94f6281da4f63d3b64f64d8f44f65d9dd4f6681db4f67d8fb4f6881dc4f69c5e54f6a81dd4f6b81de4f6cc0d04f6d81df4f6e81e04f6fd1f04f70b0db4f7181e14f7281e24f73bcd14f74d9a64f7581e34f76d9a54f7781e44f7881e54f7981e64f7a81e74f7bd9ac4f7cd9ae4f7d81e84f7ed9ab4f7fcab94f8081e94f8181ea4f8281eb4f83d9a94f84d6b64f8581ec4f8681ed4f8781ee4f88b3de4f89d9a84f8a81ef4f8bc0fd4f8c81f04f8dcacc4f8e81f14f8fd9aa4f9081f24f91d9a74f9281f34f9381f44f94d9b04f9581f54f9681f64f97b6b14f9881f74f9981f84f9a81f94f9bb9a94f9c81fa4f9dd2c04f9e81fb4f9f81fc4fa0cfc04fa181fd4fa281fe4fa3c2c24fa482404fa5bdc44fa6d5ec4fa7b2e04fa8c7c84fa9bfeb4faad9ad4fab82414facd9af4fad82424faeceea4fafbaee4fb082434fb182444fb282454fb382464fb482474fb5c7d64fb682484fb782494fb8824a4fb9824b4fba824c4fbb824d4fbc824e4fbd824f4fbe82504fbfb1e34fc082514fc182524fc282534fc3b4d94fc4b6ed4fc5d9b44fc682544fc782554fc882564fc982574fcabfa14fcb82584fcc82594fcd825a4fced9de4fcfc7ce4fd0c0fe4fd1d9b84fd2825b4fd3825c4fd4825d4fd5825e4fd6825f4fd7cbd74fd8b7fd4fd982604fdad9b54fdb82614fdcd9b74fddb1a34fded3e14fdfd9b94fe082624fe1d0c54fe282634fe3d9b64fe482644fe582654fe6d9b14fe782664fe8d9b24fe9c1a94fead9b34feb82674fec82684fedbcf34feed0de4fefb8a94ff082694ff1bee34ff2826a4ff3d9bd4ff4826b4ff5826c4ff6826d4ff7826e4ff8d9ba4ff9826f4ffab0b34ffb82704ffc82714ffd82724ffed9c24fff82735000827450018275500282765003827750048278500582795006827a5007827b5008827c5009827d500a827e500b8280500cd9c4500db1b6500e8281500fd9bf50108282501182835012b5b9501382845014bef35015828550168286501782875018ccc85019baf2501ad2d0501b8288501cd9c3501d8289501e828a501fbde85020828b5021b3ab5022828c5023828d5024828e5025d9c55026beeb5027828f5028d9c65029d9bb502ac4df502b8290502cd9be502dd9c1502ed9c0502f829150308292503182935032829450338295503482965035829750368298503782995038829a5039829b503ad5ae503b829c503cd6b5503d829d503ec7e3503f829e5040829f504182a0504282a15043d9c8504482a2504582a3504682a45047bcd95048d9ca504982a5504a82a6504b82a7504cd9bc504d82a8504ed9cb504fc6ab505082a9505182aa505282ab505382ac505482ad5055d9c9505682ae505782af505882b0505982b1505ad7f6505b82b2505ccda3505d82b3505e82b4505f82b5506082b6506182b7506282b8506382b9506482ba5065bda1506682bb506782bc506882bd506982be506a82bf506b82c0506cd9cc506d82c1506e82c2506f82c3507082c4507182c5507282c6507382c7507482c8507582c95076c5bc5077cdb5507882ca507982cb507a82cc507bd9cd507c82cd507d82ce507ed9c7507fb3a55080bffe508182cf508282d0508382d1508482d25085b8b5508682d3508782d45088c0fc508982d5508a82d6508b82d7508c82d8508db0f8508e82d9508f82da509082db509182dc509282dd509382de509482df509582e0509682e1509782e2509882e3509982e4509a82e5509b82e6509c82e7509d82e8509e82e9509f82ea50a082eb50a182ec50a282ed50a3b4f650a482ee50a5d9ce50a682ef50a7d9cf50a8b4a250a9d9d050aa82f050ab82f150acb4df50ad82f250ae82f350af82f450b082f550b182f650b2b0c150b382f750b482f850b582f950b682fa50b782fb50b882fc50b982fd50bad9d150bbc9b550bc82fe50bd834050be834150bf834250c0834350c1834450c2834550c3834650c4834750c5834850c6834950c7834a50c8834b50c9834c50ca834d50cb834e50cc834f50cd835050ce835150cfcff150d0835250d1835350d2835450d3835550d4835650d5835750d6d9d250d7835850d8835950d9835a50dac1c550db835b50dc835c50dd835d50de835e50df835f50e0836050e1836150e2836250e3836350e4836450e5836550e6d9d650e7c9ae50e8836650e9836750ea836850eb836950ecd9d550edd9d450eed9d750ef836a50f0836b50f1836c50f2836d50f3cbdb50f4836e50f5bda950f6836f50f7837050f8837150f9837250fa837350fbc6a750fc837450fd837550fe837650ff837751008378510183795102837a5103837b5104837c5105837d5106d9d35107d9d85108837e51098380510a8381510bd9d9510c8382510d8383510e8384510f838551108386511183875112c8e551138388511483895115838a5116838b5117838c5118838d5119838e511a838f511b8390511c8391511d8392511e8393511f8394512083955121c0dc512283965123839751248398512583995126839a5127839b5128839c5129839d512a839e512b839f512c83a0512d83a1512e83a2512f83a3513083a4513183a5513283a6513383a7513483a8513583a9513683aa513783ab513883ac513983ad513a83ae513b83af513c83b0513d83b1513e83b2513fb6f95140d8a35141d4ca514283b35143d4aa5144d0d65145b3e45146d5d7514783b45148cfc85149b9e2514a83b5514bbfcb514c83b6514dc3e2514e83b7514f83b8515083b95151b6d2515283ba515383bb5154cdc35155d9ee5156d9f0515783bc515883bd515983be515ab5b3515b83bf515cb6b5515d83c0515e83c1515f83c2516083c3516183c45162bea4516383c5516483c65165c8eb516683c7516783c85168c8ab516983c9516a83ca516bb0cb516cb9ab516dc1f9516ed9e2516f83cb5170c0bc5171b9b2517283cc5173b9d85174d0cb5175b1f85176c6e45177bedf5178b5e45179d7c8517a83cd517bd1f8517cbce6517dcade517e83ce517f83cf5180bcbd5181d9e65182d8e7518383d0518483d15185c4da518683d2518783d35188b8d45189c8bd518a83d4518b83d5518cb2e1518dd4d9518e83d6518f83d7519083d8519183d95192c3b0519383da519483db5195c3e15196daa25197c8df519883dc5199d0b4519a83dd519bbefc519cc5a9519d83de519e83df519f83e051a0b9da51a183e151a2daa351a383e251a4d4a951a5daa451a683e351a783e451a883e551a983e651aa83e751abd9fb51acb6ac51ad83e851ae83e951afb7eb51b0b1f951b1d9fc51b2b3e551b3bef651b483ea51b5bff651b6d2b151b7c0e451b883eb51b983ec51ba83ed51bbb6b351bcd9fe51bdd9fd51be83ee51bf83ef51c0bebb51c183f051c283f151c383f251c4c6e051c583f351c6d7bc51c7daa151c883f451c9c1b951ca83f551cbb5f251ccc1e851cd83f651ce83f751cfbcf551d083f851d1b4d551d283f951d383fa51d483fb51d583fc51d683fd51d783fe51d8844051d9844151da844251dbc1dd51dc844351ddc4fd51de844451df844551e0bcb851e1b7b251e2844651e3844751e4b7ef51e5844851e6844951e7844a51e8844b51e9844c51ea844d51ebd9ec51ec844e51edc6be51ee844f51efbfad51f0bbcb51f1845051f2845151f3b5ca51f4845251f5dbc951f6d0d751f7845351f8cdb951f9b0bc51fab3f651fbbbf751fcdbca51fdbaaf51fe845451ffd4e45200b5b65201b5f35202d8d65203c8d052048455520584565206b7d65207c7d05208d8d752098457520abfaf520b8458520c8459520ddbbb520ed8d8520f845a5210845b5211d0cc5212bbae5213845c5214845d5215845e5216ebbe5217c1d05218c1f55219d4f2521ab8d5521bb4b4521c845f521db3f5521e8460521f84615220c9be5221846252228463522384645224c5d05225846552268466522784675228c5d95229c0fb522a8468522bb1f0522c8469522dd8d9522eb9ce522f846a5230b5bd5231846b5232846c5233d8da5234846d5235846e5236d6c65237cba25238c8af5239c9b2523ab4cc523bbfcc523c846f523db9f4523e8470523fd8db5240d8dc5241b6e75242bcc15243ccea524484715245847252468473524784745248847552498476524acff7524b8477524cd8dd524dc7b0524e8478524f84795250b9d05251bda35252847a5253847b5254ccde5255847c5256c6ca5257847d5258847e52598480525a8481525b8482525cd8e0525d8483525ed8de525f8484526084855261d8df5262848652638487526484885265b0fe526684895267bee75268848a5269caa3526abcf4526b848b526c848c526d848d526e848e526fb8b15270848f527184905272b8ee52738491527484925275849352768494527784955278849652798497527a8498527b8499527c849a527dd8e2527e849b527fbdcb5280849c5281d8e45282d8e35283849d5284849e5285849f528684a0528784a15288c5fc528984a2528a84a3528b84a4528c84a5528d84a6528e84a7528f84a85290d8e5529184a9529284aa5293d8e6529484ab529584ac529684ad529784ae529884af529984b0529a84b1529bc1a6529c84b2529dc8b0529eb0ec529fb9a652a0bcd352a1cef152a2dbbd52a3c1d352a484b352a584b452a684b552a784b652a8b6af52a9d6fa52aac5ac52abbdd952acdbbe52addbbf52ae84b752af84b852b084b952b1c0f852b2bea252b3c0cd52b484ba52b584bb52b684bc52b784bd52b884be52b984bf52ba84c052bb84c152bc84c252bd84c352bedbc052bfcac652c084c452c184c552c284c652c3b2aa52c484c752c584c852c684c952c7d3c252c884ca52c9c3e352ca84cb52cbd1ab52cc84cc52cd84cd52ce84ce52cf84cf52d0dbc252d184d052d2c0d552d384d152d484d252d584d352d6dbc352d784d452d8bfb152d984d552da84d652db84d752dc84d852dd84d952de84da52dfc4bc52e084db52e184dc52e284dd52e384de52e4c7da52e584df52e684e052e784e152e884e252e984e352ea84e452eb84e552ec84e652ed84e752ee84e852ef84e952f0dbc452f184ea52f284eb52f384ec52f484ed52f584ee52f684ef52f784f052f884f152f9d9e852fac9d752fb84f252fc84f352fd84f452feb9b452ffcef05300d4c8530184f5530284f6530384f7530484f85305b0fc5306b4d2530784f95308d0d9530984fa530a84fb530b84fc530c84fd530dd9e9530e84fe530fdecb5310d9eb531185405312854153138542531485435315d8b05316bbaf5317b1b1531885445319b3d7531ad8ce531b8545531c8546531dd4d1531e8547531f85485320bdb35321bfef532285495323cfbb5324854a5325854b5326d8d05327854c5328854d5329854e532ab7cb532b854f532c8550532d8551532ed8d1532f8552533085535331855453328555533385565334855753358558533685595337855a5338855b5339c6a5533ac7f8533bd2bd533c855c533d855d533ed8d2533fc4e45340855e5341caae5342855f5343c7a7534485605345d8a6534685615347c9fd5348cee75349bbdc534ab0eb534b8562534c8563534d8564534ebbaa534fd0ad535085655351b1b05352d7e45353d7bf535485665355b5a55356c2f45357c4cf5358856753598568535ab2a9535b8569535cb2b7535d856a535eb1e5535fdfb25360d5bc5361bfa85362c2ac5363d8d55364c2b15365856b5366d8d45367ced45368856c5369dae0536a856d536bcec0536c856e536d856f536ed8b4536fc3ae5370d3a15371cea3537285705373bcb45374c8b45375c2d1537685715377beed5378d0b653798572537adae1537b8573537c8574537d8575537e8576537fc7e453808577538185785382b3a7538385795384b6f25385ccfc5386c0fa5387857a5388857b5389c0f7538a857c538bd1b9538cd1e1538dd8c7538e857d538f857e53908580539185815392858253938583539485845395b2de53968585539785865398c0e553998587539abaf1539b8588539c8589539dd8c8539e858a539fd4ad53a0858b53a1858c53a2cfe153a3d8c953a4858d53a5d8ca53a6cfc353a7858e53a8b3f853a9bec753aa858f53ab859053ac859153ad859253aed8cb53af859353b0859453b1859553b2859653b3859753b4859853b5859953b6dbcc53b7859a53b8859b53b9859c53ba859d53bbc8a553bc859e53bd859f53be85a053bfcfd853c085a153c1c8fe53c2b2ce53c385a253c485a353c585a453c685a553c785a653c8d3d653c9b2e653cabcb053cbd3d153cccbab53cdb7b453ce85a753cf85a853d085a953d1b7a253d285aa53d385ab53d4cae553d585ac53d6c8a153d7cadc53d8b1e453d9d0f053da85ad53dbc5d153dc85ae53dd85af53de85b053dfdbc553e0b5fe53e185b153e285b253e3bfda53e4b9c553e5bee453e6c1ed53e785b353e8dfb653e9dfb553ead6bb53ebbdd053ecd5d953edb0c853eeb6a353efbfc953f0cca853f1dfb353f2cab753f3d3d253f485b453f5d8cf53f6d2b653f7bac553f8cbbe53f9ccbe53fa85b553fbdfb753fcb5f053fddfb453fe85b653ff85b7540085b85401d3f5540285b95403b3d45404b8f7540585ba5406dfba540785bb5408bacf5409bcaa540ab5f5540b85bc540ccdac540dc3fb540ebaf3540fc0f45410cdc25411cff25412dfb85413cfc5541485bd5415c2c05416dfb95417c2f0541885be541985bf541a85c0541bbefd541c85c1541dc1df541ecdcc541fd2f75420b7cd5421dfc1542285c25423dfc4542485c3542585c45426b7f15427b0c95428b6d65429b7d4542a85c5542bbaac542cccfd542dbfd4542ecbb1542fc6f4543085c65431d6a85432dfc5543385c75434cee25435b3b3543685c8543785c95438cefc5439b4b5543a85ca543bcec7543cbaf0543d85cb543ecee1543f85cc5440d1bd544185cd544285ce5443dfc0544485cf544585d05446b4f4544785d15448b3ca544985d2544ab8e6544bdfbb544c85d3544d85d4544e85d5544f85d65450c4c5545185d75452dfbc5453dfbd5454dfbe5455c5bb5456dfbf5457dfc25458d4b15459dfc3545a85d8545bc7ba545cced8545d85d9545e85da545f85db546085dc546185dd5462c4d8546385de5464dfca546585df5466dfcf546785e05468d6dc546985e1546a85e2546b85e3546c85e4546d85e5546e85e6546f85e7547085e85471dfc95472dfda5473ceb6547485e95475bac75476dfce5477dfc85478c5de547985ea547a85eb547bc9eb547cbaf4547dc3fc547e85ec547f85ed5480bed7548185ee5482dfc6548385ef5484dfcd548585f05486c5d8548785f1548885f2548985f3548a85f4548bd5a6548cbacd548d85f5548ebecc548fd3bd5490b8c0549185f65492d6e4549385f75494dfc75495b9be5496bfa7549785f8549885f95499c1fc549adfcb549bdfcc549c85fa549ddfd0549e85fb549f85fc54a085fd54a185fe54a2864054a3dfdb54a4dfe554a5864154a6dfd754a7dfd654a8d7c954a9dfe354aadfe454abe5eb54acd2a754addfd254ae864254afbfa954b0864354b1d4db54b2864454b3bfc854b4dfd454b5864554b6864654b7864754b8cfcc54b9864854ba864954bbdfdd54bc864a54bdd1ca54be864b54bfdfde54c0b0a754c1c6b754c2dfd354c3864c54c4bae554c5864d54c6b6df54c7cddb54c8b9fe54c9d4d554ca864e54cb864f54ccdfdf54cdcfec54ceb0a554cfdfe754d0dfd154d1d1c654d2dfd554d3dfd854d4dfd954d5dfdc54d6865054d7bba954d8865154d9dfe054dadfe154db865254dcdfe254dddfe654dedfe854dfd3b454e0865354e1865454e2865554e3865654e4865754e5b8e754e6c5b654e7dfea54e8c9da54e9c1a854eac4c454eb865854ec865954edbfde54eecff854ef865a54f0865b54f1865c54f2d5dc54f3dfee54f4865d54f5865e54f6865f54f7866054f8866154f9866254fab2b854fb866354fcbadf54fddfec54fe866454ffdbc1550086655501d1e4550286665503866755048668550586695506cbf45507b4bd5508866a5509b0a6550a866b550b866c550c866d550d866e550e866f550fdff15510ccc65511dff255128670551386715514dfed5515867255168673551786745518867555198676551a8677551bdfe9551c8678551d8679551e867a551f867b5520dfeb5521867c5522dfef5523dff05524bbbd5525867d5526867e5527dff35528868055298681552adff4552b8682552cbba3552d8683552ecadb552fcea85530e0a75531b3aa553286845533e0a65534868555358686553686875537e0a15538868855398689553a868a553b868b553cdffe553d868c553ecdd9553fdffc5540868d5541dffa5542868e5543bfd05544d7c45545868f5546c9cc55478690554886915549dff8554ab0a1554b8692554c8693554d8694554e8695554f86965550dffd5551869755528698555386995554869a5555dffb5556e0a25557869b5558869c5559869d555a869e555b869f555ce0a8555d86a0555e86a1555f86a2556086a35561b7c8556286a4556386a55564c6a15565c9b65566c0b25567dff5556886a6556986a7556ac5be556b86a8556cd8c4556ddff9556ec4f6556f86a9557086aa557186ab557286ac557386ad557486ae5575e0a35576e0a45577e0a55578d0a5557986af557a86b0557be0b4557ccce4557d86b1557ee0b1557f86b25580bfa65581e0af5582ceb95583e0ab5584c9c6558586b3558686b45587c0ae5588e0ae5589baed558abab0558be0a9558c86b5558d86b6558e86b7558fdff6559086b85591e0b3559286b9559386ba5594e0b8559586bb559686bc559786bd5598b4ad5599e0b9559a86be559b86bf559ccfb2559dbac8559e86c0559fe0b055a086c155a186c255a286c355a386c455a486c555a586c655a686c755a7d0fa55a886c855a986c955aa86ca55ab86cb55ac86cc55ad86cd55ae86ce55af86cf55b086d055b1e0ac55b286d155b3d4fb55b486d255b5dff755b686d355b7c5e755b886d455b9e0ad55ba86d555bbd3f755bc86d655bde0b655bee0b755bf86d755c086d855c186d955c286da55c386db55c4e0c455c5d0e155c686dc55c786dd55c886de55c9e0bc55ca86df55cb86e055cce0c955cde0ca55ce86e155cf86e255d086e355d1e0be55d2e0aa55d3c9a455d4e0c155d586e455d6e0b255d786e555d886e655d986e755da86e855db86e955dccac855dde0c355de86ea55dfe0b555e086eb55e1cecb55e286ec55e3cbc355e4e0cd55e5e0c655e6e0c255e786ed55e8e0cb55e986ee55eae0ba55ebe0bf55ece0c055ed86ef55ee86f055efe0c555f086f155f186f255f2e0c755f3e0c855f486f355f5e0cc55f686f455f7e0bb55f886f555f986f655fa86f755fb86f855fc86f955fdcbd455fee0d555ff86fa5600e0d65601e0d2560286fb560386fc560486fd560586fe56068740560787415608e0d05609bcce560a8742560b8743560ce0d1560d8744560eb8c2560fd8c556108745561187465612874756138748561487495615874a5616874b5617874c5618d0ea5619874d561a874e561bc2ef561c874f561d8750561ee0cf561fe0bd5620875156218752562287535623e0d45624e0d356258754562687555627e0d75628875656298757562a8758562b8759562ce0dc562de0d8562e875a562f875b5630875c5631d6f65632b3b05633875d5634d7ec5635875e5636cbbb5637875f563887605639e0da563a8761563bcefb563c8762563d8763563e8764563fbad956408765564187665642876756438768564487695645876a5646876b5647876c5648876d5649876e564a876f564b8770564ce0e1564de0dd564ed2ad564f8771565087725651877356528774565387755654e0e256558776565687775657e0db5658e0d95659e0df565a8778565b8779565ce0e0565d877a565e877b565f877c5660877d5661877e5662e0de566387805664e0e45665878156668782566787835668c6f75669d8ac566ad4eb566be0e6566ccac9566d8784566e8785566f8786567087875671e0e556728788567387895674878a5675878b5676b8c15677878c5678878d5679878e567a878f567be0e7567ce0e8567d8790567e8791567f879256808793568187945682879556838796568487975685e0e95686e0e356878798568887995689879a568a879b568b879c568c879d568d879e568ebabf568fcce75690879f569187a0569287a15693e0ea569487a2569587a3569687a4569787a5569887a6569987a7569a87a8569b87a9569c87aa569d87ab569e87ac569f87ad56a087ae56a187af56a287b056a3cff956a487b156a587b256a687b356a787b456a887b556a987b656aa87b756ab87b856ac87b956ad87ba56ae87bb56afe0eb56b087bc56b187bd56b287be56b387bf56b487c056b587c156b687c256b7c8c256b887c356b987c456ba87c556bb87c656bcbdc056bd87c756be87c856bf87c956c087ca56c187cb56c287cc56c387cd56c487ce56c587cf56c687d056c787d156c887d256c987d356cac4d256cb87d456cc87d556cd87d656ce87d756cf87d856d087d956d187da56d287db56d387dc56d4e0ec56d587dd56d687de56d7e0ed56d887df56d987e056dac7f456dbcbc456dc87e156dde0ee56debbd856dfd8b656e0d2f256e1e0ef56e2cdc556e387e256e4b6da56e587e356e687e456e787e556e887e656e987e756ea87e856ebe0f156ec87e956edd4b056ee87ea56ef87eb56f0c0a756f1b4d156f287ec56f387ed56f4cea756f5e0f056f687ee56f787ef56f887f056f9e0f256fab9cc56fb87f156fc87f256fdb9fa56fecdbc56ffe0f3570087f3570187f4570287f55703c6d45704e0f4570587f65706d4b2570787f75708c8a65709e0f6570ae0f5570b87f8570c87f9570d87fa570e87fb570f87fc571087fd571187fe5712884057138841571488425715884357168844571788455718884657198847571a8848571b8849571ce0f7571d884a571e884b571fcdc15720884c5721884d5722884e5723caa55724884f5725885057268851572788525728d4da5729dbd7572adbd9572b8853572cdbd8572db9e7572edbdc572fdbdd5730b5d857318854573288555733dbda573488565735885757368858573788595738885a5739dbdb573ab3a1573bdbdf573c885b573d885c573ebbf8573f885d5740d6b75741885e5742dbe05743885f5744886057458861574688625747bef95748886357498864574ab7bb574b8865574cdbd0574dccae574ebfb2574fbbb55750d7f85751bfd3575288665753886757548868575588695756886a5757bfe95758886b5759886c575abce1575bccb3575cdbde575db0d3575eceeb575fb7d85760d7b95761c6c25762886d5763886e5764c0a45765886f5766ccb9576788705768dbe75769dbe1576ac6ba576bdbe3576c8871576ddbe8576e8872576fc5f75770887357718874577288755773dbea57748876577588775776dbe95777bfc05778887857798879577a887a577bdbe6577cdbe5577d887b577e887c577f887d5780887e578188805782b4b95783c0ac5784c2a25785dbe25786dbe4578788815788888257898883578a8884578bd0cd578cdbed578d8885578e8886578f888757908888579188895792c0dd5793dbf25794888a5795888b5796888c5797888d5798888e5799888f579a8890579bb6e2579c8891579d8892579e8893579f889457a0dbf357a1dbd257a2b9b857a3d4ab57a4dbec57a5889557a6bfd157a7dbf057a8889657a9dbd157aa889757abb5e657ac889857addbeb57aebfe557af889957b0889a57b1889b57b2dbee57b3889c57b4dbf157b5889d57b6889e57b7889f57b8dbf957b988a057ba88a157bb88a257bc88a357bd88a457be88a557bf88a657c088a757c188a857c2b9a157c3b0a357c488a957c588aa57c688ab57c788ac57c888ad57c988ae57ca88af57cbc2f157cc88b057cd88b157ceb3c757cfdbef57d088b257d188b357d2dbf857d388b457d4c6d257d5dbf457d688b557d788b657d8dbf557d9dbf757dadbf657db88b757dc88b857dddbfe57de88b957dfd3f257e0b2ba57e188ba57e288bb57e388bc57e4dbfd57e588bd57e688be57e788bf57e888c057e988c157ea88c257eb88c357ec88c457eddca457ee88c557efdbfb57f088c657f188c757f288c857f388c957f4dbfa57f588ca57f688cb57f788cc57f8dbfc57f9c5e057fabbf957fb88cd57fc88ce57fddca357fe88cf57ff88d05800dca5580188d15802ccc3580388d2580488d3580588d45806b6d15807ddc0580888d5580988d6580a88d7580bdca1580c88d8580ddca2580e88d9580f88da581088db5811c7b5581288dc581388dd581488de5815b6e9581688df581788e0581888e15819dca7581a88e2581b88e3581c88e4581d88e5581edca6581f88e65820dca95821b1a4582288e7582388e85824b5cc582588e9582688ea582788eb582888ec582988ed582abfb0582b88ee582c88ef582d88f0582e88f1582f88f25830d1df583188f3583288f4583388f5583488f65835b6c2583688f7583788f8583888f9583988fa583a88fb583b88fc583c88fd583d88fe583e8940583f8941584089425841894358428944584389455844dca8584589465846894758478948584889495849894a584a894b584b894c584ccbfa584debf3584e894d584f894e5850894f5851cbdc58528950585389515854cbfe5855895258568953585789545858ccc158598955585a8956585b8957585c8958585d8959585ec8fb585f895a5860895b5861895c5862895d5863895e5864895f5865dcaa58668960586789615868896258698963586a8964586bccee586cdcab586d8965586e8966586f896758708968587189695872896a5873896b5874896c5875896d5876896e5877896f5878897058798971587a8972587b8973587c8974587d8975587edbd3587f89765880dcaf5881dcac588289775883beb3588489785885cafb588689795887897a5888897b5889dcad588a897c588b897d588c897e588d8980588e8981588f898258908983589189845892c9ca5893c4b958948985589589865896898758978988589889895899c7bd589adcae589b898a589c898b589d898c589ed4f6589fd0e658a0898d58a1898e58a2898f58a3899058a4899158a5899258a6899358a7899458a8c4ab58a9b6d558aa899558ab899658ac899758ad899858ae899958af899a58b0899b58b1899c58b2899d58b3899e58b4899f58b589a058b689a158b789a258b889a358b989a458ba89a558bb89a658bcdbd458bd89a758be89a858bf89a958c089aa58c1b1da58c289ab58c389ac58c489ad58c5dbd558c689ae58c789af58c889b058c989b158ca89b258cb89b358cc89b458cd89b558ce89b658cf89b758d089b858d1dbd658d289b958d389ba58d489bb58d5babe58d689bc58d789bd58d889be58d989bf58da89c058db89c158dc89c258dd89c358de89c458df89c558e089c658e189c758e289c858e389c958e4c8c058e589ca58e689cb58e789cc58e889cd58e989ce58ea89cf58ebcabf58ecc8c958ed89d058eed7b358ef89d158f0c9f958f189d258f289d358f3bfc758f489d458f589d558f6baf858f789d658f889d758f9d2bc58fa89d858fb89d958fc89da58fd89db58fe89dc58ff89dd590089de590189df5902e2ba590389e05904b4a6590589e1590689e25907b1b8590889e3590989e4590a89e5590b89e6590c89e7590db8b4590e89e8590fcfc4591089e9591189ea591289eb591389ec5914d9e75915cfa65916cde2591789ed591889ee5919d9ed591ab6e0591b89ef591cd2b9591d89f0591e89f1591fb9bb592089f2592189f3592289f4592389f55924e2b95925e2b7592689f65927b4f3592889f75929ccec592accab592bb7f2592c89f8592dd8b2592ed1eb592fbabb593089f95931caa7593289fa593389fb5934cdb7593589fc593689fd5937d2c45938bfe45939bcd0593ab6e1593b89fe593cdec5593d8a40593e8a41593f8a4259408a435941dec65942dbbc59438a445944d1d959458a4559468a465947c6e65948c4ce5949b7ee594a8a47594bb7dc594c8a48594d8a49594ebffc594fd7e059508a4a5951c6f559528a4b59538a4c5954b1bc5955dec85956bdb15957ccd75958deca59598a4d595adec9595b8a4e595c8a4f595d8a50595e8a51595f8a525960b5ec59618a535962c9dd59638a5459648a555965b0c259668a5659678a5759688a5859698a59596a8a5a596b8a5b596c8a5c596d8a5d596e8a5e596f8a5f59708a6059718a6159728a625973c5ae5974c5ab59758a635976c4cc59778a645978bce95979cbfd597a8a65597b8a66597c8a67597dbac3597e8a68597f8a6959808a6a5981e5f95982c8e75983e5fa5984cdfd59858a6b5986d7b15987b8be5988c2e859898a6c598ac8d1598b8a6d598c8a6e598de5fb598e8a6f598f8a7059908a7159918a725992b6ca5993bccb59948a7359958a745996d1fd5997e6a159988a755999c3ee599a8a76599b8a77599c8a78599d8a79599ee6a4599f8a7a59a08a7b59a18a7c59a28a7d59a3e5fe59a4e6a559a5cdd759a68a7e59a78a8059a8b7c159a9e5fc59aae5fd59abe6a359ac8a8159ad8a8259aec4dd59afe6a859b08a8359b18a8459b2e6a759b38a8559b48a8659b58a8759b68a8859b78a8959b88a8a59b9c3c359ba8a8b59bbc6de59bc8a8c59bd8a8d59bee6aa59bf8a8e59c08a8f59c18a9059c28a9159c38a9259c48a9359c58a9459c6c4b759c78a9559c88a9659c98a9759cae6a259cbcabc59cc8a9859cd8a9959ce8a9a59cf8a9b59d0bde359d1b9c359d2e6a659d3d0d559d4ceaf59d58a9c59d68a9d59d7e6a959d8e6b059d98a9e59dad2a659db8a9f59dcbdaa59dde6ad59de8aa059df8aa159e08aa259e18aa359e28aa459e3e6af59e48aa559e5c0d159e68aa659e78aa759e8d2cc59e98aa859ea8aa959eb8aaa59ecbca759ed8aab59ee8aac59ef8aad59f08aae59f18aaf59f28ab059f38ab159f48ab259f58ab359f68ab459f78ab559f88ab659f9e6b159fa8ab759fbd2f659fc8ab859fd8ab959fe8aba59ffd7cb5a008abb5a01cdfe5a028abc5a03cdde5a04c2a65a05e6ab5a06e6ac5a07bdbf5a08e6ae5a09e6b35a0a8abd5a0b8abe5a0ce6b25a0d8abf5a0e8ac05a0f8ac15a108ac25a11e6b65a128ac35a13e6b85a148ac45a158ac55a168ac65a178ac75a18c4ef5a198ac85a1a8ac95a1b8aca5a1cc4c85a1d8acb5a1e8acc5a1fbeea5a20c9ef5a218acd5a228ace5a23e6b75a248acf5a25b6f05a268ad05a278ad15a288ad25a29c3e45a2a8ad35a2b8ad45a2c8ad55a2d8ad65a2e8ad75a2f8ad85a308ad95a31d3e95a32e6b45a338ada5a34e6b55a358adb5a36c8a25a378adc5a388add5a398ade5a3a8adf5a3b8ae05a3ce6bd5a3d8ae15a3e8ae25a3f8ae35a40e6b95a418ae45a428ae55a438ae65a448ae75a458ae85a46c6c55a478ae95a488aea5a49cdf15a4ae6bb5a4b8aeb5a4c8aec5a4d8aed5a4e8aee5a4f8aef5a508af05a518af15a528af25a538af35a548af45a55e6bc5a568af55a578af65a588af75a598af85a5abbe95a5b8af95a5c8afa5a5d8afb5a5e8afc5a5f8afd5a608afe5a618b405a62e6be5a638b415a648b425a658b435a668b445a67e6ba5a688b455a698b465a6ac0b75a6b8b475a6c8b485a6d8b495a6e8b4a5a6f8b4b5a708b4c5a718b4d5a728b4e5a738b4f5a74d3a45a75e6bf5a76c9f45a77e6c35a788b505a798b515a7ae6c45a7b8b525a7c8b535a7d8b545a7e8b555a7fd0f65a808b565a818b575a828b585a838b595a848b5a5a858b5b5a868b5c5a878b5d5a888b5e5a898b5f5a8a8b605a8b8b615a8c8b625a8d8b635a8e8b645a8f8b655a908b665a918b675a92c3bd5a938b685a948b695a958b6a5a968b6b5a978b6c5a988b6d5a998b6e5a9ac3c45a9be6c25a9c8b6f5a9d8b705a9e8b715a9f8b725aa08b735aa18b745aa28b755aa38b765aa48b775aa58b785aa68b795aa78b7a5aa88b7b5aa98b7c5aaae6c15aab8b7d5aac8b7e5aad8b805aae8b815aaf8b825ab08b835ab18b845ab2e6c75ab3cfb15ab48b855ab5ebf45ab68b865ab78b875ab8e6ca5ab98b885aba8b895abb8b8a5abc8b8b5abd8b8c5abee6c55abf8b8d5ac08b8e5ac1bcde5ac2c9a95ac38b8f5ac48b905ac58b915ac68b925ac78b935ac88b945ac9bcb55aca8b955acb8b965acccfd35acd8b975ace8b985acf8b995ad08b9a5ad18b9b5ad2e6c85ad38b9c5ad4e6c95ad58b9d5ad6e6ce5ad78b9e5ad8e6d05ad98b9f5ada8ba05adb8ba15adce6d15add8ba25ade8ba35adf8ba45ae0e6cb5ae1b5d55ae28ba55ae3e6cc5ae48ba65ae58ba75ae6e6cf5ae78ba85ae88ba95ae9c4db5aea8baa5aebe6c65aec8bab5aed8bac5aee8bad5aef8bae5af08baf5af1e6cd5af28bb05af38bb15af48bb25af58bb35af68bb45af78bb55af88bb65af98bb75afa8bb85afb8bb95afc8bba5afd8bbb5afe8bbc5aff8bbd5b008bbe5b018bbf5b028bc05b038bc15b048bc25b058bc35b068bc45b078bc55b088bc65b09e6d25b0a8bc75b0b8bc85b0c8bc95b0d8bca5b0e8bcb5b0f8bcc5b108bcd5b118bce5b128bcf5b138bd05b148bd15b158bd25b16e6d45b17e6d35b188bd35b198bd45b1a8bd55b1b8bd65b1c8bd75b1d8bd85b1e8bd95b1f8bda5b208bdb5b218bdc5b228bdd5b238bde5b248bdf5b258be05b268be15b278be25b288be35b298be45b2a8be55b2b8be65b2c8be75b2d8be85b2e8be95b2f8bea5b308beb5b318bec5b32e6d55b338bed5b34d9f85b358bee5b368bef5b37e6d65b388bf05b398bf15b3a8bf25b3b8bf35b3c8bf45b3d8bf55b3e8bf65b3f8bf75b40e6d75b418bf85b428bf95b438bfa5b448bfb5b458bfc5b468bfd5b478bfe5b488c405b498c415b4a8c425b4b8c435b4c8c445b4d8c455b4e8c465b4f8c475b50d7d35b51e6dd5b528c485b53e6de5b54bfd75b55d4d05b568c495b57d7d65b58b4e65b59cbef5b5ae6da5b5bd8c35b5cd7ce5b5dd0a25b5e8c4a5b5fc3cf5b608c4b5b618c4c5b62e6df5b63bcbe5b64b9c25b65e6db5b66d1a75b678c4d5b688c4e5b69baa25b6ac2cf5b6b8c4f5b6cd8ab5b6d8c505b6e8c515b6f8c525b70caeb5b71e5ee5b728c535b73e6dc5b748c545b75b7f55b768c555b778c565b788c575b798c585b7ac8e65b7b8c595b7c8c5a5b7dc4f55b7e8c5b5b7f8c5c5b80e5b25b81c4fe5b828c5d5b83cbfc5b84e5b35b85d5ac5b868c5e5b87d3ee5b88cad85b89b0b25b8a8c5f5b8bcbce5b8ccdea5b8d8c605b8e8c615b8fbaea5b908c625b918c635b928c645b93e5b55b948c655b95e5b45b968c665b97d7da5b98b9d95b99d6e65b9ab6a85b9bcdf05b9cd2cb5b9db1a65b9ecab55b9f8c675ba0b3e85ba1c9f35ba2bfcd5ba3d0fb5ba4cad25ba5e5b65ba6bbc25ba78c685ba88c695ba98c6a5baacfdc5babb9ac5bac8c6b5bad8c6c5bae8c6d5baf8c6e5bb0d4d75bb18c6f5bb28c705bb3baa65bb4d1e75bb5cffc5bb6bcd25bb78c715bb8e5b75bb9c8dd5bba8c725bbb8c735bbc8c745bbdbfed5bbeb1f65bbfcbde5bc08c755bc18c765bc2bcc55bc38c775bc4bcc45bc5d2fa5bc6c3dc5bc7bfdc5bc88c785bc98c795bca8c7a5bcb8c7b5bccb8bb5bcd8c7c5bce8c7d5bcf8c7e5bd0c3c25bd18c805bd2baae5bd3d4a25bd48c815bd58c825bd68c835bd78c845bd88c855bd98c865bda8c875bdb8c885bdc8c895bddc7de5bdec4af5bdfb2ec5be08c8a5be1b9d15be28c8b5be38c8c5be4e5bb5be5c1c85be68c8d5be78c8e5be8d5af5be98c8f5bea8c905beb8c915bec8c925bed8c935beee5bc5bef8c945bf0e5be5bf18c955bf28c965bf38c975bf48c985bf58c995bf68c9a5bf78c9b5bf8b4e75bf9b6d45bfacbc25bfbd1b05bfcb5bc5bfd8c9c5bfe8c9d5bffcad95c008c9e5c01b7e25c028c9f5c038ca05c04c9e45c058ca15c06bdab5c078ca25c088ca35c09cebe5c0ad7f05c0b8ca45c0c8ca55c0d8ca65c0e8ca75c0fd0a15c108ca85c11c9d95c128ca95c138caa5c14b6fb5c15e6d85c16bce25c178cab5c18b3be5c198cac5c1ac9d05c1b8cad5c1ce6d95c1db3a25c1e8cae5c1f8caf5c208cb05c218cb15c22decc5c238cb25c24d3c85c25decd5c268cb35c27d2a25c288cb45c298cb55c2a8cb65c2b8cb75c2cdece5c2d8cb85c2e8cb95c2f8cba5c308cbb5c31becd5c328cbc5c338cbd5c34decf5c358cbe5c368cbf5c378cc05c38caac5c39d2fc5c3ab3df5c3be5ea5c3cc4e15c3dbea15c3eceb25c3fc4f25c40bed65c41c6a85c42b2e35c438cc15c448cc25c45bed35c468cc35c478cc45c48c7fc5c49cceb5c4abdec5c4bcedd5c4c8cc55c4d8cc65c4ecaba5c4fc6c15c50e5ec5c51d0bc5c528cc75c538cc85c548cc95c55d5b95c568cca5c578ccb5c588ccc5c59e5ed5c5a8ccd5c5b8cce5c5c8ccf5c5d8cd05c5ecaf45c5f8cd15c60cdc05c61c2c55c628cd25c63e5ef5c648cd35c65c2c45c66e5f05c678cd45c688cd55c698cd65c6a8cd75c6b8cd85c6c8cd95c6d8cda5c6ee5f85c6fcdcd5c708cdb5c71c9bd5c728cdc5c738cdd5c748cde5c758cdf5c768ce05c778ce15c788ce25c79d2d95c7ae1a85c7b8ce35c7c8ce45c7d8ce55c7e8ce65c7fd3ec5c808ce75c81cbea5c82c6f15c838ce85c848ce95c858cea5c868ceb5c878cec5c88e1ac5c898ced5c8a8cee5c8b8cef5c8ce1a75c8de1a95c8e8cf05c8f8cf15c90e1aa5c91e1af5c928cf25c938cf35c94b2ed5c958cf45c96e1ab5c97b8da5c98e1ad5c99e1ae5c9ae1b05c9bb5ba5c9ce1b15c9d8cf55c9e8cf65c9f8cf75ca08cf85ca18cf95ca2e1b35ca3e1b85ca48cfa5ca58cfb5ca68cfc5ca78cfd5ca88cfe5ca9d1d25caa8d405cabe1b65cace1b55cadc1eb5cae8d415caf8d425cb08d435cb1e1b75cb28d445cb3d4c05cb48d455cb5e1b25cb68d465cb7e1ba5cb8b0b65cb98d475cba8d485cbb8d495cbc8d4a5cbde1b45cbe8d4b5cbfbff95cc08d4c5cc1e1b95cc28d4d5cc38d4e5cc4e1bb5cc58d4f5cc68d505cc78d515cc88d525cc98d535cca8d545ccbe1be5ccc8d555ccd8d565cce8d575ccf8d585cd08d595cd18d5a5cd2e1bc5cd38d5b5cd48d5c5cd58d5d5cd68d5e5cd78d5f5cd88d605cd9d6c55cda8d615cdb8d625cdc8d635cdd8d645cde8d655cdf8d665ce08d675ce1cfbf5ce28d685ce38d695ce4e1bd5ce5e1bf5ce6c2cd5ce78d6a5ce8b6eb5ce98d6b5cead3f85ceb8d6c5cec8d6d5cedc7cd5cee8d6e5cef8d6f5cf0b7e55cf18d705cf28d715cf38d725cf48d735cf58d745cf68d755cf78d765cf88d775cf98d785cfa8d795cfbbefe5cfc8d7a5cfd8d7b5cfe8d7c5cff8d7d5d008d7e5d018d805d02e1c05d03e1c15d048d815d058d825d06e1c75d07b3e75d088d835d098d845d0a8d855d0b8d865d0c8d875d0d8d885d0ec6e95d0f8d895d108d8a5d118d8b5d128d8c5d138d8d5d14b4de5d158d8e5d16d1c25d178d8f5d188d905d198d915d1a8d925d1be1c85d1c8d935d1d8d945d1ee1c65d1f8d955d208d965d218d975d228d985d238d995d24e1c55d258d9a5d26e1c35d27e1c25d288d9b5d29b1c05d2a8d9c5d2b8d9d5d2c8d9e5d2dd5b85d2ee1c45d2f8d9f5d308da05d318da15d328da25d338da35d34e1cb5d358da45d368da55d378da65d388da75d398da85d3a8da95d3b8daa5d3c8dab5d3de1cc5d3ee1ca5d3f8dac5d408dad5d418dae5d428daf5d438db05d448db15d458db25d468db35d47effa5d488db45d498db55d4ae1d35d4be1d25d4cc7b65d4d8db65d4e8db75d4f8db85d508db95d518dba5d528dbb5d538dbc5d548dbd5d558dbe5d568dbf5d578dc05d58e1c95d598dc15d5a8dc25d5be1ce5d5c8dc35d5de1d05d5e8dc45d5f8dc55d608dc65d618dc75d628dc85d638dc95d648dca5d658dcb5d668dcc5d678dcd5d688dce5d69e1d45d6a8dcf5d6be1d15d6ce1cd5d6d8dd05d6e8dd15d6fe1cf5d708dd25d718dd35d728dd45d738dd55d74e1d55d758dd65d768dd75d778dd85d788dd95d798dda5d7a8ddb5d7b8ddc5d7c8ddd5d7d8dde5d7e8ddf5d7f8de05d808de15d818de25d82e1d65d838de35d848de45d858de55d868de65d878de75d888de85d898de95d8a8dea5d8b8deb5d8c8dec5d8d8ded5d8e8dee5d8f8def5d908df05d918df15d928df25d938df35d948df45d958df55d968df65d978df75d988df85d99e1d75d9a8df95d9b8dfa5d9c8dfb5d9de1d85d9e8dfc5d9f8dfd5da08dfe5da18e405da28e415da38e425da48e435da58e445da68e455da78e465da88e475da98e485daa8e495dab8e4a5dac8e4b5dad8e4c5dae8e4d5daf8e4e5db08e4f5db18e505db28e515db38e525db48e535db58e545db68e555db7e1da5db88e565db98e575dba8e585dbb8e595dbc8e5a5dbd8e5b5dbe8e5c5dbf8e5d5dc08e5e5dc18e5f5dc28e605dc38e615dc48e625dc5e1db5dc68e635dc78e645dc88e655dc98e665dca8e675dcb8e685dcc8e695dcdcea15dce8e6a5dcf8e6b5dd08e6c5dd18e6d5dd28e6e5dd38e6f5dd48e705dd58e715dd68e725dd78e735dd88e745dd98e755dda8e765ddbe7dd5ddc8e775dddb4a85dded6dd5ddf8e785de08e795de1d1b25de2b3b25de38e7a5de48e7b5de5b9a45de6d7f35de7c7c95de8bede5de9b9ae5dea8e7c5debced75dec8e7d5ded8e7e5deeb2ee5defdbcf5df08e805df1bcba5df2d2d15df3cbc85df4b0cd5df58e815df68e825df7cfef5df88e835df98e845dfa8e855dfb8e865dfc8e875dfdd9e35dfebded5dff8e885e008e895e01b1d25e02cad05e03b2bc5e048e8a5e05cba75e06b7ab5e078e8b5e08caa65e098e8c5e0a8e8d5e0b8e8e5e0ccfa35e0d8e8f5e0e8e905e0fe0f85e10d5ca5e11e0fb5e128e915e138e925e14e0fa5e15c5c15e16ccfb5e178e935e18c1b15e19e0f95e1ad6e35e1bb2af5e1cd6c45e1db5db5e1e8e945e1f8e955e208e965e218e975e228e985e238e995e248e9a5e258e9b5e26b4f85e27d6a15e288e9c5e298e9d5e2a8e9e5e2b8e9f5e2c8ea05e2dcfaf5e2eb0ef5e2f8ea15e308ea25e31e0fc5e328ea35e338ea45e348ea55e358ea65e368ea75e37e1a15e38b3a35e398ea85e3a8ea95e3be0fd5e3ce0fe5e3dc3b15e3e8eaa5e3f8eab5e408eac5e418ead5e42c3dd5e438eae5e44e1a25e45b7f95e468eaf5e478eb05e488eb15e498eb25e4a8eb35e4b8eb45e4cbbcf5e4d8eb55e4e8eb65e4f8eb75e508eb85e518eb95e528eba5e538ebb5e54e1a35e55c4bb5e568ebc5e578ebd5e588ebe5e598ebf5e5a8ec05e5be1a45e5c8ec15e5d8ec25e5ee1a55e5f8ec35e608ec45e61e1a65e62b4b15e638ec55e648ec65e658ec75e668ec85e678ec95e688eca5e698ecb5e6a8ecc5e6b8ecd5e6c8ece5e6d8ecf5e6e8ed05e6f8ed15e708ed25e718ed35e72b8c95e73c6bd5e74c4ea5e758ed45e76b2a25e778ed55e78d0d25e798ed65e7ae7db5e7bbbc35e7cd3d75e7dd3c45e7e8ed75e7fb9e35e80e2cf5e818ed85e828ed95e838eda5e84d7af5e858edb5e86c7ec5e87b1d35e888edc5e898edd5e8ab4b25e8be2d15e8c8ede5e8d8edf5e8e8ee05e8fd0f25e90c2ae5e91e2d05e928ee15e93bfe25e94d3a65e95b5d75e96e2d25e97b5ea5e988ee25e99c3ed5e9ab8fd5e9b8ee35e9cb8ae5e9d8ee45e9ec5d35e9fb7cf5ea0e2d45ea18ee55ea28ee65ea38ee75ea48ee85ea5e2d35ea6b6c85ea7d7f95ea88ee95ea98eea5eaa8eeb5eab8eec5eac8eed5eadcda55eae8eee5eaf8eef5eb08ef05eb18ef15eb28ef25eb3e2d85eb48ef35eb5e2d65eb6cafc5eb7bfb55eb8d3b95eb9e2d55eba8ef45ebb8ef55ebc8ef65ebd8ef75ebee2d75ebf8ef85ec08ef95ec18efa5ec28efb5ec38efc5ec48efd5ec58efe5ec68f405ec78f415ec88f425ec9c1ae5ecac0c85ecb8f435ecc8f445ecd8f455ece8f465ecf8f475ed08f485ed1e2db5ed2e2da5ed3c0aa5ed48f495ed58f4a5ed6c1ce5ed78f4b5ed88f4c5ed98f4d5eda8f4e5edbe2dc5edc8f4f5edd8f505ede8f515edf8f525ee08f535ee18f545ee28f555ee38f565ee48f575ee58f585ee68f595ee78f5a5ee8e2dd5ee98f5b5eeae2de5eeb8f5c5eec8f5d5eed8f5e5eee8f5f5eef8f605ef08f615ef18f625ef28f635ef38f645ef4dbc85ef58f655ef6d1d35ef7cda25ef88f665ef98f675efabda85efb8f685efc8f695efd8f6a5efedec35effd8a55f00bfaa5f01dbcd5f02d2ec5f03c6fa5f04c5aa5f058f6b5f068f6c5f078f6d5f08dec45f098f6e5f0ab1d75f0bdfae5f0c8f6f5f0d8f705f0e8f715f0fcabd5f108f725f11dfb15f128f735f13b9ad5f148f745f15d2fd5f168f755f17b8a55f18baeb5f198f765f1a8f775f1bb3da5f1c8f785f1d8f795f1e8f7a5f1fb5dc5f20d5c55f218f7b5f228f7c5f238f7d5f248f7e5f25c3d65f26cfd25f27bba15f288f805f29e5f35f2ae5f25f2b8f815f2c8f825f2de5f45f2e8f835f2fcde45f308f845f31c8f55f328f855f338f865f348f875f358f885f368f895f378f8a5f388f8b5f39b5af5f3ac7bf5f3b8f8c5f3ce5f65f3d8f8d5f3e8f8e5f3f8f8f5f40ecb05f418f905f428f915f438f925f448f935f458f945f468f955f478f965f488f975f498f985f4a8f995f4b8f9a5f4c8f9b5f4d8f9c5f4e8f9d5f4f8f9e5f50e5e65f518f9f5f52b9e95f53b5b15f548fa05f55c2bc5f56e5e85f57e5e75f58e5e95f598fa15f5a8fa25f5b8fa35f5c8fa45f5dd2cd5f5e8fa55f5f8fa65f608fa75f61e1ea5f62d0ce5f638fa85f64cdae5f658fa95f66d1e55f678faa5f688fab5f69b2ca5f6ab1eb5f6b8fac5f6cb1f25f6dc5ed5f6e8fad5f6f8fae5f70d5c35f71d3b05f728faf5f73e1dc5f748fb05f758fb15f768fb25f77e1dd5f788fb35f79d2db5f7a8fb45f7bb3b95f7cb1cb5f7d8fb55f7e8fb65f7f8fb75f80cdf95f81d5f75f82e1de5f838fb85f84beb65f85b4fd5f868fb95f87e1df5f88badc5f89e1e05f8abbb25f8bc2c95f8ce1e15f8d8fba5f8e8fbb5f8f8fbc5f90d0ec5f918fbd5f92cdbd5f938fbe5f948fbf5f95e1e25f968fc05f97b5c35f98c5c75f99e1e35f9a8fc15f9b8fc25f9ce1e45f9d8fc35f9e8fc45f9f8fc55fa08fc65fa1d3f95fa28fc75fa38fc85fa48fc95fa58fca5fa68fcb5fa78fcc5fa8e1e55fa98fcd5faad1ad5fab8fce5fac8fcf5fade1e65faecea25faf8fd05fb08fd15fb18fd25fb28fd35fb38fd45fb48fd55fb5e1e75fb68fd65fb7b5c25fb88fd75fb98fd85fba8fd95fbb8fda5fbce1e85fbdbbd55fbe8fdb5fbf8fdc5fc08fdd5fc18fde5fc28fdf5fc3d0c45fc4e2e05fc5b1d85fc6d2e45fc78fe05fc88fe15fc9e2e15fca8fe25fcb8fe35fccbcc95fcdc8cc5fce8fe45fcfe2e35fd0ecfe5fd1ecfd5fd2dfaf5fd38fe55fd48fe65fd58fe75fd6e2e25fd7d6be5fd8cdfc5fd9c3a65fda8fe85fdb8fe95fdc8fea5fdde3c35fde8feb5fdf8fec5fe0d6d25fe1e2e75fe28fed5fe38fee5fe4e2e85fe58fef5fe68ff05fe7d3c75fe88ff15fe98ff25feae2ec5febbfec5fec8ff35fede2ed5feee2e55fef8ff45ff08ff55ff1b3c05ff28ff65ff38ff75ff48ff85ff5c4ee5ff68ff95ff78ffa5ff8e2ee5ff98ffb5ffa8ffc5ffbd0c35ffc8ffd5ffdbaf65ffee2e95fffb7de6000bbb36001ccac6002cbcb6003e2e46004e2e66005e2ea6006e2eb60078ffe6008904060099041600ae2f7600b9042600c9043600de2f4600ed4f5600fe2f360109044601190456012c5ad601390466014d5fa6015c5c26016b2c060179047601890486019e2ef601a9049601be2f2601cc1af601dcbbc601e904a601f904b6020b5a16021e2f96022904c6023904d6024904e6025bcb16026e2f16027d0d46028d4b96029e2f5602ab9d6602be2f6602c904f602d9050602e9051602fc7d360309052603190536032905460339055603490566035e2f06036905760379058603890596039905a603a905b603bd7dc603ceda1603d905c603e905d603fe2f86040905e6041eda56042e2fe6043cad16044905f6045906060469061604790626048906360499064604a9065604bc1b5604c9066604dbbd0604e9067604f90686050bfd6605190696052bae36053906a6054906b6055cba16056906c6057906d6058906e6059eda6605aeda3605b906f605c9070605deda2605e9071605f907260609073606190746062bbd66063eda76064d0f460659075606690766067eda46068bade6069b6f7606ae3a1606bb6b2606cccf1606db9a7606e9077606fcfa26070c7a160719078607290796073bfd26074907a6075907b6076b6f16077907c6078e2fa6079e2fb607ae2fd607be2fc607cc4d5607de3a2607e907d607fd3c16080907e60819080608290816083e3a76084c7c4608590826086908360879084608890856089cfa4608a9086608b9087608ce3a9608dbab7608e9088608f90896090908a6091908b6092e3a86093908c6094bbda6095908d6096e3a36097908e6098908f60999090609ae3a4609be3aa609c9091609de3a6609e9092609fcef260a0d3c660a1909360a2909460a3bbbc60a4909560a5909660a6d4c360a7909760a8c4fa60a9909860aa909960abeda860acd0fc60ade3a560ae909a60afc3f560b0909b60b1e3ad60b2b1af60b3909c60b4e3b260b5909d60b6909e60b7909f60b8bcc260b990a060ba90a160bbe3ac60bcb5bf60bd90a260be90a360bf90a460c090a560c190a660c290a760c390a860c490a960c5c7e960c6e3b060c790aa60c890ab60c990ac60cabeaa60cbcdef60cc90ad60cd90ae60ce90af60cf90b060d090b160d1bbf360d290b260d390b360d490b460d5cce860d690b560d790b660d8e3af60d990b760dae3b160db90b860dccfa760dde3ae60de90b960dfcea960e0bbdd60e190ba60e290bb60e390bc60e490bd60e590be60e6b5eb60e7bee560e8b2d260e9b3cd60ea90bf60ebb1b960ece3ab60edb2d160eeb5ac60efb9df60f0b6e860f190c060f290c160f3cfeb60f4e3b760f590c260f6bbcc60f790c360f890c460f9c8c760fad0ca60fb90c560fc90c660fd90c760fe90c860ff90c96100e3b86101b3ee610290ca610390cb610490cc610590cd6106eda9610790ce6108d3fa6109d3e4610a90cf610b90d0610c90d1610dedaa610ee3b9610fd2e2611090d2611190d3611290d4611390d5611490d66115e3b5611690d7611790d8611890d9611990da611ad3de611b90db611c90dc611d90dd611e90de611fb8d06120e3b3612190df612290e06123e3b66124b7df612590e16126e3b46127c0a2612890e2612990e3612a90e4612be3ba612c90e5612d90e6612e90e7612f90e8613090e9613190ea613290eb613390ec613490ed613590ee613690ef613790f0613890f1613990f2613a90f3613b90f4613c90f5613d90f6613e90f7613fd4b8614090f8614190f9614290fa614390fb614490fc614590fd614690fe614791406148b4c861499141614ae3bb614b9142614cbbc5614d9143614ec9f7614f9144615091456151c9e56152914661539147615491486155c4bd615691496157914a6158914b6159914c615a914d615b914e615c914f615dedab615e9150615f915161609152616191536162c2fd616391546164915561659156616691576167bbdb6168bfae61699158616a9159616b915a616c915b616d915c616e915d616f915e6170cebf6171915f6172916061739161617491626175e3bc617691636177bfb66178916461799165617a9166617b9167617c9168617d9169617e916a617f916b6180916c6181916d6182916e6183916f618491706185917161869172618791736188917461899175618a9176618bb1ef618c9177618d9178618ed4f7618f91796190917a6191917b6192917c6193917d6194e3be6195917e61969180619791816198918261999183619a9184619b9185619c9186619dedad619e9187619f918861a0918961a1918a61a2918b61a3918c61a4918d61a5918e61a6918f61a7e3bf61a8baa961a9edac61aa919061ab919161ace3bd61ad919261ae919361af919461b0919561b1919661b2919761b3919861b4919961b5919a61b6919b61b7e3c061b8919c61b9919d61ba919e61bb919f61bc91a061bd91a161bebab661bf91a261c091a361c191a461c2b6ae61c391a561c491a661c591a761c691a861c791a961c8d0b861c991aa61cab0c361cbedae61cc91ab61cd91ac61ce91ad61cf91ae61d091af61d1edaf61d2c0c161d391b061d4e3c161d591b161d691b261d791b361d891b461d991b561da91b661db91b761dc91b861dd91b961de91ba61df91bb61e091bc61e191bd61e291be61e391bf61e491c061e591c161e6c5b361e791c261e891c361e991c461ea91c561eb91c661ec91c761ed91c861ee91c961ef91ca61f091cb61f191cc61f291cd61f391ce61f491cf61f5e3c261f691d061f791d161f891d261f991d361fa91d461fb91d561fc91d661fd91d761fe91d861ffdcb2620091d9620191da620291db620391dc620491dd620591de6206edb0620791df6208b8ea620991e0620aceec620beaa7620cd0e7620dcaf9620ec8d6620fcfb76210b3c96211ced26212bde4621391e1621491e26215e3de6216bbf26217eaa86218d5bd621991e3621ac6dd621beaa9621c91e4621d91e5621e91e6621feaaa622091e76221eaac6222eaab622391e86224eaae6225eaad622691e9622791ea622891eb622991ec622abdd8622b91ed622ceaaf622d91ee622ec2be622f91ef623091f0623191f1623291f26233b4c16234b4f7623591f3623691f46237bba7623891f5623991f6623a91f7623b91f8623c91f9623dece6623eece5623fb7bf6240cbf96241b1e2624291fa6243ece7624491fb624591fc624691fd6247c9c86248ece86249ece9624a91fe624bcad6624cded0624db2c5624ed4fa624f9240625092416251c6cb6252b0c76253b4f26254c8d36255924262569243625792446258cdd062599245625a9246625bbfb8625c9247625d9248625e9249625f924a6260924b6261924c6262924d6263bfdb6264924e6265924f6266c7a46267d6b4626892506269c0a9626aded1626bc9a8626cd1ef626dc5a4626eb0e7626fb3b66270c8c562719251627292526273b0e262749253627592546276b7f662779255627892566279c5fa627a9257627b9258627cb6f3627d9259627ed5d2627fb3d06280bcbc6281925a6282925b6283925c6284b3ad6285925d6286925e6287925f628892606289bef1628ab0d1628b9261628c9262628d9263628e9264628f9265629092666291d2d66292cae36293d7a5629492676295cdb66296b6b66297bfb96298d5db62999268629ab8a7629bc5d7629c9269629d926a629e926b629fded262a0bfd962a1c2d562a2c7c062a3926c62a4bba462a5b1a862a6926d62a7926e62a8c5ea62a9926f62aa927062abc5fb62accca762ad927162ae927262af927362b0927462b1b1a762b2927562b3927662b4927762b5b5d662b6927862b7927962b8927a62b9c4a862ba927b62bbded362bcd1ba62bdb3e962be927c62bfc3f262c0927d62c1927e62c2b7f762c3928062c4d6f462c5b5a362c6b2f062c7c4b462c8c4e962c9c0ad62caded462cb928162ccb0e862cdc5c462cec1e062cf928262d0b9d562d1928362d2bedc62d3cdd862d4b0ce62d5928462d6cdcf62d7ded662d8bed062d9d7be62daded562dbd5d062dcb0dd62dd928562de928662dfc4e262e0928762e1928862e2c2a362e3bcf062e4928962e5d3b562e6c0b962e7c5a162e8b2a662e9d4f162ea928a62eb928b62ecc0a862edcac362eeded762efd5fc62f0928c62f1b9b062f2928d62f3c8ad62f4cba962f5928e62f6ded962f7bfbd62f8928f62f9929062fa929162fb929262fcc6b462fdd7a762fecab062ffc4c3630092936301b3d66302b9d2630392946304929563059296630692976307d6b86308eafc6309b0b4630a9298630b9299630c929a630d929b630ebfe6630f929c6310929d6311ccf46312929e6313929f631492a0631592a16316cdda631792a2631892a3631992a4631ad6bf631bc2ce631c92a5631dcece631ecca2631fd0ae6320c4d36321b5b26322ded86323d5f56324bcb76325bbd3632692a6632792a76328b0a4632992a8632ac5b2632bb4ec632c92a9632d92aa632e92ab632fd5f1633092ac633192ad6332eafd633392ae633492af633592b0633692b1633792b2633892b36339deda633acda6633b92b4633c92b5633dcdec633e92b6633f92b7634092b8634192b96342cee66343dedc634492ba6345cdb16346c0a6634792bb634892bc6349d7bd634a92bd634bdedb634cb0c6634dbab4634ec9d3634fc4f36350bee8635192be635292bf635392c0635492c16355b2b6635692c2635792c3635892c4635992c5635a92c6635b92c7635c92c8635d92c9635ec0cc635fcbf0636092ca6361bcf16362bbbb6363b5b7636492cb636592cc636692cd6367c5f5636892ce6369dee6636a92cf636b92d0636c92d1636ddee3636ebedd636f92d2637092d36371dedf637292d4637392d5637492d6637592d76376b4b76377bddd637892d8637992d9637adee0637bc4ed637c92da637d92db637e92dc637f92dd6380cfc6638192de6382b5e0638392df638492e0638592e1638692e26387b6de6388cada6389b5f4638adee5638b92e3638cd5c6638d92e4638edee1638fcccd6390c6fe639192e56392c5c5639392e6639492e7639592e86396d2b4639792e96398bef2639992ea639a92eb639b92ec639c92ed639d92ee639e92ef639f92f063a0c2d363a192f163a2ccbd63a3b3b863a492f263a5bdd363a692f363a7bfd863a8cdc663a9d1da63aab4eb63ab92f463acdee463addedd63aedee763af92f563b0eafe63b192f663b292f763b3c2b063b4dee263b592f863b692f963b7d6c063b8b5a763b992fa63bab2f463bb92fb63bcdee863bd92fc63bedef263bf92fd63c092fe63c1934063c2934163c3934263c4deed63c5934363c6def163c7934463c8934563c9c8e063ca934663cb934763cc934863cdd7e163cedeef63cfc3e863d0cce163d1934963d2b2e563d3934a63d4934b63d5934c63d6d2be63d7934d63d8934e63d9934f63da935063db935163dc935263dd935363dedeee63df935463e0deeb63e1ced563e2935563e3b4a763e4935663e5935763e6935863e7935963e8935a63e9bfab63eabebe63eb935b63ec935c63edbdd263ee935d63ef935e63f0935f63f1936063f2dee963f3936163f4d4ae63f5936263f6dede63f7936363f8deea63f9936463fa936563fb936663fc936763fdc0bf63fe936863ffdeec6400b2f36401b8e96402c2a7640393696404936a6405bdc16406936b6407936c6408936d6409936e640a936f640bdef5640cdef8640d9370640e9371640fb2ab6410b4a464119372641293736413b4ea6414c9a66415937464169375641793766418937764199378641a9379641bdef6641ccbd1641d937a641eb8e3641f937b6420def76421defa6422937c6423937d6424937e642593806426def9642793816428938264299383642accc2642b9384642cb0e1642db4ee642e9385642f93866430938764319388643293896433938a6434e5ba6435938b6436938c6437938d6438938e6439938f643ad0af643b9390643c9391643db2eb643e9392643feba1644093936441def464429394644393956444c9e36445def36446b0da6447d2a16448b1f764499396644accaf644b9397644c9398644d9399644e939a644f939b6450939c6451939d6452def06453939e6454cba46455939f645693a0645793a16458d5aa645993a2645a93a3645b93a4645c93a5645d93a6645edefb645f93a7646093a8646193a9646293aa646393ab646493ac646593ad646693ae6467b4dd646893af6469c4a6646a93b0646b93b1646c93b2646ddefd646e93b3646f93b4647093b5647193b6647293b7647393b8647493b9647593ba647693bb647793bc6478c3fe6479c4a1647adfa1647b93bd647c93be647d93bf647e93c0647f93c1648093c2648193c36482c1cc648393c46484defc6485beef648693c56487c6b2648893c6648993c7648a93c8648b93c9648c93ca648d93cb648e93cc648f93cd649093ce6491b3c56492c8f6649393cf649493d06495cbba6496defe649793d1649893d26499dfa4649a93d3649b93d4649c93d5649d93d6649ed7b2649f93d764a093d864a193d964a293da64a393db64a4b3b764a593dc64a693dd64a793de64a893df64a9c1c364aa93e064ab93e164acc7cb64adb2a564aeb4e964af93e264b0d7ab64b193e364b293e464b393e564b493e664b5c4ec64b693e764b7dfa264b8dfa364b993e864badfa564bb93e964bcbab364bd93ea64be93eb64bf93ec64c0dfa664c193ed64c2c0de64c393ee64c493ef64c5c9c364c693f064c793f164c893f264c993f364ca93f464cb93f564cc93f664cdb2d964cec7e664cf93f764d0dfa764d193f864d2c7dc64d393f964d493fa64d593fb64d693fc64d7dfa864d8eba264d993fd64da93fe64db944064dc944164dd944264decbd364df944364e0944464e1944564e2dfaa64e3944664e4dfa964e5944764e6b2c164e7944864e8944964e9944a64ea944b64eb944c64ec944d64ed944e64ee944f64ef945064f0945164f1945264f2945364f3945464f4945564f5945664f6945764f7945864f8945964f9945a64fa945b64fb945c64fc945d64fd945e64fe945f64ff94606500c5ca65019461650294626503946365049464650594656506946665079467650894686509dfab650a9469650b946a650c946b650d946c650e946d650f946e6510946f651194706512d4dc65139471651494726515947365169474651794756518c8c165199476651a9477651b9478651c9479651d947a651e947b651f947c6520947d6521947e6522948065239481652494826525dfac65269483652794846528948565299486652a9487652bbef0652c9488652d9489652edfad652fd6a76530948a6531948b6532948c6533948d6534eab76535ebb66536cad56537948e6538d8fc6539b8c4653a948f653bb9a5653c9490653d9491653eb7c5653fd5fe65409492654194936542949465439495654494966545b9ca65469497654794986548d0a76549f4cd654a9499654b949a654cb5d0654d949b654e949c654fc3f46550949d6551bec86552949e6553949f655494a06555ebb76556b0bd655794a1655894a26559bdcc655a94a3655bc1b2655c94a4655db1d6655eb3a8655f94a5656094a6656194a76562b8d26563c9a2656494a8656594a96566b6d8656794aa656894ab656994ac656a94ad656bebb8656cbeb4656d94ae656e94af656f94b06570cafd657194b16572c7c3657394b26574d5fb657594b3657694b46577b7f3657894b5657994b6657a94b7657b94b8657c94b9657d94ba657e94bb657f94bc658094bd658194be658294bf658394c0658494c1658594c2658694c36587cec4658894c4658994c5658a94c6658bd5ab658cb1f3658d94c7658e94c8658f94c96590ecb36591b0df659294ca6593ecb5659494cb659594cc659694cd6597b6b7659894ce6599c1cf659a94cf659bf5fa659cd0b1659d94d0659e94d1659fd5e565a094d265a1ced365a294d365a394d465a4bdef65a5b3e265a694d565a7b8ab65a894d665a9d5b665aa94d765abedbd65ac94d865adb6cf65ae94d965afcbb965b0d0c265b194da65b294db65b394dc65b494dd65b594de65b694df65b794e065b894e165b9b7bd65ba94e265bb94e365bcecb665bdcaa965be94e465bf94e565c094e665c1c5d465c294e765c3ecb965c4ecb865c5c2c365c6ecb765c794e865c894e965c994ea65ca94eb65cbd0fd65ccecba65cd94ec65ceecbb65cfd7e565d094ed65d194ee65d2ecbc65d394ef65d494f065d594f165d6ecbd65d7c6ec65d894f265d994f365da94f465db94f565dc94f665dd94f765de94f865df94f965e0cede65e194fa65e2bcc865e394fb65e494fc65e5c8d565e6b5a965e7bec965e8d6bc65e9d4e765ea94fd65eb94fe65ecd1ae65edd0f165eeeab865efeab965f0eaba65f1bab565f2954065f3954165f4954265f5954365f6cab165f7bff565f8954465f9954565facdfa65fb954665fc954765fd954865fe954965ff954a6600eac06601954b6602b0ba6603eabe6604954c6605954d6606c0a56607954e6608954f66099550660aeabb660b9551660cb2fd660d9552660ec3f7660fbbe86610955366119554661295556613d2d76614cef46615eabf6616955666179557661895586619eabc661a9559661b955a661c955b661deac3661e955c661fd0c76620d3b36621955d6622955e6623955f662495606625b4ba662695616627c3c16628d7f266299562662a9563662b9564662c9565662dd5d1662e9566662fcac7663095676631eac566329568663395696634eac46635eac76636eac66637956a6638956b6639956c663a956d663b956e663cd6e7663d956f663ecfd4663f9570664095716641eacb664295726643bbce664495736645957466469575664795766648957766499578664a9579664bbdfa664cc9ce664d957a664e957b664feacc6650957c6651957d6652c9b96653cffe6654eaca6655d4ce6656eacd6657eacf6658957e66599580665acded665b9581665c9582665d9583665e9584665feac9666095856661eace66629586666395876664ceee666595886666bbde666795896668b3bf6669958a666a958b666b958c666c958d666d958e666ec6d5666fbeb06670cefa6671958f66729590667395916674c7e7667595926676bea76677ead06678959366799594667ad6c7667b9595667c9596667d9597667ec1c0667f9598668095996681959a6682d4dd6683959b6684ead16685959c6686959d6687cfbe6688959e6689959f668a95a0668b95a1668cead2668d95a2668e95a3668f95a4669095a56691caee669295a6669395a7669495a8669595a96696c5af6697b0b5669895aa669995ab669a95ac669b95ad669c95ae669dead4669e95af669f95b066a095b166a195b266a295b366a395b466a495b566a595b666a695b766a7ead366a8f4df66a995b866aa95b966ab95ba66ac95bb66ad95bc66aec4ba66af95bd66b095be66b195bf66b295c066b395c166b4b1a966b595c266b695c366b795c466b895c566b9e5df66ba95c666bb95c766bc95c866bd95c966beead566bf95ca66c095cb66c195cc66c295cd66c395ce66c495cf66c595d066c695d166c795d266c895d366c995d466ca95d566cb95d666cc95d766cd95d866ce95d966cf95da66d095db66d195dc66d295dd66d395de66d495df66d595e066d695e166d795e266d895e366d9caef66da95e466dbead666dcead766ddc6d866de95e566df95e666e095e766e195e866e295e966e395ea66e495eb66e595ec66e6ead866e795ed66e895ee66e9ead966ea95ef66eb95f066ec95f166ed95f266ee95f366ef95f466f0d4bb66f195f566f2c7fa66f3d2b766f4b8fc66f595f666f695f766f7eac266f895f866f9b2dc66fa95f966fb95fa66fcc2fc66fd95fb66fed4f866ffcce66700d7ee670195fc670295fd670395fe670496406705964167069642670796436708d4c26709d3d0670aebc3670bc5f3670c9644670db7fe670e9645670f96466710ebd46711964767129648671396496714cbb76715ebde6716964a6717c0ca6718964b6719964c671a964d671bcdfb671c964e671db3af671e964f671fc6da6720965067219651672296526723965367249654672596556726ebfc672796566728c4be67299657672aceb4672bc4a9672cb1be672dd4fd672e9658672fcaf5673096596731d6ec6732965a6733965b6734c6d36735b6e46736965c6737965d6738965e6739965f673abbfa673b9660673c9661673dd0e0673e9662673f96636740c9b1674196646742d4d36743c8a867449665674596666746b8cb674796676748e8be6749c9bc674a9668674b9669674ce8bb674d966a674ec0ee674fd0d36750b2c46751b4e56752966b6753e8bc6754966c6755966d6756d5c86757966e6758966f67599670675a9671675b9672675cb6c5675d9673675ee8bd675fcaf86760b8dc6761ccf56762967467639675676496766765c0b467669677676796786768d1ee6769e8bf676ae8c2676b9679676c967a676dbabc676e967b676fb1ad6770bddc6771967c6772eabd6773e8c36774967d6775e8c66776967e6777e8cb6778968067799681677a9682677b9683677ce8cc677d9684677ecbc9677fb0e5678096856781bcab67829686678396876784b9b967859688678696896787e8c16788968a6789cdf7678a968b678be8ca678c968c678d968d678e968e678f968f6790cef6679196906792969167939692679496936795d5ed679696946797c1d66798e8c467999695679ac3b6679b9696679cb9fb679dd6a6679ee8c8679f969767a0969867a1969967a2cae067a3d4e667a4969a67a5e8c067a6969b67a7e8c567a8e8c767a9969c67aac7b967abb7e367ac969d67ade8c967ae969e67afbfdd67b0e8d267b1969f67b296a067b3e8d767b496a167b5e8d567b6bcdc67b7bccf67b8e8db67b996a267ba96a367bb96a467bc96a567bd96a667be96a767bf96a867c096a967c1e8de67c296aa67c3e8da67c4b1fa67c596ab67c696ac67c796ad67c896ae67c996af67ca96b067cb96b167cc96b267cd96b367ce96b467cfb0d867d0c4b367d1b8cc67d2c6e267d3c8be67d4c8e167d596b567d696b667d796b767d8e8cf67d9e8d467dae8d667db96b867dcb9f167dde8d867ded7f567df96b967e0c4fb67e196ba67e2e8dc67e396bb67e496bc67e5b2e967e696bd67e796be67e896bf67e9e8d167ea96c067eb96c167ecbced67ed96c267ee96c367efbfc267f0e8cd67f1d6f967f296c467f3c1f867f4b2f167f596c567f696c667f796c767f896c867f996c967fa96ca67fb96cb67fc96cc67fde8df67fe96cd67ffcac16800e8d9680196ce680296cf680396d0680496d16805d5a4680696d26807b1ea6808d5bb6809e8ce680ae8d0680bb6b0680ce8d3680d96d3680ee8dd680fc0b8681096d46811caf7681296d56813cba8681496d6681596d76816c6dc6817c0f5681896d8681996d9681a96da681b96db681c96dc681de8e9681e96dd681f96de682096df6821d0a3682296e0682396e1682496e2682596e3682696e4682796e5682896e66829e8f2682ad6ea682b96e7682c96e8682d96e9682e96ea682f96eb683096ec683196ed6832e8e06833e8e1683496ee683596ef683696f06837d1f96838bacb6839b8f9683a96f1683b96f2683cb8f1683dd4d4683ee8ef683f96f36840e8ee6841e8ec6842b9f06843ccd26844e8e66845cea66846bff2684796f46848b0b86849e8f1684ae8f0684b96f5684cd7c0684d96f6684ee8e4684f96f76850cda96851c9a3685296f86853bbb86854bddb6855e8ea685696f9685796fa685896fb685996fc685a96fd685b96fe685c9740685d9741685e9742685f97436860e8e26861e8e36862e8e56863b5b56864e8e76865c7c56866e8eb6867e8ed6868bdb06869d7ae686a9744686be8f8686c9745686d9746686e9747686f9748687097496871974a6872974b6873974c6874e8f56875974d6876cdb06877e8f66878974e6879974f687a9750687b9751687c9752687d9753687e9754687f9755688097566881c1ba688297576883e8e8688497586885c3b76886b0f0688797596888975a6889975b688a975c688b975d688c975e688d975f688e9760688fe8f46890976168919762689297636893e8f76894976468959765689697666897b9a36898976768999768689a9769689b976a689c976b689d976c689e976d689f976e68a0976f68a1977068a2c9d268a3977168a4977268a5977368a6c3ce68a7cee068a8c0e668a9977468aa977568ab977668ac977768adcbf368ae977868afccdd68b0d0b568b1977968b2977a68b3cae168b4977b68b5e8f368b6977c68b7977d68b8977e68b9978068ba978168bb978268bc978368bd978468be978568bf978668c0bcec68c1978768c2e8f968c3978868c4978968c5978a68c6978b68c7978c68c8978d68c9c3de68ca978e68cbc6e568cc978f68cdb9f768ce979068cf979168d0979268d1979368d2b0f468d3979468d4979568d5d7d868d6979668d7979768d8bcac68d9979868dac5ef68db979968dc979a68dd979b68de979c68df979d68e0ccc468e1979e68e2979f68e3e9a668e497a068e597a168e697a268e797a368e897a468e997a568ea97a668eb97a768ec97a868ed97a968eec9ad68ef97aa68f0e9a268f1c0e268f297ab68f397ac68f497ad68f5bfc368f697ae68f797af68f897b068f9e8fe68fab9d768fb97b168fce8fb68fd97b268fe97b368ff97b4690097b56901e9a4690297b6690397b7690497b86905d2ce690697b9690797ba690897bb690997bc690a97bd690be9a3690c97be690dd6b2690ed7b5690f97bf6910e9a7691197c06912bdb7691397c1691497c2691597c3691697c4691797c5691897c6691997c7691a97c8691b97c9691c97ca691d97cb691e97cc691fe8fc6920e8fd692197cd692297ce692397cf6924e9a1692597d0692697d1692797d2692897d3692997d4692a97d5692b97d6692c97d7692dcdd6692e97d8692f97d96930d2ac693197da693297db693397dc6934e9b2693597dd693697de693797df693897e06939e9a9693a97e1693b97e2693c97e3693db4aa693e97e4693fb4bb694097e5694197e66942e9ab694397e7694497e8694597e9694697ea694797eb694897ec694997ed694a97ee694b97ef694c97f0694d97f1694e97f2694f97f3695097f4695197f5695297f6695397f76954d0a8695597f8695697f96957e9a5695897fa695997fb695ab3fe695b97fc695c97fd695de9ac695ec0e3695f97fe6960e9aa69619840696298416963e9b969649842696598436966e9b8696798446968984569699846696a9847696be9ae696c9848696d9849696ee8fa696f984a6970984b6971e9a86972984c6973984d6974984e6975984f697698506977bfac6978e9b16979e9ba697a9851697b9852697cc2a5697d9853697e9854697f98556980e9af698198566982b8c5698398576984e9ad698598586986d3dc6987e9b46988e9b56989e9b7698a9859698b985a698c985b698de9c7698e985c698f985d6990985e6991985f69929860699398616994c0c66995e9c569969862699798636998e9b069999864699a9865699be9bb699cb0f1699d9866699e9867699f986869a0986969a1986a69a2986b69a3986c69a4986d69a5986e69a6986f69a7e9bc69a8d5a569a9987069aa987169abe9be69ac987269ade9bf69ae987369af987469b0987569b1e9c169b2987669b3987769b4c1f169b5987869b6987969b7c8b669b8987a69b9987b69ba987c69bbe9bd69bc987d69bd987e69be988069bf988169c0988269c1e9c269c2988369c3988469c4988569c5988669c6988769c7988869c8988969c9988a69cae9c369cb988b69cce9b369cd988c69cee9b669cf988d69d0bbb169d1988e69d2988f69d3989069d4e9c069d5989169d6989269d7989369d8989469d9989569da989669dbbcf769dc989769dd989869de989969dfe9c469e0e9c669e1989a69e2989b69e3989c69e4989d69e5989e69e6989f69e798a069e898a169e998a269ea98a369eb98a469ec98a569ede9ca69ee98a669ef98a769f098a869f198a969f2e9ce69f398aa69f498ab69f598ac69f698ad69f798ae69f898af69f998b069fa98b169fb98b269fc98b369fdb2db69fe98b469ffe9c86a0098b56a0198b66a0298b76a0398b86a0498b96a0598ba6a0698bb6a0798bc6a0898bd6a0998be6a0ab7ae6a0b98bf6a0c98c06a0d98c16a0e98c26a0f98c36a1098c46a1198c56a1298c66a1398c76a1498c86a1598c96a1698ca6a17e9cb6a18e9cc6a1998cb6a1a98cc6a1b98cd6a1c98ce6a1d98cf6a1e98d06a1fd5c16a2098d16a21c4a36a2298d26a2398d36a2498d46a2598d56a2698d66a2798d76a28e9d86a2998d86a2abae16a2b98d96a2c98da6a2d98db6a2e98dc6a2fe9c96a3098dd6a31d3a36a3298de6a3398df6a3498e06a35e9d46a3698e16a3798e26a3898e36a3998e46a3a98e56a3b98e66a3c98e76a3de9d76a3ee9d06a3f98e86a4098e96a4198ea6a4298eb6a4398ec6a44e9cf6a4598ed6a4698ee6a47c7c16a4898ef6a4998f06a4a98f16a4b98f26a4c98f36a4d98f46a4e98f56a4f98f66a50e9d26a5198f76a5298f86a5398f96a5498fa6a5598fb6a5698fc6a5798fd6a58e9d96a59b3c86a5a98fe6a5be9d36a5c99406a5d99416a5e99426a5f99436a6099446a61cff06a6299456a6399466a6499476a65e9cd6a6699486a6799496a68994a6a69994b6a6a994c6a6b994d6a6c994e6a6d994f6a6e99506a6f99516a7099526a71b3f76a7299536a7399546a7499556a7599566a7699576a7799586a7899596a79e9d66a7a995a6a7b995b6a7ce9da6a7d995c6a7e995d6a7f995e6a80ccb46a81995f6a8299606a8399616a84cfad6a8599626a8699636a8799646a8899656a8999666a8a99676a8b99686a8c99696a8d996a6a8ee9d56a8f996b6a90e9dc6a91e9db6a92996c6a93996d6a94996e6a95996f6a9699706a97e9de6a9899716a9999726a9a99736a9b99746a9c99756a9d99766a9e99776a9f99786aa0e9d16aa199796aa2997a6aa3997b6aa4997c6aa5997d6aa6997e6aa799806aa899816aa9e9dd6aaa99826aabe9df6aacc3ca6aad99836aae99846aaf99856ab099866ab199876ab299886ab399896ab4998a6ab5998b6ab6998c6ab7998d6ab8998e6ab9998f6aba99906abb99916abc99926abd99936abe99946abf99956ac099966ac199976ac299986ac399996ac4999a6ac5999b6ac6999c6ac7999d6ac8999e6ac9999f6aca99a06acb99a16acc99a26acd99a36ace99a46acf99a56ad099a66ad199a76ad299a86ad399a96ad499aa6ad599ab6ad699ac6ad799ad6ad899ae6ad999af6ada99b06adb99b16adc99b26add99b36ade99b46adf99b56ae099b66ae199b76ae299b86ae399b96ae499ba6ae599bb6ae699bc6ae799bd6ae899be6ae999bf6aea99c06aeb99c16aec99c26aed99c36aee99c46aef99c56af099c66af199c76af299c86af399c96af499ca6af599cb6af699cc6af799cd6af899ce6af999cf6afa99d06afb99d16afc99d26afd99d36afe99d46aff99d56b0099d66b0199d76b0299d86b0399d96b0499da6b0599db6b0699dc6b0799dd6b0899de6b0999df6b0a99e06b0b99e16b0c99e26b0d99e36b0e99e46b0f99e56b1099e66b1199e76b1299e86b1399e96b1499ea6b1599eb6b1699ec6b1799ed6b1899ee6b1999ef6b1a99f06b1b99f16b1c99f26b1d99f36b1e99f46b1f99f56b20c7b76b21b4ce6b22bbb66b23d0c06b24eca36b2599f66b2699f76b27c5b76b2899f86b2999f96b2a99fa6b2b99fb6b2c99fc6b2d99fd6b2e99fe6b2f9a406b309a416b319a426b32d3fb6b339a436b349a446b359a456b369a466b37eca46b389a476b39eca56b3ac6db6b3b9a486b3c9a496b3d9a4a6b3ebfee6b3f9a4b6b409a4c6b419a4d6b429a4e6b43eca66b449a4f6b459a506b46eca76b47d0aa6b489a516b49c7b86b4a9a526b4b9a536b4cb8e86b4d9a546b4e9a556b4f9a566b509a576b519a586b529a596b539a5a6b549a5b6b559a5c6b569a5d6b579a5e6b589a5f6b59eca86b5a9a606b5b9a616b5c9a626b5d9a636b5e9a646b5f9a656b609a666b619a676b62d6b96b63d5fd6b64b4cb6b65b2bd6b66cee46b67c6e76b689a686b699a696b6acde16b6b9a6a6b6c9a6b6b6d9a6c6b6e9a6d6b6f9a6e6b709a6f6b719a706b729a716b739a726b749a736b759a746b769a756b779a766b789a776b79b4f56b7a9a786b7bcbc06b7cbcdf6b7d9a796b7e9a7a6b7f9a7b6b809a7c6b81e9e26b82e9e36b83d1ea6b84e9e56b859a7d6b86b4f96b87e9e46b889a7e6b89d1b36b8acae26b8bb2d06b8c9a806b8de9e86b8e9a816b8f9a826b909a836b919a846b92e9e66b93e9e76b949a856b959a866b96d6b36b979a876b989a886b999a896b9ae9e96b9be9ea6b9c9a8a6b9d9a8b6b9e9a8c6b9f9a8d6ba09a8e6ba1e9eb6ba29a8f6ba39a906ba49a916ba59a926ba69a936ba79a946ba89a956ba99a966baae9ec6bab9a976bac9a986bad9a996bae9a9a6baf9a9b6bb09a9c6bb19a9d6bb29a9e6bb3ecaf6bb4c5b96bb5b6ce6bb69a9f6bb7d2f36bb89aa06bb99aa16bba9aa26bbb9aa36bbc9aa46bbd9aa56bbe9aa66bbfb5ee6bc09aa76bc1bbd96bc2ecb16bc39aa86bc49aa96bc5d2e36bc69aaa6bc79aab6bc89aac6bc99aad6bca9aae6bcbcee36bcc9aaf6bcdc4b86bce9ab06bcfc3bf6bd09ab16bd19ab26bd2b6be6bd3d8b96bd4b1c86bd5b1cf6bd6b1d16bd7c5fe6bd89ab36bd9b1d06bda9ab46bdbc3ab6bdc9ab56bdd9ab66bde9ab76bdf9ab86be09ab96be1d5b16be29aba6be39abb6be49abc6be59abd6be69abe6be79abf6be89ac06be99ac16beaeba46bebbac16bec9ac26bed9ac36bee9ac46befccba6bf09ac56bf19ac66bf29ac76bf3eba56bf49ac86bf5eba76bf69ac96bf79aca6bf89acb6bf9eba86bfa9acc6bfb9acd6bfc9ace6bfdeba66bfe9acf6bff9ad06c009ad16c019ad26c029ad36c039ad46c049ad56c05eba96c06ebab6c07ebaa6c089ad66c099ad76c0a9ad86c0b9ad96c0c9ada6c0debac6c0e9adb6c0fcacf6c10d8b56c11c3f16c129adc6c13c3a56c14c6f86c15ebad6c16c4ca6c179add6c18ebae6c19ebaf6c1aebb06c1bb7d56c1c9ade6c1d9adf6c1e9ae06c1fb7fa6c209ae16c21ebb16c22c7e26c239ae26c24ebb36c259ae36c26baa46c27d1f56c28b0b16c29ebb26c2aebb46c2b9ae46c2c9ae56c2d9ae66c2eb5aa6c2fc2c86c30c7e86c319ae76c32ebb56c339ae86c34cbae6c35e3df6c369ae96c379aea6c38d3c06c399aeb6c3a9aec6c3b9aed6c3c9aee6c3dd9db6c3e9aef6c3f9af06c40cda16c41d6ad6c42c7f36c439af16c449af26c459af36c46d9e06c47bbe36c489af46c49baba6c4ae3e26c4b9af56c4c9af66c4d9af76c4e9af86c4f9af96c50cfab6c519afa6c529afb6c539afc6c54e3e06c55c9c76c569afd6c57bab96c589afe6c599b406c5a9b416c5bd1b46c5ce3e16c5dc8ea6c5eb9af6c5fbdad6c60b3d86c61cedb6c629b426c639b436c64ccc06c659b446c669b456c679b466c68e3e86c69e3e96c6acdf46c6b9b476c6c9b486c6d9b496c6e9b4a6c6f9b4b6c70ccad6c719b4c6c72bcb36c739b4d6c74e3ea6c759b4e6c76e3eb6c779b4f6c789b506c79d0da6c7a9b516c7b9b526c7c9b536c7dc6fb6c7eb7da6c7f9b546c809b556c81c7df6c82d2ca6c83ced66c849b566c85e3e46c86e3ec6c879b576c88c9f26c89b3c16c8a9b586c8b9b596c8ce3e76c8d9b5a6c8e9b5b6c8fc6e36c90e3e56c919b5c6c929b5d6c93edb36c94e3e66c959b5e6c969b5f6c979b606c989b616c99c9b36c9a9b626c9bc5e66c9c9b636c9d9b646c9e9b656c9fb9b56ca09b666ca1c3bb6ca29b676ca3e3e36ca4c5bd6ca5c1a46ca6c2d96ca7b2d76ca89b686ca9e3ed6caabba66cabc4ad6cac9b696cade3f06caebeda6caf9b6a6cb09b6b6cb1e3fb6cb2e3f56cb3bad36cb49b6c6cb59b6d6cb69b6e6cb79b6f6cb8b7d06cb9d3cd6cba9b706cbbd6ce6cbcd5d36cbdb9c16cbed5b46cbfd1d86cc09b716cc19b726cc29b736cc39b746cc4d0b96cc5c7f66cc69b756cc79b766cc89b776cc9c8aa6ccab2b46ccb9b786cccc3da6ccd9b796cce9b7a6ccf9b7b6cd0e3ee6cd19b7c6cd29b7d6cd3e3fc6cd4e3ef6cd5b7a86cd6e3f76cd7e3f46cd89b7e6cd99b806cda9b816cdbb7ba6cdc9b826cdd9b836cdec5a26cdf9b846ce0e3f66ce1c5dd6ce2b2a86ce3c6fc6ce49b856ce5c4e06ce69b866ce79b876ce8d7a26ce99b886ceac0e16cebe3f96cec9b896ced9b8a6ceee3fa6cefe3fd6cf0cca96cf1e3f36cf29b8b6cf3d3be6cf49b8c6cf5b1c36cf6edb46cf7e3f16cf8e3f26cf99b8d6cfae3f86cfbd0ba6cfcc6c36cfdd4f36cfee3fe6cff9b8e6d009b8f6d01bde06d029b906d039b916d04e4a76d059b926d069b936d07e4a66d089b946d099b956d0a9b966d0bd1f36d0ce4a36d0d9b976d0ee4a96d0f9b986d109b996d119b9a6d12c8f76d139b9b6d149b9c6d159b9d6d169b9e6d17cfb46d189b9f6d19e4a86d1ae4ae6d1bc2e56d1c9ba06d1d9ba16d1eb6b46d1f9ba26d209ba36d219ba46d229ba56d239ba66d249ba76d25bdf26d269ba86d27e4a26d289ba96d299baa6d2abae96d2be4aa6d2c9bab6d2d9bac6d2ee4ac6d2f9bad6d309bae6d31b6fd6d32d6de6d33e4b26d349baf6d35e4ad6d369bb06d379bb16d389bb26d39e4a16d3a9bb36d3bbbee6d3ccddd6d3dc7a26d3ec5c96d3f9bb46d409bb56d41c1f76d429bb66d43e4a46d449bb76d45c7b36d46bdac6d47bdbd6d48e4a56d499bb86d4ad7c76d4bb2e26d4c9bb96d4de4ab6d4ebcc36d4fe4af6d509bba6d51bbeb6d52e4b06d53c5a86d54e4b16d559bbb6d569bbc6d579bbd6d589bbe6d59d5e36d5abfa36d5b9bbf6d5ce4ba6d5d9bc06d5ee4b76d5f9bc16d60e4bb6d619bc26d629bc36d63e4bd6d649bc46d659bc56d66c6d66d679bc66d689bc76d69bac66d6ac0cb6d6b9bc86d6c9bc96d6d9bca6d6eb8a16d6fe4b46d709bcb6d719bcc6d729bcd6d739bce6d74d4a16d759bcf6d769bd06d77baa36d78bdfe6d799bd16d7a9bd26d7b9bd36d7ce4bc6d7d9bd46d7e9bd56d7f9bd66d809bd76d819bd86d82cdbf6d839bd96d849bda6d85c4f96d869bdb6d879bdc6d88cffb6d89c9e66d8a9bdd6d8b9bde6d8cd3bf6d8d9bdf6d8ecfd16d8f9be06d909be16d91e4b36d929be26d93e4b86d94e4b96d95cce96d969be36d979be46d989be56d999be66d9a9be76d9bccce6d9c9be86d9dc0d46d9ee4b56d9fc1b06da0e4b66da1ced06da29be96da3bbc16da4b5d36da59bea6da6c8f36da7bda76da8d5c76da9c9ac6daab8a26dabe4ca6dac9beb6dad9bec6daee4cc6dafd1c46db09bed6db19bee6db2d2ba6db39bef6db49bf06db5baad6db69bf16db79bf26db8bad46db99bf36dba9bf46dbb9bf56dbc9bf66dbd9bf76dbe9bf86dbfe4c36dc0b5ed6dc19bf96dc29bfa6dc39bfb6dc4d7cd6dc5e4c06dc6cffd6dc7e4bf6dc89bfc6dc99bfd6dca9bfe6dcbc1dc6dccccca6dcd9c406dce9c416dcf9c426dd09c436dd1cae76dd29c446dd39c456dd49c466dd59c476dd6c4d76dd79c486dd8ccd46dd9e4c86dda9c496ddb9c4a6ddc9c4b6ddde4c76ddee4c16ddf9c4c6de0e4c46de1b5ad6de29c4d6de39c4e6de4d3d96de59c4f6de6e4c66de79c506de89c516de99c526dea9c536debd2f96decb4e36ded9c546deebbb46def9c556df09c566df1c9ee6df29c576df3b4be6df49c586df59c596df69c5a6df7bbec6df89c5b6df9d1cd6dfa9c5c6dfbcced6dfcedb56dfd9c5d6dfe9c5e6dff9c5f6e009c606e019c616e029c626e039c636e049c646e05c7e56e069c656e079c666e089c676e099c686e0ad4a86e0b9c696e0ce4cb6e0dd7d56e0ee4c26e0f9c6a6e10bda56e11e4c56e129c6b6e139c6c6e14d3e66e159c6d6e16e4c96e17c9f86e189c6e6e199c6f6e1ae4be6e1b9c706e1c9c716e1dd3e56e1e9c726e1f9c736e20c7fe6e21b6c96e229c746e23d4fc6e24b2b36e25e4d76e269c756e279c766e289c776e29cec26e2a9c786e2be4cd6e2c9c796e2dcebc6e2e9c7a6e2fb8db6e309c7b6e319c7c6e32e4d66e339c7d6e34bfca6e359c7e6e369c806e379c816e38d3ce6e399c826e3ac3ec6e3b9c836e3c9c846e3d9c856e3e9c866e3f9c876e409c886e419c896e429c8a6e43c5c86e44e4d86e459c8b6e469c8c6e479c8d6e489c8e6e499c8f6e4a9c906e4b9c916e4c9c926e4dcdc46e4ee4cf6e4f9c936e509c946e519c956e529c966e53e4d46e54e4d56e559c976e56bafe6e579c986e58cfe66e599c996e5a9c9a6e5bd5bf6e5c9c9b6e5d9c9c6e5e9c9d6e5fe4d26e609c9e6e619c9f6e629ca06e639ca16e649ca26e659ca36e669ca46e679ca56e689ca66e699ca76e6a9ca86e6be4d06e6c9ca96e6d9caa6e6ee4ce6e6f9cab6e709cac6e719cad6e729cae6e739caf6e749cb06e759cb16e769cb26e779cb36e789cb46e799cb56e7a9cb66e7b9cb76e7c9cb86e7d9cb96e7ecde56e7fcaaa6e809cba6e819cbb6e829cbc6e83c0a36e849cbd6e85bda66e86e4d36e879cbe6e889cbf6e89b8c86e8a9cc06e8b9cc16e8c9cc26e8d9cc36e8e9cc46e8fe4e76e90d4b46e919cc56e929cc66e939cc76e949cc86e959cc96e969cca6e979ccb6e98e4db6e999ccc6e9a9ccd6e9b9cce6e9cc1ef6e9d9ccf6e9e9cd06e9fe4e96ea09cd16ea19cd26ea2d2e76ea39cd36ea49cd46ea5e4df6ea69cd56ea7e4e06ea89cd66ea99cd76eaacfaa6eab9cd86eac9cd96ead9cda6eae9cdb6eafcbdd6eb09cdc6eb1e4da6eb2e4d16eb39cdd6eb4e4e56eb59cde6eb6c8dc6eb7e4e36eb89cdf6eb99ce06ebac4e76ebbe4e26ebc9ce16ebde4e16ebe9ce26ebf9ce36ec09ce46ec1b3fc6ec2e4e86ec39ce56ec49ce66ec59ce76ec69ce86ec7b5e16ec89ce96ec99cea6eca9ceb6ecbd7cc6ecc9cec6ecd9ced6ece9cee6ecfe4e66ed09cef6ed1bbac6ed29cf06ed3d7d26ed4cccf6ed5ebf86ed69cf16ed7e4e46ed89cf26ed99cf36edab9f66edb9cf46edc9cf56edd9cf66eded6cd6edfe4d96ee0e4dc6ee1c2fa6ee2e4de6ee39cf76ee4c2cb6ee5c0c46ee6c2d06ee79cf86ee8b1f56ee9ccb26eea9cf96eeb9cfa6eec9cfb6eed9cfc6eee9cfd6eef9cfe6ef09d406ef19d416ef29d426ef39d436ef4b5ce6ef59d446ef69d456ef79d466ef89d476ef9e4ef6efa9d486efb9d496efc9d4a6efd9d4b6efe9d4c6eff9d4d6f009d4e6f019d4f6f02c6af6f039d506f049d516f059d526f06c6e16f079d536f089d546f09e4f56f0a9d556f0b9d566f0c9d576f0d9d586f0e9d596f0fc2a96f109d5a6f119d5b6f129d5c6f13c0ec6f14d1dd6f15e4ee6f169d5d6f179d5e6f189d5f6f199d606f1a9d616f1b9d626f1c9d636f1d9d646f1e9d656f1f9d666f20c4ae6f219d676f229d686f239d696f24e4ed6f259d6a6f269d6b6f279d6c6f289d6d6f29e4f66f2ae4f46f2bc2fe6f2c9d6e6f2de4dd6f2e9d6f6f2fe4f06f309d706f31cafe6f329d716f33d5c46f349d726f359d736f36e4f16f379d746f389d756f399d766f3a9d776f3b9d786f3c9d796f3d9d7a6f3ed1fa6f3f9d7b6f409d7c6f419d7d6f429d7e6f439d806f449d816f459d826f46e4eb6f47e4ec6f489d836f499d846f4a9d856f4be4f26f4c9d866f4dceab6f4e9d876f4f9d886f509d896f519d8a6f529d8b6f539d8c6f549d8d6f559d8e6f569d8f6f579d906f58c5cb6f599d916f5a9d926f5b9d936f5cc7b16f5d9d946f5ec2ba6f5f9d956f609d966f619d976f62e4ea6f639d986f649d996f659d9a6f66c1ca6f679d9b6f689d9c6f699d9d6f6a9d9e6f6b9d9f6f6c9da06f6dccb66f6eb3b16f6f9da16f709da26f719da36f72e4fb6f739da46f74e4f36f759da56f769da66f779da76f78e4fa6f799da86f7ae4fd6f7b9da96f7ce4fc6f7d9daa6f7e9dab6f7f9dac6f809dad6f819dae6f829daf6f839db06f84b3ce6f859db16f869db26f879db36f88b3ba6f89e4f76f8a9db46f8b9db56f8ce4f96f8de4f86f8ec5ec6f8f9db66f909db76f919db86f929db96f939dba6f949dbb6f959dbc6f969dbd6f979dbe6f989dbf6f999dc06f9a9dc16f9b9dc26f9cc0bd6f9d9dc36f9e9dc46f9f9dc56fa09dc66fa1d4e86fa29dc76fa39dc86fa49dc96fa59dca6fa69dcb6fa7e5a26fa89dcc6fa99dcd6faa9dce6fab9dcf6fac9dd06fad9dd16fae9dd26faf9dd36fb09dd46fb19dd56fb29dd66fb3b0c46fb49dd76fb59dd86fb6e5a46fb79dd96fb89dda6fb9e5a36fba9ddb6fbb9ddc6fbc9ddd6fbd9dde6fbe9ddf6fbf9de06fc0bca46fc19de16fc2e5a56fc39de26fc49de36fc59de46fc69de56fc79de66fc89de76fc9e5a16fca9de86fcb9de96fcc9dea6fcd9deb6fce9dec6fcf9ded6fd09dee6fd1e4fe6fd2b1f46fd39def6fd49df06fd59df16fd69df26fd79df36fd89df46fd99df56fda9df66fdb9df76fdc9df86fdd9df96fdee5a86fdf9dfa6fe0e5a96fe1e5a66fe29dfb6fe39dfc6fe49dfd6fe59dfe6fe69e406fe79e416fe89e426fe99e436fea9e446feb9e456fec9e466fed9e476feee5a76fefe5aa6ff09e486ff19e496ff29e4a6ff39e4b6ff49e4c6ff59e4d6ff69e4e6ff79e4f6ff89e506ff99e516ffa9e526ffb9e536ffc9e546ffd9e556ffe9e566fff9e5770009e5870019e5970029e5a70039e5b70049e5c70059e5d70069e5e70079e5f70089e6070099e61700a9e62700b9e63700c9e64700d9e65700e9e66700f9e6770109e687011c6d970129e6970139e6a70149e6b70159e6c70169e6d70179e6e70189e6f70199e70701ae5ab701be5ad701c9e71701d9e72701e9e73701f9e7470209e7570219e7670229e777023e5ac70249e7870259e7970269e7a70279e7b70289e7c70299e7d702a9e7e702b9e80702c9e81702d9e82702e9e83702f9e8470309e8570319e8670329e8770339e8870349e897035e5af70369e8a70379e8b70389e8c7039e5ae703a9e8d703b9e8e703c9e8f703d9e90703e9e91703f9e9270409e9370419e9470429e9570439e9670449e9770459e9870469e9970479e9a70489e9b70499e9c704a9e9d704b9e9e704cb9e0704d9e9f704e9ea0704fe5b070509ea170519ea270529ea370539ea470549ea570559ea670569ea770579ea870589ea970599eaa705a9eab705b9eac705c9ead705d9eae705ee5b1705f9eaf70609eb070619eb170629eb270639eb370649eb470659eb570669eb670679eb770689eb870699eb9706a9eba706bbbf0706cece1706dc3f0706e9ebb706fb5c67070bbd270719ebc70729ebd70739ebe70749ebf7075c1e97076d4ee70779ec07078bec470799ec1707a9ec2707b9ec3707cd7c6707d9ec4707ed4d6707fb2d37080ecbe70819ec570829ec670839ec770849ec87085eac170869ec970879eca70889ecb7089c2af708ab4b6708b9ecc708c9ecd708d9ece708ed1d7708f9ecf70909ed070919ed17092b3b470939ed27094c8b27095bfbb7096ecc070979ed370989ed47099d6cb709a9ed5709b9ed6709cecbf709decc1709e9ed7709f9ed870a09ed970a19eda70a29edb70a39edc70a49edd70a59ede70a69edf70a79ee070a89ee170a99ee270aa9ee370abecc570acbee670adccbf70aec5da70afbebc70b09ee470b1ecc670b29ee570b3b1fe70b49ee670b59ee770b69ee870b7ecc470b8d5a870b9b5e370ba9ee970bbecc270bcc1b670bdb3e370be9eea70bf9eeb70c0ecc370c1cbb870c2c0c370c3ccfe70c49eec70c59eed70c69eee70c79eef70c8c1d270c99ef070caecc870cb9ef170cc9ef270cd9ef370ce9ef470cf9ef570d09ef670d19ef770d29ef870d39ef970d49efa70d59efb70d69efc70d79efd70d8bae670d9c0d370da9efe70dbd6f270dc9f4070dd9f4170de9f4270dfd1cc70e09f4370e19f4470e29f4570e39f4670e4bfbe70e59f4770e6b7b370e7c9d570e8ecc770e9bbe270ea9f4870ebcccc70ecbdfd70edc8c870ee9f4970efcfa970f09f4a70f19f4b70f29f4c70f39f4d70f49f4e70f59f4f70f69f5070f7cde970f89f5170f9c5eb70fa9f5270fb9f5370fc9f5470fdb7e970fe9f5570ff9f5671009f5771019f5871029f5971039f5a71049f5b71059f5c71069f5d71079f5e71089f5f7109d1c9710abab8710b9f60710c9f61710d9f62710e9f63710f9f647110ecc971119f6571129f667113ecca71149f677115bbc07116eccb71179f687118ece27119b1ba711ab7d9711b9f69711c9f6a711d9f6b711e9f6c711f9f6d71209f6e71219f6f71229f7071239f7171249f7271259f737126bdb971279f7471289f7571299f76712a9f77712b9f78712c9f79712d9f7a712e9f7b712feccc7130d1e67131eccd71329f7c71339f7d71349f7e71359f807136c8bb71379f8171389f8271399f83713a9f84713b9f85713c9f86713d9f87713e9f88713f9f8971409f8a71419f8b71429f8c71439f8d71449f8e7145ecd171469f8f71479f9071489f9171499f92714aecd3714b9f93714cbbcd714d9f94714ebce5714f9f9571509f9671519f9771529f9871539f9971549f9a71559f9b71569f9c71579f9d71589f9e71599f9f715a9fa0715b9fa1715ceccf715d9fa2715ec9b7715f9fa371609fa471619fa571629fa671639fa77164c3ba71659fa87166ece37167d5d57168ecd071699fa9716a9faa716b9fab716c9fac716d9fad716ed6f3716f9fae71709faf71719fb07172ecd27173ecce71749fb171759fb271769fb371779fb47178ecd471799fb5717aecd5717b9fb6717c9fb7717dc9bf717e9fb8717f9fb971809fba71819fbb71829fbc71839fbd7184cfa871859fbe71869fbf71879fc071889fc171899fc2718ad0dc718b9fc3718c9fc4718d9fc5718e9fc6718fd1ac71909fc771919fc871929fc971939fca7194c8db71959fcb71969fcc71979fcd7198ecd67199cef5719a9fce719b9fcf719c9fd0719d9fd1719e9fd2719fcaec71a0ecda71a19fd371a29fd471a39fd571a49fd671a59fd771a69fd871a79fd971a8ecd971a99fda71aa9fdb71ab9fdc71acb0be71ad9fdd71ae9fde71af9fdf71b09fe071b19fe171b29fe271b3ecd771b49fe371b5ecd871b69fe471b79fe571b89fe671b9ece471ba9fe771bb9fe871bc9fe971bd9fea71be9feb71bf9fec71c09fed71c19fee71c29fef71c3c8bc71c49ff071c59ff171c69ff271c79ff371c89ff471c99ff571ca9ff671cb9ff771cc9ff871cd9ff971cec1c771cf9ffa71d09ffb71d19ffc71d29ffd71d39ffe71d4ecdc71d5d1e071d6a04071d7a04171d8a04271d9a04371daa04471dba04571dca04671dda04771dea04871dfa04971e0ecdb71e1a04a71e2a04b71e3a04c71e4a04d71e5d4ef71e6a04e71e7ecdd71e8a04f71e9a05071eaa05171eba05271eca05371eda05471eedbc671efa05571f0a05671f1a05771f2a05871f3a05971f4a05a71f5a05b71f6a05c71f7a05d71f8a05e71f9ecde71faa05f71fba06071fca06171fda06271fea06371ffa0647200a0657201a0667202a0677203a0687204a0697205a06a7206b1ac7207a06b7208a06c7209a06d720aa06e720ba06f720ca070720da071720ea072720fa0737210a0747211a0757212a0767213a0777214a0787215a0797216a07a7217a07b7218a07c7219a07d721aa07e721ba080721ca081721decdf721ea082721fa0837220a0847221a0857222a0867223a0877224a0887225a0897226a08a7227a08b7228ece07229a08c722ad7a6722ba08d722cc5c0722da08e722ea08f722fa0907230ebbc7231b0ae7232a0917233a0927234a0937235bef47236b8b87237d2af7238b0d67239b5f9723aa094723bd8b3723ca095723dcbac723ea096723fe3dd7240a0977241a0987242a0997243a09a7244a09b7245a09c7246a09d7247c6ac7248b0e67249a09e724aa09f724ba0a0724cc5c6724debb9724ea0a1724fa0a27250a0a37251a0a47252ebba7253a0a57254a0a67255a0a77256ebbb7257a0a87258a0a97259d1c0725aa0aa725bc5a3725ca0ab725deaf2725ea0ac725fc4b27260a0ad7261c4b57262c0ce7263a0ae7264a0af7265a0b07266eaf37267c4c17268a0b17269ceef726aa0b2726ba0b3726ca0b4726da0b5726eeaf0726feaf47270a0b67271a0b77272c9fc7273a0b87274a0b97275c7a37276a0ba7277a0bb7278a0bc7279ccd8727acefe727ba0bd727ca0be727da0bf727eeaf5727feaf67280cfac7281c0e77282a0c07283a0c17284eaf77285a0c27286a0c37287a0c47288a0c57289a0c6728ab6bf728beaf8728ca0c7728deaf9728ea0c8728feafa7290a0c97291a0ca7292eafb7293a0cb7294a0cc7295a0cd7296a0ce7297a0cf7298a0d07299a0d1729aa0d2729ba0d3729ca0d4729da0d5729ea0d6729feaf172a0a0d772a1a0d872a2a0d972a3a0da72a4a0db72a5a0dc72a6a0dd72a7a0de72a8a0df72a9a0e072aaa0e172aba0e272acc8ae72ade1eb72aea0e372afb7b872b0e1ec72b1a0e472b2a0e572b3a0e672b4e1ed72b5a0e772b6d7b472b7e1ee72b8e1ef72b9d3cc72baa0e872bba0e972bca0ea72bda0eb72bea0ec72bfa0ed72c0a0ee72c1e1f172c2bff172c3e1f072c4b5d272c5a0ef72c6a0f072c7a0f172c8b1b772c9a0f272caa0f372cba0f472cca0f572cde1f372cee1f272cfa0f672d0bafc72d1a0f772d2e1f472d3a0f872d4a0f972d5a0fa72d6a0fb72d7b9b772d8a0fc72d9bed172daa0fd72dba0fe72dcaa4072ddaa4172dec4fc72dfaa4272e0badd72e1bdc672e2aa4372e3aa4472e4aa4572e5aa4672e6aa4772e7aa4872e8e1f572e9e1f772eaaa4972ebaa4a72ecb6c072edcfc172eecaa872efe1f672f0d5f872f1d3fc72f2e1f872f3e1fc72f4e1f972f5aa4b72f6aa4c72f7e1fa72f8c0ea72f9aa4d72fae1fe72fbe2a172fcc0c772fdaa4e72feaa4f72ffaa507300aa517301e1fb7302aa527303e1fd7304aa537305aa547306aa557307aa567308aa577309aa58730ae2a5730baa59730caa5a730daa5b730ec1d4730faa5c7310aa5d7311aa5e7312aa5f7313e2a37314aa607315e2a87316b2fe7317e2a27318aa617319aa62731aaa63731bc3cd731cb2c2731de2a7731ee2a6731faa647320aa657321e2a47322e2a97323aa667324aa677325e2ab7326aa687327aa697328aa6a7329d0c9732ad6ed732bc3a8732ce2ac732daa6b732ecfd7732faa6c7330aa6d7331e2ae7332aa6e7333aa6f7334baef7335aa707336aa717337e9e07338e2ad7339e2aa733aaa72733baa73733caa74733daa75733ebbab733fd4b37340aa767341aa777342aa787343aa797344aa7a7345aa7b7346aa7c7347aa7d7348aa7e7349aa80734aaa81734baa82734caa83734de2b0734eaa84734faa857350e2af7351aa867352e9e17353aa877354aa887355aa897356aa8a7357e2b17358aa8b7359aa8c735aaa8d735baa8e735caa8f735daa90735eaa91735faa927360e2b27361aa937362aa947363aa957364aa967365aa977366aa987367aa997368aa9a7369aa9b736aaa9c736baa9d736ce2b3736dcca1736eaa9e736fe2b47370aa9f7371aaa07372ab407373ab417374ab427375ab437376ab447377ab457378ab467379ab47737aab48737bab49737cab4a737dab4b737ee2b5737fab4c7380ab4d7381ab4e7382ab4f7383ab507384d0fe7385ab517386ab527387c2ca7388ab537389d3f1738aab54738bcdf5738cab55738dab56738ee7e0738fab577390ab587391e7e17392ab597393ab5a7394ab5b7395ab5c7396bec17397ab5d7398ab5e7399ab5f739aab60739bc2ea739cab61739dab62739eab63739fe7e473a0ab6473a1ab6573a2e7e373a3ab6673a4ab6773a5ab6873a6ab6973a7ab6a73a8ab6b73a9cde673aaab6c73abc3b573acab6d73adab6e73aee7e273afbbb773b0cfd673b1ab6f73b2c1e173b3e7e973b4ab7073b5ab7173b6ab7273b7e7e873b8ab7373b9ab7473bae7f473bbb2a373bcab7573bdab7673beab7773bfab7873c0e7ea73c1ab7973c2e7e673c3ab7a73c4ab7b73c5ab7c73c6ab7d73c7ab7e73c8e7ec73c9e7eb73cac9ba73cbab8073ccab8173cdd5e473ceab8273cfe7e573d0b7a973d1e7e773d2ab8373d3ab8473d4ab8573d5ab8673d6ab8773d7ab8873d8ab8973d9e7ee73daab8a73dbab8b73dcab8c73ddab8d73dee7f373dfab8e73e0d6e973e1ab8f73e2ab9073e3ab9173e4ab9273e5e7ed73e6ab9373e7e7f273e8ab9473e9e7f173eaab9573ebab9673ecab9773edb0e073eeab9873efab9973f0ab9a73f1ab9b73f2e7f573f3ab9c73f4ab9d73f5ab9e73f6ab9f73f7aba073f8ac4073f9ac4173faac4273fbac4373fcac4473fdac4573feac4673ffac477400ac487401ac497402ac4a7403c7f27404ac4b7405c0c57406c0ed7407ac4c7408ac4d7409c1f0740ae7f0740bac4e740cac4f740dac50740eac51740fe7f67410cbf67411ac527412ac537413ac547414ac557415ac567416ac577417ac587418ac597419ac5a741ae8a2741be8a1741cac5b741dac5c741eac5d741fac5e7420ac5f7421ac607422d7c17423ac617424ac627425e7fa7426e7f97427ac637428e7fb7429ac64742ae7f7742bac65742ce7fe742dac66742ee7fd742fac677430e7fc7431ac687432ac697433c1d57434c7d97435c5fd7436c5c37437ac6a7438ac6b7439ac6c743aac6d743bac6e743cc7ed743dac6f743eac70743fac717440ac727441e8a37442ac737443ac747444ac757445ac767446ac777447ac787448ac797449ac7a744aac7b744bac7c744cac7d744dac7e744eac80744fac817450ac827451ac837452ac847453ac857454ac867455e8a67456ac877457e8a57458ac887459e8a7745abaf7745be7f8745ce8a4745dac89745ec8f0745fc9aa7460ac8a7461ac8b7462ac8c7463ac8d7464ac8e7465ac8f7466ac907467ac917468ac927469ac93746aac94746bac95746cac96746de8a9746eac97746fac987470b9e57471ac997472ac9a7473ac9b7474ac9c7475ac9d7476d1fe7477e8a87478ac9e7479ac9f747aaca0747bad40747cad41747dad42747ee8aa747fad437480e8ad7481e8ae7482ad447483c1a77484ad457485ad467486ad477487e8af7488ad487489ad49748aad4a748be8b0748cad4b748dad4c748ee8ac748fad4d7490e8b47491ad4e7492ad4f7493ad507494ad517495ad527496ad537497ad547498ad557499ad56749aad57749bad58749ce8ab749dad59749ee8b1749fad5a74a0ad5b74a1ad5c74a2ad5d74a3ad5e74a4ad5f74a5ad6074a6ad6174a7e8b574a8e8b274a9e8b374aaad6274abad6374acad6474adad6574aead6674afad6774b0ad6874b1ad6974b2ad6a74b3ad6b74b4ad6c74b5ad6d74b6ad6e74b7ad6f74b8ad7074b9ad7174bae8b774bbad7274bcad7374bdad7474bead7574bfad7674c0ad7774c1ad7874c2ad7974c3ad7a74c4ad7b74c5ad7c74c6ad7d74c7ad7e74c8ad8074c9ad8174caad8274cbad8374ccad8474cdad8574cead8674cfad8774d0ad8874d1ad8974d2e8b674d3ad8a74d4ad8b74d5ad8c74d6ad8d74d7ad8e74d8ad8f74d9ad9074daad9174dbad9274dcb9cf74ddad9374def0ac74dfad9474e0f0ad74e1ad9574e2c6b074e3b0ea74e4c8bf74e5ad9674e6cddf74e7ad9774e8ad9874e9ad9974eaad9a74ebad9b74ecad9c74edad9d74eececd74efeab174f0ad9e74f1ad9f74f2ada074f3ae4074f4eab274f5ae4174f6c6bf74f7b4c974f8ae4274f9ae4374faae4474fbae4574fcae4674fdae4774feae4874ffeab37500ae497501ae4a7502ae4b7503ae4c7504d5e77505ae4d7506ae4e7507ae4f7508ae507509ae51750aae52750bae53750cae54750dddf9750eae55750feab47510ae567511eab57512ae577513eab67514ae587515ae597516ae5a7517ae5b7518b8ca7519dfb0751ac9f5751bae5c751cccf0751dae5d751eae5e751fc9fa7520ae5f7521ae607522ae617523ae627524ae637525c9fb7526ae647527ae657528d3c37529cba6752aae66752bb8a6752cf0ae752db1c2752eae67752fe5b87530ccef7531d3c97532bcd77533c9ea7534ae687535b5e77536ae697537c4d07538b5e97539ae6a753aeeae753bbbad753cae6b753dae6c753ee7de753fae6d7540eeaf7541ae6e7542ae6f7543ae707544ae717545b3a97546ae727547ae737548eeb27549ae74754aae75754beeb1754cbde7754dae76754eeeb0754fceb77550ae777551ae787552ae797553ae7a7554c5cf7555ae7b7556ae7c7557ae7d7558ae7e7559c1f4755adbce755beeb3755cd0f3755dae80755eae81755fae827560ae837561ae847562ae857563ae867564ae877565c2d47566c6e87567ae887568ae897569ae8a756ab7ac756bae8b756cae8c756dae8d756eae8e756fae8f7570ae907571ae917572eeb47573ae927574b3eb7575ae937576ae947577ae957578bbfb7579eeb5757aae96757bae97757cae98757dae99757eae9a757fe7dc7580ae9b7581ae9c7582ae9d7583eeb67584ae9e7585ae9f7586bdae7587aea07588af407589af41758aaf42758bf1e2758caf43758daf44758eaf45758fcae87590af467591d2c97592f0da7593af477594f0db7595af487596f0dc7597c1c67598af497599b8ed759abece759baf4a759caf4b759df0de759eaf4c759fc5b175a0f0dd75a1d1f175a2af4d75a3f0e075a4b0cc75a5bdea75a6af4e75a7af4f75a8af5075a9af5175aaaf5275abd2df75acf0df75adaf5375aeb4af75afb7e875b0f0e675b1f0e575b2c6a375b3f0e175b4f0e275b5b4c375b6af5475b7af5575b8f0e375b9d5ee75baaf5675bbaf5775bcccdb75bdbed275bebcb275bfaf5875c0af5975c1af5a75c2f0e875c3f0e775c4f0e475c5b2a175c6af5b75c7d6a275c8d3b875c9beb775cac8ac75cbaf5c75ccaf5d75cdf0ea75ceaf5e75cfaf5f75d0af6075d1af6175d2d1f775d3af6275d4d6cc75d5badb75d6f0e975d7af6375d8b6bb75d9af6475daaf6575dbcdb475dcaf6675ddaf6775dec6a675dfaf6875e0af6975e1af6a75e2c1a175e3f0eb75e4f0ee75e5af6b75e6f0ed75e7f0f075e8f0ec75e9af6c75eabbbe75ebf0ef75ecaf6d75edaf6e75eeaf6f75efaf7075f0ccb575f1f0f275f2af7175f3af7275f4b3d575f5af7375f6af7475f7af7575f8af7675f9b1d475faaf7775fbaf7875fcf0f375fdaf7975feaf7a75fff0f47600f0f67601b4e17602af7b7603f0f17604af7c7605f0f77606af7d7607af7e7608af807609af81760af0fa760baf82760cf0f8760daf83760eaf84760faf857610f0f57611af867612af877613af887614af897615f0fd7616af8a7617f0f97618f0fc7619f0fe761aaf8b761bf1a1761caf8c761daf8d761eaf8e761fcec17620f1a47621af8f7622f1a37623af907624c1f67625f0fb7626cadd7627af917628af927629b4f1762ab1f1762bccb1762caf93762df1a6762eaf94762faf957630f1a77631af967632af977633f1ac7634d5ce7635f1a97636af987637af997638c8b37639af9a763aaf9b763baf9c763cf1a2763daf9d763ef1ab763ff1a87640f1a57641af9e7642af9f7643f1aa7644afa07645b0407646b0417647b0427648b0437649b044764ab045764bb046764cb0a9764df1ad764eb047764fb0487650b0497651b04a7652b04b7653b04c7654f1af7655b04d7656f1b17657b04e7658b04f7659b050765ab051765bb052765cf1b0765db053765ef1ae765fb0547660b0557661b0567662b0577663d1a27664b0587665b0597666b05a7667b05b7668b05c7669b05d766ab05e766bf1b2766cb05f766db060766eb061766ff1b37670b0627671b0637672b0647673b0657674b0667675b0677676b0687677b0697678b9ef7679b06a767ab06b767bb5c7767cb06c767db0d7767eb0d9767fb06d7680b06e7681b06f7682d4ed7683b0707684b5c47685b0717686bdd47687bbca7688f0a77689b072768ab073768bb8de768cb074768db075768ef0a8768fb0767690b0777691b0a87692b0787693f0a97694b0797695b07a7696cdee7697b07b7698b07c7699f0aa769ab07d769bb07e769cb080769db081769eb082769fb08376a0b08476a1b08576a2b08676a3b08776a4f0ab76a5b08876a6b08976a7b08a76a8b08b76a9b08c76aab08d76abb08e76acb08f76adb09076aec6a476afb09176b0b09276b1d6e576b2f1e476b3b09376b4f1e576b5b09476b6b09576b7b09676b8b09776b9b09876bab09976bbb09a76bcb09b76bdb09c76beb09d76bfc3f376c0b09e76c1b09f76c2d3db76c3b0a076c4b14076c5d6d176c6c5e876c7b14176c8d3af76c9b14276cad2e676cbb14376ccb14476cdeec176ceb0bb76cfd5b576d0d1ce76d1bce076d2bad076d3b14576d4bff876d5b14676d6b8c776d7b5c176d8c5cc76d9b14776dab14876dbcaa276dcb14976ddb14a76deb14b76dfc3cb76e0b14c76e1b14d76e2b14e76e3b14f76e4b15076e5eec276e6b15176e7b15276e8b15376e9b15476eab15576ebb15676ecb15776edb15876eec4bf76efb6a276f0b15976f1edec76f2c3a476f3b15a76f4d6b176f5b15b76f6b15c76f7b15d76f8cfe076f9edef76fab15e76fbb15f76fcc5ce76fdb16076feb6dc76ffb1617700b1627701caa17702b1637703b1647704eded7705b1657706b1667707edf07708edf17709c3bc770ab167770bbfb4770cb168770dedee770eb169770fb16a7710b16b7711b16c7712b16d7713b16e7714b16f7715b1707716b1717717b1727718b1737719edf4771aedf2771bb174771cb175771db176771eb177771fd5e67720c3df7721b1787722edf37723b1797724b17a7725b17b7726edf67727b17c7728d5a37729d1a3772ab17d772bb17e772cb180772dedf5772eb181772fc3d07730b1827731b1837732b1847733b1857734b1867735edf77736bff47737beec7738edf87739b187773accf7773bb188773cd1db773db189773eb18a773fb18b7740d7c57741d5f67742b18c7743edfc7744b18d7745b18e7746b18f7747edfb7748b1907749b191774ab192774bb193774cb194774db195774eb196774fb1977750edf97751edfa7752b1987753b1997754b19a7755b19b7756b19c7757b19d7758b19e7759b19f775aedfd775bbea6775cb1a0775db240775eb241775fb2427760b2437761cbaf7762eea17763b6bd7764b2447765eea27766c4c07767b2457768edfe7769b246776ab247776bbdde776cb2c7776db248776eb249776fb24a7770b24b7771b24c7772b24d7773b24e7774b24f7775b2507776b2517777b2527778b2537779b6c3777ab254777bb255777cb256777deea5777ed8ba777feea37780eea67781b2577782b2587783b2597784c3e97785b3f27786b25a7787b25b7788b25c7789b25d778ab25e778bb25f778ceea7778deea4778ecfb9778fb2607790b2617791eea87792c2f77793b2627794b2637795b2647796b2657797b2667798b2677799b268779ab269779bb26a779cb26b779db26c779eb26d779feea977a0eeaa77a1b26e77a2deab77a3b26f77a4b27077a5c6b377a6b27177a7c7c677a8b27277a9d6f577aab5c977abb27377accbb277adb27477aeb27577afb27677b0eeab77b1b27777b2b27877b3cdab77b4b27977b5eeac77b6b27a77b7b27b77b8b27c77b9b27d77bab27e77bbd5b077bcb28077bdeead77beb28177bff6c477c0b28277c1b28377c2b28477c3b28577c4b28677c5b28777c6b28877c7b28977c8b28a77c9b28b77cab28c77cbb28d77ccb28e77cddbc777ceb28f77cfb29077d0b29177d1b29277d2b29377d3b29477d4b29577d5b29677d6b29777d7b4a377d8b29877d9b29977dab29a77dbc3ac77dcf1e677ddb29b77deb29c77dfb29d77e0b29e77e1b29f77e2cab877e3d2d377e4b2a077e5d6aa77e6b34077e7eff277e8b34177e9bed877eab34277ebbdc377eceff377edb6cc77eeb0ab77efb34377f0b34477f1b34577f2b34677f3caaf77f4b34777f5b34877f6edb677f7b34977f8edb777f9b34a77fab34b77fbb34c77fcb34d77fdcef977feb7af77ffbff37800edb87801c2eb7802c9b07803b34e7804b34f7805b3507806b3517807b3527808b3537809edb9780ab354780bb355780cc6f6780dbfb3780eb356780fb3577810b3587811edbc7812c5f87813b3597814d1d07815b35a7816d7a97817edba7818edbb7819b35b781ad1e2781bb35c781cedbf781dedc0781eb35d781fedc47820b35e7821b35f7822b3607823edc87824b3617825edc67826edce7827d5e87828b3627829edc9782ab363782bb364782cedc7782dedbe782eb365782fb3667830c5e97831b3677832b3687833b3697834c6c67835b36a7836b36b7837c9e97838d4d27839edc1783aedc2783bedc3783cedc5783db36c783ec0f9783fb36d7840b4a17841b36e7842b36f7843b3707844b3717845b9e87846b3727847edd07848b3737849b374784ab375784bb376784cedd1784db377784eedca784fb3787850edcf7851b3797852cef87853b37a7854b37b7855cbb67856edcc7857edcd7858b37c7859b37d785ab37e785bb380785cb381785dcff5785eb382785fb3837860b3847861b3857862b3867863b3877864b3887865b3897866b38a7867b38b7868b38c7869b38d786aedd2786bc1f2786cd3b2786dedcb786ec8b7786fb38e7870b38f7871b3907872b3917873b3927874b3937875b3947876b3957877bcef7878b3967879b397787ab398787bb399787cc5f0787db39a787eb39b787fb39c7880b39d7881b39e7882b39f7883b3a07884b4407885b4417886b4427887edd67888b4437889b5ef788ab444788bb445788cc2b5788db0ad788ecbe9788fb4467890b4477891b1ae7892b4487893edd47894b4497895b44a7896b44b7897cdeb7898b5e27899b44c789aedd5789bedd3789cedd7789db44d789eb44e789fb5fa78a0b44f78a1edd878a2b45078a3edd978a4b45178a5eddc78a6b45278a7b1cc78a8b45378a9b45478aab45578abb45678acb45778adb45878aeb45978afb45a78b0c5f678b1bcee78b2edda78b3ccbc78b4b2ea78b5b45b78b6b45c78b7b45d78b8b45e78b9eddb78bab45f78bbb46078bcb46178bdb46278bec4eb78bfb46378c0b46478c1b4c578c2b46578c3b46678c4b46778c5b0f578c6b46878c7b46978c8b46a78c9eddf78cac0da78cbb4e878ccb46b78cdb46c78ceb46d78cfb46e78d0c5cd78d1b46f78d2b47078d3b47178d4eddd78d5bfc478d6b47278d7b47378d8b47478d9edde78dab47578dbb47678dcb47778ddb47878deb47978dfb47a78e0b47b78e1b47c78e2b47d78e3b47e78e4b48078e5b48178e6b48278e7b48378e8c4a578e9b48478eab48578ebb48678ecede078edb48778eeb48878efb48978f0b48a78f1b48b78f2ede178f3b48c78f4ede378f5b48d78f6b48e78f7c1d778f8b48f78f9b49078fabbc778fbb49178fcb49278fdb49378feb49478ffb4957900b4967901bdb87902b4977903b4987904b4997905ede27906b49a7907b49b7908b49c7909b49d790ab49e790bb49f790cb4a0790db540790eb541790fb5427910b5437911b5447912b5457913ede47914b5467915b5477916b5487917b5497918b54a7919b54b791ab54c791bb54d791cb54e791db54f791eede6791fb5507920b5517921b5527922b5537923b5547924ede57925b5557926b5567927b5577928b5587929b559792ab55a792bb55b792cb55c792db55d792eb55e792fb55f7930b5607931b5617932b5627933b5637934ede77935b5647936b5657937b5667938b5677939b568793acabe793becea793cc0f1793db569793ec9e7793fb56a7940eceb7941c6ee7942b56b7943b56c7944b56d7945b56e7946ecec7947b56f7948c6ed7949eced794ab570794bb571794cb572794db573794eb574794fb5757950b5767951b5777952b5787953ecf07954b5797955b57a7956d7e67957ecf37958b57b7959b57c795aecf1795becee795cecef795dd7a3795ec9f1795fcbee7960ecf47961b57d7962ecf27963b57e7964b5807965cfe97966b5817967ecf67968c6b17969b582796ab583796bb584796cb585796dbcc0796eb586796fecf57970b5877971b5887972b5897973b58a7974b58b7975b58c7976b58d7977b5bb7978bbf67979b58e797aecf7797bb58f797cb590797db591797eb592797fb5937980d9f77981bdfb7982b5947983b5957984c2bb7985ecf87986b5967987b5977988b5987989b599798aecf9798bb59a798cb59b798db59c798eb59d798fb8a37990b59e7991b59f7992b5a07993b6407994b6417995b6427996b6437997b6447998b6457999b646799aecfa799bb647799cb648799db649799eb64a799fb64b79a0b64c79a1b64d79a2b64e79a3b64f79a4b65079a5b65179a6b65279a7ecfb79a8b65379a9b65479aab65579abb65679acb65779adb65879aeb65979afb65a79b0b65b79b1b65c79b2b65d79b3ecfc79b4b65e79b5b65f79b6b66079b7b66179b8b66279b9d3ed79bad8ae79bbc0eb79bcb66379bdc7dd79bebacc79bfb66479c0d0e379c1cbbd79c2b66579c3cdba79c4b66679c5b66779c6b8d179c7b66879c8b66979c9b1fc79cab66a79cbc7ef79ccb66b79cdd6d679ceb66c79cfb66d79d0b66e79d1bfc679d2c3eb79d3b66f79d4b67079d5eff579d6b67179d7b67279d8c3d879d9b67379dab67479dbb67579dcb67679ddb67779deb67879dfd7e279e0b67979e1b67a79e2b67b79e3eff779e4b3d379e5b67c79e6c7d879e7d1ed79e8b67d79e9d6c879eab67e79ebeff879ecb68079edeff679eeb68179efbbfd79f0b3c679f1b68279f2b68379f3b68479f4b68579f5b68679f6b68779f7b68879f8bdd579f9b68979fab68a79fbd2c679fcb68b79fdbbe079feb68c79ffb68d7a00cfa17a01b68e7a02effc7a03effb7a04b68f7a05b6907a06eff97a07b6917a08b6927a09b6937a0ab6947a0bb3cc7a0cb6957a0dc9d47a0ecbb07a0fb6967a10b6977a11b6987a12b6997a13b69a7a14effe7a15b69b7a16b69c7a17b0de7a18b69d7a19b69e7a1ad6c97a1bb69f7a1cb6a07a1db7407a1eeffd7a1fb7417a20b3ed7a21b7427a22b7437a23f6d57a24b7447a25b7457a26b7467a27b7477a28b7487a29b7497a2ab74a7a2bb74b7a2cb74c7a2db74d7a2eb74e7a2fb74f7a30b7507a31b7517a32b7527a33cec87a34b7537a35b7547a36b7557a37f0a27a38b7567a39f0a17a3ab7577a3bb5be7a3cbcda7a3dbbfc7a3eb7587a3fb8e57a40b7597a41b75a7a42b75b7a43b75c7a44b75d7a45b75e7a46c4c27a47b75f7a48b7607a49b7617a4ab7627a4bb7637a4cb7647a4db7657a4eb7667a4fb7677a50b7687a51f0a37a52b7697a53b76a7a54b76b7a55b76c7a56b76d7a57cbeb7a58b76e7a59b76f7a5ab7707a5bb7717a5cb7727a5db7737a5eb7747a5fb7757a60b7767a61b7777a62b7787a63b7797a64b77a7a65b77b7a66b77c7a67b77d7a68b77e7a69b7807a6ab7817a6bb7827a6cb7837a6db7847a6eb7857a6fb7867a70f0a67a71b7877a72b7887a73b7897a74d1a87a75b78a7a76bebf7a77c7ee7a78f1b67a79f1b77a7abfd57a7bb78b7a7cb78c7a7db78d7a7eb78e7a7fb4a97a80f1b87a81cdbb7a82b78f7a83c7d47a84d5ad7a85b7907a86f1b97a87b7917a88f1ba7a89b7927a8ab7937a8bb7947a8cb7957a8dc7cf7a8eb7967a8fb7977a90b7987a91d2a47a92d6cf7a93b7997a94b79a7a95f1bb7a96bdd17a97b4b07a98bebd7a99b79b7a9ab79c7a9bb79d7a9cb4dc7a9dced17a9eb79e7a9fbfdf7aa0f1bd7aa1b79f7aa2b7a07aa3b8407aa4b8417aa5bffa7aa6f1bc7aa7b8427aa8f1bf7aa9b8437aaab8447aabb8457aacf1be7aadf1c07aaeb8467aafb8477ab0b8487ab1b8497ab2b84a7ab3f1c17ab4b84b7ab5b84c7ab6b84d7ab7b84e7ab8b84f7ab9b8507abab8517abbb8527abcb8537abdb8547abeb8557abfc1fe7ac0b8567ac1b8577ac2b8587ac3b8597ac4b85a7ac5b85b7ac6b85c7ac7b85d7ac8b85e7ac9b85f7acab8607acbc1a27accb8617acdb8627aceb8637acfb8647ad0b8657ad1b8667ad2b8677ad3b8687ad4b8697ad5b86a7ad6cafa7ad7b86b7ad8b86c7ad9d5be7adab86d7adbb86e7adcb86f7addb8707adebeba7adfbeb97ae0d5c27ae1b8717ae2b8727ae3bfa27ae4b8737ae5cdaf7ae6f1b57ae7b8747ae8b8757ae9b8767aeab8777aebb8787aecb8797aedbddf7aeeb87a7aefb6cb7af0b87b7af1b87c7af2b87d7af3b87e7af4b8807af5b8817af6b8827af7b8837af8b8847af9d6f17afaf3c37afbb8857afcb8867afdf3c47afeb8877affb8cd7b00b8887b01b8897b02b88a7b03f3c67b04f3c77b05b88b7b06b0ca7b07b88c7b08f3c57b09b88d7b0af3c97b0bcbf17b0cb88e7b0db88f7b0eb8907b0ff3cb7b10b8917b11d0a67b12b8927b13b8937b14b1ca7b15f3c87b16b8947b17b8957b18b8967b19f3cf7b1ab8977b1bb5d17b1cb8987b1db8997b1ef3d77b1fb89a7b20f3d27b21b89b7b22b89c7b23b89d7b24f3d47b25f3d37b26b7fb7b27b89e7b28b1bf7b29b89f7b2af3ce7b2bf3ca7b2cb5da7b2db8a07b2ef3d07b2fb9407b30b9417b31f3d17b32b9427b33f3d57b34b9437b35b9447b36b9457b37b9467b38f3cd7b39b9477b3abce37b3bb9487b3cc1fd7b3db9497b3ef3d67b3fb94a7b40b94b7b41b94c7b42b94d7b43b94e7b44b94f7b45f3da7b46b9507b47f3cc7b48b9517b49b5c87b4ab9527b4bbdee7b4cf3dc7b4db9537b4eb9547b4fb7a47b50bff07b51d6fe7b52cdb27b53b9557b54b4f07b55b9567b56b2df7b57b9577b58f3d87b59b9587b5af3d97b5bc9b87b5cb9597b5df3dd7b5eb95a7b5fb95b7b60f3de7b61b95c7b62f3e17b63b95d7b64b95e7b65b95f7b66b9607b67b9617b68b9627b69b9637b6ab9647b6bb9657b6cb9667b6db9677b6ef3df7b6fb9687b70b9697b71f3e37b72f3e27b73b96a7b74b96b7b75f3db7b76b96c7b77bfea7b78b96d7b79b3ef7b7ab96e7b7bf3e07b7cb96f7b7db9707b7ec7a97b7fb9717b80bcf27b81b9727b82b9737b83b9747b84b9757b85f3eb7b86b9767b87b9777b88b9787b89b9797b8ab97a7b8bb97b7b8cb97c7b8db9bf7b8eb97d7b8fb97e7b90f3e47b91b9807b92b9817b93b9827b94b2ad7b95bbfe7b96b9837b97cbe37b98b9847b99b9857b9ab9867b9bb9877b9cf3ed7b9df3e97b9eb9887b9fb9897ba0b98a7ba1b9dc7ba2f3ee7ba3b98b7ba4b98c7ba5b98d7ba6f3e57ba7f3e67ba8f3ea7ba9c2e17baaf3ec7babf3ef7bacf3e87badbcfd7baeb98e7bafb98f7bb0b9907bb1cfe47bb2b9917bb3b9927bb4f3f07bb5b9937bb6b9947bb7b9957bb8f3e77bb9b9967bbab9977bbbb9987bbcb9997bbdb99a7bbeb99b7bbfb99c7bc0b99d7bc1f3f27bc2b99e7bc3b99f7bc4b9a07bc5ba407bc6d7ad7bc7c6aa7bc8ba417bc9ba427bcaba437bcbba447bccf3f37bcdba457bceba467bcfba477bd0ba487bd1f3f17bd2ba497bd3c2a87bd4ba4a7bd5ba4b7bd6ba4c7bd7ba4d7bd8ba4e7bd9b8dd7bdaf3f57bdbba4f7bdcba507bddf3f47bdeba517bdfba527be0ba537be1b4db7be2ba547be3ba557be4ba567be5f3f67be6f3f77be7ba577be8ba587be9ba597beaf3f87bebba5a7becba5b7bedba5c7beec0ba7befba5d7bf0ba5e7bf1c0e97bf2ba5f7bf3ba607bf4ba617bf5ba627bf6ba637bf7c5f17bf8ba647bf9ba657bfaba667bfbba677bfcf3fb7bfdba687bfef3fa7bffba697c00ba6a7c01ba6b7c02ba6c7c03ba6d7c04ba6e7c05ba6f7c06ba707c07b4d87c08ba717c09ba727c0aba737c0bf3fe7c0cf3f97c0dba747c0eba757c0ff3fc7c10ba767c11ba777c12ba787c13ba797c14ba7a7c15ba7b7c16f3fd7c17ba7c7c18ba7d7c19ba7e7c1aba807c1bba817c1cba827c1dba837c1eba847c1ff4a17c20ba857c21ba867c22ba877c23ba887c24ba897c25ba8a7c26f4a37c27bbc97c28ba8b7c29ba8c7c2af4a27c2bba8d7c2cba8e7c2dba8f7c2eba907c2fba917c30ba927c31ba937c32ba947c33ba957c34ba967c35ba977c36ba987c37ba997c38f4a47c39ba9a7c3aba9b7c3bba9c7c3cba9d7c3dba9e7c3eba9f7c3fb2be7c40f4a67c41f4a57c42baa07c43bb407c44bb417c45bb427c46bb437c47bb447c48bb457c49bb467c4abb477c4bbb487c4cbb497c4dbcae7c4ebb4a7c4fbb4b7c50bb4c7c51bb4d7c52bb4e7c53bb4f7c54bb507c55bb517c56bb527c57bb537c58bb547c59bb557c5abb567c5bbb577c5cbb587c5dbb597c5ebb5a7c5fbb5b7c60bb5c7c61bb5d7c62bb5e7c63bb5f7c64bb607c65bb617c66bb627c67bb637c68bb647c69bb657c6abb667c6bbb677c6cbb687c6dbb697c6ebb6a7c6fbb6b7c70bb6c7c71bb6d7c72bb6e7c73c3d77c74d9e17c75bb6f7c76bb707c77bb717c78bb727c79bb737c7abb747c7bc0e07c7cf4cc7c7dd7d17c7ebb757c7fbb767c80bb777c81bb787c82bb797c83bb7a7c84bb7b7c85bb7c7c86bb7d7c87bb7e7c88bb807c89b7db7c8abb817c8bbb827c8cbb837c8dbb847c8ebb857c8fbb867c90bb877c91f4ce7c92c1a37c93bb887c94bb897c95c6c97c96bb8a7c97b4d67c98d5b37c99bb8b7c9abb8c7c9bbb8d7c9cf4d07c9df4cf7c9ef4d17c9fcbda7ca0bb8e7ca1bb8f7ca2f4d27ca3bb907ca4d4c17ca5d6e07ca6bb917ca7bb927ca8bb937ca9bb947caab7e07cabbb957cacbb967cadbb977caec1b87cafbb987cb0bb997cb1c1bb7cb2f4d37cb3beac7cb4bb9a7cb5bb9b7cb6bb9c7cb7bb9d7cb8bb9e7cb9b4e27cbabb9f7cbbbba07cbcf4d47cbdf4d57cbebeab7cbfbc407cc0bc417cc1f4d67cc2bc427cc3bc437cc4bc447cc5f4db7cc6bc457cc7f4d77cc8f4da7cc9bc467ccabafd7ccbbc477cccf4d87ccdf4d97ccebc487ccfbc497cd0bc4a7cd1bc4b7cd2bc4c7cd3bc4d7cd4bc4e7cd5b8e27cd6ccc77cd7f4dc7cd8bc4f7cd9b2da7cdabc507cdbbc517cdcc3d37cddbc527cdebc537cdfd4e37ce0bfb77ce1bc547ce2bc557ce3bc567ce4bc577ce5bc587ce6bc597ce7bc5a7ce8f4dd7ce9bc5b7ceabc5c7cebbc5d7cecbc5e7cedbc5f7ceebc607cefc5b47cf0bc617cf1bc627cf2bc637cf3bc647cf4bc657cf5bc667cf6bc677cf7bc687cf8f4e97cf9bc697cfabc6a7cfbcfb57cfcbc6b7cfdbc6c7cfebc6d7cffbc6e7d00bc6f7d01bc707d02bc717d03bc727d04bc737d05bc747d06bc757d07bc767d08bc777d09bc787d0acec97d0bbc797d0cbc7a7d0dbc7b7d0ebc7c7d0fbc7d7d10bc7e7d11bc807d12bc817d13bc827d14bc837d15bc847d16bc857d17bc867d18bc877d19bc887d1abc897d1bbc8a7d1cbc8b7d1dbc8c7d1ebc8d7d1fbc8e7d20cbd87d21bc8f7d22cbf77d23bc907d24bc917d25bc927d26bc937d27bdf47d28bc947d29bc957d2abc967d2bd7cf7d2cbc977d2dbc987d2ebc997d2fc0db7d30bc9a7d31bc9b7d32bc9c7d33bc9d7d34bc9e7d35bc9f7d36bca07d37bd407d38bd417d39bd427d3abd437d3bbd447d3cbd457d3dbd467d3ebd477d3fbd487d40bd497d41bd4a7d42bd4b7d43bd4c7d44bd4d7d45bd4e7d46bd4f7d47bd507d48bd517d49bd527d4abd537d4bbd547d4cbd557d4dbd567d4ebd577d4fbd587d50bd597d51bd5a7d52bd5b7d53bd5c7d54bd5d7d55bd5e7d56bd5f7d57bd607d58bd617d59bd627d5abd637d5bbd647d5cbd657d5dbd667d5ebd677d5fbd687d60bd697d61bd6a7d62bd6b7d63bd6c7d64bd6d7d65bd6e7d66bd6f7d67bd707d68bd717d69bd727d6abd737d6bbd747d6cbd757d6dbd767d6ed0f57d6fbd777d70bd787d71bd797d72bd7a7d73bd7b7d74bd7c7d75bd7d7d76bd7e7d77f4ea7d78bd807d79bd817d7abd827d7bbd837d7cbd847d7dbd857d7ebd867d7fbd877d80bd887d81bd897d82bd8a7d83bd8b7d84bd8c7d85bd8d7d86bd8e7d87bd8f7d88bd907d89bd917d8abd927d8bbd937d8cbd947d8dbd957d8ebd967d8fbd977d90bd987d91bd997d92bd9a7d93bd9b7d94bd9c7d95bd9d7d96bd9e7d97bd9f7d98bda07d99be407d9abe417d9bbe427d9cbe437d9dbe447d9ebe457d9fbe467da0be477da1be487da2be497da3be4a7da4be4b7da5be4c7da6f4eb7da7be4d7da8be4e7da9be4f7daabe507dabbe517dacbe527dadbe537daef4ec7dafbe547db0be557db1be567db2be577db3be587db4be597db5be5a7db6be5b7db7be5c7db8be5d7db9be5e7dbabe5f7dbbbe607dbcbe617dbdbe627dbebe637dbfbe647dc0be657dc1be667dc2be677dc3be687dc4be697dc5be6a7dc6be6b7dc7be6c7dc8be6d7dc9be6e7dcabe6f7dcbbe707dccbe717dcdbe727dcebe737dcfbe747dd0be757dd1be767dd2be777dd3be787dd4be797dd5be7a7dd6be7b7dd7be7c7dd8be7d7dd9be7e7ddabe807ddbbe817ddcbe827dddbe837ddebe847ddfbe857de0be867de1be877de2be887de3be897de4be8a7de5be8b7de6be8c7de7be8d7de8be8e7de9be8f7deabe907debbe917decbe927dedbe937deebe947defbe957df0be967df1be977df2be987df3be997df4be9a7df5be9b7df6be9c7df7be9d7df8be9e7df9be9f7dfabea07dfbbf407dfcbf417dfdbf427dfebf437dffbf447e00bf457e01bf467e02bf477e03bf487e04bf497e05bf4a7e06bf4b7e07bf4c7e08bf4d7e09bf4e7e0abf4f7e0bbf507e0cbf517e0dbf527e0ebf537e0fbf547e10bf557e11bf567e12bf577e13bf587e14bf597e15bf5a7e16bf5b7e17bf5c7e18bf5d7e19bf5e7e1abf5f7e1bbf607e1cbf617e1dbf627e1ebf637e1fbf647e20bf657e21bf667e22bf677e23bf687e24bf697e25bf6a7e26bf6b7e27bf6c7e28bf6d7e29bf6e7e2abf6f7e2bbf707e2cbf717e2dbf727e2ebf737e2fbf747e30bf757e31bf767e32bf777e33bf787e34bf797e35bf7a7e36bf7b7e37bf7c7e38bf7d7e39bf7e7e3abf807e3bf7e37e3cbf817e3dbf827e3ebf837e3fbf847e40bf857e41b7b17e42bf867e43bf877e44bf887e45bf897e46bf8a7e47f4ed7e48bf8b7e49bf8c7e4abf8d7e4bbf8e7e4cbf8f7e4dbf907e4ebf917e4fbf927e50bf937e51bf947e52bf957e53bf967e54bf977e55bf987e56bf997e57bf9a7e58bf9b7e59bf9c7e5abf9d7e5bbf9e7e5cbf9f7e5dbfa07e5ec0407e5fc0417e60c0427e61c0437e62c0447e63c0457e64c0467e65c0477e66c0487e67c0497e68c04a7e69c04b7e6ac04c7e6bc04d7e6cc04e7e6dc04f7e6ec0507e6fc0517e70c0527e71c0537e72c0547e73c0557e74c0567e75c0577e76c0587e77c0597e78c05a7e79c05b7e7ac05c7e7bc05d7e7cc05e7e7dc05f7e7ec0607e7fc0617e80c0627e81c0637e82d7eb7e83c0647e84c0657e85c0667e86c0677e87c0687e88c0697e89c06a7e8ac06b7e8bc06c7e8cc06d7e8dc06e7e8ec06f7e8fc0707e90c0717e91c0727e92c0737e93c0747e94c0757e95c0767e96c0777e97c0787e98c0797e99c07a7e9ac07b7e9bf4ee7e9cc07c7e9dc07d7e9ec07e7e9fe6f97ea0bec07ea1e6fa7ea2baec7ea3e6fb7ea4cfcb7ea5e6fc7ea6d4bc7ea7bcb67ea8e6fd7ea9e6fe7eaabccd7eabc8d27eacceb37eade7a17eaec0807eafb4bf7eb0e7a27eb1c9b47eb2b8d97eb3c4c97eb4c0817eb5d7dd7eb6c2da7eb7b7d77eb8d6bd7eb9cec67ebab7c47ebbc0827ebcc0837ebdc5a67ebee7a37ebfcfdf7ec0e7a47ec1e7a57ec2e7a67ec3c1b77ec4d7e97ec5c9f07ec6cfb87ec7d6af7ec8d6d57ec9e7a77ecab0ed7ecbe7a87ecce7a97ecdc9dc7eced2ef7ecfbead7ed0e7aa7ed1b0f37ed2c8de7ed3bde17ed4e7ab7ed5c8c67ed6c0847ed7e7ac7ed8bbe67ed9b8f87edad1a47edbe7ad7edcc2e77eddbef87edebdca7edfcdb37ee0e7ae7ee1e7af7ee2beee7ee3d0e57ee4c0857ee5cbe77ee6ccd07ee7bccc7ee8e7b07ee9bca87eead0f77eebe7b17eecc0867eedd0f87eeee7b27eefe7b37ef0b4c27ef1e7b47ef2e7b57ef3c9fe7ef4ceac7ef5c3e07ef6e7b77ef7b1c17ef8b3f17ef9c0877efae7b87efbe7b97efcd7db7efdd5c07efee7ba7effc2cc7f00d7ba7f01e7bb7f02e7bc7f03e7bd7f04bcea7f05c3e57f06c0c27f07e7be7f08e7bf7f09bca97f0ac0887f0be7c07f0ce7c17f0de7b67f0eb6d07f0fe7c27f10c0897f11e7c37f12e7c47f13bbba7f14b5de7f15c2c67f16b1e07f17e7c57f18d4b57f19e7c67f1ab8bf7f1be7c87f1ce7c77f1db7ec7f1ec08a7f1fe7c97f20b2f87f21e7ca7f22e7cb7f23e7cc7f24e7cd7f25e7ce7f26e7cf7f27e7d07f28d3a77f29cbf57f2ae7d17f2be7d27f2ce7d37f2de7d47f2ec9c97f2fe7d57f30e7d67f31e7d77f32e7d87f33e7d97f34bdc97f35e7da7f36f3be7f37c08b7f38b8d77f39c08c7f3ac8b17f3bc08d7f3cc08e7f3dc08f7f3ec0907f3fc0917f40c0927f41c0937f42f3bf7f43c0947f44f3c07f45f3c17f46c0957f47c0967f48c0977f49c0987f4ac0997f4bc09a7f4cc09b7f4dc09c7f4ec09d7f4fc09e7f50b9de7f51cdf87f52c09f7f53c0a07f54d8e87f55bab17f56c1407f57c2de7f58eeb77f59c1417f5ab7a37f5bc1427f5cc1437f5dc1447f5ec1457f5feeb97f60c1467f61eeb87f62b0d57f63c1477f64c1487f65c1497f66c14a7f67c14b7f68eebb7f69d5d67f6ad7ef7f6bc14c7f6cc14d7f6dc14e7f6ed6c37f6fc14f7f70c1507f71eebd7f72caf07f73c1517f74eebc7f75c1527f76c1537f77c1547f78c1557f79eebe7f7ac1567f7bc1577f7cc1587f7dc1597f7eeec07f7fc15a7f80c15b7f81eebf7f82c15c7f83c15d7f84c15e7f85c15f7f86c1607f87c1617f88c1627f89c1637f8ad1f27f8bc1647f8cc7bc7f8dc1657f8ec3c07f8fc1667f90c1677f91c1687f92c1697f93c16a7f94b8e17f95c16b7f96c16c7f97c16d7f98c16e7f99c16f7f9ac1e77f9bc1707f9cc1717f9df4c67f9ed0df7f9ff4c77fa0c1727fa1cfdb7fa2c1737fa3c1747fa4c8ba7fa5c1757fa6c1767fa7f4c87fa8c1777fa9c1787faac1797fabc17a7facc17b7fadc17c7faec17d7faff4c97fb0f4ca7fb1c17e7fb2f4cb7fb3c1807fb4c1817fb5c1827fb6c1837fb7c1847fb8d9fa7fb9b8fe7fbac1857fbbc1867fbce5f17fbdd3f07fbec1877fbff4e07fc0c1887fc1cecc7fc2c1897fc3c18a7fc4c18b7fc5b3e17fc6c18c7fc7c18d7fc8c18e7fc9c18f7fcaf1b47fcbc1907fccd2ee7fcdc1917fcef4e17fcfc1927fd0c1937fd1c1947fd2c1957fd3c1967fd4cfe87fd5f4e27fd6c1977fd7c1987fd8c7cc7fd9c1997fdac19a7fdbc19b7fdcc19c7fddc19d7fdec19e7fdfb5d47fe0b4e47fe1f4e47fe2c19f7fe3c1a07fe4c2407fe5f4e37fe6f4e57fe7c2417fe8c2427fe9f4e67feac2437febc2447fecc2457fedc2467feef4e77fefc2477ff0bab27ff1b0bf7ff2c2487ff3f4e87ff4c2497ff5c24a7ff6c24b7ff7c24c7ff8c24d7ff9c24e7ffac24f7ffbb7ad7ffcd2ed7ffdc2507ffec2517fffc2528000d2ab8001c0cf8002c2538003bfbc8004eba38005d5df8006eac88007c2548008c2558009c256800ac257800bf1f3800cb6f8800dcba3800ec258800fc2598010c4cd8011c25a8012f1e78013c25b8014f1e88015b8fb8016f1e98017bac48018d4c58019b0d2801ac25c801bc25d801cf1ea801dc25e801ec25f801fc2608020f1eb8021c2618022f1ec8023c2628024c2638025f1ed8026f1ee8027f1ef8028f1f18029f1f0802ac5d5802bc264802cc265802dc266802ec267802fc2688030c2698031f1f28032c26a8033b6fa8034c26b8035f1f48036d2ae8037dec78038cbca8039c26c803ac26d803bb3dc803cc26e803db5a2803ec26f803fb9a28040c2708041c2718042c4f48043f1f58044c2728045c2738046f1f68047c2748048c2758049c276804ac1c4804bc1fb804cd6b0804df1f7804ec277804fc2788050c2798051c27a8052f1f88053c27b8054c1aa8055c27c8056c27d8057c27e8058c6b88059c280805abedb805bc281805cc282805dc283805ec284805fc2858060c2868061c2878062c2888063c2898064c28a8065c28b8066c28c8067c28d8068c28e8069f1f9806ab4cf806bc28f806cc290806dc291806ec292806fc2938070c2948071f1fa8072c2958073c2968074c2978075c2988076c2998077c29a8078c29b8079c29c807ac29d807bc29e807cc29f807dc2a0807ec340807fedb28080edb18081c3418082c3428083cbe08084d2de8085c3438086cbc18087d5d88088c3448089c8e2808ac345808bc0df808cbca1808dc346808ec347808fc3488090c3498091c34a8092c34b8093ebc18094c34c8095c34d8096d0a48097c34e8098d6e28099c34f809ab6c7809bb8d8809cebc0809db8ce809ec350809febbf80a0b3a680a1b9c980a2d6ab80a3c35180a4b7f480a5b7ca80a6c35280a7c35380a8c35480a9bce780aab7be80abebc680acc35580adebc780aeb0b980afbfcf80b0c35680b1ebc580b2d3fd80b3c35780b4ebc880b5c35880b6c35980b7ebc980b8c35a80b9c35b80bab7ce80bbc35c80bcebc280bdebc480bec9f680bfd6d780c0d5cd80c1d0b280c2ebcf80c3ceb880c4ebd080c5c35d80c6b5a880c7c35e80c8c35f80c9c36080cac36180cbc36280ccb1b380cdebd280cecca580cfc36380d0c36480d1c36580d2c36680d3c36780d4c36880d5c36980d6c5d680d7ebd380d8c36a80d9ebd180dac5df80dbebce80dccaa480ddebd580deb0fb80dfc36b80e0c36c80e1bafa80e2c36d80e3c36e80e4d8b780e5f1e380e6c36f80e7ebca80e8ebcb80e9ebcc80eaebcd80ebebd680ece6c080edebd980eec37080efbfe880f0d2c880f1ebd780f2ebdc80f3b8ec80f4ebd880f5c37180f6bdba80f7c37280f8d0d880f9c37380fab0b780fbc37480fcebdd80fdc4dc80fec37580ffc3768100c3778101c3788102d6ac8103c3798104c37a8105c37b8106b4e08107c37c8108c37d8109c2f6810abcb9810bc37e810cc380810debda810eebdb810fd4e08110c6ea8111c4d48112ebdf8113c5a78114d9f58115c3818116b2b18117c3828118ebe48119c383811abdc5811bc384811cc385811dc386811eebe2811fc3878120c3888121c3898122c38a8123c38b8124c38c8125c38d8126c38e8127c38f8128c3908129c391812ac392812bc393812cebe3812dc394812ec395812fb8ac8130c3968131cdd18132ebe58133c3978134c3988135c3998136ebe18137c39a8138c1b38139c39b813ac39c813bc39d813cc39e813dc39f813ec6a2813fc3a08140c4408141c4418142c4428143c4438144c4448145c4458146ccf38147c4468148ebe68149c447814ac0b0814bd2b8814cebe7814dc448814ec449814fc44a8150b8af8151b8ad8152c44b8153ebe88154c7bb8155cdf38156c44c8157c44d8158c44e8159ebea815aebeb815bc44f815cc450815dc451815ec452815fc4538160ebed8161c4548162c4558163c4568164c4578165d0c88166c4588167ebf28168c4598169ebee816ac45a816bc45b816cc45c816debf1816ec8f9816fc45d8170d1fc8171ebec8172c45e8173c45f8174ebe98175c4608176c4618177c4628178c4638179b8b9817acfd9817bc4e5817cebef817debf0817eccda817fcdc88180b0f28181c4648182ebf68183c4658184c4668185c4678186c4688187c4698188ebf58189c46a818ab2b2818bc46b818cc46c818dc46d818ec46e818fb8e08190c46f8191ebf78192c4708193c4718194c4728195c4738196c4748197c4758198b1ec8199c476819ac477819bccc5819cc4a4819dcfa5819ec478819fc47981a0c47a81a1c47b81a2c47c81a3ebf981a4c47d81a5c47e81a6eca281a7c48081a8c5f281a9c48181aaebfa81abc48281acc48381adc48481aec48581afc48681b0c48781b1c48881b2c48981b3c9c581b4c48a81b5c48b81b6c48c81b7c48d81b8c48e81b9c48f81bae2df81bbebfe81bcc49081bdc49181bec49281bfc49381c0cdce81c1eca181c2b1db81c3d3b781c4c49481c5c49581c6d2dc81c7c49681c8c49781c9c49881caebfd81cbc49981ccebfb81cdc49a81cec49b81cfc49c81d0c49d81d1c49e81d2c49f81d3c4a081d4c54081d5c54181d6c54281d7c54381d8c54481d9c54581dac54681dbc54781dcc54881ddc54981dec54a81dfc54b81e0c54c81e1c54d81e2c54e81e3b3bc81e4c54f81e5c55081e6c55181e7eab081e8c55281e9c55381ead7d481ebc55481ecf4ab81edb3f481eec55581efc55681f0c55781f1c55881f2c55981f3d6c181f4d6c281f5c55a81f6c55b81f7c55c81f8c55d81f9c55e81fac55f81fbd5e981fcbeca81fdc56081fef4a781ffc5618200d2a88201f4a88202f4a98203c5628204f4aa8205becb8206d3df8207c5638208c5648209c565820ac566820bc567820cc9e0820dc9e1820ec568820fc5698210f3c28211c56a8212cae68213c56b8214ccf28215c56c8216c56d8217c56e8218c56f8219c570821ac571821be2b6821ccbb4821dc572821ecee8821fd6db8220c5738221f4ad8222f4ae8223f4af8224c5748225c5758226c5768227c5778228f4b28229c578822ababd822bf4b3822cb0e3822df4b0822ec579822ff4b18230bda28231b2d58232c57a8233f4b68234f4b78235b6e68236b2b08237cfcf8238f4b48239b4ac823ac57b823bf4b5823cc57c823dc57d823ef4b8823fc57e8240c5808241c5818242c5828243c5838244f4b98245c5848246c5858247cda78248c5868249f4ba824ac587824bf4bb824cc588824dc589824ec58a824ff4bc8250c58b8251c58c8252c58d8253c58e8254c58f8255c5908256c5918257c5928258cbd28259c593825af4bd825bc594825cc595825dc596825ec597825ff4be8260c5988261c5998262c59a8263c59b8264c59c8265c59d8266c59e8267c59f8268f4bf8269c5a0826ac640826bc641826cc642826dc643826ef4de826fc1bc8270bce88271c6448272c9ab8273d1de8274e5f58275c6458276c6468277c6478278c6488279dcb3827ad2d5827bc649827cc64a827ddcb4827eb0ac827fdcb58280c64b8281c64c8282bdda8283c64d8284dcb98285c64e8286c64f8287c6508288d8c28289c651828adcb7828bd3f3828cc652828dc9d6828edcba828fdcb68290c6538291dcbb8292c3a28293c6548294c6558295c6568296c6578297dcbc8298dcc58299dcbd829ac658829bc659829ccedf829dd6a5829ec65a829fdccf82a0c65b82a1dccd82a2c65c82a3c65d82a4dcd282a5bde682a6c2ab82a7c65e82a8dcb882a9dccb82aadcce82abdcbe82acb7d282adb0c582aedcc782afd0be82b0dcc182b1bba882b2c65f82b3b7bc82b4dccc82b5c66082b6c66182b7dcc682b8dcbf82b9c7db82bac66282bbc66382bcc66482bdd1bf82bedcc082bfc66582c0c66682c1dcca82c2c66782c3c66882c4dcd082c5c66982c6c66a82c7cead82c8dcc282c9c66b82cadcc382cbdcc882ccdcc982cdb2d482cedcd182cfcbd582d0c66c82d1d4b782d2dcdb82d3dcdf82d4cca682d5dce682d6c66d82d7c3e782d8dcdc82d9c66e82dac66f82dbbfc182dcdcd982ddc67082deb0fa82dfb9b682e0dce582e1dcd382e2c67182e3dcc482e4dcd682e5c8f482e6bfe082e7c67282e8c67382e9c67482eac67582ebc9bb82ecc67682edc67782eec67882efb1bd82f0c67982f1d3a282f2c67a82f3c67b82f4dcda82f5c67c82f6c67d82f7dcd582f8c67e82f9c6bb82fac68082fbdcde82fcc68182fdc68282fec68382ffc6848300c6858301d7c28302c3af8303b7b68304c7d18305c3a98306dce28307dcd88308dceb8309dcd4830ac686830bc687830cdcdd830dc688830ebea5830fdcd78310c6898311dce08312c68a8313c68b8314dce38315dce48316c68c8317dcf88318c68d8319c68e831adce1831bdda2831cdce7831dc68f831ec690831fc6918320c6928321c6938322c6948323c6958324c6968325c6978326c6988327bceb8328b4c48329c699832ac69a832bc3a3832cb2e7832ddcfa832ec69b832fdcf28330c69c8331dcef8332c69d8333dcfc8334dcee8335d2f08336b2e88337c69e8338c8d78339c8e3833adcfb833bc69f833cdced833dc6a0833ec740833fc7418340dcf78341c7428342c7438343dcf58344c7448345c7458346bea38347dcf48348c7468349b2dd834ac747834bc748834cc749834dc74a834ec74b834fdcf38350bcf68351dce88352bbc48353c74c8354c0f38355c74d8356c74e8357c74f8358c7508359c751835abcd4835bdce9835cdcea835dc752835edcf1835fdcf68360dcf98361b5b48362c7538363c8d98364bbe78365dcfe8366dcfd8367d3ab8368dda18369dda3836adda5836bd2f1836cdda4836ddda6836edda7836fd2a98370c7548371c7558372c7568373c7578374c7588375c7598376c75a8377bac98378dda98379c75b837ac75c837bddb6837cddb1837dddb4837ec75d837fc75e8380c75f8381c7608382c7618383c7628384c7638385ddb08386c6ce8387c7648388c7658389c0f2838ac766838bc767838cc768838dc769838ec9af838fc76a8390c76b8391c76c8392dcec8393ddae8394c76d8395c76e8396c76f8397c7708398ddb78399c771839ac772839bdcf0839cddaf839dc773839eddb8839fc77483a0ddac83a1c77583a2c77683a3c77783a4c77883a5c77983a6c77a83a7c77b83a8ddb983a9ddb383aaddad83abc4aa83acc77c83adc77d83aec77e83afc78083b0dda883b1c0b383b2c1ab83b3ddaa83b4ddab83b5c78183b6ddb283b7bbf183b8ddb583b9d3a883baddba83bbc78283bcddbb83bdc3a783bec78383bfc78483c0ddd283c1ddbc83c2c78583c3c78683c4c78783c5ddd183c6c78883c7b9bd83c8c78983c9c78a83cabed583cbc78b83ccbefa83cdc78c83cec78d83cfbaca83d0c78e83d1c78f83d2c79083d3c79183d4ddca83d5c79283d6ddc583d7c79383d8ddbf83d9c79483dac79583dbc79683dcb2cb83ddddc383dec79783dfddcb83e0b2a483e1ddd583e2c79883e3c79983e4c79a83e5ddbe83e6c79b83e7c79c83e8c79d83e9c6d083eaddd083ebc79e83ecc79f83edc7a083eec84083efc84183f0ddd483f1c1e283f2b7c683f3c84283f4c84383f5c84483f6c84583f7c84683f8ddce83f9ddcf83fac84783fbc84883fcc84983fdddc483fec84a83ffc84b8400c84c8401ddbd8402c84d8403ddcd8404ccd18405c84e8406ddc98407c84f8408c8508409c851840ac852840bddc2840cc3c8840dc6bc840eceae840fddcc8410c8538411ddc88412c8548413c8558414c8568415c8578416c8588417c8598418ddc18419c85a841ac85b841bc85c841cddc6841dc2dc841ec85d841fc85e8420c85f8421c8608422c8618423c8628424d3a98425d3aa8426ddd38427cff48428c8f88429c863842ac864842bc865842cc866842dc867842ec868842fc8698430c86a8431dde68432c86b8433c86c8434c86d8435c86e8436c86f8437c8708438ddc78439c871843ac872843bc873843cdde0843dc2e4843ec874843fc8758440c8768441c8778442c8788443c8798444c87a8445c87b8446dde18447c87c8448c87d8449c87e844ac880844bc881844cc882844dc883844ec884844fc8858450c8868451ddd78452c8878453c8888454c8898455c88a8456c88b8457d6f88458c88c8459ddd9845addd8845bb8f0845cddd6845dc88d845ec88e845fc88f8460c8908461c6cf8462c8918463b6ad8464c8928465c8938466c8948467c8958468c8968469dde2846ac897846bbaf9846cd4e1846ddde7846ec898846fc8998470c89a8471b4d08472c89b8473ddda8474c89c8475bffb8476dde38477c89d8478dddf8479c89e847adddd847bc89f847cc8a0847dc940847ec941847fc9428480c9438481c9448482b5d98483c9458484c9468485c9478486c9488487dddb8488dddc8489ddde848ac949848bbdaf848cdde4848dc94a848edde5848fc94b8490c94c8491c94d8492c94e8493c94f8494c9508495c9518496c9528497ddf58498c9538499c3c9849ac954849bc955849ccbe2849dc956849ec957849fc95884a0c95984a1ddf284a2c95a84a3c95b84a4c95c84a5c95d84a6c95e84a7c95f84a8c96084a9c96184aac96284abc96384acc96484adc96584aec96684afd8e184b0c96784b1c96884b2c6d184b3c96984b4ddf484b5c96a84b6c96b84b7c96c84b8d5f484b9ddf384baddf084bbc96d84bcc96e84bdddec84bec96f84bfddef84c0c97084c1dde884c2c97184c3c97284c4d0ee84c5c97384c6c97484c7c97584c8c97684c9c8d884caddee84cbc97784ccc97884cddde984cec97984cfc97a84d0ddea84d1cbf284d2c97b84d3dded84d4c97c84d5c97d84d6b1cd84d7c97e84d8c98084d9c98184dac98284dbc98384dcc98484ddc0b684dec98584dfbcbb84e0ddf184e1c98684e2c98784e3ddf784e4c98884e5ddf684e6ddeb84e7c98984e8c98a84e9c98b84eac98c84ebc98d84ecc5ee84edc98e84eec98f84efc99084f0ddfb84f1c99184f2c99284f3c99384f4c99484f5c99584f6c99684f7c99784f8c99884f9c99984fac99a84fbc99b84fcdea484fdc99c84fec99d84ffdea38500c99e8501c99f8502c9a08503ca408504ca418505ca428506ca438507ca448508ca458509ca46850aca47850bca48850cddf8850dca49850eca4a850fca4b8510ca4c8511c3ef8512ca4d8513c2fb8514ca4e8515ca4f8516ca508517d5e18518ca518519ca52851aceb5851bca53851cca54851dca55851eca56851fddfd8520ca578521b2cc8522ca588523ca598524ca5a8525ca5b8526ca5c8527ca5d8528ca5e8529ca5f852aca60852bc4e8852ccadf852dca61852eca62852fca638530ca648531ca658532ca668533ca678534ca688535ca698536ca6a8537c7be8538ddfa8539ddfc853addfe853bdea2853cb0aa853db1ce853eca6b853fca6c8540ca6d8541ca6e8542ca6f8543deac8544ca708545ca718546ca728547ca738548dea68549bdb6854ac8ef854bca74854cca75854dca76854eca77854fca788550ca798551ca7a8552ca7b8553ca7c8554ca7d8555ca7e8556dea18557ca808558ca818559dea5855aca82855bca83855cca84855dca85855edea9855fca868560ca878561ca888562ca898563ca8a8564dea88565ca8b8566ca8c8567ca8d8568dea78569ca8e856aca8f856bca90856cca91856dca92856eca93856fca948570ca958571ca968572dead8573ca978574d4cc8575ca988576ca998577ca9a8578ca9b8579deb3857adeaa857bdeae857cca9c857dca9d857ec0d9857fca9e8580ca9f8581caa08582cb408583cb418584b1a18585deb68586cb428587deb18588cb438589cb44858acb45858bcb46858ccb47858dcb48858ecb49858fdeb28590cb4a8591cb4b8592cb4c8593cb4d8594cb4e8595cb4f8596cb508597cb518598cb528599cb53859acb54859bd1a6859cdeb5859dcb55859ecb56859fcb5785a0cb5885a1cb5985a2cb5a85a3cb5b85a4deaf85a5cb5c85a6cb5d85a7cb5e85a8deb085a9cb5f85aad0bd85abcb6085accb6185adcb6285aedeb485afcaed85b0deb985b1cb6385b2cb6485b3cb6585b4cb6685b5cb6785b6cb6885b7deb885b8cb6985b9deb785bacb6a85bbcb6b85bccb6c85bdcb6d85becb6e85bfcb6f85c0cb7085c1debb85c2cb7185c3cb7285c4cb7385c5cb7485c6cb7585c7cb7685c8cb7785c9bde585cacb7885cbcb7985cccb7a85cdcb7b85cecb7c85cfb2d885d0c3ea85d1cb7d85d2cb7e85d3deba85d4cb8085d5c5ba85d6cb8185d7cb8285d8cb8385d9cb8485dacb8585dbcb8685dcdebc85ddcb8785decb8885dfcb8985e0cb8a85e1cb8b85e2cb8c85e3cb8d85e4ccd985e5cb8e85e6cb8f85e7cb9085e8cb9185e9b7aa85eacb9285ebcb9385eccb9485edcb9585eecb9685efcb9785f0cb9885f1cb9985f2cb9a85f3cb9b85f4cb9c85f5cb9d85f6cb9e85f7cb9f85f8cba085f9cc4085facc4185fbd4e585fccc4285fdcc4385fecc4485ffdebd8600cc458601cc468602cc478603cc488604cc498605debf8606cc4a8607cc4b8608cc4c8609cc4d860acc4e860bcc4f860ccc50860dcc51860ecc52860fcc538610cc548611c4a28612cc558613cc568614cc578615cc588616dec18617cc598618cc5a8619cc5b861acc5c861bcc5d861ccc5e861dcc5f861ecc60861fcc618620cc628621cc638622cc648623cc658624cc668625cc678626cc688627debe8628cc698629dec0862acc6a862bcc6b862ccc6c862dcc6d862ecc6e862fcc6f8630cc708631cc718632cc728633cc738634cc748635cc758636cc768637cc778638d5ba8639cc78863acc79863bcc7a863cdec2863dcc7b863ecc7c863fcc7d8640cc7e8641cc808642cc818643cc828644cc838645cc848646cc858647cc868648cc878649cc88864acc89864bcc8a864ccc8b864df2ae864ebba2864fc2b28650c5b08651c2c78652cc8c8653cc8d8654f2af8655cc8e8656cc8f8657cc908658cc918659cc92865ad0e9865bcc93865ccc94865dcc95865ed3dd865fcc968660cc978661cc988662ebbd8663cc998664cc9a8665cc9b8666cc9c8667cc9d8668cc9e8669cc9f866acca0866bb3e6866cf2b0866dcd40866ef2b1866fcd418670cd428671caad8672cd438673cd448674cd458675cd468676cd478677cd488678cd498679bae7867af2b3867bf2b5867cf2b4867dcbe4867ecfba867ff2b28680cab48681d2cf8682c2ec8683cd4a8684cd4b8685cd4c8686cd4d8687cd4e8688cd4f8689cd50868acec3868bf2b8868cb0f6868df2b7868ecd51868fcd528690cd538691cd548692cd558693f2be8694cd568695b2cf8696cd578697cd588698cd598699cd5a869acd5b869bcd5c869cd1c1869df2ba869ecd5d869fcd5e86a0cd5f86a1cd6086a2cd6186a3f2bc86a4d4e986a5cd6286a6cd6386a7f2bb86a8f2b686a9f2bf86aaf2bd86abcd6486acf2b986adcd6586aecd6686aff2c786b0f2c486b1f2c686b2cd6786b3cd6886b4f2ca86b5f2c286b6f2c086b7cd6986b8cd6a86b9cd6b86baf2c586bbcd6c86bccd6d86bdcd6e86becd6f86bfcd7086c0d6fb86c1cd7186c2cd7286c3cd7386c4f2c186c5cd7486c6c7f986c7c9df86c8cd7586c9f2c886cab9c686cbb5b086cccd7686cdcd7786cef2c386cff2c986d0f2d086d1f2d686d2cd7886d3cd7986d4bbd786d5cd7a86d6cd7b86d7cd7c86d8f2d586d9cddc86dacd7d86dbd6eb86dccd7e86ddcd8086def2d286dff2d486e0cd8186e1cd8286e2cd8386e3cd8486e4b8f286e5cd8586e6cd8686e7cd8786e8cd8886e9f2cb86eacd8986ebcd8a86eccd8b86edf2ce86eec2f986efcd8c86f0d5dd86f1f2cc86f2f2cd86f3f2cf86f4f2d386f5cd8d86f6cd8e86f7cd8f86f8f2d986f9d3bc86facd9086fbcd9186fccd9286fdcd9386feb6ea86ffcd948700caf18701cd958702b7e48703f2d78704cd968705cd978706cd988707f2d88708f2da8709f2dd870af2db870bcd99870ccd9a870df2dc870ecd9b870fcd9c8710cd9d8711cd9e8712d1d18713f2d18714cd9f8715cdc98716cda08717cecf8718d6a98719ce40871af2e3871bce41871cc3db871dce42871ef2e0871fce438720ce448721c0af8722f2ec8723f2de8724ce458725f2e18726ce468727ce478728ce488729f2e8872ace49872bce4a872cce4b872dce4c872ef2e2872fce4d8730ce4e8731f2e78732ce4f8733ce508734f2e68735ce518736ce528737f2e98738ce538739ce54873ace55873bf2df873cce56873dce57873ef2e4873ff2ea8740ce588741ce598742ce5a8743ce5b8744ce5c8745ce5d8746ce5e8747d3ac8748f2e58749b2f5874ace5f874bce60874cf2f2874dce61874ed0ab874fce628750ce638751ce648752ce658753f2f58754ce668755ce678756ce688757bbc88758ce698759f2f9875ace6a875bce6b875cce6c875dce6d875ece6e875fce6f8760f2f08761ce708762ce718763f2f68764f2f88765f2fa8766ce728767ce738768ce748769ce75876ace76876bce77876cce78876dce79876ef2f3876fce7a8770f2f18771ce7b8772ce7c8773ce7d8774bafb8775ce7e8776b5fb8777ce808778ce818779ce82877ace83877bf2ef877cf2f7877df2ed877ef2ee877fce848780ce858781ce868782f2eb8783f3a68784ce878785f3a38786ce888787ce898788f3a28789ce8a878ace8b878bf2f4878cce8c878dc8da878ece8d878fce8e8790ce8f8791ce908792ce918793f2fb8794ce928795ce938796ce948797f3a58798ce958799ce96879ace97879bce98879cce99879dce9a879ece9b879fc3f887a0ce9c87a1ce9d87a2ce9e87a3ce9f87a4cea087a5cf4087a6cf4187a7cf4287a8f2fd87a9cf4387aacf4487abf3a787acf3a987adf3a487aecf4587aff2fc87b0cf4687b1cf4787b2cf4887b3f3ab87b4cf4987b5f3aa87b6cf4a87b7cf4b87b8cf4c87b9cf4d87bac2dd87bbcf4e87bccf4f87bdf3ae87becf5087bfcf5187c0f3b087c1cf5287c2cf5387c3cf5487c4cf5587c5cf5687c6f3a187c7cf5787c8cf5887c9cf5987caf3b187cbf3ac87cccf5a87cdcf5b87cecf5c87cfcf5d87d0cf5e87d1f3af87d2f2fe87d3f3ad87d4cf5f87d5cf6087d6cf6187d7cf6287d8cf6387d9cf6487dacf6587dbf3b287dccf6687ddcf6787decf6887dfcf6987e0f3b487e1cf6a87e2cf6b87e3cf6c87e4cf6d87e5f3a887e6cf6e87e7cf6f87e8cf7087e9cf7187eaf3b387ebcf7287eccf7387edcf7487eef3b587efcf7587f0cf7687f1cf7787f2cf7887f3cf7987f4cf7a87f5cf7b87f6cf7c87f7cf7d87f8cf7e87f9d0b787facf8087fbcf8187fccf8287fdcf8387fef3b887ffcf848800cf858801cf868802cf878803d9f98804cf888805cf898806cf8a8807cf8b8808cf8c8809cf8d880af3b9880bcf8e880ccf8f880dcf90880ecf91880fcf928810cf938811cf948812cf958813f3b78814cf968815c8e48816f3b68817cf978818cf988819cf99881acf9a881bf3ba881ccf9b881dcf9c881ecf9d881fcf9e8820cf9f8821f3bb8822b4c08823cfa08824d0408825d0418826d0428827d0438828d0448829d045882ad046882bd047882cd048882dd049882ed04a882fd04b8830d04c8831d04d8832eec38833d04e8834d04f8835d0508836d0518837d0528838d0538839f3bc883ad054883bd055883cf3bd883dd056883ed057883fd0588840d1aa8841d0598842d05a8843d05b8844f4ac8845d0c68846d05c8847d05d8848d05e8849d05f884ad060884bd061884cd0d0884dd1dc884ed062884fd0638850d0648851d0658852d0668853d0678854cfce8855d0688856d0698857bdd68858d06a8859d1c3885ad06b885bd06c885cd06d885dd06e885ed06f885fd0708860d0718861bae28862e1e98863d2c28864f1c28865b2b98866d0728867d0738868b1ed8869f1c3886ad074886bc9c0886cb3c4886dd075886ed9f2886fd0768870cba58871d0778872f1c48873d0788874d0798875d07a8876d07b8877d6d48878d07c8879d07d887ad07e887bd080887cd081887df1c5887ef4c0887ff1c68880d0828881d4ac8882f1c78883d0838884b0c08885f4c18886d0848887d0858888f4c28889d086888ad087888bb4fc888cd088888dc5db888ed089888fd08a8890d08b8891d08c8892ccbb8893d08d8894d08e8895d08f8896d0e48897d0908898d0918899d092889ad093889bd094889ccde0889dd095889ed096889fd09788a0d09888a1d09988a2f1c888a3d09a88a4d9f388a5d09b88a6d09c88a7d09d88a8d09e88a9d09f88aad0a088abb1bb88acd14088adcfae88aed14188afd14288b0d14388b1b8a488b2d14488b3d14588b4d14688b5d14788b6d14888b7f1ca88b8d14988b9d14a88bad14b88bbd14c88bcf1cb88bdd14d88bed14e88bfd14f88c0d15088c1b2c388c2c1d188c3d15188c4d15288c5d7b088c6f1c988c7d15388c8d15488c9f1cc88cad15588cbd15688ccd15788cdd15888cef1ce88cfd15988d0d15a88d1d15b88d2d9f688d3d15c88d4d2e188d5d4a388d6d15d88d7d15e88d8f4c388d9c8b988dad15f88dbd16088dcd16188ddd16288ded16388dff4c488e0d16488e1d16588e2f1cd88e3f1cf88e4bfe388e5f1d088e6d16688e7d16788e8f1d488e9d16888ead16988ebd16a88ecd16b88edd16c88eed16d88efd16e88f0f1d688f1f1d188f2d16f88f3c9d188f4c5e188f5d17088f6d17188f7d17288f8c2e388f9b9fc88fad17388fbd17488fcf1d388fdd17588fef1d588ffd1768900d1778901d1788902b9d38903d1798904d17a8905d17b8906d17c8907d17d8908d17e8909d180890af1db890bd181890cd182890dd183890ed184890fd1858910bad68911d1868912b0fd8913f1d98914d1878915d1888916d1898917d18a8918d18b8919f1d8891af1d2891bf1da891cd18c891dd18d891ed18e891fd18f8920d1908921f1d78922d1918923d1928924d1938925c8ec8926d1948927d1958928d1968929d197892acdca892bf1dd892cd198892dd199892ed19a892fd19b8930e5bd8931d19c8932d19d8933d19e8934f1dc8935d19f8936f1de8937d1a08938d2408939d241893ad242893bd243893cd244893dd245893ed246893fd2478940d2488941f1df8942d2498943d24a8944cfe58945d24b8946d24c8947d24d8948d24e8949d24f894ad250894bd251894cd252894dd253894ed254894fd2558950d2568951d2578952d2588953d2598954d25a8955d25b8956d25c8957d25d8958d25e8959d25f895ad260895bd261895cd262895dd263895ef4c5895fbdf38960d2648961d2658962d2668963d2678964d2688965d2698966f1e08967d26a8968d26b8969d26c896ad26d896bd26e896cd26f896dd270896ed271896fd2728970d2738971d2748972d2758973d2768974d2778975d2788976d2798977d27a8978d27b8979d27c897ad27d897bf1e1897cd27e897dd280897ed281897fcef78980d2828981d2aa8982d2838983f1fb8984d2848985d2858986b8b28987d2868988d2878989d288898ad289898bd28a898cd28b898dd28c898ed28d898fd28e8990d28f8991d2908992d2918993d2928994d2938995d2948996d2958997d2968998d2978999d298899ad299899bd29a899cd29b899dd29c899ed29d899fd29e89a0d29f89a1d2a089a2d34089a3d34189a4d34289a5d34389a6d34489a7d34589a8d34689a9d34789aad34889abd34989acd34a89add34b89aed34c89afd34d89b0d34e89b1d34f89b2d35089b3d35189b4d35289b5d35389b6d35489b7d35589b8d35689b9d35789bad35889bbd35989bcd35a89bdd35b89bed35c89bfd35d89c0d35e89c1bcfb89c2b9db89c3d35f89c4b9e689c5c3d989c6cad389c7eae889c8c0c089c9bef589caeae989cbeaea89cceaeb89cdd36089ceeaec89cfeaed89d0eaee89d1eaef89d2bdc789d3d36189d4d36289d5d36389d6f5fb89d7d36489d8d36589d9d36689daf5fd89dbd36789dcf5fe89ddd36889def5fc89dfd36989e0d36a89e1d36b89e2d36c89e3bde289e4d36d89e5f6a189e6b4a589e7d36e89e8d36f89e9d37089ead37189ebf6a289ecd37289edd37389eed37489eff6a389f0d37589f1d37689f2d37789f3ecb289f4d37889f5d37989f6d37a89f7d37b89f8d37c89f9d37d89fad37e89fbd38089fcd38189fdd38289fed38389ffd3848a00d1d48a01d3858a02d3868a03d3878a04d3888a05d3898a06d38a8a07d9ea8a08d38b8a09d38c8a0ad38d8a0bd38e8a0cd38f8a0dd3908a0ed3918a0fd3928a10d3938a11d3948a12d3958a13d3968a14d3978a15d3988a16d3998a17d39a8a18d39b8a19d39c8a1ad39d8a1bd39e8a1cd39f8a1dd3a08a1ed4408a1fd4418a20d4428a21d4438a22d4448a23d4458a24d4468a25d4478a26d4488a27d4498a28d44a8a29d44b8a2ad44c8a2bd44d8a2cd44e8a2dd44f8a2ed4508a2fd4518a30d4528a31d4538a32d4548a33d4558a34d4568a35d4578a36d4588a37d4598a38d45a8a39d45b8a3ad45c8a3bd45d8a3cd45e8a3dd45f8a3ef6a48a3fd4608a40d4618a41d4628a42d4638a43d4648a44d4658a45d4668a46d4678a47d4688a48eeba8a49d4698a4ad46a8a4bd46b8a4cd46c8a4dd46d8a4ed46e8a4fd46f8a50d4708a51d4718a52d4728a53d4738a54d4748a55d4758a56d4768a57d4778a58d4788a59d4798a5ad47a8a5bd47b8a5cd47c8a5dd47d8a5ed47e8a5fd4808a60d4818a61d4828a62d4838a63d4848a64d4858a65d4868a66d4878a67d4888a68d4898a69d48a8a6ad48b8a6bd48c8a6cd48d8a6dd48e8a6ed48f8a6fd4908a70d4918a71d4928a72d4938a73d4948a74d4958a75d4968a76d4978a77d4988a78d4998a79d5b28a7ad49a8a7bd49b8a7cd49c8a7dd49d8a7ed49e8a7fd49f8a80d4a08a81d5408a82d5418a83d5428a84d5438a85d5448a86d5458a87d5468a88d5478a89d3fe8a8accdc8a8bd5488a8cd5498a8dd54a8a8ed54b8a8fd54c8a90d54d8a91d54e8a92d54f8a93cac48a94d5508a95d5518a96d5528a97d5538a98d5548a99d5558a9ad5568a9bd5578a9cd5588a9dd5598a9ed55a8a9fd55b8aa0d55c8aa1d55d8aa2d55e8aa3d55f8aa4d5608aa5d5618aa6d5628aa7d5638aa8d5648aa9d5658aaad5668aabd5678aacd5688aadd5698aaed56a8aafd56b8ab0d56c8ab1d56d8ab2d56e8ab3d56f8ab4d5708ab5d5718ab6d5728ab7d5738ab8d5748ab9d5758abad5768abbd5778abcd5788abdd5798abed57a8abfd57b8ac0d57c8ac1d57d8ac2d57e8ac3d5808ac4d5818ac5d5828ac6d5838ac7d5848ac8d5858ac9d5868acad5878acbd5888accd5898acdd58a8aced58b8acfd58c8ad0d58d8ad1d58e8ad2d58f8ad3d5908ad4d5918ad5d5928ad6d5938ad7d5948ad8d5958ad9d5968adad5978adbd5988adcd5998addd59a8aded59b8adfd59c8ae0d59d8ae1d59e8ae2d59f8ae3d5a08ae4d6408ae5d6418ae6d6428ae7d6438ae8d6448ae9d6458aead6468aebd6478aecd6488aedd6498aeed64a8aefd64b8af0d64c8af1d64d8af2d64e8af3d64f8af4d6508af5d6518af6d6528af7d6538af8d6548af9d6558afad6568afbd6578afcd6588afdd6598afed65a8affd65b8b00d65c8b01d65d8b02d65e8b03d65f8b04d6608b05d6618b06d6628b07e5c08b08d6638b09d6648b0ad6658b0bd6668b0cd6678b0dd6688b0ed6698b0fd66a8b10d66b8b11d66c8b12d66d8b13d66e8b14d66f8b15d6708b16d6718b17d6728b18d6738b19d6748b1ad6758b1bd6768b1cd6778b1dd6788b1ed6798b1fd67a8b20d67b8b21d67c8b22d67d8b23d67e8b24d6808b25d6818b26f6a58b27d6828b28d6838b29d6848b2ad6858b2bd6868b2cd6878b2dd6888b2ed6898b2fd68a8b30d68b8b31d68c8b32d68d8b33d68e8b34d68f8b35d6908b36d6918b37d6928b38d6938b39d6948b3ad6958b3bd6968b3cd6978b3dd6988b3ed6998b3fd69a8b40d69b8b41d69c8b42d69d8b43d69e8b44d69f8b45d6a08b46d7408b47d7418b48d7428b49d7438b4ad7448b4bd7458b4cd7468b4dd7478b4ed7488b4fd7498b50d74a8b51d74b8b52d74c8b53d74d8b54d74e8b55d74f8b56d7508b57d7518b58d7528b59d7538b5ad7548b5bd7558b5cd7568b5dd7578b5ed7588b5fd7598b60d75a8b61d75b8b62d75c8b63d75d8b64d75e8b65d75f8b66beaf8b67d7608b68d7618b69d7628b6ad7638b6bd7648b6cc6a98b6dd7658b6ed7668b6fd7678b70d7688b71d7698b72d76a8b73d76b8b74d76c8b75d76d8b76d76e8b77d76f8b78d7708b79d7718b7ad7728b7bd7738b7cd7748b7dd7758b7ed7768b7fd7778b80d7788b81d7798b82d77a8b83d77b8b84d77c8b85d77d8b86d77e8b87d7808b88d7818b89d7828b8ad7838b8bd7848b8cd7858b8dd7868b8ed7878b8fd7888b90d7898b91d78a8b92d78b8b93d78c8b94d78d8b95d78e8b96d78f8b97d7908b98d7918b99d7928b9ad7938b9bd7948b9cd7958b9dd7968b9ed7978b9fd7988ba0daa58ba1bcc68ba2b6a98ba3b8bc8ba4c8cf8ba5bca58ba6daa68ba7daa78ba8ccd68ba9c8c38baadaa88babc6fd8bacd7998badd1b58baed2e98bafd1b68bb0bcc78bb1d79a8bb2bdb28bb3bbe48bb4daa98bb5daaa8bb6d1c88bb7daab8bb8d0ed8bb9b6ef8bbac2db8bbbd79b8bbccbcf8bbdb7ed8bbec9e88bbfb7c38bc0bef78bc1d6a48bc2daac8bc3daad8bc4c6c08bc5d7e78bc6cab68bc7d79c8bc8d5a98bc9cbdf8bcad5ef8bcbdaae8bccd6df8bcdb4ca8bcedab08bcfdaaf8bd0d79d8bd1d2eb8bd2dab18bd3dab28bd4dab38bd5cad48bd6dab48bd7caab8bd8dab58bd9dab68bdab3cf8bdbd6ef8bdcdab78bddbbb08bdeb5ae8bdfdab88be0dab98be1b9ee8be2d1af8be3d2e88be4daba8be5b8c38be6cfea8be7b2ef8be8dabb8be9dabc8bead79e8bebbdeb8beccedc8bedd3ef8beedabd8befcef38bf0dabe8bf1d3d58bf2bbe58bf3dabf8bf4cbb58bf5cbd08bf6dac08bf7c7eb8bf8d6ee8bf9dac18bfac5b58bfbb6c18bfcdac28bfdb7cc8bfebfce8bffdac38c00dac48c01cbad8c02dac58c03b5f78c04dac68c05c1c28c06d7bb8c07dac78c08ccb88c09d79f8c0ad2ea8c0bc4b18c0cdac88c0db5fd8c0ebbd18c0fdac98c10d0b38c11daca8c12dacb8c13cebd8c14dacc8c15dacd8c16dace8c17b2f78c18dad18c19dacf8c1ad1e88c1bdad08c1cc3d58c1ddad28c1ed7a08c1fdad38c20dad48c21dad58c22d0bb8c23d2a58c24b0f98c25dad68c26c7ab8c27dad78c28bdf78c29c3a18c2adad88c2bdad98c2cc3fd8c2dccb78c2edada8c2fdadb8c30c0be8c31c6d78c32dadc8c33dadd8c34c7b48c35dade8c36dadf8c37b9c88c38d8408c39d8418c3ad8428c3bd8438c3cd8448c3dd8458c3ed8468c3fd8478c40d8488c41bbed8c42d8498c43d84a8c44d84b8c45d84c8c46b6b98c47f4f88c48d84d8c49f4f98c4ad84e8c4bd84f8c4ccde38c4dd8508c4ed8518c4fd8528c50d8538c51d8548c52d8558c53d8568c54d8578c55f5b98c56d8588c57d8598c58d85a8c59d85b8c5aebe08c5bd85c8c5cd85d8c5dd85e8c5ed85f8c5fd8608c60d8618c61cff38c62bbbf8c63d8628c64d8638c65d8648c66d8658c67d8668c68d8678c69d8688c6abac08c6bd4a58c6cd8698c6dd86a8c6ed86b8c6fd86c8c70d86d8c71d86e8c72d86f8c73e1d98c74d8708c75d8718c76d8728c77d8738c78f5f48c79b1aa8c7ab2f28c7bd8748c7cd8758c7dd8768c7ed8778c7fd8788c80d8798c81d87a8c82f5f58c83d87b8c84d87c8c85f5f78c86d87d8c87d87e8c88d8808c89bad18c8af5f68c8bd8818c8cc3b28c8dd8828c8ed8838c8fd8848c90d8858c91d8868c92d8878c93d8888c94f5f98c95d8898c96d88a8c97d88b8c98f5f88c99d88c8c9ad88d8c9bd88e8c9cd88f8c9dd8908c9ed8918c9fd8928ca0d8938ca1d8948ca2d8958ca3d8968ca4d8978ca5d8988ca6d8998ca7d89a8ca8d89b8ca9d89c8caad89d8cabd89e8cacd89f8cadd8a08caed9408cafd9418cb0d9428cb1d9438cb2d9448cb3d9458cb4d9468cb5d9478cb6d9488cb7d9498cb8d94a8cb9d94b8cbad94c8cbbd94d8cbcd94e8cbdd94f8cbed9508cbfd9518cc0d9528cc1d9538cc2d9548cc3d9558cc4d9568cc5d9578cc6d9588cc7d9598cc8d95a8cc9d95b8ccad95c8ccbd95d8cccd95e8ccdd95f8cced9608ccfd9618cd0d9628cd1d9638cd2d9648cd3d9658cd4d9668cd5d9678cd6d9688cd7d9698cd8d96a8cd9d96b8cdad96c8cdbd96d8cdcd96e8cddd96f8cded9708cdfd9718ce0d9728ce1d9738ce2d9748ce3d9758ce4d9768ce5d9778ce6d9788ce7d9798ce8d97a8ce9d97b8cead97c8cebd97d8cecd97e8cedd9808ceed9818cefd9828cf0d9838cf1d9848cf2d9858cf3d9868cf4d9878cf5d9888cf6d9898cf7d98a8cf8d98b8cf9d98c8cfad98d8cfbd98e8cfcd98f8cfdd9908cfed9918cffd9928d00d9938d01d9948d02d9958d03d9968d04d9978d05d9988d06d9998d07d99a8d08d99b8d09d99c8d0ad99d8d0bd99e8d0cd99f8d0dd9a08d0eda408d0fda418d10da428d11da438d12da448d13da458d14da468d15da478d16da488d17da498d18da4a8d19da4b8d1ada4c8d1bda4d8d1cda4e8d1db1b48d1ed5ea8d1fb8ba8d20da4f8d21b9b18d22b2c68d23d4f08d24cfcd8d25b0dc8d26d5cb8d27bbf58d28d6ca8d29b7b78d2accb08d2bc6b68d2cb1e18d2db9ba8d2ed6fc8d2fb9e18d30b7a18d31bcfa8d32eada8d33eadb8d34ccf98d35b9f38d36eadc8d37b4fb8d38c3b38d39b7d18d3abad88d3beadd8d3cd4f48d3deade8d3ebcd68d3fbbdf8d40eadf8d41c1de8d42c2b88d43d4df8d44d7ca8d45eae08d46eae18d47eae48d48eae28d49eae38d4ac9de8d4bb8b38d4cb6c48d4deae58d4ecaea8d4fc9cd8d50b4cd8d51da508d52da518d53e2d98d54c5e28d55eae68d56c0b58d57da528d58d7b88d59eae78d5ad7ac8d5bc8fc8d5cd8d38d5dd8cd8d5ed4de8d5fda538d60d4f98d61c9c48d62d3ae8d63b8d38d64b3e08d65da548d66c9e28d67f4f68d68da558d69da568d6ada578d6bbad58d6cda588d6df4f78d6eda598d6fda5a8d70d7df8d71da5b8d72da5c8d73f4f18d74b8b08d75d5d48d76b8cf8d77c6f08d78da5d8d79da5e8d7ada5f8d7bda608d7cda618d7dda628d7eda638d7fda648d80da658d81b3c38d82da668d83da678d84f4f28d85b3ac8d86da688d87da698d88da6a8d89da6b8d8ad4bd8d8bc7f78d8cda6c8d8dda6d8d8eda6e8d8fda6f8d90da708d91f4f48d92da718d93da728d94f4f38d95da738d96da748d97da758d98da768d99da778d9ada788d9bda798d9cda7a8d9dda7b8d9eda7c8d9fcccb8da0da7d8da1da7e8da2da808da3c8a48da4da818da5da828da6da838da7da848da8da858da9da868daada878dabda888dacda898dadda8a8daeda8b8dafda8c8db0da8d8db1f4f58db2da8e8db3d7e38db4c5bf8db5f5c08db6da8f8db7da908db8f5bb8db9da918dbaf5c38dbbda928dbcf5c28dbdda938dbed6ba8dbff5c18dc0da948dc1da958dc2da968dc3d4be8dc4f5c48dc5da978dc6f5cc8dc7da988dc8da998dc9da9a8dcada9b8dcbb0cf8dccb5f88dcdda9c8dcef5c98dcff5ca8dd0da9d8dd1c5dc8dd2da9e8dd3da9f8dd4daa08dd5db408dd6f5c58dd7f5c68dd8db418dd9db428ddaf5c78ddbf5cb8ddcdb438dddbee08ddef5c88ddfb8fa8de0db448de1db458de2db468de3f5d08de4f5d38de5db478de6db488de7db498de8bfe78de9db4a8deab9f28debf5bc8decf5cd8deddb4b8deedb4c8defc2b78df0db4d8df1db4e8df2db4f8df3ccf88df4db508df5bcf98df6db518df7f5ce8df8f5cf8df9f5d18dfab6e58dfbf5d28dfcdb528dfdf5d58dfedb538dffdb548e00db558e01db568e02db578e03db588e04db598e05f5bd8e06db5a8e07db5b8e08db5c8e09f5d48e0ad3bb8e0bdb5d8e0cb3ec8e0ddb5e8e0edb5f8e0fcca48e10db608e11db618e12db628e13db638e14f5d68e15db648e16db658e17db668e18db678e19db688e1adb698e1bdb6a8e1cdb6b8e1df5d78e1ebee18e1ff5d88e20db6c8e21db6d8e22ccdf8e23f5db8e24db6e8e25db6f8e26db708e27db718e28db728e29b2c88e2ad7d98e2bdb738e2cf5d98e2ddb748e2ef5da8e2ff5dc8e30db758e31f5e28e32db768e33db778e34db788e35f5e08e36db798e37db7a8e38db7b8e39f5df8e3af5dd8e3bdb7c8e3cdb7d8e3df5e18e3edb7e8e3fdb808e40f5de8e41f5e48e42f5e58e43db818e44cce38e45db828e46db838e47e5bf8e48b5b88e49f5e38e4af5e88e4bcca38e4cdb848e4ddb858e4edb868e4fdb878e50db888e51f5e68e52f5e78e53db898e54db8a8e55db8b8e56db8c8e57db8d8e58db8e8e59f5be8e5adb8f8e5bdb908e5cdb918e5ddb928e5edb938e5fdb948e60db958e61db968e62db978e63db988e64db998e65db9a8e66b1c48e67db9b8e68db9c8e69f5bf8e6adb9d8e6bdb9e8e6cb5c58e6db2e48e6edb9f8e6ff5ec8e70f5e98e71dba08e72b6d78e73dc408e74f5ed8e75dc418e76f5ea8e77dc428e78dc438e79dc448e7adc458e7bdc468e7cf5eb8e7ddc478e7edc488e7fb4da8e80dc498e81d4ea8e82dc4a8e83dc4b8e84dc4c8e85f5ee8e86dc4d8e87b3f98e88dc4e8e89dc4f8e8adc508e8bdc518e8cdc528e8ddc538e8edc548e8ff5ef8e90f5f18e91dc558e92dc568e93dc578e94f5f08e95dc588e96dc598e97dc5a8e98dc5b8e99dc5c8e9adc5d8e9bdc5e8e9cf5f28e9ddc5f8e9ef5f38e9fdc608ea0dc618ea1dc628ea2dc638ea3dc648ea4dc658ea5dc668ea6dc678ea7dc688ea8dc698ea9dc6a8eaadc6b8eabc9ed8eacb9aa8eaddc6c8eaedc6d8eafc7fb8eb0dc6e8eb1dc6f8eb2b6e38eb3dc708eb4dc718eb5dc728eb6dc738eb7dc748eb8dc758eb9dc768ebaccc98ebbdc778ebcdc788ebddc798ebedc7a8ebfdc7b8ec0dc7c8ec1dc7d8ec2dc7e8ec3dc808ec4dc818ec5dc828ec6dc838ec7dc848ec8dc858ec9dc868ecadc878ecbdc888eccdc898ecddc8a8eceeaa68ecfdc8b8ed0dc8c8ed1dc8d8ed2dc8e8ed3dc8f8ed4dc908ed5dc918ed6dc928ed7dc938ed8dc948ed9dc958edadc968edbdc978edcdc988edddc998ededc9a8edfdc9b8ee0dc9c8ee1dc9d8ee2dc9e8ee3dc9f8ee4dca08ee5dd408ee6dd418ee7dd428ee8dd438ee9dd448eeadd458eebdd468eecdd478eeddd488eeedd498eefdd4a8ef0dd4b8ef1dd4c8ef2dd4d8ef3dd4e8ef4dd4f8ef5dd508ef6dd518ef7dd528ef8dd538ef9dd548efadd558efbdd568efcdd578efddd588efedd598effdd5a8f00dd5b8f01dd5c8f02dd5d8f03dd5e8f04dd5f8f05dd608f06dd618f07dd628f08dd638f09dd648f0add658f0bdd668f0cdd678f0ddd688f0edd698f0fdd6a8f10dd6b8f11dd6c8f12dd6d8f13dd6e8f14dd6f8f15dd708f16dd718f17dd728f18dd738f19dd748f1add758f1bdd768f1cdd778f1ddd788f1edd798f1fdd7a8f20dd7b8f21dd7c8f22dd7d8f23dd7e8f24dd808f25dd818f26dd828f27dd838f28dd848f29dd858f2add868f2bdd878f2cdd888f2ddd898f2edd8a8f2fdd8b8f30dd8c8f31dd8d8f32dd8e8f33dd8f8f34dd908f35dd918f36dd928f37dd938f38dd948f39dd958f3add968f3bdd978f3cdd988f3ddd998f3edd9a8f3fdd9b8f40dd9c8f41dd9d8f42dd9e8f43dd9f8f44dda08f45de408f46de418f47de428f48de438f49de448f4ade458f4bde468f4cde478f4dde488f4ede498f4fde4a8f50de4b8f51de4c8f52de4d8f53de4e8f54de4f8f55de508f56de518f57de528f58de538f59de548f5ade558f5bde568f5cde578f5dde588f5ede598f5fde5a8f60de5b8f61de5c8f62de5d8f63de5e8f64de5f8f65de608f66b3b58f67d4fe8f68b9ec8f69d0f98f6ade618f6be9ed8f6cd7aa8f6de9ee8f6ec2d68f6fc8ed8f70bae48f71e9ef8f72e9f08f73e9f18f74d6e18f75e9f28f76e9f38f77e9f58f78e9f48f79e9f68f7ae9f78f7bc7e18f7ce9f88f7dd4d88f7ee9f98f7fbdce8f80de628f81e9fa8f82e9fb8f83bdcf8f84e9fc8f85b8a88f86c1be8f87e9fd8f88b1b28f89bbd48f8ab9f58f8be9fe8f8cde638f8deaa18f8eeaa28f8feaa38f90b7f88f91bcad8f92de648f93cae48f94e0ce8f95d4af8f96cfbd8f97d5b78f98eaa48f99d5de8f9aeaa58f9bd0c18f9cb9bc8f9dde658f9eb4c78f9fb1d98fa0de668fa1de678fa2de688fa3c0b18fa4de698fa5de6a8fa6de6b8fa7de6c8fa8b1e68fa9b1e78faade6d8fabb1e88facde6e8fadde6f8faede708fafde718fb0b3bd8fb1c8e88fb2de728fb3de738fb4de748fb5de758fb6e5c18fb7de768fb8de778fb9b1df8fbade788fbbde798fbcde7a8fbdc1c98fbeb4ef8fbfde7b8fc0de7c8fc1c7a88fc2d3d88fc3de7d8fc4c6f98fc5d1b88fc6de7e8fc7b9fd8fc8c2f58fc9de808fcade818fcbde828fccde838fcdde848fced3ad8fcfde858fd0d4cb8fd1bdfc8fd2de868fd3e5c28fd4b7b58fd5e5c38fd6de878fd7de888fd8bbb98fd9d5e28fdade898fdbbdf88fdcd4b68fddcea58fdec1ac8fdfb3d98fe0de8a8fe1de8b8fe2ccf68fe3de8c8fe4e5c68fe5e5c48fe6e5c88fe7de8d8fe8e5ca8fe9e5c78feab5cf8febc6c88fecde8e8fedb5fc8feee5c58fefde8f8ff0caf68ff1de908ff2de918ff3e5c98ff4de928ff5de938ff6de948ff7c3d48ff8b1c58ff9bca38ffade958ffbde968ffcde978ffdd7b78ffede988fffde999000cdcb9001cbcd9002caca9003ccd39004e5cc9005e5cb9006c4e69007de9a9008de9b9009d1a1900ad1b7900be5cd900cde9c900de5d0900ede9d900fcdb89010d6f09011e5cf9012b5dd9013de9e9014cdbe9015de9f9016e5d19017b6ba9018dea09019df40901acda8901bb9e4901cdf41901dcac5901eb3d1901fcbd99020d4ec9021e5d29022b7ea9023df429024df439025df449026e5ce9027df459028df469029df47902adf48902bdf49902cdf4a902de5d5902eb4fe902fe5d69030df4b9031df4c9032df4d9033df4e9034df4f9035e5d39036e5d49037df509038d2dd9039df51903adf52903bc2df903cb1c6903ddf53903ed3e2903fdf549040df559041b6dd9042cbec9043df569044e5d79045df579046df589047d3f69048df599049df5a904adf5b904bdf5c904cdf5d904db1e9904edf5e904fb6f49050e5da9051e5d89052e5d99053b5c09054df5f9055df609056df619057d2c59058e5dc9059df62905adf63905be5de905cdf64905ddf65905edf66905fdf679060df689061df699062e5dd9063c7b29064df6a9065d2a39066df6b9067df6c9068e5db9069df6d906adf6e906bdf6f906cdf70906dd4e2906ed5da906fdf719070df729071df739072df749073df759074e5e09075d7f19076df769077df779078df789079df79907adf7a907bdf7b907cdf7c907de5e1907edf7d907fb1dc9080d1fb9081df7e9082e5e29083e5e49084df809085df819086df829087df839088e5e39089df84908adf85908be5e5908cdf86908ddf87908edf88908fdf899090df8a9091d2d89092df8b9093b5cb9094df8c9095e7df9096df8d9097daf59098df8e9099daf8909adf8f909bdaf6909cdf90909ddaf7909edf91909fdf9290a0df9390a1dafa90a2d0cf90a3c4c790a4df9490a5df9590a6b0ee90a7df9690a8df9790a9df9890aad0b090abdf9990acdaf990addf9a90aed3ca90afbaaa90b0dba290b1c7f190b2df9b90b3dafc90b4dafb90b5c9db90b6dafd90b7df9c90b8dba190b9d7de90badafe90bbc1da90bcdf9d90bddf9e90bedba590bfdf9f90c0dfa090c1d3f490c2e04090c3e04190c4dba790c5dba490c6e04290c7dba890c8e04390c9e04490cabdbc90cbe04590cce04690cde04790cec0c990cfdba390d0dba690d1d6a390d2e04890d3dba990d4e04990d5e04a90d6e04b90d7dbad90d8e04c90d9e04d90dae04e90dbdbae90dcdbac90ddbac290dee04f90dfe05090e0e05190e1bfa490e2dbab90e3e05290e4e05390e5e05490e6dbaa90e7d4c790e8b2bf90e9e05590eae05690ebdbaf90ece05790edb9f990eee05890efdbb090f0e05990f1e05a90f2e05b90f3e05c90f4b3bb90f5e05d90f6e05e90f7e05f90f8b5a690f9e06090fae06190fbe06290fce06390fdb6bc90fedbb190ffe0649100e0659101e0669102b6f59103e0679104dbb29105e0689106e0699107e06a9108e06b9109e06c910ae06d910be06e910ce06f910de070910ee071910fe0729110e0739111e0749112e0759113e0769114e0779115e0789116e0799117e07a9118e07b9119b1c9911ae07c911be07d911ce07e911de080911edbb4911fe0819120e0829121e0839122dbb39123dbb59124e0849125e0859126e0869127e0879128e0889129e089912ae08a912be08b912ce08c912de08d912ee08e912fdbb79130e08f9131dbb69132e0909133e0919134e0929135e0939136e0949137e0959138e0969139dbb8913ae097913be098913ce099913de09a913ee09b913fe09c9140e09d9141e09e9142e09f9143dbb99144e0a09145e1409146dbba9147e1419148e1429149d3cf914af4fa914bc7f5914cd7c3914dc5e4914ef4fc914ff4fd9150f4fb9151e1439152bec69153e1449154e1459155e1469156e1479157d0ef9158e1489159e149915ab7d3915be14a915ce14b915dd4cd915eccaa915fe14c9160e14d9161f5a29162f5a19163baa89164f4fe9165cbd69166e14e9167e14f9168e1509169f5a4916ac0d2916be151916cb3ea916de152916ecdaa916ff5a59170f5a39171bdb49172f5a89173e1539174f5a99175bdcd9176c3b89177bfe19178cbe19179f5aa917ae154917be155917ce156917df5a6917ef5a7917fc4f09180e1579181e1589182e1599183e15a9184e15b9185f5ac9186e15c9187b4bc9188e15d9189d7ed918ae15e918bb4d7918cf5ab918df5ae918ee15f918fe1609190f5ad9191f5af9192d0d19193e1619194e1629195e1639196e1649197e1659198e1669199e167919ac3d1919bc8a9919ce168919de169919ee16a919fe16b91a0e16c91a1e16d91a2f5b091a3f5b191a4e16e91a5e16f91a6e17091a7e17191a8e17291a9e17391aaf5b291abe17491ace17591adf5b391aef5b491aff5b591b0e17691b1e17791b2e17891b3e17991b4f5b791b5f5b691b6e17a91b7e17b91b8e17c91b9e17d91baf5b891bbe17e91bce18091bde18191bee18291bfe18391c0e18491c1e18591c2e18691c3e18791c4e18891c5e18991c6e18a91c7b2c991c8e18b91c9d3d491cacacd91cbe18c91ccc0ef91cdd6d891ced2b091cfc1bf91d0e18d91d1bdf091d2e18e91d3e18f91d4e19091d5e19191d6e19291d7e19391d8e19491d9e19591dae19691dbe19791dcb8aa91dde19891dee19991dfe19a91e0e19b91e1e19c91e2e19d91e3e19e91e4e19f91e5e1a091e6e24091e7e24191e8e24291e9e24391eae24491ebe24591ece24691ede24791eee24891efe24991f0e24a91f1e24b91f2e24c91f3e24d91f4e24e91f5e24f91f6e25091f7e25191f8e25291f9e25391fae25491fbe25591fce25691fde25791fee25891ffe2599200e25a9201e25b9202e25c9203e25d9204e25e9205e25f9206e2609207e2619208e2629209e263920ae264920be265920ce266920de267920ee268920fe2699210e26a9211e26b9212e26c9213e26d9214e26e9215e26f9216e2709217e2719218e2729219e273921ae274921be275921ce276921de277921ee278921fe2799220e27a9221e27b9222e27c9223e27d9224e27e9225e2809226e2819227e2829228e2839229e284922ae285922be286922ce287922de288922ee289922fe28a9230e28b9231e28c9232e28d9233e28e9234e28f9235e2909236e2919237e2929238e2939239e294923ae295923be296923ce297923de298923ee299923fe29a9240e29b9241e29c9242e29d9243e29e9244e29f9245e2a09246e3409247e3419248e3429249e343924ae344924be345924ce346924de347924ee348924fe3499250e34a9251e34b9252e34c9253e34d9254e34e9255e34f9256e3509257e3519258e3529259e353925ae354925be355925ce356925de357925ee358925fe3599260e35a9261e35b9262e35c9263e35d9264e35e9265e35f9266e3609267e3619268e3629269e363926ae364926be365926ce366926de367926ee368926fe3699270e36a9271e36b9272e36c9273e36d9274bcf89275e36e9276e36f9277e3709278e3719279e372927ae373927be374927ce375927de376927ee377927fe3789280e3799281e37a9282e37b9283e37c9284e37d9285e37e9286e3809287e3819288e3829289e383928ae384928be385928ce386928de387928ef6c6928fe3889290e3899291e38a9292e38b9293e38c9294e38d9295e38e9296e38f9297e3909298e3919299e392929ae393929be394929ce395929de396929ee397929fe39892a0e39992a1e39a92a2e39b92a3e39c92a4e39d92a5e39e92a6e39f92a7e3a092a8e44092a9e44192aae44292abe44392ace44492ade44592aef6c792afe44692b0e44792b1e44892b2e44992b3e44a92b4e44b92b5e44c92b6e44d92b7e44e92b8e44f92b9e45092bae45192bbe45292bce45392bde45492bee45592bfe45692c0e45792c1e45892c2e45992c3e45a92c4e45b92c5e45c92c6e45d92c7e45e92c8f6c892c9e45f92cae46092cbe46192cce46292cde46392cee46492cfe46592d0e46692d1e46792d2e46892d3e46992d4e46a92d5e46b92d6e46c92d7e46d92d8e46e92d9e46f92dae47092dbe47192dce47292dde47392dee47492dfe47592e0e47692e1e47792e2e47892e3e47992e4e47a92e5e47b92e6e47c92e7e47d92e8e47e92e9e48092eae48192ebe48292ece48392ede48492eee48592efe48692f0e48792f1e48892f2e48992f3e48a92f4e48b92f5e48c92f6e48d92f7e48e92f8e48f92f9e49092fae49192fbe49292fce49392fde49492fee49592ffe4969300e4979301e4989302e4999303e49a9304e49b9305e49c9306e49d9307e49e9308e49f9309e4a0930ae540930be541930ce542930de543930ee544930fe5459310e5469311e5479312e5489313e5499314e54a9315e54b9316e54c9317e54d9318e54e9319e54f931ae550931be551931ce552931de553931ee554931fe5559320e5569321e5579322e5589323e5599324e55a9325e55b9326e55c9327e55d9328e55e9329e55f932ae560932be561932ce562932de563932ee564932fe5659330e5669331e5679332e5689333e5699334e56a9335e56b9336e56c9337e56d9338e56e9339e56f933ae570933be571933ce572933de573933ef6c9933fe5749340e5759341e5769342e5779343e5789344e5799345e57a9346e57b9347e57c9348e57d9349e57e934ae580934be581934ce582934de583934ee584934fe5859350e5869351e5879352e5889353e5899354e58a9355e58b9356e58c9357e58d9358e58e9359e58f935ae590935be591935ce592935de593935ee594935fe5959360e5969361e5979362e5989363e5999364e59a9365e59b9366e59c9367e59d9368e59e9369e59f936af6ca936be5a0936ce640936de641936ee642936fe6439370e6449371e6459372e6469373e6479374e6489375e6499376e64a9377e64b9378e64c9379e64d937ae64e937be64f937ce650937de651937ee652937fe6539380e6549381e6559382e6569383e6579384e6589385e6599386e65a9387e65b9388e65c9389e65d938ae65e938be65f938ce660938de661938ee662938ff6cc9390e6639391e6649392e6659393e6669394e6679395e6689396e6699397e66a9398e66b9399e66c939ae66d939be66e939ce66f939de670939ee671939fe67293a0e67393a1e67493a2e67593a3e67693a4e67793a5e67893a6e67993a7e67a93a8e67b93a9e67c93aae67d93abe67e93ace68093ade68193aee68293afe68393b0e68493b1e68593b2e68693b3e68793b4e68893b5e68993b6e68a93b7e68b93b8e68c93b9e68d93bae68e93bbe68f93bce69093bde69193bee69293bfe69393c0e69493c1e69593c2e69693c3e69793c4e69893c5e69993c6e69a93c7e69b93c8e69c93c9e69d93caf6cb93cbe69e93cce69f93cde6a093cee74093cfe74193d0e74293d1e74393d2e74493d3e74593d4e74693d5e74793d6f7e993d7e74893d8e74993d9e74a93dae74b93dbe74c93dce74d93dde74e93dee74f93dfe75093e0e75193e1e75293e2e75393e3e75493e4e75593e5e75693e6e75793e7e75893e8e75993e9e75a93eae75b93ebe75c93ece75d93ede75e93eee75f93efe76093f0e76193f1e76293f2e76393f3e76493f4e76593f5e76693f6e76793f7e76893f8e76993f9e76a93fae76b93fbe76c93fce76d93fde76e93fee76f93ffe7709400e7719401e7729402e7739403e7749404e7759405e7769406e7779407e7789408e7799409e77a940ae77b940be77c940ce77d940de77e940ee780940fe7819410e7829411e7839412e7849413e7859414e7869415e7879416e7889417e7899418e78a9419e78b941ae78c941be78d941ce78e941de78f941ee790941fe7919420e7929421e7939422e7949423e7959424e7969425e7979426e7989427e7999428e79a9429e79b942ae79c942be79d942ce79e942de79f942ee7a0942fe8409430e8419431e8429432e8439433e8449434e8459435e8469436e8479437e8489438e8499439e84a943ae84b943be84c943ce84d943de84e943ef6cd943fe84f9440e8509441e8519442e8529443e8539444e8549445e8559446e8569447e8579448e8589449e859944ae85a944be85b944ce85c944de85d944ee85e944fe85f9450e8609451e8619452e8629453e8639454e8649455e8659456e8669457e8679458e8689459e869945ae86a945be86b945ce86c945de86d945ee86e945fe86f9460e8709461e8719462e8729463e8739464e8749465e8759466e8769467e8779468e8789469e879946ae87a946bf6ce946ce87b946de87c946ee87d946fe87e9470e8809471e8819472e8829473e8839474e8849475e8859476e8869477e8879478e8889479e889947ae88a947be88b947ce88c947de88d947ee88e947fe88f9480e8909481e8919482e8929483e8939484e8949485eec49486eec59487eec69488d5eb9489b6a4948aeec8948beec7948ceec9948deeca948ec7a5948feecb9490eecc9491e8959492b7b09493b5f69494eecd9495eecf9496e8969497eece9498e8979499b8c6949aeed0949beed1949ceed2949db6db949eb3ae949fd6d394a0c4c694a1b1b594a2b8d694a3eed394a4eed494a5d4bf94a6c7d594a7befb94a8ced994a9b9b394aaeed694abeed594aceed894adeed794aec5a594afeed994b0eeda94b1c7ae94b2eedb94b3c7af94b4eedc94b5b2a794b6eedd94b7eede94b8eedf94b9eee094baeee194bbd7ea94bceee294bdeee394bebcd894bfeee494c0d3cb94c1ccfa94c2b2ac94c3c1e594c4eee594c5c7a694c6c3ad94c7e89894c8eee694c9eee794caeee894cbeee994cceeea94cdeeeb94ceeeec94cfe89994d0eeed94d1eeee94d2eeef94d3e89a94d4e89b94d5eef094d6eef194d7eef294d8eef494d9eef394dae89c94dbeef594dccdad94ddc2c194deeef694dfeef794e0eef894e1d5a194e2eef994e3cfb394e4eefa94e5eefb94e6e89d94e7eefc94e8eefd94e9efa194eaeefe94ebefa294ecb8f594edc3fa94eeefa394efefa494f0bdc294f1d2bf94f2b2f994f3efa594f4efa694f5efa794f6d2f894f7efa894f8d6fd94f9efa994fac6cc94fbe89e94fcefaa94fdefab94fec1b494ffefac9500cffa9501cbf89502efae9503efad9504b3fa9505b9f89506efaf9507efb09508d0e29509efb1950aefb2950bb7e6950cd0bf950defb3950eefb4950fefb59510c8f19511cce09512efb69513efb79514efb89515efb99516efba9517d5e09518efbb9519b4ed951ac3aa951befbc951ce89f951defbd951eefbe951fefbf9520e8a09521cefd9522efc09523c2e09524b4b89525d7b69526bdf59527e9409528cfc79529efc3952aefc1952befc2952cefc4952db6a7952ebcfc952fbee29530c3cc9531efc59532efc69533e9419534efc79535efcf9536efc89537efc99538efca9539c7c2953aeff1953bb6cd953cefcb953de942953eefcc953fefcd9540b6c69541c3be9542efce9543e9439544efd09545efd19546efd29547d5f29548e9449549efd3954ac4f7954be945954cefd4954dc4f8954eefd5954fefd69550b8e49551b0f79552efd79553efd89554efd99555e9469556efda9557efdb9558efdc9559efdd955ae947955befde955cbeb5955defe1955eefdf955fefe09560e9489561efe29562efe39563c1cd9564efe49565efe59566efe69567efe79568efe89569efe9956aefea956befeb956cefec956dc0d8956ee949956fefed9570c1ad9571efee9572efef9573eff09574e94a9575e94b9576cfe29577e94c9578e94d9579e94e957ae94f957be950957ce951957de952957ee953957fb3a49580e9549581e9559582e9569583e9579584e9589585e9599586e95a9587e95b9588e95c9589e95d958ae95e958be95f958ce960958de961958ee962958fe9639590e9649591e9659592e9669593e9679594e9689595e9699596e96a9597e96b9598e96c9599e96d959ae96e959be96f959ce970959de971959ee972959fe97395a0e97495a1e97595a2e97695a3e97795a4e97895a5e97995a6e97a95a7e97b95a8e97c95a9e97d95aae97e95abe98095ace98195ade98295aee98395afe98495b0e98595b1e98695b2e98795b3e98895b4e98995b5e98a95b6e98b95b7e98c95b8e98d95b9e98e95bae98f95bbe99095bce99195bde99295bee99395bfe99495c0e99595c1e99695c2e99795c3e99895c4e99995c5e99a95c6e99b95c7e99c95c8e99d95c9e99e95cae99f95cbe9a095ccea4095cdea4195ceea4295cfea4395d0ea4495d1ea4595d2ea4695d3ea4795d4ea4895d5ea4995d6ea4a95d7ea4b95d8ea4c95d9ea4d95daea4e95dbea4f95dcea5095ddea5195deea5295dfea5395e0ea5495e1ea5595e2ea5695e3ea5795e4ea5895e5ea5995e6ea5a95e7ea5b95e8c3c595e9e3c595eac9c195ebe3c695ecea5c95edb1d595eececa95efb4b395f0c8f295f1e3c795f2cfd095f3e3c895f4bce495f5e3c995f6e3ca95f7c3c695f8d5a295f9c4d695fab9eb95fbcec595fce3cb95fdc3f695fee3cc95ffea5d9600b7a79601b8f39602bad29603e3cd9604e3ce9605d4c49606e3cf9607ea5e9608e3d09609d1cb960ae3d1960be3d2960ce3d3960de3d4960ed1d6960fe3d59610b2fb9611c0bb9612e3d69613ea5f9614c0ab9615e3d79616e3d89617e3d99618ea609619e3da961ae3db961bea61961cb8b7961ddae2961eea62961fb6d39620ea639621dae49622dae39623ea649624ea659625ea669626ea679627ea689628ea699629ea6a962adae6962bea6b962cea6c962dea6d962ec8ee962fea6e9630ea6f9631dae59632b7c09633d1f49634d2f59635d5f39636bdd79637ea709638ea719639ea72963aea73963bd7e8963cdae8963ddae7963eea74963fb0a29640cdd39641ea759642dae99643ea769644b8bd9645bcca9646c2bd9647c2a49648b3c29649daea964aea77964bc2aa964cc4b0964dbdb5964eea78964fea799650cfde9651ea7a9652ea7b9653ea7c9654daeb9655c9c29656ea7d9657ea7e9658ea809659ea81965aea82965bb1dd965cea83965dea84965eea85965fdaec9660ea869661b6b89662d4ba9663ea879664b3fd9665ea889666ea899667daed9668d4c99669cfd5966ac5e3966bea8a966cdaee966dea8b966eea8c966fea8d9670ea8e9671ea8f9672daef9673ea909674daf09675c1ea9676ccd59677cfdd9678ea919679ea92967aea93967bea94967cea95967dea96967eea97967fea989680ea999681ea9a9682ea9b9683ea9c9684ea9d9685d3e79686c2a19687ea9e9688daf19689ea9f968aeaa0968bcbe5968ceb40968ddaf2968eeb41968fcbe69690d2fe9691eb429692eb439693eb449694b8f49695eb459696eb469697daf39698b0af9699cfb6969aeb47969beb48969cd5cf969deb49969eeb4a969feb4b96a0eb4c96a1eb4d96a2eb4e96a3eb4f96a4eb5096a5eb5196a6eb5296a7cbed96a8eb5396a9eb5496aaeb5596abeb5696aceb5796adeb5896aeeb5996afeb5a96b0daf496b1eb5b96b2eb5c96b3e3c496b4eb5d96b5eb5e96b6c1a596b7eb5f96b8eb6096b9f6bf96baeb6196bbeb6296bcf6c096bdf6c196bec4d196bfeb6396c0c8b896c1d1e396c2eb6496c3eb6596c4d0db96c5d1c596c6bcaf96c7b9cd96c8eb6696c9eff496caeb6796cbeb6896ccb4c696cdd3ba96cef6c296cfb3fb96d0eb6996d1eb6a96d2f6c396d3eb6b96d4eb6c96d5b5f196d6eb6d96d7eb6e96d8eb6f96d9eb7096daeb7196dbeb7296dceb7396ddeb7496deeb7596dfeb7696e0f6c596e1eb7796e2eb7896e3eb7996e4eb7a96e5eb7b96e6eb7c96e7eb7d96e8d3ea96e9f6a796ead1a996ebeb7e96eceb8096edeb8196eeeb8296eff6a996f0eb8396f1eb8496f2eb8596f3f6a896f4eb8696f5eb8796f6c1e396f7c0d796f8eb8896f9b1a296faeb8996fbeb8a96fceb8b96fdeb8c96feceed96ffeb8d9700d0e89701f6ab9702eb8e9703eb8f9704cff69705eb909706f6aa9707d5f09708f6ac9709c3b9970aeb91970beb92970ceb93970dbbf4970ef6ae970ff6ad9710eb949711eb959712eb969713c4de9714eb979715eb989716c1d89717eb999718eb9a9719eb9b971aeb9c971beb9d971ccbaa971deb9e971ecfbc971feb9f9720eba09721ec409722ec419723ec429724ec439725ec449726ec459727ec469728ec479729ec48972af6af972bec49972cec4a972df6b0972eec4b972fec4c9730f6b19731ec4d9732c2b69733ec4e9734ec4f9735ec509736ec519737ec529738b0d49739c5f9973aec53973bec54973cec55973dec56973ef6b2973fec579740ec589741ec599742ec5a9743ec5b9744ec5c9745ec5d9746ec5e9747ec5f9748ec609749ec61974aec62974bec63974cec64974dec65974eec66974fec679750ec689751ec699752c7e09753f6a69754ec6a9755ec6b9756beb89757ec6c9758ec6d9759beb2975aec6e975bb5e5975cec6f975dec70975eb7c7975fec719760bfbf9761c3d29762c3e69763ec729764ec739765d8cc9766ec749767ec759768ec769769b8ef976aec77976bec78976cec79976dec7a976eec7b976fec7c9770ec7d9771ec7e9772ec809773bdf99774d1a59775ec819776b0d09777ec829778ec839779ec84977aec85977bec86977cf7b0977dec87977eec88977fec899780ec8a9781ec8b9782ec8c9783ec8d9784ec8e9785f7b19786ec8f9787ec909788ec919789ec92978aec93978bd0ac978cec94978db0b0978eec95978fec969790ec979791f7b29792f7b39793ec989794f7b49795ec999796ec9a9797ec9b9798c7ca9799ec9c979aec9d979bec9e979cec9f979deca0979eed40979fed4197a0becf97a1ed4297a2ed4397a3f7b797a4ed4497a5ed4597a6ed4697a7ed4797a8ed4897a9ed4997aaed4a97abf7b697aced4b97adb1de97aeed4c97aff7b597b0ed4d97b1ed4e97b2f7b897b3ed4f97b4f7b997b5ed5097b6ed5197b7ed5297b8ed5397b9ed5497baed5597bbed5697bced5797bded5897beed5997bfed5a97c0ed5b97c1ed5c97c2ed5d97c3ed5e97c4ed5f97c5ed6097c6ed6197c7ed6297c8ed6397c9ed6497caed6597cbed6697cced6797cded6897ceed6997cfed6a97d0ed6b97d1ed6c97d2ed6d97d3ed6e97d4ed6f97d5ed7097d6ed7197d7ed7297d8ed7397d9ed7497daed7597dbed7697dced7797dded7897deed7997dfed7a97e0ed7b97e1ed7c97e2ed7d97e3ed7e97e4ed8097e5ed8197e6cea497e7c8cd97e8ed8297e9baab97eae8b897ebe8b997ece8ba97edbec297eeed8397efed8497f0ed8597f1ed8697f2ed8797f3d2f497f4ed8897f5d4cf97f6c9d897f7ed8997f8ed8a97f9ed8b97faed8c97fbed8d97fced8e97fded8f97feed9097ffed919800ed929801ed939802ed949803ed959804ed969805ed979806ed989807ed999808ed9a9809ed9b980aed9c980bed9d980ced9e980ded9f980eeda0980fee409810ee419811ee429812ee439813ee449814ee459815ee469816ee479817ee489818ee499819ee4a981aee4b981bee4c981cee4d981dee4e981eee4f981fee509820ee519821ee529822ee539823ee549824ee559825ee569826ee579827ee589828ee599829ee5a982aee5b982bee5c982cee5d982dee5e982eee5f982fee609830ee619831ee629832ee639833ee649834ee659835ee669836ee679837ee689838ee699839ee6a983aee6b983bee6c983cee6d983dee6e983eee6f983fee709840ee719841ee729842ee739843ee749844ee759845ee769846ee779847ee789848ee799849ee7a984aee7b984bee7c984cee7d984dee7e984eee80984fee819850ee829851ee839852ee849853ee859854ee869855ee879856ee889857ee899858ee8a9859ee8b985aee8c985bee8d985cee8e985dee8f985eee90985fee919860ee929861ee939862ee949863ee959864ee969865ee979866ee989867ee999868ee9a9869ee9b986aee9c986bee9d986cee9e986dee9f986eeea0986fef409870ef419871ef429872ef439873ef449874ef459875d2b39876b6a59877c7ea9878f1fc9879cfee987acbb3987bd0eb987ce7ef987dcde7987eb9cb987fb6d99880f1fd9881b0e49882cbcc9883f1fe9884d4a49885c2ad9886c1ec9887c6c49888beb19889f2a1988abcd5988bef46988cf2a2988df2a3988eef47988ff2a49890d2c39891c6b59892ef489893cdc79894f2a59895ef499896d3b19897bfc59898cce29899ef4a989af2a6989bf2a7989cd1d5989db6ee989ef2a8989ff2a998a0b5df98a1f2aa98a2f2ab98a3ef4b98a4b2fc98a5f2ac98a6f2ad98a7c8a798a8ef4c98a9ef4d98aaef4e98abef4f98acef5098adef5198aeef5298afef5398b0ef5498b1ef5598b2ef5698b3ef5798b4ef5898b5ef5998b6ef5a98b7ef5b98b8ef5c98b9ef5d98baef5e98bbef5f98bcef6098bdef6198beef6298bfef6398c0ef6498c1ef6598c2ef6698c3ef6798c4ef6898c5ef6998c6ef6a98c7ef6b98c8ef6c98c9ef6d98caef6e98cbef6f98ccef7098cdef7198ceb7e798cfef7298d0ef7398d1eca998d2ecaa98d3ecab98d4ef7498d5ecac98d6ef7598d7ef7698d8c6ae98d9ecad98daecae98dbef7798dcef7898ddef7998deb7c998dfcab398e0ef7a98e1ef7b98e2ef7c98e3ef7d98e4ef7e98e5ef8098e6ef8198e7e2b898e8f7cf98e9ef8298eaef8398ebef8498ecef8598edef8698eeef8798efef8898f0ef8998f1ef8a98f2ef8b98f3ef8c98f4ef8d98f5ef8e98f6ef8f98f7ef9098f8ef9198f9ef9298faef9398fbef9498fcef9598fdef9698feef9798ffef989900ef999901ef9a9902ef9b9903ef9c9904ef9d9905ef9e9906ef9f9907efa09908f0409909f041990af042990bf043990cf044990df7d0990ef045990ff0469910b2cd9911f0479912f0489913f0499914f04a9915f04b9916f04c9917f04d9918f04e9919f04f991af050991bf051991cf052991df053991ef054991ff0559920f0569921f0579922f0589923f0599924f05a9925f05b9926f05c9927f05d9928f05e9929f05f992af060992bf061992cf062992df063992ef7d1992ff0649930f0659931f0669932f0679933f0689934f0699935f06a9936f06b9937f06c9938f06d9939f06e993af06f993bf070993cf071993df072993ef073993ff0749940f0759941f0769942f0779943f0789944f0799945f07a9946f07b9947f07c9948f07d9949f07e994af080994bf081994cf082994df083994ef084994ff0859950f0869951f0879952f0889953f0899954f7d39955f7d29956f08a9957f08b9958f08c9959f08d995af08e995bf08f995cf090995df091995ef092995ff0939960f0949961f0959962f0969963e2bb9964f0979965bca29966f0989967e2bc9968e2bd9969e2be996ae2bf996be2c0996ce2c1996db7b9996ed2fb996fbda49970cace9971b1a59972cbc79973f0999974e2c29975b6fc9976c8c49977e2c39978f09a9979f09b997abdc8997bf09c997cb1fd997de2c4997ef09d997fb6f69980e2c59981c4d99982f09e9983f09f9984e2c69985cfda9986b9dd9987e2c79988c0a19989f0a0998ae2c8998bb2f6998cf140998de2c9998ef141998fc1f39990e2ca9991e2cb9992c2f89993e2cc9994e2cd9995e2ce9996cad79997d8b89998d9e59999cfe3999af142999bf143999cf144999df145999ef146999ff14799a0f14899a1f14999a2f14a99a3f14b99a4f14c99a5f0a599a6f14d99a7f14e99a8dcb099a9f14f99aaf15099abf15199acf15299adf15399aef15499aff15599b0f15699b1f15799b2f15899b3f15999b4f15a99b5f15b99b6f15c99b7f15d99b8f15e99b9f15f99baf16099bbf16199bcf16299bdf16399bef16499bff16599c0f16699c1f16799c2f16899c3f16999c4f16a99c5f16b99c6f16c99c7f16d99c8f16e99c9f16f99caf17099cbf17199ccf17299cdf17399cef17499cff17599d0f17699d1f17799d2f17899d3f17999d4f17a99d5f17b99d6f17c99d7f17d99d8f17e99d9f18099daf18199dbf18299dcf18399ddf18499def18599dff18699e0f18799e1f18899e2f18999e3f18a99e4f18b99e5f18c99e6f18d99e7f18e99e8f18f99e9f19099eaf19199ebf19299ecf19399edf19499eef19599eff19699f0f19799f1f19899f2f19999f3f19a99f4f19b99f5f19c99f6f19d99f7f19e99f8f19f99f9f1a099faf24099fbf24199fcf24299fdf24399fef24499fff2459a00f2469a01f2479a02f2489a03f2499a04f24a9a05f24b9a06f24c9a07f24d9a08f24e9a09f24f9a0af2509a0bf2519a0cf2529a0df2539a0ef2549a0ff2559a10f2569a11f2579a12f2589a13f2599a14f25a9a15f25b9a16f25c9a17f25d9a18f25e9a19f25f9a1af2609a1bf2619a1cf2629a1df2639a1ef2649a1ff2659a20f2669a21f2679a22f2689a23f2699a24f26a9a25f26b9a26f26c9a27f26d9a28f26e9a29f26f9a2af2709a2bf2719a2cf2729a2df2739a2ef2749a2ff2759a30f2769a31f2779a32f2789a33f2799a34f27a9a35f27b9a36f27c9a37f27d9a38f27e9a39f2809a3af2819a3bf2829a3cf2839a3df2849a3ef2859a3ff2869a40f2879a41f2889a42f2899a43f28a9a44f28b9a45f28c9a46f28d9a47f28e9a48f28f9a49f2909a4af2919a4bf2929a4cf2939a4df2949a4ef2959a4ff2969a50f2979a51f2989a52f2999a53f29a9a54f29b9a55f29c9a56f29d9a57f29e9a58f29f9a59f2a09a5af3409a5bf3419a5cf3429a5df3439a5ef3449a5ff3459a60f3469a61f3479a62f3489a63f3499a64f34a9a65f34b9a66f34c9a67f34d9a68f34e9a69f34f9a6af3509a6bf3519a6cc2ed9a6dd4a69a6ecdd49a6fd1b19a70b3db9a71c7fd9a72f3529a73b2b59a74c2bf9a75e6e09a76cabb9a77e6e19a78e6e29a79bed49a7ae6e39a7bd7a49a7ccdd59a7de6e59a7ebcdd9a7fe6e49a80e6e69a81e6e79a82c2ee9a83f3539a84bdbe9a85e6e89a86c2e69a87baa79a88e6e99a89f3549a8ae6ea9a8bb3d29a8cd1e99a8df3559a8ef3569a8fbfa59a90e6eb9a91c6ef9a92e6ec9a93e6ed9a94f3579a95f3589a96e6ee9a97c6ad9a98e6ef9a99f3599a9ac9a79a9be6f09a9ce6f19a9de6f29a9ee5b99a9fe6f39aa0e6f49aa1c2e29aa2e6f59aa3e6f69aa4d6e89aa5e6f79aa6f35a9aa7e6f89aa8b9c79aa9f35b9aaaf35c9aabf35d9aacf35e9aadf35f9aaef3609aaff3619ab0f7bb9ab1f7ba9ab2f3629ab3f3639ab4f3649ab5f3659ab6f7be9ab7f7bc9ab8baa19ab9f3669abaf7bf9abbf3679abcf7c09abdf3689abef3699abff36a9ac0f7c29ac1f7c19ac2f7c49ac3f36b9ac4f36c9ac5f7c39ac6f36d9ac7f36e9ac8f36f9ac9f3709acaf3719acbf7c59accf7c69acdf3729acef3739acff3749ad0f3759ad1f7c79ad2f3769ad3cbe89ad4f3779ad5f3789ad6f3799ad7f37a9ad8b8df9ad9f37b9adaf37c9adbf37d9adcf37e9addf3809adef3819adff7d49ae0f3829ae1f7d59ae2f3839ae3f3849ae4f3859ae5f3869ae6f7d69ae7f3879ae8f3889ae9f3899aeaf38a9aebf7d89aecf38b9aedf7da9aeef38c9aeff7d79af0f38d9af1f38e9af2f38f9af3f3909af4f3919af5f3929af6f3939af7f3949af8f3959af9f7db9afaf3969afbf7d99afcf3979afdf3989afef3999afff39a9b00f39b9b01f39c9b02f39d9b03d7d79b04f39e9b05f39f9b06f3a09b07f4409b08f7dc9b09f4419b0af4429b0bf4439b0cf4449b0df4459b0ef4469b0ff7dd9b10f4479b11f4489b12f4499b13f7de9b14f44a9b15f44b9b16f44c9b17f44d9b18f44e9b19f44f9b1af4509b1bf4519b1cf4529b1df4539b1ef4549b1ff7df9b20f4559b21f4569b22f4579b23f7e09b24f4589b25f4599b26f45a9b27f45b9b28f45c9b29f45d9b2af45e9b2bf45f9b2cf4609b2df4619b2ef4629b2fdbcb9b30f4639b31f4649b32d8aa9b33f4659b34f4669b35f4679b36f4689b37f4699b38f46a9b39f46b9b3af46c9b3be5f79b3cb9ed9b3df46d9b3ef46e9b3ff46f9b40f4709b41bffd9b42bbea9b43f7c99b44c6c79b45f7c89b46f4719b47f7ca9b48f7cc9b49f7cb9b4af4729b4bf4739b4cf4749b4df7cd9b4ef4759b4fceba9b50f4769b51f7ce9b52f4779b53f4789b54c4a79b55f4799b56f47a9b57f47b9b58f47c9b59f47d9b5af47e9b5bf4809b5cf4819b5df4829b5ef4839b5ff4849b60f4859b61f4869b62f4879b63f4889b64f4899b65f48a9b66f48b9b67f48c9b68f48d9b69f48e9b6af48f9b6bf4909b6cf4919b6df4929b6ef4939b6ff4949b70f4959b71f4969b72f4979b73f4989b74f4999b75f49a9b76f49b9b77f49c9b78f49d9b79f49e9b7af49f9b7bf4a09b7cf5409b7df5419b7ef5429b7ff5439b80f5449b81f5459b82f5469b83f5479b84f5489b85f5499b86f54a9b87f54b9b88f54c9b89f54d9b8af54e9b8bf54f9b8cf5509b8df5519b8ef5529b8ff5539b90f5549b91f5559b92f5569b93f5579b94f5589b95f5599b96f55a9b97f55b9b98f55c9b99f55d9b9af55e9b9bf55f9b9cf5609b9df5619b9ef5629b9ff5639ba0f5649ba1f5659ba2f5669ba3f5679ba4f5689ba5f5699ba6f56a9ba7f56b9ba8f56c9ba9f56d9baaf56e9babf56f9bacf5709badf5719baef5729baff5739bb0f5749bb1f5759bb2f5769bb3f5779bb4f5789bb5f5799bb6f57a9bb7f57b9bb8f57c9bb9f57d9bbaf57e9bbbf5809bbcf5819bbdf5829bbef5839bbff5849bc0f5859bc1f5869bc2f5879bc3f5889bc4f5899bc5f58a9bc6f58b9bc7f58c9bc8f58d9bc9f58e9bcaf58f9bcbf5909bccf5919bcdf5929bcef5939bcff5949bd0f5959bd1f5969bd2f5979bd3f5989bd4f5999bd5f59a9bd6f59b9bd7f59c9bd8f59d9bd9f59e9bdaf59f9bdbf5a09bdcf6409bddf6419bdef6429bdff6439be0f6449be1f6459be2f6469be3f6479be4f6489be5f6499be6f64a9be7f64b9be8f64c9be9f64d9beaf64e9bebf64f9becf6509bedf6519beef6529beff6539bf0f6549bf1f6559bf2f6569bf3f6579bf4f6589bf5f6599bf6f65a9bf7f65b9bf8f65c9bf9f65d9bfaf65e9bfbf65f9bfcf6609bfdf6619bfef6629bfff6639c00f6649c01f6659c02f6669c03f6679c04f6689c05f6699c06f66a9c07f66b9c08f66c9c09f66d9c0af66e9c0bf66f9c0cf6709c0df6719c0ef6729c0ff6739c10f6749c11f6759c12f6769c13f6779c14f6789c15f6799c16f67a9c17f67b9c18f67c9c19f67d9c1af67e9c1bf6809c1cf6819c1df6829c1ef6839c1ff6849c20f6859c21f6869c22f6879c23f6889c24f6899c25f68a9c26f68b9c27f68c9c28f68d9c29f68e9c2af68f9c2bf6909c2cf6919c2df6929c2ef6939c2ff6949c30f6959c31f6969c32f6979c33f6989c34f6999c35f69a9c36f69b9c37f69c9c38f69d9c39f69e9c3af69f9c3bf6a09c3cf7409c3df7419c3ef7429c3ff7439c40f7449c41f7459c42f7469c43f7479c44f7489c45f7499c46f74a9c47f74b9c48f74c9c49f74d9c4af74e9c4bf74f9c4cf7509c4df7519c4ef7529c4ff7539c50f7549c51f7559c52f7569c53f7579c54f7589c55f7599c56f75a9c57f75b9c58f75c9c59f75d9c5af75e9c5bf75f9c5cf7609c5df7619c5ef7629c5ff7639c60f7649c61f7659c62f7669c63f7679c64f7689c65f7699c66f76a9c67f76b9c68f76c9c69f76d9c6af76e9c6bf76f9c6cf7709c6df7719c6ef7729c6ff7739c70f7749c71f7759c72f7769c73f7779c74f7789c75f7799c76f77a9c77f77b9c78f77c9c79f77d9c7af77e9c7bf7809c7cd3e39c7df7819c7ef7829c7ff6cf9c80f7839c81c2b39c82f6d09c83f7849c84f7859c85f6d19c86f6d29c87f6d39c88f6d49c89f7869c8af7879c8bf6d69c8cf7889c8db1ab9c8ef6d79c8ff7899c90f6d89c91f6d99c92f6da9c93f78a9c94f6db9c95f6dc9c96f78b9c97f78c9c98f78d9c99f78e9c9af6dd9c9bf6de9c9ccfca9c9df78f9c9ef6df9c9ff6e09ca0f6e19ca1f6e29ca2f6e39ca3f6e49ca4c0f09ca5f6e59ca6f6e69ca7f6e79ca8f6e89ca9f6e99caaf7909cabf6ea9cacf7919cadf6eb9caef6ec9caff7929cb0f6ed9cb1f6ee9cb2f6ef9cb3f6f09cb4f6f19cb5f6f29cb6f6f39cb7f6f49cb8bea89cb9f7939cbaf6f59cbbf6f69cbcf6f79cbdf6f89cbef7949cbff7959cc0f7969cc1f7979cc2f7989cc3c8fa9cc4f6f99cc5f6fa9cc6f6fb9cc7f6fc9cc8f7999cc9f79a9ccaf6fd9ccbf6fe9cccf7a19ccdf7a29ccef7a39ccff7a49cd0f7a59cd1f79b9cd2f79c9cd3f7a69cd4f7a79cd5f7a89cd6b1ee9cd7f7a99cd8f7aa9cd9f7ab9cdaf79d9cdbf79e9cdcf7ac9cddf7ad9cdec1db9cdff7ae9ce0f79f9ce1f7a09ce2f7af9ce3f8409ce4f8419ce5f8429ce6f8439ce7f8449ce8f8459ce9f8469ceaf8479cebf8489cecf8499cedf84a9ceef84b9ceff84c9cf0f84d9cf1f84e9cf2f84f9cf3f8509cf4f8519cf5f8529cf6f8539cf7f8549cf8f8559cf9f8569cfaf8579cfbf8589cfcf8599cfdf85a9cfef85b9cfff85c9d00f85d9d01f85e9d02f85f9d03f8609d04f8619d05f8629d06f8639d07f8649d08f8659d09f8669d0af8679d0bf8689d0cf8699d0df86a9d0ef86b9d0ff86c9d10f86d9d11f86e9d12f86f9d13f8709d14f8719d15f8729d16f8739d17f8749d18f8759d19f8769d1af8779d1bf8789d1cf8799d1df87a9d1ef87b9d1ff87c9d20f87d9d21f87e9d22f8809d23f8819d24f8829d25f8839d26f8849d27f8859d28f8869d29f8879d2af8889d2bf8899d2cf88a9d2df88b9d2ef88c9d2ff88d9d30f88e9d31f88f9d32f8909d33f8919d34f8929d35f8939d36f8949d37f8959d38f8969d39f8979d3af8989d3bf8999d3cf89a9d3df89b9d3ef89c9d3ff89d9d40f89e9d41f89f9d42f8a09d43f9409d44f9419d45f9429d46f9439d47f9449d48f9459d49f9469d4af9479d4bf9489d4cf9499d4df94a9d4ef94b9d4ff94c9d50f94d9d51f94e9d52f94f9d53f9509d54f9519d55f9529d56f9539d57f9549d58f9559d59f9569d5af9579d5bf9589d5cf9599d5df95a9d5ef95b9d5ff95c9d60f95d9d61f95e9d62f95f9d63f9609d64f9619d65f9629d66f9639d67f9649d68f9659d69f9669d6af9679d6bf9689d6cf9699d6df96a9d6ef96b9d6ff96c9d70f96d9d71f96e9d72f96f9d73f9709d74f9719d75f9729d76f9739d77f9749d78f9759d79f9769d7af9779d7bf9789d7cf9799d7df97a9d7ef97b9d7ff97c9d80f97d9d81f97e9d82f9809d83f9819d84f9829d85f9839d86f9849d87f9859d88f9869d89f9879d8af9889d8bf9899d8cf98a9d8df98b9d8ef98c9d8ff98d9d90f98e9d91f98f9d92f9909d93f9919d94f9929d95f9939d96f9949d97f9959d98f9969d99f9979d9af9989d9bf9999d9cf99a9d9df99b9d9ef99c9d9ff99d9da0f99e9da1f99f9da2f9a09da3fa409da4fa419da5fa429da6fa439da7fa449da8fa459da9fa469daafa479dabfa489dacfa499dadfa4a9daefa4b9daffa4c9db0fa4d9db1fa4e9db2fa4f9db3fa509db4fa519db5fa529db6fa539db7fa549db8fa559db9fa569dbafa579dbbfa589dbcfa599dbdfa5a9dbefa5b9dbffa5c9dc0fa5d9dc1fa5e9dc2fa5f9dc3fa609dc4fa619dc5fa629dc6fa639dc7fa649dc8fa659dc9fa669dcafa679dcbfa689dccfa699dcdfa6a9dcefa6b9dcffa6c9dd0fa6d9dd1fa6e9dd2fa6f9dd3fa709dd4fa719dd5fa729dd6fa739dd7fa749dd8fa759dd9fa769ddafa779ddbfa789ddcfa799dddfa7a9ddefa7b9ddffa7c9de0fa7d9de1fa7e9de2fa809de3fa819de4fa829de5fa839de6fa849de7fa859de8fa869de9fa879deafa889debfa899decfa8a9dedfa8b9deefa8c9deffa8d9df0fa8e9df1fa8f9df2fa909df3fa919df4fa929df5fa939df6fa949df7fa959df8fa969df9fa979dfafa989dfbfa999dfcfa9a9dfdfa9b9dfefa9c9dfffa9d9e00fa9e9e01fa9f9e02faa09e03fb409e04fb419e05fb429e06fb439e07fb449e08fb459e09fb469e0afb479e0bfb489e0cfb499e0dfb4a9e0efb4b9e0ffb4c9e10fb4d9e11fb4e9e12fb4f9e13fb509e14fb519e15fb529e16fb539e17fb549e18fb559e19fb569e1afb579e1bfb589e1cfb599e1dfb5a9e1efb5b9e1fc4f19e20f0af9e21bca69e22f0b09e23c3f99e24fb5c9e25c5b89e26d1bb9e27fb5d9e28f0b19e29f0b29e2af0b39e2bf0b49e2cf0b59e2dd1bc9e2efb5e9e2fd1ec9e30fb5f9e31f0b79e32f0b69e33d4a79e34fb609e35cdd29e36f0b89e37f0ba9e38f0b99e39f0bb9e3af0bc9e3bfb619e3cfb629e3db8eb9e3ef0bd9e3fbae89e40fb639e41f0be9e42f0bf9e43bee99e44f0c09e45b6ec9e46f0c19e47f0c29e48f0c39e49f0c49e4ac8b59e4bf0c59e4cf0c69e4dfb649e4ef0c79e4fc5f49e50fb659e51f0c89e52fb669e53fb679e54fb689e55f0c99e56fb699e57f0ca9e58f7bd9e59fb6a9e5af0cb9e5bf0cc9e5cf0cd9e5dfb6b9e5ef0ce9e5ffb6c9e60fb6d9e61fb6e9e62fb6f9e63f0cf9e64bad79e65fb709e66f0d09e67f0d19e68f0d29e69f0d39e6af0d49e6bf0d59e6cf0d69e6df0d89e6efb719e6ffb729e70d3a59e71f0d79e72fb739e73f0d99e74fb749e75fb759e76fb769e77fb779e78fb789e79fb799e7afb7a9e7bfb7b9e7cfb7c9e7dfb7d9e7ef5ba9e7fc2b99e80fb7e9e81fb809e82f7e49e83fb819e84fb829e85fb839e86fb849e87f7e59e88f7e69e89fb859e8afb869e8bf7e79e8cfb879e8dfb889e8efb899e8ffb8a9e90fb8b9e91fb8c9e92f7e89e93c2b49e94fb8d9e95fb8e9e96fb8f9e97fb909e98fb919e99fb929e9afb939e9bfb949e9cfb959e9df7ea9e9efb969e9ff7eb9ea0fb979ea1fb989ea2fb999ea3fb9a9ea4fb9b9ea5fb9c9ea6c2f39ea7fb9d9ea8fb9e9ea9fb9f9eaafba09eabfc409eacfc419eadfc429eaefc439eaffc449eb0fc459eb1fc469eb2fc479eb3fc489eb4f4f09eb5fc499eb6fc4a9eb7fc4b9eb8f4ef9eb9fc4c9ebafc4d9ebbc2e99ebcfc4e9ebdf7e19ebef7e29ebffc4f9ec0fc509ec1fc519ec2fc529ec3fc539ec4bbc69ec5fc549ec6fc559ec7fc569ec8fc579ec9d9e49ecafc589ecbfc599eccfc5a9ecdcaf29ecec0e89ecff0a49ed0fc5b9ed1bada9ed2fc5c9ed3fc5d9ed4c7ad9ed5fc5e9ed6fc5f9ed7fc609ed8c4ac9ed9fc619edafc629edbf7ec9edcf7ed9eddf7ee9edefc639edff7f09ee0f7ef9ee1fc649ee2f7f19ee3fc659ee4fc669ee5f7f49ee6fc679ee7f7f39ee8fc689ee9f7f29eeaf7f59eebfc699eecfc6a9eedfc6b9eeefc6c9eeff7f69ef0fc6d9ef1fc6e9ef2fc6f9ef3fc709ef4fc719ef5fc729ef6fc739ef7fc749ef8fc759ef9ede99efafc769efbedea9efcedeb9efdfc779efef6bc9efffc789f00fc799f01fc7a9f02fc7b9f03fc7c9f04fc7d9f05fc7e9f06fc809f07fc819f08fc829f09fc839f0afc849f0bf6bd9f0cfc859f0df6be9f0eb6a69f0ffc869f10d8be9f11fc879f12fc889f13b9c49f14fc899f15fc8a9f16fc8b9f17d8bb9f18fc8c9f19dcb19f1afc8d9f1bfc8e9f1cfc8f9f1dfc909f1efc919f1ffc929f20caf39f21fc939f22f7f79f23fc949f24fc959f25fc969f26fc979f27fc989f28fc999f29fc9a9f2afc9b9f2bfc9c9f2cf7f89f2dfc9d9f2efc9e9f2ff7f99f30fc9f9f31fca09f32fd409f33fd419f34fd429f35fd439f36fd449f37f7fb9f38fd459f39f7fa9f3afd469f3bb1c79f3cfd479f3df7fc9f3ef7fd9f3ffd489f40fd499f41fd4a9f42fd4b9f43fd4c9f44f7fe9f45fd4d9f46fd4e9f47fd4f9f48fd509f49fd519f4afd529f4bfd539f4cfd549f4dfd559f4efd569f4ffd579f50c6eb9f51ecb49f52fd589f53fd599f54fd5a9f55fd5b9f56fd5c9f57fd5d9f58fd5e9f59fd5f9f5afd609f5bfd619f5cfd629f5dfd639f5efd649f5ffd659f60fd669f61fd679f62fd689f63fd699f64fd6a9f65fd6b9f66fd6c9f67fd6d9f68fd6e9f69fd6f9f6afd709f6bfd719f6cfd729f6dfd739f6efd749f6ffd759f70fd769f71fd779f72fd789f73fd799f74fd7a9f75fd7b9f76fd7c9f77fd7d9f78fd7e9f79fd809f7afd819f7bfd829f7cfd839f7dfd849f7efd859f7fb3dd9f80f6b39f81fd869f82fd879f83f6b49f84c1e49f85f6b59f86f6b69f87f6b79f88f6b89f89f6b99f8af6ba9f8bc8a39f8cf6bb9f8dfd889f8efd899f8ffd8a9f90fd8b9f91fd8c9f92fd8d9f93fd8e9f94fd8f9f95fd909f96fd919f97fd929f98fd939f99c1fa9f9ab9a89f9bede89f9cfd949f9dfd959f9efd969f9fb9ea9fa0d9df9fa1fd979fa2fd989fa3fd999fa4fd9a9fa5fd9bf92cfd9cf979fd9df995fd9ef9e7fd9ff9f1fda0fa0cfe40fa0dfe41fa0efe42fa0ffe43fa11fe44fa13fe45fa14fe46fa18fe47fa1ffe48fa20fe49fa21fe4afa23fe4bfa24fe4cfa27fe4dfa28fe4efa29fe4ffe30a955fe31a6f2fe33a6f4fe34a6f5fe35a6e0fe36a6e1fe37a6f0fe38a6f1fe39a6e2fe3aa6e3fe3ba6eefe3ca6effe3da6e6fe3ea6e7fe3fa6e4fe40a6e5fe41a6e8fe42a6e9fe43a6eafe44a6ebfe49a968fe4aa969fe4ba96afe4ca96bfe4da96cfe4ea96dfe4fa96efe50a96ffe51a970fe52a971fe54a972fe55a973fe56a974fe57a975fe59a976fe5aa977fe5ba978fe5ca979fe5da97afe5ea97bfe5fa97cfe60a97dfe61a97efe62a980fe63a981fe64a982fe65a983fe66a984fe68a985fe69a986fe6aa987fe6ba988ff01a3a1ff02a3a2ff03a3a3ff04a1e7ff05a3a5ff06a3a6ff07a3a7ff08a3a8ff09a3a9ff0aa3aaff0ba3abff0ca3acff0da3adff0ea3aeff0fa3afff10a3b0ff11a3b1ff12a3b2ff13a3b3ff14a3b4ff15a3b5ff16a3b6ff17a3b7ff18a3b8ff19a3b9ff1aa3baff1ba3bbff1ca3bcff1da3bdff1ea3beff1fa3bfff20a3c0ff21a3c1ff22a3c2ff23a3c3ff24a3c4ff25a3c5ff26a3c6ff27a3c7ff28a3c8ff29a3c9ff2aa3caff2ba3cbff2ca3ccff2da3cdff2ea3ceff2fa3cfff30a3d0ff31a3d1ff32a3d2ff33a3d3ff34a3d4ff35a3d5ff36a3d6ff37a3d7ff38a3d8ff39a3d9ff3aa3daff3ba3dbff3ca3dcff3da3ddff3ea3deff3fa3dfff40a3e0ff41a3e1ff42a3e2ff43a3e3ff44a3e4ff45a3e5ff46a3e6ff47a3e7ff48a3e8ff49a3e9ff4aa3eaff4ba3ebff4ca3ecff4da3edff4ea3eeff4fa3efff50a3f0ff51a3f1ff52a3f2ff53a3f3ff54a3f4ff55a3f5ff56a3f6ff57a3f7ff58a3f8ff59a3f9ff5aa3faff5ba3fbff5ca3fcff5da3fdff5ea1abffe0a1e9ffe1a1eaffe2a956ffe3a3feffe4a957ffe5a3a4";
var GBK_MAP=(function(){var m=new Map();var s=GBK_RAW;for(var i=0;i<s.length;i+=8){var cp=parseInt(s.substr(i,4),16);var b0=parseInt(s.substr(i+4,2),16);var b1=parseInt(s.substr(i+6,2),16);m.set(cp,(b0<<8)|b1);}return m;})();
function gbkBytes(str){var out=[];for(var i=0;i<str.length;i++){var c=str.charCodeAt(i);if(c<0x80){out.push(c);continue;}if(c>=0xD800&&c<=0xDBFF){var c2=str.charCodeAt(++i);var cp=0x10000+((c&0x3FF)<<10)+(c2&0x3FF);var g=GBK_MAP.get(cp);if(g!=null){if((g>>8)&0xFF)out.push((g>>8)&0xFF,g&0xFF);else out.push(g&0xFF);}else out.push(0x3F);continue;}var g=GBK_MAP.get(c);if(g!=null){if((g>>8)&0xFF)out.push((g>>8)&0xFF,g&0xFF);else out.push(g&0xFF);}else out.push(0x3F);}return out;}
function makeZip(files){
  // Store 模式（不压缩）ZIP：本地文件头 + 中央目录 + 结束记录(EOCD)；文件名按 GBK 编码，兼容 Windows 资源管理器（不设 UTF-8 标志位）
  var chunks = [], central = [], offset = 0;
  function u16(n){ return [n & 0xFF, (n >> 8) & 0xFF]; }
  function u32(n){ return [n & 0xFF, (n >> 8) & 0xFF, (n >> 16) & 0xFF, (n >> 24) & 0xFF]; }
  function cat(arrs){ var len = 0, k; for (k = 0; k < arrs.length; k++) len += arrs[k].length; var o = new Uint8Array(len), p = 0; for (k = 0; k < arrs.length; k++){ o.set(arrs[k], p); p += arrs[k].length; } return o; }
  files.forEach(function(f){
    var name = gbkBytes(f.name), data = f.data;
    var crc = crc32(data);
    var local = cat([ new Uint8Array(u32(0x04034b50).concat(u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0))), new Uint8Array(name), data ]);
    chunks.push(local);
    central.push(cat([ new Uint8Array(u32(0x02014b50).concat(u16(20), u16(20), u16(0), u16(0), u16(0), u16(0), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset))), new Uint8Array(name) ]));
    offset += local.length;
  });
  var centralSize = 0; for (var ci = 0; ci < central.length; ci++) centralSize += central[ci].length;
  var end = cat([ new Uint8Array(u32(0x06054b50).concat(u16(0), u16(0), u16(files.length), u16(files.length), u32(centralSize), u32(offset), u16(0))) ]);
  return cat(chunks.concat(central, [end]));
}
/* —— 导出：打包成单一 zip，点击手势内同步解码后直接下载 —— */
/* 同步解码 data URL 可在用户点击手势内完成，避免 canvas 异步重编码打断手势、
   导致 a.click() 下载不被触发。 */
function dataUrlToBytesSync(dataUrl){
  if (!dataUrl || dataUrl.indexOf(',') < 0) return null;
  var b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  try {
    var bin = atob(b64);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  } catch (e) { return null; }
}

/* 直接下载：创建 blob 链接并触发浏览器下载（iOS 落入 文件App→下载项目） */
function directDownload(blob, name){
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ try { document.body.removeChild(a); } catch (e) {} try { URL.revokeObjectURL(url); } catch (e) {} }, 4000);
  showToast('已开始下载', 'success', 4500);
}

/* —— 主题色 —— */
var THEME_COLORS = [
  '#E85D75', '#F28C6A', '#F0B05A', '#F4C542', '#66C266',
  '#5DD3A5', '#4FB8F9', '#3D8CF0', '#5568C4', '#8B5FCD',
  '#B084E8', '#E990D0', '#8E95A1', '#8FAE9A', '#2C2C2E'
];
function hexToRgba(hex, a){
  var m = hex.replace('#', '').match(/^([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/);
  if (!m) return 'rgba(86,190,229,' + a + ')';
  return 'rgba(' + parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) + ',' + a + ')';
}
function setThemeColor(c){ return idbPut('kv', 'themeColor', c || ''); }
function getThemeColor(){ return idbGet('kv', 'themeColor').then(function(v){ return v || ''; }); }
function applyThemeColor(c, save){
  if (!c) return;
  var dark = document.documentElement.getAttribute('data-theme') === 'dark';
  // 暗模式下把主题色提亮，保证文字/图标/边框在黑底上可读（黑色主题色尤其明显）
  var fg = dark ? liftAccentForDark(c) : c;
  document.documentElement.style.setProperty('--accent', c);
  document.documentElement.style.setProperty('--accent-fg', fg);
  // 暗模式下徽章底色改为中性浅色，避免纯黑主题色时底色与黑底融为一体
  document.documentElement.style.setProperty('--accent-fill', dark ? 'rgba(255,255,255,0.14)' : hexToRgba(c, 0.12));
  state.appliedThemeColor = c;
  if (save !== false){
    setThemeColor(c).catch(function(){});
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', c);
  }
  renderThemeGrid();
}
/* 把颜色向白色混合，确保在纯黑背景上也清晰可见 */
function liftAccentForDark(hex){
  var m = hex.replace('#', '').match(/^([0-9a-fA-F]{6})$/);
  if (!m) return hex;
  var r = parseInt(m[1].slice(0, 2), 16), g = parseInt(m[1].slice(2, 4), 16), b = parseInt(m[1].slice(4, 6), 16);
  var t = 0.62;
  r = Math.round(r + (255 - r) * t); g = Math.round(g + (255 - g) * t); b = Math.round(b + (255 - b) * t);
  return '#' + [r, g, b].map(function(x){ return ('0' + x.toString(16)).slice(-2); }).join('');
}
/* 外观切换后，按新明暗重新推导主题色相关变量 */
function reapplyThemeColor(){ if (state.appliedThemeColor) applyThemeColor(state.appliedThemeColor, false); }
function setThemeHidden(hidden){
  state.themeHidden = !!hidden;
  if (!state.themeHidden){
    // 切回普通模式：重置为影片/TMDB
    state.metaSource = 'tmdb';
    state.overviewTab = 'movie';
    // 关掉里模式后搜索页要回到干净状态，否则还挂着刚才的 AV 搜索结果（用户反馈）
    var qEl = document.getElementById('tmdbQuery');
    if (qEl) qEl.value = '';
    var clrEl = document.getElementById('searchClear');
    if (clrEl) clrEl.classList.remove('show');
    var resEl = document.getElementById('tmdbResults');
    if (resEl) resEl.innerHTML = '';
    state.tmdbMediaType = '';
    if (typeof renderSearchHistory === 'function') renderSearchHistory();
    // 同步首页 tab 高亮（普通模式 tab 隐藏，但需保证状态一致）
    var seg = document.getElementById('overviewTabs');
    if (seg) seg.querySelectorAll('.seg button').forEach(function(b){ b.classList.toggle('active', b.dataset.tab === state.overviewTab); });
    // 重新渲染首页列表，避免仍停留在 xv 过滤结果
    if (typeof renderOverview === 'function') renderOverview();
  }
  updateHiddenBadge();
  updateOverviewTabVisibility();
  applyEditMode();
  syncSearchSourceUI();
  updateSearchPlaceholder();
  syncThemeHiddenSwitch();
  syncAdultPhraseRow();
  idbPut('kv', 'themeHidden', state.themeHidden).catch(function(){});
  if (typeof renderQuotaInfo === 'function') renderQuotaInfo();
}
/* 设置页「里模式」开关：一键切换里模式，复用 setThemeHidden 统一收口 UI 与持久化 */
function toggleThemeHidden(checkbox){
  setThemeHidden(checkbox.checked);
}
function syncThemeHiddenSwitch(){
  var sw = document.getElementById('themeHiddenSwitch');
  if (sw) sw.checked = state.themeHidden;
  var group = document.getElementById('themeHiddenSettingsGroup');
  if (group) group.style.display = state.themeHidden ? '' : 'none';
  syncAvCoverMaskSwitch();
}
function updateHiddenBadge(){
  var badge = document.getElementById('hiddenBadge');
  if (badge) badge.style.display = state.themeHidden ? 'inline-flex' : 'none';
}
function getThemeHidden(){ return idbGet('kv', 'themeHidden').then(function(v){ return !!v; }); }
/* v486：底部 tab「搜索」双击 → 清空当前搜索列表（回到历史/空态）。
   只在真的有列表时才动手；没列表就还是普通的一次切页。
   300ms 内算双击，判中后把计时清零，免得「三连击」又触发一次。 */
var searchTabTapLast = 0;
function onSearchTabTap(){
  switchPage('search');
  var now = Date.now();
  var isDouble = (now - searchTabTapLast) < 300;
  searchTabTapLast = isDouble ? 0 : now;
  if (!isDouble) return;
  var box = document.getElementById('tmdbResults');
  if (!box || !box.innerHTML.trim()) return;   // 没列表：什么都不做
  clearSearch(false);                          // false = 别把键盘弹出来
  if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) {} }
}

/* v446：里模式入口改到底部 tab —— 连续点「设置」图标 3 次切换（原来点设置页标题 3 次）。
   800ms 内算连续；每次点击照常切到设置页，第 3 下再切换里模式状态。 */
var settingsTabTap = { count: 0, last: 0 };
function onSettingsTabTap(){
  switchPage('settings');
  var now = Date.now();
  if (now - settingsTabTap.last > 800) settingsTabTap.count = 0;
  settingsTabTap.count++;
  settingsTabTap.last = now;
  if (settingsTabTap.count >= 3){
    settingsTabTap.count = 0;
    setThemeHidden(!state.themeHidden);
    showToast(state.themeHidden ? '里模式已开启' : '里模式已关闭', 'success');
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) {} }
  }
}

/* ===== v446：里模式「不显示 AV 封面」 =====
   开启后，搜索列表（JavBus 结果）与首页 AV 卡片的封面统一换成「浅色底 / 深色底 + 番号」占位；
   详情页海报、磁力弹窗等其它位置照常显示。 */
function getAvCoverMask(){ return idbGet('kv', 'avCoverMask').then(function(v){ return !!v; }); }
function syncAvCoverMaskSwitch(){
  var sw = document.getElementById('avCoverMaskSwitch');
  if (sw) sw.checked = !!state.avCoverMask;
}
/* 占位块的内部 HTML：v510 起番号拆成上下两行（上行字母前缀 / 下行数字段），字号由 CSS 放大。
   A 方案：按第一个连字符拆「前缀 / 后面整段」；纯数字编号、中文标题、格式太怪的一律保持整行，不硬拆。
   无番号时退回标题（或「无番号」），仍不露封面。 */
function avCoverMaskHtml(code){
  var raw = String(code == null ? '' : code).trim() || '无番号';
  /* v536：多变体番号（字段里塞了换行/逗号分隔的两个写法）只取第一段；字母统一大写；
     横杠、下划线、空格去掉，显示更干净。 */
  var txt = raw.split(/[\n\r,]/)[0].trim().toUpperCase().replace(/[-_\s]/g, '');
  /* v536：所有番号统一拆「上行前缀 + 下行数字」两行——拆点取最后一段连续数字，
     末尾若还有字母（如 XS-2363AI 的 AI）并入下行。
     字号按「最长一行约占封面 80% 宽」反推，用 cqw 跟着封面宽度走；数字行再放大 1.12em，
     所以等效字数取 max(字母长, 数字长×1.12)；粗体拉丁字符平均约 0.68em 宽（含字距），
     汉字按 1em 算，都偏保守以免被裁。上限 120cqw 防超宽屏失控；
     老系统不认 cqw 会忽略内联声明，退回 CSS 里的固定 px。 */
  function maskFsStyle(l, n, wide){
    var eff = Math.max(l, n ? n * 1.12 : l, 1);
    var fs = Math.min(120, 80 / ((wide ? 1 : 0.68) * eff));
    return ' style="font-size:' + fs.toFixed(1) + 'cqw"';
  }
  var wide = /[^\x00-\x7F]/.test(txt);
  var m = txt.match(/^(.*?)(\d+)([A-Z]*)$/);
  if (m && m[1]) {
    var l = m[1];
    /* v537：数字部分前面带一串零（如 00001）时缩到后 3 位显示（001）；
       正常长数字（如 01885、4146）保留原样，字母后缀照常并到下行。 */
    var digits = /^0{2,}/.test(m[2]) && m[2].length > 3 ? m[2].slice(-3) : m[2];
    var n = digits + m[3];
    return '<span class="av-mask-txt"' + maskFsStyle(l.length, n.length, false) + '>'
      + '<span class="av-mask-l">' + escapeHtml(l) + '</span>'
      + '<span class="av-mask-n' + (n.length > 8 ? ' av-mask-long' : '') + '">' + escapeHtml(n) + '</span>'
      + '</span>';
  }
  return '<span class="av-mask-txt"' + maskFsStyle(txt.length, 0, wide) + '>' + escapeHtml(txt) + '</span>';
}
/* 统一入口：首页 AV 行标题右侧的眼镜按钮也走这里（点击直接开关，和设置页开关联动） */
function setAvCoverMask(v){
  state.avCoverMask = !!v;
  syncAvCoverMaskSwitch();
  idbPut('kv', 'avCoverMask', state.avCoverMask).catch(function(){});
  // 首页：重渲染一遍（分帧渲染自带防串台，重复调用安全）
  if (typeof renderOverview === 'function') renderOverview();
  // 搜索列表：已有结果就地重绘，不重新发请求、不耗配额
  if (state.metaSource === 'jav' && lastJavbusResults && lastJavbusResults.length){
    var box = document.getElementById('tmdbResults');
    if (box && box.querySelector('.tmdb-result')) renderJavbusResults(lastJavbusResults, box);
  }
}
function toggleAvCoverMask(checkbox){
  setAvCoverMask(checkbox && checkbox.checked);
}
function renderThemeGrid(){
  var grid = document.getElementById('themeGrid');
  if (!grid) return;
  var current = (getComputedStyle(document.documentElement).getPropertyValue('--accent') || '#3D8CF0').trim().toLowerCase();
  grid.innerHTML = THEME_COLORS.map(function(c){
    return '<button class="theme-color' + (c.toLowerCase() === current ? ' active' : '') + '" style="background:' + c + ';--ring:' + c + '" onclick="applyThemeColor(\'' + c + '\')" aria-label="主题"></button>';
  }).join('');
}
function openThemeSheet(){
  renderThemeGrid();
  openSheet('themeSheet');
}

/* —— 自动清除缓存 —— */
var AUTO_CLEAR_MODES = [
  { key: '14d', label: '14天前' },
  { key: '3d', label: '3天前' },
  { key: '6h', label: '6小时前' },
  { key: 'never', label: '不清除' }
];
function getAutoClearLabel(key){
  var label = '3天前';
  AUTO_CLEAR_MODES.forEach(function(m){ if (m.key === key) label = m.label; });
  return label;
}
function getAutoClearMode(){ return idbGet('kv', 'autoClear').then(function(v){ return v || '3d'; }); }
function setAutoClearMode(mode){
  var key = 'never';
  AUTO_CLEAR_MODES.forEach(function(m){ if (m.key === mode) key = m.key; });
  state.autoClear = key;
  updateAutoClearDisplay();
  setSelectValue('autoClearSelect', key);
  idbPut('kv', 'autoClear', key).catch(function(){});
  // 切换配置后立即执行一次过期清理
  clearExpiredFilms();
}
function updateAutoClearDisplay(){
  var el = document.getElementById('autoClearValue');
  if (el) el.textContent = getAutoClearLabel(state.autoClear);
}
function onAutoClearSelect(sel){ setAutoClearMode(sel.value); }

/* —— 外观（自动 / 浅色 / 深色） —— */
var APPEARANCE_MODES = [
  { key: 'auto', label: '自动' },
  { key: 'light', label: '浅色' },
  { key: 'dark', label: '深色' }
];
var appearanceMQ = null;
function getAppearance(){ return idbGet('kv', 'appearance').then(function(v){ return v || 'auto'; }); }
function getAppearanceLabel(key){
  var label = '自动';
  APPEARANCE_MODES.forEach(function(m){ if (m.key === key) label = m.label; });
  return label;
}
function applyAppearanceValue(v){
  document.documentElement.setAttribute('data-theme', v);
}
function applyAppearance(mode){
  if (mode === 'auto'){
    if (!appearanceMQ){
      appearanceMQ = window.matchMedia('(prefers-color-scheme: dark)');
      var onChange = function(){ if (state.appearance === 'auto') applyAppearanceValue(appearanceMQ.matches ? 'dark' : 'light'); };
      if (appearanceMQ.addEventListener) appearanceMQ.addEventListener('change', onChange);
      else if (appearanceMQ.addListener) appearanceMQ.addListener(onChange);
    }
    applyAppearanceValue(appearanceMQ.matches ? 'dark' : 'light');
  } else {
    applyAppearanceValue(mode);
  }
  reapplyThemeColor();
}
function setAppearance(mode){
  var key = 'auto';
  APPEARANCE_MODES.forEach(function(m){ if (m.key === mode) key = m.key; });
  state.appearance = key;
  applyAppearance(key);
  setSelectValue('appearanceSelect', key);
  updateAppearanceDisplay();
  idbPut('kv', 'appearance', key).catch(function(){});
}
function updateAppearanceDisplay(){
  var el = document.getElementById('appearanceValue');
  if (el) el.textContent = getAppearanceLabel(state.appearance);
}
function onAppearanceSelect(sel){ setAppearance(sel.value); }
/* 填充设置页的原生 select 选项，并同步当前选中值 */
function populateSettingSelects(){
  var ac = document.getElementById('autoClearSelect');
  if (ac) ac.innerHTML = AUTO_CLEAR_MODES.map(function(m){ return '<option value="' + m.key + '">' + m.label + '</option>'; }).join('');
  var ap = document.getElementById('appearanceSelect');
  if (ap) ap.innerHTML = APPEARANCE_MODES.map(function(m){ return '<option value="' + m.key + '">' + m.label + '</option>'; }).join('');
  setSelectValue('autoClearSelect', state.autoClear);
  setSelectValue('appearanceSelect', state.appearance);
}
/* —— 影片保存上限（硬编码，仅提醒不强制删除） —— */
var FILM_CAP = 75;         // 上限
var FILM_CAP_WARN = 70;    // 达到该数量时提醒
var FILM_CAP_TRIM = 15;    // 超出上限时一次性删除的最早影片数
var LOCK_CAP = 15;         // 最多可锁定影片数
function checkFilmCap(delay){
  var run = function(){
    listFilms().then(function(films){
      if (films.length > FILM_CAP){
        // 超出上限：固定删除最早的 15 部（锁定影片受保护，不计入删除）
        var removeCount = FILM_CAP_TRIM;
        // listFilms 已按 updatedAt 倒序，最早的在末尾；先剔除锁定影片
        var candidates = films.filter(function(f){ return !f.locked; });
        var toDelete = candidates.slice(Math.max(0, candidates.length - removeCount));
        if (toDelete.length){
          Promise.all(toDelete.map(function(f){ return deleteFilm(f.id); })).then(function(){
            renderOverview();
            showToast('影片已超过上限 ' + FILM_CAP + ' 部，已自动删除最早的 ' + toDelete.length + ' 部', 'success', 2800);
          }).catch(function(){});
        }
      } else if (films.length >= FILM_CAP_WARN){
        showToast('影片已达 ' + films.length + ' 部（上限 ' + FILM_CAP + '），建议清理较早的缓存', 'info', 2800);
      }
    }).catch(function(){});
  };
  if (delay) setTimeout(run, delay); else run();
}

/* 根据当前配置清理超过阈值未更新的影片 */
function clearExpiredFilms(){
  if (state.autoClear === 'never') return;
  var ms;
  if (state.autoClear === '14d') ms = 14 * 24 * 60 * 60 * 1000;
  else if (state.autoClear === '3d') ms = 3 * 24 * 60 * 60 * 1000;
  else if (state.autoClear === '6h') ms = 6 * 60 * 60 * 1000;
  else return;
  var threshold = Date.now() - ms;
  listFilms().then(function(films){
    var expired = films.filter(function(f){ return !f.locked && (f.updatedAt || 0) < threshold; });
    if (!expired.length) return;
    return Promise.all(expired.map(function(f){ return deleteFilm(f.id); })).then(function(){
      renderOverview();
      showToast('已自动清除 ' + expired.length + ' 条过期缓存', 'success');
    });
  }).catch(function(err){
    // 自动清理失败不打扰用户
    console && console.error && console.error('自动清除缓存失败', err);
  });
}

/* ===== 详情页动态交互：上滑阅读时底图渐变模糊（下拉放大已移除，改为底图自动轮播缓缓放大） ===== */
var detailScrollEl = null, detailBgEl = null;
function initDetailScrollOverlay(){
  detailScrollEl = document.getElementById('detailScroll');
  detailBgEl = document.getElementById('detailBg');
  if (!detailScrollEl || !detailBgEl) return;
  detailScrollEl.addEventListener('scroll', onDetailScroll, { passive: true });
}
/* 滚动驱动的叠加曲线参数（均为「占视口高度的比例」，集中管理便于调参） */
var DETAIL_ALPHA_CAP_AT = 0.35; // 上滑到此比例时，海报色叠加透明度达到封顶值
var DETAIL_GLASS_START_AT = 0.17; // 上滑到此比例时，开始叠加磨砂玻璃
var DETAIL_ALPHA_MAX = 0.6; // 海报色叠加透明度封顶（控制在 0.6：留出 40% 让磨砂模糊透出，过高会盖住模糊）
var DETAIL_GLASS_MAX = 30; // 磨砂玻璃模糊最大值(px)
var DETAIL_EXP_BASE = Math.exp(2.5); // 指数曲线分母预计算，避免每次滚动重算 Math.exp

// 阅读时随滚动更新底图叠加层：① 叠加海报色（指数，35% 封顶）② 磨砂玻璃（25% 起，最大 50px）
function onDetailScroll(){
  if (!detailBgEl || !detailScrollEl) return;
  var sc = detailScrollEl;
  // 归一化进度 p：0（顶部）→ 1（上滑 DETAIL_ALPHA_CAP_AT 视口高度）
  var range = sc.clientHeight * DETAIL_ALPHA_CAP_AT || 320;
  var p = sc.scrollTop / range;
  if (p < 0) p = 0; if (p > 1) p = 1;
  // ① 指数叠加：alpha = MAX * (e^(2.5p) - 1) / (e^2.5 - 1)，起步平缓、后段加速，p=1 时封顶 MAX
  var alpha = DETAIL_ALPHA_MAX * (Math.exp(2.5 * p) - 1) / (DETAIL_EXP_BASE - 1);
  detailBgEl.style.setProperty('--dt-alpha', alpha.toFixed(3));
  // ② 磨砂玻璃：从 DETAIL_GLASS_START_AT 比例起线性增加到 DETAIL_GLASS_MAX
  var gStart = DETAIL_GLASS_START_AT / DETAIL_ALPHA_CAP_AT;
  var glass = Math.max(0, (p - gStart) / (1 - gStart)) * DETAIL_GLASS_MAX;
  if (glass > DETAIL_GLASS_MAX) glass = DETAIL_GLASS_MAX;
  detailBgEl.style.setProperty('--dt-glass', glass.toFixed(1) + 'px');
}

/* ===== 详情页底图自动轮播（仅横版剧照，交叉淡入 + 缓慢放大；对齐 PC 端） ===== */
var detailBgTimer = null;
var detailBgActiveLayer = 0;   /* 0 = #detailPoster，1 = #detailPoster2 */
var detailBgCurrentUrl = '';
var detailBgPool = [];         /* 底图轮播候选池：所有已显示剧照（含真实尺寸 w/h 与横/竖标记） */
var detailVisibleShots = [];    /* 当前已显示的剧照（含真实尺寸 w/h），作为底图轮播候选池 */

/* 停止轮播并复位两层。注意：活动层(#detailPoster)的 backgroundImage 保留不清——
   离开详情页（如进自动化页）再返回时页面不重渲染，清了底图就会消失；
   换影片时 renderFilmDetail 会立即重设新图，故保留无副作用。 */
function stopDetailBgSlideshow(){
  if (detailBgTimer){ clearInterval(detailBgTimer); detailBgTimer = null; }
  detailBgPool = [];
  detailVisibleShots = [];
  detailBgCurrentUrl = '';
  detailBgActiveLayer = 0;
  var p1 = document.getElementById('detailPoster');
  var p2 = document.getElementById('detailPoster2');
  if (p1){ p1.style.transition = 'none'; p1.style.transform = 'scale(1)'; p1.style.opacity = '1'; }
  if (p2){ p2.style.transition = 'none'; p2.style.transform = 'scale(1)'; p2.style.opacity = '0'; p2.style.backgroundImage = ''; }
}
/* 离开详情页：清空剧照运行时缓存（DOM + 已放置元素 + 队列 + 列高），释放看多部片时累积的内存。
   底图轮播池已由 stopDetailBgSlideshow 清空，此处专注剧照区。 */
function clearDetailShotCache(){
  detailFullShots = [];
  detailShotQueueIndex = 0;
  detailShotRevealQueue = [];
  detailShotRevealing = false;
  detailPlacedShotEls = [];
  detailShotCols = [];
  detailShotColH = [0, 0];
  var shotEl = document.getElementById('detailShots');
  if (shotEl) shotEl.innerHTML = '';
}

/* 返回详情页：对保留的底图恢复缓慢放大动画（切换页面时被 stop 复位过） */
function resumeDetailBgZoom(){
  var p1 = document.getElementById('detailPoster');
  if (p1 && p1.style.backgroundImage){
    void p1.offsetWidth;   /* 与上次 scale(1) 隔一次重排，确保过渡生效 */
    p1.style.transition = 'opacity .9s ease, transform 5s ease-out, filter .15s linear';
    p1.style.transform = 'scale(1.1)';
  }
}
/* v487：把底图那个「5 秒缓慢放大」就地冻住。
   它是一整屏带 blur 的图层在做 scale 过渡，时长 5 秒 —— 用户在看完详情页之前点返回，
   过渡多半还在跑，于是滑出动画里每一帧都要重新算一遍模糊，滑到最后那段就掉帧。
   冻结＝读当前缩放值写回内联样式、同时把 scale 过渡摘掉（只留透明度），画面看不出变化；
   等页面滑走之后 stopDetailBgSlideshow 再统一复位成 scale(1)。 */
function freezeDetailBgZoom(){
  var p1 = document.getElementById('detailPoster');
  if (!p1) return;
  var t = '';
  try { t = getComputedStyle(p1).transform; } catch (e) {}
  if (t && t !== 'none') p1.style.transform = t;
  p1.style.transition = 'opacity .9s ease, filter .15s linear';
}

/* 把所有「当前已显示的剧照」纳入底图轮播候选池（横版、竖版都参与切换）。
   点「加载更多」后已显示剧照增多，池子自动扩大；只有 1 张时也持续轮播（切回自身、重新放大），不卡数量门槛。 */
function refreshDetailBgPool(){
  var pool = [];
  var seen = {};
  for (var i = 0; i < detailVisibleShots.length; i++){
    var it = detailVisibleShots[i];
    if (it && it.url && !seen[it.url]){
      seen[it.url] = 1;
      pool.push({ url: it.url, landscape: it.w > it.h * 1.05 });
    }
  }
  detailBgPool = pool;
  if (detailBgTimer) return;     /* 已在轮播，仅更新候选池即可 */
  /* 首次启动：当前显示的初始图立即开始 5 秒缓慢放大 */
  var layers = [document.getElementById('detailPoster'), document.getElementById('detailPoster2')];
  var cur = layers[detailBgActiveLayer];
  if (cur){ cur.style.transition = 'opacity .9s ease, transform 5s ease-out, filter .15s linear'; cur.style.transform = 'scale(1.1)'; }
  detailBgTimer = setInterval(detailBgCrossfade, 5000);
}

/* 缓慢放大 + 交叉淡入：当前图放大到 110% 后，换下一张（下一张从 100% 重新放大） */
function detailBgCrossfade(){
  if (!detailBgPool.length) return;
  var idx;
  do { idx = Math.floor(Math.random() * detailBgPool.length); }
  while (detailBgPool.length > 1 && detailBgPool[idx].url === detailBgCurrentUrl);
  var item = detailBgPool[idx];
  var url = item.url;
  var layers = [document.getElementById('detailPoster'), document.getElementById('detailPoster2')];
  var active = layers[detailBgActiveLayer];
  var inactive = layers[1 - detailBgActiveLayer];
  if (!active || !inactive) return;
  /* 非活动层：先无动画复位到 scale(1)、设新图，强制重排后再淡入 + 缓慢放大到 110% */
  inactive.style.transition = 'none';
  inactive.style.transform = 'scale(1)';
  applyBgImage(inactive, url, item.landscape);   /* 按每张剧照实际横/竖版分别 80% 宽 / 80% 高，居中 */
  void inactive.offsetWidth;           /* 强制重排，确保 opacity/transform 过渡生效 */
  inactive.style.transition = 'opacity .9s ease, transform 5s ease-out, filter .15s linear';
  inactive.style.opacity = '1';
  inactive.style.transform = 'scale(1.1)';
  /* 当前活动层淡出（保留其在放大尾段状态，仅做淡出） */
  active.style.transition = 'opacity .9s ease, filter .15s linear';
  active.style.opacity = '0';
  detailBgActiveLayer = 1 - detailBgActiveLayer;
  detailBgCurrentUrl = url;
}

/* 手机端底图统一按「等比例铺满屏幕 80% 高 + 顶对齐」（横版/竖版都如此，宽度随比例溢出两侧）；缓缓放大时再整体 scale 到 110% */
function applyBgImage(layer, url, landscape){
  if (!layer) return;
  layer.style.backgroundImage = url ? 'url(' + escapeAttr(url) + ')' : '';
  layer.style.backgroundSize = url ? 'auto 80%' : '';
  layer.style.backgroundPosition = 'center top';
}

/* ===== Init（渐进加载：先让启动页绘制，再分步初始化，最后淡出） ===== */
function setSplashStep(text){
  var el = document.getElementById('splashStep');
  if (el && text) el.textContent = text;
}
/* ===== 启动页进度条（RAF 丝滑增长，每秒约 4%） ===== */
var splashBarEl = null, splashRAF = 0, splashT0 = 0, splashDone = false;
function startSplashProgress(){
  splashBarEl = document.getElementById('splashBar');
  if (!splashBarEl) return;
  splashT0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  function frame(){
    if (splashDone || !splashBarEl) return;
    var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var e = (now - splashT0) / 1000;
    var p = (e <= 5) ? (e * 6) : (30 + (e - 5) * 4); // 前 5 秒 6%/s，之后 4%/s
    if (p > 96) p = 96;
    splashBarEl.style.width = p.toFixed(2) + '%';
    splashRAF = requestAnimationFrame(frame);
  }
  splashRAF = requestAnimationFrame(frame);
}
function finishSplashProgress(){
  splashDone = true;
  if (splashRAF) cancelAnimationFrame(splashRAF);
  if (splashBarEl) {
    splashBarEl.style.transition = 'width .5s ease-out'; // 从当前位置快速滑到末尾
    splashBarEl.style.width = '100%';
  }
}
function enterHome(){
  finishSplashProgress();
  /* v453：正常进首页 → 撤掉页面里的兜底计时器，并清掉版本自愈的计数 */
  if (window.__bootDone) { try { window.__bootDone(); } catch (e) {} }
  try { sessionStorage.removeItem('__verfix'); } catch (e) {}
  setTimeout(hideSplash, 1000); // 0.5s 滑到末尾 + 0.5s 停留后再进首页
}
function hideSplash(){
  var s = document.getElementById('splash');
  if (!s) return;
  s.classList.add('hide');
  setTimeout(function(){
    if (s && s.parentNode) s.parentNode.removeChild(s);
    /* 启动页彻底撤掉后，再把「启动期白底」还回去：
       早摘会让底栏后面提前变回应用的灰/黑，跟还在淡出的白启动页打架。
       放在同一帧，底下露出来的就一直是应用自己的底色。 */
    document.documentElement.classList.remove('splashing');
    dismissIosBottomBar();          // v497：进应用这一下把底部浏览器栏收掉
  }, 420);
}

/* ===== v497：进应用时收掉 iOS 底部浏览器栏 =====
   症状：启动页收起、进入首页后，屏幕底部留一条浏览器底栏。
   根因：iOS 15+ 的底栏只在「文档本身向上滚动」时才收起，而本应用所有页面都是
   position:fixed 全屏、滚动都发生在页面内部的 .page-scroll 里 —— 文档高度恒等于
   视口，系统认为页面从没滚动过，栏就再也不收。启动页期间是纯白整屏（.splash::after
   还往下多铺了 200px 白），所以那一阵看不出来，一进应用就露出来了。
   做法：.ios-app 留了 2px 可滚余量（见 ios.css），这里把文档顶到 1px 处，
   系统收到一次真实滚动就收走底栏。页面内容全是 fixed，这 1px 看不出位移；
   内部滚动容器仍是 .page-scroll，到顶到底有 overscroll-behavior 拦着，不会带跑文档。
   只做一次的判断按「文档滚不动」来做：滚不动说明余量没生效（或是主屏 web app 里
   本来就没有这条栏），就别白折腾。 */
var bottomBarDismissed = false;
function dismissIosBottomBar(){
  if (bottomBarDismissed) return;
  var h = document.documentElement;
  if (h.scrollHeight <= window.innerHeight + 1) return;   // 滚不动 → 什么都不做
  bottomBarDismissed = true;
  try { window.scrollTo(0, 1); } catch (e) {}
  /* 键盘弹起/窗口尺寸变化后系统可能把栏带回来，顺手再收一次（只在这一个会话里补） */
  setTimeout(function(){ try { if (window.scrollY < 1) window.scrollTo(0, 1); } catch (e) {} }, 600);
}
// —— 页面 rubber-band 回弹：内容不满屏也能拖，指数阻尼（越拖越慢），松手弹性复位 ——
function enableRubberBand(el){
  if (!el || el._rubberBound) return;
  el._rubberBound = true;
  var startY = 0, dragging = false, axis = 0, active = false;
  function k(){ return el.clientHeight * 0.1; }          // 指数衰减常数（同时是最大位移上限）
  function needRubber(dy){
    var canScroll = el.scrollHeight > el.clientHeight + 1;
    if (!canScroll) return true;                          // 内容不足一屏：任意方向都回弹
    var atTop = el.scrollTop <= 0;
    var atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    if (dy > 0 && atTop) return true;                     // 已到顶仍下拉
    if (dy < 0 && atBottom) return true;                  // 已到底仍上拉
    return false;
  }
  el.addEventListener('touchstart', function(e){
    if (e.touches.length !== 1){ dragging = false; return; }
    startY = e.touches[0].clientY;
    // 底部 15% 区域不触发 rubber-band：起点落在视口底部 15% 内则不进入回弹逻辑（原生滚动照常）
    var vh = window.innerHeight || el.clientHeight;
    dragging = !(startY > vh * 0.85);
    axis = 0; active = false;
  }, { passive: true });
  el.addEventListener('touchmove', function(e){
    if (!dragging) return;
    var dy = e.touches[0].clientY - startY;
    if (axis === 0){
      if (Math.abs(dy) < 6) return;                       // 阈值，避开点击/误触
      axis = 1;                                           // 仅处理纵向
    }
    if (!needRubber(dy)) return;                          // 正常滚动区间交给原生
    if (e.cancelable) e.preventDefault();                 // 接管手势，阻止原生回弹
    active = true;
    var kk = k();
    var o = kk * (1 - Math.exp(-Math.abs(dy) / kk));       // 指数阻尼：位移随距离递增但增速递减
    var off = (dy > 0 ? 1 : -1) * o;
    el.style.transition = 'none';
    el.style.transform = 'translate3d(0,' + off.toFixed(2) + 'px,0)';
  }, { passive: false });
  function release(){
    if (!dragging) return;
    dragging = false;
    if (!active) return;
    active = false;
    el.style.transition = 'transform .55s cubic-bezier(0.34,1.4,0.64,1)';   // 带轻微回弹的弹性复位
    el.style.transform = 'translate3d(0,0,0)';
    setTimeout(function(){ el.style.transition = ''; }, 620);               // 仅清过渡，transform 留原位
  }
  el.addEventListener('touchend', release, { passive: true });
  el.addEventListener('touchcancel', release, { passive: true });
}
function initRubberBand(){
  ['page-home','page-search','page-settings'].forEach(function(pid){
    var sc = document.querySelector('#' + pid + ' .page-scroll');
    if (sc) enableRubberBand(sc);
  });
}

/* ===== iOS 底部浏览器栏自愈（v388）=====
   症状：键盘收起后 iOS 有时不恢复布局视口高度，页面按「缩小后的高度」排版，
   底部留下一条白条 / 底栏常驻不回。
   标准做法（社区验证）：把全屏容器瞬间隐藏再恢复，逼系统重新测量画布高度。
   整个过程一帧内完成；页面底色与缝隙同色（见 ios.css 的 html/body 底色说明），肉眼看不到修复过程。 */
var iosHealTimer = 0;
function iosViewportSelfHeal(){
  if (iosHealTimer){ clearTimeout(iosHealTimer); iosHealTimer = 0; }
  /* 焦点还在输入框里（键盘后收起、或从一个输入框切到另一个）→ 别动：
     隐藏容器会把焦点顶掉，反而打断输入 */
  var ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
  var app = document.querySelector('.ios-app');
  if (!app) return;
  var prev = app.style.display;
  app.style.display = 'none';
  void app.offsetHeight;              // 读一次布局属性 → 强制同步重排，系统重新测量画布高度
  app.style.display = prev;
}
function iosScheduleHeal(delay){
  if (iosHealTimer) return;           // 已排好一次，不重复排
  iosHealTimer = setTimeout(iosViewportSelfHeal, delay == null ? 120 : delay);
}
function initIosBottomBarHeal(){
  /* ① 键盘收起（拖动键盘收起时焦点不会丢，只有视觉视口会弹回）→ 视口恢复的瞬间自愈 */
  var vv = window.visualViewport;
  if (vv && vv.addEventListener){
    vv.addEventListener('resize', function(){
      var shrunk = (window.innerHeight - vv.height) > 80;   // 视口被键盘压缩
      if (!shrunk) iosScheduleHeal(80);
    });
  }
  /* ② 兜底：输入框失焦后补一次。iOS 上失焦先于键盘动画结束，等 ~320ms 再动手 */
  document.addEventListener('focusout', function(e){
    var t = e.target;
    if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA')) return;
    iosScheduleHeal(320);
  });
  /* ③ 防双击误触：连点两下会被 iOS 当成「双击」，触发页面缩放并把底部栏带回来（同一 Bug 的另一种触发方式）。
     吃掉默认行为并顺手自愈一次；输入框内的双击（选词）是正常操作，放行。 */
  document.addEventListener('dblclick', function(e){
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    e.preventDefault();
    iosScheduleHeal(0);
  });
}

/* ===== 底部 tab 栏：跟着滚动距离走（v464 引入，v495 改成真正的「跟随」）=====
   以前是判定式的：同一方向累计 24px 就整条收走（带 .40s 过渡），所以稍微一滑就整条不见。
   现在改成位移跟随 —— 内容往上推多少，栏就往下让多少；滑到「栏高 + 安全区余量」那么多才完全出屏；
   往下滑则按同样的比例原路退回来。手感上栏像是被内容顶着走，而不是开关。
   手势停住 90ms 后吸一下端点，别让它卡在半拉子位置。吸附的门槛**分方向**：
   往下滑时让过 35% 就顺势收走；往上滑时只要退回 30% 以上就整套拉回来 ——
   否则会出现「收起后往回滑一点、又自己缩回去」这种别扭感。
   回到顶部一律完整在位。
   实现只用一条内联 transform（跟手期间 transition:none，吸附时才给曲线），不做逐帧动画；
   滚动事件用捕获阶段挂在 document 上，三个一级页的 .page-scroll 都能收到。 */
var tabbarLastSc = null, tabbarLastTop = 0;
var tabOffset = 0;              // 0 = 完全在位；TAB_TRAVEL = 完全出屏
var TAB_TRAVEL = 96;            // 起手值，运行时按栏高实测覆盖
var TAB_STEP_MAX = 24;          // 往下让的时候单次最多多少 —— 甩动时不至于一帧就跳到底
var TAB_SNAP_MS = 90;           // 停手多久后吸附
var TAB_SNAP_HIDE = 0.35;       // 往下滑：让过 35% 就收走
var TAB_SNAP_SHOW = 0.70;       // 往上滑：退回 30% 以上就露回来
var tabLastDir = 1;             // 最近一次滚动的方向：>0 收、<0 露
var tabSnapTimer = 0;

function tabbarEl(){ return document.getElementById('tabBar'); }
/* 完全出屏要走的距离：栏自身高度 + 46px（底下那段安全区余量，与旧 CSS 的 calc(100% + 46px) 同量） */
function tabbarTravel(tb){ return (tb.offsetHeight || 56) + 46; }
function applyTabbarOffset(off, animate){
  var tb = tabbarEl();
  if (!tb) return;
  TAB_TRAVEL = tabbarTravel(tb);
  if (off < 0) off = 0;
  if (off > TAB_TRAVEL) off = TAB_TRAVEL;
  tabOffset = off;
  /* 跟手时不能有过渡（否则会慢半拍、像在追手指）；吸附时才交给曲线 */
  tb.style.transition = animate ? 'transform .28s cubic-bezier(.32,.72,0,1)' : 'none';
  tb.style.transform = 'translate(-50%, ' + off.toFixed(1) + 'px)';
}
/* 停手后归位：滚动期间不断被重置，所以只在真的停下来时才跑 */
function scheduleTabbarSnap(){
  if (tabSnapTimer) clearTimeout(tabSnapTimer);
  tabSnapTimer = setTimeout(function(){
    tabSnapTimer = 0;
    if (tabOffset <= 0 || tabOffset >= TAB_TRAVEL) return;   // 已经在端点，不用动
    var pct = tabOffset / TAB_TRAVEL;
    var pass = tabLastDir >= 0 ? TAB_SNAP_HIDE : TAB_SNAP_SHOW;
    applyTabbarOffset(pct > pass ? TAB_TRAVEL : 0, true);
  }, TAB_SNAP_MS);
}
/* 切页时复位：新页面一进来栏必须在位，基准点取当前页滚动容器现在的 scrollTop，
   这样切页后第一下滚动就能判方向（否则要等第二次事件才认得出来） */
function resetTabbarScroll(){
  if (tabSnapTimer){ clearTimeout(tabSnapTimer); tabSnapTimer = 0; }
  tabOffset = 0;
  var tb = tabbarEl();
  if (tb){ tb.style.transition = ''; tb.style.transform = ''; }   // 交还给 CSS 基础值
  var page = document.querySelector('.page.active');
  var sc = page ? page.querySelector('.page-scroll') : null;
  tabbarLastSc = sc || null;
  tabbarLastTop = sc ? sc.scrollTop : 0;
}
function initTabbarAutoHide(){
  document.addEventListener('scroll', function(e){
    var sc = e.target;
    if (!sc || !sc.classList || !sc.classList.contains('page-scroll')) return;
    var page = sc.parentNode;
    while (page && page !== document && !(page.classList && page.classList.contains('page'))) page = page.parentNode;
    if (!page || page === document || !page.classList.contains('active')) return;
    if (sc !== tabbarLastSc){ tabbarLastSc = sc; tabbarLastTop = sc.scrollTop; return; }
    var y = sc.scrollTop, dy = y - tabbarLastTop;
    tabbarLastTop = y;
    if (y <= 6){                                   // 回到顶部：一定完整露出来
      if (tabOffset !== 0) applyTabbarOffset(0, true);
      return;
    }
    if (!dy) return;
    tabLastDir = dy > 0 ? 1 : -1;
    /* 1:1 跟随（dy 为正是内容上推 → 栏往下让）。往下让时单次限量，甩动时滑一段而不是瞬移；
       往回露不设上限 —— 手指往回带，栏就该立刻跟回来。 */
    var step = dy;
    if (step > TAB_STEP_MAX) step = TAB_STEP_MAX;
    applyTabbarOffset(tabOffset + step, false);
    scheduleTabbarSnap();
  }, true);
}

function bootApp(){
  // ① 轻量 UI 装配（同步，先把界面骨架画出来）
  // iOS 聚焦 input/textarea 时会滚动 window 把底部浏览器栏带出来；即便已锁死 body，
  // 仍在 focus 后强制把 window 拉回 0，并 rAF 补一次，彻底压制底栏闪现
  document.addEventListener('focusin', function(e){
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
      window.scrollTo(0, 0);
      requestAnimationFrame(function(){ window.scrollTo(0, 0); });
    }
  });
  initIosBottomBarHeal();   // 键盘收起 / 双击后自愈底部浏览器栏
  initTabbarAutoHide();     // 上滑收起 tab 栏、下滑出现
  startSplashProgress();
  /* v453：这一段全是同步的界面装配，任何一个节点取空都会抛错，
     而它一旦抛错整个 bootApp 就断在这里、永远走不到 enterHome —— 启动页就那么停着。
     逐个包住（而不是整体包住）：坏一个不影响其它的初始化。 */
  [setupBigTitle, setWelcome, renderCountryChips, renderGenreChips,
   initNativeSelects, initDetailScrollOverlay, syncAllSelectDisplays,
   populateSettingSelects, updateSubtitleBtn, syncAppUpdateVer].forEach(function(fn){
    try { fn(); } catch (e) { console.warn('[boot]', (fn.name || '?') + ' 失败', e); }
  });
  setInterval(setWelcome, 60000);
  /* 「即将清除」遮罩定时刷新：跨过「剩 1 天」门槛时列表自动点亮遮罩（仅首页可见时，静默无提示） */
  setInterval(function(){
    var home = document.getElementById('page-home');
    if (home && home.classList.contains('active')) renderOverview();
  }, 60000);
  loadPresets().then(function(){ renderCountryChips(); renderGenreChips(); }).catch(function(){});

  // ② 只读「首屏必需」配置（都是本地 IndexedDB，毫秒级）；2.5 秒兜底防单项卡死
  setSplashStep('正在加载配置…');
  var firstPaint = Promise.all([
    getThemeHidden().then(function(h){
      state.themeHidden = !!h;
      if (!state.themeHidden){
        // 启动时若处于普通模式，重置为影片/TMDB
        state.metaSource = 'tmdb';
        state.overviewTab = 'movie';
      }
      updateHiddenBadge();
      updateOverviewTabVisibility();
      applyEditMode();
      syncSearchSourceUI();
      updateSearchPlaceholder();
      syncAdultPhraseRow();
    }).catch(function(){}),
    getAvCoverMask().then(function(v){ state.avCoverMask = !!v; syncAvCoverMaskSwitch(); }).catch(function(){}),
    getAppearance().then(function(m){
      state.appearance = (m === 'dark' || m === 'light' || m === 'auto') ? m : 'auto';
      updateAppearanceDisplay(); setSelectValue('appearanceSelect', state.appearance); applyAppearance(state.appearance);
    }).catch(function(){}),
    getThemeColor().then(function(c){ if (c) applyThemeColor(c, false); }).catch(function(){})
  ]);
  var firstTimeout = new Promise(function(res){ setTimeout(res, 2500); });
  Promise.race([firstPaint, firstTimeout]).then(function(){
    // ③ 首屏配置就绪 → 立刻切页并淡出启动页，不再等全量渲染与其余配置
    switchPage('home');
    switchHomeTab('basic');
    updateOverviewTabVisibility();
    updateState();
    enterHome();
    initRubberBand();
    // ④ 首页内容放到下一帧：先让启动页淡出动画跑起来，渲染不挡进场
    requestAnimationFrame(function(){
      setSplashStep('正在加载影片…');
      try { Promise.resolve(renderOverview()).catch(function(){}); } catch (e) {}
    });
    // ⑤ 其余配置与重活推到后台，避开进场动画（800ms 后启动页已淡出）
    setTimeout(bootBackgroundTasks, 800);
  }).catch(function(){
    // 首屏配置读取异常也不能卡在启动页
    switchPage('home'); switchHomeTab('basic'); enterHome();
    requestAnimationFrame(function(){ try { renderOverview(); } catch (e) {} });
    setTimeout(bootBackgroundTasks, 800);
  });
}

/* 启动后的后台任务：逐项独立、失败互不影响；都不挡进场与首屏渲染 */
function bootBackgroundTasks(){
  getTMDBKey().then(function(k){ state.apiKey = k || ''; }).catch(function(){});
  getAutoClearMode().then(function(m){
    state.autoClear = m || '3d';
    updateAutoClearDisplay(); setSelectValue('autoClearSelect', state.autoClear);
    clearExpiredFilms();   // 内部会按需 renderOverview 补刷
  }).catch(function(){});
  getActivationCode().then(function(c){ state.activationCode = c || ''; updateActivationStatus(); }).catch(function(){});
  getTier().then(function(t){ state.tier = t || ''; updateActivationStatus(); }).catch(function(){});
  getMagnetConfig().then(function(cfg){ if (cfg && cfg.worker) state.magnetWorker = cfg.worker; }).catch(function(){});
  getTranslateConfig().then(function(c){
    state.translateBaseUrl = c.baseUrl || ''; state.translateApiKey = c.apiKey || ''; state.translateModel = c.model || '';
  }).catch(function(){});
  getAdultLoadingPhrases().then(function(list){ currentAdultPhrases = list; }).catch(function(){});
  // 之前登录过 115 → 后台自检 Cookie（结果写入设置页状态行；失效才 toast）
  ensure115Cookie().then(function(c){ if (c) verify115(true); }).catch(function(){});
  // 磁力库文档就绪后再恢复上轮遗留任务，与 openAuto115Page 里的 auto115Resume 互补
  function resumeAuto115(){
    auto115ResetOrphanSteps();
    auto115KickStuck();
  }
  auto115EnsureLibraryDoc().then(resumeAuto115).catch(resumeAuto115);
  /* v539：启动时的 renderCast() 已移除 —— 它只渲染编辑页的演员卡（当时 state.actors 为空、无意义），
     真正打开影片/编辑演员时各处会自己调用（fillForm 等），启动不需要它。 */
  checkFilmCap(700);
}

// 注册启动：等首屏解析完成再执行重活，确保启动页先被绘制（避免白屏）
if (document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', bootApp);
} else {
  requestAnimationFrame(bootApp);
}
document.addEventListener('visibilitychange', function(){
  if (document.hidden) cancelDrag();
  /* v529：从后台切回前台 = 一次「打开 App」→ 焦点区换一批（在首页就立刻重绘，否则等回首页生效） */
  else if (window.HomeHero && window.HomeHero.reshuffle) window.HomeHero.reshuffle();
});

/* —— PWA：Service Worker 离线缓存（仅 HTTPS / localhost 生效；file:// 直接跳过） ——
   v448：改为「缓存优先 + 后台静默更新」。新版本装好后停在 waiting，不自动打断用户；
   设置页出现「发现新版本」按钮，点了才 skipWaiting + 重载（全走缓存，几乎无感知）。 */
var swRegistration = null, swUpdateReady = false, swUpdatePending = false, swLastCheck = 0;
/* v493：刚更新完的记忆 —— 「更新的那一刻装到哪个版本」。
   起因：用户反馈「有时候刚更新了还提示有新版本」。根因是更新那一下没真正装上
   （见 applyAppUpdate 里的空转分支），页面壳于是停在旧版本，而服务器上的 sw.js 已经是新版，
   下一次「检查更新」拿旧壳版本去比就必然报「发现新版本」——同一个版本被反复报成新版本。
   现在把「刚装到的版本」记下来，比对时以它为准，并且在发现「壳比 SW 旧」时自动重载一次。 */
var swArming = false, swTargetVer = 0;
function swMarkJustUpdated(v){
  v = Number(v) || 0;
  if (!v) return;
  try { localStorage.setItem('nfo_sw_just_updated', JSON.stringify({ v: v, at: Date.now() })); } catch (e) {}
}
/* 只采信 10 分钟内的记录：再久就可能是用户真的回退过版本，不能挡住新版本提示 */
function swJustUpdatedTo(){
  try {
    var s = localStorage.getItem('nfo_sw_just_updated');
    if (!s) return 0;
    var o = JSON.parse(s);
    if (!o || !o.v || !o.at) return 0;
    if (Date.now() - o.at > 10 * 60 * 1000) return 0;
    return Number(o.v) || 0;
  } catch (e) { return 0; }
}
function swClearJustUpdated(){
  try { localStorage.removeItem('nfo_sw_just_updated'); } catch (e) {}
}
/* 本地已装好的 SW 缓存桶里最新的版本号（同步不了，返回 Promise；拿不到就回 0） */
function swCacheVerMax(){
  if (!window.caches || !caches.keys) return Promise.resolve(0);
  return caches.keys().then(function(keys){
    var max = 0;
    (keys || []).forEach(function(k){
      var m = String(k).match(/nfo-ios-v(\d+)/);
      if (m) max = Math.max(max, Number(m[1]));
    });
    return max;
  }).catch(function(){ return 0; });
}
function swSupported(){
  return 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
}
function syncAppUpdateRow(){
  /* v492：合并成一行 —— 平时「检查更新 + 当前版本号（蓝、刷新图标）」，
     查到新版并装好后换成「发现新版本 + 点击更新（绿、下载图标）」。 */
  var label = document.getElementById('appUpdateLabel');
  var val = document.getElementById('appUpdateValue');
  var icon = document.getElementById('appUpdateIcon');
  var iCheck = document.getElementById('appUpdateIconCheck');
  var iDown = document.getElementById('appUpdateIconDown');
  if (swUpdateReady){
    if (label) label.textContent = '发现新版本';
    if (val){ val.textContent = '点击更新'; val.style.color = 'var(--accent-fg)'; val.style.fontWeight = '600'; }
    if (icon) icon.style.background = '#34C759';
    if (iCheck) iCheck.style.display = 'none';
    if (iDown) iDown.style.display = '';
  } else {
    if (label) label.textContent = '检查更新';
    if (val){ val.style.color = ''; val.style.fontWeight = ''; }
    if (icon) icon.style.background = '#0A84FF';
    if (iCheck) iCheck.style.display = '';
    if (iDown) iDown.style.display = 'none';
    syncAppUpdateVer();
  }
}
/* v492：这一行点下去做什么，取决于当前状态 —— 有新版本待装就装，否则查一次 */
function onUpdateRowTap(){
  if (swUpdateReady) applyAppUpdate();
  else manualCheckUpdate();
}
function markSwUpdateReady(){
  if (swUpdateReady) return;
  /* v493：装好一个 SW 不等于「有新版本」—— 也可能是装了个更旧的（CDN 抖动、来回注册不同
     ?v= 地址都可能导致）。先向服务器确认版本确实比现在跑的新，否则不提示，
     免得「刚更新完又说有新版本、点了又回去」，来回打转。 */
  var show = function(){
    if (swUpdateReady) return;
    swUpdateReady = true;
    syncAppUpdateRow();
    showToast('有新版本，可在设置里更新', 'success');
  };
  swRemoteVer().then(function(remote){
    var cur = Math.max(Number(window.__SCRIPT_VER || 0), swJustUpdatedTo());
    if (remote && remote <= cur) return;    // 服务器上并没有更新 → 不提示
    show();
  }).catch(show);
}
/* 进设置页时主动比对一次 sw.js（60 秒内不重复），免得非要等下次启动才知道有新版本 */
function swCheckForUpdate(){
  if (!swRegistration || !swRegistration.update) return;
  var now = Date.now();
  if (now - swLastCheck < 60000) return;
  swLastCheck = now;
  swRegistration.update().catch(function(){});
}
/* 让刚装好的 SW 立即接管（controllerchange 里重载） */
function doSwSkipWaiting(reg){
  if (!reg || !reg.waiting){ location.reload(); return; }
  swUpdatePending = true;
  reg.waiting.postMessage({ type: 'SKIP_WAITING' });
}
/* v493：页面壳卡在旧版本的强刷 —— 清掉 SW 缓存再重载，重新从服务器取一整套。
   只在「服务器上已经是新版，但本地根本没有待装的新 SW」时用（说明缓存的 html 本身就是旧的，
   普通重载只会把旧壳再加载一遍，于是又提示「发现新版本」）。一个会话最多做一次，防死循环。 */
function forceShellRefresh(){
  try {
    if (sessionStorage.getItem('nfo_shell_refresh') === '1') return false;
    sessionStorage.setItem('nfo_shell_refresh', '1');
  } catch (e) { return false; }
  var go = function(){ location.reload(); };
  if (!window.caches || !caches.keys){ go(); return true; }
  caches.keys().then(function(keys){
    return Promise.all(keys.map(function(k){ return caches.delete(k); }));
  }).then(go).catch(go);
  return true;
}
/* 盯着这次注册装好：可能现在就在 installing，也可能稍后才 updatefound */
function swArmForApply(reg){
  if (!reg){ location.reload(); return; }
  var done = false;
  var settle = function(){
    if (done || !reg) return;
    if (reg.waiting){ done = true; swArming = false; doSwSkipWaiting(reg); return; }
    /* 已经开始控制页面了（说明这次注册就是当前这版、没有待装的新版）→
       页面还停在旧壳上，普通重载没用，走强刷 */
    if (reg.active && navigator.serviceWorker.controller === reg.active){
      done = true; swArming = false;
      if (!forceShellRefresh()) location.reload();
      return;
    }
    if (reg.installing){
      var w = reg.installing;
      if (!w) return;
      var onState = function(){
        if (w.state === 'installed' && reg.waiting && !done){ done = true; swArming = false; doSwSkipWaiting(reg); }
      };
      if (w.state === 'installed') onState();
      else w.addEventListener('statechange', onState);
    }
  };
  try { reg.addEventListener('updatefound', settle); } catch (e) {}
  settle();
  setTimeout(function(){
    if (done) return;
    if (reg && (reg.waiting || reg.installing)) return;   // 还在装，不打扰
    swArming = false;
    showToast('新版本还没下完，稍后再试', 'error');
  }, 15000);
}
/* 设置页点「发现新版本 / 点击更新」：让 waiting 的 SW 立即接管 → controllerchange 里重载 */
function applyAppUpdate(){
  if (!navigator.serviceWorker){ location.reload(); return; }
  var reg = swRegistration;
  if (reg && reg.waiting){ doSwSkipWaiting(reg); return; }
  /* v476：还在下载也允许点 —— 装好那一刻自动接管并重载，不用用户盯着倒计时再点一次 */
  if (reg && reg.installing){
    showToast('正在下载新版本，装好后自动重启');
    swArmForApply(reg);
    return;
  }
  /* v493：既没有 waiting 也没有 installing —— 老代码在这里直接 location.reload()，
     那一下**等于什么都没更新**：重载回来的还是旧壳，下次进设置页又看见「发现新版本」，
     用户看到的就是「刚更新了还提示有新版本」。改成真的去取一次远端版本、装上再接管。 */
  if (swArming) { showToast('正在下载新版本，装好后自动重启'); return; }
  swArming = true;
  showToast('正在获取新版本…');
  swRemoteVer().then(function(remote){
    if (!remote){ swArming = false; showToast('没读到服务器版本，稍后再试', 'error'); return; }
    swTargetVer = remote;
    return navigator.serviceWorker.register('./sw.js?v=' + remote, { updateViaCache: 'none' }).then(function(r){
      swRegistration = r;
      swUpdateReady = true;
      syncAppUpdateRow();
      swArmForApply(r);
    });
  }).catch(function(){
    swArming = false;
    showToast('新版本下载失败，稍后再试', 'error');
  });
}
/* v476：检查更新重写。原来只调 registration.update()，而 GitHub Pages 对 sw.js 有约 10 分钟
   CDN 缓存，固定地址拿回来的还是旧脚本 —— 刚推送的新版根本查不到。
   现在改成「直接抓一份服务器上的 sw.js（带时间戳，CDN 必然回源），读它的版本号比对」：
   远端比本地新 → 换一个带版本串的脚本地址去注册（新 URL 不在 CDN 缓存里），装好后
   「发现新版本」那行自动出现。 */
var swChecking = false;
/* v491：显示用的版本号改成「2.<次版本>.<补丁>」，补丁只留两位。内部流水号照旧每次 +1
   （sw 缓存键、各 ?v= 强刷串都用它），只是显示换了更慢的节奏：
   490 → 2.4.90，499 → 2.4.99，500 → 2.5.0，599 → 2.5.99，600 → 2.6.0 … */
function appVerText(n){
  n = Number(n) || 0;
  return '2.' + Math.floor(n / 100) + '.' + (n % 100);
}
function syncAppUpdateVer(){
  /* v492：有新版本待装时右侧要显示「点击更新」，不能被版本号盖掉 */
  if (swUpdateReady) return;
  var el = document.getElementById('appUpdateValue');
  var v = window.__SCRIPT_VER || '';
  if (el && v) el.textContent = 'v' + appVerText(v);
}
function swRemoteVer(){
  return fetch('./sw.js?t=' + Date.now(), { cache: 'no-store' })
    .then(function(r){ if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
    .then(function(txt){
      var m = txt.match(/VER\s*=\s*['"](\d+)['"]/) || txt.match(/nfo-ios-v(\d+)/);
      return m ? Number(m[1]) : 0;
    });
}
function manualCheckUpdate(){
  if (!swSupported()){ showToast('当前打开方式不支持检查更新', 'error'); return; }
  if (swChecking) return;
  var shellVer = Number(window.__SCRIPT_VER || 0);
  /* v493：比对基准取「页面壳版本」和「刚更新到的版本」里大的那个。
     刚更新完的那一下，页面壳可能还停在旧版本（新 SW 已装好、旧页面还在跑），
     只拿壳版本去比就会把同一个版本又报一次「发现新版本」。 */
  var just = swJustUpdatedTo();
  var cur = Math.max(shellVer, just);
  swChecking = true;
  var el = document.getElementById('appUpdateValue');
  if (el) el.textContent = '检查中…';
  var finish = function(msg, kind){
    swChecking = false;
    syncAppUpdateVer();          // v492：查完把右侧恢复成版本号（有待装版本时会被 syncAppUpdateRow 覆盖成「点击更新」）
    if (msg) showToast(msg, kind || 'success');
  };
  swRemoteVer().then(function(remote){
    if (!remote){ finish('没读到服务器版本，稍后再试', 'error'); return; }
    if (remote <= cur){
      /* v493：服务器上没更新，但本地 SW 已经比页面壳新 —— 说明上次更新装上了、壳没跟上。
         这时候重载一次就能真的用上新版本；先清掉记录，万一重载后壳还是旧的也不会来回死循环。 */
      if (just > shellVer){
        swClearJustUpdated();
        swChecking = false;
        if (el) el.textContent = '正在应用…';
        showToast('正在应用已下载的新版本');
        setTimeout(function(){ location.reload(); }, 500);
        return;
      }
      finish('已是最新版本 v' + appVerText(cur));
      return;
    }
    finish('发现新版本 v' + appVerText(remote) + '，正在下载');
    swTargetVer = remote;
    // 用新版本号当查询串：这个 URL CDN 没缓存过，一定回源拿到 476 的 sw.js
    navigator.serviceWorker.register('./sw.js?v=' + remote, { updateViaCache: 'none' }).then(function(reg){
      swRegistration = reg;
      swUpdateReady = true;          // 这一行立刻变成「发现新版本 / 点击更新」，点它时若还没装好会提示等一下
      syncAppUpdateRow();
    }).catch(function(){ showToast('新版本下载失败，稍后再试', 'error'); });
  }).catch(function(){ finish('网络异常，检查失败', 'error'); });
}
if (swSupported()){
  window.addEventListener('load', function(){
    /* updateViaCache:'none' —— sw.js 自身也不许走 HTTP 缓存。
       v476：地址再带上版本串。GitHub Pages 对 sw.js 有约 10 分钟 CDN 缓存，
       固定地址会让刚推送的新版在这段时间里发现不了；地址随版本变化后，
       每次发版都是全新 URL，CDN 必然回源，注册时就能直接拿到新版 sw.js。 */
    var swUrl = './sw.js?v=' + (window.__SCRIPT_VER || '0');
    navigator.serviceWorker.register(swUrl, { updateViaCache: 'none' }).then(function(reg){
      swRegistration = reg;
      // 本次打开前就已经装好在 waiting 的新版本
      if (reg.waiting && navigator.serviceWorker.controller) markSwUpdateReady();
      reg.addEventListener('updatefound', function(){
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', function(){
          // installed 且已有旧版在控制 → 这是一次「更新」而非首次安装
          if (nw.state === 'installed' && navigator.serviceWorker.controller) markSwUpdateReady();
        });
      });
    }).catch(function(err){ console.warn('SW 注册失败：', err); });
  });
  /* 只有用户点了更新（skipWaiting 生效）才重载；其它情况一律不打断 */
  navigator.serviceWorker.addEventListener('controllerchange', function(){
    if (!swUpdatePending) return;
    swUpdatePending = false;
    /* v493：重载之前先把「这次装到哪个版本」记下来。万一重载回来的页面壳还是旧的，
       下一次「检查更新」就不会把同一个版本再报一遍「发现新版本」，而是直接自动重载纠正。 */
    var go = function(){ location.reload(); };
    if (swTargetVer){ swMarkJustUpdated(swTargetVer); go(); return; }
    swCacheVerMax().then(function(v){ if (v) swMarkJustUpdated(v); }).catch(function(){}).then(go);
  });
}
// 裁剪框为固定设计：移动/缩放作用于图片本身，手势统一由 cropStage 的 touch/pointer 事件处理；此处不再绑定框的拖拽/缩放

/* 点击非输入区域收起键盘 */
document.addEventListener('pointerdown', function(e){
  var active = document.activeElement;
  if (!active) return;
  var tag = active.tagName.toLowerCase();
  if (tag !== 'input' && tag !== 'textarea') return;
  if (e.target === active || active.contains(e.target)) return;
  active.blur();
}, { passive: true });
window.addEventListener('blur', cancelDrag);
