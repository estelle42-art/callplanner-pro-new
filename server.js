const express = require('express');
const path = require('path');
const app = express();
app.use(express.json());

const UNITS = 8;
const AGENTS_PER_UNIT = 12;

const TEL_SLOTS = [
  {code:'T1', label:'T1 (9h–11h)'},
  {code:'T2', label:'T2 (10h30–12h30)'},
  {code:'T3', label:'T3 (12h30–14h30)'},
  {code:'T4', label:'T4 (14h–16h)'},
  {code:'T5', label:'T5 (15h–17h)'}
];
const CHAT_SLOTS = [
  {code:'L1', label:'L1 (9h–11h)'},
  {code:'L2', label:'L2 (10h30–12h30)'},
  {code:'L3', label:'L3 (12h30–14h30)'},
  {code:'L4', label:'L4 (14h–16h)'},
  {code:'L5', label:'L5 (15h–17h)'}
];

const agents = [];
for (let u=1; u<=UNITS; u++) {
  for (let i=1; i<=AGENTS_PER_UNIT; i++) {
    const id = (u-1)*AGENTS_PER_UNIT + i;
    agents.push({ id, name:`Agent${id}`, unit:u, live_chat: id % 3 === 0 });
  }
}

function buildPlanning() {
  const planning = [];
  for (let u=1; u<=UNITS; u++) {
    const unitAgents = agents.filter(a=>a.unit===u);
    const unit = { unite:`Unité ${u}`, tranches:[] };
    for (let i=0;i<5;i++) {
      unit.tranches.push({
        telephone: TEL_SLOTS[i].label,
        agents_tel: unitAgents.map(a=>a.name),
        livechat: CHAT_SLOTS[i].label,
        agents_chat: unitAgents.filter(a=>a.live_chat).map(a=>a.name)
      });
    }
    planning.push(unit);
  }
  return planning;
}
let planning = buildPlanning();

const needs = {};
for (let u=1; u<=UNITS; u++) {
  needs[u] = {};
  TEL_SLOTS.forEach((slot, idx)=>{
    needs[u][slot.code] = { tel_required: 8, chat_required: 3, chat_slot: CHAT_SLOTS[idx].code };
  });
}

let wishes = [];
let alerts = [];
let audits = [];

function recomputeAlerts() {
  alerts = [];
  for (let u=1; u<=UNITS; u++) {
    const unitPlan = planning[u-1];
    unitPlan.tranches.forEach(tr => {
      const slotCodeTel = tr.telephone.slice(0,2);
      const slotCodeChat = tr.livechat.slice(0,2);
      const need = needs[u][slotCodeTel];
      const telCount = tr.agents_tel.length;
      const chatCount = tr.agents_chat.length;
      if (telCount < need.tel_required) {
        alerts.push({ id: alerts.length+1, unit: u, type:'understaff_tel',
          message:`Sous-couverture TEL ${slotCodeTel} – besoin ${need.tel_required}, actuel ${telCount}`,
          created_at: new Date().toISOString() });
      }
      if (chatCount < need.chat_required) {
        alerts.push({ id: alerts.length+1, unit: u, type:'understaff_chat',
          message:`Sous-couverture CHAT ${slotCodeChat} – besoin ${need.chat_required}, actuel ${chatCount}`,
          created_at: new Date().toISOString() });
      }
    });
  }
}
recomputeAlerts();

app.get('/api/agents', (req,res)=> res.json({ agents }));
app.get('/api/planning', (req,res)=> res.json({ planning }));
app.get('/api/needs', (req,res)=> res.json({ needs }));

app.post('/api/needs', (req,res)=>{
  const { unit, telCode, tel_required, chat_required } = req.body;
  if (!needs[unit] || !needs[unit][telCode]) return res.status(400).json({error:'Unité ou plage inexistante'});
  if (typeof tel_required === 'number') needs[unit][telCode].tel_required = tel_required;
  if (typeof chat_required === 'number') needs[unit][telCode].chat_required = chat_required;
  audits.push({ id: audits.length+1, who:'manager', action:'update_needs',
    details:{ unit, telCode, tel_required, chat_required }, date_iso:new Date().toISOString() });
  recomputeAlerts();
  res.json({ ok:true, needs });
});

app.get('/api/wishes', (req,res)=> res.json({ wishes }));
app.post('/api/wishes', (req,res)=>{
  const { agentId, fromSlot, toSlot } = req.body;
  const ag = agents.find(a=>a.id===agentId);
  if (!ag) return res.status(400).json({error:'Agent introuvable'});
  const wish = { id:wishes.length+1, agentId, agentName: ag.name, unit: ag.unit,
    from: fromSlot, to: toSlot, status:'pending', date_iso:new Date().toISOString(), handledBy:null };
  wishes.push(wish);
  alerts.push({ id: alerts.length+1, unit: ag.unit, type:'wish_pending',
    message:`Demande de ${ag.name} : ${fromSlot} → ${toSlot}`, created_at:new Date().toISOString() });
  audits.push({ id: audits.length+1, who: ag.name, action:'wish_create', details:wish, date_iso:new Date().toISOString() });
  res.json({ ok:true, wish });
});

app.post('/api/wishes/handle', (req,res)=>{
  const { id, action, manager } = req.body;
  const w = wishes.find(x=>x.id===id);
  if (!w) return res.status(400).json({error:'Demande introuvable'});
  w.status = (action==='approve') ? 'approved' : 'rejected';
  w.handledBy = manager || 'manager';
  alerts = alerts.filter(a=>!(a.type==='wish_pending' && a.message.includes(w.agentName)));
  audits.push({ id: audits.length+1, who: w.handledBy, action:`wish_${w.status}`, details:w, date_iso:new Date().toISOString() });
  res.json({ ok:true, wish:w });
});

app.get('/api/alerts', (req,res)=> res.json({ alerts }));
app.get('/api/audits', (req,res)=> res.json({ audits }));

app.get('/api/stats', (req,res)=>{
  let telCovered=0, telNeeded=0, chatCovered=0, chatNeeded=0;
  for (let u=1; u<=UNITS; u++) {
    const unitPlan = planning[u-1];
    unitPlan.tranches.forEach((tr,i)=>{
      const telCode = ['T1','T2','T3','T4','T5'][i];
      telCovered += tr.agents_tel.length;
      telNeeded += needs[u][telCode].tel_required;
      chatCovered += tr.agents_chat.length;
      chatNeeded += needs[u][telCode].chat_required;
    });
  }
  const stats = {
    total_agents: agents.length,
    wishes_pending: wishes.filter(w=>w.status==='pending').length,
    alerts_active: alerts.length,
    tel_coverage_pct: telNeeded ? Math.round(100*telCovered/telNeeded) : 100,
    chat_coverage_pct: chatNeeded ? Math.round(100*chatCovered/chatNeeded) : 100
  };
  res.json({ stats });
});

app.use('/', express.static(path.join(__dirname, 'public')));
const PORT = process.env.PORT || 4000;
app.listen(PORT, ()=> console.log('✅ CallPlanner PRO (8 unités × 12) prêt sur port', PORT));
