import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoster, digestAims, qiadats } from '../examples/roster.ts';
import { qualifyingBadges } from '../examples/badge-rules.ts';
const key=Buffer.alloc(32,7);
test('11 Qiadats and leading zeros',()=>{
 assert.equal(Object.keys(qiadats).length,11); assert.notEqual(digestAims('000001',key),digestAims('1',key));
 assert.equal(parseRoster([['AIMS ID','Qiadat'],['000001','Manchester West']],key).ok,true);
});
test('reject numeric, duplicate, unknown qiadat and extra columns',()=>{
 for(const rows of [[[1,'Bolton']],[['1','Rochdale']],[['1','Bolton'],['1','Bolton']],[['1','Bolton','extra']],[]]) assert.equal(parseRoster([['AIMS ID','Qiadat'],...rows],key).ok,false);
});
const fact=(date,prayer='fajr', extras={})=>({sessionId:date+prayer,eventId:'event',eventKind:'prayer',kind:'salat',status:'present',occurrenceId:date+prayer,prayerDate:date,prayer,...extras});
test('duplicates and same-day distinct prayers do not add days',()=>{
 const f=fact('2026-11-18'); const b=qualifyingBadges([f,f,{...f,sessionId:'differentVenue'},fact('2026-11-18','isha')]);
 assert.deepEqual(b,['first_step']);
});
test('three distinct dates in seven days',()=>{
 assert.ok(qualifyingBadges(['2026-11-01','2026-11-04','2026-11-07'].map(d=>fact(d))).includes('week_one'));
 assert.ok(!qualifyingBadges(['2026-11-01','2026-11-04','2026-11-08'].map(d=>fact(d))).includes('week_one'));
});
test('consecutive dates over DST, five Fajr and void handling',()=>{
 const rows=['2026-10-22','2026-10-23','2026-10-24','2026-10-25','2026-10-26','2026-10-27','2026-10-28'].map(d=>fact(d));
 const b=qualifyingBadges(rows); assert.ok(b.includes('seven_day_steady')); assert.ok(b.includes('early_riser'));
 rows[3].status='void'; assert.ok(!qualifyingBadges(rows).includes('seven_day_steady'));
});
test('SEJ plus separate Salat and distinct Q&A',()=>{
 const activity={sessionId:'a',eventId:'sej1',eventKind:'sej',kind:'activity',status:'present'};
 const prayer=fact('2026-11-18','isha',{eventId:'sej1',eventKind:'sej'});
 const qa={sessionId:'q1',eventId:'q',eventKind:'tarbiyyat',kind:'qa',status:'present'};
 assert.ok(!qualifyingBadges([activity,qa,qa]).includes('active_together'));
 assert.ok(!qualifyingBadges([activity,qa,qa]).includes('open_mind'));
 const b=qualifyingBadges([activity,prayer,qa,{...qa,sessionId:'q2'}]); assert.ok(b.includes('active_together')); assert.ok(b.includes('open_mind'));
});
test('three months, count ten unique, five Isha',()=>{
 const rows=['2026-09-01','2026-10-01','2026-11-01','2026-11-02','2026-11-03'].flatMap(d=>[fact(d),fact(d,'isha')]);
 const b=qualifyingBadges(rows); for(const key of ['month_by_month','on_the_path','early_riser','night_light']) assert.ok(b.includes(key));
});
