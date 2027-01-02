// Signed-in members review a server quote before any subscription change.
(function(){
  'use strict';
  const labels={sharp365:'Sharp yearly',sharpFounding365:'Sharp yearly',syndicate90:'Syndicate per 3 months',syndicate365:'Syndicate yearly'};
  const money=cents=>new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(cents/100);
  const date=ts=>new Date(ts).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  function item(type,text,cls){
    const el=document.createElement(type);
    el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function button(label,action,primary=false){
    const el=item('button',label,primary?'btn pro':'btn neutral');
    el.type='button';el.onclick=action;
    return el;
  }
  const instances=new WeakMap();
  window.renderMemberChanges=function(user,actions,panel){
    instances.get(panel)?.();
    actions.replaceChildren();
    panel.hidden=true;
    panel.replaceChildren();
    if(user.planSource!=='whop')return;
    const tier=user.tier==='pro'?'syndicate':user.tier;
    const choices=tier==='edge'
      ? user.billing==='quarterly'?['syndicate90','sharpFounding365','syndicate365']:['syndicate365']
      : tier==='syndicate'&&user.billing==='quarterly'?['syndicate365']:[];
    let busy=false,timer,retired=false;
    instances.set(panel,()=>{retired=true;clearTimeout(timer);});
    // Only the opaque order reference survives navigation. No prices, card
    // data or consent are restored from the browser.
    const key=user.uid && 'sf-change:'+user.uid;
    function remember(id){
      if(!key)return;
      try{if(id)sessionStorage.setItem(key,id);else sessionStorage.removeItem(key);}catch{}
    }
    function lock(on){
      for(const b of actions.querySelectorAll('button'))b.disabled=on;
    }
    const show=(...nodes)=>{
      panel.hidden=false;
      panel.replaceChildren(...nodes);
    };
    const cancel=()=>{
      clearTimeout(timer);lock(false);panel.hidden=true;panel.replaceChildren();
      actions.firstChild?.focus();
    };
    function render(q){
      const name=labels[q.to];
      if(q.state==='unavailable'){actions.replaceChildren();panel.hidden=true;return;}
      actions.hidden=false;
      if(q.state==='idle'){ clearTimeout(timer);lock(false);panel.hidden=true;panel.replaceChildren();return; }
      if(q.state==='quoted'){
        lock(false);
        const summary=item('dl','','change-summary');
        const row=(k,v)=>summary.append(item('dt',k),item('dd',v));
        if(!q.freshTerm){
          show(item('p','Please refresh your account to request a new upgrade price.'),button('Close',cancel));
          return;
        }
        row(q.days===90?'New 90-day plan':'New yearly plan',money(q.renewal));
        row('Unused time credited','−'+money(q.credit));
        row('Due today',money(q.due));
        row('Next payment',money(q.renewal)+' on '+date(q.renewAt));
        const submit=button('Confirm and pay '+money(q.due),()=>run({action:'confirm',id:q.id,accepted:true}),true);
        const note='Your new '+(q.days===90?'90-day':'yearly')+' plan starts today. Once payment succeeds, your old plan will not renew.';
        show(item('strong',name),summary,item('p',note+' Whop will charge your saved card. The new plan renews '+(q.days===90?'every 90 days':'yearly')+' at '+money(q.renewal)+' until cancelled.'),
          submit,button('Keep current plan',cancel));
        submit.focus();
        timer=setTimeout(()=>{if(!busy&&panel.contains(submit))show(item('p','This quote expired. Select a plan to see a new price.'));},Math.max(0,q.expires-Date.now()));
      }else if(q.state==='applied'){
        remember(null);lock(true);
        show(item('strong',name+' activated'),item('p',money(q.due)+' paid. Next payment '+money(q.renewal)+' on '+date(q.renewAt)+'.'),
          button('Refresh my account',()=>location.reload(),true));
      }else if(q.state==='processing'){
        remember(q.id);lock(true);
        const message=q.delayed
          ? 'Your upgrade is taking longer than expected. We’ll keep checking. Please don’t pay again. For help, email management@stennisfy.com with reference '+q.id+'.'
          : 'Whop is confirming your payment. Do not pay again.';
        show(item('p',message),button('Check status',()=>run({action:'status',id:q.id})));
        timer=setTimeout(()=>run({action:'status',id:q.id}),15000);
      }else if(q.state==='review'){
        remember(q.id);lock(true);
        show(item('p','This payment needs review. Please contact management@stennisfy.com before trying again.'));
      }else if(q.unavailable){
        remember(null);lock(false);
        show(item('p','This upgrade is currently unavailable. Your plan is unchanged. Contact management@stennisfy.com for help.'),button('Close',cancel));
      }else{
        remember(null);lock(false);
        show(item('p','The change did not go through. Check your payment method in Whop before retrying.'),button('Close',cancel));
      }
    }
    async function run(body){
      if(busy||retired)return;
      busy=true;lock(true);clearTimeout(timer);
      if(body.action==='confirm')remember(body.id);
      if(body.action!=='status'||body.id)show(item('p',body.action==='quote'?'Checking your unused time…':'Checking payment status…'));
      try{
        const reply=await Stennisfy.membershipChange(body,user.uid);
        if(retired)return;
        if(body.id && reply.id!==body.id)throw Error('The order has changed.');
        if(reply.state==='quoted'&&body.action!=='quote'){
          remember(null);lock(false);
          show(item('p','This quote has no confirmed payment. Check your Whop receipts before requesting a new price.'),button('Close',cancel));
          return;
        }
        render(reply);
      }catch(e){
        if(retired)return;
        if(body.action==='status'&&!body.id){
          actions.replaceChildren();panel.hidden=true;return;
        }
        if(body.action==='quote'||body.action==='confirm'&&[400,403,409].includes(e.status)){
          remember(null);lock(false);
          show(item('p',e.message),button('Close',cancel));
        }else if(body.action==='status'&&body.id&&e.status===404){
          // The account may have a newer order from another tab.
          remember(null);
          timer=setTimeout(()=>run({action:'status'}),0);
        }else{
          show(item('p','We could not confirm your payment status. Check again before starting another payment.'),
            button('Check status',()=>run({action:'status',id:body.id})));
        }
      }finally{busy=false;}
    }
    for(const to of choices)actions.append(button('Review '+labels[to],()=>run({action:'quote',to}),to.startsWith('syndicate')));
    if(user.uid&&!user.emailVerified){actions.replaceChildren();return;}
    if(user.uid&&user.emailVerified){
      let id;
      try{id=sessionStorage.getItem(key)||undefined;}catch{}
      actions.hidden=true;
      return run({action:'status',id});
    }
  };
})();
