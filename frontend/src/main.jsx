import React,{Suspense,lazy,useEffect,useMemo,useRef,useState} from 'react';
import{createRoot}from'react-dom/client';
import{BrowserRouter,Routes,Route,Navigate,Link,NavLink,useLocation,useNavigate,useParams}from'react-router-dom';
import './brand-tokens.css';
import'./style.css';
import'./menu.css';
import'./cart.css';
import'./customer.css';
import'./admin-pages.css';
import './responsive.css';
import {getCategoryFallbackImage} from '../homepage-source/src/data/menuCatalog.js';
const MenuImporter=React.lazy(()=>import('./MenuImporter.jsx'));
const Security=lazy(()=>import('./Security.jsx'));
const PaymentSettings=lazy(()=>import('./PaymentSettings.jsx'));
const BillingSessions=lazy(()=>import('./BillingSessions.jsx'));
const TablesManagement=lazy(()=>import('./TablesManagement.jsx'));
const OrderAnalytics=lazy(()=>import('./OrderAnalytics.jsx'));
const CustomerManagement=lazy(()=>import('./CustomerManagement.jsx'));
const NotificationCenter=lazy(()=>import('./NotificationCenter.jsx'));
const loadSocketClient=()=>import('socket.io-client').then(module=>module.io);
const apiBaseUrl=(import.meta.env.VITE_API_URL||'/api').replace(/\/+$/,'');
const apiOrigin=apiBaseUrl.startsWith('http')?new URL(apiBaseUrl).origin:'';
const socketUrl=apiBaseUrl.startsWith('http')?new URL(apiBaseUrl).origin:window.location.origin;
const assetUrl=url=>url?.startsWith('/uploads/')&&apiOrigin?`${apiOrigin}${url}`:url;
function readImageDimensions(file){return new Promise((resolve,reject)=>{const image=new Image(),url=URL.createObjectURL(file);image.onload=()=>{URL.revokeObjectURL(url);resolve({width:image.naturalWidth,height:image.naturalHeight})};image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('The selected image could not be read.'))};image.src=url})}
const api=async(path,opts={})=>{
 const token=localStorage.getItem('token'),headers={...(opts.headers||{})},method=String(opts.method||'GET').toUpperCase(),retryDelays=[2000,4000,8000,15000];
 if(!(opts.body instanceof FormData))headers['Content-Type']='application/json';
 if(token)headers.Authorization='Bearer '+token;
 let retries=0;
 while(true){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  let response,data;
  try{
   response=await fetch(apiBaseUrl+path,{...opts,headers,signal:opts.signal||controller.signal});
   try{data=await response.json()}
   catch{
    if(method==='GET'&&retries<retryDelays.length){
     await new Promise(resolve=>setTimeout(resolve,retryDelays[retries++]));
     continue;
    }
    if(method==='GET')throw Error('Server is waking up, please wait...');
    throw Error(`Invalid server response (${response.status})`);
   }
  }catch(error){
   if(error.name==='AbortError')throw Error('Request timed out. Please try again.');
   throw error;
  }finally{clearTimeout(timeout)}
  if(!response.ok){
   if(method==='GET'&&[502,503,504].includes(response.status)){
    if(retries<retryDelays.length){
     await new Promise(resolve=>setTimeout(resolve,retryDelays[retries++]));
     continue;
    }
    throw Error('Server is waking up, please wait...');
   }
   const error=Error(response.status===401?'Your session has expired. Please log in again.':data.error||`Request failed (${response.status})`);
   Object.assign(error,data);throw error;
  }
  return data;
 }
};
class DashboardErrorBoundary extends React.Component{
 constructor(props){super(props);this.state={error:null}}
 static getDerivedStateFromError(error){return {error}}
 componentDidCatch(error,info){console.error('Dashboard render failed:',error,info)}
 render(){
  if(this.state.error)return <main className="dashboard-error-boundary" role="alert"><h1>Dashboard unavailable</h1><p>The page encountered an unexpected error. Your login session is unchanged.</p><button type="button" className="primary" onClick={()=>window.location.reload()}>Reload dashboard</button></main>;
  return this.props.children;
 }
}
function useAuth(){const [user,setUser]=useState(()=>JSON.parse(localStorage.getItem('user')||'null'));return{user,setUser,logout:()=>{localStorage.removeItem('token');localStorage.removeItem('user');setUser(null)}}}
function Protected({auth,children}){return auth.user?children:<Navigate to="/login" replace/>}
function Login({auth}){
 const[form,S]=useState({email:'',password:''}),[err,E]=useState(''),[busy,B]=useState(false),[challenge,C]=useState(''),[code,K]=useState(''),[recovery,R]=useState(false),[remainingAttempts,setRemainingAttempts]=useState(null),[lockoutSeconds,setLockoutSeconds]=useState(0),nav=useNavigate();
 useEffect(()=>{
  if(lockoutSeconds<=0)return undefined;
  const timer=window.setInterval(()=>setLockoutSeconds(value=>Math.max(0,value-1)),1000);
  return()=>window.clearInterval(timer);
 },[lockoutSeconds>0]);
 const lockoutTime=`${String(Math.floor(lockoutSeconds/60)).padStart(2,'0')}:${String(lockoutSeconds%60).padStart(2,'0')}`;
 async function submit(e){
  e.preventDefault();B(true);E('');
  try{
   if(!challenge){
    const result=await api('/auth/login',{method:'POST',body:JSON.stringify(form)});
    if(result.two_factor_required){C(result.challenge_token);setRemainingAttempts(result.remaining_attempts??null);return}
    completeLogin(result);
   }else{
    const result=await api('/auth/2fa/verify',{method:'POST',body:JSON.stringify({
     challenge_token:challenge,...(recovery?{recovery_code:code}:{code})
    })});
    completeLogin(result);
   }
  }catch(error){
   E(error.message);
   setRemainingAttempts(Number.isInteger(error.remaining_attempts)?error.remaining_attempts:null);
   setLockoutSeconds(Number.isFinite(error.retry_after_seconds)?Math.max(0,Number(error.retry_after_seconds)):0);
  }
  finally{B(false)}
 }
 function completeLogin(result){
  localStorage.setItem('token',result.token);localStorage.setItem('user',JSON.stringify(result.user));
  auth.setUser(result.user);nav('/dashboard');
 }
 function cancelChallenge(){C('');K('');R(false);E('');setRemainingAttempts(null);setLockoutSeconds(0)}
 const attemptLabel=remainingAttempts===null?null:`${remainingAttempts} ${remainingAttempts===1?'attempt':'attempts'} remaining`;
 return <main className="login-wrap"><form className="login-card" onSubmit={submit}>
  <img className="login-logo" src="/logo.png" alt="The Elevene 11 Cafe"/>
  <h1>{challenge?'Verify your identity':'Welcome back'}</h1>
  <p>{challenge?'Enter the current code from your authenticator app.':'Sign in to manage The Elevene 11 Cafe'}</p>
  {err&&<div className="error" role="alert">{err}{lockoutSeconds>0&&<strong className="login-lockout-countdown">Try again in {lockoutTime}</strong>}</div>}
  {!challenge?<><label>Email<input type="email" autoComplete="username" required value={form.email} onChange={e=>S({...form,email:e.target.value})}/></label>
   <label>Password<input type="password" autoComplete="current-password" required value={form.password} onChange={e=>S({...form,password:e.target.value})}/></label></>
   :<><label>{recovery?'Recovery code':'6-digit authenticator code'}<input autoFocus required autoComplete={recovery?'off':'one-time-code'} inputMode={recovery?'text':'numeric'} maxLength={recovery?19:6} value={code} onChange={e=>K(recovery?e.target.value.toUpperCase():e.target.value.replace(/\D/g,'').slice(0,6))}/></label>
    <button type="button" className="security-cancel" onClick={()=>{R(value=>!value);K('')}}>{recovery?'Use authenticator code':'Use a recovery code'}</button>
    <button type="button" className="security-cancel" onClick={cancelChallenge}>Back to sign in</button></>}
  {attemptLabel&&<small className="login-attempts" aria-live="polite">{attemptLabel}</small>}
  <button className="primary" disabled={busy||lockoutSeconds>0||Boolean(challenge&&!code)}>{busy?'Please wait…':challenge?'Verify and login':'Login to Dashboard'}</button>
  {!challenge&&<small>Authorized access · Admin & Manager only</small>}
 </form></main>
}
function Shell({auth,children}){
 const location=useLocation();
 const [mobileNavOpen,setMobileNavOpen]=useState(false);
 const showGenericHeader=!['/dashboard','/tables','/menu','/orders','/history','/users','/settings','/security','/billing','/customers','/order-history','/daily-reports','/analytics','/session-history'].some(path=>location.pathname.startsWith(path));
 useEffect(()=>setMobileNavOpen(false),[location.pathname]);
 useEffect(()=>{
  if(!mobileNavOpen)return undefined;
  const previousOverflow=document.body.style.overflow;
  const closeOnEscape=event=>{if(event.key==='Escape')setMobileNavOpen(false)};
  document.body.style.overflow='hidden';
  window.addEventListener('keydown',closeOnEscape);
  return()=>{
   document.body.style.overflow=previousOverflow;
   window.removeEventListener('keydown',closeOnEscape);
  };
 },[mobileNavOpen]);
 async function logout(){
  try{await api('/auth/logout',{method:'POST'})}
  catch(error){console.error('Server-side logout failed:',error)}
  finally{auth.logout()}
 }
 const isTablesPage=location.pathname==='/tables';
 return <div className={`shell${isTablesPage?' tables-shell':''}${mobileNavOpen?' mobile-nav-open':''}`}>
  {mobileNavOpen&&<button type="button" className="mobile-sidebar-backdrop" aria-label="Close navigation" onClick={()=>setMobileNavOpen(false)}/>}
  <aside id="admin-sidebar" aria-label="Admin navigation"><div className="brand"><img src="/logo.png" alt=""/><b>The Elevene 11 Cafe</b></div><nav className="sidebar-nav">
  <NavLink to="/dashboard">▦ <span>Dashboard</span></NavLink><NavLink to="/tables">▤ <span>Tables & QR</span></NavLink><NavLink to="/menu">☷ <span>Menu</span></NavLink><NavLink to="/orders">◷ <span>Live Orders</span></NavLink><NavLink to="/analytics">◫ <span>Analytics</span></NavLink><NavLink to="/billing">₹ <span>Live Billing</span></NavLink><NavLink to="/session-history">◷ <span>Session History</span></NavLink><NavLink to="/customers">♙ <span>Customer Khata</span></NavLink><NavLink to="/history">▣ <span>Daily History</span></NavLink><NavLink to="/security">⌑ <span>Security</span></NavLink>{auth.user?.role==='ADMIN'&&<><NavLink to="/settings">₹ <span>Payment Settings</span></NavLink><NavLink to="/users">♙ <span>User Accounts</span></NavLink></>}
  </nav><div className="who"><b>{auth.user?.name}</b><small>{auth.user?.role}</small><button className="ghost" onClick={logout}>Logout</button></div></aside>
  <section className="content">
   <button type="button" className="mobile-sidebar-toggle" aria-controls="admin-sidebar" aria-expanded={mobileNavOpen} onClick={()=>setMobileNavOpen(true)}>
    <span aria-hidden="true">☰</span> Menu
   </button>
   {showGenericHeader&&<header><div><small>THE ELEVEN 11 CAFE</small><h2>Cafe Management</h2></div><span className="pill">{auth.user?.role}</span></header>}
   <Suspense fallback={null}>{children}</Suspense>
  </section>
  <Suspense fallback={null}><NotificationCenter api={api} userId={auth.user?.id} role={auth.user?.role}/></Suspense>
 </div>
}
function Dashboard({auth}){const[d,S]=useState(null),[tables,T]=useState([]),[error,E]=useState(''),[tableError,setTableError]=useState('');useEffect(()=>{let active=true;api('/reports/summary').then(summary=>{if(active)S({...summary,weekly_sales:Array.isArray(summary?.weekly_sales)?summary.weekly_sales:[],payments:Array.isArray(summary?.payments)?summary.payments:[],top_items:Array.isArray(summary?.top_items)?summary.top_items:[]})}).catch(e=>{if(active)E(e.message)});api('/tables').then(rows=>{if(active)T(Array.isArray(rows)?rows:[]) }).catch(e=>{if(active)setTableError(e.message)});return()=>{active=false}},[]);const money=n=>'₹'+Number(n||0).toLocaleString('en-IN');const hour=new Date().getHours();const greeting=hour<12?'Morning':hour<17?'Afternoon':'Evening';const firstName=auth.user?.name?.replace(/^Cafe\s+/i,'')||'Admin';const now=new Date();const dateKey=date=>{const y=date.getFullYear(),m=String(date.getMonth()+1).padStart(2,'0'),day=String(date.getDate()).padStart(2,'0');return `${y}-${m}-${day}`};const salesByDate=new Map((Array.isArray(d?.weekly_sales)?d.weekly_sales:[]).map(x=>[typeof x?.day==='string'?x.day.slice(0,10):(x?.day?new Date(x.day).toISOString().slice(0,10):''),Number(x?.revenue||0)]));const sales=Array.from({length:7},(_,i)=>{const day=new Date(now);day.setHours(0,0,0,0);day.setDate(day.getDate()-6+i);return{label:day.toLocaleDateString('en-IN',{weekday:'short'}),value:salesByDate.get(dateKey(day))||0}});const maxSales=Math.max(1000,...sales.map(x=>x.value));const axisMax=Math.ceil(maxSales/1000)*1000;const points=sales.map((x,i)=>({x:44+i*84,y:175-(x.value/axisMax)*145}));const line=points.map((p,i)=>`${i?'L':'M'}${p.x},${p.y}`).join(' ');const area=`${line} L${points[points.length-1].x},180 L${points[0].x},180 Z`;const methods=['UPI','CARD','CASH','OTHER'];const colors={UPI:'#079669',CARD:'#2589e8',CASH:'#ffb500',OTHER:'#ad38dc'};const amounts=Object.fromEntries((Array.isArray(d?.payments)?d.payments:[]).map(x=>[x?.method,Number(x?.amount||0)]));const totalPayments=methods.reduce((sum,key)=>sum+(amounts[key]||0),0);let stop=0;const gradient=methods.map(key=>{const start=stop;stop+=totalPayments?(amounts[key]||0)/totalPayments*100:0;return `${colors[key]} ${start}% ${stop}%`}).join(', ');return <>{d===null&&!error&&<div className="overview-loading" role="status">Loading dashboard?</div>}<div className="overview-heading"><div><h1>Good {greeting}, {firstName} <span>👋</span></h1><p>Here's what's happening in your cafe today.</p></div><div className="overview-date"><span>▣</span>{now.toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short',year:'numeric'})}<span>⌄</span></div></div>{error&&<div className="error overview-error">Dashboard summary could not be loaded: {error}</div>}<div className="overview-stats"><article className="overview-stat"><span className="stat-icon mint">▣</span><div><small>Today's Revenue</small><strong>{d?money(d.revenue):'—'}</strong></div></article><article className="overview-stat"><span className="stat-icon yellow">▱</span><div><small>Today's Orders</small><strong>{d?.total_orders??'—'}</strong></div></article><article className="overview-stat"><span className="stat-icon blue">▰</span><div><small>Active Tables</small><strong>{d?`${String(d.active_tables).padStart(2,'0')} / ${String(d.total_tables).padStart(2,'0')}`:'—'}</strong></div></article><article className="overview-stat"><span className="stat-icon coral">♨</span><div><small>Pending Orders</small><strong>{d?.pending_orders??'—'}</strong></div></article></div><div className="overview-middle"><section className="overview-panel sales-panel"><div className="section-heading"><h3>Sales Overview</h3><span className="period-label">Last 7 Days</span></div><div className="sales-chart"><svg viewBox="0 0 580 220" role="img" aria-label="Sales over the last seven days"><defs><linearGradient id="salesFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#0d9c68" stopOpacity=".25"/><stop offset="100%" stopColor="#0d9c68" stopOpacity=".02"/></linearGradient></defs>{[0,1,2,3,4].map(i=>{const y=25+i*37.5;return <g key={i}><line x1="42" x2="566" y1={y} y2={y} className="chart-grid"/><text x="34" y={y+4} textAnchor="end" className="chart-label">{money(axisMax*(4-i)/4)}</text></g>})}<path d={area} fill="url(#salesFill)"/><path d={line} className="sales-line"/>{points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r="5" className="sales-point"/>)}{sales.map((item,i)=><text key={item.label} x={points[i].x} y="207" textAnchor="middle" className="chart-day">{item.label}</text>)}</svg></div></section><div className="overview-side"><section className="overview-panel quick-panel"><h3>Quick Actions</h3><div className="quick-actions"><Link to="/tables"><b>⊕</b><span>Add Table</span></Link><Link to="/menu"><b>⚒</b><span>Manage Menu</span></Link><Link to="/orders"><b>▤</b><span>View Orders</span></Link><Link to="/tables"><b>▦</b><span>Generate QR</span></Link></div></section><section className="overview-panel live-panel"><div className="section-heading"><h3>Live Table Status</h3><Link to="/tables">View all ›</Link></div>{tables.length?<div className="live-tables">{tables.slice(0,6).map(t=>{const status=t.session_status==='PAYMENT_REQUESTED'?'Billing':t.session_id?'Occupied':'Available';return <div className={`live-table ${status.toLowerCase()}`} key={t.id}><b>{t.table_name}</b><span>{status}</span><i/></div>})}</div>:<p className="empty-overview">{tableError||'No tables to show yet.'}</p>}</section></div></div><div className="overview-bottom"><section className="overview-panel items-panel"><div className="section-heading"><h3>Most Ordered Items</h3><Link to="/menu">View menu ›</Link></div>{Array.isArray(d?.top_items)&&d.top_items.length?<div className="popular-items">{d.top_items.map(item=>{const max=d.top_items[0].quantity||1;return <div className="popular-item" key={item.name}><span className="item-mark">☕</span><b>{item.name}</b><span className="item-bar"><i style={{width:`${Math.max(4,Number(item.quantity)/max*100)}%`}}/></span><strong>{item.quantity}</strong></div>})}</div>:<p className="empty-overview">Orders will appear here as items are sold.</p>}</section><section className="overview-panel payments-panel"><div className="section-heading"><h3>Payment Overview</h3><span className="period-label">Today</span></div><div className="payment-content"><div className="payment-donut" style={{background:totalPayments?`conic-gradient(${gradient})`:undefined}}><div><small>Total</small><b>{money(totalPayments)}</b></div></div><div className="payment-legend">{methods.map(key=>{const amount=amounts[key]||0;const percent=totalPayments?Math.round(amount/totalPayments*100):0;return <div key={key}><i style={{background:colors[key]}}/><b>{key==='UPI'?'UPI':key[0]+key.slice(1).toLowerCase()}</b><span>{percent}%</span><strong>{money(amount)}</strong></div>})}</div></div></section></div></>}
function Tables(){const[rows,setRows]=useState([]),[name,setName]=useState(''),[area,setArea]=useState('INDOOR'),[floorArea,setFloorArea]=useState('INDOOR'),[qr,setQr]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[search,setSearch]=useState(''),[view,setView]=useState('floor'),[selectedId,setSelectedId]=useState(null),[showAdd,setShowAdd]=useState(false),[loading,setLoading]=useState(true);async function load(){try{const data=await api('/tables');setRows(data);setSelectedId(current=>data.some(table=>table.id===current)?current:data[0]?.id??null);setError('')}catch(e){setError(e.message)}finally{setLoading(false)}}useEffect(()=>{load();const timer=setInterval(()=>{if(document.visibilityState==='visible')load()},15000);return()=>clearInterval(timer)},[]);const selected=rows.find(table=>table.id===selectedId)||null;const statusOf=table=>table.session_status==='PAYMENT_REQUESTED'?'Billing':table.session_id?'Occupied':'Available';const statusClass=table=>statusOf(table).toLowerCase();const filtered=rows.filter(table=>table.table_name.toLowerCase().includes(search.trim().toLowerCase()));const counts={total:rows.length,occupied:rows.filter(table=>statusOf(table)==='Occupied').length,available:rows.filter(table=>statusOf(table)==='Available').length,billing:rows.filter(table=>statusOf(table)==='Billing').length};const money=value=>'₹'+Number(value||0).toLocaleString('en-IN');async function add(event){event.preventDefault();setError('');setMessage('');try{await api('/tables',{method:'POST',body:JSON.stringify({table_name:name.trim(),area})});setFloorArea(area);setArea('INDOOR');setName('');setShowAdd(false);setMessage('Table added.');await load()}catch(e){setError(e.message)}}async function showQr(id){setError('');setMessage('');try{const table=rows.find(item=>item.id===id);if(!table)throw Error('Table not found.');const code=await api(`/tables/${id}/qr`);const image=await createTableQrImage(code.url);setSelectedId(id);setQr({...code,id,image});await generateTablePoster(table,image);setMessage(`${table.table_name} poster downloaded.`)}catch(e){setError(e.message)}}async function downloadPoster(){if(!selected||!qr?.image||qr.id!==selected.id)return setError('Generate this table QR first.');setError('');try{await generateTablePoster(selected,qr.image);setMessage(`${selected.table_name} poster downloaded.`)}catch(e){setError(e.message)}}async function downloadQr(){if(!selected)return setError('Select a table first.');setError('');try{const image=qr?.id===selected.id?qr.image:createTableQrImage((await api(`/tables/${selected.id}/qr`)).url);const qrImage=await image;const link=document.createElement('a');link.href=qrImage;link.download=`${selected.table_name.replace(/\s+/g,'-').toLowerCase()}-qr.png`;link.click()}catch(e){setError(e.message)}}async function printQr(){if(!selected)return setError('Select a table first.');setError('');try{const code=await api(`/tables/${selected.id}/qr`);const image=qr?.id===selected.id?qr.image:await createTableQrImage(code.url);setQr({...code,id:selected.id,image});window.setTimeout(()=>window.print(),250)}catch(e){setError(e.message)}}async function checkout(table){if(Number(table.grand_total)===0){setError('');try{await api(`/admin/sessions/${table.session_id}/close`,{method:'POST'});setMessage(`Zero-balance session for ${table.table_name} ended.`);await load()}catch(e){setError(e.message)}return}const method=prompt('Payment method: CASH, UPI, CARD or OTHER','CASH');if(!method)return;const amount=prompt('Amount received (₹)',String(table.grand_total||0));if(amount===null)return;setError('');try{await api(`/sessions/${table.session_id}/pay-and-close`,{method:'POST',body:JSON.stringify({payment_method:method.toUpperCase(),paid_amount:Number(amount)})});setMessage(`Payment recorded and ${table.table_name} session ended.`);await load()}catch(e){setError(e.message)}}const elapsed=selected?.session_started_at?`${Math.max(1,Math.floor((Date.now()-new Date(selected.session_started_at).getTime())/60000))} min`:'—';return <div className="tables-page"><div className="tables-page-heading"><div><h1>Tables & QR Management</h1><p>Manage tables, sessions and QR codes efficiently.</p></div><div className="tables-date"><span>▣</span>{new Date().toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short',year:'numeric'})}</div></div><div className="table-summary"><article className="table-stat total"><span>▤</span><div><strong>{counts.total}</strong><small>Total Tables</small></div></article><article className="table-stat occupied"><span>▤</span><div><strong>{counts.occupied}</strong><small>Occupied</small></div></article><article className="table-stat available"><span>▤</span><div><strong>{counts.available}</strong><small>Available</small></div></article><article className="table-stat billing"><span>▣</span><div><strong>{counts.billing}</strong><small>Billing</small></div></article><div className="tables-brand-banner"><div><b>The Elevene 11 Cafe</b><span>Eat Good · Feel Good</span></div><img src="/logo.png" alt="The Elevene 11 Cafe logo"/></div></div><div className="tables-toolbar"><div className="table-view-switch"><button className={view==='floor'?'active':''} onClick={()=>setView('floor')}>▦ Floor Plan View</button><button className={view==='grid'?'active':''} onClick={()=>setView('grid')}>▤ Grid View</button></div><label className="table-search"><span>⌕</span><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search table... (e.g. T01)"/></label><button className="primary add-table-button" onClick={()=>setShowAdd(value=>!value)}>＋ Add Table</button><button className="toolbar-button" onClick={downloadQr}>⇩ Download QR</button><button className="toolbar-button" onClick={printQr}>▣ Print QR</button></div>{showAdd&&<form className="table-create-form" onSubmit={add}><label>New table name<input autoFocus maxLength={60} placeholder="e.g. Table 07" value={name} onChange={event=>setName(event.target.value)} required/></label><label>Location<select value={area} onChange={event=>setArea(event.target.value)}><option value="INDOOR">Indoor</option><option value="OUTDOOR">Outdoor</option></select></label><button className="primary">Save Table</button><button type="button" onClick={()=>{setShowAdd(false);setName('');setArea('INDOOR')}}>Cancel</button></form>}{error&&<p className="error tables-message">{error}</p>}{message&&<p className="notice tables-message">{message}</p>}<div className={`tables-layout ${view==='floor'?'floor-layout':'grid-layout'}`}>{view==='floor'&&<section className="floor-plan-panel"><div className="tables-panel-heading"><div><h2>Floor Plan View</h2><small>{floorArea==='INDOOR'?'Indoor':'Outdoor'} Section - {filtered.filter(table=>(table.area||'INDOOR')===floorArea).length} tables</small></div><div className="floor-area-switch"><button type="button" className={floorArea==='INDOOR'?'active':''} onClick={()=>setFloorArea('INDOOR')}>Indoor ({filtered.filter(table=>(table.area||'INDOOR')==='INDOOR').length})</button><button type="button" className={floorArea==='OUTDOOR'?'active':''} onClick={()=>setFloorArea('OUTDOOR')}>Outdoor ({filtered.filter(table=>table.area==='OUTDOOR').length})</button></div></div><div className="floor-map"><div className="floor-counter"><span>THE ELEVEN 11 CAFE</span><i>☕　☕　☕</i></div><div className="floor-tables">{filtered.filter(table=>(table.area||'INDOOR')===floorArea).length?filtered.filter(table=>(table.area||'INDOOR')===floorArea).map(table=><button key={table.id} className={`floor-table ${statusClass(table)} ${selectedId===table.id?'selected':''}`} onClick={()=>setSelectedId(table.id)}><span>▤</span><b>{table.table_name}</b><small>{statusOf(table)}</small></button>):<p className="empty-floor-area">No {floorArea==='INDOOR'?'indoor':'outdoor'} tables yet.</p>}</div><div className="floor-entry">↧　ENTRY</div><div className="floor-legend"><span><i className="available-dot"/>Available</span><span><i className="occupied-dot"/>Occupied</span><span><i className="billing-dot"/>Billing</span></div></div></section>}<section className={`all-tables-panel ${view==='grid'?'expanded':''}`}><div className="tables-panel-heading"><div><h2>All Tables ({filtered.length})</h2><small>{search?`Search results for “${search}”`:'Select a table to view its session and QR.'}</small></div><button className="text-action" onClick={()=>setSearch('')}>View All ›</button></div>{loading?<p className="empty-tables">Loading tables…</p>:filtered.length?<div className="managed-table-grid">{filtered.map(table=>{const status=statusOf(table);return <article className={`managed-table-card ${statusClass(table)} ${selectedId===table.id?'selected':''}`} key={table.id}><div className="managed-table-top"><div className={`table-thumb ${statusClass(table)}`}><span>▤</span><small>TABLE QR</small></div><div className="managed-table-info"><div className="managed-table-name"><b>{table.table_name}</b><span className={`table-status ${statusClass(table)}`}><i/> {status}</span></div><strong>{money(table.grand_total)}</strong><small>{table.area==='OUTDOOR'?'Outdoor':'Indoor'} - {table.session_id?status==='Billing'?'Payment pending':'Session active':'Ready for customers'}</small></div></div><div className="managed-table-actions"><button className="primary" onClick={()=>setSelectedId(table.id)}>◉ View Details</button><button className="qr-action" aria-label={`Generate or view ${table.table_name} QR poster`} onClick={()=>showQr(table.id)}>▦</button></div></article>})}</div>:<p className="empty-tables">{search?'No matching tables.':'No tables created yet. Add a table to generate its QR code.'}</p>}</section><aside className="active-session-panel">{selected?<><div className="active-session-heading"><b>{selected.session_id?'Active Session':'Table Details'}</b><span>⌄</span></div><div className={`session-table-illustration ${statusClass(selected)}`}><span>▤</span></div><h2>{selected.table_name}</h2><span className={`table-status ${statusClass(selected)}`}><i/> {statusOf(selected)}</span>{selected.session_id?<div className="session-details"><div><i>◷</i><span>Started at<small>{selected.session_started_at?new Date(selected.session_started_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):'—'}</small></span></div><div><i>◷</i><span>Duration<small>{elapsed}</small></span></div><div><i>▤</i><span>Total amount<small>{money(selected.grand_total)}</small></span></div></div>:<p className="session-ready">Ready for customers. Scan this table's QR to start a session.</p>}<button className="primary session-qr-button" onClick={()=>showQr(selected.id)}>▦ Generate / View QR Poster</button>{selected.session_id&&<button className="close-session-button" onClick={()=>checkout(selected)}>✓ Close Session</button>}</>:<div className="empty-session"><span>▤</span><h2>No table selected</h2><p>Add a table or choose one from the floor plan.</p></div>}</aside></div><div className="tables-bottom-row"><section className="table-quick-panel"><h2>⚡ Quick Actions</h2><div className="table-quick-actions"><button onClick={()=>setShowAdd(true)}><b>⊕</b><span>Add Table</span></button><Link to="/menu"><b>⚒</b><span>Manage Menu</span></Link><Link to="/orders"><b>▤</b><span>View Orders</span></Link><button onClick={()=>selected?showQr(selected.id):setError('Create or select a table first.')}><b>▦</b><span>Generate QR</span></button></div></section><section className="table-qr-promo"><div><b>Scan. Order. Enjoy!</b><span>The Elevene 11 Cafe</span><small>Each table has a unique QR code for ordering.</small></div><img src="/logo.png" alt="Cafe logo"/></section></div>{qr&&<div className="modal qr-modal" role="dialog" aria-modal="true" aria-label="Table QR code"><div className="modal-card"><button className="close" onClick={()=>setQr(null)} aria-label="Close QR dialog">✕</button><h3>{selected?.table_name||'Table'} QR Code</h3><p>Scan to open the menu for this table.</p><img className="qr" src={qr.image} alt={`QR code for ${selected?.table_name||'table'}`}/><p className="qr-url">{qr.url}</p><div className="qr-modal-actions"><button className="primary" onClick={downloadPoster}>Download Poster</button><button className="secondary" onClick={downloadQr}>Download QR Code</button></div></div></div>}</div>}
function MenuAdmin(){
 const[items,setItems]=useState([]),[categories,setCategories]=useState([]),[search,setSearch]=useState(''),[category,setCategory]=useState('ALL'),[selectedId,setSelectedId]=useState(null),[selectedItemIds,setSelectedItemIds]=useState([]),[bulkDeleting,setBulkDeleting]=useState(false),[itemDialog,setItemDialog]=useState(false),[categoryDialog,setCategoryDialog]=useState(false),[editingItemId,setEditingItemId]=useState(null),[editingCategoryId,setEditingCategoryId]=useState(null),[form,setForm]=useState({name:'',price:'',description:'',category_id:''}),[categoryName,setCategoryName]=useState(''),[imageFile,setImageFile]=useState(null),[imagePreview,setImagePreview]=useState(''),[imageQualityWarning,setImageQualityWarning]=useState(''),[removeImage,setRemoveImage]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[categoryWarning,setCategoryWarning]=useState(''),[loading,setLoading]=useState(true);
 async function load(){
  try{
   const data=await api('/menu');setItems(data);setSelectedItemIds(current=>current.filter(id=>data.some(item=>String(item.id)===id)));
   setSelectedId(current=>data.some(item=>item.id===current)?current:data[0]?.id??null);
   try{setCategories(await api('/menu/categories'));setCategoryWarning('')}
   catch(e){setCategories([...new Map(data.filter(item=>item.category_id&&item.category).map(item=>[String(item.category_id),{id:item.category_id,name:item.category,item_count:data.filter(row=>row.category_id===item.category_id).length}])).values()]);setCategoryWarning(`Category management needs the updated API: ${e.message}`)}
   setError('');
  }catch(e){setError(e.message)}finally{setLoading(false)}
 }
 useEffect(()=>{load()},[]);
 useEffect(()=>()=>{if(imagePreview.startsWith('blob:'))URL.revokeObjectURL(imagePreview)},[imagePreview]);
 const filtered=items.filter(item=>(category==='ALL'||String(item.category_id||'')===String(category))&&`${item.name} ${item.description||''}`.toLowerCase().includes(search.trim().toLowerCase()));
 const selected=items.find(item=>item.id===selectedId)||null,available=items.filter(item=>Number(item.available)).length;
 const average=items.length?Math.round(items.reduce((sum,item)=>sum+Number(item.price||0),0)/items.length):0;
 const categoryIcon=(name,itemName='')=>{const value=(name+' '+itemName).toLowerCase();if(value.includes('pizza'))return'🍕';if(value.includes('burger'))return'🍔';if(value.includes('pasta'))return'🍝';if(value.includes('coffee')||value.includes('beverage')||value.includes('drink'))return'☕';if(value.includes('dessert')||value.includes('sweet')||value.includes('brownie'))return'🍰';if(value.includes('fries')||value.includes('snack'))return'🍟';if(value.includes('sandwich'))return'🥪';if(value.includes('fast food'))return'🍔';return'🍽'};
 const money=value=>'₹'+Number(value||0).toLocaleString('en-IN');
 function openItem(item=null){setError('');setImageQualityWarning('');setEditingItemId(item?.id??null);setForm(item?{name:item.name,price:String(item.price),description:item.description||'',category_id:item.category_id?String(item.category_id):''}:{name:'',price:'',description:'',category_id:''});setImageFile(null);setImagePreview(assetUrl(item?.image_url||''));setRemoveImage(false);setItemDialog(true)}
 async function chooseImage(event){const input=event.currentTarget,file=input.files?.[0];input.value='';if(!file)return;setImageQualityWarning('');if(!['image/jpeg','image/png','image/webp'].includes(file.type)){setError('Choose a JPG, PNG or WebP image.');return}if(file.size>5*1024*1024){setError('Image must be 5 MB or smaller.');return}try{const dimensions=await readImageDimensions(file);setError('');if(dimensions.width<1024||dimensions.height<1024)setImageQualityWarning(`This photo is ${dimensions.width} × ${dimensions.height} px. It may look soft at menu size; for sharper results, upload an original at least 1024 × 1024 px.`);setImageFile(file);setImagePreview(URL.createObjectURL(file));setRemoveImage(false)}catch(imageError){setError(imageError.message)}}
 async function saveItem(event){event.preventDefault();setError('');setMessage('');const name=form.name.trim(),price=Number(form.price);if(!name||form.price===''||!Number.isFinite(price)||price<0){setError('Enter a valid item name and price.');return}const multipart=Boolean(imageFile||removeImage),payload=multipart?new FormData():{name,price,description:form.description,category_id:form.category_id||null};if(multipart){payload.append('name',name);payload.append('price',String(price));payload.append('description',form.description);payload.append('category_id',form.category_id);if(imageFile)payload.append('image',imageFile);else if(removeImage)payload.append('image_url','')}const body=multipart?payload:JSON.stringify(payload);try{if(editingItemId)await api(`/menu/${editingItemId}`,{method:'PATCH',body});else await api('/menu',{method:'POST',body});setItemDialog(false);setMessage(editingItemId?'Menu item updated.':'Menu item added.');setImageQualityWarning('');await load()}catch(e){setError(e.message)}}
 async function toggleStock(item){setError('');setMessage('');try{await api(`/menu/${item.id}`,{method:'PATCH',body:JSON.stringify({available:!Boolean(Number(item.available)),category_id:item.category_id??null,image_url:item.image_url??null})});setMessage(`${item.name} marked ${Number(item.available)?'out of stock':'in stock'}.`);await load()}catch(e){setError(e.message)}}
 async function deleteItem(item){if(!confirm(`Delete ${item.name} from the menu?`))return;setError('');setMessage('');try{await api(`/menu/${item.id}`,{method:'DELETE'});setMessage(`${item.name} deleted.`);await load()}catch(e){setError(e.message)}}
 function toggleItemSelection(id){const key=String(id);setSelectedItemIds(current=>current.includes(key)?current.filter(itemId=>itemId!==key):[...current,key])}
 function toggleVisibleSelection(){const visibleIds=filtered.map(item=>String(item.id)),allVisibleSelected=visibleIds.length>0&&visibleIds.every(id=>selectedItemIds.includes(id));setSelectedItemIds(current=>allVisibleSelected?current.filter(id=>!visibleIds.includes(id)):[...new Set([...current,...visibleIds])])}
 async function deleteSelectedItems(){if(!selectedItemIds.length)return;if(!window.confirm(`Permanently delete ${selectedItemIds.length} selected menu item${selectedItemIds.length===1?'':'s'}? Existing order history will be kept.`))return;setError('');setMessage('');setBulkDeleting(true);try{const result=await api('/menu',{method:'DELETE',body:JSON.stringify({ids:selectedItemIds.map(Number)})});setSelectedItemIds([]);setMessage(`${result.deleted} menu item${result.deleted===1?'':'s'} deleted. The homepage and customer menu now use the remaining items.`);await load()}catch(e){setError(e.message)}finally{setBulkDeleting(false)}}
 function openCategory(item=null){setEditingCategoryId(item?.id??null);setCategoryName(item?.name||'');setError('');setCategoryDialog(true)}
 async function saveCategory(event){event.preventDefault();setError('');setMessage('');try{const result=editingCategoryId?await api(`/menu/categories/${editingCategoryId}`,{method:'PATCH',body:JSON.stringify({name:categoryName.trim()})}):await api('/menu/categories',{method:'POST',body:JSON.stringify({name:categoryName.trim()})});setCategoryDialog(false);setCategory(String(result.id));setMessage(editingCategoryId?'Category updated.':'Category added.');await load()}catch(e){setError(e.message)}}
 return <div className="menu-page">
  <div className="menu-page-heading"><div><h1>Menu Management</h1><p>Manage your cafe menu, prices and availability.</p></div><div className="menu-admin-heading-actions"><Link className="menu-import-shortcut" to="/menu/import">⇧ Smart Import</Link><div className="menu-date"><span>▣</span>{new Date().toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short',year:'numeric'})}</div></div></div>
  <section className="menu-hero"><div><span>THE ELEVEN 11 CAFE</span><h2>Delicious food, great vibes</h2><p>Good Food · Good Mood</p></div><div className="menu-hero-art" aria-hidden="true">☕　🍕</div></section>
  <div className="menu-toolbar"><label className="menu-search"><span>⌕</span><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search menu items... (e.g. Pizza, Coffee)"/></label><div className="menu-category-tabs"><button className={category==='ALL'?'active':''} onClick={()=>setCategory('ALL')}>▦ All Items</button>{categories.map(item=><button key={item.id} className={String(category)===String(item.id)?'active':''} onClick={()=>setCategory(String(item.id))}>{categoryIcon(item.name)} {item.name}</button>)}</div><button className="primary menu-add-button" onClick={()=>openItem()}>＋ Add Item</button></div>
  {categoryWarning&&<p className="notice menu-message">{categoryWarning}</p>}{error&&<p className="error menu-message">{error}</p>}{message&&<p className="notice menu-message">{message}</p>}
  <div className="menu-workspace"><aside className="menu-category-panel"><div className="category-panel-heading"><h2>▰ Categories</h2><button onClick={()=>openCategory()} aria-label="Add category">＋</button></div><button className={category==='ALL'?'selected':''} onClick={()=>setCategory('ALL')}><span>▦</span>All Items<b>{items.length}</b></button>{categories.map(item=><div className={`category-list-row ${String(category)===String(item.id)?'selected':''}`} key={item.id}><button onClick={()=>setCategory(String(item.id))}><span>{categoryIcon(item.name)}</span>{item.name}<b>{item.item_count??items.filter(entry=>String(entry.category_id)===String(item.id)).length}</b></button><button className="category-edit-button" onClick={()=>openCategory(item)} aria-label={`Edit ${item.name} category`}>✎</button></div>)}<div className="menu-offer"><span>✨</span><b>Keep your menu fresh</b><small>Upload item photos and manage stock status.</small><button onClick={()=>openItem()}>✎ Add Menu Item</button></div></aside>
   <main className="menu-items-panel">
    <div className="menu-section-heading">
     <div><h2>{category==='ALL'?'All Menu Items':categories.find(item=>String(item.id)===String(category))?.name||'Menu Items'}</h2><small>{filtered.length} item{filtered.length===1?'':'s'} · {available} in stock</small></div>
     <div className="menu-bulk-actions">
      {filtered.length>0&&<button type="button" className="menu-sort-label" disabled={bulkDeleting} onClick={toggleVisibleSelection}>{filtered.every(item=>selectedItemIds.includes(String(item.id)))?'Clear visible selection':'Select all visible'}</button>}
      {selectedItemIds.length>0&&<button type="button" className="menu-sort-label" disabled={bulkDeleting} onClick={()=>setSelectedItemIds([])}>Clear selection</button>}
      {selectedItemIds.length>0&&<button type="button" className="menu-bulk-delete" disabled={bulkDeleting} onClick={deleteSelectedItems}>{bulkDeleting?'Deleting…':`Delete selected (${selectedItemIds.length})`}</button>}
      <button type="button" className="menu-sort-label" onClick={()=>openCategory()}>＋ Manage Categories</button>
     </div>
    </div>
    {loading?<p className="menu-empty">Loading menu…</p>:filtered.length?<div className="menu-card-grid">{filtered.map(item=><article className={`menu-item-card ${Number(item.available)?'':'unavailable'} ${selectedItemIds.includes(String(item.id))?'selected-for-delete':''}`} key={item.id}>
     <div className="menu-item-image">
      {item.image_url?<img src={assetUrl(item.image_url)} alt={item.name}/>:<span>{categoryIcon(item.category,item.name)}</span>}
      <label className="menu-item-select"><input type="checkbox" disabled={bulkDeleting} checked={selectedItemIds.includes(String(item.id))} onChange={()=>toggleItemSelection(item.id)} aria-label={`Select ${item.name} for deletion`}/></label>
      <span className={`menu-availability ${Number(item.available)?'':'off'}`}>{Number(item.available)?'In Stock':'Out of Stock'}</span>
     </div>
     <div className="menu-item-details"><div className="menu-item-category">{item.category||'Uncategorized'}</div><h3>{item.name}</h3><p>{item.description||'Freshly prepared at The Elevene 11 Cafe.'}</p><div className="menu-item-footer"><strong>{money(item.price)}</strong><button className="item-manage-button" onClick={()=>setSelectedId(item.id)}>Manage</button></div></div>
    </article>)}</div>:<p className="menu-empty">{search?'No menu items match your search.':'No items in this category yet.'}</p>}
   </main>
   <aside className="selected-menu-panel">{selected?<><div className="selected-menu-heading"><b>Menu Item Details</b><span>⌄</span></div><div className="selected-menu-image">{selected.image_url?<img src={assetUrl(selected.image_url)} alt={selected.name}/>:<span>{categoryIcon(selected.category,selected.name)}</span>}</div><span className="menu-category-chip">{selected.category||'Uncategorized'}</span><h2>{selected.name}</h2><strong className="selected-menu-price">{money(selected.price)}</strong><p>{selected.description||'No description added yet.'}</p><div className="selected-availability"><span className={`availability-dot ${Number(selected.available)?'':'off'}`}/><div><b>{Number(selected.available)?'In stock · Visible to customers':'Out of stock · Hidden from customers'}</b><small>Item availability</small></div></div><button className="primary edit-menu-button" onClick={()=>openItem(selected)}>✎ Edit Item</button><button className={Number(selected.available)?'disable-item-button':'primary enable-item-button'} onClick={()=>toggleStock(selected)}>{Number(selected.available)?'↓ Stock Out':'↑ Stock In'}</button><button className="delete-menu-button" onClick={()=>deleteItem(selected)}>⌫ Delete Item</button></>:<div className="menu-empty selected-menu-empty"><span>🍽</span><h2>Select a menu item</h2><p>Choose an item to manage its image, details and stock.</p></div>}</aside>
  </div>
  <div className="menu-bottom-row"><div className="menu-stats"><article><span>▤</span><div><small>Total Items</small><b>{items.length}</b></div></article><article><span>★</span><div><small>Categories</small><b>{categories.length}</b></div></article><article><span>◆</span><div><small>Average Price</small><b>{money(average)}</b></div></article><article><span>●</span><div><small>In Stock</small><b>{available}</b></div></article></div><section className="menu-fresh-card"><span>✦</span><div><b>Keep Your Menu Fresh!</b><small>Upload photos and update stock anytime.</small></div><button onClick={()=>openItem()}>＋ Add Menu Item</button></section></div>
  {itemDialog&&<div className="modal menu-add-modal" role="dialog" aria-modal="true" aria-label={editingItemId?'Edit menu item':'Add menu item'}><form className="modal-card menu-add-card" onSubmit={saveItem}><button type="button" className="close" onClick={()=>setItemDialog(false)} aria-label="Close item form">✕</button><h2>{editingItemId?'Edit Menu Item':'Add Menu Item'}</h2><p>{editingItemId?'Update item details, photo or category.':'Add a dish to your cafe menu.'}</p><label>Item name<input autoFocus required value={form.name} onChange={event=>setForm({...form,name:event.target.value})} placeholder="e.g. Classic Burger"/></label><div className="menu-form-row"><label>Price (₹)<input type="number" min="0" step=".01" required value={form.price} onChange={event=>setForm({...form,price:event.target.value})} placeholder="149"/></label><label>Category<select value={form.category_id} onChange={event=>setForm({...form,category_id:event.target.value})}><option value="">Uncategorized</option>{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div><label>Description<input value={form.description} onChange={event=>setForm({...form,description:event.target.value})} placeholder="Short item description"/></label><label className="image-upload-label">Item photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseImage}/><small>JPG, PNG or WebP · up to 5 MB</small></label>{imageQualityWarning&&<p className="menu-image-quality-warning" role="status">{imageQualityWarning}</p>}{imagePreview&&<div className="menu-upload-preview"><img src={imagePreview} alt="Menu item preview"/><button type="button" onClick={()=>{setImageFile(null);setImagePreview('');setImageQualityWarning('');setRemoveImage(true)}}>Remove image</button></div>}{error&&<p className="error">{error}</p>}<button className="primary menu-save-button">{editingItemId?'Save Item Changes':'Save Menu Item'}</button></form></div>}
  {categoryDialog&&<div className="modal menu-add-modal" role="dialog" aria-modal="true" aria-label={editingCategoryId?'Edit category':'Add category'}><form className="modal-card menu-add-card" onSubmit={saveCategory}><button type="button" className="close" onClick={()=>setCategoryDialog(false)} aria-label="Close category form">✕</button><h2>{editingCategoryId?'Edit Category':'Add Category'}</h2><p>Organize menu items into customer-friendly categories.</p><label>Category name<input autoFocus required maxLength="100" value={categoryName} onChange={event=>setCategoryName(event.target.value)} placeholder="e.g. Beverages"/></label>{error&&<p className="error">{error}</p>}<button className="primary menu-save-button">{editingCategoryId?'Save Category':'Create Category'}</button></form></div>}
 </div>
}
function formatCountdown(value){
 if(value===null||value===undefined)return '—';
 const seconds=Math.max(0,Math.floor(value));
 return `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
}
function useOrderCountdown(order){
 const[received,setReceived]=useState(()=>({key:'',at:performance.now()})),[now,setNow]=useState(()=>performance.now());
 const key=order?`${order.id}:${order.server_now_ms}:${order.remaining_seconds}:${order.timer_paused_at_ms||''}`:'';
 useEffect(()=>setReceived({key,at:performance.now()}),[key]);
 useEffect(()=>{const timer=setInterval(()=>setNow(performance.now()),1000);return()=>clearInterval(timer)},[]);
 if(order?.remaining_seconds===null||order?.remaining_seconds===undefined)return null;
 const since=received.key===key?Math.max(0,(now-received.at)/1000):0;
 return Math.max(0,Number(order.remaining_seconds)-(order.timer_paused?0:since));
}
function progressDescription(order,remaining,percent,milestones){
 if(!order)return'';
 if(order.status==='NEW')return'Waiting for kitchen acceptance';
 if(order.status==='CANCELLED')return order.cancel_reason?`Cancelled: ${order.cancel_reason}`:'Order cancelled';
 if(order.status==='SERVED')return'Order served';
 if(order.status==='READY')return'Kitchen confirmed this order ready';
 if(order.timer_paused)return'Timer paused by kitchen';
 if(remaining===0)return'Estimated time reached — waiting for kitchen confirmation';
 if(percent<milestones.queuePercent)return'Accepted · waiting in kitchen queue';
 if(percent<milestones.almostReadyPercent)return'Preparing food';
 return'Almost ready · estimate only';
}
function CircularOrderClock({order,remainingSeconds,progressPercent}){
 if(!order?.estimated_minutes)return <div className="circular-clock-waiting"><span>◷</span><b>Waiting for kitchen acceptance</b><small>The countdown starts when staff accepts this slip.</small></div>;
 const percent=Math.max(0,Math.min(100,Number(progressPercent||0)));
 const circumference=2*Math.PI*72;
 function renderTicks(){return Array.from({length:12},(_,index)=><line key={index} x1="80" y1="13" x2="80" y2="19" transform={`rotate(${index*30} 80 80)`}/>);}
 const handAngle=percent*3.6;
 return <div className={`circular-order-clock ${order.timer_paused?'paused':''}`} role="img" aria-label={`${formatCountdown(remainingSeconds)} estimated time remaining`}>
  <svg viewBox="0 0 160 160" aria-hidden="true">
   <circle className="order-clock-track" cx="80" cy="80" r="72"/>
   <circle className="order-clock-progress" cx="80" cy="80" r="72" style={{strokeDasharray:circumference,strokeDashoffset:circumference*(1-percent/100)}}/>
   <circle className="order-clock-face" cx="80" cy="80" r="61"/>
   <g className="order-clock-ticks">{renderTicks()}</g>
   <line className="order-clock-hand" x1="80" y1="80" x2="80" y2="38" transform={`rotate(${handAngle} 80 80)`}/>
   <circle className="order-clock-center" cx="80" cy="80" r="4"/>
  </svg>
  <div className="order-clock-reading"><strong>{formatCountdown(remainingSeconds)}</strong><small>{order.timer_paused?'PAUSED':remainingSeconds===0?'TIME REACHED':'remaining'}</small></div>
 </div>
}
function Orders(){
 const[rows,setRows]=useState([]),[filter,setFilter]=useState('ALL'),[search,setSearch]=useState(''),[selectedId,setSelectedId]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[loading,setLoading]=useState(true),[etaMinutes,setEtaMinutes]=useState(15),[milestones,setMilestones]=useState({queuePercent:20,almostReadyPercent:80});
 const loadInFlight=useRef(false);
 async function load(){
  if(loadInFlight.current)return;
  loadInFlight.current=true;
  try{
   const data=await api('/orders');
   setRows(data.orders);
   setMilestones(data.progress_milestones);
   const ids=[...new Set(data.orders.map(row=>row.id))];
   setSelectedId(current=>ids.includes(current)?current:ids[0]??null);
   setError('');
  }catch(e){setError(e.message)}
  finally{loadInFlight.current=false;setLoading(false)}
 }
 useEffect(()=>{
  let active=true,socket;
  load();
  const timer=setInterval(()=>{if(document.visibilityState==='visible')load()},15000);
  loadSocketClient().then(io=>{
   if(!active)return;
   socket=io(socketUrl,{autoConnect:false,auth:{token:localStorage.getItem('token')}});
   socket.on('connect',()=>socket.emit('staff:subscribe',result=>{if(result?.error)setMessage(result.error)}));
   ['order:created','order:accepted','order:progress','order:status_changed','order:eta_updated','order:served'].forEach(event=>socket.on(event,load));
   socket.connect();
  }).catch(error=>{if(active)setMessage(`Live order updates are unavailable: ${error.message}`)});
  return()=>{active=false;clearInterval(timer);socket?.disconnect()};
 },[]);
 const grouped=new Map();
 rows.forEach(row=>{
  if(!grouped.has(row.id))grouped.set(row.id,{id:row.id,slip_no:row.slip_no,session_id:row.session_id,table_name:row.table_name,status:row.status,notes:row.notes,cancel_reason:row.cancel_reason,created_at:row.created_at,estimated_minutes:row.estimated_minutes,accepted_at_ms:row.accepted_at_ms,estimated_ready_at_ms:row.estimated_ready_at_ms,timer_paused_at_ms:row.timer_paused_at_ms,total_paused_seconds:row.total_paused_seconds,server_now_ms:row.server_now_ms,remaining_seconds:row.remaining_seconds,progress_percent:row.progress_percent,progress_stage:row.progress_stage,timer_paused:row.timer_paused,is_overdue:row.is_overdue,items:[],amount:0});
  const order=grouped.get(row.id);
  order.items.push(row);
  order.amount+=Number(row.line_total||0);
 });
 const orders=[...grouped.values()];
 const activeOrders=orders.filter(order=>!['SERVED','CANCELLED'].includes(order.status));
 const overdueOrders=orders.filter(order=>order.is_overdue);
 const counts={all:orders.length,preparing:orders.filter(order=>['ACCEPTED','PREPARING'].includes(order.status)).length,ready:orders.filter(order=>order.status==='READY').length,served:orders.filter(order=>order.status==='SERVED').length};
 const filtered=orders.filter(order=>(filter==='ALL'||(filter==='PREPARING'?['NEW','ACCEPTED','PREPARING'].includes(order.status):filter==='READY'?order.status==='READY':filter==='SERVED'?order.status==='SERVED':order.status==='CANCELLED'?order.status==='CANCELLED':true))&&`SLIP ${order.slip_no} ${order.table_name}`.toLowerCase().includes(search.trim().toLowerCase()));
 const selected=orders.find(order=>order.id===selectedId)||null;
 const selectedRemaining=useOrderCountdown(selected);
 const statusLabel={NEW:'Order Placed',ACCEPTED:'Accepted',PREPARING:'Preparing',READY:'Ready',SERVED:'Served',CANCELLED:'Cancelled'};
 const money=value=>'₹'+Number(value||0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
 const time=value=>value?new Date(value).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'}):'—';
 useEffect(()=>{if(selected?.estimated_minutes)setEtaMinutes(Number(selected.estimated_minutes))},[selected?.id,selected?.estimated_minutes]);
 async function updateStatus(id,status,extra={}){
  setError('');setMessage('');
  try{
   const result=await api(`/orders/${id}/status`,{method:'PATCH',body:JSON.stringify({status,...extra})});
   setMessage(`Slip ${String(result.slip_no).padStart(2,'0')} updated to ${statusLabel[result.status]}.`);
   await load();
  }catch(e){setError(e.message)}
 }
 async function cancelOrder(order){
  const reason=window.prompt(`Reason for rejecting/cancelling Slip ${String(order.slip_no).padStart(2,'0')}:`);
  if(reason===null)return;
  await updateStatus(order.id,'CANCELLED',{reason});
 }
 async function timerAction(action){
  if(!selected)return;
  const reason=window.prompt(action==='pause'?'Why is this timer being paused?':'Why is this timer being resumed?');
  if(reason===null)return;
  setError('');setMessage('');
  try{
   await api(`/orders/${selected.id}/timer/${action}`,{method:'POST',body:JSON.stringify({reason})});
   setMessage(`Slip ${String(selected.slip_no).padStart(2,'0')} timer ${action==='pause'?'paused':'resumed'}.`);
   await load();
  }catch(e){setError(e.message)}
 }
 async function adjustEta(){
  if(!selected)return;
  const reason=window.prompt('Reason for changing the preparation estimate (optional):','Kitchen workload adjustment');
  if(reason===null)return;
  setError('');setMessage('');
  try{
   await api(`/orders/${selected.id}/eta`,{method:'PATCH',body:JSON.stringify({estimated_minutes:Number(etaMinutes),reason})});
   setMessage(`Slip ${String(selected.slip_no).padStart(2,'0')} ETA updated.`);
   await load();
  }catch(e){setError(e.message)}
 }
 const tabs=[['ALL','All Orders',counts.all],['PREPARING','In Progress',counts.preparing],['READY','Ready',counts.ready],['SERVED','Served',counts.served],['CANCELLED','Cancelled',orders.filter(order=>order.status==='CANCELLED').length]];
 const selectedPercent=selected&&selected.estimated_minutes&&selectedRemaining!==null?Math.min(100,Math.max(0,(Number(selected.estimated_minutes)*60-selectedRemaining)/(Number(selected.estimated_minutes)*60)*100)):Number(selected?.progress_percent||0);
 return <div className="orders-page">
  <div className="admin-page-heading"><div><h1>Orders & Kitchen</h1><p>Manage live slips, estimated preparation and confirmed kitchen status.</p></div><div className="admin-date"><span>◷</span>{new Date().toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short',year:'numeric'})}</div></div>
  <div className="orders-summary"><article><span>🛒</span><div><b>{activeOrders.length}</b><small>Active Slips</small></div></article><article><span>◷</span><div><b>{counts.preparing}</b><small>Accepted / Preparing</small></div></article><article><span>✓</span><div><b>{counts.ready}</b><small>Ready to Serve</small></div></article></div>
  {overdueOrders.length>0&&<div className="kitchen-delay-alert" role="alert">⚠ {overdueOrders.length} slip{overdueOrders.length===1?' has':'s have'} reached its estimated preparation time and is waiting for kitchen confirmation.</div>}
  {error&&<p className="error admin-page-message" role="alert">{error}</p>}
  {message&&<p className="notice admin-page-message" role="status">{message}</p>}
  <section className="orders-panel">
   <div className="orders-toolbar"><div className="orders-tabs">{tabs.map(([key,label,count])=><button key={key} className={filter===key?'active':''} onClick={()=>setFilter(key)}>{label} <b>{count}</b></button>)}</div><label className="admin-search"><span>⌕</span><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search slip or table..."/></label><button className="refresh-orders" onClick={load}>↻ Refresh</button></div>
   <div className="orders-table-wrap"><table className="orders-table"><thead><tr><th>Slip</th><th>Table</th><th>Items</th><th>Amount</th><th>Status</th><th>Estimate</th><th>Time</th><th>Actions</th></tr></thead><tbody>
    {loading?<tr><td colSpan="8" className="orders-empty">Loading live slips…</td></tr>:filtered.length?filtered.map(order=><tr key={order.id} className={selectedId===order.id?'selected':''}><td><b>{String(order.slip_no).padStart(2,'0')}</b></td><td>{order.table_name}</td><td>{order.items.map(item=>`${item.quantity} × ${item.item_name}`).join(' · ')}</td><td>{money(order.amount)}</td><td><span className={`order-status ${order.status.toLowerCase()}`}>{statusLabel[order.status]||order.status}</span></td><td>{order.estimated_minutes?order.is_overdue?'Time reached':formatCountdown(order.remaining_seconds):'Not accepted'}</td><td>{time(order.created_at)}</td><td><button className="order-view-button" onClick={()=>setSelectedId(order.id)}>Manage</button></td></tr>):<tr><td colSpan="8" className="orders-empty">{search?'No slips match your search.':'No active orders right now.'}</td></tr>}
   </tbody></table></div>
  </section>
  <div className="orders-bottom-grid">
   <section className="kitchen-flow-panel">
    <div className="admin-section-heading"><h2>Kitchen Display</h2><span>● Live kitchen</span></div>
    {selected?<>
     <article className="kitchen-order-receipt">
      <header><span>The Elevene 11 Cafe</span><b>SLIP NO. {String(selected.slip_no).padStart(2,'0')}</b></header>
      <div className="kitchen-receipt-meta"><span>Table <b>{selected.table_name}</b></span><span>Placed <b>{time(selected.created_at)}</b></span><span>Items <b>{selected.items.reduce((sum,item)=>sum+Number(item.quantity||0),0)}</b></span></div>
      <div className="kitchen-receipt-items">{selected.items.map((item,index)=><div className="kitchen-receipt-item" key={`${selected.id}-${index}`}><span><b>{item.quantity} ×</b> {item.item_name}<small>{money(item.unit_price)} each</small></span><b>{money(item.line_total)}</b></div>)}</div>
      {selected.notes&&<p className="kitchen-receipt-notes"><b>Notes:</b> {selected.notes}</p>}
      <footer><span>Slip total</span><b>{money(selected.amount)}</b></footer>
      <div className="kitchen-receipt-status"><span>Confirmed status</span><b className={`order-status ${selected.status.toLowerCase()}`}>{statusLabel[selected.status]||selected.status}</b></div>
     </article>
     <div className="kitchen-timer-panel"><CircularOrderClock order={selected} remainingSeconds={selectedRemaining} progressPercent={selectedPercent}/><div className="kitchen-timer-copy"><b>{selected.estimated_minutes?progressDescription(selected,selectedRemaining,selectedPercent,milestones):'Set an estimate when accepting this slip.'}</b><small>{selected.estimated_minutes?`${selected.estimated_minutes} minute estimate · actual status stays staff-controlled`:'Countdown begins on acceptance.'}</small></div></div>
     {selected.status==='NEW'&&<div className="kitchen-order-controls"><label>Preparation estimate (minutes)<input type="number" min="1" max="240" value={etaMinutes} onChange={event=>setEtaMinutes(event.target.value)}/></label><button className="primary" onClick={()=>updateStatus(selected.id,'ACCEPTED',{estimated_minutes:Number(etaMinutes)})}>Accept &amp; Start Timer</button><button className="danger" onClick={()=>cancelOrder(selected)}>Reject Order</button></div>}
     {['ACCEPTED','PREPARING'].includes(selected.status)&&<div className="kitchen-order-controls"><label>Preparation estimate (minutes)<input type="number" min="1" max="240" value={etaMinutes} onChange={event=>setEtaMinutes(event.target.value)}/></label><button onClick={adjustEta}>Adjust ETA</button>{selected.timer_paused?<button className="primary" onClick={()=>timerAction('resume')}>Resume Timer</button>:<button onClick={()=>timerAction('pause')}>Pause Timer</button>}{selected.status==='ACCEPTED'&&<button onClick={()=>updateStatus(selected.id,'PREPARING')}>Mark Preparing</button>}<button className="primary" onClick={()=>updateStatus(selected.id,'READY')}>Mark Ready</button><button className="danger" onClick={()=>cancelOrder(selected)}>Cancel Order</button></div>}
     {selected.status==='READY'&&<div className="kitchen-order-controls"><p>Ready time is owner-confirmed; the estimate will not serve this slip automatically.</p><button className="primary" onClick={()=>updateStatus(selected.id,'SERVED')}>Mark Served</button><button className="danger" onClick={()=>cancelOrder(selected)}>Cancel Order</button></div>}
     {selected.status==='SERVED'&&<p className="kitchen-order-complete">✓ Served by kitchen staff. Table session remains active.</p>}
     {selected.status==='CANCELLED'&&<p className="kitchen-order-cancelled">Cancelled: {selected.cancel_reason||'No reason recorded'}</p>}
    </>:<p className="orders-empty">Select a slip to view its timer and kitchen controls.</p>}
   </section>
   <section className="order-quick-panel"><h2>Quick Actions</h2><button disabled={!selected} onClick={()=>selected&&window.print()}>▣ Print Slip</button><button disabled={!selected||selected.status==='SERVED'||selected.status==='CANCELLED'} onClick={load}>↻ Refresh Status</button></section>
  </div>
 </div>
}
function Users(){const[users,setUsers]=useState([]),[form,setForm]=useState({name:'',email:'',password:'',role:'MANAGER'}),[search,setSearch]=useState(''),[filter,setFilter]=useState('ALL'),[editingId,setEditingId]=useState(null),[showModal,setShowModal]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[loading,setLoading]=useState(true);async function load(){try{setUsers(await api('/users'));setError('')}catch(e){setError(e.message)}finally{setLoading(false)}}useEffect(()=>{load()},[]);const activeUsers=users.filter(user=>Boolean(Number(user.active)));const counts={all:users.length,admins:activeUsers.filter(user=>user.role==='ADMIN').length,managers:activeUsers.filter(user=>user.role==='MANAGER').length,inactive:users.length-activeUsers.length};const filtered=users.filter(user=>(filter==='ALL'||(filter==='INACTIVE'?!Number(user.active):user.role===filter))&&`${user.name} ${user.email}`.toLowerCase().includes(search.trim().toLowerCase()));function openNew(){setEditingId(null);setForm({name:'',email:'',password:'',role:'MANAGER'});setShowModal(true);setError('')}function openEdit(user){setEditingId(user.id);setForm({name:user.name,email:user.email,password:'',role:user.role});setShowModal(true);setError('')}async function save(event){event.preventDefault();setError('');setMessage('');try{if(editingId)await api(`/users/${editingId}`,{method:'PATCH',body:JSON.stringify({name:form.name,email:form.email,role:form.role})});else await api('/users',{method:'POST',body:JSON.stringify(form)});setShowModal(false);setMessage(editingId?'Account updated.':'User account created.');await load()}catch(e){setError(e.message)}}async function toggleActive(user){const active=Boolean(Number(user.active));if(active&&!confirm(`Deactivate ${user.name}'s account?`))return;setError('');setMessage('');try{await api(`/users/${user.id}`,{method:'PATCH',body:JSON.stringify({active:!active})});setMessage(`${user.name}'s account ${active?'deactivated':'activated'}.`);await load()}catch(e){setError(e.message)}}return <div className="users-page"><div className="admin-page-heading"><div><h1>User Accounts</h1><p>Manage staff access and user accounts.</p></div><button className="primary add-user-button" onClick={openNew}>＋ Add New User</button></div><div className="users-summary"><article><span>♙</span><div><small>Total Users</small><b>{counts.all}</b></div></article><article><span>♟</span><div><small>Admins</small><b>{counts.admins}</b></div></article><article><span>♙</span><div><small>Managers</small><b>{counts.managers}</b></div></article><article><span>●</span><div><small>Inactive</small><b>{counts.inactive}</b></div></article></div>{error&&<p className="error admin-page-message">{error}</p>}{message&&<p className="notice admin-page-message">{message}</p>}<section className="users-panel"><div className="users-toolbar"><div className="users-tabs">{[['ALL','All Users',counts.all],['ADMIN','Admins',counts.admins],['MANAGER','Managers',counts.managers],['INACTIVE','Inactive',counts.inactive]].map(([key,label,count])=><button key={key} className={filter===key?'active':''} onClick={()=>setFilter(key)}>{label} <b>{count}</b></button>)}</div><label className="admin-search"><span>⌕</span><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search users..."/></label></div><div className="users-table-wrap"><table className="users-table"><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Status</th><th>Actions</th></tr></thead><tbody>{loading?<tr><td colSpan="5" className="users-empty">Loading accounts…</td></tr>:filtered.length?filtered.map(user=><tr key={user.id}><td><div className="user-name-cell"><span>{user.name.slice(0,1).toUpperCase()}</span><b>{user.name}</b></div></td><td><span className={`user-role ${user.role.toLowerCase()}`}>{user.role==='ADMIN'?'Admin':'Manager'}</span></td><td>{user.email}</td><td><span className={`user-active ${Number(user.active)?'':'off'}`}>{Number(user.active)?'Active':'Inactive'}</span></td><td><button className="user-edit-button" onClick={()=>openEdit(user)} aria-label={`Edit ${user.name}`}>✎</button><button className="user-toggle-button" onClick={()=>toggleActive(user)} aria-label={`${Number(user.active)?'Deactivate':'Activate'} ${user.name}`}>{Number(user.active)?'⊖':'✓'}</button></td></tr>):<tr><td colSpan="5" className="users-empty">{search?'No users match your search.':'No accounts in this filter.'}</td></tr>}</tbody></table></div></section>{showModal&&<div className="modal admin-modal" role="dialog" aria-modal="true" aria-label={editingId?'Edit user account':'Add user account'}><form className="modal-card admin-form-card" onSubmit={save}><button type="button" className="close" onClick={()=>setShowModal(false)} aria-label="Close user form">✕</button><h2>{editingId?'Edit User Account':'Add New User'}</h2><p>{editingId?'Update account details and access role.':'Create an admin or manager account.'}</p><label>Full name<input autoFocus required value={form.name} onChange={event=>setForm({...form,name:event.target.value})}/></label><label>Email<input type="email" required value={form.email} onChange={event=>setForm({...form,email:event.target.value})}/></label>{!editingId&&<label>Temporary password<input type="password" minLength="8" required value={form.password} onChange={event=>setForm({...form,password:event.target.value})}/></label>}<label>Role<select value={form.role} onChange={event=>setForm({...form,role:event.target.value})}><option value="MANAGER">Manager</option><option value="ADMIN">Admin</option></select></label>{error&&<p className="error">{error}</p>}<button className="primary">{editingId?'Save Changes':'Create Account'}</button></form></div>}</div>}

function CustomerOrderHistory({orders,money,onTrack,trackingOrderId}){
 const[expanded,setExpanded]=useState(false);
 if(!orders.length)return null;
 const labels={NEW:'Order Placed',ACCEPTED:'Accepted',PREPARING:'Preparing',READY:'Ready',SERVED:'Served',CANCELLED:'Cancelled'};
 return <section className="customer-order-history">
  <button className="customer-history-toggle" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>
   <span><b>My Orders</b><small>Independent slips from this table session</small></span><strong>{orders.length}</strong><span aria-hidden="true">{expanded?'−':'+'}</span>
  </button>
  {expanded&&<div className="customer-history-list">{orders.map(order=><article className="customer-history-card" key={order.id}>
   <header><div><b>Slip No. {String(order.slip_no).padStart(2,'0')}</b><small>{new Date(order.created_at).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</small></div><span className={`customer-history-status ${order.status.toLowerCase()}`}>{labels[order.status]||order.status}</span></header>
   <ul>{order.items.map((item,index)=><li key={`${order.id}-${index}`}><span>{item.quantity} × {item.item_name}</span><b>{money(item.line_total)}</b></li>)}</ul>
   <footer><span>Slip total</span><strong>{money(order.total)}</strong></footer>
   {onTrack&&<button className="customer-history-track" type="button" disabled={String(trackingOrderId)===String(order.id)} onClick={()=>onTrack(order.id)}>{String(trackingOrderId)===String(order.id)?'Viewing slip':'Track this slip'}</button>}
  </article>)}</div>}
 </section>
}
function CustomerProductImage({item,priority=false}){
 const fallback=getCategoryFallbackImage(item.category);
 const primary=assetUrl(item.image_url)||fallback;
 const[fallbackUsed,setFallbackUsed]=useState(false),[unavailable,setUnavailable]=useState(false);
 if(!primary||unavailable)return <span aria-hidden="true">🍽️</span>;
 const src=fallbackUsed?fallback:primary;
 return <img src={src} alt={item.name} width="640" height="480" sizes="(max-width: 650px) 36vw, (max-width: 900px) 14vw, 240px" loading={priority?'eager':'lazy'} fetchPriority={priority?'high':'low'} decoding="async" onError={()=>{
  if(!fallbackUsed&&fallback&&fallback!==primary)setFallbackUsed(true);
  else setUnavailable(true);
 }}/>;
}
function CustomerFinalBill({data,orders,money,clientToken,onRefresh}){
 const[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const request=data.payment_request;
 const[upiReference,setUpiReference]=useState(request?.customer_reference||'');
 const bill=data.bill||{};
 const amountDue=Number(bill.amount_due??bill.grand_total??0);
 const pendingOrders=Number(data.session.pending_orders||0);
 const pendingOrderPayments=Number(data.session.pending_order_payments||0);
 const waitingForOrders=pendingOrders>0||pendingOrderPayments>0;
 const isPaid=bill.payment_status==='PAID'||request?.status==='VERIFIED';
 const isKhataDue=request?.status==='DUE'||bill.payment_status==='DUE'
  ||(bill.payment_status==='PARTIAL'&&Number(bill.customer_id)>0);
 const billStatus=isPaid?'PAID':bill.payment_status==='PARTIAL'?'PARTIAL':isKhataDue?'DUE':'UNPAID';
 const paymentMethod=request?.method||bill.payment_method||'Not selected';
 const paymentState=isPaid?'Payment verified':isKhataDue?`${billStatus} · recorded in Customer Khata`:request?.status==='PROOF_UPLOADED'?'Proof uploaded · awaiting verification':request?.status==='REQUESTED'?'Awaiting cafe verification':'Payment pending';
 const invoiceDate=data.session.started_at||bill.paid_at;
 const invoiceOrders=[...orders].filter(order=>order.status!=='CANCELLED').sort((first,second)=>Number(first.id)-Number(second.id));
 useEffect(()=>setUpiReference(request?.customer_reference||''),[request?.customer_reference]);
 function printBill(format){
  const printClass=format==='thermal'?'bill-print-thermal':'bill-print-a4';
  document.body.classList.add(printClass);
  try{window.print()}finally{document.body.classList.remove(printClass)}
 }
 async function selectMethod(method){
  setBusy(true);setError('');setMessage('');
  try{
   await api(`/customer/session/${data.session.code}/payment-request`,{
    method:'POST',body:JSON.stringify({client_token:clientToken,method})
   });
   setMessage(method==='CASH'?'Cash selected. Please pay at the counter.':'UPI payment instructions are ready.');
   await onRefresh();
  }catch(requestError){setError(requestError.message)}
  finally{setBusy(false)}
 }
 async function uploadProof(event){
  const file=event.target.files?.[0];
  if(!file)return;
  const form=new FormData();
  form.append('proof',file);
  form.append('session_code',data.session.code);
  setBusy(true);setError('');setMessage('');
  try{
   await api(`/bills/${request.id}/payment-proof`,{method:'POST',body:form});
   setMessage('Proof uploaded for review. The cafe must verify the payment in its bank or UPI app.');
   await onRefresh();
  }catch(requestError){setError(requestError.message)}
  finally{setBusy(false);event.target.value=''}
 }
 async function submitUpiReference(event){
  event.preventDefault();
  if(!request?.id)return;
  setBusy(true);setError('');setMessage('');
  try{
   const result=await api(`/bills/${request.id}/upi-reference`,{
    method:'POST',
    body:JSON.stringify({
     session_code:data.session.code,
     client_token:clientToken,
     customer_reference:upiReference.trim()
    })
   });
   setMessage(result.message);
   await onRefresh();
  }catch(requestError){setError(requestError.message)}
  finally{setBusy(false)}
 }
 const choosePayment=!isPaid&&!isKhataDue&&(!request||request.status==='AWAITING_METHOD'||request.status==='REJECTED');
 return <section className="customer-final-bill">
  <div className="customer-final-bill-heading">
   <div><small>FINAL BILL · {data.table.table_name}</small><h1>Your table bill</h1><p>One invoice for this entire table session.</p></div>
   <div className="customer-bill-actions"><button type="button" className="customer-bill-download" onClick={()=>printBill('a4')} title="Choose Save as PDF in the print dialog">⇩ Download Bill (PDF)</button><button type="button" className="customer-bill-thermal" onClick={()=>printBill('thermal')}>▣ Print 80mm Slip</button></div>
  </div>
  {error&&<p className="error customer-payment-message" role="alert">{error}</p>}
  {message&&<p className="notice customer-payment-message" role="status">{message}</p>}
  {request?.status==='REJECTED'&&<p className="customer-payment-rejected">The cafe could not confirm the previous payment. Choose a method to try again.</p>}
  <article className="customer-bill-invoice" aria-label="Final table invoice">
   <header className="customer-invoice-brand">
    <div className="customer-invoice-mark">✦ THE ELEVENЕ ✦</div><h2>THE ELEVENЕ 11 CAFE</h2>
    <div className="customer-invoice-tag">GOOD FOOD · GOOD MOOD</div>
    <p>RH-11, Opp. Ryan International School, Ramchandrapura Chauraha,<br/>Vidhani, Jaipur, Rajasthan 302022<br/>Phone: 9256468048</p>
   </header>
   <div className="customer-invoice-heading"><h3>TAX INVOICE</h3><span className={`customer-invoice-status ${isPaid?'paid':isKhataDue?'due':'unpaid'}`}>{billStatus}</span></div>
   <div className="customer-invoice-meta">
    <div><span>Date &amp; Time</span><b>{invoiceDate?new Date(invoiceDate).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}):'—'}</b></div>
    <div><span>Table</span><b>{data.table.table_name}</b></div><div><span>Customer</span><b>{bill.customer_name||'Walk-in Customer'}</b></div>
    <div><span>Cashier</span><b>The Elevene 11 Cafe</b></div>
   </div>
   <div className="customer-invoice-orders">{invoiceOrders.length?invoiceOrders.map(order=><section className="customer-invoice-order" key={order.id}>
    <div className="customer-invoice-slip"><span>SLIP NO.</span><strong>{String(order.slip_no).padStart(2,'0')}</strong></div>
    <div className="customer-invoice-table-wrap"><table className="customer-invoice-table"><thead><tr><th>ITEM</th><th className="num">QTY</th><th className="num">RATE</th><th className="num">AMOUNT</th></tr></thead><tbody>
     {order.items.map((item,itemIndex)=><tr key={`${order.id}-${itemIndex}`}><td>{item.item_name}</td><td className="num">{item.quantity}</td><td className="num">{money(item.unit_price??(Number(item.quantity)?Number(item.line_total)/Number(item.quantity):item.line_total))}</td><td className="num">{money(item.line_total)}</td></tr>)}
    </tbody></table></div>
   </section>):<p className="customer-invoice-loading">Loading your order items…</p>}</div>
   <div className="customer-invoice-totals">
    <div><span>Subtotal</span><b>{money(bill.subtotal)}</b></div>
    <div><span>Discount</span><b>− {money(bill.discount)}</b></div>
    <div><span>Tax / GST</span><b>{money(bill.tax_amount)}</b></div>
    <div className="grand"><span>GRAND TOTAL</span><b>{money(bill.grand_total)}</b></div>
    {Number(bill.paid_amount)>0&&<div><span>Amount received</span><b>{money(bill.paid_amount)}</b></div>}
    {(isKhataDue||!isPaid)&&<div className="customer-invoice-due"><span>{isKhataDue?'Outstanding in Customer Khata':'Amount due'}</span><b>{money(amountDue)}</b></div>}
   </div>
   <div className="customer-invoice-payment"><span>Payment mode: <b>{paymentMethod}</b></span><span>Payment: <b>{paymentState}</b></span></div>
   <footer className="customer-invoice-footer"><b>Thank You!</b><p>Thank you for dining with us. We hope to see you again.</p><p>Computer-generated bill. Please retain this invoice for your records.</p>
   </footer>
  </article>
  {waitingForOrders&&<div className="customer-payment-waiting" role="status"><h2>Final bill is being prepared</h2><p>{pendingOrders?`${pendingOrders} order(s) still need to be served or cancelled. `:''}{pendingOrderPayments?`${pendingOrderPayments} order payment request(s) are awaiting review. `:''}You can pay the remaining balance once all orders are complete.</p></div>}
  {!waitingForOrders&&choosePayment?(
   <div className="customer-payment-choice">
    <div><h2>Pay remaining balance · {money(amountDue)}</h2><p>Payment is confirmed by the cafe staff; screenshots do not count as verification.</p></div>
    <div className="customer-payment-methods">
     <button type="button" className="customer-payment-method" disabled={busy||!data.cash_enabled} onClick={()=>selectMethod('CASH')}>
      <b>Cash · {money(amountDue)}</b><span>{data.cash_enabled?'Pay this amount at the counter':'Cash payments are currently disabled'}</span>
     </button>
     <button type="button" className="customer-payment-method" disabled={busy||!data.upi_configured} onClick={()=>selectMethod('UPI')}>
      <b>UPI · {money(amountDue)}</b><span>{data.upi_configured?`${data.upi_qr_enabled?'Scan QR code':''}${data.upi_qr_enabled&&data.upi_app_enabled?' or ':''}${data.upi_app_enabled?'open a UPI app':''}${data.upi_dynamic_amount?' with the amount prefilled':' (enter the amount due manually)'}`:data.upi_enabled?'Cafe UPI settings need attention':'UPI payments are currently disabled'}</span>
     </button>
    </div>
   </div>
  ):!waitingForOrders&&(
   <div className="customer-payment-instructions">
    <div className="customer-payment-heading"><div><h2>{isPaid?'Payment confirmed':isKhataDue?'Added to Customer Khata':request?.method==='UPI'?'Pay by UPI':'Pay at the counter'}</h2><p>{isPaid?'The manager verified payment. Your paid bill is ready to download.':isKhataDue?'This bill is recorded as customer credit. The outstanding amount remains due and is not marked paid.':request?.method==='UPI'?'Use the QR or open your UPI app. The cafe will verify the credit manually.':'Tell the manager your table number and pay the bill in cash.'}</p></div><span className={`customer-payment-state ${isPaid?'verified':isKhataDue?'due':request?.status?.toLowerCase()||'pending'}`}>{isPaid?'PAID':isKhataDue?billStatus:request?.status==='PROOF_UPLOADED'?'Proof uploaded':'Awaiting verification'}</span></div>
    {!isPaid&&request.method==='UPI'&&(data.upi_qr||data.upi_link)&&<div className="customer-upi-payment">
     {data.upi_qr&&<div className="customer-upi-qr"><b>Show UPI QR Code</b><img src={data.upi_qr} alt="Cafe UPI payment QR code"/><small>Scan with any supported UPI app.</small></div>}
     <div className="customer-upi-actions"><b>{data.upi_payee_name||'The Elevene 11 Cafe'}</b><strong>{money(amountDue)}</strong>
      {data.upi_dynamic_amount===false&&<small>Enter this amount due in your UPI app.</small>}
      {data.upi_link&&<><a className="primary" href={data.upi_link}>Pay with UPI App</a><small>PhonePe, Google Pay, Paytm and BHIM availability depends on your device.</small></>}
     </div>
    </div>}
    {!isPaid&&request.method==='UPI'&&!data.upi_qr&&!data.upi_link&&<p className="customer-payment-rejected">UPI instructions are temporarily unavailable. Please contact the cafe manager.</p>}
    {!isPaid&&request.method==='UPI'&&['REQUESTED','PROOF_UPLOADED'].includes(request.status)&&<form className="customer-upi-reference" onSubmit={submitUpiReference}>
     <label htmlFor="upi-transaction-reference">UPI transaction ID / UTR</label>
     <input id="upi-transaction-reference" autoComplete="off" maxLength={255} required value={upiReference} onChange={event=>setUpiReference(event.target.value)} placeholder="Enter the reference from your UPI app"/>
     <button className="primary" type="submit" disabled={busy||!upiReference.trim()}>{busy?'Submitting…':request.customer_reference?'Update reference':'Submit reference'}</button>
     <small>Submitting a reference does not confirm payment. The cafe will verify the credit.</small>
    </form>}
    {!isPaid&&request.method==='UPI'&&<label className="customer-proof-upload">Optional payment screenshot (not automatic verification)<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={uploadProof}/><small>JPG, PNG or WebP · up to 5 MB</small></label>}
    {isKhataDue&&<p className="customer-payment-confirmed">Outstanding {money(bill.amount_due)} remains in Customer Khata. Please contact the cafe to settle this balance; this bill is not marked PAID.</p>}
    {isPaid&&<p className="customer-payment-confirmed">Payment verified by the cafe. You can download the PAID bill above.</p>}
   </div>
  )}
 </section>
}

function readSavedCustomerCart(token){
 try{
  const saved=JSON.parse(sessionStorage.getItem(`e11_customer_cart_${token}`)||'{}');
  if(!saved||typeof saved!=='object'||Array.isArray(saved))return{};
  return Object.fromEntries(Object.entries(saved).filter(([id,quantity])=>
   /^\d+$/.test(id)&&Number.isSafeInteger(quantity)&&quantity>0&&quantity<=50
  ));
 }catch(error){
  console.error('Could not restore the saved customer cart:',error);
  return{};
 }
}
function customerOrderRequestStorageKey(tableToken,sessionCode,clientToken){
 return `e11_customer_order_request_${tableToken}_${sessionCode}_${clientToken}`;
}
function secureReviewUrl(value){
 try{
  const url=new URL(String(value||''));
  return url.protocol==='https:'?url.href:'';
 }catch{return ''}
}
function Customer(){
 const{token,orderId}=useParams(),navigate=useNavigate(),location=useLocation();
 const[data,setData]=useState(null),[cart,setCart]=useState(()=>readSavedCustomerCart(token)),[message,setMessage]=useState(''),[review,setReview]=useState(''),[reviewPrompt,setReviewPrompt]=useState(false),[reviewCountdown,setReviewCountdown]=useState(5),[closed,setClosed]=useState(false),[eligible,setEligible]=useState(false),[cartOpen,setCartOpen]=useState(false),[ordering,setOrdering]=useState(false),[cartError,setCartError]=useState(''),[orderHistory,setOrderHistory]=useState([]),[milestones,setMilestones]=useState({queuePercent:20,almostReadyPercent:80}),[checkoutStep,setCheckoutStep]=useState('CART'),[paymentMethod,setPaymentMethod]=useState(''),[orderPayment,setOrderPayment]=useState(null),[upiReference,setUpiReference]=useState(''),[proofFile,setProofFile]=useState(null),[proofPreviewUrl,setProofPreviewUrl]=useState(''),[upiLaunchMessage,setUpiLaunchMessage]=useState(''),[upiCopied,setUpiCopied]=useState(false),[selectedCategory,setSelectedCategory]=useState('All'),[couponOpen,setCouponOpen]=useState(false),[couponCode,setCouponCode]=useState(''),[couponMessage,setCouponMessage]=useState('');
 const[cartOwnerToken,setCartOwnerToken]=useState(token);
 const[selectedProduct,setSelectedProduct]=useState(null),[detailQuantity,setDetailQuantity]=useState(1),[cartAddedMessage,setCartAddedMessage]=useState('');
 const orderRequestId=useRef(null),orderInFlight=useRef(false),sessionRefreshInFlight=useRef(false),endedSessionCode=useRef(null),proofInput=useRef(null),reviewSettingLoaded=useRef(false);
 const servedRedirect=useRef(null),servedSessionCode=useRef(null),servedOrderStatuses=useRef(new Map());
 const clientToken=useState(()=>{let value=sessionStorage.getItem('e11_customer_device');if(!value){value=crypto.randomUUID();sessionStorage.setItem('e11_customer_device',value)}return value})[0];
 const requestStorageKey=data?.session?.code?customerOrderRequestStorageKey(token,data.session.code,clientToken):'';
 function clearOrderRequestId(){
  orderRequestId.current=null;
  if(!requestStorageKey)return;
  try{sessionStorage.removeItem(requestStorageKey)}catch(error){console.error('Could not clear the saved order request ID:',error)}
 }
 const itemCount=Object.values(cart).reduce((total,quantity)=>total+quantity,0);
  const paymentPending=Boolean(orderPayment&&['PENDING','SUBMITTED','VERIFYING','CASH_PENDING'].includes(orderPayment.status));
  const reviewUrl=secureReviewUrl(review);
 const cartItems=useMemo(()=>data?.menu.filter(item=>cart[item.id]>0)||[],[data?.menu,cart]);
 const categoryGroups=useMemo(()=>Object.entries((data?.menu||[]).reduce((groups,item)=>{const category=item.category||'Other';if(!groups[category])groups[category]=[];groups[category].push(item);return groups},{})),[data?.menu]);
 const[menuSearch,setMenuSearch]=useState(''),[menuLayout,setMenuLayout]=useState(()=>sessionStorage.getItem('e11_customer_menu_layout')==='list'?'list':'grid');
 const searchQuery=menuSearch.trim().toLowerCase();
 const visibleCategoryGroups=useMemo(()=>categoryGroups.map(([category,items])=>[
  category,
  items.filter(item=>`${item.name} ${item.description||''} ${category}`.toLowerCase().includes(searchQuery))
 ]).filter(([category,items])=>items.length&&(selectedCategory==='All'||category===selectedCategory)),[categoryGroups,searchQuery,selectedCategory]);
 const categoryIcon=name=>{
  const category=name.toLowerCase();
  if(category.includes('burger'))return'🍔';
  if(category.includes('pizza'))return'🍕';
  if(category.includes('sandwich'))return'🥪';
  if(category.includes('pasta'))return'🍝';
  if(category.includes('shake'))return'🥤';
  if(category.includes('drink'))return'🧋';
  if(category.includes('dessert'))return'🍰';
  if(category.includes('snack'))return'🍟';
  if(category.includes('special'))return'★';
  return'☕';
 };
 const subtotal=useMemo(()=>cartItems.reduce((total,item)=>total+Number(item.price)*cart[item.id],0),[cartItems,cart]);
 const money=useMemo(()=>value=>'₹'+Number(value||0).toLocaleString('en-IN',{maximumFractionDigits:2}),[]);
 const tableArea=String(data?.table?.area||'INDOOR').toUpperCase()==='OUTDOOR'?'Outdoor':'Indoor';
 const historyOrders=useMemo(()=>{
  const historyMap=new Map();
  for(const row of orderHistory){
   let order=historyMap.get(row.id);
   if(!order){order={id:row.id,slip_no:row.slip_no,status:row.status,cancel_reason:row.cancel_reason,created_at:row.created_at,estimated_minutes:row.estimated_minutes,accepted_at_ms:row.accepted_at_ms,estimated_ready_at_ms:row.estimated_ready_at_ms,timer_paused_at_ms:row.timer_paused_at_ms,total_paused_seconds:row.total_paused_seconds,server_now_ms:row.server_now_ms,remaining_seconds:row.remaining_seconds,progress_percent:row.progress_percent,progress_stage:row.progress_stage,timer_paused:row.timer_paused,is_overdue:row.is_overdue,items:[],total:0};historyMap.set(row.id,order)}
   order.items.push(row);order.total+=Number(row.line_total||0);
  }
  return[...historyMap.values()];
 },[orderHistory]);
 const trackingOrder=useMemo(()=>historyOrders.find(order=>String(order.id)===String(orderId))||null,[historyOrders,orderId]);
 const trackingRemaining=useOrderCountdown(trackingOrder);
 const trackingPercent=trackingOrder?.estimated_minutes&&trackingRemaining!==null?Math.min(100,Math.max(0,(Number(trackingOrder.estimated_minutes)*60-trackingRemaining)/(Number(trackingOrder.estimated_minutes)*60)*100)):Number(trackingOrder?.progress_percent||0);
 async function load(isActive=()=>true){
  const sessionKey=`e11_customer_session_${token}`;
  const storedSessionCode=sessionStorage.getItem(sessionKey);
  if(storedSessionCode){
   try{
    await api(`/customer/session/${storedSessionCode}?client_token=${encodeURIComponent(clientToken)}`);
    if(!isActive())return null;
   }catch(error){
    if(!isActive())return null;
    if(error.message==='This customer session is closed'){
     setData(null);setClosed(true);return null;
    }
    setMessage(error.message);return null;
   }
  }
  try{
   const next=await api(`/customer/${token}`);
   if(!isActive())return null;
   sessionStorage.setItem(sessionKey,next.session.code);
   setClosed(false);setData(next);return next;
  }catch(error){if(isActive())setMessage(error.message);return null}
 }
 useEffect(()=>{
  let active=true;
  load(()=>active);
  if(!reviewSettingLoaded.current){
   reviewSettingLoaded.current=true;
   api('/settings/google-review').then(value=>{if(active)setReview(value.url||'')}).catch(error=>{
    reviewSettingLoaded.current=false;
    if(active)setMessage(`Cafe review link could not be loaded: ${error.message}`);
   });
  }
  return()=>{active=false};
 },[token]);
 useEffect(()=>{
  if(cartOwnerToken===token)return;
  setCart(readSavedCustomerCart(token));
  setCartOwnerToken(token);
 },[cartOwnerToken,token]);
 useEffect(()=>{
  if(cartOwnerToken!==token)return;
  try{
   const key=`e11_customer_cart_${token}`;
   if(Object.keys(cart).length)sessionStorage.setItem(key,JSON.stringify(cart));
   else sessionStorage.removeItem(key);
  }catch(error){console.error('Could not save the customer cart:',error)}
 },[cart,cartOwnerToken,token]);
 useEffect(()=>{
  if(!data?.menu)return;
  const availableIds=new Set(data.menu.map(item=>String(item.id)));
  setCart(current=>{
   const next=Object.fromEntries(Object.entries(current).filter(([id])=>availableIds.has(id)));
   return Object.keys(next).length===Object.keys(current).length?current:next;
  });
 },[data?.menu]);
 useEffect(()=>{
  if(!requestStorageKey)return;
  try{orderRequestId.current=sessionStorage.getItem(requestStorageKey)}
  catch(error){console.error('Could not restore the saved order request ID:',error)}
 },[requestStorageKey]);
 useEffect(()=>{
  try{sessionStorage.setItem('e11_customer_menu_layout',menuLayout)}
  catch(error){console.error('Could not save the selected menu layout:',error)}
 },[menuLayout]);
 useEffect(()=>{
  if(!cartAddedMessage)return undefined;
  const timer=window.setTimeout(()=>setCartAddedMessage(''),2200);
  return()=>window.clearTimeout(timer);
 },[cartAddedMessage]);
 async function refreshSession(){
  if(!data?.session?.code||sessionRefreshInFlight.current)return;
  sessionRefreshInFlight.current=true;
  let activePaymentRequest=null;
  let refreshedPaymentRequest=null;
  try{
   const value=await api(`/customer/session/${data.session.code}?client_token=${encodeURIComponent(clientToken)}`);
   if(endedSessionCode.current===data.session.code)return;
   const paymentRequests=value.order_payment_requests||[];
   setClosed(false);setEligible(!!value.client_ordered);setOrderHistory(value.orders||[]);
   setMilestones(value.progress_milestones||{queuePercent:20,almostReadyPercent:80});
   activePaymentRequest=paymentRequests.find(payment=>['PENDING','SUBMITTED','VERIFYING','CASH_PENDING'].includes(payment.status))||null;
   setOrderPayment(current=>{
   if(current){
    const refreshed=paymentRequests.find(payment=>payment.id===current.id);
    refreshedPaymentRequest=refreshed||null;
    return refreshed?{...current,...refreshed}:current;
   }
   refreshedPaymentRequest=activePaymentRequest||paymentRequests.find(payment=>payment.status==='REJECTED')||null;
   return activePaymentRequest||paymentRequests.find(payment=>payment.status==='REJECTED')||null;
   });
   setData(current=>current?{...current,session:{...current.session,status:value.session.status,started_at:value.session.started_at,final_bill_requested_at:value.session.final_bill_requested_at,pending_orders:value.session.pending_orders,pending_order_payments:value.session.pending_order_payments,pending_payment_requests:value.session.pending_payment_requests,closure_source:value.session.closure_source,closure_reason:value.session.closure_reason},bill:{...current.bill,...value.session},progress_milestones:value.progress_milestones,payment_request:value.session.payment_request_id?{id:value.session.payment_request_id,method:value.session.requested_method,status:value.session.payment_request_status,reference:value.session.payment_reference,customer_reference:value.session.customer_reference}:null,order_payment_requests:paymentRequests,upi_link:value.upi_link,upi_qr:value.upi_qr,upi_enabled:value.upi_enabled,upi_configured:value.upi_configured,upi_payee_name:value.upi_payee_name,upi_qr_enabled:value.upi_qr_enabled,upi_app_enabled:value.upi_app_enabled,upi_dynamic_amount:value.upi_dynamic_amount,cash_enabled:value.cash_enabled}:current);
  }catch(error){
   if(error.message==='This customer session is closed'){
    endedSessionCode.current=data.session.code;
    setCart({});setOrderPayment(null);clearOrderRequestId();setCheckoutStep('CART');setCartOpen(false);
    setClosed(true);setOrderHistory([]);
   }else setMessage(error.message);
   return null;
  }finally{sessionRefreshInFlight.current=false}
  return refreshedPaymentRequest;
 }
 useEffect(()=>{
  if(!data?.session?.code)return undefined;
  const refreshWhenVisible=()=>{if(document.visibilityState==='visible')refreshSession()};
  refreshSession();
  const timer=setInterval(refreshWhenVisible,15000);
  document.addEventListener('visibilitychange',refreshWhenVisible);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refreshWhenVisible)};
 },[data?.session?.code]);
 useEffect(()=>{
  const sessionCode=data?.session?.code;
  if(!sessionCode||!orderHistory.length)return;
  const currentStatuses=new Map();
  for(const order of orderHistory)currentStatuses.set(String(order.id),order.status);
  if(servedSessionCode.current!==sessionCode){
   servedSessionCode.current=sessionCode;
   servedOrderStatuses.current=currentStatuses;
   return;
  }
  const previousStatuses=servedOrderStatuses.current;
  const newlyServed=[...currentStatuses].some(([id,status])=>{
   const previous=previousStatuses.get(id);
   return status==='SERVED'&&previous&&previous!=='SERVED'&&previous!=='CANCELLED';
  });
  servedOrderStatuses.current=currentStatuses;
  if(!newlyServed||!reviewUrl||itemCount>0||ordering||paymentPending
    ||['METHOD','UPI','WAITING'].includes(checkoutStep)
    ||[...currentStatuses.values()].some(status=>!['SERVED','CANCELLED'].includes(status)))return;
  const promptKey=`e11_customer_review_prompt_${token}_${sessionCode}`;
  try{
   if(sessionStorage.getItem(promptKey))return;
   sessionStorage.setItem(promptKey,'shown');
  }catch(error){
   console.error('Could not save the customer review prompt state:',error);
   return;
  }
  setReviewCountdown(5);
  setReviewPrompt(true);
 },[data?.session?.code,orderHistory,reviewUrl,itemCount,ordering,paymentPending,checkoutStep,token]);
 useEffect(()=>{
  if(!reviewPrompt)return undefined;
  if(!reviewUrl||itemCount>0||ordering||paymentPending){
   setReviewPrompt(false);
   return undefined;
  }
  if(reviewCountdown<=0){
   window.location.assign(reviewUrl);
   return undefined;
  }
  const timer=window.setTimeout(()=>setReviewCountdown(value=>value-1),1000);
  return()=>window.clearTimeout(timer);
 },[reviewPrompt,reviewUrl,reviewCountdown,itemCount,ordering,paymentPending]);
 useEffect(()=>{
  if(!data?.session?.code)return;
  let active=true,socket;
  loadSocketClient().then(io=>{
   if(!active)return;
   socket=io(socketUrl,{autoConnect:false});
   socket.on('connect',()=>socket.emit('customer:subscribe',{session_code:data.session.code,client_token:clientToken},result=>{if(result?.error)setMessage(result.error)}));
   ['order:created','order:accepted','order:progress','order:status_changed','order:eta_updated','order:served'].forEach(event=>socket.on(event,refreshSession));
   socket.on('session:ended',()=>{endedSessionCode.current=data.session.code;setCart({});setOrderPayment(null);clearOrderRequestId();setCheckoutStep('CART');setCartOpen(false);setClosed(true);setOrderHistory([])});
   socket.connect();
  }).catch(error=>{if(active)setMessage(`Live session updates are unavailable: ${error.message}`)});
  return()=>{active=false;socket?.disconnect()};
 },[data?.session?.code,clientToken]);
 useEffect(()=>{
  setCartOpen(new URLSearchParams(location.search).get('cart')==='1');
 },[location.search]);
 useEffect(()=>{
  if(!orderId){servedRedirect.current=null;return}
  if(trackingOrder?.status!=='SERVED'||servedRedirect.current===trackingOrder.id)return;
  servedRedirect.current=trackingOrder.id;
  const timer=setTimeout(()=>navigate(`/customer/${token}?cart=1`),2500);
  return()=>clearTimeout(timer);
 },[orderId,trackingOrder?.id,trackingOrder?.status,navigate,token]);
 useEffect(()=>{
  if(!['VERIFIED','RECEIVED','CREDITED','NOT_REQUIRED'].includes(orderPayment?.status)||!orderPayment.order_id)return;
  if(String(orderId)===String(orderPayment.order_id)){setOrderPayment(null);return}
  setCart({});clearOrderRequestId();setCartOpen(false);
  setMessage(orderPayment.status==='CREDITED'
   ?'Order accepted. The remaining balance was added to Customer Khata.'
   :orderPayment.status==='NOT_REQUIRED'
    ?'Order accepted. No payment was required.'
    :'Payment verified. Your order has been sent to the kitchen.');
  navigate(`/customer/${token}/orders/${orderPayment.order_id}`);
 },[orderPayment?.status,orderPayment?.order_id,orderId,navigate,token]);
 useEffect(()=>{
  if(!cartOpen)return;
  const previousOverflow=document.body.style.overflow;
  const closeOnEscape=event=>{if(event.key==='Escape'&&!ordering)closeCart()};
  document.body.style.overflow='hidden';
  window.addEventListener('keydown',closeOnEscape);
  return()=>{document.body.style.overflow=previousOverflow;window.removeEventListener('keydown',closeOnEscape)};
 },[cartOpen,ordering,location.search,navigate,token]);
 useEffect(()=>{
  if(!selectedProduct)return undefined;
  const previousOverflow=document.body.style.overflow;
  const closeOnEscape=event=>{if(event.key==='Escape')setSelectedProduct(null)};
  document.body.style.overflow='hidden';
  window.addEventListener('keydown',closeOnEscape);
  return()=>{document.body.style.overflow=previousOverflow;window.removeEventListener('keydown',closeOnEscape)};
 },[selectedProduct]);
 useEffect(()=>{
  if(!proofFile){setProofPreviewUrl('');return undefined}
  const preview=URL.createObjectURL(proofFile);
  setProofPreviewUrl(preview);
  return()=>URL.revokeObjectURL(preview);
 },[proofFile]);
 const merchantUpiId=orderPayment?.upi_id||new URLSearchParams(orderPayment?.upi_link?.split('?')[1]||'').get('pa')||'';
 const finalBillRequested=Boolean(data?.session?.final_bill_requested_at||data?.session?.status==='PAYMENT_REQUESTED');
 const canOrder=data?.session?.status==='ACTIVE'&&!finalBillRequested;
 function updateQuantity(id,quantity){
  if(paymentPending)return;
  const next={...cart},value=Math.min(50,Math.max(0,Math.trunc(Number(quantity)||0)));
  clearOrderRequestId();
  if(value===0)delete next[id];else next[id]=value;
  setCart(next);
 }
 function openProductDetails(item){
  setSelectedProduct(item);
  setDetailQuantity(1);
 }
 function addProductFromDetails(){
  if(!selectedProduct)return;
  updateQuantity(selectedProduct.id,(cart[selectedProduct.id]||0)+detailQuantity);
  setCartAddedMessage(`${selectedProduct.name} added to your cart.`);
  setSelectedProduct(null);
 }
 function clearCart(){
  if(!itemCount||ordering||paymentPending)return;
  if(!window.confirm('Clear all items from your cart?'))return;
  setCart({});clearOrderRequestId();setCartError('');
 }
 function closeCart(){
  setCartOpen(false);
  const query=new URLSearchParams(location.search);
  query.delete('cart');
  navigate(`/customer/${token}${query.toString()?`?${query}`:''}`,{replace:true});
 }
 function applyCoupon(event){
  event.preventDefault();
  if(!couponCode.trim()){
   setCouponMessage('Enter a coupon code.');
   return;
  }
  setCouponMessage('Coupon validation is not configured for this cafe. No discount has been applied.');
 }
 async function createOrderPayment(method,requestId){
  const items=cartItems.map(item=>({menu_item_id:Number(item.id),quantity:cart[item.id]}));
  const result=await api(`/customer/${token}/order-payment-requests`,{method:'POST',body:JSON.stringify({items,method,session_code:data.session.code,client_token:clientToken,client_request_id:requestId})});
  const savedRequestId=result.client_request_id||requestId;
  orderRequestId.current=savedRequestId;
  if(requestStorageKey)sessionStorage.setItem(requestStorageKey,savedRequestId);
  setPaymentMethod(result.method);setOrderPayment(result);
  setCheckoutStep(result.method==='UPI'&&result.status==='PENDING'?'UPI':'WAITING');
  setUpiReference('');setProofFile(null);setUpiLaunchMessage('');
  await refreshSession();
 }
 async function startOrderPayment(method){
  if(!cartItems.length||orderInFlight.current||paymentPending)return;
  orderInFlight.current=true;setOrdering(true);setCartError('');
  try{
   const requestId=orderRequestId.current||sessionStorage.getItem(requestStorageKey)||crypto.randomUUID();
   orderRequestId.current=requestId;
   if(requestStorageKey)sessionStorage.setItem(requestStorageKey,requestId);
   await createOrderPayment(method,requestId);
  }catch(error){setCartError(error.message)}
  finally{orderInFlight.current=false;setOrdering(false)}
 }
 async function checkOrderPaymentStatus(){
  if(orderInFlight.current)return;
  setCartError('');
  try{
   const refreshed=await refreshSession();
   if(!refreshed&&paymentPending)setCartError('Payment status could not be refreshed. Please check again before paying.');
  }catch(error){setCartError(error.message)}
 }
 async function cancelOrderPayment({switchTo}={}){
  if(!orderPayment||orderInFlight.current)return;
  if(!((orderPayment.method==='UPI'&&orderPayment.status==='PENDING')||(orderPayment.method==='CASH'&&orderPayment.status==='CASH_PENDING'))){
   setCartError('This payment has already been submitted for cafe verification. Please do not pay again.');
   return;
  }
  orderInFlight.current=true;setOrdering(true);setCartError('');
  try{
   await api(`/customer/order-payments/${orderPayment.id}/cancel`,{method:'POST',body:JSON.stringify({session_code:data.session.code,client_token:clientToken})});
   setOrderPayment(current=>current?{...current,status:'CANCELLED'}:current);
   clearOrderRequestId();
   if(switchTo){
    const requestId=crypto.randomUUID();
    orderRequestId.current=requestId;
    if(requestStorageKey)sessionStorage.setItem(requestStorageKey,requestId);
    await createOrderPayment(switchTo,requestId);
    setMessage(`${switchTo==='CASH'?'Cash':'UPI'} selected successfully.`);
   }else{
    setPaymentMethod('');
    setCheckoutStep('CART');
    setMessage('Payment attempt cancelled. You can choose a payment method.');
   }
  }catch(error){
   await refreshSession();
   setCartError(`${error.message} Current payment status was refreshed. Do not pay again unless the request is cancelled.`);
  }finally{orderInFlight.current=false;setOrdering(false)}
 }
 async function submitOrderUpi(event){
  event.preventDefault();
  if(!orderPayment||!upiReference.trim()||orderInFlight.current)return;
  orderInFlight.current=true;setOrdering(true);setCartError('');
  try{
   const form=new FormData();
   form.append('session_code',data.session.code);
   form.append('client_token',clientToken);
   form.append('customer_reference',upiReference.trim());
   if(proofFile)form.append('proof',proofFile);
   await api(`/customer/order-payments/${orderPayment.id}/submit`,{method:'POST',body:form});
   setOrderPayment(current=>current?{...current,status:'SUBMITTED',customer_reference:upiReference.trim()}:current);
   setCheckoutStep('WAITING');setMessage('Payment submitted for cafe verification. Your order will be placed after approval.');
   await refreshSession();
  }catch(error){setCartError(error.message)}
  finally{orderInFlight.current=false;setOrdering(false)}
 }
 function handleProofFileChange(event){
  const file=event.target.files?.[0]||null;
  if(!file)return;
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)){
   setProofFile(null);setCartError('Choose a JPG, PNG, or WebP image.');
   event.target.value='';
   return;
  }
  if(file.size>5*1024*1024){
   setProofFile(null);setCartError('Payment screenshots must be 5 MB or smaller.');
   event.target.value='';
   return;
  }
  setCartError('');setProofFile(file);
 }
 function removeProofFile(){
  setProofFile(null);
  if(proofInput.current)proofInput.current.value='';
 }
 async function copyMerchantUpi(){
  if(!merchantUpiId)return;
  try{
   await navigator.clipboard.writeText(merchantUpiId);
   setUpiCopied(true);setCartError('');
   setTimeout(()=>setUpiCopied(false),1800);
  }catch{
   setCartError('Clipboard access is unavailable. You can select and copy the UPI ID manually.');
  }
 }
 function handleUpiAppLaunch(){
  setUpiLaunchMessage('The browser cannot confirm app launch. If no UPI app opened, retry or scan the QR code. Payment remains pending until cafe verification.');
 }
 function openCartCheckout(){
  setCartError('');
  if(orderPayment){
   setCheckoutStep(orderPayment.method==='UPI'&&orderPayment.status==='PENDING'?'UPI':orderPayment.status==='REJECTED'?'CART':'WAITING');
   if(orderPayment.status==='REJECTED'){
    setCartError(orderPayment.rejection_reason||'The previous payment was not approved. Review the cart and choose a payment method to try again.');
    setOrderPayment(null);
    clearOrderRequestId();
    setPaymentMethod('');
   }
  }else setCheckoutStep('CART');
  setCartOpen(true);
  if(new URLSearchParams(location.search).get('cart')!=='1')navigate(`/customer/${token}?cart=1`);
 }
 async function requestBill(){
  if(itemCount){setMessage('Place or clear your cart before requesting the final bill.');return}
  try{
   const result=await api(`/customer/session/${data.session.code}/request-payment`,{
    method:'POST',body:JSON.stringify({client_token:clientToken})
   });
   setMessage(result.pending
    ?`Final bill requested. Waiting for ${result.pending_orders} order(s) to be served.`
    :result.closed?'Session closed. Thank you for visiting!':'Final bill requested.');
   await refreshSession();
  }catch(error){setMessage(error.message)}
 }
 async function refreshCheckout(){await refreshSession()}
 function openTracking(id){navigate(`/customer/${token}/orders/${id}`);window.scrollTo({top:0,behavior:'smooth'})}
 if(closed)return <main className="customer"><img src="/logo.png" className="customer-logo" alt="The Elevene 11 Cafe"/><div className="panel"><h1>Thank you for visiting!</h1><p>Your table session has been closed. Customer access to its orders and bill has ended.</p>{review&&<a className="primary review-button" href={review} target="_blank" rel="noreferrer">★ Leave us a Google Review</a>}<div className="visit-again"><h3>Want to order again?</h3><p className="muted">If you are still at the cafe, scan the table QR again to start a fresh session.</p><button className="secondary visit-button" onClick={()=>{sessionStorage.removeItem(`e11_customer_session_${token}`);window.location.reload()}}>↻ Order Again / Visit Again</button></div><p className="muted">We hope to see you again soon.</p></div></main>;
 if(!data)return <main className="customer"><img src="/logo.png" className="customer-logo"/><p>{message||'Loading menu…'}</p></main>;
 return <main className="customer customer-ordering">
  {reviewPrompt&&<div className="customer-review-prompt" role="dialog" aria-modal="true" aria-labelledby="customer-review-prompt-title" onKeyDown={event=>{
   if(event.key==='Escape'){setReviewPrompt(false);return}
   if(event.key!=='Tab')return;
   const buttons=event.currentTarget.querySelectorAll('button');
   if(event.shiftKey&&event.target===buttons[0]){event.preventDefault();buttons[1].focus()}
   else if(!event.shiftKey&&event.target===buttons[1]){event.preventDefault();buttons[0].focus()}
  }}>
   <section>
    <span aria-hidden="true">✓</span>
    <h1 id="customer-review-prompt-title">Thank you! Your order is served.</h1>
    <p>Taking you to leave a Google review in <strong aria-live="polite">{reviewCountdown}</strong> seconds.</p>
    <div><button type="button" className="primary" autoFocus onClick={()=>window.location.assign(reviewUrl)}>Leave a review now</button><button type="button" className="secondary" onClick={()=>setReviewPrompt(false)}>Skip</button></div>
   </section>
  </div>}
  <div className="customer-topbar">
   <button type="button" className="customer-menu-back" aria-label="Go back" onClick={()=>window.history.length>1?navigate(-1):navigate('/')}>←</button>
   <div className="customer-brand"><img src="/logo.png" className="customer-logo" alt="The Elevene 11 Cafe logo"/><div><strong>The Elevene 11 Cafe</strong><span>Eat <i>•</i> Sip <i>•</i> Enjoy</span></div></div>
   <div className={`customer-session-badge${canOrder?' active':''}`}><span aria-hidden="true"/><div><strong>{data.table.table_name}</strong><small>{tableArea} · {finalBillRequested?'Final bill requested':data.session.status==='CLOSED'?'Session closed':'Session active'}</small></div></div>
  </div>
  {finalBillRequested||data.session.status==='CLOSED'?<CustomerFinalBill data={data} orders={historyOrders} money={money} clientToken={clientToken} onRefresh={refreshCheckout}/>:orderId?(
  <>
   <div className="customer-tracking-heading"><div><small>ORDER TRACKING · {data.table.table_name}</small><h1>{trackingOrder?`SLIP NO. ${String(trackingOrder.slip_no).padStart(2,'0')}`:'Loading your slip…'}</h1><p>Your preparation estimate updates from the cafe server. It is an estimate, not a guaranteed delivery time.</p></div><button type="button" className="customer-tracking-back" onClick={()=>navigate(`/customer/${token}`)}>← Back to menu</button></div>
   {message&&<div className="notice customer-message" role="status">{message}</div>}
   {trackingOrder?<>
    <section className="customer-tracking-card">
     <div className="customer-tracking-main">
      <div className="customer-tracking-clock"><CircularOrderClock order={trackingOrder} remainingSeconds={trackingRemaining} progressPercent={trackingPercent}/></div>
      <div className="customer-tracking-info"><div className="customer-tracking-status"><span>Kitchen-confirmed status</span><b className={`order-status ${trackingOrder.status.toLowerCase()}`}>{({NEW:'Order Placed',ACCEPTED:'Accepted',PREPARING:'Preparing',READY:'Ready',SERVED:'Served',CANCELLED:'Cancelled'})[trackingOrder.status]||trackingOrder.status}</b></div>
       <h2>{progressDescription(trackingOrder,trackingRemaining,trackingPercent,milestones)}</h2>
       <p>{trackingOrder.estimated_minutes?`${trackingOrder.estimated_minutes} minute estimate · ${trackingOrder.timer_paused?'Timer paused':trackingRemaining===0?'The estimate has elapsed':'time remaining'}`:'The countdown starts when kitchen staff accepts your order.'}</p>
       {trackingOrder.is_overdue&&<div className="customer-tracking-delay" role="status">Estimated preparation time reached. The kitchen will confirm when this slip is ready.</div>}
       {trackingOrder.status==='SERVED'&&<div className="customer-tracking-served" role="status">✓ Served! Your cart will reopen shortly so you can place another slip in this same session.</div>}
       {trackingOrder.status==='CANCELLED'&&<div className="customer-tracking-delay" role="status">This slip was cancelled. {trackingOrder.cancel_reason||''}</div>}
      </div>
     </div>
     {trackingOrder.estimated_minutes&&<div className="customer-tracking-progress" aria-label={`${Math.round(trackingPercent)} percent estimated progress`}><span style={{width:`${trackingPercent}%`}}/></div>}
     <div className="customer-tracking-items"><h3>Items on this slip</h3>{trackingOrder.items.map((item,index)=><div key={`${trackingOrder.id}-${index}`}><span><b>{item.quantity} ×</b> {item.item_name}</span><strong>{money(item.line_total)}</strong></div>)}</div>
    </section>
   </>:<p className="customer-tracking-loading">Loading latest order status…</p>}
   {eligible&&<CustomerOrderHistory orders={historyOrders} money={money} onTrack={openTracking} trackingOrderId={trackingOrder?.id}/>}
  </>
  ):(
  <>
  <div className="customer-menu-intro"><div><small>FRESHLY PREPARED FOR YOU</small><h1>Our Menu</h1><p>Delicious food, great mood!</p></div><div className="customer-menu-art" aria-hidden="true"><span>🍴</span><b>☕</b><i>✦</i></div></div>
  <div className="customer-menu-toolbar">
   <label className="customer-menu-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search menu items" placeholder="Search by item or description..." value={menuSearch} onChange={event=>setMenuSearch(event.target.value)}/>{menuSearch&&<button type="button" className="customer-search-clear" aria-label="Clear search" onClick={()=>setMenuSearch('')}>×</button>}</label>
  </div>
  {message&&<div className="notice customer-message" role="status">{message}</div>}
  {eligible&&<CustomerOrderHistory orders={historyOrders} money={money} onTrack={openTracking}/>}
  <div className="customer-menu-layout">
   <nav className="customer-category-nav" aria-label="Menu categories"><b>Categories</b>
    <button type="button" className={selectedCategory==='All'?'active':''} aria-pressed={selectedCategory==='All'} onClick={()=>setSelectedCategory('All')}><span aria-hidden="true">☕</span><strong>All</strong><small>{data.menu.length}</small></button>
    {categoryGroups.map(([category,items])=><button type="button" key={category} className={selectedCategory===category?'active':''} aria-pressed={selectedCategory===category} onClick={()=>setSelectedCategory(category)}><span aria-hidden="true">{categoryIcon(category)}</span><strong>{category}</strong><small>{items.length}</small></button>)}
   </nav>
   <div className="customer-menu-content">
    <div className="customer-menu-view-toggle" role="group" aria-label="Menu layout">
     <button type="button" className={menuLayout==='grid'?'active':''} aria-pressed={menuLayout==='grid'} onClick={()=>setMenuLayout('grid')}><span aria-hidden="true">▦</span> Grid</button>
     <button type="button" className={menuLayout==='list'?'active':''} aria-pressed={menuLayout==='list'} onClick={()=>setMenuLayout('list')}><span aria-hidden="true">☷</span> List</button>
    </div>
    <div className="customer-category-sections">{visibleCategoryGroups.length?visibleCategoryGroups.map(([category,items],categoryIndex)=><section className="customer-menu-category" key={category}>
     <div className="customer-category-heading"><div><h2>{category}</h2><span>{items.length} {items.length===1?'item':'items'}</span></div><span aria-hidden="true">›</span></div>
     <div className={`customer-food-grid${menuLayout==='list'?' list':''}`}>{items.map((item,itemIndex)=><article className="customer-food-card" key={item.id} role="button" tabIndex={0} aria-label={`View details for ${item.name}`} onClick={()=>openProductDetails(item)} onKeyDown={event=>{if(event.target===event.currentTarget&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openProductDetails(item)}}}>
      <div className="customer-food-image"><CustomerProductImage item={item} priority={categoryIndex===0&&itemIndex===0}/></div>
      <div className="customer-food-details"><h3>{item.name}</h3>{item.description&&<p>{item.description}</p>}<div className="customer-food-actions"><strong>{money(item.price)}</strong>{cart[item.id]?<div className="customer-card-quantity" onClick={event=>event.stopPropagation()}><button type="button" disabled={paymentPending} aria-label={`Remove one ${item.name}`} onClick={()=>updateQuantity(item.id,cart[item.id]-1)}>−</button><span>{cart[item.id]}</span><button type="button" disabled={paymentPending||cart[item.id]>=50} aria-label={`Add one ${item.name}`} onClick={()=>updateQuantity(item.id,cart[item.id]+1)}>+</button></div>:<button type="button" className="customer-add-button" disabled={paymentPending} onClick={event=>{event.stopPropagation();updateQuantity(item.id,1)}}>＋ Add</button>}</div></div>
     </article>)}</div>
    </section>):<p className="customer-menu-empty">{menuSearch?'No menu items match your search in this category.':'No menu items are available in this category.'}</p>}</div>
   </div>
  </div>
  {cartAddedMessage&&<div className="customer-cart-added" role="status">{cartAddedMessage}</div>}
  <div className="customer-total"><div className="customer-total-inner">
   <div className="customer-total-info"><span>{itemCount} {itemCount===1?'item':'items'} in your cart</span><b>{money(subtotal)}</b></div>
   <div className="customer-total-actions"><button className="secondary request-bill-button" disabled={!eligible||itemCount>0||!canOrder||paymentPending} onClick={requestBill}>Request Final Bill</button><button className="primary review-cart-button" disabled={!itemCount||!canOrder} onClick={openCartCheckout}>{paymentPending?'Continue Payment':'Review Cart'} <span>→</span></button></div>
  </div></div>
  {cartOpen&&<div className="cart-overlay" onMouseDown={event=>{if(event.target===event.currentTarget&&!ordering)closeCart()}}>
   <section className={`cart-panel${checkoutStep==='CART'?' redesigned-cart':''}`} role="dialog" aria-modal="true" aria-labelledby="cart-title">
    {checkoutStep==='CART'?<header className="cart-screen-header">
     <div className="cart-screen-brand"><img src="/logo.png" alt="The Elevene 11 Cafe logo"/><span><b>The Elevene 11 Cafe</b><small>Eat • Sip • Enjoy</small></span></div>
     <div className="cart-screen-table"><span aria-hidden="true">▤</span><b>{data.table.table_name}</b><small>{tableArea}</small></div>
    </header>:<header className="cart-header">
     {checkoutStep!=='WAITING'&&<button type="button" className="cart-back" aria-label="Back to cart" onClick={()=>{setCheckoutStep('CART');setCartError('')}}>←</button>}
     <div className="cart-header-icon" aria-hidden="true">{checkoutStep==='METHOD'?'▣':'₹'}<span>{itemCount}</span></div>
     <div className="cart-header-copy">
      <span className="cart-header-brand">THE ELEVEN 11 CAFE · EAT • SIP • ENJOY</span>
      <h2 id="cart-title">{checkoutStep==='METHOD'?'Choose Payment Method':checkoutStep==='UPI'?'Pay with UPI':'Payment Verification'}</h2>
      <p>{checkoutStep==='METHOD'?'Select how you would like to pay':checkoutStep==='UPI'?'Pay the exact amount, then submit your UTR':'Cafe approval is required to place your order'}</p>
     </div>
     <button type="button" className="cart-close" aria-label="Close checkout" disabled={ordering} onClick={closeCart}>×</button>
    </header>}
    {checkoutStep==='CART'&&<button type="button" className="cart-back-to-menu" disabled={ordering} onClick={closeCart}><span aria-hidden="true">←</span> Back to Menu</button>}
    <div className={`cart-body${checkoutStep!=='CART'?' order-payment-body':''}${checkoutStep==='CART'?' redesigned-cart-body':''}`}>
     {checkoutStep==='CART'?<>
      <div className="cart-left-column">
       <section className="cart-items-section" aria-label="Cart items">
        <div className="cart-items-heading">
         <div><h3 id="cart-title">Your Cart</h3><span>({itemCount} {itemCount===1?'item':'items'})</span></div>
         {itemCount>0&&<button type="button" className="cart-clear-link" disabled={ordering||paymentPending} onClick={clearCart}>Clear Cart</button>}
        </div>
        {cartItems.length?<div className="cart-items-list">{cartItems.map(item=><article className="cart-item" key={item.id}>
         <div className="cart-item-image"><CustomerProductImage item={item}/></div>
         <div className="cart-item-details"><h4>{item.name}</h4><p>{item.description||item.category||'Cafe favourite'}</p><strong>{money(item.price)}</strong></div>
         <div className="cart-item-quantity" aria-label={`Quantity of ${item.name}`}>
          <button type="button" disabled={ordering||paymentPending} aria-label={`Remove one ${item.name}`} onClick={()=>updateQuantity(item.id,cart[item.id]-1)}>−</button>
          <span>{cart[item.id]}</span>
          <button type="button" disabled={ordering||paymentPending||cart[item.id]>=50} aria-label={`Add one ${item.name}`} onClick={()=>updateQuantity(item.id,cart[item.id]+1)}>+</button>
         </div>
         <button type="button" className="cart-item-remove" disabled={ordering||paymentPending} aria-label={`Remove ${item.name} from cart`} onClick={()=>updateQuantity(item.id,0)}>×</button>
        </article>)}</div>:<div className="cart-empty"><span aria-hidden="true">🛍</span><h3>Your cart is empty</h3><p>Go back to the menu to add something delicious.</p></div>}
       </section>
       <section className={`cart-coupon-card${couponOpen?' expanded':''}`}>
        <button type="button" className="cart-coupon-trigger" aria-expanded={couponOpen} onClick={()=>setCouponOpen(value=>!value)}>
         <span className="cart-coupon-icon" aria-hidden="true">%</span><span><b>Apply Coupon Code</b><small>Check for cafe offers</small></span><strong aria-hidden="true">{couponOpen?'−':'›'}</strong>
        </button>
        {couponOpen&&<form className="cart-coupon-form" onSubmit={applyCoupon}>
         <label htmlFor="customer-coupon-code">Coupon code</label>
         <div><input id="customer-coupon-code" value={couponCode} onChange={event=>{setCouponCode(event.target.value);setCouponMessage('')}} placeholder="Enter code" autoComplete="off"/><button type="submit" disabled={!couponCode.trim()}>Apply</button></div>
         {couponMessage&&<p role="status">{couponMessage}</p>}
         <small>Discounts are only applied when a cafe coupon is configured and validated.</small>
        </form>}
       </section>
      </div>
      <div className="cart-right-column">
       <aside className="cart-summary">
        <div className="cart-summary-heading"><span aria-hidden="true">▤</span><h3>Bill Summary</h3></div>
        <div className="cart-summary-content">
         <div className="cart-summary-row"><span>Subtotal ({itemCount} items)</span><b>{money(subtotal)}</b></div>
         <div className="cart-summary-row"><span>GST / taxes</span><b>On final bill</b></div>
         <div className="cart-summary-row"><span>Other charges</span><b>{money(0)}</b></div>
         <div className="cart-summary-total"><span>Total payable</span><strong>{money(subtotal)}</strong></div>
         <p>The existing order flow charges item prices now. Cafe-configured taxes and discounts are calculated in the final session bill.</p>
        </div>
       </aside>
       <section className="order-payment-methods cart-checkout-payment">
        <h3>Payment Method</h3>
        <div className="order-payment-options" role="group" aria-label="Payment method">
         <button type="button" className={`order-payment-option${paymentMethod==='UPI'?' selected':''}`} aria-pressed={paymentMethod==='UPI'} disabled={ordering||paymentPending||!data.upi_configured} onClick={()=>{setPaymentMethod('UPI');setCartError('')}}>
          <span className="order-payment-option-icon upi" aria-hidden="true">UPI</span>
          <span className="order-payment-option-copy"><b>UPI</b><small>{data.upi_configured?'Pay via UPI':'UPI is not configured by the cafe.'}</small></span>
          <span className="order-payment-option-check" aria-hidden="true">{paymentMethod==='UPI'?'✓':'›'}</span>
         </button>
         <button type="button" className={`order-payment-option${paymentMethod==='CASH'?' selected':''}`} aria-pressed={paymentMethod==='CASH'} disabled={ordering||paymentPending||!data.cash_enabled} onClick={()=>{setPaymentMethod('CASH');setCartError('')}}>
          <span className="order-payment-option-icon cash" aria-hidden="true">₹</span>
          <span className="order-payment-option-copy"><b>Cash</b><small>{data.cash_enabled?'Pay with Cash':'Cash payment is disabled.'}</small></span>
          <span className="order-payment-option-check" aria-hidden="true">{paymentMethod==='CASH'?'✓':'›'}</span>
         </button>
        </div>
       </section>
      </div>
     </>:checkoutStep==='METHOD'?<section className="order-payment-methods">
      <div className="order-payment-amount"><small>Total payable</small><strong>{money(subtotal)}</strong><span>{itemCount} {itemCount===1?'item':'items'} in your order</span></div>
      <div className="order-payment-options" role="group" aria-label="Payment method">
       <button type="button" className={`order-payment-option${paymentMethod==='UPI'?' selected':''}`} aria-pressed={paymentMethod==='UPI'} disabled={ordering||!data.upi_configured} onClick={()=>{setPaymentMethod('UPI');setCartError('')}}>
        <span className="order-payment-option-icon upi" aria-hidden="true">UPI</span>
        <span className="order-payment-option-copy"><b>Pay with UPI</b><small>{data.upi_configured?'Fast and convenient digital payment.':'UPI is not configured by the cafe.'}</small></span>
        <span className="order-payment-option-check" aria-hidden="true">{paymentMethod==='UPI'?'✓':'›'}</span>
       </button>
       <button type="button" className={`order-payment-option${paymentMethod==='CASH'?' selected':''}`} aria-pressed={paymentMethod==='CASH'} disabled={ordering||!data.cash_enabled} onClick={()=>{setPaymentMethod('CASH');setCartError('')}}>
        <span className="order-payment-option-icon cash" aria-hidden="true">₹</span>
        <span className="order-payment-option-copy"><b>Pay by Cash</b><small>{data.cash_enabled?'The cafe will confirm cash received.':'Cash payment is disabled.'}</small></span>
        <span className="order-payment-option-check" aria-hidden="true">{paymentMethod==='CASH'?'✓':'›'}</span>
       </button>
      </div>
      <div className="order-payment-approval-note"><span aria-hidden="true">i</span>Your order will be sent to the kitchen after cafe approval.</div>
     </section>:checkoutStep==='UPI'&&orderPayment?.status==='PENDING'?<section className="order-payment-upi">
      <div className="order-payment-session">
       <div><span>TABLE NO.</span><strong>{data.table.table_name}</strong></div>
       <div><span>AMOUNT</span><strong>{money(orderPayment.amount)}</strong></div>
      </div>
      <p className="order-payment-instruction">Pay the exact amount, then return here to enter your UTR. Cafe verification is required before your order reaches the kitchen.</p>
      <div className="order-payment-status-actions">
       <strong>UPI Payment Pending</strong>
       <button type="button" disabled={ordering} onClick={checkOrderPaymentStatus}>{ordering?'Checking…':'Check Payment Status'}</button>
       <button type="button" disabled={ordering||!data.cash_enabled} onClick={()=>cancelOrderPayment({switchTo:'CASH'})}>Switch to Cash Payment</button>
       <button type="button" disabled={ordering} onClick={()=>cancelOrderPayment()}>Cancel Payment Attempt</button>
      </div>
      {orderPayment.upi_qr?<div className="order-payment-qr-wrap"><img className="order-payment-qr" src={orderPayment.upi_qr} alt="Dynamic cafe UPI payment QR code"/></div>:<div className="order-payment-qr-unavailable">QR payment is unavailable. Use a UPI app if enabled by the cafe.</div>}
      {orderPayment.upi_link&&<a className="order-payment-app-link" href={orderPayment.upi_link} onClick={handleUpiAppLaunch}><span aria-hidden="true">▦</span>Open UPI App</a>}
      {upiLaunchMessage&&<p className="order-payment-launch-note" role="status">{upiLaunchMessage}</p>}
      {orderPayment.payee_name&&<p className="order-payment-payee">Pay to <strong>{orderPayment.payee_name}</strong></p>}
      {merchantUpiId&&<div className="order-payment-upi-id"><span><small>Merchant UPI ID</small><strong>{merchantUpiId}</strong></span><button type="button" onClick={copyMerchantUpi}>{upiCopied?'Copied':'Copy'}</button></div>}
      <form id="order-payment-form" onSubmit={submitOrderUpi}>
       <label htmlFor="order-upi-reference">UPI Transaction ID / UTR</label>
       <input id="order-upi-reference" type="text" inputMode="text" enterKeyHint="done" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={255} required value={upiReference} onChange={event=>setUpiReference(event.target.value)} placeholder="Enter the reference from your UPI app"/>
       <small className="order-payment-field-help">Enter the transaction reference shown in your UPI app (up to 255 characters).</small>
       <label htmlFor="order-payment-proof" className="order-payment-proof-label">Payment screenshot <span>Optional</span></label>
       <label className="order-payment-proof-upload" htmlFor="order-payment-proof">
        <span className="order-payment-proof-icon" aria-hidden="true">▧</span>
        <span><b>{proofFile?'Replace screenshot':'Choose screenshot'}</b><small>JPG, PNG or WebP · Max 5 MB</small></span>
        <span className="order-payment-proof-browse">Browse</span>
        <input ref={proofInput} id="order-payment-proof" type="file" accept="image/jpeg,image/png,image/webp" disabled={ordering} onChange={handleProofFileChange}/>
       </label>
       {proofFile&&<div className="order-payment-proof-preview">
        {proofPreviewUrl&&<img src={proofPreviewUrl} alt="Selected payment proof preview"/>}
        <span><b>{proofFile.name}</b><small>{(proofFile.size/1024/1024).toFixed(2)} MB</small></span>
        <button type="button" disabled={ordering} onClick={removeProofFile}>Remove</button>
       </div>}
       <div className="order-payment-proof-notice" role="note">Payment proof submission does not automatically confirm payment. Cafe verification is required.</div>
      </form>
     </section>:<section className="order-payment-waiting">
      {orderPayment?.status==='REJECTED'?<>
       <span className="order-payment-status rejected">Payment not approved</span>
       <h3>{orderPayment.rejection_reason||'Please check the payment details with the cafe.'}</h3>
       <p>No order was sent to the kitchen. You can retry payment for the items in your cart.</p>
       <button className="cart-place-button" type="button" onClick={()=>{setOrderPayment(null);clearOrderRequestId();setPaymentMethod('');setCheckoutStep('CART');setCartError('')}}>Retry payment</button>
      </>:<>
       <span className="order-payment-status pending"><i aria-hidden="true"/>{orderPayment?.status==='CASH_PENDING'?'Cash Payment Pending':orderPayment?.status==='PENDING'?'UPI Payment Pending':'Awaiting cafe verification'}</span>
       <h3>{orderPayment?.method==='CASH'?'Cash request submitted – Awaiting Cafe Confirmation':'Payment Submitted – Awaiting Cafe Verification'}</h3>
       <p>{orderPayment?.method==='CASH'?'Please pay cash at the cafe counter. The cafe will confirm receipt before your order is sent to the kitchen.':'Your payment proof has been received for review. Your order is not in the kitchen yet. This screen updates automatically.'}</p>
       <div className="order-payment-receipt">
        <div><span>Table</span><strong>{data.table.table_name}</strong></div>
        <div><span>Order reference</span><strong>{orderPayment?.order_number||`Payment #${orderPayment?.id||''}`}</strong></div>
        <div><span>Amount</span><strong>{money(orderPayment?.amount||subtotal)}</strong></div>
       </div>
       <div className="order-payment-status-actions">
        <button type="button" disabled={ordering} onClick={checkOrderPaymentStatus}>{ordering?'Checking…':'Check Payment Status'}</button>
        {orderPayment?.status==='CASH_PENDING'&&<button type="button" disabled={ordering||!data.upi_configured} onClick={()=>cancelOrderPayment({switchTo:'UPI'})}>Switch to UPI Payment</button>}
        {orderPayment?.status==='CASH_PENDING'&&<button type="button" disabled={ordering} onClick={()=>cancelOrderPayment()}>Cancel Payment Attempt</button>}
        {['SUBMITTED','VERIFYING'].includes(orderPayment?.status)&&<p role="status">Your payment was submitted and is waiting for the cafe to verify it. Please do not pay again.</p>}
       </div>
      </>}
     </section>}
    </div>
    <footer className={`cart-footer${checkoutStep==='CART'?' redesigned-cart-footer':''}`}>
     {checkoutStep==='CART'?<>
      <div className="cart-security-strip"><span><b aria-hidden="true">✓</b><span><strong>Secure & Safe Payment</strong><small>No extra order charges</small></span></span><i aria-hidden="true"/><span><b aria-hidden="true">◷</b><span><strong>Order updates</strong><small>Kitchen after cafe approval</small></span></span></div>
      <button type="button" className="cart-place-button redesigned-place-button" disabled={!itemCount||ordering||(!paymentPending&&!paymentMethod)} onClick={()=>{if(paymentPending)setCheckoutStep(orderPayment.method==='UPI'&&orderPayment.status==='PENDING'?'UPI':'WAITING');else startOrderPayment(paymentMethod)}}>{ordering?'Starting…':paymentPending?`Continue Payment • ${money(subtotal)}`:`Place Order • ${money(subtotal)}`}</button>
     </>:checkoutStep==='METHOD'?<>
      <button type="button" className="cart-continue-button" disabled={ordering} onClick={()=>setCheckoutStep('CART')}><span aria-hidden="true">←</span> Back to Cart</button>
      <button type="button" className="cart-place-button" disabled={!paymentMethod||ordering} onClick={()=>startOrderPayment(paymentMethod)}>{ordering?'Starting…':'Continue to Pay'} <span aria-hidden="true">→</span></button>
     </>:checkoutStep==='UPI'&&orderPayment?.status==='PENDING'?<>
      <button type="button" className="cart-continue-button" disabled={ordering} onClick={closeCart}>Close</button>
      <button type="submit" form="order-payment-form" className="cart-place-button" disabled={ordering||!upiReference.trim()}>{ordering?'Submitting…':'Submit Payment for Verification'}</button>
     </>:<button type="button" className="cart-continue-button cart-footer-close" disabled={ordering} onClick={closeCart}>Close</button>}
     {cartError&&<p className="cart-error" role="alert">{cartError}</p>}
    </footer>
   </section>
  </div>}
  {selectedProduct&&<div className="customer-product-modal" onMouseDown={event=>{if(event.target===event.currentTarget)setSelectedProduct(null)}}>
   <section className="customer-product-detail" role="dialog" aria-modal="true" aria-labelledby="customer-product-title">
    <button type="button" className="customer-product-detail-close" aria-label="Close product details" onClick={()=>setSelectedProduct(null)}>×</button>
    <div className="customer-product-detail-image"><CustomerProductImage item={selectedProduct} priority/></div>
    <div className="customer-product-detail-body">
     <span className="customer-product-detail-category">{selectedProduct.category||'Menu item'} · Available</span>
     <h2 id="customer-product-title">{selectedProduct.name}</h2>
     {selectedProduct.description&&<p>{selectedProduct.description}</p>}
     <strong className="customer-product-detail-price">{money(selectedProduct.price)}</strong>
     <div className="customer-product-detail-quantity" aria-label={`Quantity of ${selectedProduct.name}`}>
      <button type="button" aria-label="Decrease quantity" onClick={()=>setDetailQuantity(value=>Math.max(1,value-1))}>−</button><b>{detailQuantity}</b><button type="button" aria-label="Increase quantity" disabled={detailQuantity>=50} onClick={()=>setDetailQuantity(value=>Math.min(50,value+1))}>+</button>
     </div>
     <button type="button" className="customer-product-detail-add" onClick={addProductFromDetails}>＋ Add to Cart • {money(Number(selectedProduct.price)*detailQuantity)}</button>
    </div>
   </section>
  </div>}
  </>)}
 </main>
}
function DailyHistory(){
 const today=new Date(),todayValue=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
 const[date,setDate]=useState(todayValue),[report,setReport]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const money=value=>'₹'+Number(value||0).toLocaleString('en-IN',{maximumFractionDigits:2});
 useEffect(()=>{
  let cancelled=false;
  setLoading(true);setError('');setReport(null);
  api(`/reports/day?date=${encodeURIComponent(date)}`).then(value=>{if(!cancelled)setReport(value)}).catch(requestError=>{if(!cancelled)setError(requestError.message)}).finally(()=>{if(!cancelled)setLoading(false)});
  return()=>{cancelled=true};
 },[date]);
 const selectedDate=new Date(`${date}T00:00:00`).toLocaleDateString('en-IN',{weekday:'long',day:'2-digit',month:'long',year:'numeric'});
 const statusLabel={NEW:'Order Placed',ACCEPTED:'Accepted',PREPARING:'Preparing',READY:'Ready',SERVED:'Served',CANCELLED:'Cancelled'};
 const sessionLabel={ACTIVE:'Session active',PAYMENT_REQUESTED:'Bill requested',CLOSED:'Session closed'};
 const sessionMap=new Map();
 for(const order of report?.orders||[]){
  let session=sessionMap.get(order.session_id);
  if(!session){session={id:order.session_id,table_name:order.table_name,session_status:order.session_status,payment_status:order.payment_status,payment_method:order.payment_method,subtotal:order.subtotal,tax_amount:order.tax_amount,discount:order.discount,grand_total:order.grand_total,paid_amount:order.paid_amount,orders:[]};sessionMap.set(order.session_id,session)}
  session.orders.push(order);
 }
 const sessions=[...sessionMap.values()];
 return <div className="daily-history-page">
  <div className="daily-history-heading"><div><h1>Daily Order History</h1><p>All orders, items and billing details for the selected date.</p></div><label className="daily-history-date"><span aria-hidden="true">▣</span><input aria-label="Select order history date" type="date" value={date} max={todayValue} onChange={event=>setDate(event.target.value)}/></label></div>
  <div className="daily-history-selected"><span>Orders by order date · revenue by payment date</span><strong>{selectedDate}</strong></div>
  {error&&<div className="error daily-history-error">Daily order details could not be loaded: {error}</div>}
  <div className="daily-history-stats"><article><span>▤</span><div><small>Total Orders</small><strong>{report?.summary.total_orders??'—'}</strong></div></article><article><span>◉</span><div><small>Items Sold</small><strong>{report?.summary.items_sold??'—'}</strong></div></article><article><span>₹</span><div><small>Collected Revenue</small><strong>{report?money(report.summary.revenue):'—'}</strong></div></article><article><span>✓</span><div><small>Paid Bills</small><strong>{report?.summary.paid_bills??'—'}</strong></div></article></div>
  <section className="daily-history-orders"><div className="daily-history-orders-heading"><div><h2>Order details</h2><p>{report?`${report.orders.length} orders on ${selectedDate}`:'Loading selected-day orders…'}</p></div><span className="daily-history-live">Saved order history</span></div>
   {loading?<p className="daily-history-empty">Loading order details…</p>:sessions.length?sessions.map(session=><article className="daily-history-order" key={session.id}>
    <header><div><b>{session.table_name}</b><span>{session.orders.length} orders · {sessionLabel[session.session_status]||session.session_status}</span></div><span className={`daily-history-payment ${session.payment_status.toLowerCase()}`}>{session.payment_status==='PAID'?`Paid · ${session.payment_method||'Payment recorded'}`:'Payment pending'}</span></header>
    <div className="daily-history-session-orders">{session.orders.map(order=><section className="daily-history-session-order" key={order.id}>
     <div className="daily-history-session-order-heading"><div><b>Slip No. {String(order.slip_no).padStart(2,'0')}</b><span>{new Date(order.created_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})} · {order.item_count} {order.item_count===1?'item':'items'}</span></div><span className={`daily-history-status ${order.status.toLowerCase()}`}>{statusLabel[order.status]||order.status}</span><strong>{money(order.order_total)}</strong></div>
     <ul>{order.items.map((item,index)=><li key={`${order.id}-${index}`}><span>{item.quantity} × {item.item_name}</span><b>{money(item.line_total)}</b></li>)}</ul>
    </section>)}</div>
    <footer><span>Subtotal <b>{money(session.subtotal)}</b></span><span>Tax <b>{money(session.tax_amount)}</b></span><span>Discount <b>{money(session.discount)}</b></span><strong>Session total <b>{money(session.grand_total)}</b></strong>{session.payment_status==='PAID'&&<span>Paid <b>{money(session.paid_amount)}</b></span>}</footer>
   </article>):<div className="daily-history-empty">{error?'Could not load orders for this date.':'No orders were placed on this date.'}</div>}
  </section>
 </div>
}

function CafeHomepage({section='home'}){const sections={menu:'menu',about:'about',contact:'contact',offers:'menu'},titles={home:'The Elevene 11 Cafe | Order Online',menu:'Menu | The Elevene 11 Cafe',about:'About Us | The Elevene 11 Cafe',contact:'Contact | The Elevene 11 Cafe',offers:'Offers | The Elevene 11 Cafe'};useEffect(()=>{const previousTitle=document.title;document.title=titles[section]||titles.home;return()=>{document.title=previousTitle}},[section]);const anchor=sections[section];const source=anchor?`/homepage/index.html#${anchor}`:'/homepage/index.html';return <iframe className="homepage-frame" title="The Eleven 11 Cafe homepage" src={source} allow="autoplay; fullscreen"/>}
function App(){const auth=useAuth();return <BrowserRouter><Routes><Route path="/" element={<CafeHomepage/>}/><Route path="/order" element={<CafeHomepage section="menu"/>}/><Route path="/about" element={<CafeHomepage section="about"/>}/><Route path="/contact" element={<CafeHomepage section="contact"/>}/><Route path="/offers" element={<CafeHomepage section="offers"/>}/><Route path="/login" element={<Login auth={auth}/>}/><Route path="/customer/:token/orders/:orderId" element={<Customer/>}/><Route path="/customer/:token" element={<Customer/>}/><Route path="*" element={<Protected auth={auth}><Shell auth={auth}><Routes><Route path="/dashboard" element={<Dashboard auth={auth}/>}/><Route path="/tables" element={<TablesManagement api={api} role={auth.user?.role}/>}/><Route path="/menu" element={<MenuAdmin/>}/><Route path="/menu/import" element={<React.Suspense fallback={<p>Loading importer…</p>}><MenuImporter api={api} role={auth.user?.role}/></React.Suspense>}/><Route path="/orders" element={<Orders/>}/><Route path="/order-history" element={<Navigate to="/analytics" replace/>}/><Route path="/daily-reports" element={<Navigate to="/analytics" replace/>}/><Route path="/analytics" element={<OrderAnalytics api={api}/>}/><Route path="/billing" element={<BillingSessions api={api} role={auth.user?.role}/>}/><Route path="/session-history" element={<BillingSessions api={api} role={auth.user?.role} initialView="history"/>}/><Route path="/customers" element={<CustomerManagement api={api}/>}/><Route path="/history" element={<DailyHistory/>}/><Route path="/security" element={<Security api={api} auth={auth}/>}/><Route path="/settings" element={auth.user?.role==='ADMIN'?<PaymentSettings api={api}/>:<Navigate to="/dashboard"/>}/><Route path="/users" element={auth.user?.role==='ADMIN'?<Users/>:<Navigate to="/dashboard"/>}/><Route path="*" element={<Navigate to="/dashboard"/>}/></Routes></Shell></Protected>}/></Routes></BrowserRouter>}
createRoot(document.getElementById('root')).render(<DashboardErrorBoundary><App/></DashboardErrorBoundary>);
