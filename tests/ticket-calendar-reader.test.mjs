import test from 'node:test';
import assert from 'node:assert/strict';
import {readTicketCalendar} from '../lib/ticket-calendar-reader.mjs';

const task={name:'测试园区',city:'广州',date:'2026-12-03',url:'https://tickets.example.org/admission'};
test('only a browser observation bound to the requested entity, date and product reaches research',async()=>{
 const right={entity_name:'测试园区',selected_date:task.date,product_name:'成人单日票',text:'测试园区成人单日票 30元'};
 const result=await readTicketCalendar(task,{}, {readTicketCalendar:async()=>({status:'observed',evidence:[right,{...right,selected_date:'2026-12-05'},{...right,entity_name:'另一园区'}]})});
 assert.deepEqual(result.evidence,[right]);
});
test('a missing browser and invalid target have explicit outcomes',async()=>{
 assert.equal((await readTicketCalendar(task,{})).status,'browser_unconfigured');
 assert.equal((await readTicketCalendar({...task,url:'http://localhost/'},{})).status,'invalid_target');
});
