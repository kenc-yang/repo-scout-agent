import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseRepositories, runModelAgent } from './agent.mjs';
const key = process.env.LLM_API_KEY, base = process.env.LLM_BASE_URL || 'https://api.openai.com/v1', model = process.env.LLM_MODEL || 'gpt-4.1-mini';
const files = new Set(['index.html','style.css','app.mjs','agent.mjs','fixtures.mjs']); let active = false;
export function createApp({ complete, request } = {}) {
  return createServer(async (req,res) => {
    const json = (status, payload) => { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff'}); res.end(JSON.stringify(payload)); };
    try {
      const path = new URL(req.url,'http://localhost').pathname;
      if (path === '/api/health') return json(200,{modelConfigured:Boolean(key || complete)});
      if (path === '/api/agent' && req.method === 'POST') {
        if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(403,{error:'Origin rejected'});
        if (!key && !complete) return json(503,{error:'请在本地 .env 配置模型密钥'});
        if (active) return json(429,{error:'已有任务执行中'});
        let body=''; for await (const chunk of req) { body+=chunk; if(Buffer.byteLength(body)>12000) return json(413,{error:'请求过大'}); }
        let input; try { input=JSON.parse(body); } catch { return json(400,{error:'无效 JSON'}); }
        if (!Array.isArray(input.repos) || input.repos.some(r=>typeof r!=='string') || typeof input.goal!=='string' || !input.goal.trim() || input.goal.length>1200) return json(400,{error:'参数无效'});
        let repos; try { repos=parseRepositories(input.repos.join('\n')); } catch(error) { return json(400,{error:error.message}); }
        active=true; const controller=new AbortController(); res.on('close',()=>controller.abort()); const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(90000)]);
        try {
          const completion = complete || (async (messages,tools,signal) => {
            const response=await fetch(`${base.replace(/\/$/,'')}/chat/completions`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},body:JSON.stringify({model,messages,tools,temperature:0.1,max_tokens:1800}),signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
            if(!response.ok) throw new Error('模型服务请求失败'); return (await response.json()).choices?.[0]?.message;
          });
          const data=await runModelAgent({repos,goal:input.goal,complete:completion,request,signal}); return json(200,data);
        } catch(error) { if(!res.destroyed) json(502,{error:error.message}); }
        finally {active=false;} return;
      }
      const file=path==='/'?'index.html':path.slice(1); if(req.method!=='GET'||!files.has(file)) return json(404,{error:'Not found'});
      const content=await readFile(new URL(file,import.meta.url)); res.writeHead(200,{'Content-Type':file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css':'text/javascript','X-Content-Type-Options':'nosniff'});res.end(content);
    } catch {if(!res.headersSent)json(500,{error:'内部错误'});else res.end();}
  });
}
if(process.argv[1]===fileURLToPath(import.meta.url))createApp().listen(Number(process.env.PORT)||4174,'127.0.0.1',()=>console.log('Scout: http://127.0.0.1:'+(process.env.PORT||4174)));
