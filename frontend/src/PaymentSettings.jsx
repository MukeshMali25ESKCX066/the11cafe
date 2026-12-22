import React, { useEffect, useState } from 'react';
import './payment-settings.css';
import BillInvoice from './BillInvoice.jsx';

const defaults = {
  upi_id: '',
  payee_name: 'The Elevene 11 Cafe',
  upi_enabled: false,
  qr_enabled: true,
  app_enabled: true,
  cash_enabled: true,
  dynamic_amount: true
};

const options = [
  ['upi_enabled', 'Enable UPI payments', 'Customers can choose UPI at final checkout.'],
  ['qr_enabled', 'Show UPI QR code', 'Customers can scan the bill-specific QR code.'],
  ['app_enabled', 'Open a UPI app', 'Offer an upi://pay link for supported phones.'],
  ['dynamic_amount', 'Prefill the bill amount', 'Include the exact bill total in the QR and app link.'],
  ['cash_enabled', 'Accept cash payments', 'Keep cash available as a customer payment option.']
];

const billingDefaults = {
  cafe_name: 'The Elevene 11 Cafe',
  billing_address: '',
  gstin: '',
  invoice_prefix: 'TH11',
  auto_invoice: true,
  currency: 'INR',
  decimal_precision: 2,
  rounding_method: 'NONE',
  tax_inclusive: false,
  discount_before_tax: true,
  display_format: 'DETAILED',
  bill_footer: 'Thank you for visiting!',
  invoice_notes: '',
  khata_enabled: true,
  khata_credit_limit_paise: null,
  khata_require_approval: true,
  tax_rules: [],
  discounts: [],
  mappings: []
};

export default function PaymentSettings({ api }) {
  const [settings, setSettings] = useState(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [billing, setBilling] = useState(billingDefaults);
  const [taxDraft, setTaxDraft] = useState({name:'',type:'GST',rate:'',scope_type:'ALL',scope_id:'',effective_from:'',tax_inclusive:false,active:true});
  const [discountDraft, setDiscountDraft] = useState({name:'',discount_type:'PERCENT',scope_type:'ALL',scope_id:'',value:'',coupon_code:'',min_cart:'',max_discount:'',start_at:'',end_at:'',total_usage_limit:'',per_customer_usage_limit:'',active:true});
  const [menuItems, setMenuItems] = useState([]);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewPayment, setPreviewPayment] = useState('CASH');
  const [finalPreviewOpen, setFinalPreviewOpen] = useState(false);

  useEffect(() => {
    let active = true;
    api('/admin/payments/upi-config')
      .then(value => {
        if (active) setSettings({ ...defaults, ...value });
      })
      .catch(requestError => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    let active = true;
    api('/admin/billing/config')
      .then(value => { if (active) setBilling({...billingDefaults, ...(value?.config || {})}); })
      .catch(requestError => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [api]);
  useEffect(() => {
    let active=true;
    api('/menu').then(value=>{if(active)setMenuItems(Array.isArray(value)?value:[])}).catch(()=>{});
    return()=>{active=false};
  },[api]);

  function updateField(event) {
    const { name, value, checked, type } = event.target;
    setSettings(current => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  }

  async function saveSettings(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const saved = await api('/admin/payments/upi-config', {
        method: 'PUT',
        body: JSON.stringify(settings)
      });
      setSettings({ ...defaults, ...saved });
      setMessage('Payment settings saved for this cafe.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function updateBilling(event) {
    const {name, value, checked, type} = event.target;
    setBilling(current => ({...current, [name]: type === 'checkbox' ? checked : value}));
  }

  async function saveBilling(event) {
    event.preventDefault();
    setSaving(true); setError(''); setMessage('');
    try {
      const saved = await api('/admin/billing/config', {
        method: 'PUT',
        body: JSON.stringify(billing)
      });
      setBilling({...billingDefaults, ...(saved?.config || billing)});
      setMessage('Tax and billing configuration saved as a new version.');
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  function addTaxRule(event) {
    event.preventDefault();
    const rate=Number(taxDraft.rate);
    if(!taxDraft.name.trim()||!Number.isFinite(rate)||rate<0||rate>100) {
      setError('Enter a tax name and a valid rate from 0 to 100.');
      return;
    }
    if(!taxDraft.effective_from) {
      setError('Choose an effective date for the tax rule.');
      return;
    }
    const half=rate/2;
    const components=taxDraft.type==='GST'
      ? [{name:'CGST',rate_bps:Math.round(half*100)},{name:'SGST',rate_bps:Math.round(half*100)}]
      : [{name:taxDraft.type==='IGST'?'IGST':taxDraft.type,rate_bps:Math.round(rate*100)}];
    setBilling(current=>({...current,tax_rules:[...(current.tax_rules||[]),{
      id:`draft-${Date.now()}`,name:taxDraft.name.trim(),type:taxDraft.type,
      rate_bps:Math.round(rate*100),components,scope_type:taxDraft.scope_type,
      scope_id:taxDraft.scope_id?Number(taxDraft.scope_id):null,
      effective_from:taxDraft.effective_from,tax_inclusive:taxDraft.tax_inclusive,active:taxDraft.active
    }]}));
    setTaxDraft({name:'',type:'GST',rate:'',scope_type:'ALL',scope_id:'',effective_from:'',tax_inclusive:false,active:true});
    setError('');
  }

  function removeTaxRule(index) {
    if(!window.confirm('Deactivate this tax rule? Historical bills will remain unchanged.'))return;
    setBilling(current=>({...current,tax_rules:(current.tax_rules||[]).map((rule,i)=>i===index?{...rule,active:false}:rule)}));
  }

  function editTaxRule(index) {
    const rule=billing.tax_rules[index];
    setTaxDraft({
      name:rule.name||'',type:rule.type||'GST',rate:String(Number(rule.rate_bps||0)/100),
      scope_type:rule.scope_type||'ALL',scope_id:rule.scope_id?String(rule.scope_id):'',
      effective_from:rule.effective_from||'',tax_inclusive:Boolean(rule.tax_inclusive),active:Boolean(rule.active!==false)
    });
    setBilling(current=>({...current,tax_rules:(current.tax_rules||[]).filter((_,i)=>i!==index)}));
  }

  function editDiscount(index) {
    const rule=billing.discounts[index];
    setDiscountDraft({
      name:rule.name||'',discount_type:rule.discount_type||'PERCENT',
      scope_type:rule.scope_type||'ALL',scope_id:rule.scope_id?String(rule.scope_id):'',
      value:String(rule.discount_type==='PERCENT'?Number(rule.value_bps_or_paise||0)/100:Number(rule.value_bps_or_paise||0)/100),
      coupon_code:rule.coupon_code||'',min_cart:String(Number(rule.min_cart_paise||0)/100),
      max_discount:rule.max_discount_paise==null?'':String(Number(rule.max_discount_paise)/100),
      start_at:rule.start_at||'',end_at:rule.end_at||'',
      total_usage_limit:rule.total_usage_limit?String(rule.total_usage_limit):'',
      per_customer_usage_limit:rule.per_customer_usage_limit?String(rule.per_customer_usage_limit):'',
      active:Boolean(rule.active!==false)
    });
    setBilling(current=>({...current,discounts:(current.discounts||[]).filter((_,i)=>i!==index)}));
  }

  function addDiscount(event) {
    event.preventDefault();
    const value=Number(discountDraft.value);
    if(!discountDraft.name.trim()||!Number.isFinite(value)||value<=0) {
      setError('Enter a valid discount name and value.');
      return;
    }
    if(discountDraft.discount_type==='PERCENT'&&value>100) {
      setError('Percentage discount cannot exceed 100.');
      return;
    }
    setBilling(current=>({...current,discounts:[...(current.discounts||[]),{
      id:`draft-${Date.now()}`,name:discountDraft.name.trim(),
      discount_type:discountDraft.discount_type,
      scope_type:discountDraft.scope_type,
      scope_id:discountDraft.scope_id?Number(discountDraft.scope_id):null,
      value_bps_or_paise:discountDraft.discount_type==='PERCENT'?Math.round(value*100):Math.round(value*100),
      coupon_code:discountDraft.coupon_code.trim()?discountDraft.coupon_code.trim().toUpperCase():null,
      min_cart_paise:Math.round(Number(discountDraft.min_cart||0)*100),
      max_discount_paise:discountDraft.max_discount?Math.round(Number(discountDraft.max_discount)*100):null,
      start_at:discountDraft.start_at||null,end_at:discountDraft.end_at||null,
      total_usage_limit:discountDraft.total_usage_limit?Number(discountDraft.total_usage_limit):null,
      per_customer_usage_limit:discountDraft.per_customer_usage_limit?Number(discountDraft.per_customer_usage_limit):null,
      active:discountDraft.active
    }]}));
    setDiscountDraft({name:'',discount_type:'PERCENT',scope_type:'ALL',scope_id:'',value:'',coupon_code:'',min_cart:'',max_discount:'',start_at:'',end_at:'',total_usage_limit:'',per_customer_usage_limit:'',active:true});
    setError('');
  }

  function removeDiscount(index) {
    if(!window.confirm('Deactivate this discount rule?'))return;
    setBilling(current=>({...current,discounts:(current.discounts||[]).map((rule,i)=>i===index?{...rule,active:false}:rule)}));
  }

  async function loadPreview() {
    if(!menuItems.length) {
      setError('Add an available menu item before generating a live bill preview.');
      return;
    }
    setPreviewLoading(true);setError('');
    try {
      const result=await api('/admin/billing/preview',{method:'POST',body:JSON.stringify({items:[{menu_item_id:menuItems[0].id,quantity:1}]})});
      setPreview({...result,item:menuItems[0],payment_method:previewPayment});
    } catch(requestError) {setError(requestError.message)}
    finally {setPreviewLoading(false)}
  }

  function updateCategoryMapping(categoryId, ruleId) {
    setBilling(current=>{
      const mappings=(current.mappings||[]).filter(mapping=>!(mapping.target_type==='CATEGORY'&&Number(mapping.target_id)===Number(categoryId)));
      return {...current,mappings:[...mappings,{target_type:'CATEGORY',target_id:Number(categoryId),tax_rule_id:ruleId?Number(ruleId):null,mapping_mode:ruleId?'RULE':'NO_TAX'}]};
    });
  }

  function previewAllocations() {
    const total=preview?.grand_total_paise||0;
    if(previewPayment==='CASH')return {cash:total,upi:0,khata:0,pending:0,outstanding:0};
    if(previewPayment==='UPI')return {cash:0,upi:total,khata:0,pending:0,outstanding:0};
    if(previewPayment==='KHATA')return {cash:0,upi:0,khata:total,pending:0,outstanding:total};
    if(previewPayment==='CASH_UPI')return {cash:Math.floor(total/2),upi:total-Math.floor(total/2),khata:0,pending:0,outstanding:0};
    if(previewPayment==='CASH_KHATA')return {cash:Math.floor(total/2),upi:0,khata:total-Math.floor(total/2),pending:0,outstanding:total-Math.floor(total/2)};
    if(previewPayment==='UPI_KHATA')return {cash:0,upi:Math.floor(total/2),khata:total-Math.floor(total/2),pending:0,outstanding:total-Math.floor(total/2)};
    return {cash:Math.floor(total/3),upi:Math.floor(total/3),khata:total-(Math.floor(total/3)*2),pending:0,outstanding:total-(Math.floor(total/3)*2)};
  }

  const previewAllocation=previewAllocations();
  const previewInvoice=preview?{
    config:billing,
    invoice_number:`${billing.invoice_prefix||'TH11'}-PREVIEW`,
    created_at:new Date().toISOString(),
    table:{name:'Preview Table'},
    session:{id:'Preview Session'},
    items:preview.items,
    subtotal_paise:preview.subtotal_paise,
    discount_paise:preview.discount_paise,
    taxable_paise:preview.taxable_paise,
    tax_components:preview.tax_components,
    rounding_paise:preview.rounding_paise,
    grand_total_paise:preview.grand_total_paise,
    payment_summary:{
      payment_method:previewPayment,
      payment_status:previewAllocation.outstanding?'PARTIAL':'PAID',
      cash_received_paise:previewAllocation.cash,
      upi_verified_paise:previewAllocation.upi,
      khata_credit_paise:previewAllocation.khata,
      outstanding_paise:previewAllocation.outstanding
    }
  }:null;

  function printPreview() {
    setFinalPreviewOpen(true);
    document.body.classList.add('billing-preview-print');
    window.setTimeout(()=>{
      window.print();
      document.body.classList.remove('billing-preview-print');
    },100);
  }

  return (
    <main className="payment-settings-page">
      <div className="admin-page-heading">
        <div>
          <h1>Payment Settings</h1>
          <p>Configure this cafe's UPI account and customer payment options.</p>
        </div>
      </div>

      {error && <p className="error admin-page-message" role="alert">{error}</p>}
      {message && <p className="notice admin-page-message" role="status">{message}</p>}

      <form className="payment-settings-card" onSubmit={saveSettings}>
        <header>
          <span aria-hidden="true">₹</span>
          <div>
            <h2>UPI payment configuration</h2>
            <p>Payments go directly to the cafe owner's UPI account; there is no payment gateway.</p>
          </div>
        </header>

        {loading ? <p className="payment-settings-loading">Loading payment settings…</p> : (
          <>
            <div className="payment-settings-fields">
              <label>
                Cafe UPI ID
                <input
                  autoComplete="off"
                  name="upi_id"
                  placeholder="cafe@okaxis"
                  value={settings.upi_id}
                  onChange={updateField}
                  maxLength={191}
                  spellCheck="false"
                />
              </label>
              <label>
                Payee name
                <input
                  name="payee_name"
                  placeholder="The Elevene 11 Cafe"
                  value={settings.payee_name}
                  onChange={updateField}
                  maxLength={70}
                  required
                />
              </label>
            </div>

            <div className="payment-settings-options">
              {options.map(([key, title, description]) => (
                <label className="payment-setting-option" key={key}>
                  <input
                    type="checkbox"
                    name={key}
                    checked={Boolean(settings[key])}
                    onChange={updateField}
                  />
                  <span><b>{title}</b><small>{description}</small></span>
                </label>
              ))}
            </div>

            <p className="payment-settings-security">
              QR scans, app launches, screenshots and submitted transaction references do not mark a bill paid.
              Staff must verify the actual bank or UPI credit before confirming payment.
            </p>
            <button type="submit" className="primary payment-settings-save" disabled={saving}>
              {saving ? 'Saving…' : 'Save payment settings'}
            </button>
          </>
        )}
      </form>
      <form className="tax-billing-page" onSubmit={saveBilling}>
        <header className="tax-billing-heading">
          <span aria-hidden="true">▤</span>
          <div><h2>Tax &amp; Billing Settings</h2><p>Configure tax rules, discounts and invoice settings. Confirm GST treatment with your accountant.</p></div>
          <div className="tax-billing-actions">
            <button type="button" className="secondary" onClick={()=>{if(window.confirm('Reset all Tax & Billing settings to tax-off defaults?'))setBilling(billingDefaults)}}>Reset All</button>
            <button type="submit" className="primary" disabled={saving}>{saving?'Saving…':'Save Changes'}</button>
          </div>
        </header>
        <div className="tax-billing-grid">
          <section className="tax-billing-panel">
            <h3>General Billing Settings</h3>
            <div className="billing-form-grid">
              <label>Cafe Name *<input name="cafe_name" value={billing.cafe_name} onChange={updateBilling} required/></label>
              <label>Invoice Prefix *<input name="invoice_prefix" value={billing.invoice_prefix} onChange={updateBilling} required/></label>
              <label>Billing Address<textarea name="billing_address" value={billing.billing_address} onChange={updateBilling} placeholder="Billing address"/></label>
              <label>GSTIN<input name="gstin" value={billing.gstin} onChange={updateBilling} placeholder="Where applicable"/></label>
              <label>Currency<select name="currency" value={billing.currency} onChange={updateBilling}><option value="INR">INR (₹)</option></select></label>
              <label>Decimal Precision<select name="decimal_precision" value={billing.decimal_precision} onChange={updateBilling}><option value="2">2</option><option value="0">0</option></select></label>
              <label>Rounding<select name="rounding_method" value={billing.rounding_method} onChange={updateBilling}><option value="NONE">None</option><option value="NEAREST_RS_1">Round to nearest ₹1</option><option value="UP_RS_1">Round up to ₹1</option><option value="DOWN_RS_1">Round down to ₹1</option></select></label>
            </div>
          </section>

          <section className="tax-billing-panel">
            <div className="tax-panel-heading"><h3>Tax Configuration</h3></div>
            <div className="tax-rule-add">
              <input placeholder="Tax name" value={taxDraft.name} onChange={event=>setTaxDraft(current=>({...current,name:event.target.value}))}/>
              <select value={taxDraft.type} onChange={event=>setTaxDraft(current=>({...current,type:event.target.value}))}><option value="GST">GST</option><option value="CGST">CGST</option><option value="SGST">SGST</option><option value="IGST">IGST</option><option value="OTHER">Other</option></select>
              <input type="number" min="0" max="100" step="0.01" placeholder="Rate %" value={taxDraft.rate} onChange={event=>setTaxDraft(current=>({...current,rate:event.target.value}))}/>
              <select value={taxDraft.scope_type} onChange={event=>setTaxDraft(current=>({...current,scope_type:event.target.value,scope_id:''}))}><option value="ALL">All Products</option><option value="CATEGORY">Category</option><option value="PRODUCT">Product</option></select>
              {taxDraft.scope_type==='CATEGORY'&&<select value={taxDraft.scope_id} onChange={event=>setTaxDraft(current=>({...current,scope_id:event.target.value}))}><option value="">Select category</option>{[...new Map(menuItems.filter(item=>item.category_id).map(item=>[item.category_id,item.category||`Category ${item.category_id}`])).entries()].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>}
              {taxDraft.scope_type==='PRODUCT'&&<select value={taxDraft.scope_id} onChange={event=>setTaxDraft(current=>({...current,scope_id:event.target.value}))}><option value="">Select product</option>{menuItems.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select>}
              <input type="date" value={taxDraft.effective_from} onChange={event=>setTaxDraft(current=>({...current,effective_from:event.target.value}))}/>
              <button type="button" className="primary" onClick={addTaxRule}>+ Add Tax Rule</button>
            </div>
            <div className="tax-rule-table">
              <div className="tax-rule-table-head"><b>Tax Name</b><b>Type</b><b>Rate</b><b>Applicable To</b><b>Status</b><b>Action</b></div>
              {(billing.tax_rules||[]).map((rule,index)=><div className="tax-rule-row" key={rule.id||index}><span>{rule.name}</span><span>{rule.type}</span><span>{(Number(rule.rate_bps||0)/100).toFixed(2)}%</span><span>{rule.scope_type==='ALL'?'All Products':rule.scope_type==='CATEGORY'?`Category ${rule.scope_id||''}`:`Product ${rule.scope_id||''}`}</span><span className={rule.active?'active':'inactive'}>{rule.active?'Active':'Inactive'}</span><span className="tax-rule-actions"><button type="button" onClick={()=>editTaxRule(index)}>Edit</button><button type="button" className="danger-text" onClick={()=>removeTaxRule(index)}>Deactivate</button></span></div>)}
              {!billing.tax_rules?.length&&<p className="billing-empty">No tax rules configured. Tax is off.</p>}
            </div>
          </section>

          <section className="tax-billing-panel">
            <h3>Discount Settings</h3>
            <div className="discount-form-grid">
              <label>Discount Name<input value={discountDraft.name} onChange={event=>setDiscountDraft(current=>({...current,name:event.target.value}))}/></label>
              <label>Discount Type<select value={discountDraft.discount_type} onChange={event=>setDiscountDraft(current=>({...current,discount_type:event.target.value}))}><option value="PERCENT">Percentage</option><option value="FIXED">Fixed Amount</option></select></label>
              <label>Value<input type="number" min="0" step="0.01" value={discountDraft.value} onChange={event=>setDiscountDraft(current=>({...current,value:event.target.value}))}/></label>
              <label>Scope<select value={discountDraft.scope_type} onChange={event=>setDiscountDraft(current=>({...current,scope_type:event.target.value}))}><option value="ALL">All Products</option><option value="CATEGORY">Category</option><option value="PRODUCT">Product</option></select></label>
              {discountDraft.scope_type==='CATEGORY'&&<label>Category<select value={discountDraft.scope_id} onChange={event=>setDiscountDraft(current=>({...current,scope_id:event.target.value}))}><option value="">Select category</option>{[...new Map(menuItems.filter(item=>item.category_id).map(item=>[item.category_id,item.category||`Category ${item.category_id}`])).entries()].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>}
              {discountDraft.scope_type==='PRODUCT'&&<label>Product<select value={discountDraft.scope_id} onChange={event=>setDiscountDraft(current=>({...current,scope_id:event.target.value}))}><option value="">Select product</option>{menuItems.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
              <label>Coupon Code<input value={discountDraft.coupon_code} onChange={event=>setDiscountDraft(current=>({...current,coupon_code:event.target.value}))}/></label>
              <label>Minimum Cart ₹<input type="number" min="0" value={discountDraft.min_cart} onChange={event=>setDiscountDraft(current=>({...current,min_cart:event.target.value}))}/></label>
              <label>Maximum Discount ₹<input type="number" min="0" value={discountDraft.max_discount} onChange={event=>setDiscountDraft(current=>({...current,max_discount:event.target.value}))}/></label>
              <label>Start Date<input type="datetime-local" value={discountDraft.start_at} onChange={event=>setDiscountDraft(current=>({...current,start_at:event.target.value}))}/></label>
              <label>Expiry Date<input type="datetime-local" value={discountDraft.end_at} onChange={event=>setDiscountDraft(current=>({...current,end_at:event.target.value}))}/></label>
              <label>Usage Limit<input type="number" min="1" value={discountDraft.total_usage_limit} onChange={event=>setDiscountDraft(current=>({...current,total_usage_limit:event.target.value}))}/></label>
              <label>Per-Customer Limit<input type="number" min="1" value={discountDraft.per_customer_usage_limit} onChange={event=>setDiscountDraft(current=>({...current,per_customer_usage_limit:event.target.value}))}/></label>
              <button type="button" className="primary" onClick={addDiscount}>+ Add Discount</button>
            </div>
            {(billing.discounts||[]).map((discount,index)=><div className="discount-rule-row" key={discount.id||index}><span><b>{discount.name}</b><small>{discount.discount_type==='PERCENT'?`${Number(discount.value_bps_or_paise||0)/100}%`:`₹${(Number(discount.value_bps_or_paise||0)/100).toFixed(2)}`} · {discount.coupon_code||'No coupon'}</small></span><span className="discount-rule-actions"><button type="button" onClick={()=>editDiscount(index)}>Edit</button><button type="button" className="danger-text" onClick={()=>removeDiscount(index)}>Deactivate</button></span></div>)}
          </section>

          <section className="tax-billing-panel">
            <h3>Product &amp; Category Tax Mapping</h3>
            {[...new Map(menuItems.filter(item=>item.category_id).map(item=>[item.category_id,item.category||`Category ${item.category_id}`])).entries()].map(([categoryId,categoryName])=>{
              const mapping=(billing.mappings||[]).find(item=>item.target_type==='CATEGORY'&&Number(item.target_id)===Number(categoryId));
              return <div className="category-tax-row" key={categoryId}><b>{categoryName}</b><select value={mapping?.tax_rule_id||''} onChange={event=>updateCategoryMapping(categoryId,event.target.value)}><option value="">No tax / inherit</option>{(billing.tax_rules||[]).filter(rule=>rule.active).map(rule=><option key={rule.id} value={rule.id}>{rule.name} ({(Number(rule.rate_bps||0)/100).toFixed(2)}%)</option>)}</select></div>;
            })}
            {!menuItems.some(item=>item.category_id)&&<p className="billing-empty">Available categorized menu items will appear here.</p>}
          </section>

          <section className="tax-billing-panel">
            <h3>Tax Calculation Options</h3>
            <label className="billing-toggle"><input type="checkbox" name="tax_inclusive" checked={Boolean(billing.tax_inclusive)} onChange={updateBilling}/><span><b>Tax Inclusive Pricing</b><small>Tax is included in item prices.</small></span></label>
            <label className="billing-toggle"><input type="checkbox" name="discount_before_tax" checked={Boolean(billing.discount_before_tax)} onChange={updateBilling}/><span><b>Discount Before Tax</b><small>Apply eligible discount before tax.</small></span></label>
          </section>

          <section className="tax-billing-panel invoice-settings-panel">
            <h3>Invoice &amp; Additional Settings</h3>
            <label>Bill Footer<textarea name="bill_footer" value={billing.bill_footer} onChange={updateBilling}/></label>
            <label>Invoice Notes<textarea name="invoice_notes" value={billing.invoice_notes} onChange={updateBilling}/></label>
            <label className="billing-toggle"><input type="checkbox" name="khata_require_approval" checked={Boolean(billing.khata_require_approval)} onChange={updateBilling}/><span><b>Require Khata approval</b><small>Credit is never recorded automatically.</small></span></label>
          </section>

          <section className="tax-billing-panel live-preview-panel">
            <div className="live-preview-heading"><h3>Live Bill Preview</h3><button type="button" onClick={loadPreview} disabled={previewLoading}>{previewLoading?'Updating…':'Refresh Preview'}</button></div>
            <div className="preview-payment-tabs">{['CASH','UPI','KHATA','CASH_UPI','CASH_KHATA','UPI_KHATA','MIXED'].map(method=><button type="button" key={method} className={previewPayment===method?'active':''} onClick={()=>setPreviewPayment(method)}>{method==='KHATA'?'Khata':method==='CASH_UPI'?'Cash + UPI':method==='CASH_KHATA'?'Cash + Khata':method==='UPI_KHATA'?'UPI + Khata':method==='MIXED'?'Mixed':method}</button>)}</div>
            {preview?<div className="live-bill-preview">
              <BillInvoice invoice={previewInvoice} unit="PAISE" className="bill-invoice-preview"/>
              <div className="preview-actions">
                <button type="button" onClick={()=>setFinalPreviewOpen(true)}>Preview Final Bill</button>
                <button type="button" onClick={printPreview}>Print Bill</button>
                <button type="button" onClick={printPreview}>Download PDF</button>
                <button type="button" onClick={()=>window.open(`https://wa.me/?text=${encodeURIComponent(`${billing.cafe_name} - Bill Preview - ₹${(preview.grand_total_paise/100).toFixed(2)}`)}`,'_blank','noopener,noreferrer')}>WhatsApp</button>
              </div>
            </div>:<p className="billing-empty">Preview uses the first available menu item and creates no real transaction.</p>}
          </section>
        </div>
      </form>
      {finalPreviewOpen&&preview&&<div className="billing-final-preview-overlay" role="dialog" aria-modal="true" aria-label="Final Bill Preview">
        <section className="billing-final-preview">
          <button type="button" className="billing-final-preview-close" aria-label="Close final preview" onClick={()=>setFinalPreviewOpen(false)}>×</button>
          <BillInvoice invoice={previewInvoice} unit="PAISE"/>
          <div className="billing-final-actions"><button type="button" onClick={printPreview}>Print / Save PDF</button><button type="button" onClick={()=>setFinalPreviewOpen(false)}>Close</button></div>
        </section>
      </div>}
    </main>
  );
}
