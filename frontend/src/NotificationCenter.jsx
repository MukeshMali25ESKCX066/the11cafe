import React,{useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {io} from 'socket.io-client';
import {mergeNotifications,requiresAction,sortPendingNotifications} from './notificationQueue.js';
import './notifications.css';

const apiBaseUrl=(import.meta.env.VITE_API_URL||'/api').replace(/\/+$/,'');
const socketUrl=apiBaseUrl.startsWith('http')?new URL(apiBaseUrl).origin:window.location.origin;
const orderSoundUrl=`${import.meta.env.BASE_URL}sounds/order-notification.mp3`;
const paymentSoundUrl=`${import.meta.env.BASE_URL}sounds/payment-notification.mp3`;
const money=value=>'₹'+Number(value||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const typeLabel={
 NEW_ORDER:'New order',
 BILL_REQUESTED:'Final bill requested',
 UPI_PAYMENT_REQUESTED:'UPI payment request',
 CASH_PAYMENT_REQUESTED:'Cash payment pending',
 ORDER_PAYMENT_REQUESTED:'Order payment verification',
 SESSION_END_REQUESTED:'Session ready to close',
 LOGIN_SECURITY_ALERT:'Login security alert'
};
const soundGroups={
 NEW_ORDER:'order',
 BILL_REQUESTED:'payment',
 UPI_PAYMENT_REQUESTED:'payment',
 CASH_PAYMENT_REQUESTED:'payment',
 ORDER_PAYMENT_REQUESTED:'payment',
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
 if(notification.notification_type==='LOGIN_SECURITY_ALERT'){
  return `${payload.account_email||payload.account_name||'Staff account'} · ${payload.lockout_minutes||0}-minute lockout`;
 }
 if(notification.notification_type==='ORDER_PAYMENT_REQUESTED'){
  return `${payload.table_name||'Cafe'} · ${payload.method||payload.payment_method||'Payment'} · ${money(payload.amount??payload.total)}`;
 }
 return `${payload.table_name||'Cafe'} · ${money(payload.grand_total??payload.total)}`;
}
function notificationSoundGroup(notification){
 if(notification?.notification_type==='ORDER_PAYMENT_REQUESTED'){
  return (notification.payload?.method||notification.payload?.payment_method)==='CASH'?'order':'payment';
 }
 return soundGroups[notification?.notification_type]||'order';
}

export default function NotificationCenter({api,userId,role}){
 const navigate=useNavigate();
 const[notifications,setNotifications]=useState([]);
 const[menuOpen,setMenuOpen]=useState(false);
 const[settingsOpen,setSettingsOpen]=useState(false);
 const[modalOpen,setModalOpen]=useState(false);
 const[activeId,setActiveId]=useState(null);
 const[dismissedIds,setDismissedIds]=useState(()=>new Set());
 const[eta,setEta]=useState(15);
  const[etaSeconds,setEtaSeconds]=useState(0);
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
 const[proofUrl,setProofUrl]=useState('');
 const[proofPreviewOpen,setProofPreviewOpen]=useState(false);
 const[cashDueToKhata,setCashDueToKhata]=useState(false);
  const[duplicateKhataCustomer,setDuplicateKhataCustomer]=useState(null);
 const[soundSettings,setSoundSettings]=useState(()=>readSoundSettings(userId));
 const[soundUnlocked,setSoundUnlocked]=useState(false);
 const audioContext=useRef(null);
 const orderAudio=useRef(null);
 const paymentAudio=useRef(null);
 const soundUnlockedRef=useRef(false);
 const soundUnlockPromise=useRef(null);
 const soundSettingsRef=useRef(soundSettings);
 const seenIds=useRef(new Set());
 const activeIdRef=useRef(activeId);

 function shouldPersist(notification){
  return requiresAction(notification)
   &&(notification.notification_type!=='ORDER_PAYMENT_REQUESTED'||role==='ADMIN');
 }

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
  const orderPlayer=new Audio(orderSoundUrl);
  const paymentPlayer=new Audio(paymentSoundUrl);
  orderPlayer.preload='auto';
  paymentPlayer.preload='auto';
  orderAudio.current=orderPlayer;
  paymentAudio.current=paymentPlayer;
  const unlock=()=>{unlockAudio()};
  document.addEventListener('pointerdown',unlock,true);
  document.addEventListener('keydown',unlock,true);
  return()=>{
   document.removeEventListener('pointerdown',unlock,true);
   document.removeEventListener('keydown',unlock,true);
   orderPlayer.pause();
   paymentPlayer.pause();
   orderAudio.current=null;
   paymentAudio.current=null;
  };
 },[]);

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
  const refreshWhenVisible=()=>{if(document.visibilityState==='visible')load()};
  const timer=setInterval(refreshWhenVisible,15000);
  document.addEventListener('visibilitychange',refreshWhenVisible);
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
    stopNotificationSounds();
    setActiveId(null);setModalOpen(false);
   }
  });
  socket.connect();
  return()=>{active=false;clearInterval(timer);document.removeEventListener('visibilitychange',refreshWhenVisible);socket.disconnect();};
 },[]);

 useEffect(()=>{
  const active=notifications.find(notification=>Number(notification.id)===Number(activeId));
  const actionRequired=sortPendingNotifications(notifications).find(shouldPersist);
  if(actionRequired&&(!active||!shouldPersist(active))&&!dismissedIds.has(Number(actionRequired.id))){
   setActiveId(Number(actionRequired.id));
   setModalOpen(true);
   markRead(actionRequired);
   return;
  }
  if(modalOpen||activeId!==null)return;
  const next=sortPendingNotifications(notifications).find(notification=>!dismissedIds.has(Number(notification.id)));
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
 const activeAction=notifications.find(notification=>Number(notification.id)===Number(activeId));
 const alertNotification=shouldPersist(activeAction)?activeAction:pending.find(shouldPersist);
 const alertGroup=alertNotification?notificationSoundGroup(alertNotification):null;
 const pendingCount=pending.length;
 const unreadCount=notifications.filter(row=>!row.read_at&&!row.resolved_at).length;
 const orderCount=pending.filter(row=>row.notification_type==='NEW_ORDER').length;
 const paymentCount=pending.filter(row=>['BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED','ORDER_PAYMENT_REQUESTED'].includes(row.notification_type)).length;
 const sessionCount=pending.filter(row=>row.notification_type==='SESSION_END_REQUESTED').length;
 const securityCount=pending.filter(row=>row.notification_type==='LOGIN_SECURITY_ALERT').length;
 const isSecurityAlert=notificationType==='LOGIN_SECURITY_ALERT';
 const slips=payload.slips||[];
 const orderItems=payload.items||[];
 const isPaymentNotification=['BILL_REQUESTED','UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED'].includes(notificationType);
 const isPaymentRequest=['UPI_PAYMENT_REQUESTED','CASH_PAYMENT_REQUESTED'].includes(notificationType);
 const isOrderPaymentRequest=notificationType==='ORDER_PAYMENT_REQUESTED';
 const isCashOrderPayment=isOrderPaymentRequest&&(payload.method||payload.payment_method)==='CASH';
 const isKhataOrderPayment=isOrderPaymentRequest&&(payload.method||payload.payment_method)==='KHATA';
 const isAdmin=role==='ADMIN';
 const billTotal=Number(payload.grand_total||0);
 const paidAmount=Number(receivedAmount||0);
 const outstandingAmount=Number(payload.amount_due??Math.max(0,billTotal-Number(payload.paid_amount||0)));
 const dueAmount=Math.max(0,Math.round((outstandingAmount-paidAmount)*100)/100);
 const settlementAllowed=notificationType==='SESSION_END_REQUESTED'
  &&(
   payload.payment_status==='PAID'
   ||(billTotal===0&&Number(payload.paid_amount||0)===0&&Number(payload.amount_due||0)===0)
  );
 const khataAllowed=Number(payload.pending_orders||0)===0
  &&Number(payload.pending_order_payments||0)===0;
 const orderExpectedAmount=Number(payload.amount??payload.total??0);
 const orderEnteredAmount=Number(receivedAmount);
 const orderCashDue=Math.max(0,Math.round((orderExpectedAmount-orderEnteredAmount)*100)/100);
 const orderChange=Math.max(0,Math.round((orderEnteredAmount-orderExpectedAmount)*100)/100);
 const preparationTimeValid=Number.isInteger(Number(eta))&&Number.isInteger(Number(etaSeconds))
  &&Number(eta)>=0&&Number(etaSeconds)>=0&&Number(etaSeconds)<=59
  &&Number(eta)*60+Number(etaSeconds)>=1&&Number(eta)*60+Number(etaSeconds)<=14400;
 const orderPaymentAmountValid=isCashOrderPayment
  ?Number.isFinite(orderEnteredAmount)&&orderEnteredAmount>=0
   &&(orderEnteredAmount>=orderExpectedAmount||(
    orderEnteredAmount>0&&cashDueToKhata&&Boolean(selectedKhataCustomer)&&orderCashDue>0
   ))
  :Number.isFinite(orderEnteredAmount)&&Math.round(orderEnteredAmount*100)===Math.round(orderExpectedAmount*100);

 useEffect(()=>{
  if(!alertNotification||!alertGroup||!soundUnlocked||!soundSettings[alertGroup])return undefined;
  const player=alertGroup==='order'?orderAudio.current:paymentAudio.current;
  if(!player)return undefined;
  let stopped=false;
  const play=()=>{
   if(stopped)return;
   player.pause();
   player.currentTime=0;
   const playback=player.play();
   if(playback)playback.catch(playError=>{
    if(playError.name==='NotAllowedError'){
     soundUnlockedRef.current=false;
     setSoundUnlocked(false);
    }else{
     console.error('Notification sound playback failed:',playError);
     setError('Notification sound could not be played.');
    }
   });
  };
  play();
  const timer=window.setInterval(play,8000);
  return()=>{
   stopped=true;
   window.clearInterval(timer);
   orderAudio.current?.pause();
   paymentAudio.current?.pause();
   if(orderAudio.current)orderAudio.current.currentTime=0;
   if(paymentAudio.current)paymentAudio.currentTime=0;
  };
 },[alertNotification?.id,alertGroup,soundUnlocked,soundSettings.order,soundSettings.payment]);

 useEffect(()=>{
  const proofId=isOrderPaymentRequest?Number(payload.proof_id):0;
  if(!proofId){setProofUrl('');return undefined}
  let active=true;
  let objectUrl='';
  async function loadProof(){
   try{
    const token=localStorage.getItem('token');
    const response=await fetch(`${apiBaseUrl}/admin/payment-proofs/${proofId}`,{
     headers:token?{Authorization:`Bearer ${token}`}:{}
    });
    if(!response.ok)throw new Error(`Could not load payment proof (${response.status})`);
    const blob=await response.blob();
    objectUrl=URL.createObjectURL(blob);
    if(active)setProofUrl(objectUrl);
   }catch(proofError){
    if(active)setError(proofError.message);
   }
  }
  loadProof();
  return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl)};
 },[activeId,isOrderPaymentRequest,payload.proof_id]);

 async function unlockAudio(){
  if(soundUnlockedRef.current)return;
  if(soundUnlockPromise.current)return soundUnlockPromise.current;
  if(!orderAudio.current||!paymentAudio.current)return;
  const players=[orderAudio.current,paymentAudio.current];
  const attempts=players.map(async player=>{
   player.muted=true;
   try{
    const playback=player.play();
    if(playback)await playback;
    player.pause();
    player.currentTime=0;
    player.muted=false;
    return true;
   }catch(playError){
    player.muted=false;
    if(playError.name!=='NotAllowedError')console.error('Notification sound could not be unlocked:',playError);
    return false;
   }
  });
  soundUnlockPromise.current=Promise.all(attempts).then(results=>{
   if(results.every(Boolean)){
    soundUnlockedRef.current=true;
    setSoundUnlocked(true);
   }
  }).finally(()=>{soundUnlockPromise.current=null});
  return soundUnlockPromise.current;
 }

 function playNotificationSound(group){
  if(!soundUnlockedRef.current)return;
  const player=group==='order'?orderAudio.current:paymentAudio.current;
  if(!player)return;
  player.pause();
  player.currentTime=0;
  const playback=player.play();
  if(playback)playback.catch(playError=>{
   if(playError.name==='NotAllowedError'){
    soundUnlockedRef.current=false;
    setSoundUnlocked(false);
   }else{
    console.error('Notification sound playback failed:',playError);
    setError('Notification sound could not be played.');
   }
  });
 }

 function announce(notification){
  const group=notificationSoundGroup(notification);
  if(group==='session'&&soundSettingsRef.current.session&&audioContext.current?.state==='running'){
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
  await unlockAudio();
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

 function stopNotificationSounds(){
  [orderAudio.current,paymentAudio.current].forEach(player=>{
   if(!player)return;
   player.pause();
   player.currentTime=0;
  });
 }

 function finishNotification(notification){
  stopNotificationSounds();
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
  setDuplicateKhataCustomer(null);
  setReceivedAmount('0');
  setKhataSearch('');
  setCreatingCustomer(false);
  setReason('');
 }

 function closePopup(){
  setProofPreviewOpen(false);
  const active=notifications.find(notification=>Number(notification.id)===Number(activeId));
  if(shouldPersist(active)){
   setDismissedIds(current=>new Set([...current,Number(active.id)]));
   setActiveId(null);
   setModalOpen(false);
   return;
  }
  if(activeId!==null){
   setDismissedIds(current=>new Set([...current,Number(activeId)]));
  }
  setActiveId(null);
  setModalOpen(false);
 }

 function openNotification(notification){
  const active=notifications.find(row=>Number(row.id)===Number(activeId));
  if(shouldPersist(active)&&Number(active.id)!==Number(notification.id))return;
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
  setReceivedAmount(notification.notification_type==='ORDER_PAYMENT_REQUESTED'
   ?''
   :'0');
  setEta(15);
  setEtaSeconds(0);
  setProofPreviewOpen(false);
  setCashDueToKhata(false);
  setSelectedKhataCustomer(null);
  setDuplicateKhataCustomer(null);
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

 async function acknowledgeSecurityAlert(){
  if(!selected||!isSecurityAlert||role!=='ADMIN')return;
  setBusy(true);setError('');
  try{
   await api(`/notifications/${selected.id}/acknowledge-security`,{method:'PATCH'});
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function verifyPayment(){
  if(!selected||!payload.payment_request_id)return;
  const method=notificationType==='CASH_PAYMENT_REQUESTED'?'CASH':'UPI';
  if(!window.confirm(method==='CASH'
   ?`Confirm ₹${outstandingAmount.toFixed(2)} cash was physically received for ${payload.table_name}?`
   :`Confirm you verified the actual UPI credit of ₹${outstandingAmount.toFixed(2)} for ${payload.table_name}?`))return;
  setBusy(true);setError('');
  try{
   await api(`/admin/payments/${payload.payment_request_id}/verify`,{method:'POST'});
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function rejectPayment(){
  if(!selected||!payload.payment_request_id||!isPaymentRequest)return;
  if(!window.confirm(`Reject this ${notificationType==='CASH_PAYMENT_REQUESTED'?'cash':'UPI'} payment request for ${payload.table_name}?`))return;
  setBusy(true);setError('');
  try{
   await api(`/admin/payments/${payload.payment_request_id}/reject`,{
    method:'POST',
    body:JSON.stringify({reason:reason.trim()})
   });
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function verifyOrderPayment(){
  if(!selected||!payload.order_payment_request_id||!isAdmin)return;
  const method=payload.method||payload.payment_method;
  const expectedPaise=Math.round(Number(payload.amount??payload.total)*100);
  const enteredAmount=Number(receivedAmount);
  const dueToKhata=method==='CASH'&&cashDueToKhata&&orderCashDue>0;
  const cashAmountValid=Number.isFinite(enteredAmount)&&enteredAmount>=0
   &&enteredAmount<=expectedPaise/100&&(orderCashDue===0||(enteredAmount>0&&dueToKhata&&selectedKhataCustomer));
  if(method==='CASH'?!cashAmountValid:!Number.isFinite(enteredAmount)||Math.round(enteredAmount*100)!==expectedPaise){
   setError(method==='CASH'&&cashDueToKhata
    ?'Enter a positive cash amount and select the customer account for the remaining Khata due.'
    :`Enter the exact ${method==='CASH'?'cash received':'bank-verified'} amount of ${money(expectedPaise/100)} or add the remaining cash-order due to KhataBook.`);
   return;
  }
  if(!preparationTimeValid){
   setError('Set a preparation duration from 1 second to 4 hours.');
   return;
  }
  const summary=method==='CASH'
   ?`Confirm cash received ${money(enteredAmount)}${orderChange>0?` and return ${money(orderChange)} change`:''}${dueToKhata?` plus add ${money(orderCashDue)} to ${selectedKhataCustomer.customer_name}'s Khata`:''}.`
   :`Confirm the verified bank/UPI amount of ${money(enteredAmount)}.`;
  if(!window.confirm(summary))return;
  setBusy(true);setError('');
  try{
   await api(`/admin/order-payments/${payload.order_payment_request_id}/verify`,{
    method:'POST',
    body:JSON.stringify({
     received_amount:method==='CASH'?enteredAmount:undefined,
     verified_amount:method==='UPI'?enteredAmount:undefined,
     khata_customer_id:dueToKhata?selectedKhataCustomer.id:undefined,
     estimated_minutes:Number(eta),
     estimated_seconds:Number(etaSeconds)
    })
   });
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function approveKhataOrder(){
  if(!selected||!payload.order_payment_request_id||!selectedKhataCustomer)return;
  if(!preparationTimeValid){
   setError('Set a preparation duration from 1 second to 4 hours.');
   return;
  }
  setBusy(true);setError('');
  try{
   await api(`/admin/order-payments/${payload.order_payment_request_id}/approve-khata`,{
    method:'POST',
    body:JSON.stringify({
     customer_id:selectedKhataCustomer.id,
     confirmed:true,
     estimated_minutes:Number(eta),
     estimated_seconds:Number(etaSeconds)
    })
   });
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function rejectOrderPayment(){
  if(!selected||!payload.order_payment_request_id||!isAdmin)return;
  if(!window.confirm(isCashOrderPayment
   ?`Reject the cash order for ${payload.table_name}?`
   :`Reject this UPI payment and order for ${payload.table_name}?`))return;
  setBusy(true);setError('');
  try{
   await api(`/admin/order-payments/${payload.order_payment_request_id}/reject`,{
    method:'POST',
    body:JSON.stringify({reason:reason.trim()})
   });
   finishNotification(selected);
   await refreshNotifications();
  }catch(actionError){setError(actionError.message);}
  finally{setBusy(false);}
 }

 async function addDueToKhata(){
  if(!selected||!payload.bill_id||!selectedKhataCustomer||!khataAllowed)return;
  if(!Number.isFinite(paidAmount)||paidAmount<0||paidAmount>=outstandingAmount){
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
  const normalizedMobile=customerMobile.trim().replace(/[\s().-]/g,'');
  if(!/^\+?[0-9]{8,15}$/.test(normalizedMobile)){
   setError('Enter a valid mobile number with 8 to 15 digits.');
   return;
  }
  setBusy(true);setError('');
  try{
   const result=await api('/customers',{
    method:'POST',
    body:JSON.stringify({customer_name:customerName.trim(),mobile:normalizedMobile})
   });
   let customer=result.customer;
   if(result.existing){
    const details=await api(`/customers/${customer.id}`);
    customer=details.customer;
    setDuplicateKhataCustomer(customer);
   }else{
    setDuplicateKhataCustomer(null);
   }
   setSelectedKhataCustomer(customer);
   setCustomerName('');setCustomerMobile('');setCreatingCustomer(false);
   setKhataSearch(`${customer.customer_name} · ${customer.mobile}`);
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
   if(group==='session'){
    if(audioContext.current?.state==='running')playTone(audioContext.current,group);
   }else playNotificationSound(group);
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
     <div><strong>Notifications · {pendingCount} pending</strong><small>{orderCount} orders · {paymentCount} payments · {sessionCount} sessions · {securityCount} security</small><small>{unreadCount} new · priority queue</small></div>
     <button type="button" onClick={()=>setMenuOpen(false)} aria-label="Close notifications">×</button>
    </header>
    <div className="notification-menu-tools">
     <button type="button" onClick={()=>setSettingsOpen(open=>!open)}>{settingsOpen?'Hide':'Alert sound settings'}</button>
    </div>
    {settingsOpen&&<section className="notification-sound-settings" aria-label="Alert sound settings">
     <strong>Sound alerts · this device</strong>
     {[['order','New order · repeat alert'],['payment','Payment request · separate alert'],['session','Session end · confirmation']].map(([group,label])=><div key={group}>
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
  {modalOpen&&selected&&<div className={`notification-overlay${shouldPersist(selected)?' persistent':''}`} role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)closePopup();}}>
   <section className={`notification-dialog${isOrderPaymentRequest||isPaymentRequest?' payment-alert':''}${isCashOrderPayment?' cash-order-alert':''}${isOrderPaymentRequest?' order-confirmation':''}`} role="dialog" aria-modal="true" aria-labelledby="notification-title">
    <header className="notification-dialog-header">
     <div><span className="notification-eyebrow">{typeLabel[notificationType]||'Cafe notification'} · {pendingCount} pending</span><small>{new Date(selected.created_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}{selected.reminder_count>0?` · Reminder ${selected.reminder_count}/3`:''}</small></div>
     <button type="button" onClick={closePopup} aria-label={shouldPersist(selected)?'Hide alert; action remains pending':'Close notification'}>×</button>
    </header>
    {shouldPersist(selected)&&<div className={`notification-persistent-banner ${notificationType==='NEW_ORDER'?'order':'payment'}`} role="alert" aria-live="assertive">
     <span>{notificationType==='NEW_ORDER'?'Order needs an action':isCashOrderPayment?'Cash order needs confirmation':'Payment needs verification'}</span>
     <small>{soundSettings[alertGroup]?'Alert repeats every 8 seconds until you act.':'Sound alerts are muted in settings.'}</small>
     {!soundUnlocked&&<button type="button" onClick={()=>enableAlerts()}>Enable notification sound</button>}
    </div>}
    <h1 id="notification-title">
     {isSecurityAlert?'Repeated Login Attempts Detected':notificationType==='NEW_ORDER'?'New Order Received!':notificationType==='SESSION_END_REQUESTED'?'Session Ready to Close':notificationType==='CASH_PAYMENT_REQUESTED'?'Cash Payment Pending':notificationType==='UPI_PAYMENT_REQUESTED'?'Verify UPI Payment':isOrderPaymentRequest?'Order Confirmation':isCashOrderPayment?'Cash Order Confirmation':'Customer Requested Bill'}
    </h1>
    {!isSecurityAlert&&<p className="notification-table-label">Table <strong>{payload.table_name||'—'}</strong>{payload.slip_no?<> · Slip <strong>{String(payload.slip_no).padStart(2,'0')}</strong></>:payload.session_id?<> · Session <strong>{payload.session_id}</strong></>:isOrderPaymentRequest?<> · Session starts after confirmation</>:<> · Active Session</>}</p>}
    {isSecurityAlert?<div className="notification-details notification-security-details">
     <h2>Account temporarily locked</h2>
     <div><span>Account</span><strong>{payload.account_name||'Staff account'}{payload.account_email?` · ${payload.account_email}`:''}</strong></div>
     <div><span>Authentication</span><strong>{payload.auth_method==='TWO_FACTOR'?'Authenticator / recovery code':'Password'}</strong></div>
     <div><span>Failed attempts</span><strong>{payload.attempt_count||5}</strong></div>
     <div><span>Lockout duration</span><strong>{payload.lockout_minutes||15} minutes</strong></div>
     <div><span>Source IP</span><strong>{payload.ip_address||'Unavailable'}</strong></div>
     <div><span>Attempted</span><strong>{payload.attempted_at?new Date(payload.attempted_at).toLocaleString('en-IN'):'—'}</strong></div>
    </div>:notificationType==='NEW_ORDER'?<div className="notification-details">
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
     <div className="notification-total"><span>Amount due to verify</span><strong>{money(outstandingAmount)}</strong></div>
     {!khataAllowed&&<p className="notification-payment-warning">Complete all pending orders and order payments before verifying or transferring the final bill.</p>}
     <p className="notification-payment-method">Payment selected: <strong>{payload.payment_method||'Not selected'}</strong></p>
     {notificationType==='UPI_PAYMENT_REQUESTED'&&<p className="notification-payment-method">Customer UPI reference: <strong>{payload.customer_reference||'Not submitted'}</strong></p>}
     {isPaymentRequest&&<div className="notification-payment-actions">
      <label>Amount received · enter the verified amount for partial payment
      <span><b>₹</b><input inputMode="decimal" type="number" min="0" max={outstandingAmount} step="0.01" value={receivedAmount} onChange={event=>setReceivedAmount(event.target.value)}/></span>
      </label>
      <small>{dueAmount>0?`${money(dueAmount)} will remain due if transferred to Khata.`:'Full bill amount entered.'}</small>
      <label className="notification-reason">Rejection reason <input value={reason} maxLength={255} onChange={event=>setReason(event.target.value)} placeholder="Optional reason for customer"/></label>
     </div>}
     {khataOpen&&<div className="notification-khata-panel">
      <h3>Due Payment · Customer Khata</h3>
      <p>{isCashOrderPayment?`${money(orderCashDue)} will be recorded as the outstanding Khata balance.`:`${money(dueAmount)} will remain outstanding for this customer.`}</p>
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
      {!isOrderPaymentRequest&&<button className="notification-khata-submit" type="button" disabled={!selectedKhataCustomer||busy||dueAmount<=0} onClick={addDueToKhata}>
       {busy?'Please wait…':`Confirm ${money(dueAmount)} Due in Khata`}
      </button>}
     </div>}
    </div>:isOrderPaymentRequest?<div className="notification-order-confirmation">
     <section className="notification-details notification-order-section">
      <div className="notification-order-section-heading"><h2>Order Details</h2><span>{payload.order_number||'Order request'}</span></div>
      {(payload.items||[]).map((item,index)=><div className="notification-item" key={`${item.item_name}-${index}`}>
       <span><strong>{item.item_name}</strong><small>{item.quantity} × {money(item.unit_price)}</small></span><b>{money(item.line_total)}</b>
      </div>)}
      <div className="notification-total"><span>Expected payable amount</span><strong>{money(payload.amount??payload.total)}</strong></div>
     </section>
     <div className="notification-confirmation-grid">
      <section className="notification-details notification-order-section">
       <h2>Payment Verification</h2>
       <p className="notification-payment-method">Method: <strong>{payload.method||payload.payment_method}</strong></p>
       <p className="notification-payment-method">Status: <strong>{payload.status||'Pending verification'}</strong></p>
       {isCashOrderPayment&&<label className="notification-confirm-input">
        Cash received amount <small>Expected: {money(payload.amount??payload.total)}</small>
        <input type="number" min="0" step="0.01" inputMode="decimal" value={receivedAmount}
         onChange={event=>setReceivedAmount(event.target.value)} aria-label="Cash received amount"/>
       </label>}
       {isCashOrderPayment&&<label className="notification-khata-toggle">
        <input type="checkbox" checked={cashDueToKhata} onChange={event=>{
         const enabled=event.target.checked;
         setCashDueToKhata(enabled);
         setKhataOpen(enabled);
         if(!enabled){setSelectedKhataCustomer(null);setKhataSearch('');}
        }}/>
        <span>Add remaining due to KhataBook</span>
       </label>}
       {isCashOrderPayment&&cashDueToKhata&&<p className="notification-khata-due">
        Remaining due to add: <strong>{money(orderCashDue)}</strong>
        {selectedKhataCustomer?` · ${selectedKhataCustomer.customer_name}`:' · Select a customer account below'}
       </p>}
       {isCashOrderPayment&&orderChange>0&&<p className="notification-cash-change">
        Change to return to customer: <strong>{money(orderChange)}</strong>
       </p>}
       {isKhataOrderPayment&&<p className="notification-payment-warning">Choose the Khata account and approve the credit before placing this order.</p>}
       {isCashOrderPayment&&<p className="notification-payment-warning">Confirm that the entered amount was physically received before accepting this order.</p>}
      </section>
      {isOrderPaymentRequest&&!isCashOrderPayment&&!isKhataOrderPayment&&<section className="notification-details notification-order-section">
       <h2>UPI Payment Evidence</h2>
       <p className="notification-payment-method">Customer UTR / reference: <strong>{payload.customer_reference||'Not provided'}</strong></p>
       <p className="notification-payment-method">Expected amount: <strong>{money(payload.amount??payload.total)}</strong></p>
       <label className="notification-confirm-input">
        Amount verified in bank / UPI account
        <input type="number" min="0" step="0.01" inputMode="decimal" value={receivedAmount}
         onChange={event=>setReceivedAmount(event.target.value)} aria-label="Bank-verified payment amount"/>
       </label>
       {proofUrl?<button type="button" className="notification-proof-preview" onClick={()=>setProofPreviewOpen(true)}>
        <img src={proofUrl} alt="Customer-provided UPI payment screenshot"/>
        <span>View full payment screenshot</span>
       </button>:payload.proof_id?<p className="notification-payment-method">Loading uploaded payment screenshot…</p>
        :<p className="notification-payment-method">No screenshot was uploaded. Verify the actual credit directly in the bank/UPI account.</p>}
       <p className="notification-payment-warning">A screenshot or UTR is evidence only. Accept only after confirming the credit in the trusted bank/UPI account.</p>
      </section>}
      <section className="notification-details notification-order-section">
       <h2>Preparation Details</h2>
       <div className="notification-preparation-inputs">
        <label>Minutes<input type="number" min="0" max="240" step="1" value={eta} onChange={event=>setEta(Number(event.target.value))}/></label>
        <label>Seconds<input type="number" min="0" max="59" step="1" value={etaSeconds} onChange={event=>setEtaSeconds(Number(event.target.value))}/></label>
       </div>
       <p className="notification-payment-method">The preparation timer starts when this order is accepted.</p>
      </section>
      <section className="notification-details notification-order-section">
       <h2>Bill Information</h2>
       <p className="notification-payment-method">Bill / order number: <strong>{payload.order_number||'—'}</strong></p>
       <p className="notification-payment-method">Payment method: <strong>{payload.method||payload.payment_method}</strong></p>
       <p className="notification-payment-method">Payment status: <strong>{payload.status||'Pending'}</strong></p>
       {payload.customer_reference&&<p className="notification-payment-method">UTR / reference: <strong>{payload.customer_reference}</strong></p>}
       <p className="notification-payment-method">Payable: <strong>{money(payload.amount??payload.total)}</strong></p>
       {isCashOrderPayment&&<>
        <p className="notification-payment-method">Subtotal: <strong>{money(payload.subtotal??payload.amount??payload.total)}</strong></p>
        <p className="notification-payment-method">Discount: <strong>{money(payload.discount||0)}</strong></p>
        <p className="notification-payment-method">Tax / charges: <strong>{money(payload.tax_amount||0)}</strong></p>
        <p className="notification-payment-method">Cash received: <strong>{money(orderEnteredAmount)}</strong></p>
        <p className="notification-payment-method">KhataBook credit: <strong>{money(cashDueToKhata&&selectedKhataCustomer?orderCashDue:0)}</strong></p>
        <p className="notification-payment-method">Remaining outstanding: <strong>{money(cashDueToKhata&&selectedKhataCustomer?orderCashDue:0)}</strong></p>
       </>}
      </section>
      <section className="notification-details notification-order-section">
       <h2>Session Information</h2>
       <p className="notification-payment-method">Table: <strong>{payload.table_name||'—'}</strong></p>
       <p className="notification-payment-method">Session ID: <strong>{payload.session_id?`#${payload.session_id}`:'Created on order confirmation'}</strong></p>
       <p className="notification-payment-method">Session status: <strong>{payload.session_id?'Active session · order will join':'Starts after payment approval'}</strong></p>
      </section>
     </div>
     {isKhataOrderPayment&&<p className="notification-payment-warning">Khata approval, official order placement and session assignment are committed together. The order cannot enter the kitchen until approval succeeds.</p>}
     {(isCashOrderPayment||isKhataOrderPayment)&&khataOpen&&<div className="notification-khata-panel">
      <div className="notification-khata-heading">
       <h3>{isCashOrderPayment?'Add Remaining Due to KhataBook':'Approve Customer Khata'}</h3>
       <span>Owner / Admin Only</span>
      </div>
      <div className="notification-khata-modes" role="group" aria-label="Khata customer selection mode">
       <button type="button" className={!creatingCustomer?'active':''} onClick={()=>setCreatingCustomer(false)}>Select Existing Customer</button>
       <button type="button" className={creatingCustomer?'active':''} onClick={()=>setCreatingCustomer(true)}>Add New Customer</button>
      </div>
      {!creatingCustomer?<>
       <label>Find customer by name or mobile
        <input value={khataSearch} onChange={event=>{setKhataSearch(event.target.value);setSelectedKhataCustomer(null);}} placeholder="Search customer"/>
       </label>
       {!selectedKhataCustomer&&<div className="notification-khata-list">
        {khataCustomers.map(customer=><button type="button" className={selectedKhataCustomer?.id===customer.id?'selected':''} key={customer.id} onClick={()=>{setSelectedKhataCustomer(customer);setDuplicateKhataCustomer(null);setKhataSearch(`${customer.customer_name} · ${customer.mobile}`);}}>
         <span><b>{customer.customer_name}</b><small>{customer.mobile} · Current due {money(customer.outstanding)}</small></span><strong>Select</strong>
        </button>)}
        {!khataCustomers.length&&<small>No customer found. Create an account with name and mobile.</small>}
       </div>}
       {selectedKhataCustomer&&<div className="notification-khata-selected">
        <strong>{selectedKhataCustomer.customer_name}</strong>
        <span>{selectedKhataCustomer.mobile}</span>
        <small>Current due {money(selectedKhataCustomer.outstanding||0)}</small>
        <small>New order due {money(orderCashDue)}</small>
        <b>Updated due {money(Number(selectedKhataCustomer.outstanding||0)+orderCashDue)}</b>
       </div>}
       {duplicateKhataCustomer&&<p className="notification-khata-duplicate">
        This mobile already exists. The existing customer has been selected.
       </p>}
      </>:<form className="notification-khata-create" onSubmit={createKhataCustomer}>
       <label>Customer name *<input required maxLength={150} value={customerName} onChange={event=>setCustomerName(event.target.value)}/></label>
       <label>Mobile number *<input required inputMode="tel" maxLength={20} value={customerMobile} onChange={event=>setCustomerMobile(event.target.value)}/></label>
       <div><button type="button" onClick={()=>setCreatingCustomer(false)}>Back</button><button type="submit" disabled={busy}>{busy?'Saving…':'Save customer'}</button></div>
      </form>}
     </div>}
     <label className="notification-reason">Rejection reason <input value={reason} maxLength={255} onChange={event=>setReason(event.target.value)} placeholder="Optional reason for customer"/></label>
     {!isAdmin&&<p className="notification-payment-warning">Only a cafe admin can approve or reject this payment.</p>}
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
     {selected.resolved_at?<button className="notification-open-bill" type="button" onClick={closePopup}>Close</button>:isSecurityAlert&&role==='ADMIN'?<>
      <button className="notification-accept" type="button" disabled={busy} onClick={acknowledgeSecurityAlert}>{busy?'Please wait…':'Acknowledge Security Alert'}</button>
     </>:isSecurityAlert?<p className="notification-payment-warning">Only a cafe admin can acknowledge this security alert.</p>:notificationType==='NEW_ORDER'?<>
      <button className="notification-reject" type="button" disabled={busy||!reason.trim()} onClick={()=>updateOrder('CANCELLED')}>Reject Order</button>
      <button className="notification-accept" type="button" disabled={busy} onClick={()=>updateOrder('ACCEPTED')}>{busy?'Please wait…':'Accept Order'}</button>
     </>:isPaymentNotification?<>
      {isPaymentRequest&&<button className="notification-accept" type="button" disabled={busy||Number(receivedAmount)!==outstandingAmount} onClick={verifyPayment}>
       {busy?'Please wait…':notificationType==='CASH_PAYMENT_REQUESTED'?'Confirm Cash Received':'Verify UPI Payment'}
      </button>}
       {isPaymentRequest&&<button className="notification-reject" type="button" disabled={busy} onClick={rejectPayment}>{busy?'Please wait…':'Reject Payment'}</button>}
      {payload.bill_id&&khataAllowed&&<button className="notification-khata-open" type="button" disabled={busy} onClick={()=>{setKhataOpen(open=>!open);setSelectedKhataCustomer(null);setKhataSearch('');setCreatingCustomer(false);setReceivedAmount('0');}}>
       {khataOpen?'Hide Khata':'Due Payment · Add to Khata'}
      </button>}
      {!isPaymentRequest&&<button className="notification-open-bill" type="button" onClick={openBilling}>Open Bill & Verify</button>}
     </>:isOrderPaymentRequest&&!selected.resolved_at&&isAdmin?<>
      {isKhataOrderPayment&&<button className="notification-khata-open" type="button" disabled={busy} onClick={()=>{setKhataOpen(open=>!open);setSelectedKhataCustomer(null);setKhataSearch('');setCreatingCustomer(false);}}>
       {khataOpen?'Hide Khata Accounts':'Select Khata Account'}
      </button>}
      <button className="notification-reject" type="button" disabled={busy} onClick={rejectOrderPayment}>{busy?'Please wait…':isCashOrderPayment?'Reject Cash Request':isKhataOrderPayment?'Reject Khata Request':'Reject Payment Request'}</button>
      {!isKhataOrderPayment&&<button className="notification-accept" type="button" disabled={busy||!preparationTimeValid||!orderPaymentAmountValid} onClick={verifyOrderPayment}>
       {busy?'Please wait…':isCashOrderPayment?'Cash Received & Accept Order':'Verify Payment & Accept Order'}
      </button>}
      {isKhataOrderPayment&&<button className="notification-accept" type="button" disabled={busy||!selectedKhataCustomer||!preparationTimeValid} onClick={approveKhataOrder}>{busy?'Please wait…':'Approve Khata & Accept Order'}</button>}
      </>:isOrderPaymentRequest?<p className="notification-payment-warning">Only a cafe admin can approve or reject this payment.</p>:<>
      <button className="notification-accept" type="button" disabled={busy||!settlementAllowed} onClick={closeSession}>{busy?'Please wait…':'End Table Session'}</button>
     </>}
    </footer>
   </section>
  </div>}
 </>;
}
