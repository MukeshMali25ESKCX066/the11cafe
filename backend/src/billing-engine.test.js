import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregateBillSnapshots, applyRounding, calculateBill, paiseFromDecimal, paiseToDecimal} from './billing-engine.js';

test('321.30 rounds to 321.00 and stores -30 paise adjustment', () => {
  const result = applyRounding(paiseFromDecimal('321.30'), 'NEAREST_RS_1');
  assert.equal(result.grandTotalPaise, 32100);
  assert.equal(result.roundingPaise, -30);
  assert.equal(paiseToDecimal(result.roundingPaise), '-0.30');
});

test('billing engine applies tax off and a fixed discount deterministically', () => {
  const result = calculateBill({
    items:[{menu_item_id:1,name:'Tea',category_id:1,quantity:2,unit_price:'50.00'}],
    taxRules:[],
    discountRules:[{discount_type:'FIXED',scope_type:'ALL',scope_id:null,value_bps_or_paise:1000}],
    defaultTaxRateBps:0,
    roundingMethod:'NONE'
  });
  assert.equal(result.subtotal_paise,10000);
  assert.equal(result.discount_paise,1000);
  assert.equal(result.tax_components.length,0);
  assert.equal(result.grand_total_paise,9000);
});

test('billing engine splits configured CGST and SGST components', () => {
  const result = calculateBill({
    items:[{menu_item_id:1,name:'Coffee',category_id:1,quantity:1,unit_price:'100.00'}],
    taxRules:[{id:7,scope_type:'ALL',scope_id:null,rate_bps:500,components:[{name:'CGST',rate_bps:250},{name:'SGST',rate_bps:250}],tax_inclusive:false}],
    discountRules:[],
    defaultTaxRateBps:0,
    roundingMethod:'NONE'
  });
  assert.deepEqual(result.tax_components.map(row=>[row.name,row.amount_paise]),[['CGST',250],['SGST',250]]);
  assert.equal(result.grand_total_paise,10500);
});

test('saved billing snapshots aggregate tax, discounts, charges and rounding without recalculation', () => {
  const result=aggregateBillSnapshots([
    {
      subtotal_paise:10000,discount_paise:500,taxable_paise:9500,
      tax_components:[{name:'CGST',amount_paise:475},{name:'SGST',amount_paise:475}],
      additional_charges_paise:100,rounding_paise:0,grand_total_paise:10550
    },
    {
      subtotal_paise:5000,discount_paise:0,taxable_paise:5000,
      tax_components:[{name:'CGST',amount_paise:250},{name:'SGST',amount_paise:250}],
      additional_charges_paise:0,rounding_paise:-50,grand_total_paise:5450
    }
  ]);
  assert.equal(result.subtotal_paise,15000);
  assert.equal(result.discount_paise,500);
  assert.equal(result.taxable_paise,14500);
  assert.equal(result.additional_charges_paise,100);
  assert.equal(result.rounding_paise,-50);
  assert.equal(result.grand_total_paise,16000);
  assert.deepEqual(result.tax_components,[
    {name:'CGST',amount_paise:725},
    {name:'SGST',amount_paise:725}
  ]);
});

test('saved billing snapshot aggregation rejects malformed monetary components', () => {
  assert.throws(()=>aggregateBillSnapshots([{
    subtotal_paise:10000,discount_paise:0,taxable_paise:10000,
    tax_components:[{name:'GST',amount_paise:-1}],
    additional_charges_paise:0,rounding_paise:0,grand_total_paise:10000
  }]),/invalid tax amount/i);
});
