export function paiseFromDecimal(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Invalid monetary amount');
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
}

export function paiseFromNumber(value) {
  if (!Number.isFinite(Number(value))) throw new Error('Invalid monetary amount');
  return paiseFromDecimal(Number(value).toFixed(2));
}

export function paiseToDecimal(paise) {
  if (!Number.isSafeInteger(paise)) throw new Error('Invalid paise amount');
  const sign = paise < 0 ? '-' : '';
  const absolute = Math.abs(paise);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

export function percentOf(basePaise, rateBps) {
  if (!Number.isSafeInteger(basePaise) || !Number.isSafeInteger(rateBps) || rateBps < 0) {
    throw new Error('Invalid tax or discount calculation');
  }
  return Math.round((basePaise * rateBps) / 10000);
}

export function applyRounding(grandBeforeRoundingPaise, method = 'NONE') {
  if (method === 'NEAREST_RS_1') {
    const nearestRupee = Math.round(grandBeforeRoundingPaise / 100) * 100;
    return {grandTotalPaise: nearestRupee, roundingPaise: nearestRupee - grandBeforeRoundingPaise};
  }
  if (method === 'UP_RS_1') {
    const upRupee = Math.ceil(grandBeforeRoundingPaise / 100) * 100;
    return {grandTotalPaise: upRupee, roundingPaise: upRupee - grandBeforeRoundingPaise};
  }
  if (method === 'DOWN_RS_1') {
    const downRupee = Math.floor(grandBeforeRoundingPaise / 100) * 100;
    return {grandTotalPaise: downRupee, roundingPaise: downRupee - grandBeforeRoundingPaise};
  }
  return {grandTotalPaise: grandBeforeRoundingPaise, roundingPaise: 0};
}

export function aggregateBillSnapshots(snapshots) {
  if (!Array.isArray(snapshots) || !snapshots.length) throw new Error('At least one saved bill snapshot is required');
  const totals = {
    subtotal_paise: 0,
    discount_paise: 0,
    taxable_paise: 0,
    additional_charges_paise: 0,
    rounding_paise: 0,
    grand_total_paise: 0
  };
  const taxAmounts = new Map();
  for (const snapshot of snapshots) {
    for (const field of Object.keys(totals)) {
      const amount = Number(snapshot[field] ?? 0);
      if (!Number.isSafeInteger(amount) || (field !== 'rounding_paise' && amount < 0)) {
        throw new Error('Saved bill snapshot contains an invalid amount');
      }
      totals[field] += amount;
      if (!Number.isSafeInteger(totals[field])) throw new Error('Aggregated bill amount is outside the supported range');
    }
    const components = typeof snapshot.tax_components === 'string'
      ? JSON.parse(snapshot.tax_components)
      : snapshot.tax_components || [];
    if (!Array.isArray(components)) throw new Error('Saved bill snapshot contains invalid tax components');
    for (const component of components) {
      const name = String(component.name || 'Tax');
      const amount = Number(component.amount_paise ?? 0);
      if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('Saved bill snapshot contains an invalid tax amount');
      const current = taxAmounts.get(name) || 0;
      const combined = current + amount;
      if (!Number.isSafeInteger(combined)) throw new Error('Aggregated tax amount is outside the supported range');
      taxAmounts.set(name, combined);
    }
  }
  return {
    ...totals,
    tax_components: [...taxAmounts].map(([name, amount_paise]) => ({name, amount_paise})),
    tax_paise: [...taxAmounts.values()].reduce((total, amount) => total + amount, 0)
  };
}

export function calculateBill({
  items,
  taxRules = [],
  discountRules = [],
  defaultTaxRateBps = 0,
  taxInclusive = false,
  discountBeforeTax = true,
  roundingMethod = 'NONE',
  additionalChargesPaise = 0
}) {
  if (!Array.isArray(items) || !items.length) throw new Error('At least one bill item is required');
  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxablePaise = 0;
  const taxComponents = [];
  const lineSnapshots = [];

  for (const item of items) {
    const quantity = Number(item.quantity);
    const unitPaise = paiseFromDecimal(item.unit_price);
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new Error('Invalid item quantity');
    const lineSubtotal = unitPaise * quantity;
    subtotalPaise += lineSubtotal;

    const taxRule = taxRules.find(rule =>
      rule.scope_type === 'PRODUCT' && Number(rule.scope_id) === Number(item.menu_item_id)
    ) || taxRules.find(rule =>
      rule.scope_type === 'CATEGORY' && String(rule.scope_id) === String(item.category_id)
    ) || taxRules.find(rule => rule.scope_type === 'ALL');

    const selectedRule = taxRule || (defaultTaxRateBps > 0 ? {
      id: null, name: 'Configured default', type: 'GST', rate_bps: defaultTaxRateBps,
      components: [{name: 'Tax', rate_share: 100}], tax_inclusive: taxInclusive
    } : null);

    let lineDiscount = 0;
    for (const discount of discountRules) {
      const applies = discount.scope_type === 'ALL'
        || (discount.scope_type === 'PRODUCT' && Number(discount.scope_id) === Number(item.menu_item_id))
        || (discount.scope_type === 'CATEGORY' && String(discount.scope_id) === String(item.category_id));
      if (!applies) continue;
      if (discount.discount_type === 'PERCENT') {
        lineDiscount += percentOf(lineSubtotal, Number(discount.value_bps_or_paise));
      } else {
        lineDiscount += Number(discount.value_bps_or_paise);
      }
    }
    lineDiscount = Math.min(lineDiscount, lineSubtotal);
    discountPaise += lineDiscount;
    const taxBase = selectedRule?.tax_inclusive
      ? lineSubtotal - lineDiscount - percentOf(lineSubtotal - lineDiscount, Number(selectedRule.rate_bps))
      : lineSubtotal - lineDiscount;
    const lineTaxable = taxBase;
    taxablePaise += lineTaxable;

    if (selectedRule && Number(selectedRule.rate_bps) > 0) {
      for (const component of (selectedRule.components || [])) {
        const componentPaise = percentOf(lineTaxable, Number(component.rate_bps || 0));
        const existing = taxComponents.find(row => row.name === component.name);
        if (existing) existing.amount_paise += componentPaise;
        else taxComponents.push({name: component.name, rate_bps: Number(component.rate_bps || 0), amount_paise: componentPaise});
      }
    }

    lineSnapshots.push({
      menu_item_id: item.menu_item_id ?? null,
      name: item.name,
      quantity,
      unit_price_paise: unitPaise,
      subtotal_paise: lineSubtotal,
      discount_paise: lineDiscount,
      tax_rule_id: selectedRule?.id ?? null,
      tax_rule_version: selectedRule?.version ?? null,
      taxable_paise: lineTaxable
    });
  }

  if (!discountBeforeTax && discountPaise) {
    taxablePaise = Math.max(0, subtotalPaise - discountPaise);
  }
  const taxTotal = taxComponents.reduce((sum, component) => sum + component.amount_paise, 0);
  const beforeRounding = subtotalPaise - discountPaise + taxTotal + additionalChargesPaise;
  const {grandTotalPaise, roundingPaise} = applyRounding(beforeRounding, roundingMethod);

  return {
    subtotal_paise: subtotalPaise,
    discount_paise: discountPaise,
    taxable_paise: taxablePaise,
    tax_components: taxComponents,
    additional_charges_paise: additionalChargesPaise,
    rounding_paise: roundingPaise,
    grand_total_paise: grandTotalPaise,
    items: lineSnapshots
  };
}
