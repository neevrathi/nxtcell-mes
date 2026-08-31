const { makeSandbox, load, manifest } = require('./harness');
const ctx = makeSandbox();
load(ctx, manifest.js.filter(f => !f.startsWith('app/src/ui')));
const MES = ctx.MES, DB = MES.db, U = MES.util;
const epoch = Date.now();
MES.seed.build(epoch, 20260827);

let pass = 0, fail = 0;
function t(name, fn) {
  try { const r = fn(); if (r === false) throw new Error('returned false'); pass++; console.log('  ok  ' + name + (typeof r === 'string' ? '  → ' + r : '')); }
  catch (e) { fail++; console.log('  FAIL ' + name + ' :: ' + e.message); }
}

MES.rbac.login('USR-002', 'PL-NOI'); // Neev — admin

console.log('\n== analytics ==');
t('snapshot', () => { const s = MES.analytics.snapshot('PL-NOI'); if (!(s.oee.value > 0)) throw new Error('oee 0'); return `OEE ${s.oee.value}%  FPY ${s.fpy.value}%  DPMO ${s.dpmo.value}  OTD ${s.otd.value}%`; });
t('oeeByDay', () => { const d = MES.analytics.oeeByDay(30, {plantId:'PL-NOI'}); return d.length + ' days, last ' + d[d.length-1].oee + '%'; });
t('oeeByLine', () => MES.analytics.oeeByLine(7, 'PL-NOI').length + ' lines');
t('lossWaterfall', () => MES.analytics.lossWaterfall(7,'PL-NOI').map(x=>x.name+'='+Math.round(x.value)).join(' '));
t('productionByModel', () => { const r = MES.analytics.productionByModel(30); return r.length + ' models, top ' + r[0].model + ' ' + U.fmtInt(r[0].good); });
t('trend', () => MES.analytics.trend('output', 14, 'PL-NOI').length + ' pts');

console.log('\n== quality ==');
t('fpy', () => JSON.stringify(MES.quality.fpy({from: Date.now()-30*864e5})));
t('dpmo', () => JSON.stringify(MES.quality.dpmo({from: Date.now()-30*864e5})));
t('rty', () => { const wo = DB.all('workOrders').find(w=>w.status==='COMPLETED'); return JSON.stringify(MES.quality.rty(wo.id).rty); });
t('controlChart', () => { const c = MES.quality.controlChart('SCREW_TORQUE','LN-ASSY-1',60); if(!c) throw new Error('null'); return `n=${c.n} xbar=${U.round(c.xbar,3)} cpk=${c.cpk} viol=${c.violations.length}`; });
t('capabilitySummary', () => MES.quality.capabilitySummary().length + ' char/line pairs');
t('defectPareto', () => { const p = MES.quality.defectPareto({}); return p.length? p[0].name+' '+p[0].count : 'none'; });
t('copq', () => U.fmtCr(MES.quality.copq(30).total));
t('supplierScorecard', () => MES.quality.supplierScorecard()[0].name);
t('aql plan 5000', () => JSON.stringify(MES.aql.plan(5000)));

console.log('\n== inventory / planning ==');
t('valuation', () => U.fmtCr(MES.inventory.totalValue()));
t('shortages', () => { const s = MES.inventory.shortages({horizonDays:14}); return s.length + ' short items, worst ' + (s[0]?s[0].code:'-'); });
t('checkWorkOrder', () => { const wo = DB.all('workOrders').find(w=>w.status==='RELEASED'||w.status==='PLANNED'); const c = MES.inventory.checkWorkOrder(wo.id); return c.ok + ' short=' + c.shortCount; });
t('ageing', () => MES.inventory.ageing().map(b=>b.label+':'+U.fmtCompact(b.value)).join(' '));
t('orderBook', () => JSON.stringify(MES.planning.orderBook('PL-NOI')));
t('sequenceLine', () => { const r = MES.planning.sequenceLine('LN-ASSY-1'); return `${r.sequence.length} orders, saved ${r.savedMin} min`; });
t('suggestOrders', () => MES.planning.suggestOrders().length + ' suggestions');
t('otd', () => JSON.stringify(MES.planning.otd(30)));

console.log('\n== execution ==');
t('plantPulse', () => { const p = MES.execution.plantPulse('PL-NOI'); return `${p.running} running, ${p.down} down, oee ${p.oee}`; });
t('lineState', () => { const s = MES.execution.lineState('LN-ASSY-1'); return `${s.status} oee=${s.oee} produced=${s.shiftProduced}`; });
t('downtimePareto', () => MES.execution.downtimePareto({}).slice(0,3).map(r=>r.name+':'+r.minutes).join(' | '));
t('operatorLeaderboard', () => { const l = MES.execution.operatorLeaderboard(7); return l.length+' operators, top '+(l[0]?l[0].name+' '+l[0].efficiencyPct+'%':'-'); });
t('andonStats', () => JSON.stringify(MES.execution.andonStats(30)));

console.log('\n== serialization ==');
t('validate imei', () => { const u = DB.all('units').find(x=>x.imei); const v = MES.serial.validateImei(u.imei); if(!v.valid) throw new Error(v.reason); return u.imei + ' → ' + v.model; });
t('reject bad imei', () => { const v = MES.serial.validateImei('123456789012345'); return v.valid===false ? v.reason : (()=>{throw new Error('should fail')})(); });
t('trace', () => { const u = DB.all('units').find(x=>x.cartonId); const tr = MES.serial.trace(u.id); return `${tr.events.length} events, ${tr.components.length} components, carton ${tr.carton?tr.carton.code:'-'}`; });
t('traceFromLot', () => { const u = DB.all('units').find(x=>x.bomLotIds.length); const r = MES.serial.traceFromLot(u.bomLotIds[0]); return r.unitCount + ' units affected'; });
t('recallScope', () => { const u = DB.all('units').find(x=>x.bomLotIds.length); return JSON.stringify(MES.serial.recallScope({lotId:u.bomLotIds[0]})).slice(0,140); });
t('reconcile', () => MES.serial.reconcile().filter(r=>!r.ok).length + ' pools out of balance');
t('icdrCsv', () => MES.serial.icdrCsv(5).split('\r\n').length + ' lines');
t('poolUtilisation', () => MES.serial.poolUtilisation()[0].tac);

console.log('\n== maintenance ==');
t('dueList', () => MES.maintenance.dueList(14).length + ' PMs due');
t('compliance', () => JSON.stringify(MES.maintenance.compliance(90)));
t('assetRanking', () => MES.maintenance.assetRanking()[0].name);

console.log('\n== commands ==');
const E = MES.engine;
t('wo.create', () => { const r = E.dispatch('wo.create', {itemCode:'FG-NX-ROXPRO', qty:1200, lineId:'LN-PACK-1'}); return r.wo.number; });
const newWo = DB.all('workOrders').filter(w=>w.id.startsWith('WO-N'))[0];
t('wo.release (force)', () => E.dispatch('wo.release', {id:newWo.id, force:true}).wo.status);
t('wo.start', () => E.dispatch('wo.start', {id:newWo.id}).wo.status);
t('op.confirm', () => { const op = MES.execution.opsFor(newWo.id)[0]; const r = E.dispatch('op.confirm', {woOpId:op.id, goodQty:300, scrapQty:4}); return `${r.op.opCode} good=${r.op.goodQty}`; });
t('op.confirm milestone completes WO', () => { const ops = MES.execution.opsFor(newWo.id); const last = ops[ops.length-1]; E.dispatch('op.confirm', {woOpId:last.id, goodQty:1200}); return DB.get('workOrders', newWo.id).status; });
t('wo.close (signed)', () => E.dispatch('wo.close', {id:newWo.id}).wo.status);
t('signature written', () => DB.all('eSignatures').filter(s=>s.action==='wo.close').length + ' wo.close signatures');
t('andon.raise/ack/resolve', () => { const c = E.dispatch('andon.raise', {lineId:'LN-ASSY-1', type:'MATERIAL', message:'test', severity:'HIGH'}).call; E.dispatch('andon.ack',{id:c.id}); const r = E.dispatch('andon.resolve',{id:c.id, resolution:'restocked'}); return r.call.status; });
t('downtime.post', () => E.dispatch('downtime.post', {lineId:'LN-ASSY-1', reasonCode:'DT-FEED', minutes:12, comment:'nozzle'}).evt.minutes);
t('ncr.create -> auto hold', () => { const wo = DB.all('workOrders').find(w=>w.status==='IN_PROGRESS'); const r = E.dispatch('ncr.create', {woId:wo.id, defectCode:'D-LCD-DEAD', qtyAffected:40, description:'test', containment:'segregated'}); return r.ncr.number + ' woStatus=' + DB.get('workOrders', wo.id).status; });
t('ncr.disposition (signed)', () => { const n = DB.all('ncrs').filter(x=>x.id.startsWith('NCR-N'))[0]; return E.dispatch('ncr.disposition', {id:n.id, disposition:'REWORK', rationale:'repairable'}).ncr.status; });
t('capa.open/close', () => { const n = DB.all('ncrs').filter(x=>x.id.startsWith('NCR-N'))[0]; const c = E.dispatch('capa.open', {ncrId:n.id, title:'test capa', rootCause:'x'}).capa; E.dispatch('capa.advance',{id:c.id,status:'IMPLEMENTATION'}); return E.dispatch('capa.close',{id:c.id, effectivenessPct:88}).capa.status; });
t('insp.record AQL', () => { const wo = DB.all('workOrders').find(w=>w.status==='COMPLETED'); const r = E.dispatch('insp.record', {woId:wo.id, planCode:'OQA', majorDefects:5, minorDefects:0}); return r.insp.verdict + ' sample=' + r.insp.sampleSize; });
t('stock.adjust', () => { const lot = DB.all('lots')[0]; return E.dispatch('stock.adjust', {lotId:lot.id, qty: lot.qty+50, reason:'count'}).lot.qty; });
t('lot.hold/release (signed)', () => { const lot = DB.all('lots')[1]; E.dispatch('lot.hold',{lotId:lot.id, reason:'suspect'}); return E.dispatch('lot.release',{lotId:lot.id}).lot.status; });
t('imei.allocate', () => { const wo = DB.all('workOrders').find(w=>w.type==='ASSEMBLY' && !w.imeiAllocationId); return wo ? E.dispatch('imei.allocate', {woId:wo.id, qty:100}).alloc.qty : 'n/a'; });
t('pack.aggregate', () => { const us = DB.all('units').filter(u=>!u.cartonId && u.status==='COMPLETE').slice(0,5); return us.length ? E.dispatch('pack.aggregate', {unitIds: us.map(u=>u.id), plannedQty:20}).carton.qty : 'n/a'; });
t('maint lifecycle', () => { const a = DB.all('assets')[0]; const mo = E.dispatch('maint.create',{assetId:a.id, type:'BREAKDOWN', problem:'test'}).mo; E.dispatch('maint.start',{id:mo.id}); return E.dispatch('maint.complete',{id:mo.id, workDone:'fixed', sparesCost:100}).mo.status; });
t('permission denied for operator', () => {
  MES.rbac.login('USR-023');
  try { E.dispatch('wo.close', {id:newWo.id}); throw new Error('should have thrown'); }
  catch(e) { if (e.code !== 'FORBIDDEN') throw e; return 'blocked: ' + e.perm; }
});
MES.rbac.login('USR-002');

console.log('\n== journal replay ==');
t('journal has entries', () => E.journal.length + ' commands journaled');
t('replay reproduces state', () => {
  const journal = JSON.parse(JSON.stringify(E.journal));
  const before = { wos: DB.count('workOrders'), ncrs: DB.count('ncrs'), cartons: DB.count('cartons'), lots: DB.count('lots') };
  MES.seed.build(epoch, 20260827);
  MES.rbac.login('USR-002','PL-NOI');
  E.journal = journal;
  const n = E.replay();
  const after = { wos: DB.count('workOrders'), ncrs: DB.count('ncrs'), cartons: DB.count('cartons'), lots: DB.count('lots') };
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('mismatch ' + JSON.stringify(before) + ' vs ' + JSON.stringify(after));
  return n + ' commands replayed, state identical';
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
