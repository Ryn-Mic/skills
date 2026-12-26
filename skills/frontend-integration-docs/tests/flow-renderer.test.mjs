import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOW_RULES } from '../scripts/lib/flow-rules.mjs';
import { renderFlow } from '../scripts/lib/flow-renderer.mjs';

function geometry(html) {
  return new Map([...html.matchAll(/data-node-id="([^"]+)" data-node-type="([^"]+)" data-x="([^"]+)" data-y="([^"]+)" data-width="([^"]+)" data-height="([^"]+)"/g)].map(match=>[match[1],{type:match[2],x:+match[3],y:+match[4],width:+match[5],height:+match[6]}]));
}
const chain = {
  direction: 'LR',
  nodes: [{id:'S',type:'terminal',label:'开始'},{id:'A',type:'business',label:'检查页面状态'},{id:'E',type:'terminal',label:'结束'}],
  edges: [{from:'S',to:'A',label:''},{from:'A',to:'E',label:''}],
  groups: [],
};

test('flow geometry is horizontal regardless of AST direction or direct caller direction',()=>{
  const expected=renderFlow(chain,[]);
  for(const direction of ['TD','TB','LR','RL','BT'])assert.equal(renderFlow({...chain,direction},[]),expected);
  const positions=geometry(expected),start=positions.get('S'),middle=positions.get('A'),end=positions.get('E');
  assert.ok(start.x+start.width<middle.x);
  assert.ok(middle.x+middle.width<end.x);
  assert.equal(start.y+start.height/2,middle.y+middle.height/2);
  assert.equal(middle.y+middle.height/2,end.y+end.height/2);
  assert.equal((expected.match(/data-direction="LR"/g)||[]).length,2);
  assert.match(expected,/aria-label="横向业务流程图"/);
  assert.doesNotMatch(expected,/纵向/);
});

test('flow rules are immutable including nested geometry and viewport policies',()=>{
  assert.equal(FLOW_RULES.direction,'LR');
  assert.equal(FLOW_RULES.viewport.automaticFit,false);
  assert.equal(FLOW_RULES.text.shrinkTextToFit,false);
  assert.equal(FLOW_RULES.viewport.maximumNaturalWidth,null);
  assert.equal(FLOW_RULES.viewport.overflow,'local-scroll');
  assert.throws(()=>{FLOW_RULES.nodes.api.width=1;},TypeError);
  assert.throws(()=>{FLOW_RULES.text.wrapUnits.api=1;},TypeError);
  assert.throws(()=>{FLOW_RULES.viewport.zoom.step=10;},TypeError);
  assert.equal(FLOW_RULES.nodes.api.width,228);
});

test('parallel sets retain source display order, two columns and no member arrows',()=>{
  const members=Array.from({length:5},(_,i)=>({id:`P${i}`,type:'parallel',label:`同级事项 ${i}`}));
  const flow={...chain,direction:'TD',nodes:[chain.nodes[0],...members,chain.nodes[2]],groups:[{id:'G',label:'ignored visual title',nodeIds:members.map(node=>node.id)}],edges:[{from:'S',to:'G'},{from:'G',to:'E'}]};
  const html=renderFlow(flow,[]),positions=geometry(html),p0=positions.get('P0'),p1=positions.get('P1'),p2=positions.get('P2');
  assert.ok(p0.x<p1.x);
  assert.equal(p0.y,p1.y);
  assert.equal(p0.x,p2.x);
  assert.ok(p2.y>p0.y);
  assert.equal((html.match(/class="flow-edge"/g)||[]).length,2);
  assert.match(html,/并行业务处理 · 无先后顺序/);
  assert.doesNotMatch(html,/ignored visual title/);
  assert.doesNotMatch(html,/data-operation-id/);
});

test('wide flows retain natural dimensions for local scrolling instead of automatic shrinking',()=>{
  const nodes=Array.from({length:30},(_,i)=>({id:`N${i}`,type:'business',label:`业务步骤 ${i}`}));
  const edges=nodes.slice(1).map((node,i)=>({from:nodes[i].id,to:node.id}));
  const html=renderFlow({direction:'TD',nodes,edges,groups:[]},[]);
  const svg=html.match(/<svg[^>]+>/)[0];
  const width=+svg.match(/\swidth="([^"]+)"/)[1],naturalWidth=+svg.match(/data-natural-width="([^"]+)"/)[1];
  assert.ok(width>1440);
  assert.equal(width,naturalWidth);
  assert.match(svg,new RegExp(`viewBox="0 0 ${width} `));
  assert.match(html,/data-overflow="local-scroll"/);
  assert.match(html,/>100%<\/output>/);
});

test('long labels grow circles and diamonds and API vertical sizing follows rendered line height',()=>{
  const nodes=[
    {id:'S',type:'terminal',label:'较长的开始说明'.repeat(12)},
    {id:'D',type:'decision',label:'必须检查的版本及权限条件'.repeat(12)},
    {id:'A',type:'api',operationId:'readExample',label:'API: readExample'},
  ];
  const html=renderFlow({direction:'TD',nodes,edges:[{from:'S',to:'D'},{from:'D',to:'A',label:'通过'}],groups:[]},[{method:'get',operationId:'readExample',path:'/api/examples/very-long-path',summary:'读取较长的业务信息说明'.repeat(30)}]);
  const positions=geometry(html),circle=positions.get('S'),diamond=positions.get('D'),api=positions.get('A');
  assert.ok(circle.width>FLOW_RULES.nodes.terminal.minimumDiameter);
  assert.equal(circle.width,circle.height);
  assert.ok(diamond.height>FLOW_RULES.nodes.decision.minimumHeight);
  const apiGroup=html.match(/<g[^>]*data-node-id="A"[\s\S]*?<\/g>/)[0];
  const lines=[...apiGroup.matchAll(/<tspan[^>]*\sy="([^"]+)"/g)].map(match=>+match[1]);
  assert.equal(api.height,FLOW_RULES.nodes.api.heightBase+lines.length*FLOW_RULES.text.lineHeight);
  assert.ok(Math.max(...lines)<api.y+api.height);
  assert.match(apiGroup,/data-action="api-open"/);
});
