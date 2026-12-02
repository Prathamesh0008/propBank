/* Synthetic renderer previews only. No .env, live SDK, provider or database connection. */
const fs=require('node:fs'),path=require('node:path');
const {isolated}=require('../tests/fixtures/native-server.cjs');
const {generate}=require('./preview-transactional-emails.cjs');
function generateWorkflows(){
 const result=generate(),app=isolated();app.env.APP_URL='https://preview.propbank.invalid';
 const renderer=app.load('@/lib/server/services/relationship-invitation-email');let extra=0;
 for(const kind of ['owner','tenant'])for(const registered of [false,true]){
  const content=renderer.invitationEmailTemplate(kind,true,registered,{claimId:'a'.repeat(64),recipientName:'Asha Desai'}),name='workflow--'+kind+'--'+(registered?'registered':'unregistered');
  fs.writeFileSync(path.join(result.destination,name+'.html'),content.html);fs.writeFileSync(path.join(result.destination,name+'.txt'),content.text);
  fs.appendFileSync(path.join(result.destination,'index.html'),'<article><h2>'+name+'</h2><div class="frames"><iframe title="'+name+' desktop" src="'+name+'.html" width="640" height="650" loading="lazy"></iframe><iframe title="'+name+' mobile" src="'+name+'.html" width="375" height="650" loading="lazy"></iframe></div></article>');extra++;
 }
 if(app.emails.length||app.writes.length)throw Error('Preview generation must not send or persist data');
 return {...result,workflowPreviews:extra,providerCalls:app.emails.length,fixtureWrites:app.writes.length};
}
if(require.main===module)console.log(JSON.stringify(generateWorkflows(),null,2));
module.exports={generateWorkflows};
