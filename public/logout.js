(function(){
function memberSession(){ try{ return localStorage.getItem('member_session_token') || sessionStorage.getItem('member_session_token') || ''; }catch(_){ return ''; } }
function c(){
  try{
    ['token','user_id','owner_id','email','member_id','member_login','member_display_name','member_is_admin','member_session_token','auth_mode'].forEach(function(k){
      try{ localStorage.removeItem(k); }catch(_){}
      try{ sessionStorage.removeItem(k); }catch(_){}
    });
    Object.keys(localStorage).forEach(function(k){
      var l=k.toLowerCase();
      if(l.includes('vendista')||l.includes('auth')) localStorage.removeItem(k);
    });
  }catch(_){}
  try{document.cookie.split(';').forEach(c=>{var n=(c.split('=')[0]||'').trim();if(n)document.cookie=n+'=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';});}catch(_){}
}
async function s(){
  try{await fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'include'});}catch(_){}
  try{
    var mst = memberSession();
    if (mst){
      await fetch('/api/member-auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({memberSessionToken:mst}),credentials:'include'});
    }
  }catch(_){}
}
async function d(e){if(e)e.preventDefault(); var mst=memberSession(); await s(mst); c(); location.href=(document.getElementById('btnLogout')?.dataset?.redirect)||'login.html';}
document.addEventListener('DOMContentLoaded',()=>{var b=document.getElementById('btnLogout'); if(b) b.addEventListener('click', d);}); window.__doLogout=d;
})();
