/* Native commerce routing: preserve free access; purchases are presented by StoreKit. */
(() => {
 if(location.hostname!=='samly.cc'||document.contentType!=='text/html')return;
 let lastPath='';
 function showPlans(){
  const state={signedIn:false,path:location.pathname,plans:true};
  try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key.startsWith('sb-')&&key.endsWith('-auth-token')){const s=JSON.parse(localStorage.getItem(key));if(s?.access_token){state.signedIn=true;state.token=s.access_token;state.userId=s.user?.id;break;}}}}catch(_){}
  window.webkit.messageHandlers.samlySession.postMessage(state);
 }
 function update(){
  const plans=location.pathname==='/samly/app';
  document.documentElement.classList.toggle('samly-native-plan-screen',plans);
  if(plans&&lastPath!==location.pathname)showPlans();
  lastPath=location.pathname;
  // Public website prices remain a web offer; the native app uses the Apple plan screen.
  document.querySelectorAll('a[href="#pricing"]').forEach(a=>a.setAttribute('data-samly-native-plans','true'));
 }
 document.addEventListener('click',event=>{
  const control=event.target.closest('button,a');if(!control)return;
  const text=control.textContent.trim().replace(/\s+/g,' ');
  if(control.hasAttribute('data-samly-native-plans')||/^(Subscribe|Upgrade|Abonnieren|Aktivieren)$/.test(text)||/Start monthly|Start annual|Monatlich starten|Jährlich starten/.test(text)){
   event.preventDefault();event.stopImmediatePropagation();showPlans();
  }
 },true);
 update();new MutationObserver(update).observe(document.getElementById('root'),{childList:true,subtree:true});
 window.addEventListener('popstate',update);
})();
