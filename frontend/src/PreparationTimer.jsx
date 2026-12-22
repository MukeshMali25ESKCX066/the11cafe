import {useEffect,useState} from 'react';
import './preparation-timer.css';

const circumference=2*Math.PI*44;
let sharedNow=Date.now();
let sharedInterval=null;
const sharedSubscribers=new Set();

function subscribeToSharedTimer(listener){
 sharedSubscribers.add(listener);
 if(!sharedInterval){
  sharedInterval=window.setInterval(()=>{
   sharedNow=Date.now();
   sharedSubscribers.forEach(callback=>callback(sharedNow));
  },250);
 }
 return()=>{
  sharedSubscribers.delete(listener);
  if(!sharedSubscribers.size&&sharedInterval){
   window.clearInterval(sharedInterval);
   sharedInterval=null;
  }
 };
}

function formatTime(seconds){
 const safeSeconds=Math.max(0,Math.ceil(Number(seconds)||0));
 return `${String(Math.floor(safeSeconds/60)).padStart(2,'0')}:${String(safeSeconds%60).padStart(2,'0')}`;
}

export default function PreparationTimer({order,compact=false}){
 const[now,setNow]=useState(sharedNow);
 const[serverOffset,setServerOffset]=useState(0);
 useEffect(()=>{
  return subscribeToSharedTimer(setNow);
 },[]);
 useEffect(()=>{
  if(order?.server_now_ms)setServerOffset(Number(order.server_now_ms)-Date.now());
 },[order?.server_now_ms]);
 if(!order)return null;
 const status=String(order.status||'NEW').toUpperCase();
 const delivered=status==='SERVED';
 const preparationComplete=status==='READY';
 const hasTimer=['ACCEPTED','PREPARING'].includes(status)
  &&order.remaining_seconds!==null&&order.remaining_seconds!==undefined;
 const remaining=hasTimer
  ?order.timer_paused
   ?Math.max(0,Number(order.remaining_seconds))
   :Number(order.estimated_ready_at_ms)
    ?Math.max(0,(Number(order.estimated_ready_at_ms)-(now+serverOffset))/1000)
   :Math.max(0,Number(order.remaining_seconds)-Math.max(0,(now+serverOffset-Number(order.server_now_ms||now))/1000))
  :0;
 const duration=Number(order.estimated_minutes||0)*60+Number(order.estimated_seconds||0);
 const progress=hasTimer&&duration>0?Math.min(1,Math.max(0,1-remaining/duration)):1;
 const state=delivered||preparationComplete?'complete'
  :hasTimer&&remaining<=0?'overdue'
   :hasTimer&&(progress>=0.8||remaining<=120)?'warning'
    :hasTimer?'preparing':'waiting';
 const label=delivered?'DELIVERED'
  :preparationComplete?'READY · AWAITING DELIVERY'
   :hasTimer&&remaining<=0?'Preparation Time Completed'
    :order.timer_paused?'PAUSED':'REMAINING';
 return <div className={`preparation-timer ${compact?'compact':''} ${state}`} role="timer"
  aria-label={delivered?'Order delivered':preparationComplete?'Preparation completed; waiting for delivery':hasTimer?`${formatTime(remaining)} remaining`:'Waiting for kitchen acceptance'}>
  <svg className="preparation-timer-ring" viewBox="0 0 100 100" aria-hidden="true">
   <circle className="preparation-timer-track" cx="50" cy="50" r="44"/>
   <circle className="preparation-timer-progress" cx="50" cy="50" r="44"
    style={{strokeDasharray:circumference,strokeDashoffset:circumference*(1-progress)}}/>
  </svg>
  <div className="preparation-timer-reading">
   {delivered?<span className="preparation-timer-check" aria-hidden="true">✓</span>
    :preparationComplete?<span className="preparation-timer-check" aria-hidden="true">✓</span>
     :<strong>{hasTimer?formatTime(remaining):'--:--'}</strong>}
   <small>{hasTimer&&!order.timer_paused&&remaining>0?'REMAINING':label}</small>
  </div>
  {!hasTimer&&!delivered&&!preparationComplete&&<span className="preparation-timer-caption">{status==='NEW'?'Not started':'Waiting for timer'}</span>}
 </div>;
}
