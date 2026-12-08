const version = new URL(import.meta.url).searchParams.get('v');
const {availableYears, beijingDate, escapeHtml:esc, formatDistance, formatLoad, formatTime} = await import('./journal.mjs' + (version ? '?v=' + version : ''));
const {distanceApplies, sportLabel, summarizeActivities} = await import('./activity-data.mjs' + (version ? '?v=' + version : ''));
const {personalBestEventLabel, personalBestValueText} = await import('./personal-bests.mjs' + (version ? '?v=' + version : ''));

const day = 86400000;
const shift = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * day).toISOString().slice(0, 10);
const monthStart = (year, month) => year + '-' + String(month).padStart(2, '0') + '-01';
const monthEnd = (year, month) => new Date(Date.UTC(Number(year), month, 0)).toISOString().slice(0, 10);
const pretty = date => date.replaceAll('-', '.');
const number = (value, digits = 0) => value === null ? '—' : value.toLocaleString('zh-CN', {maximumFractionDigits:digits});
const distanceText = value => value === null ? '—' : formatDistance(value);
const elevationText = value => value === null ? '—' : formatLoad(value);
const durationLabel = value => value === null ? '未提供' : formatTime(value);
const statusLabels = {
  up:'增加', down:'减少', same:'持平', unavailable:'暂不比较', zero:'上一年为 0',
};
const sportColors = {
  Ride:'#32d05b', VirtualRide:'#56cf9b', EBikeRide:'#32d05b', EMountainBikeRide:'#32d05b',
  MountainBikeRide:'#32d05b', GravelRide:'#80c878', Handcycle:'#32d05b', Velomobile:'#32d05b',
  Run:'#ffc52f', VirtualRun:'#ff9d66', TrailRun:'#f2b84b', Walk:'#f2d839', Hike:'#d7c866',
  Swim:'#64c9f5', Rowing:'#64c9f5', VirtualRow:'#64c9f5', WeightTraining:'#d778ff',
  Workout:'#b88cff', Yoga:'#d778ff', Pilates:'#d778ff', Elliptical:'#d778ff',
};
const otherColor = '#9da69a';
const metricLabels = {
  distanceKm:'距离', durationSeconds:'时长', count:'次数', trainingLoad:'负荷', elevationGain:'爬升',
};

function previousYearDate(date, previousYear) {
  const candidate = previousYear + date.slice(4);
  const parsed = new Date(candidate + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate ? candidate : previousYear + '-02-28';
}

function daysBetween(start, end) {
  if (start > end) return 0;
  return Math.round((Date.parse(end) - Date.parse(start)) / day) + 1;
}

function summarizePeriod(records) {
  const summary = summarizeActivities(records);
  const applicable = records.filter(distanceApplies);
  const elevation = applicable.filter(activity => activity.elevationGain != null);
  return {
    ...summary,
    elevationGain:applicable.length && !elevation.length ? null : elevation.reduce((sum, activity) => sum + activity.elevationGain, 0),
    missingElevation:applicable.length - elevation.length,
    activeDays:new Set(records.map(activity => activity.date)).size,
  };
}

function unknownSummary() {
  return {
    count:null, distanceKm:null, durationSeconds:null, trainingLoad:null, elevationGain:null,
    missingDistance:0, missingLoad:0, missingMetrics:0, missingElevation:0, activeDays:null,
  };
}

function compareMetric(key, current, previous, {currentComplete, previousComplete}) {
  const missingKey = key === 'distanceKm' ? 'missingDistance' : key === 'trainingLoad' ? 'missingLoad' : key === 'elevationGain' ? 'missingElevation' : null;
  if (!previous || !currentComplete || !previousComplete || current[key] === null || previous[key] === null || missingKey && (current[missingKey] || previous[missingKey])) {
    return {key, label:metricLabels[key], status:'unavailable', percent:null, text:statusLabels.unavailable};
  }
  if (previous[key] === 0) return {key, label:metricLabels[key], status:'zero', percent:null, text:statusLabels.zero};
  if (current[key] === previous[key]) return {key, label:metricLabels[key], status:'same', percent:0, text:statusLabels.same};
  const percent = (current[key] - previous[key]) / previous[key] * 100;
  const status = percent > 0 ? 'up' : 'down';
  return {key, label:metricLabels[key], status, percent, text:statusLabels[status] + ' ' + Math.abs(percent).toFixed(1) + '%'};
}

function activityHighlight(records, key, filter = () => true) {
  const candidates = records.filter(activity => filter(activity) && activity[key] !== null && activity[key] !== undefined);
  const activity = candidates.sort((a, b) => b[key] - a[key] || a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''))[0];
  if (!activity) return null;
  return {key, date:activity.date, sport:activity.sport, value:activity[key],
    distanceKm:activity.distanceKm, durationSeconds:activity.durationSeconds, elevationGain:activity.elevationGain,
    stravaUrl:activity.stravaUrl ?? null, activityUrl:activity.activityUrl ?? null};
}

function groupSports(records) {
  const sports = [...new Set(records.map(activity => activity.sport))].map(sport => {
    const selected = records.filter(activity => activity.sport === sport);
    return {sport, label:sportLabel(sport), color:sportColors[sport] ?? otherColor, ...summarizePeriod(selected)};
  }).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'));
  const total = records.length;
  for (const item of sports) item.share = total ? item.count / total * 100 : 0;
  return sports;
}

function visibleSports(sports, records) {
  if (sports.length <= 4) return sports;
  const visible = sports.slice(0, 4);
  const visibleNames = new Set(visible.map(item => item.sport));
  const rest = records.filter(activity => !visibleNames.has(activity.sport));
  return [...visible, {sport:'__other', label:'其他运动', color:otherColor, share:rest.length / records.length * 100, ...summarizePeriod(rest)}];
}

function recordsForYear(personalBests, year, end) {
  const history = Array.isArray(personalBests?.history) ? personalBests.history.slice() : [];
  const latest = new Map();
  const entries = history.sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? '')).map(record => {
    const previousValue = latest.get(record.event)?.value ?? null;
    latest.set(record.event, record);
    return {...record, previousValue};
  }).filter(record => record.date >= year + '-01-01' && record.date <= end);
  const groups = [...new Set(entries.map(record => record.event))].map(event => {
    const items = entries.filter(record => record.event === event);
    const last = items.at(-1);
    return {event, label:personalBestEventLabel(event), value:last.value, valueText:personalBestValueText(event, last.value),
      date:last.date, startTime:last.startTime ?? null, stravaUrl:last.stravaUrl ?? null, activityUrl:last.activityUrl ?? null,
      count:items.length, previousValue:last.previousValue};
  }).sort((a, b) => b.date.localeCompare(a.date) || a.label.localeCompare(b.label, 'zh-CN'));
  return {total:entries.length, projects:groups.length, groups};
}

export function createAnnualReport(data, personalBests, year, today = beijingDate()) {
  if (!/^\d{4}$/.test(year) || !availableYears(data, today).includes(year)) throw new Error('请选择有效的年度回顾。');
  const start = year + '-01-01';
  const fullEnd = year + '-12-31';
  if (start > today) throw new Error('请选择已经开始且在记录范围内的年份。');
  const end = fullEnd < today ? fullEnd : today;
  const asOf = end < data.period.end ? end : data.period.end;
  const records = data.activities.filter(activity => activity.date >= start && activity.date <= asOf).slice().sort((a, b) =>
    a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''));
  const unavailable = data.unavailableActivities.filter(activity => activity.date >= start && activity.date <= asOf).length;
  const pendingDays = daysBetween(asOf < start ? start : shift(asOf, 1), end);
  const unknown = !records.length && Boolean(pendingDays || unavailable);
  const summary = unknown ? unknownSummary() : summarizePeriod(records);
  const ongoing = end < fullEnd;
  const previousYear = String(Number(year) - 1);
  const previousStart = previousYear + '-01-01';
  const previousEnd = ongoing ? previousYearDate(asOf < start ? start : asOf, previousYear) : previousYear + '-12-31';
  const previousAvailable = previousYear >= data.period.start.slice(0, 4) && previousEnd <= data.period.end;
  const previousRecords = previousAvailable ? data.activities.filter(activity => activity.date >= previousStart && activity.date <= previousEnd) : [];
  const previousUnavailable = previousAvailable ? data.unavailableActivities.filter(activity => activity.date >= previousStart && activity.date <= previousEnd).length : 0;
  const previousComplete = previousAvailable && previousStart >= data.period.start && previousEnd <= data.period.end && previousUnavailable === 0;
  const previous = previousAvailable ? summarizePeriod(previousRecords) : null;
  const currentComplete = unavailable === 0;
  const comparisons = Object.fromEntries(Object.keys(metricLabels).map(key => [key, compareMetric(key, summary, previous, {currentComplete, previousComplete})]));
  const unavailableByMonth = new Map();
  for (const activity of data.unavailableActivities.filter(item => item.date >= start && item.date <= asOf)) {
    const key = activity.date.slice(5, 7);
    unavailableByMonth.set(key, (unavailableByMonth.get(key) ?? 0) + 1);
  }
  const months = Array.from({length:12}, (_, index) => {
    const month = index + 1;
    const first = monthStart(year, month);
    const last = monthEnd(year, month);
    const activeEnd = last < asOf ? last : asOf;
    const monthRecords = activeEnd >= first ? records.filter(activity => activity.date >= first && activity.date <= activeEnd) : [];
    const monthUnavailable = unavailableByMonth.get(String(month).padStart(2, '0')) ?? 0;
    const monthPending = first > end ? 0 : daysBetween(shift(activeEnd < first ? first : activeEnd, 1), last < end ? last : end);
    const state = first > end ? 'future' : last <= asOf ? 'recorded' : first <= asOf ? 'partial' : 'pending';
    const monthUnknown = !monthRecords.length && Boolean(monthPending || monthUnavailable);
    return {month, label:String(month).padStart(2, '0'), start:first, end:last, state,
      pendingDays:monthPending, unavailable:monthUnavailable, incomplete:monthPending > 0 || monthUnavailable > 0,
      ...(monthUnknown ? unknownSummary() : summarizePeriod(monthRecords))};
  });
  const rhythmMetric = months.some(item => item.distanceKm !== null) ? 'distanceKm' : 'count';
  const bestMonth = months.filter(item => item.state !== 'future' && item.count > 0).sort((a, b) =>
    (b[rhythmMetric] ?? -1) - (a[rhythmMetric] ?? -1) || b.count - a.count || a.month - b.month)[0] ?? null;
  const sports = groupSports(records);
  const days = new Map();
  for (const activity of records) {
    if (!days.has(activity.date)) days.set(activity.date, []);
    days.get(activity.date).push(activity);
  }
  const busiestDay = [...days].map(([date, items]) => ({date, ...summarizePeriod(items)})).sort((a, b) =>
    b.count - a.count || (b.distanceKm ?? -1) - (a.distanceKm ?? -1) || a.date.localeCompare(b.date))[0] ?? null;
  const highlights = {
    distance:activityHighlight(records, 'distanceKm', distanceApplies),
    duration:activityHighlight(records, 'durationSeconds'),
    elevation:activityHighlight(records, 'elevationGain', distanceApplies),
  };
  const recordSet = recordsForYear(personalBests, year, asOf);
  const retiredGear = (data.gearLibrary?.retired ?? []).filter(item => item.retiredAt.startsWith(year))
    .sort((a, b) => b.retiredAt.localeCompare(a.retiredAt) || a.name.localeCompare(b.name, 'zh-CN'));
  const notes = ['日期按北京时间'];
  if (pendingDays) notes.push(pretty(shift(asOf, 1)) + ' 至 ' + pretty(end) + ' 尚未同步 ' + pendingDays + ' 天，不当作没有运动');
  if (unavailable) notes.push('详情不可读取 ' + unavailable + ' 条，未计入统计');
  if (summary.missingDistance) notes.push('距离未提供 ' + summary.missingDistance + ' 次');
  if (summary.missingElevation) notes.push('爬升未提供 ' + summary.missingElevation + ' 次');
  if (summary.missingLoad) notes.push('负荷未提供 ' + summary.missingLoad + ' 次');
  return {
    year, title:year + ' 年度回顾', start, end, asOf, fullEnd, ongoing, syncedAt:data.syncedAt,
    ...summary, previous:previous ? {start:previousStart, end:previousEnd, ...previous} : null,
    comparisonLabel:ongoing ? '较去年同期' : '较上一年', comparisons,
    months, rhythmMetric, bestMonth, sports, sportGroups:visibleSports(sports, records), busiestDay, highlights,
    records:recordSet, retiredGear, pendingDays, unavailable, notes,
    hasData:Boolean(records.length),
  };
}

export function annualSummary(report, name = '') {
  const owner = name ? name + '，' : '';
  const distance = report.distanceKm === null ? '距离未提供' : '距离 ' + distanceText(report.distanceKm) + ' 公里';
  const sportText = report.sports.map(item => item.label + ' ' + item.count + ' 次').join('，');
  return owner + report.year + ' 年度回顾，' + pretty(report.start) + ' 至 ' + pretty(report.asOf) +
    (report.ongoing ? '，年度进行中' : '') + '。' + distance + '，运动 ' + (report.count ?? '未知') +
    ' 次，活跃 ' + (report.activeDays ?? '未知') + ' 天，累计爬升 ' + elevationText(report.elevationGain) +
    ' 米。' + (sportText ? sportText + '。' : '') + report.notes.join('；') + '。';
}

function comparisonHtml(item, compact = false) {
  const className = 'annual-compare' + (compact ? ' compact' : '') + ' annual-compare-' + item.status;
  return `<span class="${className}" data-status="${item.status}">${esc(item.text)}</span>`;
}

function sceneHead(index, kicker, title) {
  return `<div class="annual-scene-head"><p class="annual-kicker"><span>${index}</span>${esc(kicker)}</p><h2>${esc(title)}</h2></div>`;
}

function noteHtml(report) {
  return report.notes.length ? `<p class="annual-note">${esc(report.notes.join('；'))}。</p>` : '';
}

function monthValue(month, metric) {
  return month[metric] === null ? 0 : month[metric];
}

function highlightCard(label, item, formatter, unit) {
  if (!item) return `<article class="annual-peak-card"><p>${label}</p><strong>未提供</strong><span>本年没有可读取记录</span></article>`;
  const url = item.stravaUrl ?? item.activityUrl;
  const link = url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">查看活动 <span aria-hidden="true">↗</span></a>` : '';
  return `<article class="annual-peak-card"><p>${label}</p><div class="annual-peak-value"><strong>${formatter(item.value)}</strong>${unit ? `<small>${unit}</small>` : ''}</div>
    <span>${pretty(item.date)} · ${esc(sportLabel(item.sport))}</span>${link}</article>`;
}

export function renderAnnualReport(report, {name = '', brand = {name:'', nameZh:''}} = {}) {
  const brandLabel = brand.name ? brand.name.toUpperCase() + (brand.nameZh ? ' / ' + brand.nameZh : '') : '运动日志';
  const countText = report.count === null ? '记录仍未完整' : report.count + ' 次出发';
  const coverLine = report.count === null ? '这一年，记录仍未完整。' : report.count === 0 ? '这一年，暂无运动记录。' : '这一年，' + countText + '。';
  const [coverLead, coverRest] = coverLine.split('，', 2);
  const compareDistance = report.comparisons.distanceKm;
  const rhythmLabel = report.rhythmMetric === 'distanceKm' ? '距离' : '次数';
  const maximum = Math.max(1, ...report.months.map(month => monthValue(month, report.rhythmMetric)));
  const monthList = report.months.map(month => {
    const value = month[report.rhythmMetric];
    const status = month.state === 'future' ? '尚未开始' : month.state === 'pending' ? '未同步' : value === null ? '未提供' : rhythmLabel + ' ' + (report.rhythmMetric === 'distanceKm' ? distanceText(value) + ' 公里' : value + ' 次');
    return `<li>${month.month} 月，${status}${month.pendingDays ? '，未同步 ' + month.pendingDays + ' 天' : ''}${month.unavailable ? '，详情不可读取 ' + month.unavailable + ' 条' : ''}</li>`;
  }).join('');
  const monthBars = report.months.map(month => {
    const value = monthValue(month, report.rhythmMetric);
    const percent = value / maximum * 100;
    const label = month.state === 'future' ? '尚未开始' : month.incomplete ? '数据不完整' : value === null ? '未提供' : (report.rhythmMetric === 'distanceKm' ? distanceText(value) + ' km' : value + ' 次');
    return `<div class="annual-month" data-state="${month.state}"${month.incomplete ? ' data-incomplete="true"' : ''}><span class="annual-month-bar" style="--value:${percent.toFixed(2)}%"></span><span class="annual-month-number">${month.month}</span><span class="sr-only">${month.month} 月，${label}</span></div>`;
  }).join('');
  const comparisonRows = ['durationSeconds', 'count', 'activeDays', 'elevationGain'].map(key => {
    if (key === 'activeDays') return `<div class="annual-stat"><dt>活跃天数</dt><dd>${report.activeDays === null ? '—' : report.activeDays + ' 天'}</dd><p><span class="annual-compare compact" data-status="same">${report.activeDays === null ? '未同步' : '有记录的天数'}</span></p></div>`;
    const item = report.comparisons[key];
    const value = key === 'count' ? (report.count === null ? '—' : report.count + ' 次') : key === 'durationSeconds' ? durationLabel(report.durationSeconds) : elevationText(report.elevationGain) + ' m';
    return `<div class="annual-stat"><dt>${item.label}</dt><dd>${esc(value)}</dd><p>${comparisonHtml(item, true)}</p></div>`;
  }).join('');
  const recordCards = report.records.groups.slice(0, 3).map(record => `<article class="annual-record-card"><p>${esc(record.label)}</p><strong>${esc(record.valueText)}</strong><span>${pretty(record.date)}${record.count > 1 ? ' · 本年刷新 ' + record.count + ' 次' : ''}</span></article>`).join('');
  const retired = report.retiredGear.length ? `<ul class="annual-retired-list">${report.retiredGear.map(item => `<li><span>${esc(item.name)}</span><time datetime="${item.retiredAt}">${pretty(item.retiredAt)} 退役</time><strong>${distanceText(item.distanceKm)} km</strong></li>`).join('')}</ul>` : '<p class="annual-empty-copy">本年没有退役装备。</p>';
  const sportRows = report.sportGroups.map(item => `<li style="--sport-color:${item.color};--sport-share:${item.share.toFixed(2)}%"><div><i aria-hidden="true"></i><span>${esc(item.label)}</span></div><strong>${item.count} 次</strong><small>${item.share.toFixed(1)}%</small><p>${distanceText(item.distanceKm)} km · ${durationLabel(item.durationSeconds)}</p></li>`).join('');
  return `<div class="annual-report" data-year="${report.year}">
    <section class="annual-scene annual-scene-cover" id="annual-cover" aria-labelledby="annual-cover-title">
      <div class="annual-cover-grid"><div><p class="annual-kicker"><span>01</span>年度回顾</p><h1 id="annual-cover-title"><span>${esc(coverLead)}，</span><span>${esc(coverRest)}</span></h1><p class="annual-cover-period">${pretty(report.start)} — ${pretty(report.asOf)}${report.ongoing ? ' · 进行中' : ''}</p></div>
      <p class="annual-cover-year" aria-hidden="true">${report.year}</p></div>
      <div class="annual-cover-footer"><span>${esc(brandLabel)}</span><span>${report.ongoing ? '数据截至 ' + pretty(report.asOf) : '完整年度'}</span></div>
    </section>
    <section class="annual-scene" id="annual-totals" aria-labelledby="annual-totals-title">
      ${sceneHead('02', '总量', '这一年留下什么')}
      <div class="annual-total-hero"><p>有记录的距离</p><div><strong>${distanceText(report.distanceKm)}</strong><small>km</small></div>${comparisonHtml(compareDistance)}</div>
      <dl class="annual-stat-grid">${comparisonRows}</dl>${noteHtml(report)}
    </section>
    <section class="annual-scene" id="annual-rhythm" aria-labelledby="annual-rhythm-title">
      ${sceneHead('03', '节奏', '十二个月，各有速度')}
      <div class="annual-rhythm-head"><p>每月${rhythmLabel}</p>${report.bestMonth ? `<p>最高在 ${report.bestMonth.month} 月</p>` : ''}</div>
      <div class="annual-months" role="img" aria-label="${esc('十二个月' + rhythmLabel + '柱状图')}">${monthBars}</div><ol class="sr-only">${monthList}</ol>
      ${report.bestMonth ? `<p class="annual-rhythm-note">${report.bestMonth.month} 月是全年${rhythmLabel}最高的一月：${report.rhythmMetric === 'distanceKm' ? distanceText(report.bestMonth.distanceKm) + ' km' : report.bestMonth.count + ' 次'}。</p>` : ''}
    </section>
    <section class="annual-scene" id="annual-composition" aria-labelledby="annual-composition-title">
      ${sceneHead('04', '构成', '这一年，如何出发')}
      <div class="annual-sport-bar" aria-hidden="true">${report.sportGroups.map(item => `<i style="--sport-color:${item.color};--sport-share:${item.share.toFixed(2)}%"></i>`).join('')}</div>
      <ul class="annual-sport-list">${sportRows || '<li class="annual-empty-copy">本年没有可读取的运动构成。</li>'}</ul>
    </section>
    <section class="annual-scene" id="annual-peaks" aria-labelledby="annual-peaks-title">
      ${sceneHead('05', '高峰', '最远、最久、爬升最多')}
      <div class="annual-peaks">${highlightCard('最远一次', report.highlights.distance, distanceText, 'km')}${highlightCard('最久一次', report.highlights.duration, value => value === null ? '—' : formatTime(value), '')}${highlightCard('单次爬升', report.highlights.elevation, elevationText, 'm')}</div>
    </section>
    <section class="annual-scene" id="annual-records" aria-labelledby="annual-records-title">
      ${sceneHead('06', '纪录', '这一年的纪录')}
      <div class="annual-record-summary"><p>${report.records.total ? '本年刷新 ' + report.records.total + ' 次纪录，覆盖 ' + report.records.projects + ' 个项目。' : '本年没有新增纪录。'}</p><p>${report.retiredGear.length ? '也有装备在这一年完成使命。' : '训练继续，装备仍在路上。'}</p></div>
      <div class="annual-record-grid">${recordCards || '<p class="annual-empty-copy">本年没有新的个人最佳成绩。</p>'}</div>
      <div class="annual-retired"><h3>退役装备</h3>${retired}</div>
      <button type="button" class="annual-share-cta" data-annual-share>生成 ${report.year} 年度封面</button>
      <p class="annual-share-note">1080 × 1440 PNG，适合保存与分享。</p>
    </section>
  </div>`;
}

export function drawAnnualCover(canvas, report, name = '', brand = {name:'', nameZh:''}) {
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法生成图片。');
  const font = (size, weight) => `${weight} ${size}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`;
  const text = (value, x, y, size, color, weight = 400, width = 936) => {
    ctx.fillStyle = color;
    ctx.font = font(size, weight);
    ctx.fillText(String(value), x, y, width);
  };
  const measure = (value, size, weight = 400) => {
    ctx.font = font(size, weight);
    return ctx.measureText(String(value)).width;
  };
  const brandLabel = brand.name ? brand.name.toUpperCase() + (brand.nameZh ? ' / ' + brand.nameZh : '') : '运动日志';
  const distanceCompare = report.comparisons.distanceKm;
  const fallbackCompare = report.comparisons.count;
  const compare = distanceCompare.status !== 'unavailable' ? distanceCompare : fallbackCompare;
  const compareText = distanceCompare.status !== 'unavailable' ? '距离较去年同期 ' + distanceCompare.text
    : fallbackCompare.status !== 'unavailable' ? '运动次数较去年同期 ' + fallbackCompare.text : distanceCompare.text;
  const maximum = Math.max(1, ...report.months.map(month => monthValue(month, report.rhythmMetric)));
  ctx.fillStyle = '#131313'; ctx.fillRect(0, 0, 1080, 1440);
  ctx.fillStyle = '#fc4c02'; ctx.fillRect(72, 64, 54, 6);
  text(brandLabel, 72, 112, 24, '#b5b5b5', 600, 620);
  text('年度回顾', 840, 112, 24, '#b5b5b5', 600, 168);
  text(report.year, 66, 320, 188, '#f5f5f5', 700, 500);
  text(pretty(report.start) + ' — ' + pretty(report.asOf) + (report.ongoing ? ' · 进行中' : ''), 72, 372, 24, '#b5b5b5', 400, 800);
  ctx.fillStyle = '#353535'; ctx.fillRect(72, 420, 936, 1);
  text('有记录的距离', 72, 492, 24, '#b5b5b5', 500);
  const distance = distanceText(report.distanceKm);
  const distanceWidth = measure(distance, 104, 700);
  text(distance, 68, 610, 104, '#fc4c02', 700, distanceWidth + 1);
  text('km', 68 + distanceWidth + 16, 610, 32, '#b5b5b5', 600, 64);
  text(compareText, 72, 662, 24, compare.status === 'up' ? '#7ddc8b' : compare.status === 'down' ? '#ff9b8f' : '#b5b5b5', 600, 720);
  text(report.ongoing ? '数据截至 ' + pretty(report.asOf) : '完整年度', 842, 662, 22, '#777777', 500, 166);
  ctx.fillStyle = '#353535'; ctx.fillRect(72, 710, 936, 1);
  text('每月' + (report.rhythmMetric === 'distanceKm' ? '距离' : '次数'), 72, 768, 22, '#b5b5b5', 600);
  const step = 936 / 12;
  for (const y of [830, 925, 1020]) {
    ctx.fillStyle = '#242424'; ctx.fillRect(72, y, 936, 1);
  }
  report.months.forEach((month, index) => {
    const value = monthValue(month, report.rhythmMetric);
    const height = value / maximum * 190;
    const x = 72 + index * step + step * .24;
    const width = step * .52;
    if (month.state !== 'future' && value > 0) {
      ctx.fillStyle = month.incomplete ? '#8f3a0e' : '#fc4c02';
      ctx.fillRect(x, 1020 - height, width, height);
    }
    text(String(month.month), 72 + index * step + step / 2 - 7, 1052, 17, '#777777', 500, 28);
  });
  ctx.fillStyle = '#353535'; ctx.fillRect(72, 1092, 936, 1);
  text('活跃天数', 72, 1150, 21, '#b5b5b5', 500);
  text('运动时长', 392, 1150, 21, '#b5b5b5', 500);
  text('累计爬升', 712, 1150, 21, '#b5b5b5', 500);
  text(report.activeDays === null ? '—' : String(report.activeDays), 72, 1218, 48, '#f5f5f5', 700, 250);
  text(durationLabel(report.durationSeconds), 392, 1218, 48, '#f5f5f5', 700, 270);
  text(elevationText(report.elevationGain), 712, 1218, 48, '#f5f5f5', 700, 250);
  text('天', 72 + measure(report.activeDays === null ? '—' : String(report.activeDays), 48, 700) + 9, 1218, 20, '#777777', 500, 40);
  text('m', 712 + measure(elevationText(report.elevationGain), 48, 700) + 9, 1218, 20, '#777777', 500, 40);
  const highlight = report.highlights.distance;
  const record = report.records.groups[0];
  const extra = highlight ? '最远 ' + distanceText(highlight.value) + ' km · ' + pretty(highlight.date) : '本年没有可读取的最远活动';
  text(extra, 72, 1308, 24, '#b5b5b5', 500, 680);
  if (record) text('PB ' + record.label + ' ' + record.valueText, 744, 1308, 22, '#fc4c02', 600, 250);
  ctx.fillStyle = '#353535'; ctx.fillRect(72, 1342, 936, 1);
  text('运动日志 / ' + (name || brand.nameZh || brand.name || '个人记录'), 72, 1396, 21, '#777777', 500, 650);
  text(report.year, 928, 1396, 21, '#777777', 600, 80);
}

export function renderAnnualPage({data, personalBests, profile, brand, today = beijingDate(), assetVersion, favicon}) {
  const years = availableYears(data, today);
  const reports = years.map(year => createAnnualReport(data, personalBests, year, today));
  const report = reports[0];
  const siteTitle = brand.nameZh + '的运动日志';
  const description = profile.location ? profile.location + '，' + report.year + ' 年度运动回顾。' : report.year + ' 年度运动回顾。';
  const options = reports.map(item => `<option value="${item.year}">${item.year} 年</option>`).join('');
  return `<!DOCTYPE html><html lang="zh-CN" data-brand="${esc(brand.name)}" data-brand-zh="${esc(brand.nameZh)}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#131313">
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(report.year + ' 年度回顾 · ' + siteTitle)}"><meta property="og:site_name" content="${esc(brand.name)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website">
<title>${esc(report.year + ' 年度回顾 · ' + siteTitle)}</title><link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(favicon)}"><link rel="stylesheet" href="style.css?v=${assetVersion}"><link rel="stylesheet" href="annual.css?v=${assetVersion}"><script type="module" src="annual.js?v=${assetVersion}"></script></head>
<body class="annual-page"><a class="skip" href="#annual-content">跳转到年度回顾</a>
<header class="annual-topbar"><a class="brand" href="index.html" aria-label="${esc(siteTitle)}，返回运动日志"><span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="brand-text"><span class="brand-en">${esc(brand.name.toUpperCase())}</span><span class="brand-zh">${esc(siteTitle)}</span></span></a>
<div class="annual-top-actions"><label for="annual-year">年份</label><select id="annual-year" aria-label="选择年度">${options}</select><button type="button" data-annual-share>生成年度封面</button></div></header>
<nav class="annual-chapter-nav" aria-label="年度章节"><a href="#annual-cover" data-annual-chapter="annual-cover">01 年份</a><a href="#annual-totals" data-annual-chapter="annual-totals">02 总量</a><a href="#annual-rhythm" data-annual-chapter="annual-rhythm">03 节奏</a><a href="#annual-composition" data-annual-chapter="annual-composition">04 构成</a><a href="#annual-peaks" data-annual-chapter="annual-peaks">05 高峰</a><a href="#annual-records" data-annual-chapter="annual-records">06 纪录</a></nav>
<main id="annual-content">${renderAnnualReport(report, {name:profile.name, brand})}</main>
<footer class="annual-footer"><p>${esc(siteTitle)} · 数据来自 Intervals.icu、Strava、COROS</p><p>同步于 ${esc(data.syncedAt.replace(' +08:00', '').replaceAll('-', '.'))}（北京时间）</p></footer>
<dialog id="annual-share-dialog" class="annual-dialog" aria-labelledby="annual-share-title"><div class="annual-dialog-head"><h2 id="annual-share-title">年度封面</h2><form method="dialog"><button type="submit" aria-label="关闭分享图">关闭</button></form></div>
<p id="annual-share-status" class="annual-share-status" role="status" aria-live="polite"></p><div class="annual-share-preview"><img id="annual-share-image" alt=""></div>
<div class="annual-share-actions"><button type="button" id="annual-share-save" hidden>保存到相册</button><a id="annual-share-download" class="annual-download" download>下载 PNG 图片</a><p>1080 × 1440 像素</p></div></dialog>
<script type="application/json" id="annual-data">${JSON.stringify({name:profile.name, brand, reports}).replaceAll('<','\\u003c')}</script>
<script>document.querySelector('#annual-year').value=${JSON.stringify(report.year)}</script></body></html>`;
}

const isMobile = () => {
  const nav = globalThis.navigator;
  if (!nav) return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || '')) return true;
  return nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1;
};

export function initializeAnnualPage(initial, {name = '', brand = {name:'', nameZh:''}} = {}) {
  const reports = initial.reports ?? [];
  if (!reports.length) return;
  let report = reports[0];
  let objectUrl;
  let imageFile;
  const content = document.getElementById('annual-content');
  const select = document.getElementById('annual-year');
  const dialog = document.getElementById('annual-share-dialog');
  const status = document.getElementById('annual-share-status');
  const image = document.getElementById('annual-share-image');
  const save = document.getElementById('annual-share-save');
  const download = document.getElementById('annual-share-download');
  const buttons = [...document.querySelectorAll('[data-annual-share]')];
  let observer;
  const setActiveChapter = id => {
    for (const link of document.querySelectorAll('[data-annual-chapter]')) {
      const active = link.dataset.annualChapter === id;
      if (active) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current');
      if (active) link.classList.add('active'); else link.classList.remove('active');
    }
  };
  const observe = () => {
    observer?.disconnect();
    if (typeof IntersectionObserver !== 'function') return;
    observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) setActiveChapter(visible.target.id);
    }, {rootMargin:'-35% 0px -45%', threshold:[0, .15, .4, .7]});
    for (const section of content.querySelectorAll('.annual-scene')) observer.observe(section);
  };
  const clearImage = () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
    imageFile = undefined;
    image?.removeAttribute('src');
    download?.removeAttribute('href');
    if (status) status.textContent = '';
  };
  const setReport = (year, {render = true} = {}) => {
    const next = reports.find(item => item.year === year) ?? reports[0];
    report = next;
    if (select) select.value = report.year;
    if (render) content.innerHTML = renderAnnualReport(report, {name, brand});
    document.title = report.year + ' 年度回顾 · ' + (brand.nameZh || brand.name) + '的运动日志';
    document.querySelector('meta[name="description"]')?.setAttribute('content', (report.ongoing ? '年度进行中，' : '') + annualSummary(report));
    const url = new URL(globalThis.location?.href ?? 'annual.html', 'https://pogacha.top/');
    url.searchParams.set('year', report.year);
    if (globalThis.history?.replaceState) globalThis.history.replaceState(null, '', url);
    for (const button of document.querySelectorAll('[data-annual-share]')) button.disabled = !report.hasData;
    clearImage();
    observe();
    setActiveChapter('annual-cover');
  };
  const requested = new URL(globalThis.location?.href ?? 'annual.html', 'https://pogacha.top/').searchParams.get('year');
  const selectedYear = reports.some(item => item.year === requested) ? requested : reports[0].year;
  setReport(selectedYear, {render:selectedYear !== reports[0].year});
  select?.addEventListener('change', () => setReport(select.value));
  const generate = async () => {
    if (!report.hasData) {
      if (status) status.textContent = '本年没有可分享的运动记录。';
      return;
    }
    if (status) status.textContent = '正在生成年度封面…';
    try {
      await document.fonts.ready;
      const canvas = document.createElement('canvas');
      drawAnnualCover(canvas, report, name, brand);
      const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('封面生成失败，请重试。')), 'image/png'));
      clearImage();
      objectUrl = URL.createObjectURL(blob);
      imageFile = typeof File === 'function' ? new File([blob], '运动年报-' + report.year + '-封面.png', {type:'image/png'}) : undefined;
      image.src = objectUrl;
      image.alt = annualSummary(report, name);
      download.href = objectUrl;
      download.download = imageFile?.name || '运动年报-' + report.year + '-封面.png';
      const canShareFile = isMobile() && imageFile && typeof globalThis.navigator?.canShare === 'function' && typeof globalThis.navigator.share === 'function' && globalThis.navigator.canShare({files:[imageFile]});
      save.hidden = !canShareFile;
      download.hidden = Boolean(canShareFile);
      if (status) status.textContent = '年度封面已生成。';
    } catch (error) {
      if (status) status.textContent = error.message || '封面生成失败，请重试。';
    }
  };
  const openShare = () => {
    if (!report.hasData) {
      if (status) status.textContent = '本年没有可分享的运动记录。';
      return;
    }
    if (typeof dialog?.showModal === 'function') dialog.showModal(); else if (dialog) dialog.setAttribute('open', '');
    generate();
  };
  for (const button of buttons) button.addEventListener('click', openShare);
  save?.addEventListener('click', async () => {
    if (!imageFile || typeof globalThis.navigator?.share !== 'function') return;
    try {
      await globalThis.navigator.share({files:[imageFile], title:imageFile.name});
      if (status) status.textContent = '已打开系统分享面板，请选择保存图片。';
    } catch (error) {
      if (error.name === 'AbortError') return;
      save.hidden = true;
      download.hidden = false;
      if (status) status.textContent = '系统保存面板不可用，可下载 PNG 图片。';
    }
  });
}
