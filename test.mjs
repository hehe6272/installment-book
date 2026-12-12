import {test} from 'node:test';import assert from 'node:assert/strict';import {build,validate,totals,today,reminderCalendar,calendarFor,shiftMonth,completionFor,completionMessages} from './public/logic.mjs';
test('三期總額與月底規則',()=>{const x=build(10000,3,'2028-01-31');assert.deepEqual(x.map(r=>r.amount),[3333,3333,3334]);assert.deepEqual(x.map(r=>r.due),['2028-01-31','2028-02-29','2028-03-31']);});
test('前期已繳、回復以及跨方案總覽',()=>{const a={id:'a',name:'相機',total:10000,items:build(10000,3,'2028-01-31',1)};const b={id:'b',name:'筆電',total:20,items:build(20,1,'2028-02-05')};assert.equal(a.items[0].paidAt,today());const t=totals(validate([a,b]));assert.equal(t.remaining,6687);assert.equal(t.open[0].name,'筆電');a.items[1].paidAt=today();assert.equal(totals([a,b]).remaining,3354);a.items[1].paidAt=null;assert.equal(totals([a,b]).remaining,6687);});
test('拒絕無效備份與日期',()=>{assert.throws(()=>build(2,3,'2028-01-31'));assert.throws(()=>build(30,3,'2028-02-31'));assert.throws(()=>validate([{id:'a',name:'相機',total:40,items:build(30,3,'2028-01-31')}]))});
test('行事曆只匯出未繳日期、不包含名稱或金額',()=>{const p={id:'demo',name:'測試私人名稱',total:123,items:build(123,3,'2028-01-31',1)};const out=reminderCalendar([p],'2028-02-01');assert.match(out,/DTSTART:20280229T010000Z/);assert.match(out,/TRIGGER:-P1D/);assert.doesNotMatch(out,/20280131T|測試私人名稱/);assert.equal(reminderCalendar([p],'2028-04-01'),'');});
test('月曆跨年、月底及多筆同日的統計',()=>{
 const a={id:'a',name:'相機',total:10000,items:build(10000,3,'2028-01-31')};
 const b={id:'b',name:'筆電',total:2000,items:build(2000,1,'2028-02-29')};
 a.items[1].paidAt='2028-01-28';
 assert.equal(shiftMonth('2028-01',-1),'2027-12');
 assert.equal(shiftMonth('2028-12',1),'2029-01');
 const m=calendarFor([a,b],'2028-02');
 assert.deepEqual([m.last,m.scheduled,m.paid,m.unpaid],[29,5333,3333,2000]);
 assert.deepEqual(m.days.get('2028-02-29').map(x=>[x.planId,x.term]),[['a',2],['b',1]]);
 assert.equal(totals([a,b]).open[0].planId,'a');
});
test('繳清才產生完成卡、固定祝賀短句及提早繳清日期',()=>{
 assert.equal(completionMessages.length,200);assert.equal(new Set(completionMessages).size,200);
 const p={id:'island',name:'島上旅人',total:10,items:build(10,5,'2026-12-13',0)};
 assert.equal(completionFor(p),null);
 p.items.forEach(r=>r.paidAt='2026-12-13');
 const c=completionFor(p);
 assert.deepEqual([c.start,c.end,c.paid,c.total,c.terms],['2026-12-13','2027-04-13','2026-12-13',10,5]);
 assert.equal(completionFor(p).message,c.message);
 p.items[4].paidAt=null;assert.equal(completionFor(p),null);
});