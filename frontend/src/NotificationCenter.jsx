import React,{useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {io} from 'socket.io-client';
import './notifications.css';

const apiBaseUrl=(import.meta.env.VITE_API_URL||'/api').replace(/\/+$/,'');
const socketUrl=apiBaseUrl.startsWith('http')?new URL(apiBaseUrl).origin:window.location.origin;
const money=value=>'₹'+Number(value||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const typeLabel={
 NEW_ORDER:'New order',
 BILL_REQUESTED:'Final bill requested',
 CASH_PAYMENT_REQUESTED:'Cash payment pending'
};
function keepPendingAndRecentHistory(rows){
 const ordered=rows.sort((left,right)=>new Date(right.created_at)-new Date(left.created_at));
 return[
  ...ordered.filter(row=>!row.resolved_at),
  ...ordered.filter(row=>row.resolved_at).slice(0,100)
 ].sort((left,right)=>new Date(right.created_at)-new Date(left.created_at));
}
function playNotificationSound(context,type){
 const notes=type==='NEW_ORDER'?[880,1174]:[659,523,659];
 notes.forEach((frequency,index)=>{
  const start=context.currentTime+index*0.16;
  const oscillator=context.createOscillator();
  const gain=context.createGain();
  oscillator.frequency.setValueAtTime(frequency,start);
  gain.gain.setValueAtTime(0.001,start);
  gain.gain.exponentialRampToValueAtTime(0.08,start+0.015);
  gain.gain.exponentialRampToValueAtTime(0.001,start+0.14);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start+0.15);
 });
}

export default function NotificationCenter({api}){
 const navigate=useNavigate();
 const[notifications,setNotifications]=useState([]);
 const[menuOpen,setMenuOpen]=useState(false);
 const[modalOpen,setModalOpen]=useState(false);
 const[selectedId,setSelectedId]=useState(null);
 const[eta,setEta]=useState(15);
 const[reason,setReason]=useState('');
 const[busy,setBusy]=useState(false);
 const[error,setError]=useState('');
 const initialAlertShown=useRef(false);
 const audioContext=useRef(null);

 async function load(){
  try{
   const rows=await api('/notifications');
   setNotifications(current=>{
    const merged=new Map(rows.map(row=>[Number(row.id),row]));
    for(const existing of current){
     const latest=merged.get(Number(existing.id));
     if(!latest)merged.set(Number(existing.id),existing);
     else{
      const latestIsNewer=new Date(latest.created_at)>new Date(existing.created_at);
      merged.set(Number(existing.id),{
       ...latest,
       read_at:latestIsNewer?latest.read_at:latest.read_at||existing.read_at,
       resolved_at:latestIsNewer?latest.resolved_at:latest.resolved_at||existing.resolved_at
      });
     }
    }
    return keepPendingAndRecentHistory([...merged.values()]);
   });
   if(!initialAlertShown.current){
    initialAlertShown.current=true;
    const pending=rows.find(row=>!row.resolved_at);
    if(pending){setSelectedId(pending.id);setModalOpen(true);}
   }
   setError('');
  }catch(loadError){
   console.error('Notification refresh failed:',loadError);
   setError(loadError.message);
  }
 }

 useEffect(()=>{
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
   setNotifications(current=>keepPendingAndRecentHistory([
    notification,
    ...current.filter(row=>Number(row.id)!==Number(notification.id))
   ]));
   setSelectedId(notification.id);
   setModalOpen(true);
   setError('');
   const title=typeLabel[notification.notification_type]||'Cafe notification';
   if('Notification'in window&&window.Notification.permission==='granted'){
    const browserNotification=new window.Notification(title,{
     body:`${notification.payload?.table_name||'Cafe'} · ${money(notification.payload?.grand_total??notification.payload?.total)}`,
     tag:`cafe-notification-${notification.id}`
    });
    browserNotification.onclick=()=>window.focus();
   }
   const context=audioContext.current;
   if(context)playNotificationSound(context,notification.notification_type);
  });
  socket.on('notification:read',update=>{
   setNotifications(current=>keepPendingAndRecentHistory(current.map(row=>Number(row.id)===Number(update.id)?{...row,read_at:update.read_at}:row)));
  });
  socket.on('notification:resolved',update=>{
   setNotifications(current=>keepPendingAndRecentHistory(current.map(row=>Number(row.id)===Number(update.id)?{...row,resolved_at:new Date().toISOString()}:row)));
  });
  socket.connect();
  return()=>{clearInterval(timer);socket.disconnect();};
 },[]);

 const selected=notifications.find(row=>Number(row.id)===Number(selectedId));
 const pendingCount=notifications.filter(row=>!row.resolved_at).length;
 const unreadCount=notifications.filter(row=>!row.read_at&&!row.resolved_at).length;
 const orderCount=notifications.filter(row=>row.notification_type==='NEW_ORDER'&&!row.resolved_at).length;
 const billCount=notifications.filter(row=>row.notification_type==='BILL_REQUESTED'&&!row.resolved_at).length;
 const cashCount=notifications.filter(row=>row.notification_type==='CASH_PAYMENT_REQUESTED'&&!row.resolved_at).length;
 const payload=selected?.payload||{};
 const notificationType=selected?.notification_type;
 const slips=payload.slips||[];
 const orderItems=payload.items||[];

 async function enableAlerts(){
  if(!audioContext.current){
   const AudioContextClass=window.AudioContext||window.webkitAudioContext;
   if(AudioContextClass){
    try{
     audioContext.current=new AudioContextClass();
     await audioContext.current.resume();
    }catch(audioError){
     console.error('Notification audio could not be enabled:',audioError);
     audioContext.current=null;
    }
   }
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
   setNotifications(current=>current.map(row=>Number(row.id)===Number(updated.id)?updated:row));
  }catch(readError){setError(readError.message);}
 }

 function openNotification(notification){
  setSelectedId(notification.id);
  setModalOpen(true);
  setMenuOpen(false);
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
   setModalOpen(false);
   await load();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function confirmCash(){
  if(!selected||!window.confirm(`Confirm that ₹${Number(payload.grand_total||0).toFixed(2)} cash was physically received for ${payload.table_name}?`))return;
  setBusy(true);setError('');
  try{
   await api(`/admin/payments/${payload.payment_request_id}/verify`,{method:'POST'});
   setModalOpen(false);
   await load();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 function openBilling(){
  setModalOpen(false);
  navigate('/billing');
 }

 async function toggleMenu(){
  if(!menuOpen)await enableAlerts();
  setMenuOpen(open=>!open);
 }

 return <>
  <div className="notification-anchor">
   <button className="notification-bell" type="button" aria-label={`Notifications${unreadCount?`, ${unreadCount} unread`:''}`} onClick={toggleMenu}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
    {pendingCount>0&&<b>{pendingCount>99?'99+':pendingCount}</b>}
   </button>
   {menuOpen&&<div className="notification-menu">
    <header><div><strong>Notifications</strong><small>{orderCount} orders · {billCount} bills · {cashCount} cash pending</small><small>{pendingCount} pending · {unreadCount} new</small></div><button type="button" onClick={()=>setMenuOpen(false)} aria-label="Close notifications">×</button></header>
    {error&&<p className="notification-error" role="alert">{error}</p>}
    {notifications.length?notifications.map(notification=><button
     className={`notification-row${notification.resolved_at?' resolved':''}${notification.read_at?' read':''}`}
     key={notification.id}
     type="button"
     onClick={()=>openNotification(notification)}
    >
     <span className={`notification-dot ${notification.notification_type?.toLowerCase()}`}/>
     <span className="notification-row-copy">
      <strong>{typeLabel[notification.notification_type]||'Cafe notification'}</strong>
      <small>{notification.payload?.table_name||'Cafe'} · {notification.payload?.slip_no?`Slip ${String(notification.payload.slip_no).padStart(2,'0')} · `:''}{money(notification.payload?.grand_total??notification.payload?.total)}</small>
      <small>{new Date(notification.created_at).toLocaleString('en-IN',{dateStyle:'short',timeStyle:'short'})}</small>
     </span>
     {notification.resolved_at?<span className="notification-state">Done</span>:!notification.read_at?<span className="notification-state new">New</span>:null}
    </button>):<p className="notification-empty">No notifications yet.</p>}
   </div>}
  </div>
  {modalOpen&&selected&&<div className="notification-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setModalOpen(false);}}>
   <section className="notification-dialog" role="dialog" aria-modal="true" aria-labelledby="notification-title">
    <header className="notification-dialog-header">
     <div><span className="notification-eyebrow">{typeLabel[notificationType]||'Cafe notification'}</span><small>{new Date(selected.created_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</small></div>
     <button type="button" onClick={()=>setModalOpen(false)} aria-label="Close notification">×</button>
    </header>
    <h1 id="notification-title">
     {notificationType==='NEW_ORDER'?'New Order Received!':notificationType==='CASH_PAYMENT_REQUESTED'?'Cash Payment Pending':'Customer Requested Bill'}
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
    </div>:<div className="notification-details">
     <h2>Bill Details</h2>
     {slips.map((slip,index)=><div className="notification-slip" key={`${slip.slip_no}-${index}`}>
      <strong>Slip {String(slip.slip_no).padStart(2,'0')} <span>{money(slip.total)}</span></strong>
      {slip.items.map((item,itemIndex)=><div className="notification-item" key={`${item.item_name}-${itemIndex}`}>
       <span>{item.item_name} × {item.quantity}</span><b>{money(item.line_total)}</b>
      </div>)}
     </div>)}
     <div className="notification-bill-lines"><span>Subtotal <b>{money(payload.subtotal)}</b></span><span>Tax / Charges <b>{money(payload.tax_amount)}</b></span>{Number(payload.discount)>0&&<span>Discount <b>−{money(payload.discount)}</b></span>}</div>
     <div className="notification-total"><span>Grand Total</span><strong>{money(payload.grand_total)}</strong></div>
     <p className="notification-payment-method">Payment selected: <strong>{payload.payment_method||'Not selected'}</strong></p>
    </div>}
    {error&&<p className="notification-error" role="alert">{error}</p>}
    {selected.resolved_at&&<p className="notification-resolved">This notification has already been handled.</p>}
    <footer className="notification-actions">
     {selected.resolved_at?<button className="notification-open-bill" type="button" onClick={()=>setModalOpen(false)}>Close</button>:notificationType==='NEW_ORDER'?<>
      <button className="notification-reject" type="button" disabled={busy||!reason.trim()} onClick={()=>updateOrder('CANCELLED')}>Reject Order</button>
      <button className="notification-accept" type="button" disabled={busy} onClick={()=>updateOrder('ACCEPTED')}>{busy?'Please wait…':'Accept Order'}</button>
     </>:<>
      {notificationType==='CASH_PAYMENT_REQUESTED'&&<button className="notification-accept" type="button" disabled={busy} onClick={confirmCash}>{busy?'Please wait…':'Confirm Cash Received'}</button>}
      <button className="notification-open-bill" type="button" onClick={openBilling}>Open Bill & Verify</button>
     </>}
    </footer>
   </section>
  </div>}
 </>;
}
