import {test} from 'node:test';import assert from 'node:assert/strict';import worker,{convertDates} from './worker.mjs';
test('台灣上午九點、日期去重、排除已處理時段',()=>{
 const n=Date.parse('2026-12-13T00:05:00Z');assert.deepEqual(convertDates(['2026-12-13','2026-12-13','2026-12-12'],n),[Date.parse('2026-12-13T01:00:00Z')]);
 assert.deepEqual(convertDates(['2026-12-13'],n,Date.parse('2026-12-13T01:00:00Z')),[]);
 assert.throws(()=>convertDates(['2026-12-32'],n));assert.throws(()=>convertDates(['2042-12-01'],n));
});
test('拒絕跨站與缺少裝置憑證的修改',async()=>{
 assert.equal((await worker.fetch(new Request('https://worker.example/sync',{method:'POST',headers:{origin:'https://other.example'}}),{})).status,403);
 assert.equal((await worker.fetch(new Request('https://worker.example/sync',{method:'POST',headers:{origin:'https://installment-book.pages.dev'}}),{PUSH_PAIR:'x',PUSH_PUBLIC:'x',PUSH_PRIVATE:'x'})).status,401);
 assert.equal((await worker.fetch(new Request('https://worker.example/config'),{})).status,503);
});