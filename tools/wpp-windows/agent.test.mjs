import { test } from 'node:test';
import assert from 'node:assert/strict';
import {normalizeIncoming,classifySend} from './agent.mjs';
const message={event:'onmessage',session:'ANIMITRA-TEST',from:'919876543210@c.us',id:'test-id',type:'chat',body:'Example'};
test('normalize known-format incoming payload without raw data',()=>{
  assert.deepEqual(normalizeIncoming({...message,private_field:'discard'},'ANIMITRA-TEST'),
    {direction:'incoming',remote_jid:message.from,message_id:'test-id',text:'Example'});
});
test('reject groups, own messages, unknown session and invalid Indian format',()=>{
  for(const delta of [{from:'123@g.us'},{fromMe:true},{session:'other'},{from:'123@lid'},{id:null}])
    assert.equal(normalizeIncoming({...message,...delta},'ANIMITRA-TEST'),null);
});
test('attachment metadata only',()=>{
  assert.deepEqual(normalizeIncoming({...message,type:'image',body:'base64-data',caption:'caption'},'ANIMITRA-TEST'),
    {direction:'incoming',remote_jid:message.from,message_id:'test-id',text:'caption',attachment:true});
});
test('only explicit provider acknowledgement is sent',()=>{
  assert.deepEqual(classifySend(201,{status:'success',response:[{id:{_serialized:'abc'}}]}),{status:'sent',provider_id:'abc'});
  assert.equal(classifySend(200,{}).status,'uncertain');
  assert.equal(classifySend(201,{status:'success',response:[]}).status,'uncertain');
});
