import test from 'node:test';
import assert from 'node:assert/strict';
import { can, canOpen, denial, unitScreen } from '../permissions.mjs';

const order=dept=>({order:{id:'EX0009',dept}});

test('only Customer Service and Master handle tenant requests', () => {
  for(const action of ['request-add','verify','to-eng','to-cs','create-wo']) {
    assert.deepEqual(['cs','eng','fin','master','hk'].filter(role=>can(role,action)),['cs','master'],action);
  }
});

test('Finance and Housekeeping cannot change any Work Order; Engineering stays within its department', () => {
  for(const action of ['wo-edit','reply','assign','lines','close','department']) {
    assert.equal(can('fin',action,order('Engineering')),false);
    assert.equal(can('hk',action,order('CS')),false);
    assert.equal(can('eng',action,order('Engineering')),true);
    assert.equal(can('eng',action,order('CS')),false);
    assert.equal(can('cs',action,order('Engineering')),true);
    assert.equal(can('master',action,order('CS')),true);
  }
  assert.match(denial('eng','close',order('CS')),/EX0009 ditangani departemen CS/);
  assert.equal(can('fin','wo-add'),false);
  assert.equal(can('fin','wo-view'),true);
});

test('Lot Master is closed to Finance and Engineering, and home search follows the same menu', () => {
  for(const screen of ['lot-type','lot-master','active','inactive','owners','renters']) {
    assert.deepEqual(['cs','eng','fin','master'].filter(role=>canOpen(role,screen)),['cs','master'],screen);
  }
  for(const role of ['cs','eng','fin','master']) assert.ok(canOpen(role,unitScreen(role)),role);
  assert.equal(unitScreen('fin'),'ipl');
  assert.equal(unitScreen('eng'),'meters');
});

test('Master may add, edit and confirm meters; Finance may only look at them', () => {
  for(const action of ['meter-add','meter-edit','meter-confirm']) {
    assert.deepEqual(['cs','eng','fin','master'].filter(role=>can(role,action)),['eng','master']);
  }
  assert.ok(can('master','import-csv',{screen:'meters'}));
  assert.ok(can('fin','meter-photos'));
});

test('financial reversals belong to Finance and Master, price settings to Master', () => {
  for(const action of ['issue-month','pay-invoice','invoice-void','credit-note','credit-note-void','payment-reverse','credit-void','charge-void']) {
    assert.deepEqual(['cs','eng','fin','master','hk'].filter(role=>can(role,action)),['fin','master'],action);
  }
  assert.deepEqual(['cs','eng','fin','master','hk'].filter(role=>can(role,'utility-save')),['master']);
  assert.equal(canOpen('fin','utility-rates'),false);
  assert.equal(can('fin','import-csv',{screen:'items'}),false);
});

test('anything not listed is refused', () => {
  assert.equal(can('master','unknown-action'),false);
  assert.equal(canOpen('master','unknown-screen'),false);
  assert.equal(can(undefined,'verify'),false);
  assert.equal(can('hk','request-view'),false);
});
