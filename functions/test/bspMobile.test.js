const {test}=require('node:test');
const assert=require('node:assert/strict');
const script=require('node:fs').readFileSync(require('node:path').join(__dirname,'../../bsp-mobile.html'),'utf8').split('<script>')[1].split('</script>')[0];
for(const state of ['out','same','different','expired','wrong','unverified']){
  test('mobile browser '+state,async()=>{
    const code='C'.repeat(43),link={hidden:true},account={uid:'linked',emailVerified:state!=='unverified'};
    let path,cleared=false;
    const auth={currentUser:state==='out'?null:{uid:state==='same'?'linked':'other'},
      async signInWithCustomToken(token){
        assert.equal(token,'mock');
        this.currentUser=state==='wrong'?{...account,uid:'wrong'}:account;
        return {user:this.currentUser};
      },async signOut(){this.currentUser=null;}};
    const window={};window.top=window;
    await require('node:vm').runInNewContext(script,{window,location:{hash:'#'+code,replace:v=>path=v},
      history:{replaceState:(_,__,v)=>cleared=v==='/bsp-mobile.html'},
      document:{createElement:()=>({}),head:{appendChild:s=>s.onload()},querySelector:()=>link},
      setTimeout:()=>{},AbortSignal,Stennisfy:{whenAuthReady:async()=>{}},firebase:{auth:()=>auth},
      fetch:async(url,opts)=>{
        assert.ok(cleared);assert.equal(url.includes(code),false);
        assert.equal(JSON.parse(opts.body).code,code);
        return {ok:state!=='expired',json:async()=>({uid:'linked',token:'mock'})};
      }});
    if(['out','same','different'].includes(state)){
      assert.equal(path,'/account.html');assert.equal(auth.currentUser.uid,'linked');
    }else{assert.equal(path,undefined);assert.equal(link.hidden,false);}
  });
}
