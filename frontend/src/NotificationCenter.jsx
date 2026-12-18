import React,{useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {io} from 'socket.io-client';
import {mergeNotifications,sortPendingNotifications} from './notificationQueue.js';
import './notifications.css';

const apiBaseUrl=(import.meta.env.VITE_API_URL||'/api').replace(/\/+$/,'');
const socketUrl=apiBaseUrl.startsWith('http')?new URL(apiBaseUrl).origin:window.location.origin;
const money=value=>'₹'+Number(value||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const typeLabel={
 NEW_ORDER:'New order',
 BILL_REQUESTED:'Final bill requested',
 UPI_PAYMENT_REQUESTED:'UPI payment request',
 CASH_PAYMENT_REQUESTED:'Cash payment pending',
 SESSION_END_REQUESTED:'Session ready to close'
};
const soundGroups={
 NEW_ORDER:'order',
 BILL_REQUESTED:'payment',
 UPI_PAYMENT_REQUESTED:'payment',
 CASH_PAYMENT_REQUESTED:'payment',
 SESSION_END_REQUESTED:'session'
};
const defaultSoundSettings={order:true,payment:true,session:true};

function settingsStorageKey(userId){
 return `cafe-notification-sounds:${userId||'staff'}`;
}
function readSoundSettings(userId){
 try{
  const saved=window.localStorage.getItem(settingsStorageKey(userId));
  return saved?{...defaultSoundSettings,...JSON.parse(saved)}:defaultSoundSettings;
 }catch(error){
  console.error('Notification sound preferences could not be loaded:',error);
  return defaultSoundSettings;
 }
}
function playTone(context,group){
 const patterns={
  order:[[880,0],[1174,0.2],[880,0.4],[1174,0.58]],
  payment:[[523,0],[784,0.11],[1046,0.22],[659,0.48]],
  session:[[523,0],[659,0.18],[784,0.36],[1046,0.58]]
 };
 (patterns[group]||patterns.order).forEach(([frequency,offset])=>{
  const start=context.currentTime+offset;
  const oscillator=context.createOscillator();
  const gain=context.createGain();
  oscillator.type=group==='payment'?'triangle':'sine';
  oscillator.frequency.setValueAtTime(frequency,start);
  gain.gain.setValueAtTime(0.001,start);
  gain.gain.exponentialRampToValueAtTime(0.07,start+0.018);
  gain.gain.exponentialRampToValueAtTime(0.001,start+0.15);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start+0.16);
 });
}
function notificationSummary(notification){
 const payload=notification.payload||{};
 return `${payload.table_name||'Cafe'} · ${money(payload.grand_total??payload.total)}`;
}

export default function NotificationCenter({api,userId}){
 const navigate=useNavigate();
 const[notifications,setNotifications]=useState([]);
 const[menuOpen,setMenuOpen]=useState(false);
 const[settingsOpen,setSettingsOpen]=useState(false);
 const[modalOpen,setModalOpen]=useState(false);
 const[activeId,setActiveId]=useState(null);
 const[dismissedIds,setDismissedIds]=useState(()=>new Set());
 const[eta,setEta]=useState(15);
 const[reason,setReason]=useState('');
 const[busy,setBusy]=useState(false);
 const[error,setError]=useState('');
 const[khataOpen,setKhataOpen]=useState(false);
 const[khataSearch,setKhataSearch]=useState('');
 const[khataCustomers,setKhataCustomers]=useState([]);
 const[selectedKhataCustomer,setSelectedKhataCustomer]=useState(null);
 const[creatingCustomer,setCreatingCustomer]=useState(false);
 const[customerName,setCustomerName]=useState('');
 const[customerMobile,setCustomerMobile]=useState('');
 const[receivedAmount,setReceivedAmount]=useState('0');
 const[soundSettings,setSoundSettings]=useState(()=>readSoundSettings(userId));
 const audioContext=useRef(null);
 const soundSettingsRef=useRef(soundSettings);
 const seenIds=useRef(new Set());
 const activeIdRef=useRef(activeId);

 soundSettingsRef.current=soundSettings;
 activeIdRef.current=activeId;

 useEffect(()=>{
  try{
   window.localStorage.setItem(settingsStorageKey(userId),JSON.stringify(soundSettings));
  }catch(storageError){
   console.error('Notification sound preferences could not be saved:',storageError);
  }
 },[soundSettings,userId]);

 useEffect(()=>{
  let active=true;
  async function load(){
   try{
    const rows=await api('/notifications');
    if(!active)return;
    for(const notification of rows)seenIds.current.add(Number(notification.id));
    setNotifications(current=>mergeNotifications(current,rows));
    setError('');
   }catch(loadError){
    if(!active)return;
    console.error('Notification refresh failed:',loadError);
    setError(loadError.message);
   }
  }
  load();
  const timer=setInterval(load,15000);
  const socket=io(socketUrl,{autoConnect:false,auth:{token:localStorage.getItem('token')}});
  socket.on('connect',()=>{
   socket.emit('staff:subscribe',result=>{
    if(result?.error)setError(result.error);
    else load();
   });
  });
  socket.on('notification:new',notification=>{
   const id=Number(notification.id);
   const isNew=!seenIds.current.has(id);
   seenIds.current.add(id);
   setNotifications(current=>mergeNotifications(current,[notification]));
   setDismissedIds(current=>{
    if(!current.has(id))return current;
    const next=new Set(current);next.delete(id);return next;
   });
   if(isNew){
    announce(notification);
    setError('');
   }
  });
  socket.on('notification:reminder',notification=>{
   const id=Number(notification.id);
   seenIds.current.add(id);
   setNotifications(current=>mergeNotifications(current,[notification]));
   setDismissedIds(current=>{
    if(!current.has(id))return current;
    const next=new Set(current);next.delete(id);return next;
   });
   announce(notification,true);
  });
  socket.on('notification:read',update=>{
   setNotifications(current=>mergeNotifications(current,[update]));
  });
  socket.on('notification:updated',update=>{
   setNotifications(current=>mergeNotifications(current,[update]));
  });
  socket.on('notification:resolved',update=>{
   const resolved={...update,resolved_at:update.resolved_at||new Date().toISOString(),next_reminder_at:null};
   setNotifications(current=>mergeNotifications(current,[resolved]));
   if(Number(activeIdRef.current)===Number(update.id)){
    setActiveId(null);setModalOpen(false);
   }
  });
  socket.connect();
  return()=>{active=false;clearInterval(timer);socket.disconnect();};
 },[]);

 useEffect(()=>{
  if(modalOpen||activeId!==null)return;
  const next=sortPendingNotifications(notifications)
   .find(notification=>!dismissedIds.has(Number(notification.id)));
  if(!next)return;
  setActiveId(Number(next.id));
  setModalOpen(true);
  markRead(next);
 },[notifications,dismissedIds,modalOpen,activeId]);

 useEffect(()=>{
  if(!khataOpen)return undefined;
  let active=true;
  const timer=setTimeout(async()=>{
   try{
    const result=await api(`/customers?filter=ALL&search=${encodeURIComponent(khataSearch)}`);
    if(active)setKhataCustomers(result.customers||[]);
   }catch(searchError){
    if(active)setError(searchError.message);
   }
  },180);
  return()=>{active=false;clearTimeout(timer);};
 },[khataOpen,khataSearch]);

 const selected=notifications.find(row=>Number(row.id)===Number(activeId));
 const payload=selected?.payload||{};
 const notificationType=selected?.notification_type;
 const pending=sortPendingNotifications(notifications);
 const pendingCount=pending.length;
 const unreadCount=notifications.filter(row=>!row.read_at&&!row.resolved_at).length;
 const orderCount=pending.filter(row=>row.notification_type==='NEW_ORDER').length;
 const paymentCount=pending.filter(row=>['BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED'].includes(row.notification_type)).length;
 const sessionCount=pending.filter(row=>row.notification_type==='SESSION_END_REQUESTED').length;
 const slips=payload.slips||[];
 const orderItems=payload.items||[];
 const isPaymentNotification=['BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED'].includes(notificationType);
 const isPaymentRequest=['UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED'].includes(notificationType);
 const billTotal=Number(payload.grand_total||0);
 const paidAmount=Number(receivedAmount||0);
 const dueAmount=Math.max(0,Math.round((billTotal-paidAmount)*100)/100);
 const settlementAllowed=notificationType==='SESSION_END_REQUESTED'
  &&(
   ['PAID','DUE','PARTIAL'].includes(payload.payment_status)
   ||(billTotal===0&&Number(payload.paid_amount||0)===0&&Number(payload.amount_due||0)===0)
  );

 function announce(notification){
  const group=soundGroups[notification.notification_type]||'order';
  if(soundSettingsRef.current[group]&&audioContext.current?.state==='running'){
   playTone(audioContext.current,group);
  }
  if('Notification'in window&&window.Notification.permission==='granted'){
   const browserNotification=new window.Notification(typeLabel[notification.notification_type]||'Cafe notification',{
    body:notificationSummary(notification),
    tag:`cafe-notification-${notification.id}`
   });
   browserNotification.onclick=()=>window.focus();
  }
 }

 async function enableAlerts(){
  if(!audioContext.current){
   const AudioContextClass=window.AudioContext||window.webkitAudioContext;
   if(AudioContextClass){
    try{audioContext.current=new AudioContextClass();await audioContext.current.resume();}
    catch(audioError){console.error('Notification audio could not be enabled:',audioError);setError('Alert sounds could not be enabled in this browser.');}
   }
  }else if(audioContext.current.state==='suspended'){
   try{await audioContext.current.resume();}
   catch(audioError){console.error('Notification audio could not be resumed:',audioError);setError('Alert sounds could not be resumed.');}
  }
  if('Notification'in window&&window.Notification.permission==='default'){
   try{await window.Notification.requestPermission();}
   catch(permissionError){console.error('Browser notification permission request failed:',permissionError);}
  }
 }

 async function markRead(notification){
  if(notification.read_at)return;
  try{
   const updated=await api(`/notifications/${notification.id}/read`,{method:'PATCH'});
   setNotifications(current=>mergeNotifications(current,[updated]));
  }catch(readError){setError(readError.message);}
 }

 function finishNotification(notification){
  const resolvedAt=new Date().toISOString();
  setNotifications(current=>current.map(row=>Number(row.id)===Number(notification.id)
   ?{...row,resolved_at:resolvedAt,next_reminder_at:null}
   :row));
  setDismissedIds(current=>{
   if(!current.has(Number(notification.id)))return current;
   const next=new Set(current);next.delete(Number(notification.id));return next;
  });
  setActiveId(null);
  setModalOpen(false);
  setKhataOpen(false);
  setSelectedKhataCustomer(null);
  setReceivedAmount('0');
  setKhataSearch('');
  setCreatingCustomer(false);
 }

 function closePopup(){
  if(activeId!==null){
   setDismissedIds(current=>new Set([...current,Number(activeId)]));
  }
  setActiveId(null);
  setModalOpen(false);
 }

 function openNotification(notification){
  if(activeId!==null&&Number(activeId)!==Number(notification.id)){
   setDismissedIds(current=>new Set([...current,Number(activeId)]));
  }
  setDismissedIds(current=>{
   if(!current.has(Number(notification.id)))return current;
   const next=new Set(current);next.delete(Number(notification.id));return next;
  });
  setActiveId(Number(notification.id));
  setModalOpen(true);
  setMenuOpen(false);
  setKhataOpen(false);
  setReceivedAmount('0');
  setSelectedKhataCustomer(null);
  setReason('');
  setError('');
  markRead(notification);
 }

 async function updateOrder(status){
  if(!selected)return;
  setBusy(true);setError('');
  try{
   await api(`/orders/${payload.order_id}/status`,{
    method:'PATCH',
    body:JSON.stringify(status==='ACCEPTED'
     ?{status,estimated_minutes:eta}
     :{status,reason:reason.trim()})
   });
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function verifyPayment(){
  if(!selected||!payload.payment_request_id)return;
  const method=notificationType==='CASH_PAYMENT_REQUESTED'?'CASH':'UPI';
  if(!window.confirm(method==='CASH'
   ?`Confirm ₹${billTotal.toFixed(2)} cash was physically received for ${payload.table_name}?`
   :`Confirm you verified the actual UPI credit of ₹${billTotal.toFixed(2)} for ${payload.table_name}?`))return;
  setBusy(true);setError('');
  try{
   await api(`/admin/payments/${payload.payment_request_id}/verify`,{method:'POST'});
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function addDueToKhata(){
  if(!selected||!payload.bill_id||!selectedKhataCustomer)return;
  if(!Number.isFinite(paidAmount)||paidAmount<0||paidAmount>=billTotal){
   setError('Enter an amount received that is less than the bill total. Use payment verification for the full amount.');
   return;
  }
  if(!window.confirm(`Record ${money(paidAmount)} received${paidAmount>0?` and add ${money(dueAmount)}`:''} to ${selectedKhataCustomer.customer_name}'s Khata? The due amount will remain outstanding.`))return;
  setBusy(true);setError('');
  try{
   if(paidAmount===0&&notificationType==='BILL_REQUESTED'){
    await api(`/bills/${payload.bill_id}/mark-due`,{
     method:'POST',
     body:JSON.stringify({customer_id:selectedKhataCustomer.id,confirmed:true})
    });
   }else{
    await api(`/admin/payments/${payload.payment_request_id}/settle-with-khata`,{
     method:'POST',
     body:JSON.stringify({
      customer_id:selectedKhataCustomer.id,
      paid_amount:paidAmount,
      confirmed:true
     })
    });
   }
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function createKhataCustomer(event){
  event.preventDefault();
  setBusy(true);setError('');
  try{
   const result=await api('/customers',{
    method:'POST',
    body:JSON.stringify({customer_name:customerName,mobile:customerMobile})
   });
   setSelectedKhataCustomer(result.customer);
   setCustomerName('');setCustomerMobile('');setCreatingCustomer(false);
   setKhataSearch(`${result.customer.customer_name} · ${result.customer.mobile}`);
  }catch(createError){setError(createError.message);}
  finally{setBusy(false);}
 }

 async function closeSession(){
  if(!selected||!settlementAllowed)return;
  if(Number(payload.amount_due)>0&&!window.confirm(
   `Close ${payload.table_name} after confirming ${money(payload.amount_due)} remains recorded in ${payload.customer_name||'the customer'}'s Khata?`
  ))return;
  setBusy(true);setError('');
  try{
   await api(`/admin/sessions/${payload.session_id}/close`,{method:'POST'});
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function refreshNotifications(){
  try{
   const rows=await api('/notifications');
   setNotifications(current=>mergeNotifications(current,rows));
  }catch(refreshError){
   console.error('Notification refresh failed after action:',refreshError);
   setError(refreshError.message);
  }
 }

 async function openBilling(){
  closePopup();
  navigate('/billing');
 }

 function previewSound(group){
  enableAlerts().then(()=>{
   if(audioContext.current?.state==='running')playTone(audioContext.current,group);
  });
 }

 function toggleSound(group){
  setSoundSettings(current=>({...current,[group]:!current[group]}));
 }

 async function toggleMenu(){
  if(!menuOpen)await enableAlerts();
  setSettingsOpen(false);
  setMenuOpen(open=>!open);
 }

 const history=notifications
  .filter(row=>row.resolved_at)
  .sort((left,right)=>new Date(right.created_at)-new Date(left.created_at))
  .slice(0,100);
 const notificationRows=[...pending,...history];

 return <>
  <div className="notification-anchor">
   <button className="notification-bell" type="button" aria-label={`Notifications${unreadCount?`, ${unreadCount} unread`:''}`} onClick={toggleMenu}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
    {pendingCount>0&&<b>{pendingCount>99?'99+':pendingCount}</b>}
   </button>
   {menuOpen&&<div className="notification-menu">
    <header>
     <div><strong>Notifications · {pendingCount} pending</strong><small>{orderCount} orders · {paymentCount} payments · {sessionCount} sessions</small><small>{unreadCount} new · priority queue</small></div>
     <button type="button" onClick={()=>setMenuOpen(false)} aria-label="Close notifications">×</button>
    </header>
    <div className="notification-menu-tools">
     <button type="button" onClick={()=>setSettingsOpen(open=>!open)}>{settingsOpen?'Hide':'Alert sound settings'}</button>
    </div>
    {settingsOpen&&<section className="notification-sound-settings" aria-label="Alert sound settings">
     <strong>Sound alerts · this device</strong>
     {[['order','New order · double chime'],['payment','Payment · register chime'],['session','Session end · confirmation']].map(([group,label])=><div key={group}>
      <label><input type="checkbox" checked={soundSettings[group]} onChange={()=>toggleSound(group)}/><span>{label}</span></label>
      <button type="button" onClick={()=>previewSound(group)}>Preview</button>
     </div>)}
    </section>}
    {error&&<p className="notification-error" role="alert">{error}</p>}
    {notificationRows.length?notificationRows.map(notification=><button
     className={`notification-row${notification.resolved_at?' resolved':''}${notification.read_at?' read':''}`}
     key={notification.id}
     type="button"
     onClick={()=>openNotification(notification)}
    >
     <span className={`notification-dot ${notification.notification_type?.toLowerCase()}`}/>
     <span className="notification-row-copy">
      <strong>{typeLabel[notification.notification_type]||'Cafe notification'}</strong>
      <small>{notificationSummary(notification)}{notification.payload?.slip_no?` · Slip ${String(notification.payload.slip_no).padStart(2,'0')}`:''}</small>
      <small>{new Date(notification.created_at).toLocaleString('en-IN',{dateStyle:'short',timeStyle:'short'})}{!notification.resolved_at&&notification.reminder_count>0?` · Reminder ${notification.reminder_count}/3`:''}</small>
     </span>
     {notification.resolved_at?<span className="notification-state">Done</span>:!notification.read_at?<span className="notification-state new">New</span>:null}
    </button>):<p className="notification-empty">No notifications yet.</p>}
   </div>}
  </div>
  {modalOpen&&selected&&<div className="notification-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)closePopup();}}>
   <section className="notification-dialog" role="dialog" aria-modal="true" aria-labelledby="notification-title">
    <header className="notification-dialog-header">
     <div><span className="notification-eyebrow">{typeLabel[notificationType]||'Cafe notification'} · {pendingCount} pending</span><small>{new Date(selected.created_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}{selected.reminder_count>0?` · Reminder ${selected.reminder_count}/3`:''}</small></div>
     <button type="button" onClick={closePopup} aria-label="Close notification">×</button>
    </header>
    <h1 id="notification-title">
     {notificationType==='NEW_ORDER'?'New Order Received!':notificationType==='SESSION_END_REQUESTED'?'Session Ready to Close':notificationType==='CASH_PAYMENT_REQUESTED'?'Cash Payment Pending':notificationType==='UPI_PAYMENT_REQUESTED'?'Verify UPI Payment':'Customer Requested Bill'}
    </h1>
    <p className="notification-table-label">Table <strong>{payload.table_name||'—'}</strong>{payload.slip_no?<> · Slip <strong>{String(payload.slip_no).padStart(2,'0')}</strong></>:<> · Active Session</>}</p>
    {notificationType==='NEW_ORDER'?<div className="notification-details">
     <h2>Order Details</h2>
     {orderItems.map((item,index)=><div className="notification-item" key={`${item.item_name}-${index}`}>
      <span><strong>{item.item_name}</strong><small>{item.quantity} × {money(item.unit_price)}</small></span><b>{money(item.line_total)}</b>
     </div>)}
     <div className="notification-total"><span>Total Amount</span><strong>{money(payload.total)}</strong></div>
     <label className="notification-eta">Preparation time
      <select value={eta} onChange={event=>setEta(Number(event.target.value))}>
       {[5,10,15,20,25,30,45,60].map(minutes=><option key={minutes} value={minutes}>{minutes} minutes</option>)}
      </select>
     </label>
     <label className="notification-reason">Rejection reason
      <input value={reason} maxLength={255} onChange={event=>setReason(event.target.value)} placeholder="Required to reject this order"/>
     </label>
    </div>:isPaymentNotification?<div className="notification-details">
     <h2>{isPaymentRequest?'Payment Verification':'Final Bill Request'}</h2>
     {slips.map((slip,index)=><div className="notification-slip" key={`${slip.slip_no}-${index}`}>
      <strong>Slip {String(slip.slip_no).padStart(2,'0')} <span>{money(slip.total)}</span></strong>
      {slip.items.map((item,itemIndex)=><div className="notification-item" key={`${item.item_name}-${itemIndex}`}>
       <span>{item.item_name} × {item.quantity}</span><b>{money(item.line_total)}</b>
      </div>)}
     </div>)}
     <div className="notification-bill-lines"><span>Subtotal <b>{money(payload.subtotal)}</b></span><span>Tax / Charges <b>{money(payload.tax_amount)}</b></span>{Number(payload.discount)>0&&<span>Discount <b>−{money(payload.discount)}</b></span>}</div>
     <div className="notification-total"><span>Grand Total</span><strong>{money(billTotal)}</strong></div>
     <p className="notification-payment-method">Payment selected: <strong>{payload.payment_method||'Not selected'}</strong></p>
     {notificationType==='UPI_PAYMENT_REQUESTED'&&<p className="notification-payment-method">Customer UPI reference: <strong>{payload.customer_reference||'Not submitted'}</strong></p>}
     {isPaymentRequest&&<div className="notification-payment-actions">
      <label>Amount received · enter the verified amount for partial payment
       <span><b>₹</b><input inputMode="decimal" type="number" min="0" max={billTotal} step="0.01" value={receivedAmount} onChange={event=>setReceivedAmount(event.target.value)}/></span>
      </label>
      <small>{dueAmount>0?`${money(dueAmount)} will remain due if transferred to Khata.`:'Full bill amount entered.'}</small>
     </div>}
     {khataOpen&&<div className="notification-khata-panel">
      <h3>Due Payment · Customer Khata</h3>
      <p>{money(dueAmount)} will remain outstanding for this customer.</p>
      {!creatingCustomer?<>
       <label>Find customer by name or mobile
        <input value={khataSearch} onChange={event=>{setKhataSearch(event.target.value);setSelectedKhataCustomer(null);}} placeholder="Search customer"/>
       </label>
       {!selectedKhataCustomer&&<div className="notification-khata-list">
        {khataCustomers.map(customer=><button type="button" key={customer.id} onClick={()=>{setSelectedKhataCustomer(customer);setKhataSearch(`${customer.customer_name} · ${customer.mobile}`);}}>
         <span><b>{customer.customer_name}</b><small>{customer.mobile}</small></span><strong>{money(customer.outstanding)}</strong>
        </button>)}
        {!khataCustomers.length&&<small>No customer found. Create an account with name and mobile.</small>}
       </div>}
       {selectedKhataCustomer&&<p className="notification-khata-selected">Selected: <strong>{selectedKhataCustomer.customer_name}</strong> · {selectedKhataCustomer.mobile}</p>}
       {!selectedKhataCustomer&&<button className="notification-khata-create-toggle" type="button" onClick={()=>setCreatingCustomer(true)}>＋ Create new customer</button>}
      </>:<form className="notification-khata-create" onSubmit={createKhataCustomer}>
       <label>Customer name *<input required maxLength={150} value={customerName} onChange={event=>setCustomerName(event.target.value)}/></label>
       <label>Mobile number *<input required inputMode="tel" maxLength={20} value={customerMobile} onChange={event=>setCustomerMobile(event.target.value)}/></label>
       <div><button type="button" onClick={()=>setCreatingCustomer(false)}>Back</button><button type="submit" disabled={busy}>{busy?'Saving…':'Save customer'}</button></div>
      </form>}
      <button className="notification-khata-submit" type="button" disabled={!selectedKhataCustomer||busy||dueAmount<=0} onClick={addDueToKhata}>
       {busy?'Please wait…':`Confirm ${money(dueAmount)} Due in Khata`}
      </button>
     </div>}
    </div>:<div className="notification-details notification-session-details">
     <h2>Session Management</h2>
     <div><span>Status</span><strong>{billTotal===0?'No payment due':payload.payment_status==='PAID'?'Payment verified':'Added to Customer Khata'}</strong></div>
     <div><span>Orders</span><strong>{payload.order_count||0}</strong></div>
     <div><span>Final bill</span><strong>{money(payload.grand_total)}</strong></div>
     <div><span>Paid</span><strong>{money(payload.paid_amount)}</strong></div>
     {Number(payload.amount_due)>0&&<div className="notification-session-due"><span>Outstanding in Khata · {payload.customer_name||'Customer'}</span><strong>{money(payload.amount_due)}</strong></div>}
    </div>}
    {error&&<p className="notification-error" role="alert">{error}</p>}
    {selected.resolved_at&&<p className="notification-resolved">This notification has already been handled.</p>}
    <footer className="notification-actions">
     {selected.resolved_at?<button className="notification-open-bill" type="button" onClick={closePopup}>Close</button>:notificationType==='NEW_ORDER'?<>
      <button className="notification-reject" type="button" disabled={busy||!reason.trim()} onClick={()=>updateOrder('CANCELLED')}>Reject Order</button>
      <button className="notification-accept" type="button" disabled={busy} onClick={()=>updateOrder('ACCEPTED')}>{busy?'Please wait…':'Accept Order'}</button>
     </>:isPaymentNotification?<>
      {isPaymentRequest&&<button className="notification-accept" type="button" disabled={busy||Number(receivedAmount)!==billTotal} onClick={verifyPayment}>
       {busy?'Please wait…':notificationType==='CASH_PAYMENT_REQUESTED'?'Confirm Cash Received':'Verify UPI Payment'}
      </button>}
      {payload.bill_id&&<button className="notification-khata-open" type="button" disabled={busy} onClick={()=>{setKhataOpen(open=>!open);setSelectedKhataCustomer(null);setKhataSearch('');setCreatingCustomer(false);setReceivedAmount('0');}}>
       {khataOpen?'Hide Khata':'Due Payment · Add to Khata'}
      </button>}
      <button className="notification-open-bill" type="button" onClick={openBilling}>Open Bill & Verify</button>
     </>:<>
      <button className="notification-accept" type="button" disabled={busy||!settlementAllowed} onClick={closeSession}>{busy?'Please wait…':'End Table Session'}</button>
     </>}
    </footer>
   </section>
  </div>}
 </>;
}
