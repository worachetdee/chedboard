const login=document.querySelector('#login');
const code=document.querySelector('#code');
const error=document.querySelector('#error');
const submit=login.querySelector('button');

code.addEventListener('input',()=>{
  code.value=code.value.replace(/[^0-9]/g,'').slice(0,8);
  error.textContent='';
});
async function authorized() {
  const res=await fetch('/api/session',{cache:'no-store'});
  return res.ok && (await res.json()).ok;
}
// A link opened from another app can arrive without its SameSite cookie.
authorized().then(ok=>{if (ok) location.replace('/');}).catch(()=>{});
login.addEventListener('submit',async e=>{
  e.preventDefault();
  if (submit.disabled) return;
  submit.disabled=true;
  error.textContent='';
  try {
    const response=await fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:code.value})});
    code.value='';
    if (!response.ok) {
      error.textContent=(await response.json()).error;
      code.focus();
    } else if ((await response.json()).ok && await authorized()) {
      location.replace('/');
    } else {
      error.textContent='Allow cookies for this address and get a new code on your computer.';
    }
  } catch {
    error.textContent='Check your Wi-Fi and start pairing again in Phone access on your computer.';
  } finally { submit.disabled=false; }
});
