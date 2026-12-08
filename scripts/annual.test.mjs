import test from 'node:test';
import assert from 'node:assert/strict';
import {annualSummary, createAnnualReport, drawAnnualCover, initializeAnnualPage, renderAnnualPage, renderAnnualReport} from '../docs/annual.mjs';

const activity = (date, values = {}) => ({
  date, startTime:'08:00:00', sport:'Ride', distanceKm:10, durationSeconds:3600,
  elevationGain:100, trainingLoad:30, stravaUrl:'https://www.strava.com/activities/1',
  activityUrl:'https://intervals.icu/activities/i1', ...values,
});
const fixture = (activities = [], values = {}) => ({
  period:{start:'2022-01-01', end:'2026-12-05'},
  syncedAt:'2026-12-05 16:00:00 +08:00',
  activities, unavailableActivities:[], gearLibrary:{active:[],retired:[]}, ...values,
});
const bests = (history = []) => ({source:'Intervals.icu', syncedAt:'2026-12-05T04:00:00.000Z', records:[], history});
const today = '2026-12-08';

test('进行中年度只统计已同步日期，并与上一年相同月日比较', () => {
  const data = fixture([
    activity('2025-12-05', {distanceKm:40, durationSeconds:3600}),
    activity('2025-12-06', {distanceKm:99, durationSeconds:3600}),
    activity('2026-01-02', {distanceKm:10, durationSeconds:3600}),
    activity('2026-12-05', {distanceKm:20, durationSeconds:7200}),
    activity('2026-12-06', {distanceKm:1000, durationSeconds:1000}),
  ]);
  const report = createAnnualReport(data, bests(), '2026', today);
  assert.equal(report.start, '2026-01-01');
  assert.equal(report.end, today);
  assert.equal(report.asOf, '2026-12-05');
  assert.equal(report.ongoing, true);
  assert.equal(report.count, 2);
  assert.equal(report.distanceKm, 30);
  assert.equal(report.pendingDays, 3);
  assert.equal(report.previous.end, '2025-12-05');
  assert.equal(report.previous.distanceKm, 40);
  assert.equal(report.comparisons.distanceKm.status, 'down');
  assert.match(report.comparisons.distanceKm.text, /25\.0%/);
  const completed = createAnnualReport(data, bests(), '2025', today);
  assert.equal(completed.ongoing, false);
  assert.equal(completed.asOf, '2025-12-31');
  assert.equal(completed.count, 2);
});

test('闰日比较回退到上一年 2 月 28 日，无上一年时不输出比较', () => {
  const data = fixture([activity('2024-02-29')], {period:{start:'2024-01-01', end:'2024-02-29'}});
  const report = createAnnualReport(data, bests(), '2024', '2024-02-29');
  assert.equal(report.previous, null);
  assert.equal(report.comparisons.distanceKm.status, 'unavailable');
  const leap = fixture([activity('2024-02-29'), activity('2023-02-28')], {period:{start:'2023-01-01', end:'2024-02-29'}});
  assert.equal(createAnnualReport(leap, bests(), '2024', '2024-02-29').previous.end, '2023-02-28');
});

test('月份保留未来、未同步与不完整状态，最高月份按可读距离选择', () => {
  const data = fixture([
    activity('2026-01-03', {distanceKm:10}),
    activity('2026-02-03', {distanceKm:30}),
    activity('2026-02-04', {distanceKm:20}),
    activity('2026-12-05', {distanceKm:5}),
  ], {period:{start:'2026-01-01', end:'2026-12-05'}});
  const report = createAnnualReport(data, bests(), '2026', today);
  assert.equal(report.months.length, 12);
  assert.equal(report.months[0].state, 'recorded');
  assert.equal(report.months[1].distanceKm, 50);
  assert.equal(report.months[11].state, 'partial');
  assert.equal(report.months[11].pendingDays, 3);
  assert.equal(report.bestMonth.month, 2);
  assert.equal(report.rhythmMetric, 'distanceKm');
});

test('无记录但有未同步或受限记录时不伪造零运动', () => {
  const data = fixture([], {period:{start:'2026-01-01', end:'2026-02-01'}, unavailableActivities:[{date:'2026-02-01'}]});
  const report = createAnnualReport(data, bests(), '2026', '2026-02-10');
  assert.equal(report.count, null);
  assert.equal(report.distanceKm, null);
  assert.equal(report.activeDays, null);
  assert.equal(report.pendingDays, 9);
  assert.equal(report.unavailable, 1);
  assert.match(report.notes.join(' '), /尚未同步/);
  assert.match(report.notes.join(' '), /详情不可读取 1 条/);
});

test('运动构成最多显示四类并合并其他，力量训练不计距离缺失', () => {
  const data = fixture([
    ...Array.from({length:5}, (_, index) => activity('2026-01-0' + (index + 1), {sport:'Ride'})),
    ...Array.from({length:4}, (_, index) => activity('2026-02-0' + (index + 1), {sport:'Run'})),
    activity('2026-03-01', {sport:'Hike'}),
    activity('2026-03-02', {sport:'VirtualRide'}),
    activity('2026-03-03', {sport:'WeightTraining', distanceKm:null, sets:10}),
  ]);
  const report = createAnnualReport(data, bests(), '2026', today);
  assert.equal(report.sports.length, 5);
  assert.equal(report.sportGroups.length, 5);
  assert.equal(report.sportGroups.at(-1).label, '其他运动');
  assert.equal(report.sportGroups.at(-1).count, 1);
  assert.equal(report.missingDistance, 0);
});

test('高峰同值按日期稳定排序，并汇总年度纪录与退役装备', () => {
  const data = fixture([
    activity('2026-03-02', {distanceKm:80, durationSeconds:7200, elevationGain:500}),
    activity('2026-03-01', {distanceKm:80, durationSeconds:8000, elevationGain:900}),
  ], {gearLibrary:{active:[], retired:[
    {name:'旧车 A', type:'Bike', distanceKm:1200, retiredAt:'2026-10-31'},
    {name:'旧车 B', type:'Bike', distanceKm:800, retiredAt:'2025-10-31'},
  ]}});
  const history = [
    {sport:'Ride', event:'cp5', value:240, date:'2025-12-01', startTime:'12:00:00', activityUrl:'https://intervals.icu/activities/i1', stravaUrl:'https://www.strava.com/activities/1'},
    {sport:'Ride', event:'cp5', value:250, date:'2026-01-01', startTime:'12:00:00', activityUrl:'https://intervals.icu/activities/i2', stravaUrl:'https://www.strava.com/activities/2'},
    {sport:'Ride', event:'cp5', value:260, date:'2026-02-01', startTime:'12:00:00', activityUrl:'https://intervals.icu/activities/i3', stravaUrl:'https://www.strava.com/activities/3'},
    {sport:'Ride', event:'cp10', value:220, date:'2026-03-01', startTime:'12:00:00', activityUrl:'https://intervals.icu/activities/i4', stravaUrl:'https://www.strava.com/activities/4'},
  ];
  const report = createAnnualReport(data, bests(history), '2026', today);
  assert.equal(report.highlights.distance.date, '2026-03-01');
  assert.equal(report.highlights.elevation.date, '2026-03-01');
  assert.equal(report.highlights.duration.date, '2026-03-01');
  assert.equal(report.records.total, 3);
  assert.equal(report.records.projects, 2);
  assert.equal(report.records.groups.find(group => group.event === 'cp5').value, 260);
  assert.deepEqual(report.retiredGear.map(item => item.name), ['旧车 A']);
});

test('六幕内容、摘要和文本转义保持完整', () => {
  const data = fixture([activity('2026-01-01', {sport:'Ride<script>', distanceKm:12.34})]);
  const report = createAnnualReport(data, bests(), '2026', today);
  const html = renderAnnualReport(report, {name:'名<script>', brand:{name:'Pogacha', nameZh:'波咖茶'}});
  for (const id of ['annual-cover','annual-totals','annual-rhythm','annual-composition','annual-peaks','annual-records']) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /Ride&lt;script&gt;/);
  assert.doesNotMatch(html, /Ride<script>/);
  assert.match(annualSummary(report, '名<script>'), /2026 年度回顾/);
  assert.match(html, /生成 2026 年度封面/);
});

test('年度封面固定为 1080×1440，并绘制年份、距离和缺失状态', () => {
  const texts = [];
  const canvas = {getContext:() => ({
    font:'', fillStyle:'', fillRect() {},
    measureText:value => ({width:String(value).length * 8}),
    fillText(value) {texts.push(String(value));},
  })};
  const report = createAnnualReport(fixture([activity('2026-01-01', {distanceKm:123.45})]), bests(), '2026', today);
  drawAnnualCover(canvas, report, '测试', {name:'Pogacha', nameZh:'波咖茶'});
  assert.equal(canvas.width, 1080);
  assert.equal(canvas.height, 1440);
  assert.ok(texts.includes('2026'));
  assert.ok(texts.includes('123.45'));
  assert.ok(texts.includes('km'));
  const missing = createAnnualReport(fixture([], {period:{start:'2026-01-01', end:'2026-12-05'}}), bests(), '2026', today);
  texts.length = 0;
  drawAnnualCover(canvas, missing);
  assert.ok(texts.includes('—'));
  assert.equal(texts.includes('0'), false);
});

test('年度页包含所有年份、六幕默认内容和分享对话框', () => {
  const data = fixture([activity('2026-01-01'), activity('2025-01-01')]);
  const profile = {name:'测试用户', location:'安徽，合肥', stravaUrl:'https://www.strava.com/athletes/42'};
  const html = renderAnnualPage({data, personalBests:bests(), profile, brand:{name:'Pogacha',nameZh:'波咖茶'}, today, assetVersion:'abc123', favicon:'<svg></svg>'});
  assert.match(html, /<option value="2026">2026 年<\/option><option value="2025">2025 年<\/option>/);
  assert.match(html, /id="annual-cover-title"/);
  assert.match(html, /id="annual-share-dialog"/);
  assert.match(html, /src="annual.js\?v=abc123"/);
  assert.match(html, /href="style.css\?v=abc123"/);
  assert.match(html, /href="annual.css\?v=abc123"/);
});

test('直接打开指定年份时重绘内容并同步地址栏', () => {
  const previousDocument = globalThis.document;
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value:'', textContent:'', innerHTML:'', hidden:false, src:'', alt:'',
      addEventListener() {}, removeAttribute(name) {delete this[name];}, setAttribute(name, value) {this[name] = value;},
      querySelectorAll() {return [];}, showModal() {},
    });
    return elements.get(id);
  };
  let replaced;
  globalThis.document = {
    title:'', getElementById:element, querySelectorAll() {return [];},
    querySelector(selector) {return selector.startsWith('meta') ? {setAttribute(name, value) {this[name] = value;}} : null;},
  };
  Object.defineProperty(globalThis, 'location', {value:{href:'https://example.test/annual.html?year=2025'}, configurable:true});
  globalThis.history = {replaceState(_state, _title, url) {replaced = url;}};
  const data = fixture([activity('2026-01-01'), activity('2025-01-01')]);
  const initial = {
    name:'测试用户', brand:{name:'Pogacha', nameZh:'波咖茶'},
    reports:['2026', '2025'].map(year => createAnnualReport(data, bests(), year, today)),
  };
  try {
    initializeAnnualPage(initial, {name:initial.name, brand:initial.brand});
    assert.equal(element('annual-year').value, '2025');
    assert.match(element('annual-content').innerHTML, /data-year="2025"/);
    assert.match(String(replaced), /year=2025/);
  } finally {
    globalThis.document = previousDocument;
    if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
    delete globalThis.history;
  }
});

test('年度封面在手机端提供保存，在桌面端提供下载', async t => {
  const previousDocument = globalThis.document;
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const elements = new Map();
  const shareButton = {disabled:false, events:{}, addEventListener(name, callback) {this.events[name] = callback;}};
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      value:'', textContent:'', innerHTML:'', hidden:false, src:'', alt:'',
      addEventListener() {}, removeAttribute(name) {delete this[name];}, setAttribute(name, value) {this[name] = value;},
      querySelectorAll() {return [];}, showModal() {},
    });
    return elements.get(id);
  };
  const ctx = {font:'', fillStyle:'', fillRect() {}, measureText:value => ({width:String(value).length * 8}), fillText() {}};
  globalThis.document = {
    title:'', getElementById:element, querySelectorAll(selector) {return selector === '[data-annual-share]' ? [shareButton] : [];},
    querySelector(selector) {return selector.startsWith('meta') ? {setAttribute() {}} : null;},
    createElement:() => ({getContext:() => ctx, toBlob:callback => callback(new Blob(['png'], {type:'image/png'}))}),
    fonts:{ready:Promise.resolve()},
  };
  Object.defineProperty(globalThis, 'location', {value:{href:'https://example.test/annual.html?year=2026'}, configurable:true});
  Object.defineProperty(globalThis, 'navigator', {value:{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148', platform:'iPhone', canShare:() => true, share:async () => {}}, configurable:true});
  globalThis.history = {replaceState() {}};
  const data = fixture([activity('2026-01-01')]);
  const initial = {name:'测试用户', brand:{name:'Pogacha', nameZh:'波咖茶'}, reports:[createAnnualReport(data, bests(), '2026', today)]};
  try {
    initializeAnnualPage(initial, {name:initial.name, brand:initial.brand});
    await shareButton.events.click();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(element('annual-share-save').hidden, false);
    assert.equal(element('annual-share-download').hidden, true);
    assert.match(element('annual-share-image').alt, /2026 年度回顾/);
  } finally {
    globalThis.document = previousDocument;
    if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
    if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator);
    delete globalThis.history;
  }
});
