window.__PWA = true;

/* ================= Hằng số & tiện ích ================= */
const CATS = [
  {k:'an',      n:'Ăn uống',  e:'🍜'},
  {k:'dilai',   n:'Đi lại',   e:'🛵'},
  {k:'hoadon',  n:'Hoá đơn',  e:'🧾'},
  {k:'muasam',  n:'Mua sắm',  e:'🛍️'},
  {k:'giaitri', n:'Giải trí', e:'🎮'},
  {k:'suckhoe', n:'Sức khoẻ', e:'💊'},
  {k:'giadinh', n:'Gia đình', e:'🏠'},
  {k:'khac',    n:'Khác',     e:'📦'},
];
const CAT = Object.fromEntries(CATS.map(c=>[c.k,c]));
const PRIO = {1:'Cao',2:'TB',3:'Thấp'};
const $ = id => document.getElementById(id);
const fmt = n => (Math.round(n)||0).toLocaleString('vi-VN');
const fmtD = n => fmt(n) + ' đ';
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,7);
// Bảo mật: id/ngày từ file khôi phục chỉ nhận ký tự an toàn (chống chèn HTML/JS)
const safeId = v => { const t = String(v??'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,40); return t || uid(); };
const safeDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : '';
const safeText = (v,n=80) => String(v??'').slice(0,n);
const pad = n => String(n).padStart(2,'0');

function parseMoney(str){
  let s = String(str||'').trim().toLowerCase().replace(/\s|đ|vnd/g,'');
  if(!s) return 0;
  let mult = 1;
  if(/(tr|m)$/.test(s)){ mult = 1e6; s = s.replace(/(tr|m)$/,''); }
  else if(/k$/.test(s)){ mult = 1e3; s = s.slice(0,-1); }
  let num;
  if(mult>1) num = parseFloat(s.replace(',','.'));
  else num = parseInt(s.replace(/[^\d]/g,''),10);
  const v = Math.round((num||0)*mult);
  return v>0 ? v : 0;
}
// Tự thêm dấu chấm phân cách khi gõ số
function bindMoney(el){
  el.addEventListener('input',()=>{
    if(/^[\d.]*$/.test(el.value)){
      const d = el.value.replace(/\./g,'');
      el.value = d ? fmt(parseInt(d,10)) : '';
    }
  });
  el.addEventListener('blur',()=>{ const v=parseMoney(el.value); el.value = v? fmt(v):''; });
}

const today = new Date();
const todayStr = `${today.getFullYear()}-${pad(today.getMonth()+1)}-${pad(today.getDate())}`;
const curMonthKey = todayStr.slice(0,7);
function shiftMonth(key,delta){
  let [y,m] = key.split('-').map(Number); m += delta;
  while(m>12){m-=12;y++} while(m<1){m+=12;y--}
  return `${y}-${pad(m)}`;
}
function daysIn(key){ const [y,m]=key.split('-').map(Number); return new Date(y,m,0).getDate(); }
function monthLabel(key){ const [y,m]=key.split('-'); return `Tháng ${+m}/${y}`; }
function dayLabel(d){
  const dt = new Date(d+'T00:00:00');
  const wd = ['CN','T2','T3','T4','T5','T6','T7'][dt.getDay()];
  return `${wd}, ${pad(dt.getDate())}/${pad(dt.getMonth()+1)}` + (d===todayStr?' · Hôm nay':'');
}

/* ================= State ================= */
let month = curMonthKey;   // mặc định: tháng hiện tại
let state = blank();
let exists = false;
let selCat = 'an';
let filterCat = '';

function blank(){
  return {v:1, salary:0, other:0, saveGoal:0, budgets:{}, items:[], expenses:[], fixed:[], fixedSkip:[]};
}
function normalize(d){
  const s = blank();
  if(!d || typeof d!=='object') return s;
  s.salary = +d.salary||0; s.other = +d.other||0; s.saveGoal = +d.saveGoal||0;
  s.budgets = {}; if(d.budgets && typeof d.budgets==='object') CATS.forEach(c=>{ const v=+d.budgets[c.k]; if(v>0) s.budgets[c.k]=v; });
  s.items = Array.isArray(d.items) ? d.items.filter(x=>x&&x.id).map(x=>({id:safeId(x.id),name:safeText(x.name),price:+x.price||0,prio:[1,2,3].includes(+x.prio)?+x.prio:2,bought:!!x.bought,cat:Object.prototype.hasOwnProperty.call(CAT,x.cat)?x.cat:'khac'})) : [];
  s.expenses = Array.isArray(d.expenses) ? d.expenses.filter(x=>x&&x.id&&safeDate(x.date)).map(x=>({id:safeId(x.id),date:safeDate(x.date),cat:Object.prototype.hasOwnProperty.call(CAT,x.cat)?x.cat:'khac',amt:Math.max(0,+x.amt||0),note:safeText(x.note)})) : [];
  s.fixed = Array.isArray(d.fixed) ? d.fixed.filter(x=>x&&x.id).map(x=>({id:safeId(x.id),tplId:x.tplId?safeId(x.tplId):'',name:safeText(x.name),amount:+x.amount||0,due:+x.due||0,paid:!!x.paid,custom:!!x.custom})) : [];
  s.fixedSkip = Array.isArray(d.fixedSkip) ? d.fixedSkip.map(safeId) : [];
  return s;
}
function isEmpty(s){
  return !s.salary && !s.other && !s.saveGoal && !s.items.length && !s.expenses.length && !Object.values(s.budgets).some(v=>+v>0);
}

/* ================= Lưu trữ: DB (claude) hoặc localStorage ================= */
const store = {
  mode:'none', db:null, uid:null,
  sb:null, sbUid:null, syncFail:false,   // Supabase (chỉ bản PWA có đăng nhập)
  remote(){ return !!(this.sb && this.sbUid); },
  async pushOne(key, data){
    try{
      const { error } = await this.sb.from('dai_gia_docs').upsert({ user_id:this.sbUid, key, data, updated_at: data.updatedAt||new Date().toISOString() }, { onConflict:'user_id,key' });
      if(error) throw error;
      this.syncFail = false;
    }catch(e){ this.syncFail = true; this.lastErr = (e && e.message) || String(e); }
  },
  lastErr:'',
  lsKey(k){ return k==='fixed-tpl' ? 'spendplan:fixed-tpl' : 'spendplan:'+k.slice(2); },
  // Hai chiều: bản nào mới hơn (updatedAt) thì thắng; server chưa có thì đẩy lên
  async syncAll(){
    const { data, error } = await this.sb.from('dai_gia_docs').select('key,data').eq('user_id', this.sbUid);
    if(error) throw error;
    const remote = {}; (data||[]).forEach(r=>{ remote[r.key]=r.data; });
    for(const r of (data||[])){
      const ls = this.lsKey(r.key); let local=null;
      try{ local = JSON.parse(localStorage.getItem(ls)||'null'); }catch(e){}
      if(r.data && (!local || (r.data.updatedAt||'') > (local.updatedAt||''))) localStorage.setItem(ls, JSON.stringify(r.data));
    }
    const keys = Object.keys(this.readLocalAll()).map(m=>'m-'+m);
    if(localStorage.getItem('spendplan:fixed-tpl')) keys.push('fixed-tpl');
    const up = [];
    for(const k of keys){
      let local=null; try{ local = JSON.parse(localStorage.getItem(this.lsKey(k))||'null'); }catch(e){}
      if(!local) continue;
      const rem = remote[k];
      if(!rem || (local.updatedAt||'') > (rem.updatedAt||'')) up.push({ user_id:this.sbUid, key:k, data:local, updated_at: local.updatedAt||new Date().toISOString() });
    }
    if(up.length){ const { error:e2 } = await this.sb.from('dai_gia_docs').upsert(up, { onConflict:'user_id,key' }); if(e2) throw e2; }
    this.syncFail = false;
    if(this._allCb) this._allCb();
  },
  ref(m){ return this.db.collection('data/users/'+this.uid).doc('m-'+m); },
  async get(m){
    if(this.mode==='db'){ const s = await this.ref(m).get(); return s.exists ? s.data() : null; }
    try{ const raw = localStorage.getItem('spendplan:'+m); return raw?JSON.parse(raw):null; }catch(e){ return null; }
  },
  async save(m,data){
    if(this.mode==='db') return this.ref(m).set(data);
    try{ localStorage.setItem('spendplan:'+m, JSON.stringify(data)); }catch(e){ throw {code:'local_fail'}; }
    if(this._allCb) this._allCb();
    if(this.remote()) await this.pushOne('m-'+m, data);
  },
  subscribe(m, onData, onErr){
    if(this.mode==='db') return this.ref(m).onSnapshot(s=>onData(s.exists?s.data():null, s.metadata), onErr);
    this.get(m).then(d=>onData(d,{fromCache:false,hasPendingWrites:false}));
    return ()=>{};
  },
  // tất cả các tháng (để tính dư chuyển sang)
  _allCb:null,
  readLocalAll(){
    const out = {};
    try{ for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); const mm=/^spendplan:(\d{4}-\d{2})$/.exec(k||'');
      if(mm){ try{ out[mm[1]] = JSON.parse(localStorage.getItem(k)); }catch(e){} } } }catch(e){}
    return out;
  },
  subscribeAll(onData){
    if(this.mode==='db') return this.db.collection('data/users/'+this.uid).onSnapshot(qs=>{
      const out = {};
      qs.docs.forEach(d=>{ const mm=/^m-(\d{4}-\d{2})$/.exec(d.id); if(mm && d.exists) out[mm[1]] = d.data(); });
      onData(out);
    }, ()=>{});
    this._allCb = ()=>onData(this.readLocalAll());
    setTimeout(this._allCb,0);
    return ()=>{ this._allCb=null; };
  },
  // danh sách mẫu chi cố định – 1 doc dùng chung cho mọi tháng
  tplRef(){ return this.db.collection('data/users/'+this.uid).doc('fixed-tpl'); },
  async saveTpl(data){
    if(this.mode==='db') return this.tplRef().set(data);
    try{ localStorage.setItem('spendplan:fixed-tpl', JSON.stringify(data)); }catch(e){ throw {code:'local_fail'}; }
    if(this.remote()) await this.pushOne('fixed-tpl', data);
  },
  subscribeTpl(onData, onErr){
    if(this.mode==='db') return this.tplRef().onSnapshot(s=>onData(s.exists?s.data():null, s.metadata), onErr);
    let d=null; try{ const raw=localStorage.getItem('spendplan:fixed-tpl'); d=raw?JSON.parse(raw):null; }catch(e){}
    setTimeout(()=>onData(d,{fromCache:false,hasPendingWrites:false}),0);
    return ()=>{};
  }
};

/* ================= Đăng nhập & đồng bộ đám mây (chỉ bản PWA) ================= */
function storeStatusTxt(){
  if(store.mode==='db') return 'Đã lưu';
  if(store.remote()) return store.syncFail ? 'Đã lưu trên máy, chờ đồng bộ' : 'Đã lưu & đồng bộ';
  return 'Đã lưu trên máy này';
}
function askLogin(){
  return new Promise(resolve=>{
    const box=$('loginLock'), em=$('loginEmail'), pw=$('loginPass'), msg=$('loginMsg'), inBtn=$('loginIn'), upBtn=$('loginUp');
    box.classList.add('show');
    const go = async (fn)=>{
      const email = em.value.trim(), password = pw.value;
      if(!/^\S+@\S+\.\S+$/.test(email)){ msg.textContent='Email chưa đúng'; return; }
      if(password.length < 6){ msg.textContent='Mật khẩu tối thiểu 6 ký tự'; return; }
      inBtn.disabled = upBtn.disabled = true; msg.textContent='Đang xử lý…';
      const { data, error } = await fn({ email, password });
      inBtn.disabled = upBtn.disabled = false;
      if(error){ msg.textContent = /invalid login/i.test(error.message) ? 'Sai email hoặc mật khẩu' : 'Lỗi: ' + error.message; return; }
      if(!data || !data.session){ msg.textContent='Đã tạo tài khoản. Bấm Đăng nhập.'; return; }
      pw.value=''; box.classList.remove('show'); resolve(data.session);
    };
    inBtn.onclick = ()=>go(c=>store.sb.auth.signInWithPassword(c));
    upBtn.onclick = ()=>go(c=>store.sb.auth.signUp(c));
  });
}
function setupSyncCard(){
  const on = store.remote();
  $('syncSet').hidden = !on;
  $('syncState').textContent = on ? (store.syncFail ? 'Chưa đồng bộ được' : 'Đang bật') : '';
}
async function sbBoot(){
  const c = window.DG_CONFIG;
  store.sb = window.supabase.createClient(c.url, c.anonKey, { auth:{ persistSession:true, autoRefreshToken:true, storageKey:'dai-gia-auth' } });
  let { data:{ session } } = await store.sb.auth.getSession();
  if(!session) session = await askLogin();
  store.sbUid = session.user.id;
  try{ await store.syncAll(); }catch(e){ store.syncFail = true; store.lastErr = (e && e.message) || String(e); setStatus('Chưa đồng bộ được, đang dùng dữ liệu trên máy','err'); }
  const resync = ()=>{ if(store.remote() && !document.hidden) store.syncAll().then(()=>{ if(!dirty && !saving) openMonth(month); }).catch(()=>{ store.syncFail=true; }); };
  addEventListener('online', resync);
  document.addEventListener('visibilitychange', resync);
  setupSyncCard();
}
$('syncNow').addEventListener('click', async ()=>{
  try{ await store.syncAll(); await openMonth(month); toast('Đã đồng bộ'); }
  catch(e){ store.syncFail = true; store.lastErr = (e && e.message) || String(e); toast('Chưa đồng bộ được: ' + store.lastErr); }
  setupSyncCard();
});
$('syncOut').addEventListener('click', async ()=>{
  if(!confirm('Đăng xuất sẽ xoá dữ liệu trên máy này. Dữ liệu vẫn còn trên đám mây và đăng nhập lại là có. Tiếp tục?')) return;
  try{ await store.sb.auth.signOut(); }catch(e){}
  Object.keys(localStorage).filter(k=>k.startsWith('spendplan:')).forEach(k=>localStorage.removeItem(k));
  location.reload();
});

/* ================= Chi cố định: mẫu + clone theo tháng ================= */
let tpl = [];               // [{id,name,amount,due,start,end}]
let tplLoaded = false, monthLoaded = false, tplSaving = false;
function normTpl(d){
  const arr = d && Array.isArray(d.items) ? d.items : [];
  return arr.filter(x=>x&&x.id).map(x=>({id:safeId(x.id),name:safeText(x.name),amount:+x.amount||0,due:+x.due||0,
    start:/^\d{4}-\d{2}$/.test(x.start)?x.start:curMonthKey, end:/^\d{4}-\d{2}$/.test(x.end)?x.end:''}));
}
function tplApplies(t,m){ return t.start<=m && (!t.end || t.end>=m); }
// Đồng bộ khoản cố định của tháng đang mở với danh sách mẫu
function syncFixed(){
  if(!tplLoaded || !monthLoaded || readOnly) return;
  const m = month, editable = m >= curMonthKey;   // tháng đã qua: chỉ bổ sung, không sửa/xoá
  const apply = tpl.filter(t=>tplApplies(t,m));
  const ids = new Set(apply.map(t=>t.id));
  let ch = false;
  if(editable){
    const before = state.fixed.length;
    state.fixed = state.fixed.filter(f=> !f.tplId || ids.has(f.tplId) || f.paid);
    if(state.fixed.length!==before) ch = true;
  }
  apply.forEach(t=>{
    if(state.fixedSkip.includes(t.id)) return;
    const f = state.fixed.find(x=>x.tplId===t.id);
    if(!f){ state.fixed.push({id:uid(),tplId:t.id,name:t.name,amount:t.amount,due:t.due,paid:false,custom:false}); ch = true; }
    else if(editable && !f.paid && !f.custom && (f.name!==t.name || f.amount!==t.amount || f.due!==t.due)){
      Object.assign(f,{name:t.name,amount:t.amount,due:t.due}); ch = true;
    }
  });
  if(ch) changed();
}
async function saveTpl(){
  if(readOnly){ toast('Bạn không có quyền lưu dữ liệu ở trang này'); return; }
  tplSaving = true; setStatus('Đang lưu…','busy');
  try{ await store.saveTpl({items:tpl, updatedAt:new Date().toISOString()}); setStatus(storeStatusTxt(), store.mode==='db' || (store.remote() && !store.syncFail) ? 'ok' : 'busy'); }
  catch(e){ setStatus(e&&e.code==='invalid_argument'?'Chỉ xem – không lưu được':'Lỗi lưu danh sách mẫu','err'); }
  finally{ tplSaving = false; }
}
function startTpl(){
  store.subscribeTpl((data,meta)=>{
    if(meta.hasPendingWrites || tplSaving) return;
    tpl = normTpl(data); tplLoaded = true;
    renderAll(); syncFixed();
  }, ()=>{ tplLoaded = true; });
}

let unsub = null, loadTimer = null;
let dirty = false, saving = false, saveTimer = null, readOnly = false;

function setStatus(txt, kind){
  $('statusTxt').textContent = txt;
  $('dot').className = 'dot ' + (kind||'');
}
function toast(msg){
  const t=$('toast'); t.textContent=msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t=setTimeout(()=>t.classList.remove('show'),2200);
}

function changed(){
  if(readOnly){ toast('Bạn không có quyền lưu dữ liệu ở trang này'); return; }
  dirty = true; exists = true;
  renderAll();
  setStatus('Đang lưu…','busy');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 600);
}
async function flush(retried){
  clearTimeout(saveTimer);
  if(!dirty) return;
  if(saving){ saveTimer = setTimeout(flush, 300); return; }
  saving = true;
  const m = month;
  const data = JSON.parse(JSON.stringify({...state, updatedAt:new Date().toISOString()}));
  dirty = false;
  try{
    await store.save(m, data);
    setStatus(storeStatusTxt(), store.mode==='db' || (store.remote() && !store.syncFail) ? 'ok' : 'busy');
  }catch(e){
    const code = e && e.code;
    if(code==='unavailable' && !retried){
      saving=false; dirty=true;
      setTimeout(()=>flush(true), 800+Math.random()*700); return;
    }
    dirty = true;
    if(code==='invalid_argument'){ readOnly = true; dirty=false; setStatus('Chỉ xem – không lưu được','err'); }
    else if(code==='quota_exceeded'){ setStatus('Hết dung lượng lưu','err'); toast('Dung lượng lưu đã đầy'); }
    else setStatus('Lỗi lưu, thử lại sau','err');
  }finally{ saving = false; }
  if(dirty && !readOnly) saveTimer = setTimeout(flush, 1500);
}

async function openMonth(m){
  if(typeof closeSheet==='function') closeSheet();
  if(dirty) await flush();
  if(unsub){ unsub(); unsub=null; }
  month = m; state = blank(); exists = false; monthLoaded = false;
  $('monthLbl').textContent = monthLabel(m);
  setupDateInput();
  renderAll();
  document.body.classList.add('locked');
  setStatus('Đang tải…','busy');
  clearTimeout(loadTimer);
  let got = false;
  loadTimer = setTimeout(()=>{ if(!got){ setStatus('Chưa kết nối được dữ liệu','err'); } }, 10000);
  unsub = store.subscribe(m, (data, meta)=>{
    if(m!==month) return;
    got = true;
    document.body.classList.remove('locked');
    if(!meta.fromCache) clearTimeout(loadTimer);
    if(meta.hasPendingWrites || dirty || saving) return;
    state = normalize(data); exists = !!data; monthLoaded = true;
    renderAll();
    syncFixed();
    if(!readOnly) setStatus(store.mode==='db' ? (meta.fromCache?'Dữ liệu tạm (đang đồng bộ)':'Đã đồng bộ') : (window.__PWA?'Đã lưu trên máy':'Chỉ lưu trên máy này'), store.mode==='db'&&!meta.fromCache?'ok':'busy');
  }, err=>{
    clearTimeout(loadTimer);
    document.body.classList.remove('locked');
    setStatus(err && err.code==='revoked' ? 'Mất quyền truy cập' : 'Mất kết nối dữ liệu','err');
  });
}

/* ================= Kết toán: dư cộng dồn sang tháng sau ================= */
let allMonths = {}, allLoaded = false;
// Thu – chi thực tế của 1 tháng (chưa gồm dư tháng trước)
function netOf(s){
  const exp = s.expenses.reduce((a,x)=>a+x.amt,0);
  const bought = s.items.filter(x=>x.bought).reduce((a,x)=>a+x.price,0);
  const fixedPaid = s.fixed.filter(x=>x.paid).reduce((a,x)=>a+x.amount,0);
  return s.salary + s.other - exp - bought - fixedPaid;
}
// Dư đầu kỳ tháng m = tổng (thu − chi) của mọi tháng trước m
function carryInfo(m){
  let sum = 0, months = [];
  Object.keys(allMonths).sort().forEach(k=>{
    if(k<m){ const s = normalize(allMonths[k]); const n = netOf(s); if(n!==0 || !isEmpty(s)){ sum += n; months.push(k); } }
  });
  const prev = shiftMonth(m,-1);
  return {carry:sum, from: months.length? months[months.length-1] : null, provisional: prev >= curMonthKey};
}

/* ================= Tính toán ================= */
function calc(){
  const s = state;
  const baseIncome = s.salary + s.other;
  const ci = carryInfo(month);
  const carry = ci.carry;
  const income = baseIncome + carry;          // tổng có = thu nhập tháng + dư tháng trước
  const budgetTotal = CATS.reduce((a,c)=>a+(+s.budgets[c.k]||0),0);
  const itemsTotal = s.items.reduce((a,x)=>a+x.price,0);
  const itemsBought = s.items.filter(x=>x.bought).reduce((a,x)=>a+x.price,0);
  const expTotal = s.expenses.reduce((a,x)=>a+x.amt,0);
  const spentByCat = {}; CATS.forEach(c=>spentByCat[c.k]=0);
  s.expenses.forEach(x=>spentByCat[x.cat]=(spentByCat[x.cat]||0)+x.amt);
  s.items.forEach(x=>{ const k = CAT[x.cat] ? x.cat : 'khac'; spentByCat[k]=(spentByCat[k]||0)+x.price; });   // đồ cần mua (đã mua + chưa mua) tính vào NS theo loại
  const usedTotal = expTotal + itemsTotal;
  const paidByCat = {}; CATS.forEach(c=>paidByCat[c.k]=0);
  s.expenses.forEach(x=>paidByCat[x.cat]=(paidByCat[x.cat]||0)+x.amt);
  s.items.filter(x=>x.bought).forEach(x=>{ const k = CAT[x.cat] ? x.cat : 'khac'; paidByCat[k]+=x.price; });
  const fixedTotal = s.fixed.reduce((a,x)=>a+x.amount,0);
  const fixedPaid = s.fixed.filter(x=>x.paid).reduce((a,x)=>a+x.amount,0);
  const planned = budgetTotal + s.saveGoal + fixedTotal;   // đồ cần mua đã nằm trong ngân sách theo loại
  const planLeft = income - planned;
  const estLeft = income - (expTotal + itemsTotal + fixedTotal);   // còn lại dự tính: trừ cả đồ chưa mua và chi cố định chưa trả
  const spent = expTotal + itemsBought + fixedPaid;
  const realLeft = income - spent;
  // số ngày còn lại để tính "có thể tiêu/ngày"
  let daysLeft;
  if(month===curMonthKey) daysLeft = daysIn(month) - today.getDate() + 1;
  else if(month>curMonthKey) daysLeft = daysIn(month);
  else daysLeft = 0;
  const todaySpent = s.expenses.filter(x=>x.date===todayStr).reduce((a,x)=>a+x.amt,0);
  // Chi trong mục đã đặt NS / chi ở mục chưa đặt NS (trừ thẳng vào tổng NS)
  let inBudgetSpent = 0, outBudgetSpent = 0;
  CATS.forEach(k=>{ if(+s.budgets[k.k]>0) inBudgetSpent += spentByCat[k.k]||0; else outBudgetSpent += spentByCat[k.k]||0; });
  const budgetLeft = budgetTotal - usedTotal;              // = Tổng NS − (chi + đồ cần mua)
  const perDay = (daysLeft>0 && budgetTotal>0) ? budgetLeft/daysLeft : null;
  return {baseIncome,carry,carryFrom:ci.from,carryProvisional:ci.provisional,fixedTotal,fixedPaid,income,budgetTotal,itemsTotal,itemsBought,expTotal,usedTotal,spentByCat,paidByCat,planned,planLeft,estLeft,spent,realLeft,daysLeft,todaySpent,inBudgetSpent,outBudgetSpent,budgetLeft,perDay};
}

/* ================= Render ================= */
function setVal(el,v){ if(document.activeElement!==el) el.value = v? fmt(v):''; }

function renderOverview(c){
  $('heroLeft').textContent = fmtD(c.realLeft);
  $('heroEst').textContent = fmtD(c.estLeft); $('heroEst').className = c.estLeft<0?'neg':'';
  $('heroIncome').textContent = fmt(c.income);
  $('heroSpent').textContent = fmt(c.spent);
  const pct = c.income>0 ? Math.round(c.spent/c.income*100) : (c.spent>0?100:0);
  $('heroPct').textContent = pct+'%';
  $('heroBar').style.width = Math.min(100,pct)+'%';

  setVal($('inSalary'), state.salary);
  setVal($('inOther'), state.other);
  setVal($('inSave'), state.saveGoal);

  $('copyCard').style.display = (!exists || isEmpty(state)) && !readOnly ? '' : 'none';

  let alert = '';
  if(c.baseIncome===0 && c.carry===0) alert = `<div class="alert warn">Nhập lương để bắt đầu lập kế hoạch.</div>`;
  else if(c.income<=0) alert = `<div class="alert bad">⚠️ Tổng có đang âm do tháng trước chi vượt <b>${fmtD(-c.carry)}</b>.</div>`;
  else if(c.planLeft<0) alert = `<div class="alert bad">⚠️ Kế hoạch vượt thu nhập <b>${fmtD(-c.planLeft)}</b>. Giảm bớt ngân sách hoặc chi cố định.</div>`;
  else alert = `<div class="alert ok">✅ Kế hoạch hợp lệ, dư <b>${fmtD(c.planLeft)}</b> (${Math.round(c.planLeft/c.income*100)}% tổng có).</div>`;
  $('planBox').innerHTML = `
    <div class="line"><span>Lương + thu nhập khác</span><span>${fmtD(c.baseIncome)}</span></div>
    <div class="line"><span>${c.carry<0?'−':'+'} Dư tháng trước chuyển sang</span><span class="${c.carry<0?'neg':''}">${fmtD(Math.abs(c.carry))}</span></div>
    <div class="line"><span><b>Tổng có</b></span><b>${fmtD(c.income)}</b></div>
    <div class="line"><span>− Ngân sách <span class="mut">(gồm ${state.items.length} món cần mua)</span></span><span>${fmtD(c.budgetTotal)}</span></div>
    <div class="line"><span>− Chi cố định <span class="mut">(${state.fixed.length} khoản)</span></span><span>${fmtD(c.fixedTotal)}</span></div>
    <div class="line"><span>− Tiết kiệm</span><span>${fmtD(state.saveGoal)}</span></div>
    <div class="line total"><span>= Dư kế hoạch</span><span class="${c.planLeft<0?'neg':'pos'}">${fmtD(c.planLeft)}</span></div>
    ${alert}`;

  // kết toán
  const pm = shiftMonth(month,-1);
  const st = c.carryProvisional ? '<span class="tag warn">tạm tính</span>' : '<span class="tag">đã kết toán</span>';
  const closed = month < curMonthKey;
  $('settleBox').innerHTML = `
    <div class="line"><span>Dư đầu kỳ <span class="mut">(từ ${monthLabel(pm).toLowerCase()})</span>${c.carryFrom?st:''}</span><span class="${c.carry<0?'neg':''}">${fmtD(c.carry)}</span></div>
    <div class="line"><span>+ Lương + thu nhập khác</span><span>${fmtD(c.baseIncome)}</span></div>
    <div class="line"><span>− Chi hàng ngày</span><span>${fmtD(c.expTotal)}</span></div>
    <div class="line"><span>− Đồ đã mua</span><span>${fmtD(c.itemsBought)}</span></div>
    <div class="line"><span>− Chi cố định đã trả</span><span>${fmtD(c.fixedPaid)}</span></div>
    <div class="line total"><span>= Dư cuối kỳ → ${monthLabel(shiftMonth(month,1)).toLowerCase()}</span><span class="${c.realLeft<0?'neg':'pos'}">${fmtD(c.realLeft)}</span></div>
    <div class="hint">${closed?'Tháng đã kết thúc – số dư cuối kỳ đã chuyển sang tháng sau.':'Tháng chưa kết thúc – số dư cuối kỳ đang tạm tính, sẽ tự cập nhật khi ghi thêm chi.'}${c.fixedTotal>c.fixedPaid?` Còn <b>${fmtD(c.fixedTotal-c.fixedPaid)}</b> chi cố định chưa tick đã trả.`:''}</div>`;

  // ngân sách danh mục – khung dựng 1 lần, mỗi lần render chỉ cập nhật số (không phá ô đang gõ)
  buildCatBudgets();
  CATS.forEach(cat=>{
    const b = +state.budgets[cat.k]||0, sp = c.spentByCat[cat.k]||0;
    const p = b>0 ? sp/b*100 : (sp>0?100:0);
    const sub = $('cbSub-'+cat.k);
    if(b>0){ sub.textContent = `Đã chi ${fmt(sp)} / ${fmt(b)} · ${Math.round(p)}%`; sub.classList.toggle('out', sp>b); }
    else if(sp>0){ sub.textContent = `${fmt(sp)}/0`; sub.classList.add('out'); }
    else { sub.textContent = '0/0'; sub.classList.remove('out'); }
    const bar = $('cbBar-'+cat.k);
    bar.className = p>100?'bad':(p>80?'warn':'');
    bar.style.width = Math.min(100,p)+'%';
    setVal($('cbIn-'+cat.k), b);
  });
  const dayTxt = c.perDay===null
    ? (c.budgetTotal>0 ? (c.daysLeft>0?'—':'Tháng đã qua') : 'Chưa có NS')
    : `<span class="${c.perDay<0?'neg':''}">${fmtD(c.perDay)}</span>`;
  $('cbSummary').innerHTML = `
    <div class="line total"><span>Tổng ngân sách</span><span>${fmtD(c.budgetTotal)}</span></div>
    <div class="line"><span>− Chi trong ngân sách</span><span>${fmtD(c.inBudgetSpent)}</span></div>
    <div class="line"><span>− Chi ở mục chưa đặt NS</span><span class="${c.outBudgetSpent>0?'neg':''}">${fmtD(c.outBudgetSpent)}</span></div>
    <div class="line total"><span>= Ngân sách còn lại</span><span class="${c.budgetLeft<0?'neg':'pos'}">${fmtD(c.budgetLeft)}</span></div>
    <div class="line"><span>÷ ${c.daysLeft} ngày còn lại = Tiêu được/ngày</span><b>${dayTxt}</b></div>
    ${c.budgetLeft<0 && c.budgetTotal>0 ? `<div class="alert bad">⚠️ Đã chi vượt tổng ngân sách ${fmtD(-c.budgetLeft)}.</div>`:''}`;
}

/* ===== Biểu đồ tròn ===== */
// Màu gắn cố định theo từng nhóm (không đổi theo thứ hạng) – bảng 8 màu đã kiểm tra mù màu
const PIE_GROUPS = [
  {k:'an',      n:'Ăn uống',     e:'🍜', c:'#257de0'},
  {k:'dilai',   n:'Đi lại',      e:'🛵', c:'#f47230'},
  {k:'hoadon',  n:'Hoá đơn',     e:'🧾', c:'#00b894'},
  {k:'muasam',  n:'Mua sắm',     e:'🛍️', c:'#f2a600'},
  {k:'giaitri', n:'Giải trí',    e:'🎮', c:'#ee7fac'},
  {k:'khac',    n:'Khác',        e:'📦', c:'#008a17', cats:['suckhoe','giadinh','khac']},
  {k:'fixed',   n:'Chi cố định', e:'📌', c:'#ec4647'},
];
let pieMode = 'spent', pieSel = null;
function pieData(c){
  const plan = pieMode==='plan';
  const catVal = k => plan ? ((+state.budgets[k]||0) || (c.spentByCat[k]||0)) : (c.paidByCat[k]||0);   // đồ cần mua đã nằm trong từng loại
  return PIE_GROUPS.map(g=>{
    let v = 0, sub = '';
    if(g.k==='fixed') v = plan ? c.fixedTotal : c.fixedPaid;
    else if(g.cats){
      const parts = g.cats.map(k=>({k, v:catVal(k)})).filter(x=>x.v>0);
      v = parts.reduce((a,x)=>a+x.v,0);
      if(parts.length>1 || (parts.length===1 && parts[0].k!=='khac')) sub = parts.map(x=>`${CAT[x.k].n} ${fmt(x.v)}`).join(' · ');
    } else v = catVal(g.k);
    return {...g, v, sub};
  });
}
function arcPath(cx,cy,R,r,a0,a1){
  const pt=(rad,a)=>[cx+rad*Math.sin(a), cy-rad*Math.cos(a)];
  const large = (a1-a0) > Math.PI ? 1 : 0;
  const [x0,y0]=pt(R,a0),[x1,y1]=pt(R,a1),[x2,y2]=pt(r,a1),[x3,y3]=pt(r,a0);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}A${r} ${r} 0 ${large} 0 ${x3.toFixed(2)} ${y3.toFixed(2)}Z`;
}
function renderPie(c){
  document.querySelectorAll('[data-piemode]').forEach(b=>b.classList.toggle('on', b.dataset.piemode===pieMode));
  const data = pieData(c), shown = data.filter(d=>d.v>0);
  const total = shown.reduce((a,d)=>a+d.v,0);
  if(pieSel && !shown.some(d=>d.k===pieSel)) pieSel = null;
  const svg = $('pieSvg'), cx=110, cy=110, R=104, r=66;
  let out = '';
  if(!total){
    out = `<circle cx="${cx}" cy="${cy}" r="${(R+r)/2}" fill="none" stroke="var(--line)" stroke-width="${R-r}"/>`;
  } else {
    let a = 0;
    shown.forEach(d=>{
      let sweep = d.v/total*Math.PI*2;
      const a1 = a + sweep;
      if(sweep >= Math.PI*2 - 1e-6){   // 1 nhóm chiếm 100%: vẽ 2 nửa
        out += `<path data-g="${d.k}" class="${pieSel===d.k?'sel':''}" fill="${d.c}" d="${arcPath(cx,cy,R,r,0,Math.PI)} ${arcPath(cx,cy,R,r,Math.PI,Math.PI*2-1e-4)}"/>`;
      } else {
        out += `<path data-g="${d.k}" class="${pieSel===d.k?'sel':''}" fill="${d.c}" stroke="var(--card)" stroke-width="2" stroke-linejoin="round" d="${arcPath(cx,cy,R,r,a,a1)}"/>`;
      }
      a = a1;
    });
  }
  const sel = shown.find(d=>d.k===pieSel);
  const c1 = sel ? `${sel.e} ${sel.n}` : (pieMode==='plan' ? 'Tổng kế hoạch' : 'Tổng đã chi');
  const c2 = fmt(sel ? sel.v : total);
  const pctTxt = v => (v/total*100).toFixed(v/total<0.1?1:0)+'%';
  const c3 = sel ? pctTxt(sel.v) : (total ? `${shown.length} nhóm` : 'Chưa có dữ liệu');
  out += `<text x="${cx}" y="${cy-18}" text-anchor="middle" class="pie-c1">${esc(c1)}</text>
          <text x="${cx}" y="${cy+6}" text-anchor="middle" class="pie-c2">${c2}</text>
          <text x="${cx}" y="${cy+26}" text-anchor="middle" class="pie-c3">${c3}</text>`;
  svg.innerHTML = out;
  svg.classList.toggle('has-sel', !!sel);

  const lg = $('pieLegend');
  lg.classList.toggle('has-sel', !!sel);
  if(!total){
    lg.innerHTML = `<div class="empty">${pieMode==='plan' ? 'Chưa có kế hoạch nào. Đặt ngân sách, đồ cần mua hoặc chi cố định.' : 'Chưa có khoản chi nào trong tháng.<br>Bấm <b>Kế hoạch</b> để xem phân bổ dự kiến.'}</div>`;
    return;
  }
  lg.innerHTML = [...shown].sort((x,y)=>y.v-x.v).map(d=>`
    <div class="lg-row ${pieSel===d.k?'on':''}" data-g="${d.k}">
      <span class="sw" style="background:${d.c}"></span>
      <span class="nm">${d.e} ${d.n}${d.sub?`<span class="lg-sub">${esc(d.sub)}</span>`:''}</span>
      <span class="am">${fmt(d.v)}</span>
      <span class="pc">${pctTxt(d.v)}</span>
    </div>`).join('');
}
document.addEventListener('click', e=>{
  const m = e.target.closest('[data-piemode]');
  if(m){ pieMode = m.dataset.piemode; pieSel = null; renderPie(calc()); return; }
  const g = e.target.closest('#pieSvg [data-g], #pieLegend [data-g]');
  if(g){ pieSel = pieSel===g.dataset.g ? null : g.dataset.g; renderPie(calc()); return; }
  if(pieSel && !e.target.closest('#pieCard')){ pieSel = null; renderPie(calc()); }
});

function renderSumbar(c){
  const l=$('sbLeft'); l.textContent = fmt(c.realLeft); l.className = c.realLeft<0?'neg':'';
  const b=$('sbBud'); b.textContent = c.budgetTotal>0 ? fmt(c.budgetLeft) : '—'; b.className = c.budgetLeft<0&&c.budgetTotal>0?'neg':'';
  const d=$('sbDay'); d.textContent = c.perDay===null ? '—' : fmt(c.perDay); d.className = c.perDay<0?'neg':'';
}

function buildCatBudgets(){
  const box = $('catBudgets');
  if(box.dataset.built) return;
  box.dataset.built = '1';
  box.innerHTML = CATS.map(cat=>`<div class="catrow">
      <div><div class="nm">${cat.e} ${cat.n}</div>
        <div class="sub" id="cbSub-${cat.k}"></div>
        <div class="bar"><i id="cbBar-${cat.k}"></i></div></div>
      <input class="money" id="cbIn-${cat.k}" data-cat="${cat.k}" inputmode="numeric" placeholder="0">
    </div>`).join('') + `<div id="cbSummary"></div>`;
  box.querySelectorAll('input[data-cat]').forEach(el=>{
    bindMoney(el);
    // cập nhật ngay khi gõ (không đợi rời ô)
    el.addEventListener('input',()=>{
      const v = parseMoney(el.value);
      if((+state.budgets[el.dataset.cat]||0)!==v){ state.budgets[el.dataset.cat]=v; changed(); }
    });
  });
}

function renderItems(c){
  $('itTotal').textContent = fmt(c.itemsTotal);
  $('itBought').textContent = fmt(c.itemsBought);
  $('itLeft').textContent = fmt(c.itemsTotal - c.itemsBought);
  const list = [...state.items].sort((a,b)=> (a.bought-b.bought) || (a.prio-b.prio) || (b.price-a.price));
  $('itemList').innerHTML = list.length ? list.map(x=>`
    <div class="item ${x.bought?'done':''}">
      <div class="chk ${x.bought?'on':''}" data-toggle="${x.id}" role="checkbox" aria-checked="${x.bought}">${x.bought?'✓':''}</div>
      <div class="main" data-edititem="${x.id}"><div class="name">${esc(x.name)}<span class="prio p${x.prio}">${PRIO[x.prio]}</span></div>
        <div class="meta">${x.bought?'Đã mua':'Chưa mua'} · ${(CAT[x.cat]||CAT.khac).e} ${(CAT[x.cat]||CAT.khac).n}</div></div>
      <div class="amt" data-edititem="${x.id}" style="cursor:pointer">${fmt(x.price)}</div>
      <button class="edit" data-edititem="${x.id}" aria-label="Sửa">✏️</button>
      <button class="del" data-delitem="${x.id}">🗑</button>
    </div>`).join('') : `<div class="empty">Chưa có món nào. Thêm món cần mua ở trên.</div>`;
}

function renderDaily(c){
  $('dSpent').innerHTML = `${fmt(c.usedTotal)}<span class="mut" style="font-weight:500;font-size:12px"> / ${fmt(c.budgetTotal)}</span>`;
  if(c.perDay!==null){
    $('dPerDay').innerHTML = `<span class="${c.perDay<0?'neg':''}">${fmt(c.perDay)}</span><div class="mut" style="font-size:11px;font-weight:400">${c.daysLeft} ngày còn lại</div>`;
  } else $('dPerDay').textContent = c.budgetTotal>0 ? '—' : 'Chưa có NS';
  $('dToday').textContent = month===curMonthKey ? fmt(c.todaySpent) : '—';

  // chips danh mục
  $('exCats').innerHTML = CATS.map(cat=>`<button type="button" class="chip ${cat.k===selCat?'on':''}" data-cat="${cat.k}">${cat.e} ${cat.n}</button>`).join('');

  const fsel = $('exFilter');
  if(!fsel.options.length){
    fsel.innerHTML = `<option value="">Tất cả</option>` + CATS.map(c=>`<option value="${c.k}">${c.e} ${c.n}</option>`).join('');
  }
  fsel.value = filterCat;

  const rows = state.expenses.filter(x=>!filterCat || x.cat===filterCat).sort((a,b)=> b.date.localeCompare(a.date));
  if(!rows.length){ $('expList').innerHTML = `<div class="empty">Chưa có khoản chi nào.</div>`; return; }
  const groups = {};
  rows.forEach(x=>(groups[x.date]=groups[x.date]||[]).push(x));
  $('expList').innerHTML = Object.keys(groups).sort().reverse().map(d=>{
    const g = groups[d], tot = g.reduce((a,x)=>a+x.amt,0);
    return `<div class="dayhead"><span>${dayLabel(d)}</span><span>${fmtD(tot)}</span></div>` +
      g.map(x=>`<div class="item">
        <div style="font-size:22px;flex:none">${CAT[x.cat].e}</div>
        <div class="main" data-editexp="${x.id}"><div class="name">${esc(x.note)||CAT[x.cat].n}</div><div class="meta">${CAT[x.cat].n}</div></div>
        <div class="amt" data-editexp="${x.id}" style="cursor:pointer">${fmt(x.amt)}</div>
        <button class="edit" data-editexp="${x.id}" aria-label="Sửa">✏️</button>
        <button class="del" data-delexp="${x.id}">🗑</button>
      </div>`).join('');
  }).join('');
}

function monthOptions(sel, val, withNone){
  const opts = [];
  if(withNone) opts.push(`<option value="">Không giới hạn</option>`);
  for(let i=-12;i<=36;i++){ const k=shiftMonth(curMonthKey,i); opts.push(`<option value="${k}">${k.slice(5)}/${k.slice(0,4)}</option>`); }
  sel.innerHTML = opts.join('');
  if(val && !sel.querySelector(`option[value="${val}"]`)) sel.insertAdjacentHTML('beforeend',`<option value="${val}">${val.slice(5)}/${val.slice(0,4)}</option>`);
  sel.value = val||'';
}
function rangeTxt(t){ return `${t.start.slice(5)}/${t.start.slice(0,4)} → ${t.end?t.end.slice(5)+'/'+t.end.slice(0,4):'không giới hạn'}`; }

function renderFixed(c){
  $('fxTotal').textContent = fmt(c.fixedTotal);
  $('fxPaid').textContent = fmt(c.fixedPaid);
  $('fxUnpaid').textContent = fmt(c.fixedTotal - c.fixedPaid);
  $('fxMonthTitle').textContent = 'Chi cố định ' + monthLabel(month).toLowerCase();
  const list = [...state.fixed].sort((a,b)=>(a.paid-b.paid)||((a.due||99)-(b.due||99))||a.name.localeCompare(b.name));
  $('fxList').innerHTML = list.length ? list.map(x=>`
    <div class="item ${x.paid?'done':''}">
      <div class="chk ${x.paid?'on':''}" data-fixpaid="${x.id}" role="checkbox" aria-checked="${x.paid}">${x.paid?'✓':''}</div>
      <div class="main" data-editfix="${x.id}"><div class="name">${esc(x.name)}${x.custom?'<span class="tag warn">chỉnh riêng</span>':''}${!x.tplId?'':''}</div>
        <div class="meta">${x.due?'Hạn ngày '+x.due+' · ':''}${x.paid?'Đã trả':'Chưa trả'}</div></div>
      <div class="amt" data-editfix="${x.id}" style="cursor:pointer">${fmt(x.amount)}</div>
      <button class="edit" data-editfix="${x.id}" aria-label="Sửa">✏️</button>
    </div>`).join('')
    : `<div class="empty">${tplLoaded?'Tháng này chưa có khoản cố định nào.<br>Thêm vào danh sách mẫu bên dưới.':'Đang tải…'}</div>`;

  const tl = [...tpl].sort((a,b)=>a.start.localeCompare(b.start)||a.name.localeCompare(b.name));
  $('tplList').innerHTML = tl.length ? tl.map(t=>{
    const on = tplApplies(t,month);
    return `<div class="item">
      <div style="font-size:20px;flex:none">📌</div>
      <div class="main" data-edittpl="${t.id}"><div class="name">${esc(t.name)}${on?'<span class="tag">tháng này</span>':''}</div>
        <div class="meta">${rangeTxt(t)}${t.due?' · hạn ngày '+t.due:''}</div></div>
      <div class="amt" data-edittpl="${t.id}" style="cursor:pointer">${fmt(t.amount)}</div>
      <button class="edit" data-edittpl="${t.id}" aria-label="Sửa">✏️</button>
    </div>`;}).join('')
    : `<div class="empty">Chưa có khoản mẫu nào.</div>`;
}

function renderAll(){
  const c = calc();
  renderSumbar(c); renderOverview(c); renderPie(c); renderItems(c); renderDaily(c); renderFixed(c);
}

function setupDateInput(){
  const el = $('exDate');
  el.min = month+'-01'; el.max = month+'-'+pad(daysIn(month));
  el.value = (todayStr.slice(0,7)===month) ? todayStr : month+'-01';
}

/* ================= Sự kiện ================= */
// tabs
document.querySelectorAll('nav.tabs button').forEach(b=>b.addEventListener('click',()=>{
  document.querySelectorAll('nav.tabs button').forEach(x=>x.classList.toggle('on',x===b));
  document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('active', p.id==='p-'+b.dataset.tab));
  window.scrollTo({top:0});
}));
$('prevM').onclick = ()=>openMonth(shiftMonth(month,-1));
$('nextM').onclick = ()=>openMonth(shiftMonth(month,1));

// thu nhập
[['inSalary','salary'],['inOther','other'],['inSave','saveGoal']].forEach(([id,key])=>{
  const el=$(id); bindMoney(el);
  el.addEventListener('input',()=>{ const v=parseMoney(el.value); if(state[key]!==v){ state[key]=v; changed(); } });
});
bindMoney($('itPrice')); bindMoney($('exAmt'));

// thêm món
$('itemForm').addEventListener('submit',e=>{
  e.preventDefault();
  const name=$('itName').value.trim(), price=parseMoney($('itPrice').value);
  if(!name){ toast('Nhập tên món'); $('itName').focus(); return; }
  if(!price){ toast('Nhập giá dự kiến'); $('itPrice').focus(); return; }
  state.items.push({id:uid(),name,price,prio:+$('itPrio').value,bought:false,cat:$('itCat').value||'khac'});
  $('itName').value=''; $('itPrice').value='';
  changed(); toast('Đã thêm: '+name);
});

// ghi chi
$('expForm').addEventListener('submit',e=>{
  e.preventDefault();
  const amt=parseMoney($('exAmt').value);
  let date=$('exDate').value;
  if(!amt){ toast('Nhập số tiền'); $('exAmt').focus(); return; }
  if(!date || date.slice(0,7)!==month){ toast('Ngày phải thuộc '+monthLabel(month)); return; }
  state.expenses.push({id:uid(),date,cat:selCat,amt,note:$('exNote').value.trim()});
  $('exAmt').value=''; $('exNote').value='';
  changed(); toast(`Đã ghi ${fmtD(amt)} · ${CAT[selCat].n}`);
});
$('exFilter').addEventListener('change',e=>{ filterCat=e.target.value; renderAll(); });

// chặn zoom: pinch & double-tap (iOS bỏ qua user-scalable)
['gesturestart','gesturechange','gestureend'].forEach(ev=>document.addEventListener(ev,e=>e.preventDefault()));
let lastTouchEnd = 0;
document.addEventListener('touchend',e=>{ const t=Date.now(); if(t-lastTouchEnd<350 && !e.target.closest('input,textarea,select')) e.preventDefault(); lastTouchEnd=t; },{passive:false});
document.addEventListener('touchmove',e=>{ if(e.touches && e.touches.length>1) e.preventDefault(); },{passive:false});
// click chung: chip, toggle, xoá (bấm 2 lần để xác nhận)
document.addEventListener('click',e=>{
  const chip = e.target.closest('#exCats .chip');
  if(chip){ selCat=chip.dataset.cat; renderDaily(calc()); return; }
  const ei = e.target.closest('[data-edititem]');
  if(ei){ openEditItem(ei.dataset.edititem); return; }
  const ee = e.target.closest('[data-editexp]');
  if(ee){ openEditExp(ee.dataset.editexp); return; }
  const fp = e.target.closest('[data-fixpaid]');
  if(fp){ const f=state.fixed.find(x=>x.id===fp.dataset.fixpaid); if(f){ f.paid=!f.paid; changed(); toast(f.paid?'Đã trả: '+f.name:'Bỏ đánh dấu: '+f.name); } return; }
  const ef = e.target.closest('[data-editfix]');
  if(ef){ openEditFix(ef.dataset.editfix); return; }
  const et = e.target.closest('[data-edittpl]');
  if(et){ openEditTpl(et.dataset.edittpl); return; }
  const tg = e.target.closest('[data-toggle]');
  if(tg){ const it=state.items.find(x=>x.id===tg.dataset.toggle); if(it){ it.bought=!it.bought; changed(); } return; }
  const del = e.target.closest('.del');
  if(del){
    if(!del.classList.contains('armed')){
      document.querySelectorAll('.del.armed').forEach(b=>{b.classList.remove('armed');b.textContent='🗑';});
      del.classList.add('armed'); del.textContent='Xoá?';
      setTimeout(()=>{ if(del.isConnected){ del.classList.remove('armed'); del.textContent='🗑'; } },2500);
      return;
    }
    if(del.dataset.delitem) state.items = state.items.filter(x=>x.id!==del.dataset.delitem);
    if(del.dataset.delexp) state.expenses = state.expenses.filter(x=>x.id!==del.dataset.delexp);
    changed(); toast('Đã xoá');
  }
});

/* ================= Sửa món / khoản chi ================= */
let editing = null;          // {type:'item'|'exp', id}
let eBought = false, eCat = 'an';
bindMoney($('eiPrice')); bindMoney($('eeAmt'));
['itCat','eiCat'].forEach(id=>{ $(id).innerHTML = CATS.map(c=>`<option value="${c.k}">${c.e} ${c.n}</option>`).join(''); });
$('itCat').value = 'muasam';

function resetSheetDel(){
  document.querySelectorAll('[data-sheetdel]').forEach(b=>{ b.classList.remove('armed'); b.textContent='🗑 Xoá'; });
}
function showSheet(type){
  $('editItemForm').style.display = type==='item' ? '' : 'none';
  $('editExpForm').style.display  = type==='exp'  ? '' : 'none';
  $('editFixForm').style.display  = type==='fix'  ? '' : 'none';
  $('editTplForm').style.display  = type==='tpl'  ? '' : 'none';
  resetSheetDel();
  $('sheetBg').classList.add('show');
}
function closeSheet(){ $('sheetBg').classList.remove('show'); editing = null; }

function openEditItem(id){
  const x = state.items.find(i=>i.id===id); if(!x) return;
  editing = {type:'item', id};
  $('eiName').value = x.name;
  $('eiPrice').value = x.price ? fmt(x.price) : '';
  $('eiPrio').value = String(x.prio);
  $('eiCat').value = CAT[x.cat] ? x.cat : 'khac';
  eBought = x.bought; paintBought();
  showSheet('item');
}
function paintBought(){ const c=$('eiBought'); c.classList.toggle('on',eBought); c.textContent = eBought?'✓':''; }
$('eiBought').closest('.toggle').addEventListener('click',()=>{ eBought=!eBought; paintBought(); });

function openEditExp(id){
  const x = state.expenses.find(i=>i.id===id); if(!x) return;
  editing = {type:'exp', id};
  $('eeAmt').value = x.amt ? fmt(x.amt) : '';
  const el = $('eeDate'); el.min = month+'-01'; el.max = month+'-'+pad(daysIn(month)); el.value = x.date;
  $('eeNote').value = x.note;
  eCat = x.cat; paintEeCats();
  showSheet('exp');
}
function paintEeCats(){
  $('eeCats').innerHTML = CATS.map(c=>`<button type="button" class="chip ${c.k===eCat?'on':''}" data-ecat="${c.k}">${c.e} ${c.n}</button>`).join('');
}
$('eeCats').addEventListener('click',e=>{ const b=e.target.closest('[data-ecat]'); if(b){ eCat=b.dataset.ecat; paintEeCats(); } });

$('editItemForm').addEventListener('submit',e=>{
  e.preventDefault();
  const x = editing && state.items.find(i=>i.id===editing.id);
  if(!x){ closeSheet(); return; }
  const name = $('eiName').value.trim(), price = parseMoney($('eiPrice').value);
  if(!name){ toast('Nhập tên món'); $('eiName').focus(); return; }
  if(!price){ toast('Nhập giá'); $('eiPrice').focus(); return; }
  const prio = +$('eiPrio').value, cat = $('eiCat').value || 'khac';
  if(x.name!==name || x.price!==price || x.prio!==prio || x.bought!==eBought || x.cat!==cat){
    Object.assign(x,{name,price,prio,bought:eBought,cat}); changed(); toast('Đã cập nhật món');
  }
  closeSheet();
});

$('editExpForm').addEventListener('submit',e=>{
  e.preventDefault();
  const x = editing && state.expenses.find(i=>i.id===editing.id);
  if(!x){ closeSheet(); return; }
  const amt = parseMoney($('eeAmt').value), date = $('eeDate').value, note = $('eeNote').value.trim();
  if(!amt){ toast('Nhập số tiền'); $('eeAmt').focus(); return; }
  if(!date || date.slice(0,7)!==month){ toast('Ngày phải thuộc '+monthLabel(month)); return; }
  if(x.amt!==amt || x.date!==date || x.cat!==eCat || x.note!==note){
    Object.assign(x,{amt,date,cat:eCat,note}); changed(); toast('Đã cập nhật khoản chi');
  }
  closeSheet();
});

$('sheetBg').addEventListener('click',e=>{
  if(e.target===$('sheetBg') || e.target.closest('[data-sheetclose]')){ closeSheet(); return; }
  const d = e.target.closest('[data-sheetdel]');
  if(d && editing){
    if(!d.classList.contains('armed')){ d.classList.add('armed'); d.textContent='Bấm lần nữa'; return; }
    const ed = editing;
    if(ed.type==='tpl'){
      tpl = tpl.filter(x=>x.id!==ed.id);
      closeSheet(); renderAll(); saveTpl(); syncFixed(); toast('Đã xoá khoản mẫu');
      return;
    }
    if(ed.type==='item') state.items = state.items.filter(x=>x.id!==ed.id);
    else if(ed.type==='exp') state.expenses = state.expenses.filter(x=>x.id!==ed.id);
    else if(ed.type==='fix'){
      const f = state.fixed.find(x=>x.id===ed.id);
      if(f && f.tplId && !state.fixedSkip.includes(f.tplId)) state.fixedSkip.push(f.tplId);   // không clone lại tháng này
      state.fixed = state.fixed.filter(x=>x.id!==ed.id);
    }
    closeSheet(); changed(); toast('Đã xoá');
  }
});
document.addEventListener('keydown',e=>{ if(e.key==='Escape' && editing) closeSheet(); });

/* ---- chi cố định: form & sheet ---- */
bindMoney($('tpAmt')); bindMoney($('efAmt')); bindMoney($('etAmt'));
const parseDue = v => { const n = parseInt(String(v).replace(/[^\d]/g,''),10); return n>=1&&n<=31 ? n : 0; };
function defaultStart(){ const next = shiftMonth(curMonthKey,1); return month>next ? month : next; }
function resetTplForm(){ monthOptions($('tpStart'), defaultStart()); monthOptions($('tpEnd'), '', true); }
resetTplForm();

$('tplForm').addEventListener('submit',e=>{
  e.preventDefault();
  const name=$('tpName').value.trim(), amount=parseMoney($('tpAmt').value), due=parseDue($('tpDue').value);
  const start=$('tpStart').value, end=$('tpEnd').value;
  if(!name){ toast('Nhập tên khoản'); $('tpName').focus(); return; }
  if(!amount){ toast('Nhập số tiền'); $('tpAmt').focus(); return; }
  if(end && end<start){ toast('"Đến" phải sau "Áp dụng từ"'); return; }
  tpl.push({id:uid(),name,amount,due,start,end});
  $('tpName').value=''; $('tpAmt').value=''; $('tpDue').value='';
  renderAll(); saveTpl(); syncFixed();
  toast(`Đã thêm mẫu: ${name} (từ ${start.slice(5)}/${start.slice(0,4)})`);
});

let efPaid = false;
function paintEfPaid(){ const c=$('efPaid'); c.classList.toggle('on',efPaid); c.textContent = efPaid?'✓':''; }
$('efPaid').closest('.toggle').addEventListener('click',()=>{ efPaid=!efPaid; paintEfPaid(); });
function openEditFix(id){
  const x = state.fixed.find(i=>i.id===id); if(!x) return;
  editing = {type:'fix', id};
  $('efName').value = x.name; $('efAmt').value = x.amount?fmt(x.amount):''; $('efDue').value = x.due||'';
  efPaid = x.paid; paintEfPaid();
  showSheet('fix');
}
$('editFixForm').addEventListener('submit',e=>{
  e.preventDefault();
  const x = editing && state.fixed.find(i=>i.id===editing.id);
  if(!x){ closeSheet(); return; }
  const name=$('efName').value.trim(), amount=parseMoney($('efAmt').value), due=parseDue($('efDue').value);
  if(!name){ toast('Nhập tên khoản'); return; }
  if(!amount){ toast('Nhập số tiền'); return; }
  const contentChanged = x.name!==name || x.amount!==amount || x.due!==due;
  if(contentChanged || x.paid!==efPaid){
    Object.assign(x,{name,amount,due,paid:efPaid});
    if(contentChanged) x.custom = true;     // giữ bản chỉnh riêng, mẫu không ghi đè
    changed(); toast('Đã cập nhật (chỉ tháng này)');
  }
  closeSheet();
});

function openEditTpl(id){
  const t = tpl.find(i=>i.id===id); if(!t) return;
  editing = {type:'tpl', id};
  $('etName').value = t.name; $('etAmt').value = t.amount?fmt(t.amount):''; $('etDue').value = t.due||'';
  monthOptions($('etStart'), t.start); monthOptions($('etEnd'), t.end, true);
  showSheet('tpl');
}
$('editTplForm').addEventListener('submit',e=>{
  e.preventDefault();
  const t = editing && tpl.find(i=>i.id===editing.id);
  if(!t){ closeSheet(); return; }
  const name=$('etName').value.trim(), amount=parseMoney($('etAmt').value), due=parseDue($('etDue').value);
  const start=$('etStart').value, end=$('etEnd').value;
  if(!name){ toast('Nhập tên khoản'); return; }
  if(!amount){ toast('Nhập số tiền'); return; }
  if(end && end<start){ toast('"Đến" phải sau "Áp dụng từ"'); return; }
  if(t.name!==name||t.amount!==amount||t.due!==due||t.start!==start||t.end!==end){
    Object.assign(t,{name,amount,due,start,end});
    renderAll(); saveTpl(); syncFixed(); toast('Đã cập nhật khoản mẫu');
  }
  closeSheet();
});

// sao chép từ tháng trước
$('copyPrevBtn').addEventListener('click', async ()=>{
  const pm = shiftMonth(month,-1);
  let d;
  try{ d = normalize(await store.get(pm)); }catch(e){ toast('Không đọc được tháng trước'); return; }
  if(isEmpty(d)){ toast(monthLabel(pm)+' chưa có dữ liệu'); return; }
  state.salary = state.salary || d.salary;
  state.other = state.other || d.other;
  state.saveGoal = state.saveGoal || d.saveGoal;
  CATS.forEach(c=>{ if(!(+state.budgets[c.k]) && d.budgets[c.k]) state.budgets[c.k]=+d.budgets[c.k]; });
  d.items.filter(x=>!x.bought).forEach(x=>state.items.push({...x,id:uid()}));
  changed(); toast('Đã sao chép từ '+monthLabel(pm));
});

// CSV
$('csvBtn').addEventListener('click', async ()=>{
  const c = calc(), q = v=>{ let t=String(v); if(/^[=+\-@\t\r]/.test(t)) t="'"+t; return `"${t.replace(/"/g,'""')}"`; };
  const L = [];
  L.push(['Tháng',month].join('\t'));
  L.push(['Lương',state.salary].join('\t'));
  L.push(['Thu nhập khác',state.other].join('\t'));
  L.push(['Tiết kiệm',state.saveGoal].join('\t'));
  L.push(['Dư tháng trước',c.carry].join('\t'));
  L.push(['Dư kế hoạch',c.planLeft].join('\t'));
  L.push(['Dư cuối kỳ',c.realLeft].join('\t'));
  L.push(''); L.push(['Danh mục','Ngân sách','Đã chi'].join('\t'));
  CATS.forEach(k=>L.push([k.n,+state.budgets[k.k]||0,c.spentByCat[k.k]||0].join('\t')));
  L.push(''); L.push(['Đồ cần mua','Giá','Ưu tiên','Trạng thái'].join('\t'));
  state.items.forEach(x=>L.push([q(x.name),x.price,PRIO[x.prio],x.bought?'Đã mua':'Chưa mua',(CAT[x.cat]||CAT.khac).n].join('\t')));
  L.push(''); L.push(['Chi cố định','Số tiền','Hạn ngày','Trạng thái'].join('\t'));
  state.fixed.forEach(x=>L.push([q(x.name),x.amount,x.due||'',x.paid?'Đã trả':'Chưa trả'].join('\t')));
  L.push(''); L.push(['Ngày','Danh mục','Số tiền','Ghi chú'].join('\t'));
  [...state.expenses].sort((a,b)=>a.date.localeCompare(b.date)).forEach(x=>L.push([x.date,CAT[x.cat].n,x.amt,q(x.note)].join('\t')));
  const txt = L.join('\n');
  try{ await navigator.clipboard.writeText(txt); toast('Đã copy – dán vào Excel/Sheets'); $('csvBox').innerHTML=''; }
  catch(e){
    $('csvBox').innerHTML = `<div class="hint">Không copy tự động được, hãy bôi đen và copy:</div><textarea class="csv" readonly></textarea>`;
    const ta=$('csvBox').querySelector('textarea'); ta.value=txt; ta.select();
  }
});

/* ================= Sao lưu / Khôi phục ================= */
function buildBackup(){
  const months = {};
  Object.keys(allMonths).forEach(k=>{ months[k] = normalize(allMonths[k]); });
  if(exists) months[month] = JSON.parse(JSON.stringify(state));
  Object.keys(months).forEach(k=>{ if(isEmpty(months[k]) && !months[k].fixed.length) delete months[k]; });
  return {app:'plan-chi-tieu', v:1, exportedAt:new Date().toISOString(), months, fixedTpl:{items:tpl}};
}
$('exportBtn').addEventListener('click', async ()=>{
  if(dirty) await flush();
  const data = buildBackup();
  const txt = JSON.stringify(data);
  const n = Object.keys(data.months).length;
  let copied = false, downloaded = false;
  try{ await navigator.clipboard.writeText(txt); copied = true; }catch(e){}
  try{
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt],{type:'application/json'}));
    a.download = 'plan-chi-tieu-backup-' + todayStr + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href), 4000); downloaded = true;
  }catch(e){}
  $('backupBox').innerHTML = `<div class="alert ok" style="margin-top:10px">Đã sao lưu ${n} tháng + ${tpl.length} khoản cố định mẫu.
    ${copied?'<br>✅ Đã copy vào clipboard – dán sang app kia ở mục <b>Khôi phục dữ liệu</b>.':''}
    ${downloaded?'<br>Nếu trình duyệt cho phép, file .json cũng đã được tải về.':''}</div>
    <div class="hint">Hoặc bôi đen toàn bộ đoạn dưới để copy thủ công:</div>
    <textarea class="csv" readonly></textarea>`;
  $('backupBox').querySelector('textarea').value = txt;
  toast(copied ? 'Đã copy dữ liệu sao lưu' : 'Đã tạo dữ liệu sao lưu');
});
$('importBtn').addEventListener('click',()=>{
  $('backupBox').innerHTML = `<div style="margin-top:10px">
    <label class="f">Dán dữ liệu sao lưu (JSON) hoặc chọn file .json</label>
    <textarea class="csv" id="impText" placeholder='{"app":"plan-chi-tieu",...}'></textarea>
    <input type="file" id="impFile" accept=".json,application/json" style="margin-top:8px">
    <div class="hint">Tháng nào có trong bản sao lưu sẽ <b>ghi đè</b> tháng đó trên app này. Tháng khác giữ nguyên.</div>
    <button class="btn" id="impGo">Khôi phục</button></div>`;
  $('impFile').addEventListener('change',async e=>{ const f=e.target.files[0]; if(f) $('impText').value = await f.text(); });
  $('impGo').addEventListener('click', async ()=>{
    const btn = $('impGo');
    let data;
    try{ data = JSON.parse($('impText').value.trim()); }catch(e){ toast('Dữ liệu không đúng định dạng'); return; }
    if(!data || data.app!=='plan-chi-tieu' || typeof data.months!=='object'){ toast('Đây không phải file sao lưu của Plan chi tiêu'); return; }
    const keys = Object.keys(data.months).filter(k=>/^\d{4}-\d{2}$/.test(k));
    if(!btn.dataset.armed){ btn.dataset.armed='1'; btn.textContent=`Bấm lần nữa để ghi đè ${keys.length} tháng`; return; }
    btn.disabled = true; btn.textContent = 'Đang khôi phục…';
    try{
      if(dirty) await flush();
      for(const k of keys){ await store.save(k, {...normalize(data.months[k]), updatedAt:new Date().toISOString()}); }
      if(data.fixedTpl){ tpl = normTpl(data.fixedTpl); await saveTpl(); }
      $('backupBox').innerHTML = `<div class="alert ok" style="margin-top:10px">✅ Đã khôi phục ${keys.length} tháng${data.fixedTpl?` + ${tpl.length} khoản cố định mẫu`:''}.</div>`;
      dirty = false;
      await openMonth(month);
      toast('Khôi phục xong');
    }catch(e){
      btn.disabled = false; btn.textContent = 'Khôi phục'; delete btn.dataset.armed;
      toast('Lỗi khi khôi phục: ' + (e&&e.code||'không rõ'));
    }
  });
});

// lưu ngay khi rời trang/ẩn app
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='hidden' && dirty) flush(); });

/* ================= Khởi động ================= */
(async function init(){
  $('monthLbl').textContent = monthLabel(month);
  setupDateInput();
  renderAll();
  let db=null, user=null, id=null;
  try{
    if(window.claude && typeof window.claude.use==='function'){
      db = await window.claude.use('db');
      user = await window.claude.use('user');
      id = user ? await user.id() : null;
    }
  }catch(e){ db=null; }
  if(db && id){ store.mode='db'; store.db=db; store.uid=id; }
  else { store.mode='local'; }
  if(!(db && id) && window.__PWA && window.DG_CONFIG && window.supabase){ await sbBoot(); }
  startTpl();
  store.subscribeAll(d=>{ allMonths = d; allLoaded = true; renderAll(); });
  await openMonth(month);
  if(store.mode==='local' && !window.__PWA) toast('Đang lưu trên trình duyệt này (chưa đăng nhập/không có DB)');
})();

/* ================= Khoá PIN (bản offline/PWA) ================= */
const PIN_KEY = 'spendplan:pin', PIN_FAIL_KEY = 'spendplan:pinFail', PIN_ITER = 200000;
const pinEl = { lock:$('pinLock'), dots:$('pinDots'), pad:$('pinPad'), title:$('pinTitle'), msg:$('pinMsg'),
  ok:$('pinOk'), forgot:$('pinForgot'), fbox:$('pinForgotBox'), aux:$('pinAux') };
let pinBuf = '', pinCb = null, pinMode = 'unlock', pinTimer = null, pinCountdown = false;

function b64(bytes){ let s=''; bytes.forEach(c=>s+=String.fromCharCode(c)); return btoa(s); }
function unb64(str){ return Uint8Array.from(atob(str), c=>c.charCodeAt(0)); }
async function pbkdf(pin, saltB64, iter){
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name:'PBKDF2', salt:unb64(saltB64), iterations:iter, hash:'SHA-256' }, key, 256);
  return b64(new Uint8Array(bits));
}
function getPin(){ try{ return JSON.parse(localStorage.getItem(PIN_KEY)||'null'); }catch(e){ return null; } }
async function setPin(pin){
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  localStorage.setItem(PIN_KEY, JSON.stringify({ salt, it:PIN_ITER, hash: await pbkdf(pin, salt, PIN_ITER) }));
}
async function checkPin(pin){
  const rec = getPin(); if(!rec) return true;
  return (await pbkdf(pin, rec.salt, rec.it)) === rec.hash;
}
function pinGetFail(){ try{ return JSON.parse(localStorage.getItem(PIN_FAIL_KEY)||'{"n":0,"until":0}'); }catch(e){ return {n:0,until:0}; } }
function pinSuccess(){ localStorage.removeItem(PIN_FAIL_KEY); }
function pinFailed(){
  const f = pinGetFail(); f.n++;
  if(f.n >= 5) f.until = Date.now() + 30000 * Math.pow(2, Math.floor((f.n-5)/5));  // 30s, 60s, ...
  localStorage.setItem(PIN_FAIL_KEY, JSON.stringify(f));
  pinBuf = ''; pinRender();
  if(f.until <= Date.now()) pinMsgErr(`Sai mã PIN. Còn ${5-f.n} lần thử trước khi tạm khoá`);
  else pinTick();
}
function pinMsgErr(t){
  pinEl.msg.textContent = t; pinEl.msg.classList.add('err'); pinCountdown = false;
  pinEl.dots.classList.remove('shake'); void pinEl.dots.offsetWidth; pinEl.dots.classList.add('shake');
}
function pinRender(){
  pinEl.dots.innerHTML = [0,1,2,3,4,5].map(i=>`<i class="${i<pinBuf.length?'on':''}"></i>`).join('');
}
function pinTick(){
  if(!pinEl.lock.classList.contains('show')) return;
  const left = Math.ceil((pinGetFail().until - Date.now())/1000);
  const busy = left > 0 && (pinMode === 'unlock' || pinMode === 'verify');
  const forgotOpen = !pinEl.fbox.hidden;
  pinEl.pad.classList.toggle('off', busy || forgotOpen);
  pinEl.ok.hidden = busy || forgotOpen;
  if(busy){ pinEl.msg.textContent = `Tạm khoá do nhập sai nhiều lần. Thử lại sau ${left}s`; pinEl.msg.classList.add('err'); pinCountdown = true; }
  else if(pinCountdown){ pinEl.msg.textContent = ''; pinEl.msg.classList.remove('err'); pinCountdown = false; }
}
function pinShow(mode, title, msg){
  pinMode = mode; pinBuf = '';
  pinEl.title.textContent = title;
  pinEl.msg.textContent = msg || ''; pinEl.msg.classList.remove('err'); pinCountdown = false;
  pinEl.forgot.hidden = mode !== 'unlock';
  pinEl.fbox.hidden = true;
  pinEl.aux.hidden = mode === 'unlock';
  pinEl.aux.textContent = 'Huỷ';
  pinEl.pad.classList.remove('off'); pinEl.ok.hidden = false;
  pinEl.lock.classList.add('show');
  pinRender();
  clearInterval(pinTimer); pinTimer = setInterval(pinTick, 1000); pinTick();
}
function pinStep(mode, title, msg, cb){ pinShow(mode, title, msg); pinCb = cb; }
function pinClose(){
  pinEl.lock.classList.remove('show'); clearInterval(pinTimer); pinCb = null; pinBuf = ''; pinRender();
}
async function pinSubmit(){
  if(pinBuf.length < 4 || pinEl.pad.classList.contains('off') || !pinCb) return;
  await pinCb(pinBuf);
}
function askUnlock(){
  pinStep('unlock', 'Nhập mã PIN', '', async p => {
    if(await checkPin(p)){ pinSuccess(); pinClose(); } else pinFailed();
  });
}
function enablePin(){
  pinStep('setup1', 'Đặt mã PIN mới', 'Nhập 4–6 số', p1 => {
    pinStep('setup2', 'Nhập lại mã PIN', 'Nhập lại đúng mã vừa đặt', async p2 => {
      if(p2 !== p1){ enablePin(); pinMsgErr('Hai mã không khớp, đặt lại nhé'); return; }
      await setPin(p2); pinClose(); toast('Đã bật khoá PIN'); refreshLockUI();
    });
  });
}
function verifyThen(fn){
  pinStep('verify', 'Nhập mã PIN hiện tại', '', async p => {
    if(await checkPin(p)){ pinSuccess(); pinClose(); fn(); } else pinFailed();
  });
}
function disablePin(){
  localStorage.removeItem(PIN_KEY); localStorage.removeItem(PIN_FAIL_KEY);
  refreshLockUI(); toast('Đã tắt khoá PIN');
}
function refreshLockUI(){
  const on = !!getPin();
  $('lockState').textContent = on ? 'Đang bật' : 'Đang tắt';
  $('lockOnBtn').hidden = on; $('lockChgBtn').hidden = !on; $('lockOffBtn').hidden = !on;
}
function maybeLock(){ if(window.__PWA && getPin() && !pinEl.lock.classList.contains('show')) askUnlock(); }

pinEl.pad.addEventListener('click', e=>{
  const b = e.target.closest('button'); if(!b || pinEl.pad.classList.contains('off')) return;
  const k = b.dataset.k;
  if(k === 'del'){ pinBuf = pinBuf.slice(0,-1); pinRender(); return; }
  if(k === 'aux'){ if(pinMode !== 'unlock') pinClose(); return; }
  if(pinBuf.length >= 6) return;
  pinBuf += k; pinRender();
  if(pinBuf.length === 6) pinSubmit();
});
pinEl.ok.addEventListener('click', pinSubmit);
pinEl.forgot.addEventListener('click', ()=>{ pinEl.fbox.hidden = false; pinEl.forgot.hidden = true; pinTick(); });
$('pinForgotBack').addEventListener('click', ()=>{ pinEl.fbox.hidden = true; pinEl.forgot.hidden = false; pinTick(); });
$('pinWipe').addEventListener('click', ()=>{
  if(!confirm('Xoá TOÀN BỘ dữ liệu chi tiêu trên máy này? Không khôi phục được (trừ khi có file sao lưu).')) return;
  Object.keys(localStorage).filter(k=>k.startsWith('spendplan:')).forEach(k=>localStorage.removeItem(k));
  location.reload();
});
document.addEventListener('keydown', e=>{
  if(!pinEl.lock.classList.contains('show')) return;
  let sel = null;
  if(/^[0-9]$/.test(e.key)) sel = `[data-k="${e.key}"]`;
  else if(e.key === 'Backspace') sel = '[data-k="del"]';
  else if(e.key === 'Enter') { pinSubmit(); return; }
  else if(e.key === 'Escape' && pinMode !== 'unlock') { pinClose(); return; }
  if(sel){ const btn = pinEl.pad.querySelector(sel); if(btn) btn.click(); }
});
let hiddenAt = 0;
document.addEventListener('visibilitychange', ()=>{
  if(document.hidden){ hiddenAt = Date.now(); }
  else { if(hiddenAt && Date.now() - hiddenAt > 60000) maybeLock(); hiddenAt = 0; }
});
$('lockOnBtn').addEventListener('click', ()=>enablePin());
$('lockChgBtn').addEventListener('click', ()=>verifyThen(enablePin));
$('lockOffBtn').addEventListener('click', ()=>verifyThen(disablePin));
$('lockSet').hidden = !window.__PWA;
refreshLockUI();
if(window.__PWA && getPin()) askUnlock();
