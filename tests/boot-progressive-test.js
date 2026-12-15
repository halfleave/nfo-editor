/* v539 隔离测试：渐进式启动优化。
   验证三件事：① bootApp 把配置拆成首屏必需 + 后台两组，且 enterHome 不等全量渲染；
   ② 焦点区不再一次性给 8 部全取色；③ 首页评分只读 v2 缓存、不发 /scores 请求。
   纯源码断言 + 函数切片 + stub，不依赖浏览器/IndexedDB/网络。 */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ui = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui-ios.js'), 'utf8');
const hero = fs.readFileSync(path.join(__dirname, '..', 'src', 'home-hero.js'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, extra){
  if (cond){ pass++; console.log('OK   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? '  -> ' + extra : '')); }
}
function slice(src, startMark, endMark){
  const a = src.indexOf(startMark), b = src.indexOf(endMark, a);
  if (a < 0 || b < 0) throw new Error('切片失败: ' + startMark);
  return src.slice(a, b);
}

/* ---- ① bootApp 结构 ---- */
const boot = slice(ui, 'function bootApp(){', '/* 启动后的后台任务');
const bg = slice(ui, 'function bootBackgroundTasks(){', '\n// 注册启动：');

// 首屏必需组：这 4 项必须在 firstPaint 里（它们决定首页视觉，必须先读到）
['getThemeHidden', 'getAvCoverMask', 'getAppearance', 'getThemeColor'].forEach(function(fn){
  const inFirst = boot.indexOf(fn) >= 0 && boot.indexOf(fn) < boot.indexOf('firstTimeout');
  ok('首屏必需配置在启动读: ' + fn, inFirst);
});
// 其余配置必须在后台组，不在首屏组
['getTMDBKey', 'getActivationCode', 'getTier', 'getMagnetConfig', 'getTranslateConfig', 'ensure115Cookie'].forEach(function(fn){
  const onlyBg = bg.indexOf(fn) >= 0 && boot.indexOf(fn) < 0;
  ok('非必需配置移到后台: ' + fn, onlyBg);
});
// enterHome 在首屏配置就绪后就调用，且早于首屏渲染调用（排除 setInterval 里那处 renderOverview）
const enterAt = boot.indexOf('enterHome();');
const renderAt = boot.indexOf('Promise.resolve(renderOverview())');
ok('enterHome 先于 renderOverview（先进页面再加载）', enterAt >= 0 && renderAt >= 0 && enterAt < renderAt, enterAt + ' vs ' + renderAt);
// 首屏超时从 5 秒降到 2.5 秒
ok('首屏兜底超时 2.5 秒', boot.indexOf('setTimeout(res, 2500)') >= 0);
// 不再有旧的 6 秒 renderOverview 阻塞兜底
ok('移除旧 6 秒渲染阻塞', boot.indexOf('setTimeout(fin, 6000)') < 0);
// 磁力库孤儿任务恢复在后台
ok('孤儿任务恢复在后台组', bg.indexOf('auto115ResetOrphanSteps()') >= 0 && boot.indexOf('auto115ResetOrphanSteps()') < 0);

/* ---- ② 焦点区取色：启动不再全量 ---- */
const renderHero = slice(hero, 'function renderHero(pool){', 'function applyIdx(i){');
// 旧的 list.forEach(ensureAmb) 全量取色已移除
ok('焦点区移除启动时 8 部全量取色', renderHero.indexOf('list.forEach(function(f){\n      ensureAmb') < 0);
// 当前这一部仍由 applyIdx 按需取色
const applyIdx = slice(hero, 'function applyIdx(i){', 'function go(i){');
ok('applyIdx 仍按当前部取色', applyIdx.indexOf('ensureAmb(f)') >= 0);
ok('applyIdx 仍按当前部取评分', applyIdx.indexOf('loadScores(') >= 0);

/* ---- ③ 首页评分：只读 v2 缓存，不发请求 ---- */
const loadScores = slice(hero, 'function loadScores(f, el){', 'function renderRows(films){');
ok('首页评分用 v2 缓存 key（与详情页一致）', loadScores.indexOf('detailRatings:v2:') >= 0);
ok('首页评分不再 fetch /scores', loadScores.indexOf('fetch(') < 0 && loadScores.indexOf('/scores') < 0);
ok('首页评分不再写缓存（统一由详情页写）', loadScores.indexOf('idbPut') < 0);
// scoreTried 去重变量已清理
ok('清理无用 scoreTried 变量', hero.indexOf('scoreTried') < 0);

/* ---- ④ 真跑一遍 loadScores：有缓存就填、无缓存不请求 ---- */
const ctx = {
  state: { tier: 'full' },
  DETAIL_RATINGS_TTL: 999999,
  detailRatingsHtml: function(d){ return d && d.ok ? '<span>' + d.label + '</span>' : ''; },
  idbGet: function(store, key){ return Promise.resolve(ctx._store[key]); },
  escapeHtml: function(x){ return String(x); },
  console,
  _store: {},
  _fakeEl: { isConnected: true, getAttribute: function(){ return 'f1'; }, innerHTML: '' },
};
const dataOf = function(f){ return f.data || {}; };
ctx.dataOf = dataOf;
// loadScores 依赖 dataOf / isTvFilm / yearOf / detailRatingsHtml，补最小实现
ctx.isTvFilm = function(){ return false; };
ctx.yearOf = function(){ return '2024'; };
vm.createContext(ctx);
vm.runInContext('var f1 = { id: "f1", title: "片名" };', ctx);
vm.runInContext(loadScores.replace('function loadScores(f, el){', 'function loadScores(f, el){'), ctx);

const key = 'detailRatings:v2:f1:片名|2024';
ctx._store[key] = { ts: Date.now(), data: { ok: true, label: '8.5' } };
ctx.loadScores({ id: 'f1', data: { title: '片名' } }, ctx._fakeEl);
setTimeout(function(){
  ok('有缓存时填入评分 HTML', ctx._fakeEl.innerHTML.indexOf('8.5') >= 0, ctx._fakeEl.innerHTML);
  // 无缓存：不请求、不报错、innerHTML 不变
  ctx._fakeEl.innerHTML = '';
  delete ctx._store[key];
  ctx.loadScores({ id: 'f1', data: { title: '片名' } }, ctx._fakeEl);
  setTimeout(function(){
    ok('无缓存时不请求、保持空白', ctx._fakeEl.innerHTML === '');
    console.log('--- pass=' + pass + ' fail=' + fail);
    process.exit(fail ? 1 : 0);
  }, 30);
}, 30);
