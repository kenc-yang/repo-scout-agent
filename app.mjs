import { parseRepositories, runWorkflow, reportMarkdown } from './agent.mjs?v=20261207.3';
import { snapshot } from './fixtures.mjs?v=20261207.3';
const $ = s => document.querySelector(s); let controller, report = '', rows = new Map(); const cache = new Map();
const sampleRepos = [...new Set(snapshot.map(item => item.repo))];
async function cachedFetch(url, options) { const item = cache.get(url); if (item && Date.now() - item.time < 300000) return new Response(item.body, { status: 200 }); const response = await fetch(url, options); if (response.ok) cache.set(url, { body: await response.clone().text(), time: Date.now() }); return response; }
function onEvent(event) {
  const id = `${event.repo}/${event.tool}`; let row = rows.get(id);
  if (!row) { row = document.createElement('div'); rows.set(id, row); $('#trace').append(row); }
  row.className = `trace-row ${event.status}`; const title = document.createElement('strong'), status = document.createElement('span'), note = document.createElement('p');
  title.textContent = event.tool; status.textContent = event.status === 'done' ? `完成 ${event.ms !== undefined ? event.ms + 'ms' : ''}` : event.status === 'error' ? '未取得' : '执行中…'; note.textContent = [event.repo, event.message].filter(Boolean).join(' · '); row.replaceChildren(title, status, note);
}
function renderCards(results) {
  $('#cards').replaceChildren();
  for (const item of results.filter(r => r.tool === 'repo_metadata' && r.data)) {
    const card = document.createElement('article'), title = document.createElement('h3'), text = document.createElement('p'), meta = document.createElement('small'), link = document.createElement('a');
    card.className = 'repo-card'; link.href = `https://github.com/${item.repo}`; link.target = '_blank'; link.rel = 'noreferrer'; link.textContent = `${item.repo} ↗`; title.append(link); text.textContent = item.data.description; meta.textContent = `${item.data.language || '未知'} / ${item.data.license} / ★ ${item.data.stars ?? '—'}`; card.append(title, text, meta); $('#cards').append(card);
  }
}
$('#mode').onchange = () => {
  const sample = $('#mode').value === 'sample'; $('#repos').readOnly = sample;
  if (sample) $('#repos').value = sampleRepos.join('\n');
  $('#mode-note').textContent = sample ? '展示 2026-12-07 读取的公开仓库快照，仓库列表固定，本次不发送网络请求。可切换实时模式查询其他仓库。' : $('#mode').value === 'model' ? '模型自主选择只读工具，最多 5 轮、9 次工具调用，密钥仅在本地服务端。' : '公开 API 无需密钥，有匿名限流。读取结果在内存缓存 5 分钟。';
};
$('#run').onsubmit = async event => {
  event.preventDefault(); let repos;
  try { repos = $('#mode').value === 'sample' ? sampleRepos : parseRepositories($('#repos').value); } catch (error) { $('#notice').textContent = error.message; return; }
  controller = new AbortController(); rows = new Map(); $('#trace').replaceChildren(); $('#cards').replaceChildren(); report = ''; $('#report').textContent = '调研进行中…'; $('#notice').textContent = ''; $('#start').disabled = true; $('#cancel').disabled = false; $('#download').disabled = true; $('#progress').textContent = 'RUNNING';
  const mode = $('#mode').value; $('#mode').disabled = true;
  try {
    let results;
    if (mode === 'sample') { results = structuredClone(snapshot); for (const r of results) onEvent({ repo:r.repo, tool:r.tool, status:'done' }); report = '# 离线示例快照（非实时数据）\n\n' + reportMarkdown(repos, results, $('#goal').value); }
    else if (mode === 'model') {
      const response = await fetch('./api/agent', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ repos, goal:$('#goal').value }), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(100000)]) });
      const payload = await response.json(); if (!response.ok) throw new Error(payload.error || '模型执行失败'); results = payload.results; report = payload.report; for (const r of results) onEvent({ repo:r.repo, tool:r.tool, status:r.error ? 'error' : 'done', message:r.error });
    } else { results = await runWorkflow(repos, { request:cachedFetch, signal:AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]), onEvent }); report = reportMarkdown(repos, results, $('#goal').value); }
    renderCards(results); $('#report').textContent = report; const failures = results.filter(r => r.error).length; $('#progress').textContent = failures ? `PARTIAL / ${failures} ERRORS` : 'COMPLETE'; $('#download').disabled = false;
    if (failures) $('#notice').textContent = '部分资料未取得，详见执行轨迹。可使用离线示例体验。';
  } catch (error) { $('#progress').textContent = controller.signal.aborted ? 'STOPPED' : 'FAILED'; $('#notice').textContent = controller.signal.aborted ? '已停止本次调研。' : error.message; $('#report').textContent = '未生成完整报告，可检查执行轨迹后重试。'; }
  finally { $('#start').disabled = false; $('#cancel').disabled = true; $('#mode').disabled = false; }
};
$('#cancel').onclick = () => controller?.abort();
$('#mode').value = 'sample'; $('#mode').onchange();
$('#download').onclick = () => { const url = URL.createObjectURL(new Blob([report], {type:'text/markdown;charset=utf-8'})); const link = document.createElement('a'); link.href = url; link.download = 'repo-scout-report.md'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
if (['localhost','127.0.0.1'].includes(location.hostname)) fetch('./api/health').then(r => r.ok ? r.json() : null).then(data => { if (data?.modelConfigured) $('#mode option[value=model]').disabled = false; }).catch(() => {});
