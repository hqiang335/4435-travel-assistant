import test from 'node:test';
import assert from 'node:assert/strict';
import {renderBlocks} from '../public/demo/assistant-blocks.js';

test('supplier advice preserves complete original text and escapes HTML',()=>{
  const text='这是平台原文\n<script>alert(1)</script>\n'+ '较长的旅行建议。'.repeat(1000)+'原文结尾';
  const html=renderBlocks({content:'综合建议',blocks:[{type:'supplier_advice',provider:'meituan',queried_at:'2026-11-14T00:00:00Z',text,sources:[{url:'javascript:alert(1)',label:'坏链接'},{url:'https://example.com/guide',label:'指南'}]}]});
  assert.ok(html.includes('查看美团提供的建议'));
  assert.ok(html.includes('原文结尾'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('https://example.com/guide'));
  assert.ok(html.includes('综合建议'));
});

test('legacy responses still render without supplier blocks',()=>{
  assert.match(renderBlocks({content:'已有回答 [vegan]',sources:[],blocks:[]}),/已有回答 \[vegan\]/);
  assert.ok(!renderBlocks({content:'已有回答',blocks:[{type:'supplier_advice',provider:'flyai',text:''}]}).includes('assistant-supplier'));
});

test('real Amap uppercase IDs render as citations and original Meituan shortlinks remain usable',()=>{
  const sources=[{id:'poi-B001C7Y7I2',label:'高德',url:'https://amap.com/place/B001C7Y7I2'},{id:'supplier-meituan-id',label:'美团建议',url:'http://dpurl.cn/test'}];
  const html=renderBlocks({content:'地点资料[poi-B001C7Y7I2]。平台建议[supplier-meituan-id]。普通编号[1]。',sources,blocks:[{type:'supplier_advice',provider:'meituan',text:'原文',sources:[...sources,{url:'http://evil.invalid',label:'不安全地址'}]}]});
  assert.match(html,/class="guide-cite"[^>]*href="https:\/\/amap.com\/place\/B001C7Y7I2"/);
  assert.match(html,/href="http:\/\/dpurl.cn\/test"/);
  assert.ok(!html.includes('href="http://evil.invalid'));
  assert.ok(html.includes('普通编号[1]'));
  assert.ok(!html.includes('[poi-B001C7Y7I2]'));
});

test('real restaurant-answer table shapes render cells, emphasis and citations without raw HTML execution',()=>{
  // Based on damiao_dishes R2/R3 in local-initial-comparison/comparison.json.
  const text='**三、4人微辣点菜方案（务实版）**\n\n| 类别 | 建议 | 说明 |\n|---|---|---|\n| 锅底 | 微辣清油红汤锅底 | 4人先按1锅确认。[amap-place] |\n| **平台建议** | 非门店菜单、仅供参考 | 具体菜名到店核对 |\n\n菜单上的[vegan]标签保留。';
  const html=renderBlocks({content:text,sources:[{id:'amap-place',url:'https://amap.com/place/test',label:'高德'}]});
  assert.match(html,/<div class="assistant-table-scroll"[^>]*tabindex="0"/);assert.match(html,/<table class="assistant-markdown-table">/);
  assert.equal((html.match(/<th scope="col"/g)||[]).length,3);assert.equal((html.match(/<td /g)||[]).length,6);
  assert.match(html,/<strong>平台建议<\/strong>/);assert.match(html,/class="guide-cite"/);assert.ok(html.includes('菜单上的[vegan]标签保留。'));assert.ok(!html.includes('|---|'));
  const hostile=renderBlocks({content:'类型 | 内容\n:--- | ---:\n<script> | <img src=x onerror=alert(1)>\n标签 | 辣\\|不辣'});
  assert.ok(!hostile.includes('<script>'));assert.ok(!hostile.includes('<img'));assert.ok(hostile.includes('&lt;script&gt;'));assert.ok(hostile.includes('辣|不辣'));assert.ok(hostile.includes('markdown-align-right'));
});

test('ordinary pipes and malformed tables remain readable text',()=>{
  const text='标题 | 普通文字\n这不是表格分隔行\n\n保持 [vegan] 和 **加粗**。';
  const html=renderBlocks({content:text});assert.ok(!html.includes('<table'));assert.ok(html.includes('标题 | 普通文字'));assert.ok(html.includes('[vegan]'));assert.ok(html.includes('<strong>加粗</strong>'));
});

test('supplier record citations open local originals instead of unrelated attached web links',()=>{
  const html=renderBlocks({content:'可先确认订位。[record-meituan-test]',sources:[{id:'record-meituan-test',record_id:'raw-test',kind:'supplier_record',label:'美团咨询原文'}],blocks:[{type:'supplier_advice',record_id:'raw-test',provider:'meituan',text:'电话订位线索',sources:[{url:'https://example.com/scenic',label:'附带景区链接'}]}]});
  assert.match(html,/class="guide-cite source-record-cite" data-source-record="raw-test"/);
  assert.match(html,/data-source-record-detail="raw-test"/);
  assert.equal((html.match(/class="chat-sources"/g)||[]).length,1);
  assert.ok(html.indexOf('class="chat-sources"')<html.indexOf('class="assistant-supplier"'));
  assert.doesNotMatch(html,/class="guide-cite" href="https:\/\/example.com\/scenic"/);
});
