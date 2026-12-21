export function parsePaise(value){
 const amount=String(value??'').trim();
 if(!/^\d+(?:\.\d{1,2})?$/.test(amount))return null;
 const[rupees,fraction='']=amount.split('.');
 const paise=Number(rupees)*100+Number((fraction+'00').slice(0,2));
 return Number.isSafeInteger(paise)?paise:null;
}

export function parsePreparationMinutes(value,maxMinutes){
 const amount=typeof value==='number'
  ?value
  :typeof value==='string'&&value.trim()?Number(value):NaN;
 return Number.isSafeInteger(amount)&&amount>=1&&amount<=maxMinutes?amount:null;
}

export function validateCashReceipt(receivedAmount,totalAmount){
 const receivedPaise=parsePaise(receivedAmount);
 const totalPaise=parsePaise(totalAmount);
 if(receivedPaise===null)return{valid:false,reason:'invalid_amount'};
 if(totalPaise===null)return{valid:false,reason:'invalid_total'};
 if(receivedPaise>totalPaise)return{valid:false,reason:'overpayment'};
 if(receivedPaise<totalPaise)return{valid:false,reason:'underpayment'};
 return{valid:true,receivedPaise,totalPaise};
}
