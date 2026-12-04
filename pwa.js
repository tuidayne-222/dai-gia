/* ===== PWA: offline + cài app ===== */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(()=>{}));
}
(function(){
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  let dismissed = false; try{ dismissed = localStorage.getItem('spendplan:installDismissed')==='1'; }catch(e){}
  if (standalone || dismissed) return;
  const card = document.getElementById('installCard'), hint = document.getElementById('installHint'), btn = document.getElementById('installBtn');
  const ua = navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  if (isIOS) {
    hint.innerHTML = /CriOS|FxiOS|EdgiOS/.test(ua)
      ? 'Mở trang này bằng <b>Safari</b>, bấm nút Chia sẻ ⬆️ rồi chọn <b>Thêm vào MH chính</b>.'
      : 'Bấm nút Chia sẻ ⬆️ ở thanh dưới Safari rồi chọn <b>Thêm vào MH chính</b>.';
  } else {
    hint.textContent = 'Bấm ⋮ trên Chrome → "Thêm vào màn hình chính" / "Cài đặt ứng dụng".';
  }
  card.style.display = '';
  let deferred = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); deferred = e;
    btn.style.display = ''; hint.textContent = 'Bấm nút bên dưới để cài Đại Gia lên điện thoại.';
  });
  btn.addEventListener('click', async () => {
    if (!deferred) return; deferred.prompt();
    const r = await deferred.userChoice; deferred = null;
    if (r.outcome === 'accepted') card.style.display = 'none';
  });
  window.addEventListener('appinstalled', () => { card.style.display = 'none'; });
  document.getElementById('installClose').addEventListener('click', () => {
    card.style.display = 'none'; try{ localStorage.setItem('spendplan:installDismissed','1'); }catch(e){}
  });
})();
