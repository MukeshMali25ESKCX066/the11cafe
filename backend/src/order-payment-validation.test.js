import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePaise,parsePreparationMinutes,validateCashReceipt} from './order-payment-validation.js';

test('cash amounts are parsed exactly to paise',()=>{
 assert.equal(parsePaise('340'),34000);
 assert.equal(parsePaise('340.5'),34050);
 assert.equal(parsePaise('340.05'),34005);
 assert.equal(parsePaise('1.001'),null);
 assert.equal(parsePaise('-1'),null);
 assert.equal(parsePaise('abc'),null);
});

test('cash receipt requires an exact amount and rejects under- and overpayment',()=>{
 assert.deepEqual(validateCashReceipt('340.00','340'),{valid:true,receivedPaise:34000,totalPaise:34000});
 assert.deepEqual(validateCashReceipt('339.99','340'),{valid:false,reason:'underpayment'});
 assert.deepEqual(validateCashReceipt('340.01','340'),{valid:false,reason:'overpayment'});
 assert.deepEqual(validateCashReceipt('abc','340'),{valid:false,reason:'invalid_amount'});
});

test('preparation time must be a whole integer within the configured maximum',()=>{
 for(const value of [0,-5,1.5,'abc',''])assert.equal(parsePreparationMinutes(value,120),null);
 assert.equal(parsePreparationMinutes(1,120),1);
 assert.equal(parsePreparationMinutes('120',120),120);
 assert.equal(parsePreparationMinutes(121,120),null);
});
