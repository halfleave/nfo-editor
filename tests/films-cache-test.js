/* v540 隔离测试：影片列表内存缓存（读命中 / 写入失效 / 浅拷贝防污染）。
   不依赖浏览器/IndexedDB，抽取 ui-ios.js 的缓存相关函数 + stub idb 层。 */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'ui-ios.js'), 'utf8');
function slice(startMark, endMark){
  const a = src.indexOf(startMark);
  const b = src.indexOf(endMark, a);
  if (a < 0 || b < 0) throw new Error('切片失败: ' + startMark + ' -> ' + endMark);
  return src.slice(a, b);
}
// 从 var _filmsCache 声明切到去重合并注释之前，覆盖 invalidate/saveFilm/loadFilm/deleteFilm/listFilms
const code = slice('var _filmsCache = null;', '/* —— 搜索结果保存时跨源去重合并 —— */');

let getAllCalls = 0, putCalls = 0;
const filmA = { __type: 'film', id: 'A', title: 'A片', updatedAt: 200, data: {} };
const filmB = { __type: 'film', id: 'B', title: 'B片', updatedAt: 100, data: {} };
const cfg = { __type: 'cfg', id: 'x' };   // 非影片记录，应被过滤

let nowCalls = 0;
const ctx = {
  console,
  _filmsCache: null,
  NfoCore: { filmKey: (id) => 'film:' + id },
  idbGetAll: () => { getAllCalls++; return Promise.resolve([filmA, filmB, cfg]); },
  idbPut: () => { putCalls++; return Promise.resolve(); },
  idbGet: () => Promise.resolve(filmA),
  idbDelete: () => Promise.resolve(),
  auto115Key: (id) => 'auto115:' + id,
  auto115Doc: null,
  auto115ExecDoc: null,
  auto115ReleaseLock: () => {},
  auto115Now: () => Date.now(),
};
vm.createContext(ctx);
vm.runInContext(code, ctx);

let pass = 0, fail = 0;
function ok(name, cond, extra){
  if (cond){ pass++; console.log('OK   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra ? '  -> ' + extra : '')); }
}

(async () => {
  // 1. 首次读取：全量读库一次，过滤非影片、按 updatedAt 降序
  let films = await ctx.listFilms();
  ok('首次读取触发一次 idbGetAll', getAllCalls === 1, 'calls=' + getAllCalls);
  ok('过滤掉非影片记录', films.length === 2, 'len=' + films.length);
  ok('按更新时间降序（A 在前）', films[0].id === 'A' && films[1].id === 'B');

  // 2. 缓存命中：第二次读不再触发 idbGetAll
  films = await ctx.listFilms();
  ok('二次读取命中缓存，不再读库', getAllCalls === 1, 'calls=' + getAllCalls);

  // 3. 浅拷贝：对返回数组 sort/reverse 不污染缓存
  films.reverse();
  const again = await ctx.listFilms();
  ok('返回数组是浅拷贝，reverse 不污染缓存', again[0].id === 'A', 'first=' + again[0].id);

  // 4. 保存影片后缓存失效，下次读重新读库
  await ctx.saveFilm(filmA);
  ok('saveFilm 写入一次 idbPut', putCalls === 1, 'puts=' + putCalls);
  ok('saveFilm 后缓存已清空', ctx._filmsCache === null);
  await ctx.listFilms();
  ok('失效后读取重新触发 idbGetAll', getAllCalls === 2, 'calls=' + getAllCalls);

  console.log('--- pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
